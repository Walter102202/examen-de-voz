import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { monto } from "./monto.ts";
import { pasaElTexto, probarEjemplos, validarCorrector } from "../contratos/corrector.ts";

test("monto cumple el contrato y los ejemplos", () => {
  assert.deepEqual(validarCorrector(monto), []);
  assert.deepEqual(probarEjemplos(monto), []);
});

test("pesos, lucas, palos y UF conservan sus unidades y montos exactos", () => {
  for (const [texto, esperado] of [
    ["Le debo 35 lucas del mes pasado", "35000"],
    ["El total de la boleta es 1 250 990 pesos.", "1250990"],
    ["dos palos y medio", "2500000"],
    ["una luca y media", "1500"],
    ["tres coma cinco UF", "3.5uf"],
    ["3,5 UF", "3.5uf"],
    ["$35.000", "35000"],
  ]) {
    assert.equal(monto.extraer(texto).at(-1)?.valor, esperado, texto);
  }
  for (const [texto, esperado] of [["$35.000", "35000"], ["35.000 pesos", "35000"], ["3,5 UF", "3.5uf"]]) {
    assert.equal(monto.normalizar(texto), esperado, texto);
  }
  assert.equal(pasaElTexto(monto, "treinta y cinco pesos", "35000"), false);
  assert.equal(pasaElTexto(monto, "3,5 UF", "3500"), false);
  assert.deepEqual(monto.extraer("RUT 18.765.432-7, teléfono 9 8765 4321, hora 15:15, una gamba"), []);
  assert.deepEqual(monto.extraer("$35.000, no, $36.000"), [
    { valor: "35000", fragmento: "$35.000" },
    { valor: "36000", fragmento: "$36.000" },
  ]);
});

test("monto: las doce llamadas reales y sus transcripciones", () => {
  const tabla = readFileSync(resolve(import.meta.dirname, "../../docs/research/14-experimento-prompt-y-audio/resultados.tsv"), "utf8");
  const filas = tabla.trimEnd().split(/\r?\n/).map(l => l.split("\t")).filter(f => ["04-plata-lucas", "05-plata-monto"].includes(f[1]));
  assert.equal(filas.length, 12);
  for (const [agente, frase, audio, , esperado, transcrito, respuesta] of filas) {
    assert.equal(pasaElTexto(monto, respuesta, esperado), true, `${agente}/${frase}/${audio}: ${respuesta}`);
    assert.equal(pasaElTexto(monto, transcrito, esperado), true, transcrito);
  }
});
