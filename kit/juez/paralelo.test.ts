import assert from "node:assert/strict";
import { test } from "node:test";
import { enParalelo, enParaleloConCache } from "./paralelo.ts";

const pausa = () => new Promise<void>((listo) => setImmediate(listo));

/** Corre tareas que anotan cuando empiezan y terminan, y cuantas van a la vez. */
function registro() {
  const eventos: string[] = [];
  let activas = 0;
  let maximo = 0;
  const tarea = async (x: { id: string }) => {
    eventos.push(`inicio ${x.id}`);
    maximo = Math.max(maximo, ++activas);
    await pausa();
    await pausa();
    activas--;
    eventos.push(`fin ${x.id}`);
    return x.id.toUpperCase();
  };
  return { eventos, tarea, maximo: () => maximo };
}

test("enParalelo respeta el tope y el orden de entrada", async () => {
  const r = registro();
  const elementos = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  assert.deepEqual(await enParalelo(elementos, 2, r.tarea), ["A", "B", "C", "D", "E"]);
  assert.equal(r.maximo(), 2);
});

test("con cache: el primero va solo, despues uno por grupo y recien ahi el resto en paralelo", async () => {
  const r = registro();
  // Dos prompts: s (simple) y d (detallado). El primero es s.
  const elementos = ["s1", "s2", "d1", "s3", "d2", "s4", "d3"].map((id) => ({ id, grupo: id[0] }));
  const resultados = await enParaleloConCache(elementos, 4, (x) => x.grupo, r.tarea);
  assert.deepEqual(resultados, ["S1", "S2", "D1", "S3", "D2", "S4", "D3"], "los resultados vuelven en el orden de entrada");
  // El primero termina antes de que empiece cualquier otro: escribe la cache comun.
  assert.deepEqual(r.eventos.slice(0, 2), ["inicio s1", "fin s1"]);
  // Despues va solo d1, el primero del otro prompt, y termina antes que empiece el resto.
  assert.deepEqual(r.eventos.slice(2, 4), ["inicio d1", "fin d1"]);
  // El resto corre en paralelo, con el tope.
  assert.deepEqual(r.eventos.slice(4, 8).sort(), ["inicio d2", "inicio s2", "inicio s3", "inicio s4"]);
  assert.equal(r.maximo(), 4);
});

test("con cache y nada que hacer, o un solo elemento", async () => {
  const r = registro();
  assert.deepEqual(await enParaleloConCache([], 4, () => "x", r.tarea), []);
  assert.deepEqual(await enParaleloConCache([{ id: "a" }], 4, () => "x", r.tarea), ["A"]);
  assert.deepEqual(r.eventos, ["inicio a", "fin a"]);
});
