import test from "node:test";
import assert from "node:assert/strict";
import { resultadosMinimos } from "../contratos/ejemplos/minimos.ts";
import type { Resultados, EstadoDeCaso } from "../contratos/resultados.ts";
import { comparar, veredictoBinomial } from "./comparar.ts";

test("prueba binomial bilateral exacta", () => {
  assert.equal(veredictoBinomial(16, 4), "mejor");
  assert.equal(veredictoBinomial(4, 16), "peor");
  assert.equal(veredictoBinomial(12, 8), "empate");
  assert.equal(veredictoBinomial(0, 0), "empate");
  assert.equal(veredictoBinomial(5, 0), "empate");
  assert.equal(veredictoBinomial(6, 0), "mejor");
  assert.equal(veredictoBinomial(1100, 0), "mejor");
});

test("solo parejas juzgadas y diferencia de puntajes centrales", () => {
  const r = resultadosMinimos;
  const caso = (id: string, estado: EstadoDeCaso) => ({ ...r.casos[0], id, estado });
  const ref: Resultados = { ...r, puntaje: { ...r.puntaje, valor: 40 }, casos: [caso("a", "no-cumple"), caso("b", "cumple"), caso("c", "sin-juzgar"), caso("d", "cumple")] };
  const actual: Resultados = { ...r, configuracion: { ...r.configuracion, id: "otra", referencia: ref.configuracion.id },
    puntaje: { ...r.puntaje, valor: 70 }, casos: [caso("a", "cumple"), caso("b", "no-cumple"), caso("c", "cumple"), caso("e", "cumple"), caso("d", "sin-rendir")] };
  assert.deepEqual(comparar(actual, ref), { referencia: ref.configuracion.id, solo_esta: 1, solo_referencia: 1, veredicto: "empate", diferencia: 30 });
  assert.equal(comparar(actual), null);
  assert.equal(comparar(ref, actual), null);
  assert.equal(comparar(actual, { ...ref, puntaje: { ...ref.puntaje, valor: null } }), null);
});
