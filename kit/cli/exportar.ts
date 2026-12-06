import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, dirname, resolve } from "node:path";
import { revisarTexto } from "../../despliegue/reglas.mjs";
import { validarIndice, validarResultados } from "../contratos/resultados.ts";
import type { Indice, Resultados } from "../contratos/resultados.ts";

export function textoDelIndice(indice: Indice): string {
  return "window.INDICE = " + JSON.stringify(indice, null, 1) + ";\n";
}
export function textoDeResultados(r: Resultados): string {
  return "window.RESULTADOS = window.RESULTADOS || {};\nwindow.RESULTADOS[" +
    JSON.stringify(r.configuracion.id) + "] = " + JSON.stringify(r) + ";\n";
}
export function leerIndiceJs(texto: string): unknown {
  const m = /^window\.INDICE = ([\s\S]+);\r?\n$/.exec(texto);
  if (!m) throw new Error("Formato de indice.js incorrecto");
  return JSON.parse(m[1]);
}
export function leerResultadosJs(texto: string): { id: string; resultados: unknown } {
  const m = /^window\.RESULTADOS = window\.RESULTADOS \|\| \{\};\r?\nwindow\.RESULTADOS\[("(?:[^"\\]|\\.)*")\] = ([\s\S]+);\r?\n$/.exec(texto);
  if (!m) throw new Error("Formato de resultados JS incorrecto");
  return { id: JSON.parse(m[1]), resultados: JSON.parse(m[2]) };
}

type Audio = { configuracion: string; caso: string; repeticion: number; origen: string };
const idValido = (id: string) => /^[\w-]+$/.test(id);
const avisoAudio = (c: string, caso: string, n: number) => c + "/" + caso + "." + n + ": falta audio del agente";

// Las rutas Windows se escapan al serializar JSON; revisar tambien los textos decodificados.
function revisarDatos(nombre: string, valor: unknown): string[] {
  if (typeof valor === "string") {
    return revisarTexto(nombre, valor).map(h => nombre + ": " + h.regla);
  }
  if (valor && typeof valor === "object") {
    return Object.entries(valor).flatMap(([k, v]) => [...revisarDatos(nombre, k), ...revisarDatos(nombre, v)]);
  }
  return [];
}

export function prepararExportacion(o: {
  indice: Indice;
  resultados: Resultados[];
  audios: Audio[];
  existentes: string[];
  casosConAudio?: string[];
}): { archivos: { nombre: string; texto: string }[]; copias: { origen: string; destino: string }[]; problemas: string[]; avisos: string[] } {
  const archivos: { nombre: string; texto: string }[] = [];
  const copias: { origen: string; destino: string }[] = [];
  const problemas: string[] = [];
  const avisos: string[] = [];
  const errorIndice = validarIndice(o.indice)[0];
  if (errorIndice) problemas.push("indice.json: " + errorIndice);
  for (const [i, r] of o.resultados.entries()) {
    const error = validarResultados(r)[0];
    if (error) problemas.push("resultados[" + i + "]: " + error);
  }
  if (problemas.length) return { archivos, copias, problemas, avisos };

  const entradas = new Map(o.indice.configuraciones.map(c => [c.id, c]));
  const porId = new Map(o.resultados.map(r => [r.configuracion.id, r]));
  if (entradas.size !== o.indice.configuraciones.length || porId.size !== o.resultados.length) problemas.push("IDs de configuracion repetidos");
  for (const c of o.indice.configuraciones) {
    if (!idValido(c.id) || c.id.toLowerCase() === "indice" || c.archivo !== c.id + ".json") {
      problemas.push("indice.json: nombre de configuracion o archivo no valido");
      continue;
    }
    if (c.estado !== "sin-rendir" && !porId.has(c.id)) problemas.push(c.archivo + ": faltan resultados");
  }
  for (const r of o.resultados) {
    if (!entradas.has(r.configuracion.id)) problemas.push("Hay resultados cuyo id no esta en el indice");
  }
  if (problemas.length) return { archivos, copias, problemas, avisos };

  const agregar = (nombre: string, texto: string, datos: unknown) => {
    problemas.push(...revisarTexto(nombre, texto).map(h => nombre + ": " + h.regla));
    problemas.push(...revisarDatos(nombre, datos));
    archivos.push({ nombre, texto });
  };
  agregar("indice.js", textoDelIndice(o.indice), o.indice);
  for (const c of o.indice.configuraciones) {
    if (c.estado === "sin-rendir") continue;
    const r = structuredClone(porId.get(c.id)!);
    for (const caso of r.casos) {
      for (const llamada of caso.llamadas) {
        llamada.audio_agente = null;
        const audio = o.audios.find(a => a.configuracion === c.id && a.caso === caso.id && a.repeticion === llamada.repeticion);
        if (!audio) {
          if (o.casosConAudio?.includes(caso.id)) avisos.push(avisoAudio(c.id, caso.id, llamada.repeticion));
          continue;
        }
        const extension = extname(audio.origen).toLowerCase();
        if (!idValido(caso.id) || !Number.isInteger(llamada.repeticion) || llamada.repeticion < 1 || ![".wav", ".mp3"].includes(extension)) {
          problemas.push("Nombre o extension de audio no valido");
          continue;
        }
        const destino = "audio/" + c.id + "/" + caso.id + "." + llamada.repeticion + extension;
        llamada.audio_agente = "datos/" + destino;
        copias.push({ origen: audio.origen, destino });
      }
    }
    agregar(c.id + ".js", textoDeResultados(r), r);
  }
  const nombres = new Set(archivos.map(a => a.nombre.toLowerCase()));
  if (nombres.size !== archivos.length) problemas.push("Nombres de archivos repetidos");
  for (const nombre of o.existentes) {
    if (!archivos.some(a => a.nombre === nombre)) problemas.push(nombre + ": archivo antiguo; no se reescribira");
  }
  return { archivos, copias, problemas: [...new Set(problemas)], avisos };
}

function leerJson(ruta: string): unknown {
  try { return JSON.parse(readFileSync(ruta, "utf8")); }
  catch { throw new Error("No se pudo leer JSON: " + ruta); }
}
function existentesJs(carpeta: string, prefijo = ""): string[] {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta, { withFileTypes: true }).flatMap(e => {
    const nombre = prefijo + e.name;
    return e.isDirectory() ? existentesJs(join(carpeta, e.name), nombre + "/")
      : extname(e.name).toLowerCase() === ".js" ? [nombre] : [];
  });
}
function principal(args: string[]): number {
  const [carpeta, ...opciones] = args;
  const destino = opciones.find(a => a.startsWith("--destino="))?.slice(10);
  if (!carpeta || carpeta.startsWith("--") || !destino || opciones.some(a => !/^--(?:destino|corridas|audio)=.+$/.test(a))) {
    console.error("Uso: node kit/cli/exportar.ts <resultados> --destino=<carpeta> [--corridas=corridas] [--audio=<caso>,<caso>]");
    return 2;
  }
  const corridas = opciones.find(a => a.startsWith("--corridas="))?.slice(11) ?? "corridas";
  const casosConAudio = opciones.find(a => a.startsWith("--audio="))?.slice(8).split(",") ?? [];
  try {
    const indice = leerJson(join(carpeta, "indice.json")) as Indice;
    const error = validarIndice(indice)[0];
    if (error) throw new Error("indice.json: " + error);
    const resultados: Resultados[] = [];
    const archivos = readdirSync(carpeta).filter(n => n !== "indice.json" && extname(n) === ".json");
    for (const nombre of archivos) {
      const r = leerJson(join(carpeta, nombre)) as Resultados;
      const error = validarResultados(r)[0];
      if (error) throw new Error(nombre + ": " + error);
      if (nombre !== r.configuracion.id + ".json") throw new Error(nombre + ": no corresponde al id");
      resultados.push(r);
    }
    const audios: Audio[] = [];
    for (const r of resultados) {
      if (!idValido(r.configuracion.id)) continue;
      for (const caso of r.casos) {
        if (!casosConAudio.includes(caso.id) || !idValido(caso.id)) continue;
        for (const llamada of caso.llamadas) {
          const repeticion = llamada.repeticion;
          const ruta = join(corridas, r.configuracion.id, caso.id + "." + repeticion + ".traza.json");
          try {
            const traza = leerJson(ruta) as { audio_agente?: unknown };
            if (typeof traza.audio_agente !== "string" || !traza.audio_agente) continue;
            const origen = resolve(dirname(ruta), traza.audio_agente);
            if (!statSync(origen).isFile()) continue;
            audios.push({ configuracion: r.configuracion.id, caso: caso.id, repeticion, origen });
          } catch { /* Una traza o audio ausente no impide exportar. */ }
        }
      }
    }
    const plan = prepararExportacion({ indice, resultados, audios, existentes: existentesJs(destino), casosConAudio });
    if (plan.problemas.length) {
      for (const p of plan.problemas) console.error(p);
      return 1;
    }
    for (const a of plan.avisos) console.warn("Aviso: " + a);
    mkdirSync(destino, { recursive: true });
    for (const a of plan.archivos) writeFileSync(join(destino, a.nombre), a.texto, "utf8");
    for (const c of plan.copias) {
      const ruta = join(destino, c.destino);
      mkdirSync(dirname(ruta), { recursive: true });
      copyFileSync(c.origen, ruta);
    }
    return 0;
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) process.exitCode = principal(process.argv.slice(2));
