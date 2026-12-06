import test from "node:test";
import assert from "node:assert/strict";
import { casoMinimo, resultadosMinimos } from "../contratos/ejemplos/minimos.ts";
import { tresDeTres } from "./tres-de-tres.ts";

const bien = resultadosMinimos.casos[0].llamadas[0];

test("un caso incompleto nunca cuenta como tres de tres", () => {
  for (const llamadas of [[], [bien], [bien, bien]]) {
    assert.deepEqual(tresDeTres(casoMinimo, llamadas), { estado: "sin-rendir", a_la_primera: false, al_final: false });
  }
});

test("los objetivos y los datos se cuentan independientemente", () => {
  const repitio = { ...bien, objetivo: "no-cumplio" as const, primera_respuesta: "repitio" as const, al_final: true };
  assert.deepEqual(tresDeTres(casoMinimo, [bien, bien, repitio]), { estado: "no-cumple", a_la_primera: false, al_final: true });
  assert.deepEqual(tresDeTres(casoMinimo, [bien, bien, { ...repitio, objetivo: "sin-juzgar" }]), { estado: "sin-juzgar", a_la_primera: false, al_final: true });
  assert.deepEqual(tresDeTres(casoMinimo, [bien, bien, bien]), { estado: "cumple", a_la_primera: true, al_final: true });
  assert.equal(tresDeTres(casoMinimo, [bien, bien, { ...repitio, al_final: false }]).al_final, false);
  assert.deepEqual(tresDeTres({ ...casoMinimo, datos: [] }, [bien, bien, bien]), { estado: "cumple", a_la_primera: null, al_final: null });
});
