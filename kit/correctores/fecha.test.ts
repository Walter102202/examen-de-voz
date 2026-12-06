import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fecha } from "./fecha.ts";
import { pasaElTexto, probarEjemplos, validarCorrector } from "../contratos/corrector.ts";

const contexto = { hoy: "2026-12-06" };

test("fecha cumple el contrato y los ejemplos", () => {
  assert.deepEqual(validarCorrector(fecha), []);
  assert.deepEqual(probarEjemplos(fecha), []);
});

test("fechas dichas, escritas y relativas al hoy de la llamada", () => {
  for (const [texto, esperado] of [
    ["el 18 de diciembre a las 3:15 p.m.", "2026-12-18"],
    ["el dieciocho de diciembre a las tres y quince de la tarde", "2026-12-18"],
    ["18/12", "2026-12-18"],
    ["hoy", "2026-12-06"],
    ["mañana", "2026-12-07"],
    ["pasado mañana", "2026-12-08"],
    ["a fin de mes", "2026-12-31"],
    ["para el dieciocho", "2026-12-18"],
    ["para el tres", "2027-01-03"],
    ["el viernes", "2026-12-11"],
    ["dieciocho de noviembre", "2027-11-18"],
    ["31 de febrero", "2027-02-31"],
    ["18/12/2025", "2025-12-18"],
    ["18 de diciembre de 2025", "2025-12-18"],
    ["18 de diciembre a las tres de la mañana", "2026-12-18"],
  ]) {
    assert.equal(fecha.extraer(texto, contexto).at(-1)?.valor, esperado, texto);
  }
  assert.deepEqual(fecha.extraer("18/12"), []);
  assert.deepEqual(fecha.extraer("dieciocho de diciembre"), []);
  assert.equal(fecha.normalizar("18/12/2026"), "2026-12-18");
  assert.equal(fecha.extraer("el domingo", contexto).at(-1)?.valor, "2026-12-13");
  assert.equal(pasaElTexto(fecha, "diecisiete de diciembre", "2026-12-18", contexto), false);
  assert.equal(pasaElTexto(fecha, "31 de febrero", "2027-03-03", contexto), false);
  assert.deepEqual(fecha.extraer("18/12, mejor 19/12", contexto), [
    { valor: "2026-12-18", fragmento: "18/12" },
    { valor: "2026-12-19", fragmento: "19/12" },
  ]);
});

test("fecha: las seis llamadas reales y sus transcripciones", () => {
  const tabla = readFileSync(resolve(import.meta.dirname, "../../docs/research/14-experimento-prompt-y-audio/resultados.tsv"), "utf8");
  const filas = tabla.trimEnd().split(/\r?\n/).map(l => l.split("\t")).filter(f => f[1] === "06-fecha-hora");
  assert.equal(filas.length, 6);
  for (const [agente, frase, audio, , , transcrito, respuesta] of filas) {
    assert.equal(pasaElTexto(fecha, respuesta, "2026-12-18", contexto), true, `${agente}/${frase}/${audio}: ${respuesta}`);
    assert.equal(pasaElTexto(fecha, transcrito, "2026-12-18", contexto), true, transcrito);
  }
});

test("fecha sin mes: el numero manda y se busca desde el hoy del pack", () => {
  const hoy = { hoy: "2026-12-07" };
  for (const [texto, esperado] of [
    ["el jueves diecisiete", "2026-12-17"],
    ["Me acomoda más el jueves diecisiete, a un cuarto para las diez de la mañana.", "2026-12-17"],
    ["el diecisiete", "2026-12-17"],
    ["el martes quince", "2026-12-15"],
    ["para el 17", "2026-12-17"],
    ["el cinco", "2027-01-05"],
    ["el siete", "2026-12-07"],
    ["jueves diecisiete", "2026-12-17"],
    ["el lunes diecisiete", "2026-12-17"],
  ]) {
    assert.deepEqual(fecha.extraer(texto, hoy).map(d => d.valor), [esperado], texto);
  }
  assert.deepEqual(fecha.extraer("tengo diecisiete años", hoy), []);
  assert.deepEqual(fecha.extraer("17", hoy), []);
  assert.deepEqual(fecha.extraer("el diecisiete"), []);
  assert.equal(fecha.extraer("el 31", { hoy: "2026-04-07" }).at(-1)?.valor, "2026-05-31");
});
