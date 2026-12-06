import { test } from "node:test";
import assert from "node:assert/strict";
import { mistral } from "./mistral.ts";
import { normalizar } from "../mensajes.ts";

test("Mistral ignora tipos ajenos y preserva cada trozo de texto", async () => {
  const p = normalizar({model:"mistral",messages:[]});
  const respuesta = {choices:[{delta:{content:[
    {type:"thinking",text:"oculto"}, {type:"otro",text:"oculto"},
    {type:"text",text:"uno "},{type:"text",text:"dos"},
  ]}}]};
  const partes = mistral.pedir(p,{
    variables:{MISTRAL_API_KEY:"ficticia"},ahora:()=>0,
    pedir:async (_,opciones)=>{
      assert.deepEqual(JSON.parse(opciones!.body as string).messages,[{role:"user",content:"(comienza la llamada)"}]);
      return new Response("data: "+JSON.stringify(respuesta)+"\n\ndata: [DONE]\n\n");
    },
  },new AbortController().signal);
  const textos=[];
  for await(const texto of partes) textos.push(texto);
  assert.deepEqual(textos,["uno ","dos"]);
});
