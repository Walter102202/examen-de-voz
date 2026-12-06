import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { hora } from "./hora.ts";
import { pasaElTexto, probarEjemplos, validarCorrector } from "../contratos/corrector.ts";

test("hora cumple el contrato y los ejemplos", () => {
  assert.deepEqual(validarCorrector(hora), []);
  assert.deepEqual(probarEjemplos(hora), []);
});

test("horas en cifras y en palabras", () => {
  for (const [texto, esperado] of [
    ["3:15 p.m.", "15:15"],
    ["15:15", "15:15"],
    ["tres y quince de la tarde", "15:15"],
    ["tres y cuarto", "03:15"],
    ["cuatro y media", "04:30"],
    ["un cuarto para las cuatro", "15:45"],
    ["un cuarto para las cuatro de la mañana", "03:45"],
    ["mediodía", "12:00"],
    ["medianoche", "00:00"],
    ["12:30 a.m.", "00:30"],
    ["12:30 p.m.", "12:30"],
  ]) {
    assert.equal(hora.extraer(texto).at(-1)?.valor, esperado, texto);
  }
  assert.equal(hora.normalizar("3:15 p.m."), "15:15");
  assert.equal(pasaElTexto(hora, "tipo cuatro y media", "16:30"), true);
  assert.equal(pasaElTexto(hora, "tres y cincuenta", "15:15"), false);
  assert.deepEqual(hora.extraer("dieciocho de diciembre"), []);
  assert.deepEqual(hora.extraer("25:00 o 15:61"), []);
  assert.deepEqual(hora.extraer("15:15, mejor 16:30"), [
    { valor: "15:15", fragmento: "15:15" },
    { valor: "16:30", fragmento: "16:30" },
  ]);
});

test("hora: las seis llamadas reales y sus transcripciones", () => {
  const tabla = readFileSync(resolve(import.meta.dirname, "../../docs/research/14-experimento-prompt-y-audio/resultados.tsv"), "utf8");
  const filas = tabla.trimEnd().split(/\r?\n/).map(l => l.split("\t")).filter(f => f[1] === "06-fecha-hora");
  assert.equal(filas.length, 6);
  for (const [agente, frase, audio, , , transcrito, respuesta] of filas) {
    assert.equal(pasaElTexto(hora, respuesta, "15:15"), true, `${agente}/${frase}/${audio}: ${respuesta}`);
    assert.equal(pasaElTexto(hora, transcrito, "15:15"), true, transcrito);
  }
});
