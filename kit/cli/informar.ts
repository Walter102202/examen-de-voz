// El tercer paso del comando, despues de `llamar` y `juzgar`. Es gratis, no sale a la red y se
// repite cuantas veces se quiera: lee lo guardado y vuelve a escribir los resultados.
//
// Una carpeta de corrida trae:
//   corrida.json             lo escribe `llamar`: el pack, la configuracion (o «agente propio») y el prompt
//   <caso>.<n>.traza.json    una por llamada
//   <caso>.<n>.juicio.json   lo deja `juzgar` al lado de su traza
// Una llamada sin juicio queda «sin juzgar»; un caso sin todas sus trazas, «sin rendir». No es error.
//
// Arma el veredicto de cada llamada con kit/correctores/llamada.ts y le pasa todo a kit/puntaje/armar.ts.
// Lo que escribe pasa antes por validarResultados() y validarIndice(): si algo no cumple, no escribe nada.
//
// Uso:
//   node kit/cli/informar.ts --corrida corridas/<nombre>             una corrida, como la de un agente propio:
//                                                                    escribe resultados.json en esa carpeta, sin indice
//   node kit/cli/informar.ts --todas corridas --salida <carpeta>     la comparacion de las 14: <id>.json por
//                                                                    configuracion, mas indice.json
// --corridas es otro nombre de --todas. Cada argumento va como --x valor o --x=valor.
// Opciones: --configuraciones <carpeta> (por defecto configuraciones/), --pack <carpeta> (gana sobre corrida.json)
// y, con --todas, --base <id>.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Caso } from "../contratos/caso.ts";
import { esObjeto, esTexto } from "../contratos/comun.ts";
import type { Configuracion } from "../contratos/configuracion.ts";
import { PROPIO, validarIndice, validarResultados } from "../contratos/resultados.ts";
import type { Indice, Resultados } from "../contratos/resultados.ts";
import { validarTraza } from "../contratos/traza.ts";
import type { Traza } from "../contratos/traza.ts";
import { SIN_JUZGAR, validarVeredicto } from "../contratos/veredicto.ts";
import type { Objetivo, Veredicto } from "../contratos/veredicto.ts";
import { revisarSaludo } from "../correctores/saludo.ts";
import type { SaludoEsperado } from "../correctores/saludo.ts";
import { leerJuicio, rutaDelJuicio } from "../juez/guardar.ts";
import { aObjetivo } from "../juez/tipos.ts";
import type { Juicio } from "../juez/tipos.ts";
import { cargarPack, ErrorDeCarga, leerConfiguraciones } from "../pack/cargar.ts";
import type { PackCargado } from "../pack/cargar.ts";
import { armarIndice, armarResultados } from "../puntaje/armar.ts";

const RAIZ = join(import.meta.dirname, "..", "..");
const RUTA_DEL_VEREDICTO = join(RAIZ, "kit", "correctores", "llamada.ts");
const FIN_DE_TRAZA = ".traza.json";
const FIN_DE_TRAZA_INVALIDA = ".traza.invalida.json";
export const ARCHIVO_DE_CORRIDA = "corrida.json";
export const ARCHIVO_DE_RESULTADOS = "resultados.json";
export const AGENTE_PROPIO = "agente propio";

export const FALTA_EL_VEREDICTO =
  "falta kit/correctores/llamada.ts: los datos dictados, la primera respuesta, «al final» y la capa salen sin revisar (en null, no en cero). El puntaje del juez no cambia.";

// ── El veredicto de cada llamada ─────────────────────────────────────────────

/** Lo que necesita el veredicto de una llamada, ademas de la traza y el caso. */
export type ContextoDelVeredicto = {
  /** El hoy del pack: con el se corrigen «mañana» y «pasado mañana». */
  hoy: string;
  saludo: SaludoEsperado;
  /** Lo que decidio el juez, o SIN_JUZGAR si la llamada no tiene juicio. */
  objetivo: Objetivo;
};

export type ArmarVeredicto = (traza: Traza, caso: Caso, contexto: ContextoDelVeredicto) => Veredicto;

/** Carga veredictoDeLaLlamada() de kit/correctores/llamada.ts. null si el archivo no existe; falla si existe y no la trae. */
export async function cargarVeredictoDeLaLlamada(ruta: string = RUTA_DEL_VEREDICTO): Promise<ArmarVeredicto | null> {
  if (!existsSync(ruta)) return null;
  const modulo = (await import(pathToFileURL(ruta).href)) as Record<string, unknown>;
  const funcion = modulo.veredictoDeLaLlamada;
  if (typeof funcion !== "function") throw new Error("kit/correctores/llamada.ts no exporta veredictoDeLaLlamada(traza, caso, contexto).");
  return funcion as ArmarVeredicto;
}

/** El veredicto si faltara kit/correctores/llamada.ts: el objetivo del juez, el saludo, la rapidez y las herramientas. */
export function veredictoSinCorrectores(traza: Traza, contexto: ContextoDelVeredicto): Veredicto {
  return {
    version: 1,
    caso: traza.caso,
    configuracion: traza.configuracion,
    repeticion: traza.repeticion,
    objetivo: contexto.objetivo,
    datos: [],
    primera_respuesta: null,
    al_final: null,
    saludo: revisarSaludo(traza, contexto.saludo),
    capa: null,
    rapidez: traza.turnos.map((t) => ({ turno: t.turno, ms: t.rapidez_ms, adelantado: t.adelantado })),
    herramientas: traza.eventos.flatMap((e) =>
      e.herramienta ? [{ nombre: e.herramienta.nombre, parametros: e.herramienta.parametros ?? null, estado: e.herramienta.estado ?? null, t_ms: e.t_ms }] : [],
    ),
  };
}

// ── Leer una corrida ─────────────────────────────────────────────────────────

/** Lo que `llamar` deja en corrida.json. Nunca el identificador del agente. */
export type DatosDeCorrida = {
  /** La carpeta del pack: absoluta, o relativa a donde se corrio el comando. */
  pack: string;
  /** El id de una configuracion de configuraciones/, o «agente propio». */
  configuracion: string;
  /** La ruta del system prompt. La usa `juzgar`; aqui no se lee. */
  prompt?: string;
};

export type CorridaLeida = {
  carpeta: string;
  /** La carpeta del pack, ya resuelta. */
  pack: string;
  /** El id de la configuracion, o null si es un agente propio. */
  configuracion: string | null;
  /** La ruta del system prompt, tal como viene en corrida.json. null si no viene. */
  prompt: string | null;
};

function leerJson(ruta: string): unknown {
  return JSON.parse(readFileSync(ruta, "utf8").replace(/^﻿/, ""));
}

/** Una ruta de corrida.json: absoluta, o relativa a donde se corre el comando, a la raiz del repositorio o a la carpeta de la corrida. */
function resolverRuta(ruta: string, carpeta: string): string {
  if (isAbsolute(ruta)) return ruta;
  for (const desde of [process.cwd(), RAIZ, carpeta]) {
    const r = resolve(desde, ruta);
    if (existsSync(r)) return r;
  }
  return resolve(ruta);
}

/** Lee corrida.json. Falla si falta o no trae el pack y la configuracion. */
export function leerCorrida(carpeta: string): CorridaLeida {
  const ruta = join(carpeta, ARCHIVO_DE_CORRIDA);
  if (!existsSync(ruta)) throw new Error(`${carpeta}: falta ${ARCHIVO_DE_CORRIDA}. Lo escribe \`llamar\` al partir la corrida.`);
  let leido: unknown;
  try {
    leido = leerJson(ruta);
  } catch {
    throw new Error(`${ruta}: no es un JSON.`);
  }
  const problemas: string[] = [];
  if (!esObjeto(leido)) problemas.push("no es un objeto");
  else {
    if (!esTexto(leido.pack)) problemas.push("pack: falta la carpeta del pack");
    if (!esTexto(leido.configuracion)) problemas.push(`configuracion: falta el id de la configuracion o «${AGENTE_PROPIO}»`);
  }
  if (problemas.length > 0) throw new ErrorDeCarga(`${ruta} no carga`, problemas);
  const datos = leido as DatosDeCorrida;
  return {
    carpeta,
    pack: resolverRuta(datos.pack, carpeta),
    configuracion: datos.configuracion.trim().toLowerCase() === AGENTE_PROPIO ? null : datos.configuracion,
    prompt: esTexto(datos.prompt) ? datos.prompt : null,
  };
}

/** Una llamada guardada: su traza y, si ya paso por `juzgar`, su juicio. */
export type LlamadaGuardada = { ruta: string; traza: Traza; juicio: Juicio | null };

/**
 * Lee las llamadas guardadas en una carpeta de corrida. Todas tienen que ser de la misma configuracion:
 * `configuracion`, o la que traiga la primera si es null. Falla con la lista de lo que no cumple el formato.
 */
export function leerLlamadas(carpeta: string, configuracion: string | null): LlamadaGuardada[] {
  if (!existsSync(carpeta)) return [];
  const problemas: string[] = [];
  const llamadas: LlamadaGuardada[] = [];
  let esperada = configuracion;
  const nombres = readdirSync(carpeta, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(FIN_DE_TRAZA))
    .map((e) => e.name)
    .sort();
  for (const nombre of nombres) {
    const ruta = join(carpeta, nombre);
    let leido: unknown;
    try {
      leido = leerJson(ruta);
    } catch {
      problemas.push(`${nombre}: no es un JSON`);
      continue;
    }
    const errores = validarTraza(leido);
    if (errores.length > 0) {
      for (const e of errores) problemas.push(`${nombre}: ${e}`);
      continue;
    }
    const traza = leido as Traza;
    esperada ??= traza.configuracion;
    if (traza.configuracion !== esperada) {
      problemas.push(`${nombre}: es de la configuracion «${traza.configuracion}» y la corrida es de «${esperada}»`);
      continue;
    }
    let juicio: Juicio | null;
    try {
      juicio = leerJuicio(rutaDelJuicio(ruta));
    } catch (error) {
      problemas.push((error as Error).message);
      continue;
    }
    if (juicio && (juicio.caso !== traza.caso || juicio.configuracion !== traza.configuracion || juicio.repeticion !== traza.repeticion)) {
      problemas.push(`${nombre}: su juicio es de otra llamada (${juicio.configuracion}/${juicio.caso}.${juicio.repeticion})`);
      continue;
    }
    llamadas.push({ ruta, traza, juicio });
  }
  if (problemas.length > 0) throw new ErrorDeCarga(`La corrida de ${carpeta} no carga`, problemas);
  return llamadas;
}

/**
 * La configuracion de un agente propio: no es una de las 14, asi que su prompt, su modelo, su turno y donde
 * corre dicen «propio», los cuatro a la vez, como lo pide el formato de resultados (PROPIO, decision de quien
 * orquesta del 2026-12-06). armar.ts recibe una Configuracion y copia esos cuatro campos tal cual.
 */
export function configuracionPropia(id: string, prompt: string | null = null): Configuracion {
  const propia = {
    id,
    numero: 1,
    nombre: "Agente propio",
    prompt: PROPIO,
    archivo_del_prompt: prompt ?? "(el del agente propio)",
    modelo: PROPIO,
    turno: PROPIO,
    alojamiento: PROPIO,
    cambia: "nada",
    referencia: null,
    agente: id,
  };
  return propia as unknown as Configuracion;
}

// ── Armar los resultados ─────────────────────────────────────────────────────

type Comun = {
  cargado: PackCargado;
  casos: Caso[];
  casoPorId: Map<string, Caso>;
  guiones: Set<string>;
  nombres: Record<string, string>;
  armarVeredicto: ArmarVeredicto | null;
  generado: string;
  avisos: string[];
};

async function prepararComun(pack: string, generado: string, veredicto: ArmarVeredicto | null | undefined, avisos: string[]): Promise<Comun> {
  const cargado = cargarPack(pack);
  const armarVeredicto = veredicto !== undefined ? veredicto : await cargarVeredictoDeLaLlamada();
  if (!armarVeredicto) avisos.push(FALTA_EL_VEREDICTO);
  return {
    cargado,
    // Sin el veredicto de la llamada nadie reviso los datos dictados. Los casos van a armar sin ellos,
    // para que las cifras del codigo salgan en null («no aplica») y no en un cero que no se midio.
    casos: armarVeredicto ? cargado.casos : cargado.casos.map((c) => ({ ...c, datos: [] })),
    casoPorId: new Map(cargado.casos.map((c) => [c.id, c])),
    guiones: new Set(cargado.guiones.map((g) => g.id)),
    nombres: Object.fromEntries(cargado.pack.momentos.map((m) => [m.id, m.nombre])),
    armarVeredicto,
    generado,
    avisos,
  };
}

/** Los resultados de una configuracion, con las llamadas de su carpeta de corrida (o ninguna). */
function resultadosDe(comun: Comun, configuracion: Configuracion, llamadas: LlamadaGuardada[], referencia: Resultados | null): Resultados {
  const { casoPorId, guiones, avisos, armarVeredicto } = comun;
  const { hoy, saludo } = comun.cargado.pack;
  const id = configuracion.id;
  const delExamen = llamadas.filter((l) => casoPorId.has(l.traza.caso));
  const deGuiones = llamadas.filter((l) => guiones.has(l.traza.caso)).length;
  const sueltas = llamadas.length - delExamen.length - deGuiones;
  if (deGuiones > 0) avisos.push(`${id}: ${deGuiones} llamada(s) de conversaciones completas. Van aparte: no suman al puntaje.`);
  if (sueltas > 0) avisos.push(`${id}: ${sueltas} llamada(s) de casos que no estan en el pack. Se saltan.`);
  const sinJuicio = delExamen.filter((l) => l.juicio === null).length;
  if (sinJuicio > 0) avisos.push(`${id}: ${sinJuicio} llamada(s) sin juicio. Quedan sin juzgar: corre \`juzgar\` antes.`);

  const veredictos = delExamen.map((l) => {
    const contexto: ContextoDelVeredicto = { hoy, saludo, objetivo: l.juicio ? aObjetivo(l.juicio) : SIN_JUZGAR };
    const caso = casoPorId.get(l.traza.caso) as Caso;
    const v = armarVeredicto ? armarVeredicto(l.traza, caso, contexto) : veredictoSinCorrectores(l.traza, contexto);
    const errores = validarVeredicto(v);
    if (errores.length > 0) throw new ErrorDeCarga(`El veredicto de ${id}/${l.traza.caso}.${l.traza.repeticion} no cumple el formato`, errores);
    return v;
  });

  const r = armarResultados(configuracion, comun.casos, delExamen.map((l) => l.traza), veredictos, comun.nombres, comun.cargado.pack.alcance, comun.generado, referencia);
  const errores = validarResultados(r);
  if (errores.length > 0) throw new ErrorDeCarga(`Los resultados de ${id} no cumplen el formato`, errores);
  return r;
}

function invalidasEn(carpeta: string): number {
  return existsSync(carpeta) ? readdirSync(carpeta).filter((n) => n.endsWith(FIN_DE_TRAZA_INVALIDA)).length : 0;
}

/** La base del indice: la que se pide, o la base del prompt simple, o la primera sin referencia. */
export function elegirBase(configuraciones: readonly Configuracion[], pedida?: string): string {
  if (pedida !== undefined) {
    if (!configuraciones.some((c) => c.id === pedida)) throw new Error(`--base: no hay una configuracion «${pedida}».`);
    return pedida;
  }
  const sinReferencia = configuraciones.filter((c) => c.referencia === null);
  const base = sinReferencia.find((c) => c.prompt === "simple") ?? sinReferencia[0] ?? configuraciones[0];
  return base.id;
}

type OpcionesComunes = {
  /** La carpeta de las configuraciones. Por defecto, configuraciones/ en la raiz. */
  configuraciones?: string;
  /** La carpeta del pack. Gana sobre la de corrida.json. */
  pack?: string;
  /** Fecha y hora de calculo. La pone quien llama: ninguna funcion de aqui mira el reloj. */
  generado: string;
  /** Solo para pruebas: el veredicto de la llamada. Si falta, se carga de kit/correctores/llamada.ts. */
  veredicto?: ArmarVeredicto | null;
};

export type InformeDeCorrida = { resultados: Resultados; avisos: string[] };

/** Los resultados de una sola corrida, sin escribir nada. No se compara con su referencia: eso lo hace --todas. */
export async function armarInformeDeCorrida(o: OpcionesComunes & { corrida: string }): Promise<InformeDeCorrida> {
  const corrida = leerCorrida(o.corrida);
  const avisos: string[] = [];
  const comun = await prepararComun(o.pack ?? corrida.pack, o.generado, o.veredicto, avisos);
  const llamadas = leerLlamadas(o.corrida, corrida.configuracion);
  let configuracion: Configuracion;
  if (corrida.configuracion === null) {
    configuracion = configuracionPropia(llamadas[0]?.traza.configuracion ?? basename(o.corrida), corrida.prompt);
  } else {
    const encontrada = leerConfiguraciones(o.configuraciones ?? join(RAIZ, "configuraciones")).find((c) => c.id === corrida.configuracion);
    if (!encontrada) throw new Error(`${join(o.corrida, ARCHIVO_DE_CORRIDA)}: no hay una configuracion «${corrida.configuracion}».`);
    configuracion = encontrada;
  }
  const invalidas = invalidasEn(o.corrida);
  if (invalidas > 0) avisos.push(`${configuracion.id}: ${invalidas} traza(s) invalida(s) (${FIN_DE_TRAZA_INVALIDA}). No entran: hay que mirarlas.`);
  return { resultados: resultadosDe(comun, configuracion, llamadas, null), avisos };
}

export type InformeDeTodas = {
  /** Uno por configuracion: las de configuraciones/ en su orden y, al final, los agentes propios. */
  resultados: Resultados[];
  indice: Indice;
  avisos: string[];
};

/** Los resultados de todas las corridas de una carpeta, cada uno frente a su referencia, y el indice. Sin escribir nada. */
export async function armarInformeDeTodas(o: OpcionesComunes & { todas: string; base?: string }): Promise<InformeDeTodas> {
  const avisos: string[] = [];
  const subcarpetas = existsSync(o.todas)
    ? readdirSync(o.todas, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(o.todas, e.name)).sort()
    : [];
  const corridas: CorridaLeida[] = [];
  for (const carpeta of subcarpetas) {
    if (existsSync(join(carpeta, ARCHIVO_DE_CORRIDA))) corridas.push(leerCorrida(carpeta));
    else if (readdirSync(carpeta).some((n) => n.endsWith(FIN_DE_TRAZA))) avisos.push(`${basename(carpeta)}: trae trazas pero no ${ARCHIVO_DE_CORRIDA}. Se salta.`);
  }

  const packs = [...new Set(corridas.map((c) => c.pack))];
  if (!o.pack && packs.length > 1) throw new Error(`Las corridas de ${o.todas} son de packs distintos (${packs.join(", ")}): se comparan solo las del mismo examen.`);
  const comun = await prepararComun(o.pack ?? packs[0] ?? join(RAIZ, "packs", "cl-base"), o.generado, o.veredicto, avisos);

  const configuraciones = leerConfiguraciones(o.configuraciones ?? join(RAIZ, "configuraciones"));
  const carpetaDe = new Map<string, string>();
  const propias: { configuracion: Configuracion; llamadas: LlamadaGuardada[] }[] = [];
  for (const corrida of corridas) {
    if (corrida.configuracion === null) {
      const llamadas = leerLlamadas(corrida.carpeta, null);
      propias.push({ configuracion: configuracionPropia(llamadas[0]?.traza.configuracion ?? basename(corrida.carpeta), corrida.prompt), llamadas });
      continue;
    }
    if (!configuraciones.some((c) => c.id === corrida.configuracion)) {
      throw new Error(`${join(corrida.carpeta, ARCHIVO_DE_CORRIDA)}: no hay una configuracion «${corrida.configuracion}».`);
    }
    const otra = carpetaDe.get(corrida.configuracion);
    if (otra) throw new Error(`Dos corridas de «${corrida.configuracion}»: ${basename(otra)} y ${basename(corrida.carpeta)}. Deja una sola en ${o.todas}.`);
    carpetaDe.set(corrida.configuracion, corrida.carpeta);
  }
  const todas = [...configuraciones, ...propias.map((p) => p.configuracion)];
  const ids = new Set<string>();
  for (const c of todas) {
    if (ids.has(c.id)) throw new Error(`El id «${c.id}» esta dos veces entre las configuraciones y los agentes propios.`);
    ids.add(c.id);
  }

  const porId = new Map(configuraciones.map((c) => [c.id, c]));
  const hechos = new Map<string, Resultados>();
  const enCurso = new Set<string>();
  const armar = (c: Configuracion): Resultados => {
    const listo = hechos.get(c.id);
    if (listo) return listo;
    if (enCurso.has(c.id)) throw new Error(`${c.id}: su referencia da la vuelta y vuelve a ella.`);
    enCurso.add(c.id);
    // La referencia va primero: la comparacion necesita sus resultados.
    const referencia = c.referencia === null ? null : armar(porId.get(c.referencia) as Configuracion);
    const carpeta = carpetaDe.get(c.id);
    if (carpeta) {
      const invalidas = invalidasEn(carpeta);
      if (invalidas > 0) avisos.push(`${c.id}: ${invalidas} traza(s) invalida(s) (${FIN_DE_TRAZA_INVALIDA}). No entran: hay que mirarlas.`);
    }
    const r = resultadosDe(comun, c, carpeta ? leerLlamadas(carpeta, c.id) : [], referencia);
    enCurso.delete(c.id);
    hechos.set(c.id, r);
    return r;
  };
  const resultados = [...configuraciones.map(armar), ...propias.map((p) => resultadosDe(comun, p.configuracion, p.llamadas, null))];

  const indice = armarIndice(resultados, comun.cargado.pack.id, elegirBase(todas, o.base), comun.cargado.pack.alcance, o.generado, todas);
  const errores = validarIndice(indice);
  if (errores.length > 0) throw new ErrorDeCarga("El indice no cumple el formato", errores);
  return { resultados, indice, avisos };
}

// ── Escribir ─────────────────────────────────────────────────────────────────

function escribirJson(ruta: string, valor: unknown): string {
  writeFileSync(ruta, JSON.stringify(valor, null, 2) + "\n", "utf8");
  return ruta;
}

/** Arma los resultados de una corrida y los escribe en <corrida>/resultados.json. */
export async function informarCorrida(o: OpcionesComunes & { corrida: string }): Promise<InformeDeCorrida & { escritos: string[] }> {
  const informe = await armarInformeDeCorrida(o);
  return { ...informe, escritos: [escribirJson(join(o.corrida, ARCHIVO_DE_RESULTADOS), informe.resultados)] };
}

/** Arma los resultados de todas las corridas y los escribe en `salida`: <id>.json por configuracion e indice.json. */
export async function informarTodas(o: OpcionesComunes & { todas: string; salida: string; base?: string }): Promise<InformeDeTodas & { escritos: string[] }> {
  const informe = await armarInformeDeTodas(o);
  mkdirSync(o.salida, { recursive: true });
  const escritos = informe.resultados.map((r) => escribirJson(join(o.salida, `${r.configuracion.id}.json`), r));
  escritos.push(escribirJson(join(o.salida, "indice.json"), informe.indice));
  return { ...informe, escritos };
}

// ── El comando ───────────────────────────────────────────────────────────────

/** Una linea por configuracion, para la consola. */
export function resumen(r: Resultados): string {
  const p = r.puntaje;
  const puntaje = p.valor === null ? "sin puntaje" : `puntaje ${p.valor}${p.margen ? ` (entre ${p.margen.desde} y ${p.margen.hasta})` : ""}, ${p.etiqueta?.texto}`;
  return `${r.configuracion.id}: ${r.estado}; ${p.rendidos} de ${p.casos} casos rendidos, ${p.juzgados} juzgados; ${puntaje}.`;
}

const segundos = (ms: number): string => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
const NOMBRES_DE_CAPAS: Record<string, string> = { escuchar: "Escuchar", turnos: "Turnos", entender: "Entender y responder", hablar: "Hablar" };

/** El informe de una corrida para la consola: los tres niveles, siempre en este orden, y la rapidez aparte. */
export function informeEnTexto(r: Resultados): string {
  const p = r.puntaje;
  const llamadas = r.casos.reduce((n, c) => n + c.llamadas.length, 0);
  const l: string[] = [`${r.configuracion.nombre} (${r.configuracion.id}) · ${p.casos} casos · ${p.rendidos} rendidos · ${llamadas} llamadas`, ""];

  l.push(`1. Cumplió el objetivo, 3 de 3   ${p.juzgados ? `${p.cumplidos} de ${p.juzgados}` : "sin juzgar"}   lo decide el juez`);
  if (p.valor === null) l.push("   Sin puntaje: falta el juicio de las llamadas. Corre `juzgar` y vuelve a informar.");
  else {
    l.push(`   Puntaje ${p.valor} de 100${p.margen ? `  entre ${p.margen.desde} y ${p.margen.hasta}` : ""}  ${p.etiqueta?.texto ?? ""}`);
    if (p.aviso) l.push(`   ${p.aviso}`);
  }
  l.push(`   ${r.alcance}`);
  const primeras = r.momentos.filter((m) => m.primera_respuesta !== null);
  if (primeras.length > 0) {
    const suma = (k: "bien" | "repitio" | "mal") => primeras.reduce((n, m) => n + (m.primera_respuesta?.[k] ?? 0), 0);
    l.push(`   Primera respuesta: lo anotó bien ${suma("bien")} · pidió repetir ${suma("repitio")} · lo anotó mal ${suma("mal")}`);
  }

  l.push("", "2. Por momento, a la primera y al final");
  l.push(`   Saludo  ${r.saludo.pasaron} de ${r.saludo.llamadas} llamadas`);
  for (const m of r.momentos) {
    const cumplio = m.cumplidos === null ? "sin juzgar" : `cumplió ${m.cumplidos} de ${m.casos}`;
    const datos = m.a_la_primera === null ? "" : `  ·  a la primera ${m.a_la_primera} de ${m.casos}  ·  al final ${m.al_final} de ${m.casos}`;
    l.push(`   ${m.nombre}  ${cumplio}${datos}`);
  }

  const caidos = Object.values(r.capas).reduce((n, x) => n + x, 0);
  l.push("", `3. Qué capa se cayó primero, en ${caidos} casos`);
  l.push(`   ${Object.entries(NOMBRES_DE_CAPAS).map(([k, nombre]) => `${nombre} ${r.capas[k as keyof typeof r.capas]}`).join(" · ")} · sin capa ${r.capas.sin_capa}`);

  const v = r.rapidez;
  l.push("", "Aparte, rapidez al contestar (primer turno de cada llamada)");
  l.push(v.mediana_ms === null
    ? "   Sin turnos medidos"
    : `   Mediana ${segundos(v.mediana_ms)} · lento de cada veinte ${segundos(v.lento_de_veinte_ms ?? v.mediana_ms)} · referencia ${segundos(v.referencia_ms)}`);
  l.push(`   Se adelantó en ${v.adelantados} turnos · sin respuesta en ${v.sin_respuesta}`);
  return l.join("\n");
}

const USO = `Uso:
  node kit/cli/informar.ts --corrida corridas/<nombre>            escribe resultados.json en esa carpeta
  node kit/cli/informar.ts --todas corridas --salida <carpeta>    <id>.json por configuracion, mas indice.json
--corridas es otro nombre de --todas. Cada argumento va como --x valor o --x=valor.
Opciones: --configuraciones <carpeta>, --pack <carpeta> y, con --todas, --base <id>.
Lee las trazas y los juicios guardados. Gratis y sin red.`;

const OPCIONES = ["corrida", "todas", "corridas", "salida", "configuraciones", "pack", "base"];
/** --corridas es otro nombre de --todas. */
const SINONIMOS: Record<string, string> = { corridas: "todas" };

/** Lee los argumentos: `--opcion valor` o `--opcion=valor`. */
export function leerArgumentos(args: string[]): Record<string, string> {
  const valores: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const m = /^--([a-z]+)(?:=(.*))?$/.exec(args[i]);
    if (!m || !OPCIONES.includes(m[1])) throw new Error(`Opcion desconocida: ${args[i]}`);
    const nombre = SINONIMOS[m[1]] ?? m[1];
    const valor = m[2] ?? args[++i];
    if (valor === undefined || valor === "" || valor.startsWith("--")) throw new Error(`--${m[1]}: falta su valor`);
    if (valores[nombre] !== undefined) throw new Error(`--${nombre}: va una sola vez`);
    valores[nombre] = valor;
  }
  if ((valores.corrida === undefined) === (valores.todas === undefined)) throw new Error("Va --corrida o --todas, una de las dos.");
  if (valores.corrida !== undefined && (valores.salida !== undefined || valores.base !== undefined)) {
    throw new Error("--salida y --base van solo con --todas: --corrida escribe resultados.json en su carpeta.");
  }
  if (valores.todas !== undefined && valores.salida === undefined) throw new Error("--todas necesita --salida <carpeta>.");
  return valores;
}

async function principal(args: string[]): Promise<number> {
  if (args.includes("--ayuda") || args.includes("-h") || args.includes("--help")) {
    console.log(USO);
    return 0;
  }
  let v: Record<string, string>;
  try {
    v = leerArgumentos(args);
  } catch (error) {
    console.error(`${(error as Error).message}\n${USO}`);
    return 2;
  }
  const comunes = {
    configuraciones: v.configuraciones ? resolve(v.configuraciones) : undefined,
    pack: v.pack ? resolve(v.pack) : undefined,
    generado: new Date().toISOString(),
  };
  try {
    const informe =
      v.corrida !== undefined
        ? await informarCorrida({ ...comunes, corrida: resolve(v.corrida) })
        : await informarTodas({ ...comunes, todas: resolve(v.todas), salida: resolve(v.salida), base: v.base });
    for (const a of informe.avisos) console.warn(`Aviso: ${a}`);
    if ("indice" in informe) for (const r of informe.resultados) console.log(resumen(r));
    else console.log(informeEnTexto(informe.resultados));
    const donde = relative(process.cwd(), v.corrida !== undefined ? informe.escritos[0] : resolve(v.salida)) || ".";
    console.log(`Listo: ${informe.escritos.length} archivo(s) en ${donde}.`);
    return 0;
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  process.exitCode = await principal(process.argv.slice(2));
}
