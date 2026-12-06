import { test } from "node:test";
import assert from "node:assert/strict";
import { salida, FIN } from "./salida.ts";

test("salida mantiene id, instante, contenido y rol", () => {
  const s = salida("haiku", 1765000000123);
  const textos = ["Señora, ", 'dijo "sí"\n', "gracias."];
  const partes = [...textos.map(t=>s.texto(t)),s.final()].map(x=>JSON.parse(x.slice(6)));
  assert.ok(partes[0].id.startsWith("chatcmpl-"));
  for (const p of partes) {
    assert.equal(p.id,partes[0].id);
    assert.equal(p.created,1765000000);
    assert.equal(p.model,"haiku");
    assert.equal(p.object,"chat.completion.chunk");
  }
  assert.equal(partes[0].choices[0].delta.role,"assistant");
  assert.ok(partes.slice(1).every(p=>!("role" in p.choices[0].delta)));
  assert.deepEqual(partes.slice(0,3).map(p=>p.choices[0].delta.content),textos);
  assert.equal(partes[3].choices[0].finish_reason,"stop");
  assert.equal(FIN,"data: [DONE]\n\n");
  assert.deepEqual(s.entera(textos.join("")).choices,[{index:0,message:{role:"assistant",content:textos.join("")},finish_reason:"stop"}]);
});
