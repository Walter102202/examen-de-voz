import test from "node:test";
import assert from "node:assert/strict";
import { resultadosMinimos } from "../contratos/ejemplos/minimos.ts";
import type { ResultadoDeCaso } from "../contratos/resultados.ts";
import { momentos } from "./momentos.ts";

test("las filas mantienen orden, separan llamadas de casos y distinguen datos no aplicables", () => {
  const c = resultadosMinimos.casos[0], l = c.llamadas[0];
  const completo = { ...c, llamadas: [l, l, l] };
  const fallo: ResultadoDeCaso = { ...c, id: "otro", estado: "no-cumple", a_la_primera: false, al_final: true,
    llamadas: [l, { ...l, primera_respuesta: "repitio", objetivo: "no-cumplio", capa: "turnos" }, { ...l, primera_respuesta: "mal" }] };
  const duda: ResultadoDeCaso = { ...c, momento: "duda", estado: "sin-rendir", a_la_primera: null, al_final: null, llamadas: [] };
  const sinJuez: ResultadoDeCaso = { ...c, momento: "plata", estado: "sin-juzgar", llamadas: [{ ...l, objetivo: "sin-juzgar" }] };
  const filas = momentos([duda, completo, sinJuez, fallo], { duda: "Duda", rut: "RUT", plata: "Plata" });
  assert.deepEqual(filas.map(f => f.momento), ["duda", "rut", "plata"]);
  assert.deepEqual(filas[1], {
    momento: "rut", nombre: "RUT", casos: 2, rendidos: 2, cumplidos: 1, a_la_primera: 1, al_final: 2,
    primera_respuesta: { bien: 4, repitio: 1, mal: 1 }, capas: { escuchar: 0, turnos: 1, entender: 0, hablar: 0, sin_capa: 0 },
  });
  assert.equal(filas[0].cumplidos, null);
  assert.equal(filas[0].a_la_primera, null);
  assert.equal(filas[0].al_final, null);
  assert.equal(filas[0].primera_respuesta, null);
  assert.equal(filas[2].cumplidos, null);
});
