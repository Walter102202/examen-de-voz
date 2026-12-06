import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Caso } from "../contratos/caso.ts";
import { casoMinimo, trazaMinima } from "../contratos/ejemplos/minimos.ts";
import type { Traza } from "../contratos/traza.ts";
import { SIN_JUZGAR } from "../contratos/veredicto.ts";
import { veredictoDeLaLlamada } from "../correctores/llamada.ts";
import { entradaDelJuez, loQueDijoElCliente, NOTA_CORREGIR, NOTA_REPETIR } from "./entrada.ts";
import { bloqueDeLaLlamada } from "./pedido.ts";
import { validarEntradaJuez } from "./tipos.ts";

const EJEMPLOS = join(import.meta.dirname, "..", "contratos", "ejemplos");
const leer = <T>(...partes: string[]): T => JSON.parse(readFileSync(join(...partes), "utf8")) as T;
const contexto = { hoy: "2026-12-07", saludo: { nombre: "Tenca Telecom" }, objetivo: SIN_JUZGAR };

test("la entrada del juez trae el saludo como turno 0 y lo que dijo el cliente de verdad", () => {
  const datos = veredictoDeLaLlamada(trazaMinima, casoMinimo, contexto).datos;
  const entrada = entradaDelJuez({ traza: trazaMinima, caso: casoMinimo, prompt_del_agente: "Eres una asistente.", hoy: "2026-12-07", datos });
  assert.deepEqual(validarEntradaJuez(entrada), []);
  assert.deepEqual(entrada.turnos, [
    { turno: 0, cliente_dijo: null, transcrito: null, agente: trazaMinima.saludo?.texto },
    { turno: 1, cliente_dijo: casoMinimo.turnos[0].texto, transcrito: "Mi RUT es 18765432-7.", agente: trazaMinima.turnos[0].respuesta },
  ]);
  assert.equal(entrada.hoy, "2026-12-07");
  assert.equal(entrada.cierre, "fin");
  assert.equal(entrada.situacion, casoMinimo.situacion);
  assert.deepEqual(entrada.hechos, datos);
  assert.ok(bloqueDeLaLlamada(entrada).includes("<hoy>\n2026-12-07\n</hoy>"));
});

test("en un segundo intento, el cliente dice el texto que corresponde y el juez lo ve anotado", () => {
  const traza = leer<Traza>(EJEMPLOS, "grabadas", "grabada-18", "18-anoto-mal.1.traza.json");
  const caso = leer<Caso>(EJEMPLOS, "casos", "18-anoto-mal.json");
  const entrada = entradaDelJuez({ traza, caso, prompt_del_agente: "Eres una asistente.", datos: [] });
  assert.deepEqual(validarEntradaJuez(entrada), []);
  // La llamada grabada no tiene saludo: el cliente hablo primero.
  assert.deepEqual(entrada.turnos.map((t) => t.turno), [1, 2]);
  assert.equal(entrada.turnos[0].cliente_dijo, caso.turnos[0].texto);
  assert.equal(entrada.turnos[1].cliente_dijo, caso.turnos[0].si_anota_mal?.texto);
  assert.equal(entrada.turnos[1].nota, NOTA_CORREGIR);
  assert.equal(entrada.hoy, undefined);
});

test("si el caso no trae el texto del segundo intento, el cliente repite el mismo", () => {
  const t = { ...trazaMinima.turnos[0], turno: 2, turno_del_caso: 1, variante: "repetir" as const };
  assert.equal(loQueDijoElCliente(casoMinimo, t), casoMinimo.turnos[0].texto);
  const pidio = leer<Caso>(EJEMPLOS, "casos", "18-pidio-repetir.json");
  assert.equal(loQueDijoElCliente(pidio, t), pidio.turnos[0].si_pide_repetir?.texto);
  assert.equal(loQueDijoElCliente(casoMinimo, { ...t, turno_del_caso: 5 }), null);
  const traza = leer<Traza>(EJEMPLOS, "grabadas", "grabada-18", "18-pidio-repetir.1.traza.json");
  const entrada = entradaDelJuez({ traza, caso: pidio, prompt_del_agente: "Eres una asistente.", datos: [] });
  assert.equal(entrada.turnos[1].nota, NOTA_REPETIR);
});

test("las herramientas van con el turno en que se llamaron", () => {
  const traza: Traza = structuredClone(trazaMinima);
  traza.eventos.splice(-2, 0,
    { t_ms: 13500, tipo: "client_tool_call", herramienta: { nombre: "buscar_cliente", parametros: { rut: "18765432-7" } } },
    { t_ms: 13600, tipo: "agent_tool_response", turno: 1, herramienta: { nombre: "buscar_cliente", estado: "ok" } },
  );
  traza.eventos.splice(2, 0, { t_ms: 450, tipo: "client_tool_call", herramienta: { nombre: "saludar" } });
  const entrada = entradaDelJuez({ traza, caso: casoMinimo, prompt_del_agente: "Eres una asistente.", datos: [] });
  assert.deepEqual(entrada.herramientas, [
    { nombre: "saludar", parametros: null, estado: null, turno: 0 },
    { nombre: "buscar_cliente", parametros: { rut: "18765432-7" }, estado: null, turno: 1 },
    { nombre: "buscar_cliente", parametros: null, estado: "ok", turno: 1 },
  ]);
});

test("una traza de otro caso no arma entrada", () => {
  assert.throws(() => entradaDelJuez({ traza: { ...trazaMinima, caso: "otro" }, caso: casoMinimo, prompt_del_agente: "x", datos: [] }), /otro/);
});
