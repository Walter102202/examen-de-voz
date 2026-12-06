import assert from "node:assert/strict";
import { test } from "node:test";
import { juntarTokens, lineaDeTokens, sumarTokens } from "./uso.ts";

test("suma la entrada sin cache, lo escrito y lo leido en cache, y la salida", () => {
  const suma = sumarTokens([
    { input_tokens: 900, cache_creation_input_tokens: 2500, cache_read_input_tokens: 0, output_tokens: 120 },
    { input_tokens: 850, cache_read_input_tokens: 2500, output_tokens: 90 },
    undefined,
  ]);
  assert.deepEqual(suma, { juicios: 2, entrada: 1750, cache_escritos: 2500, cache_leidos: 2500, salida: 210 });
  assert.equal(
    lineaDeTokens(suma!),
    "Tokens del juez en 2 juicio(s): entrada sin caché 1750, escritos en caché 2500, leídos de caché 2500, salida 210.",
  );
});

test("sin uso no hay suma: el juez falso no gasta tokens", () => {
  assert.equal(sumarTokens([]), null);
  assert.equal(sumarTokens([undefined, undefined]), null);
});

test("junta el control con la corrida", () => {
  const control = sumarTokens([{ input_tokens: 10, output_tokens: 1 }]);
  const corrida = sumarTokens([{ input_tokens: 5, cache_read_input_tokens: 100, output_tokens: 2 }]);
  assert.deepEqual(juntarTokens(control, corrida), { juicios: 2, entrada: 15, cache_escritos: 0, cache_leidos: 100, salida: 3 });
  assert.equal(juntarTokens(null, corrida), corrida);
  assert.equal(juntarTokens(control, null), control);
  assert.equal(juntarTokens(null, null), null);
});
