// El cliente grabado: el microfono que no se detiene y el audio que le toca decir.
//
// El microfono envia un trozo de 100 ms cada 100 ms mientras dure la llamada, con audio
// o con silencio. Si deja de enviar silencio, el agente no cierra el turno (informe 09).
// Cada trozo sale cuando termina su intervalo, como lo haria un microfono de verdad.
//
// Que audio sigue no lo decide el arnes: lo decide una funcion que llega desde afuera
// (`ElegirSiguiente`, en kit/contratos/adaptador.ts). Segun lo que dijo el agente, sigue
// el guion, repite el mismo audio o manda la correccion «No, …».

import path from "node:path";
import type { Decision, ElegirSiguiente } from "../contratos/adaptador.ts";
import type { Caso } from "../contratos/caso.ts";
import { BYTES_POR_MS, TROZO_BYTES, TROZO_MS, leerWav } from "./audio.ts";
import { limitesDeVoz } from "./tiempos.ts";

const SILENCIO = Buffer.alloc(TROZO_BYTES);

type AudioEnCurso = {
  pcm: Buffer;
  cursor: number;
  alPartir: (t: number) => void;
  alTerminar: (t: number) => void;
};

export class Microfono {
  enviar: (trozo: Uint8Array) => void;
  reloj: () => number;
  alTic: (t: number) => void;
  inicio = 0;
  trozos = 0;
  activo: AudioEnCurso | null = null;
  pendiente: AudioEnCurso | null = null;
  temporizador: NodeJS.Timeout | null = null;
  detenido = true;

  /**
   * `enviar` recibe cada trozo. `reloj` da los milisegundos de la llamada. `alTic` se
   * llama despues de cada trozo, con la hora que le tocaba: ahi el arnes decide que sigue.
   */
  constructor(enviar: (trozo: Uint8Array) => void, reloj: () => number, alTic: (t: number) => void = () => {}) {
    this.enviar = enviar;
    this.reloj = reloj;
    this.alTic = alTic;
  }

  get hablando(): boolean {
    return this.activo !== null || this.pendiente !== null;
  }

  partir(): void {
    if (!this.detenido) return;
    this.detenido = false;
    this.inicio = this.reloj();
    this.trozos = 0;
    this.programar();
  }

  detener(): void {
    this.detenido = true;
    if (this.temporizador) clearTimeout(this.temporizador);
    this.temporizador = null;
  }

  /**
   * Deja un audio para que salga por el microfono. Parte en el proximo borde de 100 ms:
   * `alPartir` recibe ese instante, que es el cero del audio. `alTerminar` recibe el
   * instante en que salio su ultimo trozo.
   */
  hablar(pcm: Buffer, alPartir: (t: number) => void, alTerminar: (t: number) => void): void {
    if (this.hablando) throw new Error("El cliente ya esta hablando: un audio a la vez.");
    this.pendiente = { pcm, cursor: 0, alPartir, alTerminar };
  }

  programar(): void {
    const espera = this.inicio + (this.trozos + 1) * TROZO_MS - this.reloj();
    this.temporizador = setTimeout(() => this.tic(), Math.max(0, espera));
  }

  tic(): void {
    if (this.detenido) return;
    // La hora que le tocaba a este trozo: el fin de su intervalo.
    const t = this.inicio + (this.trozos + 1) * TROZO_MS;
    const a = this.activo;
    if (a) {
      let trozo = a.pcm.subarray(a.cursor, a.cursor + TROZO_BYTES);
      if (trozo.length < TROZO_BYTES) trozo = Buffer.concat([trozo, Buffer.alloc(TROZO_BYTES - trozo.length)]);
      a.cursor += TROZO_BYTES;
      this.enviar(trozo);
    } else {
      this.enviar(SILENCIO);
    }
    this.trozos++;
    if (a && a.cursor >= a.pcm.length) {
      this.activo = null;
      a.alTerminar(t);
    }
    if (!this.detenido) this.alTic(t);
    // Un audio que se dejo antes de este trozo, o recien, parte aqui: su primer trozo
    // sale en el proximo intervalo.
    if (!this.detenido && !this.activo && this.pendiente) {
      this.activo = this.pendiente;
      this.pendiente = null;
      this.activo.alPartir(t);
    }
    if (!this.detenido) this.programar();
  }
}

/** El guion fijo: los turnos del caso, en orden, y cuelga despues del ultimo. */
export const seguirElGuion: ElegirSiguiente = (estado) => {
  if (estado.turno < estado.caso.turnos.length) return { accion: "enviar", turno: estado.turno + 1, variante: "normal" };
  return { accion: "colgar", motivo: "fin del guion" };
};

/**
 * La ruta del audio que pide una decision, relativa al pack. `turno` es el turno del
 * caso, desde 1. Repetir sin audio propio envia el mismo audio. Corregir sin audio
 * propio no se puede: el arnes no inventa lo que dice el cliente.
 */
export function audioDeLaDecision(caso: Caso, decision: Extract<Decision, { accion: "enviar" }>): string {
  const turno = caso.turnos[decision.turno - 1];
  if (!turno) throw new Error(`El caso ${caso.id} no tiene turno ${decision.turno}.`);
  if (decision.variante === "normal") return turno.audio;
  if (decision.variante === "repetir") return turno.si_pide_repetir?.audio ?? turno.audio;
  if (!turno.si_anota_mal) throw new Error(`El caso ${caso.id} no trae el audio de correccion (si_anota_mal) del turno ${decision.turno}.`);
  return turno.si_anota_mal.audio;
}

export type AudioDelPack = {
  pcm: Buffer;
  dur_ms: number;
  /** Donde termina la voz dentro del audio. null si no se pudo medir. */
  fin_voz_ms: number | null;
};

/** Todas las rutas de audio que un caso puede llegar a enviar. */
export function rutasDeAudio(caso: Caso): string[] {
  const rutas = new Set<string>();
  for (const t of caso.turnos) {
    rutas.add(t.audio);
    if (t.si_pide_repetir) rutas.add(t.si_pide_repetir.audio);
    if (t.si_anota_mal) rutas.add(t.si_anota_mal.audio);
  }
  return [...rutas];
}

const TOLERANCIA_DE_DURACION_MS = 50;

/**
 * Carga los audios de un caso antes de llamar: si falta uno, falla aqui y no a mitad
 * de una llamada que ya se esta cobrando.
 *
 * El final de la voz se mide por volumen. Con ruido encima eso no sirve, asi que un
 * caso con caso limpio (`base`) hereda el final de la voz del audio limpio del mismo
 * turno, si los dos duran lo mismo (decision 5 de docs/decisions/rapidez-al-contestar.md).
 */
export function cargarAudios(caso: Caso, raizDelPack: string, casoLimpio: Caso | null = null): Map<string, AudioDelPack> {
  const leer = (ruta: string): AudioDelPack => {
    const pcm = leerWav(path.join(raizDelPack, ruta));
    return { pcm, dur_ms: pcm.length / BYTES_POR_MS, fin_voz_ms: limitesDeVoz(pcm).fin_ms };
  };
  const audios = new Map<string, AudioDelPack>();
  for (const ruta of rutasDeAudio(caso)) audios.set(ruta, leer(ruta));
  if (casoLimpio) {
    const pares: [string | undefined, string | undefined][] = [];
    caso.turnos.forEach((t, i) => {
      const limpio = casoLimpio.turnos[i];
      pares.push([t.audio, limpio?.audio], [t.si_pide_repetir?.audio, limpio?.si_pide_repetir?.audio], [t.si_anota_mal?.audio, limpio?.si_anota_mal?.audio]);
    });
    for (const [ruta, rutaLimpia] of pares) {
      if (!ruta || !rutaLimpia || ruta === rutaLimpia) continue;
      const audio = audios.get(ruta);
      if (!audio) continue;
      let limpio: AudioDelPack;
      try {
        limpio = leer(rutaLimpia);
      } catch {
        continue; // sin el audio limpio, vale lo medido en el propio audio
      }
      if (limpio.fin_voz_ms !== null && Math.abs(limpio.dur_ms - audio.dur_ms) <= TOLERANCIA_DE_DURACION_MS) {
        audios.set(ruta, { ...audio, fin_voz_ms: limpio.fin_voz_ms });
      }
    }
  }
  return audios;
}
