import { test } from "node:test";
import assert from "node:assert/strict";
import { leerSse } from "./sse.ts";

test("SSE acepta bytes partidos, multilinea, CRLF, comentarios y DONE", async () => {
  const bytes = new TextEncoder().encode(': comentario\r\nevent: texto\r\ndata: señor\r\ndata: más\r\n\r\ndata: siguiente\n\ndata: [DONE]\n\ndata: NO\n\n');
  for (const tamano of [bytes.length,1,13]) {
    async function* trozos() {
      for(let i=0;i<bytes.length;i+=tamano) yield bytes.slice(i,i+tamano);
    }
    const eventos = [];
    for await (const e of leerSse(trozos())) eventos.push(e);
    assert.deepEqual(eventos,[{evento:"texto",datos:"señor\nmás"},{evento:undefined,datos:"siguiente"}]);
  }
});
