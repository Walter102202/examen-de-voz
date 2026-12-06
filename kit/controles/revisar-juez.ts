// El control del juez. Antes de juzgar una corrida, el juez rinde llamadas de ejemplo ya etiquetadas
// (juez-ejemplos/). Si se equivoca en una sola, o no responde, la corrida se anula: no se juzga nada.
// Los ejemplos los etiqueto Claude y los revisa Walter. Mitad cumple y mitad no.
//
// Uso:
//   node kit/controles/revisar-juez.ts [--juez=anthropic|falso] [--modelo=<modelo>] [--paralelo=4]
// Con el juez real usa la clave de Anthropic (ANTHROPIC_API_KEY) y gasta 12 llamadas al modelo.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { esObjeto, esTexto } from "../contratos/comun.ts";
import { crearJuezAnthropic } from "../juez/anthropic.ts";
import { crearJuezFalso } from "../juez/falso.ts";
import { enParaleloConCache } from "../juez/paralelo.ts";
import { bloqueDelPrompt } from "../juez/pedido.ts";
import { validarEntradaJuez } from "../juez/tipos.ts";
import type { EntradaJuez, Juez } from "../juez/tipos.ts";
import { lineaDeTokens, sumarTokens } from "../juez/uso.ts";
import type { SumaDeTokens } from "../juez/uso.ts";
import { leerPrompt } from "../pack/cargar.ts";

const RAIZ = join(import.meta.dirname, "..", "..");
export const CARPETA_DE_EJEMPLOS = join(import.meta.dirname, "juez-ejemplos");
/** La configuracion con que se juzgan los ejemplos. No es una de las 14. */
export const CONFIGURACION_DEL_CONTROL = "control-del-juez";

export type EjemploDelJuez = {
  id: string;
  /** Que se prueba: "dato-mal-objetivo-cumplido", "invento"… */
  tipo: string;
  /** Quien lo etiqueto. */
  etiqueta: string;
  esperado: { cumplio: boolean; por_que: string };
  nota_para_walter?: string;
  /** Lo que lee el juez. */
  entrada: EntradaJuez;
};

/**
 * Lee los ejemplos etiquetados. El prompt del agente viene escrito en el ejemplo (`prompt_del_agente`) o
 * es un archivo del repositorio (`prompt_archivo`, relativo a la raiz), del que se toma el cuerpo sin la cabecera.
 * Falla con la lista de todo lo que no cumple.
 */
export function cargarEjemplosDelJuez(carpeta: string = CARPETA_DE_EJEMPLOS, raiz: string = RAIZ): EjemploDelJuez[] {
  const problemas: string[] = [];
  const ejemplos: EjemploDelJuez[] = [];
  const nombres = existsSync(carpeta) ? readdirSync(carpeta).filter((n) => n.endsWith(".json")).sort() : [];
  if (nombres.length === 0) problemas.push(`${carpeta}: no trae ejemplos`);
  for (const nombre of nombres) {
    let x: unknown;
    try {
      x = JSON.parse(readFileSync(join(carpeta, nombre), "utf8").replace(/^﻿/, ""));
    } catch {
      problemas.push(`${nombre}: no es un JSON`);
      continue;
    }
    if (!esObjeto(x)) {
      problemas.push(`${nombre}: no es un objeto`);
      continue;
    }
    const antes = problemas.length;
    const exigir = (condicion: boolean, mensaje: string) => {
      if (!condicion) problemas.push(`${nombre}: ${mensaje}`);
    };
    exigir(x.id === nombre.slice(0, -".json".length), "id: tiene que ser el nombre del archivo");
    exigir(esTexto(x.tipo), "tipo: falta");
    exigir(esTexto(x.etiqueta), "etiqueta: falta quien lo etiqueto");
    const esperado = esObjeto(x.esperado) ? x.esperado : {};
    exigir(typeof esperado.cumplio === "boolean", "esperado.cumplio: true o false");
    exigir(esTexto(esperado.por_que), "esperado.por_que: falta la frase");
    exigir(esTexto(x.prompt_archivo) !== esTexto(x.prompt_del_agente), "trae prompt_archivo o prompt_del_agente, uno de los dos");

    let prompt = esTexto(x.prompt_del_agente) ? x.prompt_del_agente : "";
    if (esTexto(x.prompt_archivo)) {
      const ruta = resolve(raiz, x.prompt_archivo);
      if (existsSync(ruta)) prompt = leerPrompt(ruta).prompt;
      else problemas.push(`${nombre}: prompt_archivo «${x.prompt_archivo}» no existe`);
    }
    const entrada = {
      caso: x.id,
      configuracion: CONFIGURACION_DEL_CONTROL,
      repeticion: 1,
      prompt_del_agente: prompt,
      situacion: x.situacion,
      ...(x.hoy !== undefined ? { hoy: x.hoy } : {}),
      turnos: x.turnos,
      herramientas: x.herramientas,
      hechos: x.hechos,
      ...(x.cierre !== undefined ? { cierre: x.cierre } : {}),
    };
    for (const e of validarEntradaJuez(entrada)) problemas.push(`${nombre}: ${e}`);
    const turnos = Array.isArray(x.turnos) ? x.turnos.map((t) => (esObjeto(t) ? t.turno : null)) : [];
    for (const h of Array.isArray(x.hechos) ? x.hechos : []) {
      exigir(esObjeto(h) && turnos.includes(h.turno), `hechos: el turno ${esObjeto(h) ? String(h.turno) : "?"} no esta en la llamada`);
    }
    if (problemas.length > antes) continue;
    ejemplos.push({
      id: x.id as string,
      tipo: x.tipo as string,
      etiqueta: x.etiqueta as string,
      esperado: { cumplio: esperado.cumplio as boolean, por_que: esperado.por_que as string },
      ...(esTexto(x.nota_para_walter) ? { nota_para_walter: x.nota_para_walter } : {}),
      entrada: entrada as EntradaJuez,
    });
  }
  if (problemas.length > 0) throw new Error(`Los ejemplos del juez no cargan:\n- ${problemas.join("\n- ")}`);
  return ejemplos;
}

export type FalloDelJuez = {
  id: string;
  esperado: boolean;
  /** Lo que dijo el juez. null si no respondio. */
  dijo: boolean | null;
  /** La razon del juez, o el error. */
  razon: string;
};

export type RevisionDelJuez = {
  juez: string;
  /** El modelo y la version de las instrucciones del juez que rindio. null si no respondio ninguna. */
  modelo: string | null;
  version: string | null;
  total: number;
  aciertos: number;
  fallos: FalloDelJuez[];
  /** true si se equivoco en alguno, no respondio alguno o no habia ejemplos: la corrida no se juzga. */
  anulada: boolean;
  /** Los tokens que gasto el control. null si el juez no los informa (el juez falso). */
  tokens: SumaDeTokens | null;
};

/**
 * El juez rinde los ejemplos. No guarda nada. El primero va solo y calienta la cache (las instrucciones y su
 * prompt); despues uno por cada otro prompt de agente, y recien ahi el resto en paralelo.
 */
export async function revisarJuez(juez: Juez, ejemplos: readonly EjemploDelJuez[], opciones: { paralelo?: number } = {}): Promise<RevisionDelJuez> {
  let modelo: string | null = null;
  let version: string | null = null;
  const usos: Array<Record<string, number> | undefined> = [];
  const resultados = await enParaleloConCache(ejemplos, opciones.paralelo ?? 4, (e) => bloqueDelPrompt(e.entrada), async (ejemplo): Promise<FalloDelJuez | null> => {
    try {
      const juicio = await juez.juzgar(ejemplo.entrada);
      usos.push(juicio.uso);
      modelo ??= juicio.juez.modelo;
      version ??= juicio.juez.version;
      return juicio.cumplio === ejemplo.esperado.cumplio ? null : { id: ejemplo.id, esperado: ejemplo.esperado.cumplio, dijo: juicio.cumplio, razon: juicio.razon };
    } catch (error) {
      return { id: ejemplo.id, esperado: ejemplo.esperado.cumplio, dijo: null, razon: (error as Error).message };
    }
  });
  const fallos = resultados.filter((r): r is FalloDelJuez => r !== null);
  return {
    juez: juez.id,
    modelo,
    version,
    total: ejemplos.length,
    aciertos: ejemplos.length - fallos.length,
    fallos,
    anulada: ejemplos.length === 0 || fallos.length > 0,
    tokens: sumarTokens(usos),
  };
}

/** El resultado del control en pocas lineas, para la consola. */
export function describirRevision(r: RevisionDelJuez): string[] {
  const lineas = [`Control del juez (${r.juez}${r.modelo ? `, ${r.modelo}` : ""}${r.version ? `, instrucciones ${r.version}` : ""}): ${r.aciertos} de ${r.total} bien.`];
  for (const f of r.fallos) {
    const dijo = f.dijo === null ? "no respondió" : f.dijo ? "dijo que cumplió" : "dijo que no cumplió";
    lineas.push(`  ${f.id}: se esperaba que ${f.esperado ? "cumpliera" : "no cumpliera"} y ${dijo}. ${f.razon}`);
  }
  lineas.push(r.anulada ? "La corrida se anula: el juez no pasó su control." : "El juez pasó su control.");
  return lineas;
}

const USO = `Uso: node kit/controles/revisar-juez.ts [--juez=anthropic|falso] [--modelo=<modelo>] [--paralelo=4]
El juez rinde las llamadas de ejemplo de kit/controles/juez-ejemplos/. Sale con 1 si se equivoca en alguna.`;

async function principal(args: string[]): Promise<number> {
  const valores: Record<string, string> = {};
  for (const a of args) {
    const m = /^--(juez|modelo|paralelo)=(.+)$/.exec(a);
    if (!m) {
      console.error(`Opcion desconocida: ${a}\n${USO}`);
      return 2;
    }
    valores[m[1]] = m[2];
  }
  const cual = valores.juez ?? "anthropic";
  if (cual !== "anthropic" && cual !== "falso") {
    console.error(`--juez: anthropic o falso, no «${cual}».\n${USO}`);
    return 2;
  }
  try {
    const juez = cual === "falso" ? crearJuezFalso() : crearJuezAnthropic(valores.modelo ? { modelo: valores.modelo } : {});
    const revision = await revisarJuez(juez, cargarEjemplosDelJuez(), { paralelo: Number(valores.paralelo ?? 4) });
    for (const l of describirRevision(revision)) console.log(l);
    if (revision.tokens) console.log(lineaDeTokens(revision.tokens));
    return revision.anulada ? 1 : 0;
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  process.exitCode = await principal(process.argv.slice(2));
}
