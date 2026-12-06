import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buscarModelo, ErrorDeModelo } from "./indice.ts";
import { normalizar } from "../mensajes.ts";
import type { Entorno } from "../atender.ts";

const casos = [
  {id:"haiku", proveedor:"claude", modelo:"claude-haiku-5-5", clave:"ANTHROPIC_API_KEY", url:"https://api.anthropic.com/v1/messages", pensamiento:"disabled"},
  {id:"sonnet", proveedor:"claude", modelo:"claude-sonnet-5-5", clave:"ANTHROPIC_API_KEY", url:"https://api.anthropic.com/v1/messages", pensamiento:"between_tools"},
  {id:"inkling", proveedor:"inkling", modelo:"inkling-2-mini", clave:"INKLING_API_KEY", url:"https://inkling.velum.sh/v1/chat/completions"},
  {id:"mistral", proveedor:"mistral", modelo:"mistral-small-latest", clave:"MISTRAL_API_KEY", url:"https://api.mistral.ai/v1/chat/completions"},
];

for (const c of casos) test(c.id + ": cuerpo y cabeceras exactas, solo texto hablado", async () => {
  const modelo = buscarModelo(c.id)!;
  const texto = readFileSync(join(import.meta.dirname,"..","ejemplos",c.proveedor+".txt"),"utf8");
  for (const temperatura of [0.3, undefined]) {
    const p = normalizar({model:c.id,messages:[{role:"system",content:"sistema"},{role:"user",content:"hola"}],
      temperature:temperatura, top_p:1, top_k:1, user_id:"extra",tools:[{}],tool_choice:"auto",fallbacks:["otro"],elevenlabs_extra_body:{}});
    const entorno: Entorno = {
      variables:{[c.clave]:"ficticia"},ahora:()=>0,
      pedir:async (url, opciones) => {
        assert.equal(url,c.url);
        assert.equal(opciones?.method,"POST");
        assert.ok(opciones?.signal);
        const mensajes = [{role:"user",content:"hola"}];
        const base = {model:c.modelo,max_tokens:1024,stream:true};
        const cache = {type:"ephemeral"};
        const esperado = c.pensamiento ? {...base,cache_control:cache,system:[{type:"text",text:"sistema",cache_control:cache}],messages:mensajes,thinking:{type:c.pensamiento},output_config:{effort:"low"}} :
          {...base,messages:[{role:"system",content:"sistema"},...mensajes],...(temperatura === undefined ? {} : {temperature:temperatura}),...(c.id==="inkling"?{reasoning_effort:"none"}:{})};
        assert.deepEqual(JSON.parse(opciones!.body as string),esperado);
        assert.deepEqual(opciones?.headers,c.pensamiento?{"content-type":"application/json","x-api-key":"ficticia","anthropic-version":"2026-10-21"}:{"content-type":"application/json",authorization:"Bearer ficticia"});
        return new Response(texto);
      },
    };
    const partes = [];
    for await (const t of modelo.pedir(p,entorno,new AbortController().signal)) partes.push(t);
    assert.deepEqual(partes,["Señora, ",'dijo "sí"\n',"gracias."]);
  }
});

test("errores de Anthropic no se convierten en texto", async () => {
  const p = normalizar({model:"haiku",messages:[]});
  for (const [evento,motivo] of [
    ['{"type":"error","error":{"message":"privado"}}',"proveedor"],
    ['{"type":"message_delta","delta":{"stop_reason":"refusal"}}',"rechazo"],
    ["invalido","formato"],
  ]) {
    const e: Entorno = {variables:{ANTHROPIC_API_KEY:"ficticia"},ahora:()=>0,pedir:async()=>new Response("data: "+evento+"\n\n")};
    await assert.rejects(async()=>{for await(const _ of buscarModelo("haiku")!.pedir(p,e,new AbortController().signal)) {}},
      (error:unknown)=>error instanceof ErrorDeModelo && error.motivo===motivo);
  }
});
