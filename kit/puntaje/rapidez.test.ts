import test from "node:test";
import assert from "node:assert/strict";
import { trazaMinima } from "../contratos/ejemplos/minimos.ts";
import type { TurnoDeTraza } from "../contratos/traza.ts";
import { rapidez } from "./rapidez.ts";

const traza = (cambios: Partial<TurnoDeTraza>) => ({ ...trazaMinima, turnos: [{ ...trazaMinima.turnos[0], ...cambios }] });
const medida = (ms: number) => traza({ rapidez_ms: ms });

test("mediana y percentil 95 de rango mas cercano", () => {
  assert.equal(rapidez([800, 1200, 1900].map(medida)).mediana_ms, 1200);
  const r = rapidez(Array.from({ length: 20 }, (_, i) => medida(100 * (i + 1))));
  assert.equal(r.mediana_ms, 1050);
  assert.equal(r.lento_de_veinte_ms, 1900);
});

test("solo primer turno: silencios penalizan, adelantos y sin medir no", () => {
  const primera = medida(1000);
  primera.turnos.push({ ...primera.turnos[0], turno: 2, rapidez_ms: 1 });
  assert.deepEqual(rapidez([primera, traza({ primer_audio_t_ms: null, rapidez_ms: null }), medida(7000),
    traza({ adelantado: true, rapidez_ms: null }), traza({ rapidez_ms: null })]),
    { referencia_ms: 500, turnos: 3, mediana_ms: 5000, lento_de_veinte_ms: 5000, adelantados: 1, sin_respuesta: 2 });
  assert.deepEqual(rapidez([{ ...trazaMinima, turnos: [] }]),
    { referencia_ms: 500, turnos: 0, mediana_ms: null, lento_de_veinte_ms: null, adelantados: 0, sin_respuesta: 0 });
});
