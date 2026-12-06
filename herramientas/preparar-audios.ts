// Prepara los audios del cliente de un pack, en dos pasos. Sin red y sin creditos.
// 1. `lista`: junta los audios que citan los casos y los guiones y escribe `audio/voces.json`,
//    la entrada de voces.ts, que deja los limpios en `audio/limpio/<nombre>.wav`.
// 2. `degradar`: pasa cada limpio por degradar.ts (escritorio, telefono y ruido) y revisa que
//    exista cada audio que citan los casos.
import { existsSync, readdirSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { AUDIOS } from "../kit/contratos/caso.ts";
import type { AudioDelCliente, Caso } from "../kit/contratos/caso.ts";
import { esObjeto } from "../kit/contratos/comun.ts";
import { cargarPack } from "../kit/pack/cargar.ts";
import type { PackCargado } from "../kit/pack/cargar.ts";
import { degradar } from "./degradar.ts";

/** Las voces del informe 14. Sus identificadores van en `audio/voces-del-pack.json`, no aqui. */
export const VOCES = ["Carlos", "Lore"] as const;
export type NombreDeVoz = (typeof VOCES)[number];

/** Frases con voz fija: la misma que tuvieron en el informe 14. Las demas se alternan. */
export const VOZ_FIJA: Record<string, NombreDeVoz> = {
  "rut-01": "Carlos",
  "rut-03": "Carlos",
  "telefono-01": "Carlos",
  "rut-02": "Lore",
  "telefono-02": "Lore",
};

export const ARCHIVO_DE_VOCES = "voces-del-pack.json";
export const ARCHIVO_DE_LISTA = "voces.json";

/** Un audio limpio que hay que generar: uno por nombre, sin la condicion. */
export type AudioLimpio = { nombre: string; texto: string; frase: string; voz: NombreDeVoz };

/** Un elemento de `voces.json`, la entrada de voces.ts. */
export type FraseDeVoces = { id: string; texto: string; voz: string };

/** Lo que manda un degradador: el de degradar.ts o uno falso en las pruebas. */
export type Degradador = (entrada: string, carpeta: string) => Promise<void>;

const RUTA = new RegExp(`^audio/(${AUDIOS.join("|")})/([^/]+)\\.wav$`);

/** Separa `audio/<condicion>/<nombre>.wav`. Devuelve null si la ruta no tiene esa forma. */
export function separarRuta(ruta: string): { condicion: string; nombre: string } | null {
  const partes = RUTA.exec(ruta.replaceAll("\\", "/"));
  return partes ? { condicion: partes[1], nombre: partes[2] } : null;
}

/** Todos los audios que cita un caso: cada turno, y lo que sale si el agente pide repetir o anota mal. */
export function audiosDelCaso(caso: Caso): AudioDelCliente[] {
  const audios: AudioDelCliente[] = [];
  for (const turno of caso.turnos) {
    audios.push({ texto: turno.texto, audio: turno.audio });
    if (turno.si_pide_repetir) audios.push(turno.si_pide_repetir);
    if (turno.si_anota_mal) audios.push(turno.si_anota_mal);
  }
  return audios;
}

/** Una voz por frase: las fijas con la suya y las demas alternando, en el orden en que aparecen. */
export function repartirVoces(frases: string[]): Map<string, NombreDeVoz> {
  const reparto = new Map<string, NombreDeVoz>();
  let siguiente = 0;
  for (const frase of frases) {
    if (reparto.has(frase)) continue;
    if (Object.hasOwn(VOZ_FIJA, frase)) {
      reparto.set(frase, VOZ_FIJA[frase]);
    } else {
      reparto.set(frase, VOCES[siguiente % VOCES.length]);
      siguiente++;
    }
  }
  return reparto;
}

/** Junta los audios limpios de los casos y los guiones. Un nombre con dos textos o dos voces es un problema. */
export function juntarAudios(pack: Pick<PackCargado, "casos" | "guiones">): { limpios: AudioLimpio[]; problemas: string[] } {
  const problemas: string[] = [];
  const todos = [...pack.casos, ...pack.guiones];
  const reparto = repartirVoces(todos.map((c) => c.frase));
  const porNombre = new Map<string, AudioLimpio & { caso: string }>();
  for (const caso of todos) {
    const voz = reparto.get(caso.frase)!;
    for (const audio of audiosDelCaso(caso)) {
      const partes = separarRuta(audio.audio);
      if (!partes) {
        problemas.push(`${caso.id}: la ruta «${audio.audio}» no tiene la forma audio/<${AUDIOS.join("|")}>/<nombre>.wav`);
        continue;
      }
      const texto = audio.texto.trim();
      const clave = partes.nombre.toLowerCase();
      const anterior = porNombre.get(clave);
      if (!anterior) {
        porNombre.set(clave, { nombre: partes.nombre, texto, frase: caso.frase, voz, caso: caso.id });
      } else if (anterior.nombre !== partes.nombre) {
        problemas.push(`${caso.id}: «${partes.nombre}» y «${anterior.nombre}» (de ${anterior.caso}) solo cambian en mayusculas`);
      } else if (anterior.texto !== texto) {
        problemas.push(`${caso.id}: el audio «${partes.nombre}» tiene dos textos distintos: «${texto}» y, en ${anterior.caso}, «${anterior.texto}»`);
      } else if (anterior.voz !== voz) {
        problemas.push(`${caso.id}: el audio «${partes.nombre}» le toca a ${voz} por su frase y a ${anterior.voz} en ${anterior.caso}`);
      }
    }
  }
  const limpios = [...porNombre.values()]
    .map(({ caso: _caso, ...limpio }) => limpio)
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  return { limpios, problemas };
}

/** Lee los identificadores de las voces que se usan. Un nombre que falta o viene vacio es un problema. */
export async function leerVoces(
  carpetaDelPack: string,
  usadas: readonly NombreDeVoz[],
): Promise<{ ids: Partial<Record<NombreDeVoz, string>>; problemas: string[] }> {
  const ruta = join(carpetaDelPack, "audio", ARCHIVO_DE_VOCES);
  const donde = `audio/${ARCHIVO_DE_VOCES}`;
  if (!existsSync(ruta)) return { ids: {}, problemas: [`falta ${donde}, con { "Carlos": "...", "Lore": "..." }`] };
  let datos: unknown;
  try {
    datos = JSON.parse(await readFile(ruta, "utf8"));
  } catch (error) {
    return { ids: {}, problemas: [`${donde}: no es JSON (${(error as Error).message})`] };
  }
  if (!esObjeto(datos)) return { ids: {}, problemas: [`${donde}: tiene que ser un objeto { "Carlos": "...", "Lore": "..." }`] };
  const ids: Partial<Record<NombreDeVoz, string>> = {};
  const problemas: string[] = [];
  for (const voz of usadas) {
    const id = datos[voz];
    if (typeof id === "string" && id.trim()) ids[voz] = id.trim();
    else problemas.push(`${donde}: falta el identificador de la voz ${voz}`);
  }
  return { ids, problemas };
}

export type ResultadoDeLista = {
  lista: FraseDeVoces[];
  limpios: AudioLimpio[];
  porVoz: Record<NombreDeVoz, number>;
  problemas: string[];
  /** La ruta de `voces.json`, o null si hubo problemas y no se escribio. */
  archivo: string | null;
};

/** Paso 1. Arma `audio/voces.json`. Si hay problemas no lo escribe, pero igual cuenta los audios. */
export async function armarLista(carpetaDelPack: string): Promise<ResultadoDeLista> {
  const carpeta = resolve(carpetaDelPack);
  const { limpios, problemas } = juntarAudios(cargarPack(carpeta));
  const porVoz = Object.fromEntries(VOCES.map((v) => [v, 0])) as Record<NombreDeVoz, number>;
  for (const limpio of limpios) porVoz[limpio.voz]++;
  const voces = await leerVoces(carpeta, VOCES.filter((v) => porVoz[v] > 0));
  problemas.push(...voces.problemas);
  const lista = limpios.map((l) => ({ id: l.nombre, texto: l.texto, voz: voces.ids[l.voz] ?? "" }));

  let archivo: string | null = null;
  if (problemas.length === 0) {
    await mkdir(join(carpeta, "audio"), { recursive: true });
    archivo = join(carpeta, "audio", ARCHIVO_DE_LISTA);
    await writeFile(archivo, JSON.stringify(lista, null, 2) + "\n");
  }
  return { lista, limpios, porVoz, problemas, archivo };
}

/** Los audios que citan los casos y los guiones y que no existen en la carpeta del pack. */
export function audiosQueFaltan(pack: Pick<PackCargado, "carpeta" | "casos" | "guiones">): string[] {
  const faltan = new Set<string>();
  for (const caso of [...pack.casos, ...pack.guiones]) {
    for (const audio of audiosDelCaso(caso)) {
      if (!existsSync(join(pack.carpeta, audio.audio))) faltan.add(audio.audio);
    }
  }
  return [...faltan].sort();
}

export type ResultadoDeDegradar = { degradados: number; faltan: string[]; problemas: string[] };

/** Paso 2. Degrada cada limpio de `audio/limpio/` hacia `audio/` y revisa que no falte ningun audio citado. */
export async function degradarPack(
  carpetaDelPack: string,
  degradarAudio: Degradador = degradar,
): Promise<ResultadoDeDegradar> {
  const carpeta = resolve(carpetaDelPack);
  const pack = cargarPack(carpeta);
  const audio = join(carpeta, "audio");
  const limpio = join(audio, "limpio");
  const archivos = existsSync(limpio)
    ? readdirSync(limpio, { withFileTypes: true })
        .filter((e) => e.isFile() && extname(e.name).toLowerCase() === ".wav")
        .map((e) => e.name)
        .sort()
    : [];

  const problemas: string[] = [];
  let degradados = 0;
  for (const nombre of archivos) {
    try {
      await degradarAudio(join(limpio, nombre), audio);
      degradados++;
    } catch (error) {
      problemas.push(`${nombre}: no se pudo degradar (${error instanceof Error ? error.message : "error"})`);
    }
  }
  return { degradados, faltan: audiosQueFaltan(pack), problemas };
}

const USO = "Uso: node herramientas/preparar-audios.ts lista|degradar <carpeta del pack>";

/** El comando. Devuelve el codigo de salida. */
export async function principal(argumentos: string[], degradarAudio: Degradador = degradar): Promise<number> {
  const [paso, carpeta] = argumentos;
  if ((paso !== "lista" && paso !== "degradar") || !carpeta) {
    console.error(USO);
    return 1;
  }
  try {
    if (paso === "lista") {
      const r = await armarLista(carpeta);
      const conteo = VOCES.map((v) => `${v} ${r.porVoz[v]}`).join(", ");
      console.log(`${r.limpios.length} audios limpios: ${conteo}.`);
      if (r.problemas.length > 0) {
        console.error(`No se escribio ${ARCHIVO_DE_LISTA}. ${r.problemas.length} problema(s):\n- ${r.problemas.join("\n- ")}`);
        return 1;
      }
      console.log(`Escrito ${r.archivo}.`);
      return 0;
    }
    const r = await degradarPack(carpeta, degradarAudio);
    console.log(`${r.degradados} audios limpios degradados a ${AUDIOS.join(", ")}.`);
    for (const p of r.problemas) console.error(`- ${p}`);
    if (r.faltan.length > 0) console.error(`Faltan ${r.faltan.length} audio(s):\n- ${r.faltan.join("\n- ")}`);
    if (r.problemas.length > 0 || r.faltan.length > 0) return 1;
    console.log("Estan todos los audios que citan los casos.");
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : "No se pudieron preparar los audios");
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await principal(process.argv.slice(2));
}
