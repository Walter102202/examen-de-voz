import { test } from "node:test";
import assert from "node:assert/strict";
import { atender } from "./atender.ts";
import type { Entorno, Respuesta } from "./atender.ts";

const claves = [
  "CLAVE_DEL_PROXY", "ANTHROPIC_API_KEY", "MISTRAL_API_KEY", "INKLING_API_KEY",
];

function entorno(variables: Entorno["variables"] = {}): Entorno {
  return {
    variables,
    pedir: async () => { assert.fail("No debe pedir a ningun proveedor"); },
    ahora: () => 0,
  };
}

function pedir(metodo: string, ruta: string, variables: Entorno["variables"] = {}) {
  return atender({ metodo, ruta, cabeceras: {}, cuerpo: "" }, entorno(variables));
}

function cuerpo(respuesta: Respuesta) {
  assert.equal(typeof respuesta.cuerpo, "string");
  return JSON.parse(respuesta.cuerpo as string);
}

test("salud sin variables devuelve JSON y solo los nombres faltantes", async () => {
  const respuesta = await pedir("GET", "/salud");
  assert.equal(respuesta.estado, 200);
  assert.equal(respuesta.cabeceras["content-type"], "application/json; charset=utf-8");
  assert.deepEqual(cuerpo(respuesta), { ok: true, node: process.version, faltan: claves });
});

test("salud reconoce las cuatro variables y nunca devuelve sus valores", async () => {
  const variables = Object.fromEntries(claves.map((clave, i) => [clave, `valor-prueba-${i}`]));
  const respuesta = await pedir("GET", "/salud", variables);
  assert.deepEqual(cuerpo(respuesta).faltan, []);
  for (const valor of Object.values(variables)) {
    assert.ok(!(respuesta.cuerpo as string).includes(valor));
  }
  variables[claves[1]] = "";
  assert.deepEqual(cuerpo(await pedir("GET", "/salud", variables)).faltan, [claves[1]]);
});

test("salud rechaza otros metodos y las rutas desconocidas dan 404", async () => {
  assert.equal((await pedir("POST", "/salud")).estado, 405);
  for (const ruta of ["/", "/no-existe"]) {
    const respuesta = await pedir("GET", ruta);
    assert.equal(respuesta.estado, 404);
    assert.deepEqual(cuerpo(respuesta), { error: "no existe" });
  }
});

const rutaModelo = "/v1/chat/completions";
const claveProxy = "ficticia-proxy";
const claveModelo = "ficticia-modelo";
const textoPrivado = "mensaje privado reconocible";
const datosPedido = {model:"haiku",messages:[{role:"user",content:textoPrivado}],stream:true,tools:[{}]};
const eventoTexto = (texto:string) => "data: "+JSON.stringify({type:"content_block_delta",delta:{type:"text_delta",text:texto}})+"\n\n";
const finClaude = 'data: {"type":"message_stop"}\n\n';
const tresTextos = ["Señora, ",'dijo "sí"\n',"gracias."];

function escenario(proveedor: Entorno["pedir"] = async () => new Response(tresTextos.map(eventoTexto).join("")+finClaude)) {
  let llamadas = 0, reloj = 1000;
  const registros: Record<string,unknown>[] = [];
  const pausas: number[] = [];
  const e: Entorno = {
    variables:{CLAVE_DEL_PROXY:claveProxy,ANTHROPIC_API_KEY:claveModelo},
    ahora:()=>reloj+=10,
    registrar:linea=>registros.push({...linea}),
    dormir: async ms=>{pausas.push(ms);},
    pedir:async (...args)=>{llamadas++;return proveedor(...args);},
  };
  function pedir(opciones: Partial<import("./atender.ts").Pedido> = {}, corte?:AbortSignal) {
    return atender({metodo:"POST",ruta:rutaModelo,cabeceras:{authorization:"Bearer "+claveProxy},cuerpo:JSON.stringify(datosPedido),...opciones},e,corte);
  }
  return {e,registros,pausas,pedir,llamadas:()=>llamadas};
}

async function partesDe(r:Respuesta) {
  assert.notEqual(typeof r.cuerpo,"string");
  const partes:string[]=[];
  for await(const p of r.cuerpo) partes.push(p);
  return partes;
}

test("rutas, clave obligatoria y validacion del pedido antes del proveedor",async()=>{
  const s=escenario();
  for(const cabeceras of [{},{authorization:"Bearer otra"},{authorization:"Bearer"},{authorization:"Bearer "}]){
    assert.equal((await s.pedir({cabeceras})).estado,401);
  }
  s.e.variables.CLAVE_DEL_PROXY="";
  assert.equal((await s.pedir()).estado,503);
  delete s.e.variables.CLAVE_DEL_PROXY;
  assert.equal((await s.pedir()).estado,503);
  s.e.variables.CLAVE_DEL_PROXY=claveProxy;
  for(const ruta of [rutaModelo,"/chat/completions"]){
    assert.equal((await s.pedir({ruta,metodo:"GET"})).estado,405);
  }
  for(const cuerpo of ["{",JSON.stringify({model:"haiku"}),JSON.stringify({...datosPedido,model:"desconocido"})]){
    assert.equal((await s.pedir({cuerpo})).estado,400);
  }
  assert.equal(s.llamadas(),0);
  for(const ruta of [rutaModelo,"/chat/completions"]){
    for(const cabeceras of [{authorization:"Bearer "+claveProxy},{"x-clave-proxy":claveProxy}]){
      const r=await s.pedir({ruta,cabeceras,cuerpo:JSON.stringify({...datosPedido,stream:false})});
      assert.equal(r.estado,200);
      assert.equal(cuerpo(r).choices[0].message.content,tresTextos.join(""));
    }
  }
  assert.equal(s.llamadas(),4);
  assert.equal(s.registros.length,15);
});

test("stream entrega tres textos sin retenerlos y registra una linea sin secretos", async()=>{
  let controlador!: ReadableStreamDefaultController<Uint8Array>;
  const encoder=new TextEncoder();
  const s=escenario(async()=>new Response(new ReadableStream({start(c){
    controlador=c;
    c.enqueue(encoder.encode(eventoTexto(tresTextos[0])));
  }})));
  const r=await s.pedir();
  assert.equal(r.estado,200);
  assert.deepEqual(r.cabeceras,{"content-type":"text/event-stream; charset=utf-8","cache-control":"no-cache",connection:"keep-alive","x-accel-buffering":"no"});
  assert.equal(s.registros.length,0);
  assert.notEqual(typeof r.cuerpo,"string");
  const it=(r.cuerpo as AsyncIterable<string>)[Symbol.asyncIterator]();
  const primera=JSON.parse((await it.next()).value.slice(6));
  assert.deepEqual(primera.choices[0].delta,{role:"assistant",content:tresTextos[0]});
  controlador.enqueue(encoder.encode(eventoTexto(tresTextos[1])));
  const segunda=JSON.parse((await it.next()).value.slice(6));
  assert.deepEqual(segunda.choices[0].delta,{content:tresTextos[1]});
  controlador.enqueue(encoder.encode(eventoTexto(tresTextos[2])+finClaude));
  controlador.close();
  const tercera=JSON.parse((await it.next()).value.slice(6));
  const final=JSON.parse((await it.next()).value.slice(6));
  assert.deepEqual(tercera.choices[0].delta,{content:tresTextos[2]});
  assert.equal(final.choices[0].finish_reason,"stop");
  for(const p of [primera,segunda,tercera,final]){
    assert.equal(p.object,"chat.completion.chunk");
    assert.equal(p.id,primera.id);
    assert.equal(p.model,"haiku");
    assert.equal(p.created,1);
  }
  assert.equal((await it.next()).value,"data: [DONE]\n\n");
  assert.equal((await it.next()).done,true);
  assert.deepEqual(s.registros,[{ruta:rutaModelo,modelo:"haiku",estado:200,por_partes:true,ms_primer_texto:10,ms_total:20,caracteres:tresTextos.join("").length,descartados:1,motivo:null,
    tokens_entrada:null,tokens_cache_escritos:null,tokens_cache_leidos:null,tokens_salida:null}]);
  const todo=JSON.stringify([primera,segunda,tercera,final,s.registros]);
  for(const v of [claveProxy,claveModelo,textoPrivado]) assert.ok(!todo.includes(v));
});

test("el registro suma los tokens de entrada, caché y salida que informa Claude, sin texto",async()=>{
  const inicio='data: '+JSON.stringify({type:"message_start",message:{usage:{input_tokens:15,cache_creation_input_tokens:200,cache_read_input_tokens:1100,output_tokens:1}}})+"\n\n";
  const delta='data: '+JSON.stringify({type:"message_delta",delta:{stop_reason:"end_turn"},usage:{output_tokens:12}})+"\n\n";
  for(const stream of [true,false]){
    const s=escenario(async()=>new Response(inicio+tresTextos.map(eventoTexto).join("")+delta+finClaude));
    const r=await s.pedir({cuerpo:JSON.stringify({...datosPedido,stream})});
    if(stream) await partesDe(r);
    assert.equal(s.registros.length,1);
    const {tokens_entrada,tokens_cache_escritos,tokens_cache_leidos,tokens_salida}=s.registros[0];
    assert.deepEqual({tokens_entrada,tokens_cache_escritos,tokens_cache_leidos,tokens_salida},
      {tokens_entrada:15,tokens_cache_escritos:200,tokens_cache_leidos:1100,tokens_salida:12});
    for(const v of [textoPrivado,...tresTextos]) assert.ok(!JSON.stringify(s.registros).includes(v));
  }
});

test("stream falso o ausente acumula los textos en un JSON",async()=>{
  for(const stream of [false,undefined]){
    const s=escenario();
    const r=await s.pedir({cuerpo:JSON.stringify({...datosPedido,stream})});
    assert.equal(r.estado,200);
    assert.equal(r.cabeceras["content-type"],"application/json; charset=utf-8");
    assert.equal(cuerpo(r).object,"chat.completion");
    assert.equal(cuerpo(r).choices[0].message.content,tresTextos.join(""));
    assert.equal(s.registros.length,1);
    assert.equal(s.registros[0].por_partes,false);
  }
});

test("fallas previas al texto devuelven JSON sin secretos ni cuerpo del proveedor",async()=>{
  const casos=[
    {estado:500,texto:claveModelo+" "+textoPrivado,motivo:"proveedor"},
    {estado:429,texto:claveProxy,motivo:"proveedor"},
    {estado:200,texto:finClaude,motivo:"vacia"},
    {estado:200,texto:"data: texto roto\n\n",motivo:"formato"},
    {estado:200,texto:'data: {"type":"message_delta","delta":{"stop_reason":"refusal"}}\n\n',motivo:"rechazo"},
  ];
  for(const c of casos){
    const s=escenario(async()=>new Response(c.texto,{status:c.estado}));
    const r=await s.pedir();
    assert.equal(r.estado,502);
    assert.equal(cuerpo(r).error.motivo,c.motivo);
    assert.equal(s.registros.length,1);
    assert.equal(s.registros[0].motivo,c.motivo);
    for(const v of [claveModelo,claveProxy,textoPrivado]) assert.ok(!JSON.stringify([r,s.registros]).includes(v));
  }
  const s=escenario();
  delete s.e.variables.ANTHROPIC_API_KEY;
  const r=await s.pedir();
  assert.equal(r.estado,503);
  assert.equal(cuerpo(r).error.motivo,"sin-clave");
  assert.equal(s.llamadas(),0);
});

test("falla posterior al texto: error SSE sin DONE; sin stream devuelve 502",async()=>{
  const s=escenario(async()=>new Response(eventoTexto("hola")+'data: {"type":"error"}\n\n'));
  const r=await s.pedir();
  const partes=await partesDe(r);
  assert.equal(partes.length,2);
  assert.equal(JSON.parse(partes[0].slice(6)).choices[0].delta.content,"hola");
  assert.deepEqual(JSON.parse(partes[1].slice(6)),{error:"fallo del modelo"});
  assert.equal(s.registros[0].motivo,"proveedor");
  const entera=await s.pedir({cuerpo:JSON.stringify({...datosPedido,stream:false})});
  assert.equal(entera.estado,502);
});

test("abandonar el stream corta fetch incluso antes de consumir la primera parte",async()=>{
  for(const consumir of [true,false]){
    let signal:AbortSignal|undefined;
    let cancelado=false;
    const s=escenario(async(_,opciones)=>{
      signal=opciones?.signal??undefined;
      return new Response(new ReadableStream({
        start(c){c.enqueue(new TextEncoder().encode(eventoTexto("hola")));},
        cancel(){cancelado=true;},
      }));
    });
    const r=await s.pedir();
    const it=(r.cuerpo as AsyncIterable<string>)[Symbol.asyncIterator]();
    if(consumir) await it.next();
    await it.return?.();
    assert.equal(signal?.aborted,true);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(cancelado,true);
    assert.equal(s.registros.length,1);
    assert.equal(s.registros[0].motivo,"corte");
  }
});

test("desconexion antes del primer texto corta incluso un fetch pendiente",async()=>{
  let signal:AbortSignal|undefined;
  const s=escenario(async(_,opciones)=>{
    signal=opciones?.signal??undefined;
    return new Promise<Response>(()=>{});
  });
  const corte=new AbortController();
  const r=s.pedir({},corte.signal);
  corte.abort();
  assert.equal((await r).estado,504);
  assert.equal(signal?.aborted,true);
  assert.equal(s.registros.length,1);
});

test("salud partes autenticada espera cinco veces, nunca pide al proveedor",async()=>{
  const s=escenario();
  assert.equal((await s.pedir({metodo:"GET",ruta:"/salud/partes",cabeceras:{}})).estado,401);
  const r=await s.pedir({metodo:"GET",ruta:"/salud/partes"});
  assert.equal(r.estado,200);
  assert.equal(r.cabeceras["content-type"],"text/event-stream; charset=utf-8");
  const partes=await partesDe(r);
  assert.deepEqual(partes.slice(0,5).map(p=>JSON.parse(p.slice(6)).choices[0].delta.content),["uno","dos","tres","cuatro","cinco"]);
  assert.equal(JSON.parse(partes[5].slice(6)).choices[0].finish_reason,"stop");
  assert.equal(partes[6],"data: [DONE]\n\n");
  assert.deepEqual(s.pausas,[500,500,500,500,500]);
  assert.equal(s.llamadas(),0);
  assert.equal(s.registros.length,2);
});

test("plazo total de veinte segundos antes del primer texto y durante el stream", async t=>{
  const plazos:number[]=[];
  for(const parcial of [false,true]){
    const limite=new AbortController();
    t.mock.method(AbortSignal,"timeout",(ms:number)=>{plazos.push(ms);return limite.signal;});
    let signal:AbortSignal|undefined;
    const s=escenario(async(_,opciones)=>{
      signal=opciones?.signal??undefined;
      if(!parcial) return new Promise<Response>(()=>{});
      return new Response(new ReadableStream({start(c){
        c.enqueue(new TextEncoder().encode(eventoTexto("hola")));
      }}));
    });
    const pendiente=s.pedir();
    if(!parcial){
      limite.abort();
      const r=await pendiente;
      assert.equal(r.estado,504);
      assert.equal(cuerpo(r).error.motivo,"tiempo");
    }else{
      const r=await pendiente;
      const it=(r.cuerpo as AsyncIterable<string>)[Symbol.asyncIterator]();
      await it.next();
      const siguiente=it.next();
      limite.abort();
      assert.deepEqual(JSON.parse((await siguiente).value.slice(6)),{error:"fallo del modelo"});
      assert.equal((await it.next()).done,true);
    }
    assert.equal(signal?.aborted,true);
    assert.equal(s.registros[0].motivo,"tiempo");
  }
  assert.deepEqual(plazos,[20000,20000]);
});
