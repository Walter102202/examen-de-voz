// El segundo paso del comando, despues de `llamar` y antes de `informar`. El juez lee cada llamada con el
// system prompt del agente y decide si cumplio su objetivo. Antes, el codigo revisa los datos que el
// cliente dicto y se los informa al juez como hechos.
//
// Guarda el juicio junto a la traza: <corrida>/<caso>.<n>.juicio.json. Una llamada que ya tiene juicio no
// se vuelve a juzgar. Si lo que lee el juez cambio desde entonces, avisa; con --rehacer la juzga de nuevo
// y conserva el juicio anterior adentro del nuevo.
//
// Una carpeta de corrida trae sus trazas y, si la escribio `llamar`, corrida.json con el pack, la
// configuracion (o «agente propio») y la ruta del system prompt. El system prompt sale, en este orden,
// de --prompt, de corrida.json o del `archivo_del_prompt` de la configuracion. El pack, de --pack, de
// corrida.json o de packs/cl-base.
//
// Con el juez real (por defecto) usa la clave de Anthropic, ANTHROPIC_API_KEY, y antes de juzgar rinde su
// control (kit/controles/revisar-juez.ts): si se equivoca en un ejemplo, no se juzga nada. Con --juez=falso
// no sale a la red y no rinde control: sirve para probar, no para poner un puntaje.
//
// Uso:
//   node kit/cli/juzgar.ts --corrida corridas/<nombre>      juzga una corrida
//   node kit/cli/juzgar.ts --todas corridas                 juzga cada subcarpeta con trazas (por defecto)
// Opciones: --juez anthropic|falso, --modelo <modelo>, --prompt <archivo>, --pack <carpeta>,
//           --configuraciones <carpeta>, --paralelo <n> (4), --rehacer, --sin-control.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import type { Caso } from "../contratos/caso.ts";
import { esObjeto, esTexto } from "../contratos/comun.ts";
import { SIN_JUZGAR } from "../contratos/veredicto.ts";
import { cargarEjemplosDelJuez, describirRevision, revisarJuez } from "../controles/revisar-juez.ts";
import type { EjemploDelJuez, RevisionDelJuez } from "../controles/revisar-juez.ts";
import { veredictoDeLaLlamada } from "../correctores/llamada.ts";
import { crearJuezAnthropic } from "../juez/anthropic.ts";
import { entradaDelJuez } from "../juez/entrada.ts";
import { crearJuezFalso } from "../juez/falso.ts";
import { juzgarUnaVez, rutaDelJuicio } from "../juez/guardar.ts";
import { enParaleloConCache } from "../juez/paralelo.ts";
import { bloqueDelPrompt, huellaDeLaEntrada } from "../juez/pedido.ts";
import type { EntradaJuez, Juez, Juicio } from "../juez/tipos.ts";
import { juntarTokens, lineaDeTokens, sumarTokens } from "../juez/uso.ts";
import type { SumaDeTokens } from "../juez/uso.ts";
import { cargarPack, leerConfiguraciones, leerPrompt } from "../pack/cargar.ts";
import type { PackCargado } from "../pack/cargar.ts";
import { leerLlamadas } from "./informar.ts";

const RAIZ = join(import.meta.dirname, "..", "..");
const FIN_DE_TRAZA = ".traza.json";
const ARCHIVO_DE_CORRIDA = "corrida.json";
const AGENTE_PROPIO = "agente propio";

export type OpcionesDeJuzgar = {
  /** Las carpetas de corrida que se juzgan. */
  corridas: readonly string[];
  /** La carpeta del pack. Gana sobre la de corrida.json. */
  pack?: string;
  /** La carpeta de las configuraciones. Cada una dice donde esta su system prompt. */
  configuraciones: string;
  /** Desde donde se leen las rutas `archivo_del_prompt` de las configuraciones. Por defecto, la raiz del repositorio. */
  raiz?: string;
  juez: Juez;
  /** Un archivo de prompt que gana sobre el de corrida.json y el de la configuracion. */
  prompt?: string;
  /** Cuantos juicios a la vez. Por defecto, 4. */
  paralelo?: number;
  /** Juzga de nuevo las llamadas cuya entrada cambio desde su juicio. */
  rehacer?: boolean;
  /** Los ejemplos del control. Si vienen, el juez los rinde antes y, si falla uno, no se juzga nada. */
  control?: readonly EjemploDelJuez[] | null;
  /** Donde se escribe cada linea de avance. Por defecto, nada. */
  avisar?: (linea: string) => void;
};

export type LlamadaJuzgada = {
  /** "<configuracion>/<caso>.<n>". */
  llamada: string;
  /** nuevo: se juzgo ahora. guardado: ya tenia juicio. error: no se pudo juzgar. */
  estado: "nuevo" | "guardado" | "error";
  juicio: Juicio | null;
  /** El juicio guardado se hizo leyendo algo distinto de lo que hoy dice la traza. */
  entrada_cambio: boolean;
  /** El error, si no se pudo juzgar. */
  mensaje: string | null;
};

export type ResultadoDeJuzgar = {
  llamadas: LlamadaJuzgada[];
  /** null si no se rindio control (juez falso, --sin-control o nada que juzgar). */
  control: RevisionDelJuez | null;
  /** true si el control anulo la corrida: no se juzgo nada. */
  anulada: boolean;
  /** Los tokens que gasto el juez ahora: el control y los juicios nuevos. null con el juez falso. */
  tokens: SumaDeTokens | null;
};

/** Lo que juzgar lee de corrida.json. null si la carpeta no lo trae. */
type DatosDeCorrida = { pack: string | null; configuracion: string | null; prompt: string | null };

/** Una ruta de corrida.json: absoluta, o relativa a donde se corre el comando, a la raiz o a la carpeta de la corrida. */
function resolverRuta(ruta: string, carpeta: string): string {
  if (isAbsolute(ruta)) return ruta;
  for (const desde of [process.cwd(), RAIZ, carpeta]) {
    const r = resolve(desde, ruta);
    if (existsSync(r)) return r;
  }
  return resolve(ruta);
}

function leerDatosDeCorrida(carpeta: string): DatosDeCorrida | null {
  const ruta = join(carpeta, ARCHIVO_DE_CORRIDA);
  if (!existsSync(ruta)) return null;
  let x: unknown;
  try {
    x = JSON.parse(readFileSync(ruta, "utf8").replace(/^﻿/, ""));
  } catch {
    throw new Error(`${ruta}: no es un JSON.`);
  }
  if (!esObjeto(x)) throw new Error(`${ruta}: no es un objeto.`);
  const configuracion = esTexto(x.configuracion) && x.configuracion.trim().toLowerCase() !== AGENTE_PROPIO ? x.configuracion : null;
  return {
    pack: esTexto(x.pack) ? resolverRuta(x.pack, carpeta) : null,
    configuracion,
    prompt: esTexto(x.prompt) ? resolverRuta(x.prompt, carpeta) : null,
  };
}

/** Las subcarpetas que traen trazas: cada una es una corrida. */
export function corridasEn(carpeta: string): string[] {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta, { withFileTypes: true })
    .filter((e) => e.isDirectory() && readdirSync(join(carpeta, e.name)).some((n) => n.endsWith(FIN_DE_TRAZA)))
    .map((e) => join(carpeta, e.name))
    .sort();
}

/** Juzga las llamadas de las corridas. No vuelve a juzgar las que ya tienen juicio. */
export async function juzgarCorrida(o: OpcionesDeJuzgar): Promise<ResultadoDeJuzgar> {
  const avisar = o.avisar ?? (() => {});
  const raiz = o.raiz ?? RAIZ;
  const packs = new Map<string, PackCargado>();
  const packDe = (ruta: string): PackCargado => {
    const listo = packs.get(ruta) ?? cargarPack(ruta);
    packs.set(ruta, listo);
    return listo;
  };

  // El system prompt de cada configuracion: el cuerpo del archivo, sin la cabecera. Es lo que lee el juez.
  const prompts = new Map<string, string>();
  const configuraciones = existsSync(o.configuraciones) ? leerConfiguraciones(o.configuraciones) : [];
  const promptDeConfiguracion = (id: string): string | null => {
    if (!prompts.has(id)) {
      const c = configuraciones.find((x) => x.id === id);
      const ruta = c ? resolve(raiz, c.archivo_del_prompt) : null;
      if (ruta && existsSync(ruta)) prompts.set(id, leerPrompt(ruta).prompt);
    }
    return prompts.get(id) ?? null;
  };
  const promptFijo = o.prompt ? leerPrompt(resolve(o.prompt)).prompt : null;

  type Pendiente = { llamada: string; ruta: string; entrada: EntradaJuez };
  const listas: LlamadaJuzgada[] = [];
  const pendientes: Pendiente[] = [];
  for (const carpeta of o.corridas) {
    if (!existsSync(carpeta)) throw new Error(`No existe la carpeta de corrida ${carpeta}.`);
    const datos = leerDatosDeCorrida(carpeta);
    const cargado = packDe(o.pack ?? datos?.pack ?? join(RAIZ, "packs", "cl-base"));
    const casos = new Map<string, Caso>([...cargado.casos, ...cargado.guiones].map((c) => [c.id, c]));
    const { hoy, saludo } = cargado.pack;
    const promptDeCorrida = datos?.prompt ? (existsSync(datos.prompt) ? leerPrompt(datos.prompt).prompt : null) : null;
    if (datos?.prompt && !promptDeCorrida) throw new Error(`${join(carpeta, ARCHIVO_DE_CORRIDA)}: el prompt «${datos.prompt}» no existe.`);

    for (const { ruta, traza, juicio } of leerLlamadas(carpeta, datos?.configuracion ?? null)) {
      const llamada = `${traza.configuracion}/${traza.caso}.${traza.repeticion}`;
      const error = (mensaje: string) => listas.push({ llamada, estado: "error", juicio: null, entrada_cambio: false, mensaje });
      const caso = casos.get(traza.caso);
      if (!caso) {
        error(`el caso «${traza.caso}» no esta en el pack`);
        continue;
      }
      const prompt = promptFijo ?? promptDeCorrida ?? promptDeConfiguracion(traza.configuracion);
      if (!prompt) {
        error(`no se encontro el system prompt de «${traza.configuracion}»: falta en ${ARCHIVO_DE_CORRIDA} y en su configuracion. Usa --prompt <archivo>`);
        continue;
      }
      const hechos = veredictoDeLaLlamada(traza, caso, { hoy, saludo, objetivo: SIN_JUZGAR }).datos;
      const entrada = entradaDelJuez({ traza, caso, prompt_del_agente: prompt, hoy, datos: hechos });
      const cambio = juicio !== null && juicio.huella_entrada !== huellaDeLaEntrada(entrada);
      if (juicio && !(cambio && o.rehacer)) {
        listas.push({ llamada, estado: "guardado", juicio, entrada_cambio: cambio, mensaje: null });
        continue;
      }
      pendientes.push({ llamada, ruta, entrada });
    }
  }

  let control: RevisionDelJuez | null = null;
  if (o.control && pendientes.length > 0) {
    control = await revisarJuez(o.juez, o.control, { paralelo: o.paralelo });
    for (const l of describirRevision(control)) avisar(l);
    if (control.anulada) return { llamadas: listas, control, anulada: true, tokens: control.tokens };
  }

  // La primera pendiente va sola y calienta la cache (instrucciones y prompt del agente); despues una por
  // cada otro prompt y recien ahi el resto en paralelo, leyendo de la cache.
  const juzgadas = await enParaleloConCache(pendientes, o.paralelo ?? 4, (p) => bloqueDelPrompt(p.entrada), async (p): Promise<LlamadaJuzgada> => {
    try {
      const r = await juzgarUnaVez(o.juez, p.entrada, rutaDelJuicio(p.ruta), { rehacer_si_cambio: o.rehacer === true });
      avisar(`${p.llamada}: ${r.juicio.cumplio ? "cumplió" : "no cumplió"} (turno ${r.juicio.turno}). ${r.juicio.razon}`);
      return { llamada: p.llamada, estado: r.nuevo ? "nuevo" : "guardado", juicio: r.juicio, entrada_cambio: r.entrada_cambio, mensaje: null };
    } catch (error) {
      const mensaje = (error as Error).message;
      avisar(`${p.llamada}: no se pudo juzgar. ${mensaje}`);
      return { llamada: p.llamada, estado: "error", juicio: null, entrada_cambio: false, mensaje };
    }
  });

  const llamadas = [...listas, ...juzgadas].sort((a, b) => a.llamada.localeCompare(b.llamada));
  const nuevos = sumarTokens(juzgadas.filter((l) => l.estado === "nuevo").map((l) => l.juicio?.uso));
  return { llamadas, control, anulada: false, tokens: juntarTokens(control?.tokens ?? null, nuevos) };
}

/** El resumen de una corrida juzgada, para la consola. */
export function resumenDeJuzgar(r: ResultadoDeJuzgar): string[] {
  const cuenta = (estado: LlamadaJuzgada["estado"]) => r.llamadas.filter((l) => l.estado === estado).length;
  const lineas: string[] = [];
  for (const l of r.llamadas.filter((x) => x.estado === "error")) lineas.push(`${l.llamada}: ${l.mensaje}`);
  const cambiaron = r.llamadas.filter((l) => l.estado === "guardado" && l.entrada_cambio);
  if (cambiaron.length > 0) {
    lineas.push(`${cambiaron.length} llamada(s) cambiaron desde su juicio y conservan el anterior: ${cambiaron.map((l) => l.llamada).join(", ")}. Para juzgarlas de nuevo, usa --rehacer.`);
  }
  if (r.tokens) lineas.push(lineaDeTokens(r.tokens));
  if (r.anulada) lineas.push("No se juzgó ninguna llamada: el juez no pasó su control.");
  else lineas.push(`Juzgadas ahora: ${cuenta("nuevo")}. Ya tenían juicio: ${cuenta("guardado")}. Con error: ${cuenta("error")}.`);
  return lineas;
}

const USO = `Uso:
  node kit/cli/juzgar.ts --corrida corridas/<nombre>    juzga una corrida
  node kit/cli/juzgar.ts --todas corridas               juzga cada subcarpeta con trazas (por defecto)
Opciones: --juez anthropic|falso, --modelo <modelo>, --prompt <archivo>, --pack <carpeta>,
          --configuraciones <carpeta>, --raiz <carpeta>, --paralelo <n> (4), --rehacer, --sin-control.
Deja <caso>.<n>.juicio.json junto a cada traza y no repite las ya juzgadas.
El juez real usa ANTHROPIC_API_KEY y antes rinde su control.`;

const CON_VALOR = ["corrida", "todas", "pack", "configuraciones", "prompt", "juez", "modelo", "paralelo", "raiz"];
const SIN_VALOR = ["rehacer", "sin-control"];

/** Lee los argumentos: `--opcion valor` o `--opcion=valor`, y las banderas sin valor. */
export function leerArgumentosDeJuzgar(args: string[]): { valores: Record<string, string>; banderas: Set<string> } {
  const valores: Record<string, string> = {};
  const banderas = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(args[i]);
    if (m && SIN_VALOR.includes(m[1]) && m[2] === undefined) {
      banderas.add(m[1]);
      continue;
    }
    if (!m || !CON_VALOR.includes(m[1])) throw new Error(`Opcion desconocida: ${args[i]}`);
    const valor = m[2] ?? args[++i];
    if (valor === undefined || valor === "" || valor.startsWith("--")) throw new Error(`--${m[1]}: falta su valor`);
    if (valores[m[1]] !== undefined) throw new Error(`--${m[1]}: va una sola vez`);
    valores[m[1]] = valor;
  }
  if (valores.corrida !== undefined && valores.todas !== undefined) throw new Error("Va --corrida o --todas, no las dos.");
  const juez = valores.juez ?? "anthropic";
  if (juez !== "anthropic" && juez !== "falso") throw new Error(`--juez: anthropic o falso, no «${juez}».`);
  if (valores.paralelo !== undefined && !(Number.isInteger(Number(valores.paralelo)) && Number(valores.paralelo) >= 1)) {
    throw new Error("--paralelo: un entero de 1 o mas.");
  }
  return { valores, banderas };
}

async function principal(args: string[]): Promise<number> {
  if (args.includes("--ayuda") || args.includes("-h") || args.includes("--help")) {
    console.log(USO);
    return 0;
  }
  let valores: Record<string, string>;
  let banderas: Set<string>;
  try {
    ({ valores, banderas } = leerArgumentosDeJuzgar(args));
  } catch (error) {
    console.error(`${(error as Error).message}\n${USO}`);
    return 2;
  }
  const real = (valores.juez ?? "anthropic") === "anthropic";
  if (real && !process.env.ANTHROPIC_API_KEY) {
    console.error("Falta la variable de entorno ANTHROPIC_API_KEY: el juez real la necesita. Para probar sin red, usa --juez falso.");
    return 1;
  }
  try {
    const juez = real ? crearJuezAnthropic(valores.modelo ? { modelo: valores.modelo } : {}) : crearJuezFalso();
    const corridas = valores.corrida !== undefined ? [resolve(valores.corrida)] : corridasEn(resolve(valores.todas ?? join(RAIZ, "corridas")));
    if (corridas.length === 0) {
      console.error("No hay corridas con trazas que juzgar.");
      return 1;
    }
    const resultado = await juzgarCorrida({
      corridas,
      pack: valores.pack ? resolve(valores.pack) : undefined,
      configuraciones: valores.configuraciones ? resolve(valores.configuraciones) : join(RAIZ, "configuraciones"),
      raiz: valores.raiz ? resolve(valores.raiz) : RAIZ,
      juez,
      prompt: valores.prompt,
      paralelo: Number(valores.paralelo ?? 4),
      rehacer: banderas.has("rehacer"),
      control: real && !banderas.has("sin-control") ? cargarEjemplosDelJuez() : null,
      avisar: (linea) => console.log(linea),
    });
    for (const l of resumenDeJuzgar(resultado)) console.log(l);
    return resultado.anulada || resultado.llamadas.some((l) => l.estado === "error") ? 1 : 0;
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  process.exitCode = await principal(process.argv.slice(2));
}
