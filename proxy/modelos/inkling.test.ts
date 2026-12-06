import { test } from "node:test";
import assert from "node:assert/strict";
import { inkling } from "./inkling.ts";
import { normalizar } from "../mensajes.ts";
import { ErrorDeModelo } from "./indice.ts";

test("Inkling omite sistema ausente y solo razonamiento equivale a vacia", async () => {
  const p = normalizar({model:"inkling",messages:[]});
  const partes = inkling.pedir(p,{
    variables:{INKLING_API_KEY:"ficticia"},ahora:()=>0,
    pedir:async (_,opciones)=>{
      assert.deepEqual(JSON.parse(opciones!.body as string).messages,[{role:"user",content:"(comienza la llamada)"}]);
      return new Response('data: {"choices":[{"delta":{"reasoning":"oculto","reasoning_content":"oculto","content":""}}]}\n\ndata: [DONE]\n\n');
    },
  },new AbortController().signal);
  await assert.rejects(async()=>{for await(const _ of partes) {}},
    (error:unknown)=>error instanceof ErrorDeModelo && error.motivo==="vacia");
});
