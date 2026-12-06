import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pasaElTexto, probarEjemplos, validarCorrector } from "../contratos/corrector.ts";
import { nombre } from "./nombre.ts";

test("nombre: forma y ejemplos", () => {
  assert.deepEqual(validarCorrector(nombre), []);
  assert.notEqual(nombre.pendiente, true);
  assert.deepEqual(probarEjemplos(nombre), []);
});

test("extrae nombres completos en orden, no el apellido repetido ni deletreos", () => {
  assert.deepEqual(nombre.extraer("Entonces señor Ignacio Yáñez Etcheverry. Confirmo su apellido Etcheverry, con E T C H E V E R R Y. Gracias, Catalina Rojas."), [
    { valor: "ignacio yanez etcheverry", fragmento: "Ignacio Yáñez Etcheverry" },
    { valor: "catalina rojas", fragmento: "Catalina Rojas" },
  ]);
  assert.deepEqual(nombre.extraer("Perfecto. Gracias, Ignacio. Confirmo: E, T, C, H, E, V, E, R, R, Y."), []);
  assert.equal(nombre.revisar("Ignacio Yáñez Etcheverry", "Ignacio Yanez Echeverri"), false);
});

const filas = readFileSync(join(import.meta.dirname, "../../docs/research/14-experimento-prompt-y-audio/resultados.tsv"), "utf8")
  .split(/\r?\n/).map(linea => linea.split("\t")).filter(c => c[1] === "09-nombre");
test("están las seis llamadas originales de nombre", () => assert.equal(filas.length, 6));
for (const [agente, , audio, , esperado, , respuesta] of filas) {
  test(`09-nombre · ${agente} · ${audio}`, () => {
    const dudoso = agente === "detallado" && audio === "escritorio";
    assert.equal(pasaElTexto(nombre, respuesta, esperado), audio !== "telefono" && !dudoso, respuesta);
    if (dudoso) assert.equal(nombre.extraer(respuesta).at(-1)?.valor, "ignacio yanez etxeberri");
  });
}
