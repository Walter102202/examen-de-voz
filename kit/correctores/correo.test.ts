import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pasaElTexto, probarEjemplos, validarCorrector } from "../contratos/corrector.ts";
import { correo } from "./correo.ts";

test("correo: forma y ejemplos", () => {
  assert.deepEqual(validarCorrector(correo), []);
  assert.notEqual(correo.pendiente, true);
  assert.deepEqual(probarEjemplos(correo), []);
});

test("correo escrito, normalización y casi-acierto", () => {
  assert.deepEqual(correo.extraer("Mi correo es M.Rojas85@GMAIL.COM."), [
    { valor: "m.rojas85@gmail.com", fragmento: "M.Rojas85@GMAIL.COM" },
  ]);
  assert.equal(correo.normalizar(" M. Rojas85 @ GMAIL.COM "), "m.rojas85@gmail.com");
  assert.equal(pasaElTexto(correo, "m.rojas58@gmail.com", "m.rojas85@gmail.com"), false);
  assert.deepEqual(correo.extraer("catalina rojas gmail punto com"), []);
});

test("letras, guiones y cero dictados", () => {
  const texto = "hache, i griega, doble ve, guion bajo, eme, guion, cero, ocho, arroba, gmail, punto, com";
  assert.deepEqual(correo.extraer(texto), [{ valor: "hyw_m-08@gmail.com", fragmento: texto }]);
});

test("varios correos se conservan en orden", () => {
  assert.deepEqual(correo.extraer("Correo: catalina punto rojas arroba gmail punto com. No, es catalina.roja@gmail.com.").map(e => e.valor),
    ["catalina.rojas@gmail.com", "catalina.roja@gmail.com"]);
  assert.deepEqual(correo.extraer("Anote eme arroba gmail punto com, eme arroba yahoo punto cl").map(e => e.valor),
    ["m@gmail.com", "m@yahoo.cl"]);
});

const filas = readFileSync(join(import.meta.dirname, "../../docs/research/14-experimento-prompt-y-audio/resultados.tsv"), "utf8")
  .split(/\r?\n/).map(linea => linea.split("\t")).filter(c => c[1] === "10-correo");
test("están las seis llamadas originales de correo", () => assert.equal(filas.length, 6));
for (const [agente, , audio, , esperado, , respuesta] of filas) {
  test(`10-correo · ${agente} · ${audio}`, () => {
    assert.equal(pasaElTexto(correo, respuesta, esperado), true, respuesta);
  });
}
