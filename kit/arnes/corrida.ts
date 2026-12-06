// La corrida: los casos de un pack contra una configuracion, cada uno varias veces, de a
// dos llamadas a la vez. Cada llamada deja su traza directo en la carpeta de la corrida,
//   <carpeta>/<caso>.<n>.traza.json
// y la voz del agente en <caso>.<n>.agente.wav, al lado (`audio_agente` de la traza es ese
// nombre de archivo, relativo a la carpeta de la traza). corrida.json lo escribe el comando.
//
// Se reanuda: una llamada que ya tiene su archivo no se repite, porque cada llamada a un
// agente real gasta creditos. Tampoco se repite una cuya traza salio invalida
// (<caso>.<n>.traza.invalida.json): eso es un error del arnes y hay que mirarlo.
// Una llamada que no alcanzo a partir no deja archivo: se intenta de nuevo al reanudar.
//
// Todos los audios se cargan antes de la primera llamada: si falta uno, la corrida no
// parte y no se gasta nada.
//
// El gasto se estima con lo medido: la plataforma cobra 485 creditos por minuto de conexion
// (informe 18). Cuenta la duracion real de cada llamada, desde que abre hasta que cierra.
// Con `tope_creditos`, antes de abrir una llamada reserva lo que costaria en el peor caso (su
// duracion maxima) y no la abre si con ella podria pasarse del tope. Contra un agente real
// el tope es obligatorio. Cerca del tope las llamadas siguen de a una.

import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import type { Adaptador, ElegirSiguiente } from "../contratos/adaptador.ts";
import type { Caso } from "../contratos/caso.ts";
import type { Configuracion } from "../contratos/configuracion.ts";
import { wavDePcm } from "./audio.ts";
import { LlamadasRealesNoPermitidas } from "./adaptadores/elevenlabs.ts";
import { cargarAudios } from "./cliente.ts";
import { crearElegir } from "./elegir.ts";
import type { AudioDelPack } from "./cliente.ts";
import { llamar, tiemposPorDefecto } from "./llamada.ts";
import type { TiemposDeLlamada } from "./llamada.ts";

/** Mas de dos llamadas a la vez no se ha probado (informe 14), y pasar el limite del plan cobra el doble (informe 04, 6.3). */
export const MAX_A_LA_VEZ = 2;

/** Lo medido en el informe 18: la plataforma cobra 485 creditos por minuto de conexion (US$0,08). */
export const CREDITOS_POR_MINUTO = 485;

/** Lo que puede tardar la conexion en cerrarse despues de colgar: llamada.ts espera hasta 3 s a la plataforma. */
export const MARGEN_DE_CIERRE_MS = 5_000;

/** Lo estimado: llamadas abiertas, minutos de conexion y creditos. Se guarda en corrida.json. */
export type Gasto = { llamadas: number; minutos: number; creditos: number };

export const SIN_GASTO: Gasto = { llamadas: 0, minutos: 0, creditos: 0 };

/** Lo que cuesta un tiempo de conexion, en creditos, sin redondear. */
export function creditosDe(ms: number, porMinuto: number = CREDITOS_POR_MINUTO): number {
  return (ms / 60_000) * porMinuto;
}

/** Lo que puede durar una llamada como maximo: la espera a que parta, su tope de duracion y el cierre. */
export function peorCasoMs(caso: Caso, tiempos?: Partial<TiemposDeLlamada>): number {
  const t: TiemposDeLlamada = { ...tiemposPorDefecto(caso), ...tiempos };
  return t.espera_inicio_ms + t.tope_ms + MARGEN_DE_CIERRE_MS;
}

/** El gasto de un tiempo de conexion: minutos con dos decimales y creditos redondeados hacia arriba. */
export function gastoDe(llamadas: number, ms: number, porMinuto: number = CREDITOS_POR_MINUTO): Gasto {
  return { llamadas, minutos: Math.round(ms / 600) / 100, creditos: Math.ceil(creditosDe(ms, porMinuto)) };
}

export function sumarGastos(a: Gasto, b: Gasto): Gasto {
  return { llamadas: a.llamadas + b.llamadas, minutos: Math.round((a.minutos + b.minutos) * 100) / 100, creditos: a.creditos + b.creditos };
}

/** Contra un agente real (sin `url`) no se parte sin tope de creditos. */
export class FaltaElTopeDeCreditos extends Error {
  constructor() {
    super("No se llamo a nadie: toda corrida real lleva tope de creditos (--tope-creditos <n>).");
    this.name = "FaltaElTopeDeCreditos";
  }
}

export type OpcionesDeCorrida = {
  adaptador: Adaptador;
  configuracion: Configuracion;
  /** La carpeta del pack: las rutas de audio de los casos son relativas a ella. */
  carpetaDelPack: string;
  /** Los casos que se corren. */
  casos: Caso[];
  /** Todos los casos del pack, para encontrar el caso limpio de un caso que aguanta. Por defecto, `casos`. */
  todosLosCasos?: Caso[];
  /** Cuantas veces se corre cada caso. Por defecto, las del caso. */
  repeticiones?: number;
  /** La carpeta de la corrida, como corridas/simple-1-base. Las trazas van directo aqui. */
  carpeta: string;
  /** Cuantas llamadas a la vez: 1 o 2. Por defecto 2. */
  a_la_vez?: number;
  /** Cuantas llamadas nuevas, como maximo, en esta corrida. Sin tope si falta. */
  maximo?: number;
  /** Una funcion por llamada, para que cada llamada parta sin memoria. Por defecto, `crearElegir()` de elegir.ts. */
  elegirPara?: (caso: Caso) => ElegirSiguiente;
  /** El hoy del pack (`pack.hoy`), para la funcion que elige por defecto. */
  hoy?: string;
  /** Solo para pruebas: la direccion del servidor falso. */
  url?: string;
  tiempos?: Partial<TiemposDeLlamada>;
  /** Guarda la voz del agente en WAV. Por defecto, si. */
  guardarAudio?: boolean;
  /**
   * Tope de creditos estimados de la carpeta, contando `gasto_previo`. No se abre una llamada
   * si, a su duracion maxima, podria pasarse. Obligatorio contra un agente real (sin `url`).
   */
  tope_creditos?: number;
  /** Creditos por minuto de conexion. Por defecto CREDITOS_POR_MINUTO. Las pruebas lo cambian para no esperar minutos. */
  creditos_por_minuto?: number;
  /** Lo ya gastado en esta carpeta en corridas anteriores, de corrida.json. */
  gasto_previo?: Gasto;
  /** Despues de cada llamada, con el gasto total (el previo mas esta corrida): para guardarlo de inmediato. */
  alGastar?: (total: Gasto) => void;
  avisar?: (mensaje: string) => void;
};

export type LlamadaPlaneada = {
  caso: Caso;
  repeticion: number;
  /** <caso>.<n>, como en los nombres de archivo. */
  nombre: string;
  traza: string;
  invalida: string;
  audio: string;
  /** Ya tiene su archivo: no se repite. */
  hecha: boolean;
};

export type ResumenDeCorrida = {
  carpeta: string;
  /** Las llamadas que se hicieron y guardaron su traza. */
  hechas: string[];
  /** Las que ya tenian su archivo y no se repitieron. */
  ya_estaban: string[];
  /** Las que se hicieron pero su traza no cumple el formato. Quedan en .traza.invalida.json. */
  invalidas: { llamada: string; errores: string[] }[];
  /** Las que no alcanzaron a partir o fallaron al conectar. Se intentan de nuevo al reanudar. */
  fallidas: { llamada: string; error: string }[];
  /** Las que quedaron sin hacer, por el tope de llamadas o por el de creditos. */
  sin_hacer: string[];
  /** Se detuvo porque la llamada siguiente podia pasarse del tope de creditos. */
  tope_de_creditos_alcanzado: boolean;
  /** Lo estimado en esta corrida. */
  gasto: Gasto;
  /** Lo estimado en la carpeta: el gasto previo mas esta corrida. */
  gasto_total: Gasto;
};

/** Que llamadas tiene la corrida y cuales ya estan hechas. No conecta con nada. */
export function planDeCorrida(o: Pick<OpcionesDeCorrida, "casos" | "repeticiones" | "carpeta">): LlamadaPlaneada[] {
  const { carpeta } = o;
  const plan: LlamadaPlaneada[] = [];
  for (const caso of o.casos) {
    const veces = o.repeticiones ?? caso.repeticiones;
    for (let n = 1; n <= veces; n++) {
      const nombre = `${caso.id}.${n}`;
      const traza = path.join(carpeta, `${nombre}.traza.json`);
      const invalida = path.join(carpeta, `${nombre}.traza.invalida.json`);
      plan.push({ caso, repeticion: n, nombre, traza, invalida, audio: path.join(carpeta, `${nombre}.agente.wav`), hecha: fs.existsSync(traza) || fs.existsSync(invalida) });
    }
  }
  return plan;
}

/** Carga los audios de todos los casos antes de llamar. Falla con la lista de lo que falta. */
export function cargarAudiosDeLaCorrida(casos: Caso[], carpetaDelPack: string, todosLosCasos: Caso[] = casos): Map<string, Map<string, AudioDelPack>> {
  const porCaso = new Map<string, Map<string, AudioDelPack>>();
  const problemas: string[] = [];
  for (const caso of casos) {
    const limpio = caso.base ? (todosLosCasos.find((c) => c.id === caso.base) ?? null) : null;
    try {
      porCaso.set(caso.id, cargarAudios(caso, carpetaDelPack, limpio));
    } catch (error) {
      problemas.push(`${caso.id}: ${(error as Error).message}`);
    }
  }
  if (problemas.length) throw new Error(`Faltan audios o no tienen el formato (WAV de 16 kHz, 16 bits, mono). No se hizo ninguna llamada.\n- ${problemas.join("\n- ")}`);
  return porCaso;
}

// Escribe un archivo de una vez: primero a un temporal y despues lo renombra. Asi un
// corte a mitad de camino no deja un archivo a medias que bloquee la llamada al reanudar.
function escribirDeUnaVez(ruta: string, contenido: string | Buffer): void {
  const temporal = `${ruta}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, contenido);
  fs.renameSync(temporal, ruta);
}

export async function correr(o: OpcionesDeCorrida): Promise<ResumenDeCorrida> {
  const aLaVez = o.a_la_vez ?? MAX_A_LA_VEZ;
  if (!Number.isInteger(aLaVez) || aLaVez < 1 || aLaVez > MAX_A_LA_VEZ) {
    throw new Error(`a_la_vez tiene que ser 1 o ${MAX_A_LA_VEZ}: mas de ${MAX_A_LA_VEZ} llamadas a la vez no se ha probado.`);
  }
  if (o.maximo !== undefined && (!Number.isInteger(o.maximo) || o.maximo < 0)) throw new Error("maximo: tiene que ser un entero de 0 o mas.");
  if (o.tope_creditos !== undefined && !(o.tope_creditos > 0)) throw new Error("tope_creditos: tiene que ser un numero mayor que 0.");
  const porMinuto = o.creditos_por_minuto ?? CREDITOS_POR_MINUTO;
  if (!(porMinuto > 0)) throw new Error("creditos_por_minuto: tiene que ser un numero mayor que 0.");
  if (o.url === undefined && o.tope_creditos === undefined) throw new FaltaElTopeDeCreditos();
  const previo = o.gasto_previo ?? SIN_GASTO;

  const { carpeta } = o;
  const plan = planDeCorrida(o);
  const porHacer = plan.filter((p) => !p.hecha);
  const resumen: ResumenDeCorrida = {
    carpeta,
    hechas: [],
    ya_estaban: plan.filter((p) => p.hecha).map((p) => p.nombre),
    invalidas: [],
    fallidas: [],
    sin_hacer: [],
    tope_de_creditos_alcanzado: false,
    gasto: SIN_GASTO,
    gasto_total: previo,
  };
  if (porHacer.length === 0) return resumen;

  const casosConLlamadas = [...new Map(porHacer.map((p) => [p.caso.id, p.caso])).values()];
  const audios = cargarAudiosDeLaCorrida(casosConLlamadas, o.carpetaDelPack, o.todosLosCasos ?? o.casos);
  fs.mkdirSync(carpeta, { recursive: true });

  const cola = [...porHacer];
  let iniciadas = 0;
  const parada: { error: Error | null } = { error: null };
  // El gasto de esta corrida: lo que duraron las llamadas terminadas, y lo reservado para las que estan en curso.
  let abiertas = 0;
  let gastadoMs = 0;
  let reservadoMs = 0;
  const cabe = (peorMs: number): boolean =>
    o.tope_creditos === undefined || previo.creditos + creditosDe(gastadoMs + reservadoMs + peorMs, porMinuto) <= o.tope_creditos;

  // Hace una llamada y devuelve cuanto estuvo abierta la conexion, o null si no se alcanzo a llamar.
  async function hacer(p: LlamadaPlaneada): Promise<number | null> {
    o.avisar?.(`${p.nombre}: llamando`);
    const inicio = performance.now();
    let resultado;
    try {
      resultado = await llamar({
        adaptador: o.adaptador,
        configuracion: o.configuracion,
        caso: p.caso,
        repeticion: p.repeticion,
        audios: audios.get(p.caso.id) as Map<string, AudioDelPack>,
        elegir: o.elegirPara ? o.elegirPara(p.caso) : crearElegir(p.caso, { hoy: o.hoy }),
        url: o.url,
        tiempos: o.tiempos,
        avisar: o.avisar,
      });
    } catch (error) {
      // Sin permiso para llamar a un agente real: se detiene todo, no solo esta llamada.
      if (error instanceof LlamadasRealesNoPermitidas) {
        parada.error = error;
        return null;
      }
      resumen.fallidas.push({ llamada: p.nombre, error: (error as Error).message });
      o.avisar?.(`${p.nombre}: fallo (${(error as Error).message})`);
      return performance.now() - inicio;
    }
    const duracion = performance.now() - inicio;

    const { traza, errores } = resultado;
    if (o.guardarAudio !== false && resultado.audio_agente.length > 0) {
      escribirDeUnaVez(p.audio, wavDePcm(resultado.audio_agente, resultado.formato));
      traza.audio_agente = path.basename(p.audio);
    }
    if (errores.length > 0) {
      escribirDeUnaVez(p.invalida, `${JSON.stringify(traza, null, 2)}\n`);
      resumen.invalidas.push({ llamada: p.nombre, errores });
      o.avisar?.(`${p.nombre}: la traza no cumple el formato (${errores.length} problema(s)); quedo en ${path.basename(p.invalida)}`);
      return duracion;
    }
    escribirDeUnaVez(p.traza, `${JSON.stringify(traza, null, 2)}\n`);
    resumen.hechas.push(p.nombre);
    o.avisar?.(`${p.nombre}: guardada (${traza.turnos.length} turno(s), cierre ${traza.cierre.motivo})`);
    return duracion;
  }

  async function trabajador(): Promise<void> {
    while (cola.length > 0 && !parada.error && !resumen.tope_de_creditos_alcanzado) {
      if (o.maximo !== undefined && iniciadas >= o.maximo) return;
      const peorMs = peorCasoMs(cola[0].caso, o.tiempos);
      if (!cabe(peorMs)) {
        // Con otra llamada en curso, este trabajador se retira: al terminar, la otra libera su
        // reserva y vuelve a mirar. Sin ninguna en curso, el tope se alcanzo.
        if (reservadoMs === 0) resumen.tope_de_creditos_alcanzado = true;
        return;
      }
      const p = cola.shift() as LlamadaPlaneada;
      iniciadas++;
      reservadoMs += peorMs;
      const duracion = await hacer(p);
      reservadoMs -= peorMs;
      if (duracion === null) continue;
      abiertas++;
      gastadoMs += duracion;
      resumen.gasto = gastoDe(abiertas, gastadoMs, porMinuto);
      resumen.gasto_total = sumarGastos(previo, resumen.gasto);
      o.alGastar?.(resumen.gasto_total);
    }
  }

  await Promise.all(Array.from({ length: Math.min(aLaVez, cola.length) }, trabajador));
  if (parada.error) throw parada.error;
  resumen.sin_hacer = cola.map((p) => p.nombre);
  if (resumen.tope_de_creditos_alcanzado) o.avisar?.(`se detuvo antes de pasar el tope de ${o.tope_creditos} creditos`);
  return resumen;
}
