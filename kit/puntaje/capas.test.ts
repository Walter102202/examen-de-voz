import test from "node:test";
import assert from "node:assert/strict";
import { resultadosMinimos } from "../contratos/ejemplos/minimos.ts";
import type { ResultadoDeCaso } from "../contratos/resultados.ts";
import { capas } from "./capas.ts";

test("una sola capa por caso no cumplido, en orden de repeticion", () => {
  const c = resultadosMinimos.casos[0], l = c.llamadas[0];
  const falla = (capa: typeof l.capa): ResultadoDeCaso => ({
    ...c, estado: "no-cumple",
    llamadas: [{ ...l, repeticion: 3, objetivo: "no-cumplio", capa: "hablar" },
      l, { ...l, repeticion: 2, objetivo: "no-cumplio", capa }],
  });
  assert.deepEqual(capas([c, { ...falla("hablar"), estado: "sin-juzgar" }, falla("escuchar"), falla("turnos"), falla("entender"), falla("hablar"), falla(null)]),
    { escuchar: 1, turnos: 1, entender: 1, hablar: 1, sin_capa: 1 });
});
