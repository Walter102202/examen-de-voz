import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pasaElTexto, probarEjemplos, validarCorrector } from "../contratos/corrector.ts";
import { telefono } from "./telefono.ts";

test("contrato y ejemplos del corrector", () => {
  assert.deepEqual(validarCorrector(telefono), []);
  assert.deepEqual(probarEjemplos(telefono), []);
  assert.equal(telefono.normalizar("+56 9 8765 4321"), "987654321");
});

test("mismo teléfono con distinta agrupación", () => {
  for (const [texto, agrupacion] of [
    ["nueve, ochenta y siete, sesenta y cinco, cuarenta y tres, veintiuno", "9 87 65 43 21"],
    ["nueve ocho siete, seis cinco cuatro, tres dos uno", "987 654 321"],
    ["nueve, ocho, siete, seis, cinco, cuatro, tres, dos, uno", "9 8 7 6 5 4 3 2 1"],
    ["9 8765 4321", "9 8765 4321"],
    ["987654321", "987654321"],
    ["987 654 321", "987 654 321"],
    ["+56 9 8765 4321", "9 8765 4321"],
    ["+56987654321", "987654321"],
    ["más cincuenta y seis, nueve, ochenta y siete, sesenta y cinco, cuarenta y tres, veintiuno", "9 87 65 43 21"],
  ]) {
    assert.deepEqual(telefono.extraer(texto), [{ valor: "987654321", agrupacion, fragmento: texto }]);
    assert.equal(pasaElTexto(telefono, texto, "987654321"), true);
  }
});

test("ocho y diez dígitos se extraen sin completar ni recortar", () => {
  assert.equal(telefono.extraer("nueve, ocho, siete, seis, cinco, cuatro, tres, dos")[0].valor, "98765432");
  assert.equal(telefono.extraer("nueve, tres, ocho, siete, seis, cinco, cuatro, tres, dos, uno")[0].valor, "9387654321");
  assert.equal(telefono.extraer("81234567")[0].valor, "81234567");
  assert.equal(pasaElTexto(telefono, "9387654321", "987654321"), false);
  assert.deepEqual(telefono.extraer("nueve, ocho, siete"), []);
});

const filas = readFileSync(join(import.meta.dirname, "../../docs/research/14-experimento-prompt-y-audio/resultados.tsv"), "utf8")
  .trimEnd().split(/\r?\n/).slice(1).map(fila => fila.split("\t"))
  .filter(([, frase]) => ["07-telefono-pares", "08-telefono-digitos"].includes(frase));

test("12 grabaciones de teléfono: 11 aciertos, un error y ningún teléfono de a pares", () => {
  assert.equal(filas.length, 12);
  assert.equal(filas.filter(f => f[8] === "cumplió").length, 11);
  assert.equal(filas.filter(f => f[1] === "07-telefono-pares").length, 6);
  for (const [agente, frase, audio, , dato, transcrito, respuesta, , resultado] of filas) {
    const esperado = dato.replace(/^Teléfono\s+/i, "");
    const pasa = !(agente === "detallado" && frase === "07-telefono-pares" && audio === "ruido");
    assert.equal(resultado === "cumplió", pasa, `${agente} · ${frase} · ${audio}: etiqueta`);
    assert.equal(pasaElTexto(telefono, respuesta, esperado), pasa, respuesta);
    assert.equal(pasaElTexto(telefono, transcrito, esperado), pasa, transcrito);
    if (frase === "07-telefono-pares") {
      const extraido = telefono.extraer(respuesta).at(-1);
      assert.ok(extraido, respuesta);
      assert.notEqual(extraido.agrupacion, "9 87 65 43 21", respuesta);
    }
  }
});
