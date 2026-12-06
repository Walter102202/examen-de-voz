import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pasaElTexto, probarEjemplos, validarCorrector } from "../contratos/corrector.ts";
import { digitoVerificador, rut } from "./rut.ts";

test("contrato y ejemplos del corrector", () => {
  assert.deepEqual(validarCorrector(rut), []);
  assert.deepEqual(probarEjemplos(rut), []);
  assert.equal(rut.normalizar("18.765.432-7"), "18765432-7");
  assert.equal(rut.normalizar("15.432.870-k"), "15432870-K");
});

test("módulo 11 independiente de la extracción", () => {
  assert.equal(digitoVerificador("18765432"), "7");
  assert.equal(digitoVerificador("15432870"), "K");
  assert.equal(digitoVerificador("7654321"), "6");
  assert.equal(digitoVerificador("0"), "0");
  assert.throws(() => digitoVerificador("abc"));
});

test("un dato imposible se extrae literalmente y uno incompleto se omite", () => {
  assert.equal(rut.extraer("uno ocho siete cero seis cinco cuatro tres dos guion siete")[0].valor, "187065432-7");
  assert.deepEqual(rut.extraer("18.765.432-8"), [{ valor: "18765432-8", fragmento: "18.765.432-8" }]);
  assert.deepEqual(rut.extraer("18.765.432 guion"), []);
  for (const ejemplo of rut.ejemplos.filter(e => e.nombre.includes("a medias") || e.nombre.includes("pidió repetir"))) {
    assert.deepEqual(rut.extraer(ejemplo.texto), [], ejemplo.nombre);
  }
});

test("varios RUT en orden, se toma el primero (Walter, 2026-12-06)", () => {
  const texto = "Primero 18.765.432-8. Corrijo: 18765432 dígito verificador siete.";
  assert.deepEqual(rut.extraer(texto).map(d => d.valor), ["18765432-8", "18765432-7"]);
  assert.equal(pasaElTexto(rut, texto, "18.765.432-8"), true);
  assert.equal(pasaElTexto(rut, texto, "18.765.432-7"), false);
});

const filas = readFileSync(join(import.meta.dirname, "../../docs/research/14-experimento-prompt-y-audio/resultados.tsv"), "utf8")
  .trimEnd().split(/\r?\n/).slice(1).map(fila => fila.split("\t"))
  .filter(([, frase]) => ["01-rut-grupos", "02-rut-k", "03-rut-digitos"].includes(frase));

test("18 grabaciones de RUT: etiquetas manuales de 17 aciertos y un error", () => {
  assert.equal(filas.length, 18);
  assert.equal(filas.filter(f => f[8] === "cumplió").length, 17);
  for (const [agente, frase, audio, , dato, transcrito, respuesta, , resultado] of filas) {
    const esperado = dato.replace(/^RUT\s+/i, "");
    const pasa = !(agente === "simple" && frase === "01-rut-grupos" && audio === "escritorio");
    assert.equal(resultado === "cumplió", pasa, `${agente} · ${frase} · ${audio}: etiqueta`);
    assert.equal(pasaElTexto(rut, respuesta, esperado), pasa, respuesta);
    assert.equal(pasaElTexto(rut, transcrito, esperado), pasa, transcrito);
  }
});
