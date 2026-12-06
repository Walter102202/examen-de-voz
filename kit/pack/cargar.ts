// El cargador del pack. Lee `pack.yaml`, la ficha, los casos y los guiones, y entrega todo revisado
// contra su formato. Es el unico archivo del kit que lee YAML.
// No exige que los audios existan: eso lo mira el control del pack.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { parse } from "yaml";
import { validarCaso } from "../contratos/caso.ts";
import type { Caso } from "../contratos/caso.ts";
import { esObjeto } from "../contratos/comun.ts";
import { validarConfiguracion } from "../contratos/configuracion.ts";
import type { Configuracion } from "../contratos/configuracion.ts";
import { validarPack } from "../contratos/pack.ts";
import type { Pack } from "../contratos/pack.ts";

/** Lo que no cumple el formato, archivo por archivo. */
export class ErrorDeCarga extends Error {
  problemas: string[];
  constructor(que: string, problemas: string[]) {
    super(`${que}: ${problemas.length} problema(s).\n- ${problemas.join("\n- ")}`);
    this.name = "ErrorDeCarga";
    this.problemas = problemas;
  }
}

export type PackCargado = {
  /** La carpeta del pack. Las rutas de audio de los casos son relativas a ella. */
  carpeta: string;
  pack: Pack;
  /** El texto de la ficha, tal cual. */
  ficha: string;
  /** Los casos del examen: los de `casos/`. */
  casos: Caso[];
  /** Las conversaciones completas de `guiones/`, como la llamada del wifi. Van aparte de los casos. */
  guiones: Caso[];
};

const EXTENSIONES = [".yaml", ".yml", ".json"];

function leerArchivo(ruta: string): unknown {
  const texto = readFileSync(ruta, "utf8");
  return extname(ruta) === ".json" ? JSON.parse(texto) : parse(texto);
}

function archivosDe(carpeta: string): string[] {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta, { withFileTypes: true })
    .filter((e) => e.isFile() && EXTENSIONES.includes(extname(e.name)))
    .map((e) => e.name)
    .sort();
}

function leerCasosCon(carpeta: string, repeticiones: number | undefined, problemas: string[]): Caso[] {
  const casos: Caso[] = [];
  const vistos = new Map<string, string>();
  for (const nombre of archivosDe(carpeta)) {
    let leido: unknown;
    try {
      leido = leerArchivo(join(carpeta, nombre));
    } catch (error) {
      problemas.push(`${nombre}: no se pudo leer (${(error as Error).message.split("\n")[0]})`);
      continue;
    }
    // Un caso puede no traer sus repeticiones: valen las del pack.
    if (esObjeto(leido) && leido.repeticiones === undefined && repeticiones !== undefined) leido.repeticiones = repeticiones;
    const errores = validarCaso(leido);
    if (errores.length > 0) {
      for (const e of errores) problemas.push(`${nombre}: ${e}`);
      continue;
    }
    const caso = leido as Caso;
    const anterior = vistos.get(caso.id);
    if (anterior) {
      problemas.push(`${nombre}: el id «${caso.id}» ya lo usa ${anterior}`);
      continue;
    }
    vistos.set(caso.id, nombre);
    casos.push(caso);
  }
  return casos.sort((a, b) => a.id.localeCompare(b.id));
}

/** Lee una carpeta de casos (YAML o JSON), revisados contra su formato y ordenados por id. Falla con la lista de problemas. */
export function leerCasos(carpeta: string, opciones: { repeticiones?: number } = {}): Caso[] {
  const problemas: string[] = [];
  const casos = leerCasosCon(carpeta, opciones.repeticiones, problemas);
  if (problemas.length > 0) throw new ErrorDeCarga(`Los casos de ${carpeta} no cargan`, problemas);
  return casos;
}

/** Carga un pack completo. Falla con la lista de todo lo que no cumple el formato. */
export function cargarPack(carpeta: string): PackCargado {
  const problemas: string[] = [];
  const rutaDelPack = join(carpeta, "pack.yaml");
  if (!existsSync(rutaDelPack)) throw new ErrorDeCarga(`El pack de ${carpeta} no carga`, ["pack.yaml: no existe"]);

  let leido: unknown;
  try {
    leido = leerArchivo(rutaDelPack);
  } catch (error) {
    throw new ErrorDeCarga(`El pack de ${carpeta} no carga`, [`pack.yaml: no se pudo leer (${(error as Error).message.split("\n")[0]})`]);
  }
  const errores = validarPack(leido);
  if (errores.length > 0) throw new ErrorDeCarga(`El pack de ${carpeta} no carga`, errores.map((e) => `pack.yaml: ${e}`));
  const pack = leido as Pack;

  let ficha = "";
  const rutaDeLaFicha = join(carpeta, pack.ficha);
  if (existsSync(rutaDeLaFicha)) ficha = readFileSync(rutaDeLaFicha, "utf8");
  else problemas.push(`pack.yaml: la ficha «${pack.ficha}» no existe`);

  const casos = leerCasosCon(join(carpeta, "casos"), pack.repeticiones, problemas).map((c) => c);
  const guiones = leerCasosCon(join(carpeta, "guiones"), pack.repeticiones, problemas);
  for (const g of guiones) {
    if (casos.some((c) => c.id === g.id)) problemas.push(`guiones: el id «${g.id}» ya lo usa un caso`);
  }

  if (problemas.length > 0) throw new ErrorDeCarga(`El pack de ${carpeta} no carga`, problemas);
  return { carpeta, pack, ficha, casos, guiones };
}

export type PromptLeido = {
  /** Lo que el agente dice al abrir la llamada, si el archivo lo trae en su cabecera. */
  mensaje_inicial: string | null;
  /** El system prompt: el cuerpo del archivo, sin la cabecera. Es lo que lee el juez. */
  prompt: string;
};

/** Lee un archivo de prompt. Si parte con una cabecera entre lineas `---`, la saca y lee de ahi `mensaje_inicial`. */
export function leerPrompt(ruta: string): PromptLeido {
  const texto = readFileSync(ruta, "utf8").replace(/^﻿/, "");
  const cabecera = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(texto);
  if (!cabecera) return { mensaje_inicial: null, prompt: texto.trim() };
  let datos: unknown = null;
  try {
    datos = parse(cabecera[1]);
  } catch (error) {
    throw new ErrorDeCarga(`El prompt ${ruta} no carga`, [`la cabecera no es YAML (${(error as Error).message.split("\n")[0]})`]);
  }
  const mensaje = esObjeto(datos) && typeof datos.mensaje_inicial === "string" ? datos.mensaje_inicial.trim() : null;
  return { mensaje_inicial: mensaje || null, prompt: texto.slice(cabecera[0].length).trim() };
}

function recorrer(carpeta: string, alVer: (ruta: string, nombre: string) => void): void {
  if (!existsSync(carpeta)) return;
  for (const e of readdirSync(carpeta, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const ruta = join(carpeta, e.name);
    if (e.isDirectory()) {
      if (e.name !== "prompts") recorrer(ruta, alVer);
    } else alVer(ruta, e.name);
  }
}

/** Lee las configuraciones de una carpeta y sus subcarpetas. Se salta `prompts/` y los archivos `.local.json`. */
export function leerConfiguraciones(carpeta: string): Configuracion[] {
  const problemas: string[] = [];
  const configuraciones: Configuracion[] = [];
  recorrer(carpeta, (ruta, nombre) => {
    if (!EXTENSIONES.includes(extname(nombre)) || nombre.endsWith(".local.json")) return;
    let leido: unknown;
    try {
      leido = leerArchivo(ruta);
    } catch (error) {
      problemas.push(`${nombre}: no se pudo leer (${(error as Error).message.split("\n")[0]})`);
      return;
    }
    const errores = validarConfiguracion(leido);
    if (errores.length > 0) for (const e of errores) problemas.push(`${nombre}: ${e}`);
    else configuraciones.push(leido as Configuracion);
  });
  const ids = new Set<string>();
  for (const c of configuraciones) {
    if (ids.has(c.id)) problemas.push(`el id «${c.id}» esta repetido`);
    ids.add(c.id);
  }
  for (const c of configuraciones) {
    if (c.referencia !== null && !ids.has(c.referencia)) problemas.push(`${c.id}: su referencia «${c.referencia}» no existe`);
  }
  if (problemas.length > 0) throw new ErrorDeCarga(`Las configuraciones de ${carpeta} no cargan`, problemas);
  return configuraciones.sort((a, b) => a.prompt.localeCompare(b.prompt) * -1 || a.numero - b.numero);
}
