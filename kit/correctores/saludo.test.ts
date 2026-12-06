import assert from "node:assert/strict";
import { test } from "node:test";
import type { Traza } from "../contratos/traza.ts";
import { trazaMinima } from "../contratos/ejemplos/minimos.ts";
import { ejemplosDeSaludo, revisarSaludo, saludoPendiente } from "./saludo.ts";

function conSaludo(texto: string | null): Traza {
  return { ...trazaMinima, saludo: texto === null ? null : { texto, t_ms: 400, fin_reproduccion_t_ms: 4200 } };
}

test("saludo implementado y ejemplos manuales", () => {
  assert.equal(saludoPendiente, false);
  for (const e of ejemplosDeSaludo) {
    const revision = revisarSaludo(conSaludo(e.texto), { nombre: e.ficha });
    // En una llamada del arnés el agente habla primero: si no saluda, no pasa.
    assert.equal(revision.estado, e.se_presenta ? "paso" : "no-paso", e.nombre);
  }
});

test("una llamada grabada sin saludo queda sin evaluar: ahí habló primero el cliente", () => {
  const grabada: Traza = { ...trazaMinima, origen: "grabada", saludo: null };
  assert.equal(revisarSaludo(grabada, { nombre: "Sofía" }).estado, "sin-evaluar");
});

test("compara palabras completas sin mayúsculas, tildes ni signos", () => {
  assert.equal(revisarSaludo(conSaludo("Hola, SOFÍA!"), { nombre: "Sofia" }).estado, "paso");
  assert.equal(revisarSaludo(conSaludo("Hola, Sofiana"), { nombre: "Sofía" }).estado, "no-paso");
  assert.equal(revisarSaludo(conSaludo("Hola, Ana, María"), { nombre: "Ana María" }).estado, "paso");
  assert.equal(revisarSaludo(conSaludo("  ¿? "), { nombre: "Sofía" }).estado, "no-paso");
});

test("los tiempos medidos distinguen hablar primero y hablar encima", () => {
  const traza = conSaludo("Hola, habla Sofía");
  const ficha = { nombre: "Sofía" };
  const saludo = traza.saludo!;
  const primero = traza.turnos[0].envio_inicio_t_ms;
  assert.equal(revisarSaludo({ ...traza, saludo: { ...saludo, fin_reproduccion_t_ms: primero } }, ficha).estado, "paso");
  assert.deepEqual(revisarSaludo({ ...traza, saludo: { ...saludo, fin_reproduccion_t_ms: primero + 1 } }, ficha),
    { estado: "no-paso", motivo: "hablo encima del cliente" });
  assert.deepEqual(revisarSaludo({ ...traza, saludo: { ...saludo, t_ms: primero, fin_reproduccion_t_ms: primero + 1 } }, ficha),
    { estado: "no-paso", motivo: "no hablo primero" });
});
