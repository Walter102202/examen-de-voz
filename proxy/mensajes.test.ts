import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizar, INICIO, SILENCIO } from "./mensajes.ts";

test("normaliza sistema, texto, roles, herramientas y opciones", () => {
  const p = normalizar({ model: "haiku", messages: [
    { role: "system", content: "primero" },
    { role: "system", content: [{ type: "text", text: "segundo" }] },
    { role: "user", content: [{type:"text",text:"uno"},{type:"image",text:"ignorar"}, {type:"text",text:" dos"}] },
    { role: "tool", content: "ignorar" },
    { role: "assistant", tool_calls: [{}] },
    { role: "user", content: "tres" },
    { role: "assistant", content: " " },
  ], tools: [{}], stream: true, max_tokens: 33, temperature: 0 });
  assert.deepEqual(p, {
    modelo: "haiku", sistema: "primero\n\nsegundo", mensajes: [{rol:"user",texto:"uno dos\ntres"}],
    maxTokens: 33, temperatura: 0, porPartes: true, descartados: 4,
  });
});

test("seis pedidos siempre alternan iniciando y terminando en user", () => {
  for (const roles of [[], ["assistant"], ["user"], ["user","assistant"], ["assistant","assistant","user"], ["tool","assistant","user","user","assistant"]]) {
    const { mensajes } = normalizar({ model: "haiku", messages: roles.map(role => ({role,content:"texto"})) });
    assert.equal(mensajes[0].rol,"user");
    assert.equal(mensajes.at(-1)?.rol,"user");
    assert.ok(mensajes.every((m,i) => i === 0 || m.rol !== mensajes[i-1].rol));
    if (!roles.length || roles[0] === "assistant") assert.equal(mensajes[0].texto, INICIO);
    if (roles.at(-1) === "assistant") assert.equal(mensajes.at(-1)?.texto, SILENCIO);
  }
});

test("max_tokens invalido y stream ausente usan valores por defecto", () => {
  for (const max_tokens of [undefined,0,-1,1.5,"10"]) {
    const p = normalizar({model:"haiku",messages:[],max_tokens});
    assert.equal(p.maxTokens,1024);
    assert.equal(p.porPartes,false);
  }
});
