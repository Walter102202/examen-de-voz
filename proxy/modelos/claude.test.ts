import { test } from "node:test";
import assert from "node:assert/strict";
import { haiku, leerUso, sonnet } from "./claude.ts";
import { normalizar } from "../mensajes.ts";
import { ErrorDeModelo } from "./indice.ts";
import type { UsoDeTokens } from "./indice.ts";

const sse = (evento: object) => "data: " + JSON.stringify(evento) + "\n\n";

test("Claude marca la caché en el system prompt y en el cuerpo, y lee los tokens de message_start y message_delta", async () => {
  for (const modelo of [haiku, sonnet]) {
    const p = normalizar({model:modelo.id,messages:[
      {role:"system",content:"sistema largo"},{role:"user",content:"hola"},{role:"assistant",content:"diga"},{role:"user",content:"mi rut"},
    ]});
    let cuerpo: any;
    const usos: UsoDeTokens[] = [];
    const respuesta = [
      sse({type:"message_start",message:{usage:{input_tokens:12,cache_creation_input_tokens:30,cache_read_input_tokens:1100,output_tokens:1,cache_creation:{ephemeral_5m_input_tokens:30}}}}),
      sse({type:"content_block_delta",delta:{type:"text_delta",text:"Anotado."}}),
      sse({type:"message_delta",delta:{stop_reason:"end_turn"},usage:{output_tokens:9}}),
      sse({type:"message_stop"}),
    ].join("");
    const partes: string[] = [];
    for await (const t of modelo.pedir(p,{
      variables:{ANTHROPIC_API_KEY:"ficticia"},ahora:()=>0,
      pedir:async (_,opciones)=>{cuerpo=JSON.parse(opciones!.body as string);return new Response(respuesta);},
    },new AbortController().signal,uso=>usos.push(uso))) partes.push(t);

    assert.deepEqual(partes,["Anotado."]);
    // Caché automática: la API marca el último bloque y el turno siguiente lee la historia.
    assert.deepEqual(cuerpo.cache_control,{type:"ephemeral"});
    // El system prompt, con su propia marca: se lee aunque cambie el final de la conversación.
    assert.deepEqual(cuerpo.system,[{type:"text",text:"sistema largo",cache_control:{type:"ephemeral"}}]);
    // Los mensajes van como texto plano, sin horas ni identificadores que rompan la caché.
    assert.deepEqual(cuerpo.messages,[{role:"user",content:"hola"},{role:"assistant",content:"diga"},{role:"user",content:"mi rut"}]);
    assert.deepEqual(usos,[
      {tokens_entrada:12,tokens_cache_escritos:30,tokens_cache_leidos:1100,tokens_salida:1},
      {tokens_salida:9},
    ]);
  }
});

test("leerUso guarda solo números y nunca texto", () => {
  assert.deepEqual(leerUso(undefined),{});
  assert.deepEqual(leerUso("texto"),{});
  assert.deepEqual(leerUso({input_tokens:"12",cache_read_input_tokens:Number.NaN,output_tokens:3,service_tier:"standard"}),{tokens_salida:3});
});

test("Claude omite system ausente y conserva el estado HTTP en ErrorDeModelo", async () => {
  for (const modelo of [haiku, sonnet]) {
    const p = normalizar({model:modelo.id,messages:[]});
    const partes = modelo.pedir(p,{
      variables:{ANTHROPIC_API_KEY:"ficticia"},ahora:()=>0,
      pedir:async (_,opciones)=>{
        assert.equal("system" in JSON.parse(opciones!.body as string),false);
        return new Response("detalle privado",{status:429});
      },
    },new AbortController().signal);
    await assert.rejects(async()=>{for await(const _ of partes) {}},
      (error:unknown)=>error instanceof ErrorDeModelo && error.motivo==="proveedor" && error.estado===429);
  }
});
