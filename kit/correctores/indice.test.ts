import assert from "node:assert/strict";
import { test } from "node:test";

import { correctorDe, correctores, revisarCorrectores } from "./indice.ts";

test("estan los siete correctores de datos", () => {
  assert.deepEqual(Object.keys(correctores).sort(), ["correo", "fecha", "hora", "monto", "nombre", "rut", "telefono"]);
});

test("todos cargan: forma correcta y, los implementados, con sus ejemplos pasando", () => {
  assert.deepEqual(revisarCorrectores(), []);
});

test("cada corrector trae ejemplos que pasan y que fallan, aunque este pendiente", () => {
  for (const c of Object.values(correctores)) {
    assert.ok(c.ejemplos.some((e) => e.pasa), `${c.id}: falta un ejemplo que pase`);
    assert.ok(c.ejemplos.some((e) => !e.pasa), `${c.id}: falta un ejemplo que falle`);
  }
});

test("pedir un corrector que no existe falla con un mensaje claro", () => {
  assert.throws(() => correctorDe("comuna"), /No existe el corrector/);
});
