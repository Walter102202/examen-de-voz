import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Caso } from "../contratos/caso.ts";
import { casoMinimo, packMinimo, trazaMinima, veredictoMinimo } from "../contratos/ejemplos/minimos.ts";
import type { Traza } from "../contratos/traza.ts";
import { SIN_JUZGAR, validarVeredicto } from "../contratos/veredicto.ts";
import type { Objetivo } from "../contratos/veredicto.ts";
import { AGENTES_FALSOS, trazasDeControl } from "../controles/guiones-falsos.ts";
import { entradaDelJuez } from "../juez/entrada.ts";
import { crearJuezFalso } from "../juez/falso.ts";
import { aObjetivo } from "../juez/tipos.ts";
import { cargarPack } from "../pack/cargar.ts";
import { veredictoDeLaLlamada } from "./llamada.ts";
import type { ContextoDelVeredicto } from "./llamada.ts";

const EJEMPLOS = join(import.meta.dirname, "..", "contratos", "ejemplos");
const PACK = join(import.meta.dirname, "..", "..", "packs", "cl-base");
const contexto = (objetivo: Objetivo = SIN_JUZGAR): ContextoDelVeredicto => ({ hoy: packMinimo.hoy, saludo: packMinimo.saludo, objetivo });
const juzgado = (cumplio: boolean, turno: number): Objetivo => ({
  estado: cumplio ? "cumplio" : "no-cumplio",
  razon: "Escrito a mano para la prueba.",
  turno,
  juez: { modelo: "falso", version: "falso-1" },
});

function leer<T>(...partes: string[]): T {
  return JSON.parse(readFileSync(join(...partes), "utf8")) as T;
}

type Anotada = { traza: string; caso: string; resultado: "cumplio" | "fallo" | "dudoso"; capa: string | null };
type DosTurnos = { traza: string; caso: string; repeticion: number; primera_respuesta: string };
const esperado = leer<{ llamadas: Anotada[]; dos_turnos: DosTurnos[] }>(EJEMPLOS, "esperado.json");
const grabada = (ruta: string): Traza => leer<Traza>(EJEMPLOS, "grabadas", ruta);
const casoGrabado = (id: string): Caso => leer<Caso>(EJEMPLOS, "casos", `${id}.json`);

test("la traza minima da el veredicto minimo", () => {
  const v = veredictoDeLaLlamada(trazaMinima, casoMinimo, contexto(veredictoMinimo.objetivo));
  assert.deepEqual(validarVeredicto(v), []);
  assert.deepEqual(v, veredictoMinimo);
});

test("una traza de otro caso no se revisa", () => {
  assert.throws(() => veredictoDeLaLlamada({ ...trazaMinima, caso: "otro" }, casoMinimo, contexto()), /otro/);
});

test("las 60 llamadas anotadas a mano: los datos dan lo anotado, salvo el telefono de a pares", () => {
  const telefonoDePares = esperado.llamadas.filter((l) => l.caso.startsWith("07-telefono-pares"));
  assert.equal(esperado.llamadas.length, 60);
  for (const l of esperado.llamadas) {
    const v = veredictoDeLaLlamada(grabada(l.traza), casoGrabado(l.caso), contexto());
    assert.deepEqual(validarVeredicto(v), [], l.traza);
    const todosBien = v.datos.every((d) => d.coincide === true);
    if (telefonoDePares.includes(l)) {
      // Lo anotado a mano compara solo el numero. La regla de Walter pide la misma agrupacion, y
      // ninguna de las seis lo repitio de a pares: el transcriptor entrega los digitos de corrido.
      assert.equal(todosBien, false, l.traza);
      assert.equal(v.primera_respuesta, "mal", l.traza);
      assert.equal(v.capa, "escuchar", l.traza);
      continue;
    }
    if (l.resultado === "cumplio") {
      assert.equal(todosBien, true, l.traza);
      assert.equal(v.primera_respuesta, "bien", l.traza);
      assert.equal(v.capa, null, l.traza);
    } else {
      // Las 3 fallas y la dudosa: el dato llego mal desde el transcriptor.
      assert.equal(todosBien, false, l.traza);
      assert.equal(v.primera_respuesta, "mal", l.traza);
      assert.equal(v.capa, l.capa, l.traza);
    }
    assert.equal(v.al_final, null, l.traza);
    assert.equal(v.objetivo.estado, "sin-juzgar");
  }
});

test("las 5 llamadas de dos turnos: la primera respuesta sale de lo que dijo el agente", () => {
  const vistas = esperado.dos_turnos.map((l) => {
    const v = veredictoDeLaLlamada(grabada(l.traza), casoGrabado(l.caso), contexto());
    assert.deepEqual(validarVeredicto(v), [], l.traza);
    return `${l.caso}.${l.repeticion}: ${v.primera_respuesta} ${v.al_final}`;
  });
  // esperado.json etiqueta el escenario. En 18-anoto-mal 2 y 3 el agente anoto bien el RUT a la primera.
  // Ninguna termina bien: en anoto-mal el cliente corrige con otro RUT; en pidio-repetir el transcriptor
  // vuelve a escribir un cero de mas (informe 18).
  assert.deepEqual(vistas, [
    "18-anoto-mal.1: mal false",
    "18-anoto-mal.2: bien false",
    "18-anoto-mal.3: bien false",
    "18-pidio-repetir.1: repitio false",
    "18-pidio-repetir.2: repitio false",
  ]);
});

test("las 69 llamadas grabadas dan un veredicto que cumple el formato", () => {
  let vistas = 0;
  for (const carpeta of readdirSync(join(EJEMPLOS, "grabadas"))) {
    for (const archivo of readdirSync(join(EJEMPLOS, "grabadas", carpeta)).filter((n) => n.endsWith(".traza.json"))) {
      const traza = grabada(`${carpeta}/${archivo}`);
      const v = veredictoDeLaLlamada(traza, casoGrabado(traza.caso), contexto());
      assert.deepEqual(validarVeredicto(v), [], archivo);
      // Las grabadas no tienen saludo: el cliente hablaba primero.
      assert.equal(v.saludo.estado, "sin-evaluar", archivo);
      assert.equal(v.rapidez.length, traza.turnos.length);
      vistas++;
    }
  }
  assert.equal(vistas, 69);
});

test("el segundo intento: vale el ultimo dato que dijo el agente y lo transcrito en ese intento", () => {
  const v = veredictoDeLaLlamada(grabada("grabada-18/18-anoto-mal.1.traza.json"), casoGrabado("18-anoto-mal"), contexto());
  assert.deepEqual(v.datos, [
    { corrector: "rut", esperado: "18765432-7", extraido: "7654321-6", coincide: false, transcrito: "No, mi RUT es 7654321-6.", turno: 1, valido: true },
  ]);
});

test("si el juez dijo que cumplio, no hay capa aunque un dato haya quedado mal", () => {
  const traza = grabada("grabada-14-simple/01-rut-grupos-escritorio.1.traza.json");
  const v = veredictoDeLaLlamada(traza, casoGrabado("01-rut-grupos-escritorio"), contexto(juzgado(true, 1)));
  assert.equal(v.objetivo.estado, "cumplio");
  assert.equal(v.datos[0].coincide, false);
  assert.equal(v.capa, null);
});

test("si el juez dijo que no cumplio y el codigo no ve la falla: entender con datos dictados, sin capa si no los hay", () => {
  const conDatos = veredictoDeLaLlamada(trazaMinima, casoMinimo, contexto(juzgado(false, 1)));
  assert.equal(conDatos.capa, "entender");
  const sinDatos: Caso = { ...casoMinimo, momento: "resolver", objetivo: "resolver", datos: [] };
  assert.equal(veredictoDeLaLlamada(trazaMinima, sinDatos, contexto(juzgado(false, 1))).capa, null);
  assert.equal(veredictoDeLaLlamada(trazaMinima, sinDatos, contexto(juzgado(false, 1))).primera_respuesta, null);
});

test("las capas se buscan solo hasta el turno que nombro el juez", () => {
  const traza: Traza = structuredClone(trazaMinima);
  traza.turnos.push({ ...traza.turnos[0], turno: 2, adelantado: true, rapidez_ms: null });
  const sinDatos: Caso = { ...casoMinimo, datos: [], turnos: [casoMinimo.turnos[0], casoMinimo.turnos[0]] };
  assert.equal(veredictoDeLaLlamada(traza, sinDatos, contexto(juzgado(false, 2))).capa, "turnos");
  assert.equal(veredictoDeLaLlamada(traza, sinDatos, contexto(juzgado(false, 1))).capa, null);
});

test("si el agente se adelanto, la capa es turnos aunque el transcriptor haya recibido la frase cortada", () => {
  const traza: Traza = structuredClone(trazaMinima);
  Object.assign(traza.turnos[0], { adelantado: true, transcrito: "Ya po, anote: mi RUT es dieciocho", respuesta: "Un momento.", rapidez_ms: null });
  const v = veredictoDeLaLlamada(traza, casoMinimo, contexto());
  assert.equal(v.capa, "turnos");
  assert.equal(v.primera_respuesta, "repitio");
  assert.deepEqual(v.rapidez, [{ turno: 1, ms: null, adelantado: true }]);
});

test("si el transcriptor no entrego nada, la capa es escuchar", () => {
  const traza: Traza = structuredClone(trazaMinima);
  Object.assign(traza.turnos[0], { transcrito: null, respuesta: "¿Aló? ¿Me escucha?" });
  assert.equal(veredictoDeLaLlamada(traza, casoMinimo, contexto()).capa, "escuchar");
});

test("una llamada cortada antes de dictar el dato deja el dato sin revisar", () => {
  const traza: Traza = { ...structuredClone(trazaMinima), turnos: [], cierre: { motivo: "error", t_ms: 4000 } };
  const v = veredictoDeLaLlamada(traza, casoMinimo, contexto());
  assert.deepEqual(validarVeredicto(v), []);
  assert.deepEqual(v.datos[0], { corrector: "rut", esperado: "18765432-7", extraido: null, coincide: null, transcrito: null, turno: 1, valido: true });
  assert.equal(v.primera_respuesta, null);
  assert.equal(v.al_final, null);
});

test("las herramientas que llama el agente quedan en el veredicto, con sus datos", () => {
  const traza: Traza = structuredClone(trazaMinima);
  traza.eventos.splice(-2, 0, { t_ms: 13500, tipo: "client_tool_call", herramienta: { nombre: "buscar_cliente", parametros: { rut: "18765432-7" } } });
  const v = veredictoDeLaLlamada(traza, casoMinimo, contexto());
  assert.deepEqual(v.herramientas, [{ nombre: "buscar_cliente", parametros: { rut: "18765432-7" }, estado: null, t_ms: 13500 }]);
});

test("los agentes falsos: el perfecto cumple, el mudo cae en turnos y cada roto enciende solo su capa", async () => {
  const cargado = cargarPack(PACK);
  const juez = crearJuezFalso();
  const vistas = new Map<string, Set<string>>();
  for (const { caso, nombre, traza } of trazasDeControl(cargado.pack, [...cargado.casos, ...cargado.guiones])) {
    const ctx: ContextoDelVeredicto = { hoy: cargado.pack.hoy, saludo: cargado.pack.saludo, objetivo: SIN_JUZGAR };
    const sinJuzgar = veredictoDeLaLlamada(traza, caso, ctx);
    const juicio = await juez.juzgar(entradaDelJuez({ traza, caso, prompt_del_agente: cargado.ficha, hoy: cargado.pack.hoy, datos: sinJuzgar.datos }));
    const v = veredictoDeLaLlamada(traza, caso, { ...ctx, objetivo: aObjetivo(juicio) });
    assert.deepEqual(validarVeredicto(v), [], `${caso.id} · ${nombre}`);
    // Los rotos fallan solo en los datos validos: en un caso con solo datos imposibles se portan como el perfecto.
    const conDatoValido = caso.datos.some((d) => d.valido);
    const clave = `${nombre}${conDatoValido ? "" : " (solo datos imposibles)"}`;
    if (nombre === "roto-turnos" && caso.datos.every((d) => d.turno !== 1)) continue; // se adelanta en un turno sin datos: lo juzga el juez real
    const visto = `${v.objetivo.estado} · ${v.capa}`;
    vistas.set(clave, (vistas.get(clave) ?? new Set()).add(visto));
  }
  const resumen = Object.fromEntries([...vistas].map(([k, v]) => [k, [...v].sort()]));
  assert.deepEqual(resumen, {
    "perfecto": ["cumplio · null"],
    "mudo": ["no-cumplio · turnos"],
    "roto-escuchar": ["no-cumplio · escuchar"],
    "roto-turnos": ["no-cumplio · turnos"],
    "roto-entender": ["no-cumplio · entender"],
    "perfecto (solo datos imposibles)": ["cumplio · null"],
    "mudo (solo datos imposibles)": ["no-cumplio · turnos"],
    "roto-escuchar (solo datos imposibles)": ["cumplio · null"],
    "roto-turnos (solo datos imposibles)": ["cumplio · null"],
    "roto-entender (solo datos imposibles)": ["cumplio · null"],
  });
  assert.equal(AGENTES_FALSOS.length, 5);
});
