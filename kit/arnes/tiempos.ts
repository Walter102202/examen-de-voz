// Los tiempos de una llamada:
//  - donde termina la voz dentro de un audio del cliente,
//  - cuando termina de sonar el audio que envio el agente,
//  - la rapidez al contestar de cada turno, el turno en que el agente se adelanto
//    y el turno sin respuesta en 5 segundos.
// El metodo sale de los informes 13 y 18.

import { FRECUENCIA_HZ } from "./audio.ts";
import type { Evento, TurnoDeTraza, VarianteDeTurno } from "../contratos/traza.ts";

export const UMBRAL_DE_VOZ_DB = -40; // con -40 dBFS queda el final de la voz (informe 13)
export const SIN_RESPUESTA_MS = 5000; // sin audio del agente en 5 s: turno sin respuesta

// Volumen (RMS, en dBFS) en trozos de 10 ms.
export function volumenPorTrozos(pcm: Buffer, trozoMs = 10): number[] {
  const muestras = Math.floor(pcm.length / 2);
  const porTrozo = (FRECUENCIA_HZ * trozoMs) / 1000;
  const db: number[] = [];
  for (let i = 0; i + porTrozo <= muestras; i += porTrozo) {
    let suma = 0;
    for (let j = 0; j < porTrozo; j++) {
      const v = pcm.readInt16LE((i + j) * 2) / 32768;
      suma += v * v;
    }
    db.push(10 * Math.log10(suma / porTrozo + 1e-12));
  }
  return db;
}

// Inicio y fin de la voz: primer y ultimo trozo de 10 ms sobre el umbral. Milisegundos
// desde el inicio del audio; null si nada supera el umbral.
export function limitesDeVoz(pcm: Buffer, umbralDb = UMBRAL_DE_VOZ_DB): { inicio_ms: number | null; fin_ms: number | null } {
  const db = volumenPorTrozos(pcm);
  const primero = db.findIndex((x) => x > umbralDb);
  if (primero < 0) return { inicio_ms: null, fin_ms: null };
  let ultimo = db.length - 1;
  while (db[ultimo] <= umbralDb) ultimo--;
  return { inicio_ms: primero * 10, fin_ms: (ultimo + 1) * 10 };
}

// Reloj de reproduccion. El audio del agente llega mucho mas rapido de lo que dura
// (informe 09) y la plataforma lleva la cuenta como si se estuviera reproduciendo.
// Este reloj hace lo mismo: cada trozo que llega se pone a la cola del anterior.
// `fin` es el instante en que termina de sonar todo lo recibido. El error va hacia
// esperar de mas, nunca de menos.
export class Reproduccion {
  fin = 0;
  total_ms = 0;

  llega(ahora: number, ms: number): number {
    this.fin = Math.max(this.fin, ahora) + ms;
    this.total_ms += ms;
    return this.fin;
  }

  // El agente fue interrumpido: lo que quedaba en la cola ya no suena.
  corta(ahora: number): void {
    if (this.fin > ahora) this.fin = ahora;
  }

  sonando(ahora: number): boolean {
    return ahora < this.fin;
  }
}

export type MedidaDeTurno = {
  primer_audio_t_ms: number | null;
  rapidez_ms: number | null;
  adelantado: boolean;
};

// La rapidez de un turno: milisegundos entre el fin de la voz del cliente y el primer
// audio del agente que llega despues de que partio ese audio del cliente. El fin de la
// voz se cuenta en el reloj del envio: el audio va al ritmo real.
//  - Si el agente hablo antes de que terminara la voz, se adelanto: sin segundos.
//  - Si no se sabe donde termina la voz o no llego audio, no hay rapidez.
export function medirTurno(envioInicioT: number, finVozMs: number | null, audiosT: number[]): MedidaDeTurno {
  const primero = audiosT.length ? Math.min(...audiosT) : null;
  if (primero === null) return { primer_audio_t_ms: null, rapidez_ms: null, adelantado: false };
  if (finVozMs === null) return { primer_audio_t_ms: primero, rapidez_ms: null, adelantado: false };
  const finVozT = envioInicioT + finVozMs;
  if (primero < finVozT) return { primer_audio_t_ms: primero, rapidez_ms: null, adelantado: true };
  return { primer_audio_t_ms: primero, rapidez_ms: Math.round(primero - finVozT), adelantado: false };
}

export type EstadoDeRapidez = "medido" | "se-adelanto" | "sin-respuesta" | "sin-medir";

// Como se lee la rapidez de un turno de la traza. «Sin respuesta» es que no llego audio
// del agente en 5 segundos: nunca llego, o llego despues. «Sin medir» es que no se supo
// donde terminaba la voz del cliente.
export function estadoDeRapidez(
  turno: Pick<TurnoDeTraza, "rapidez_ms" | "adelantado" | "primer_audio_t_ms">,
  topeMs = SIN_RESPUESTA_MS,
): EstadoDeRapidez {
  if (turno.adelantado) return "se-adelanto";
  if (turno.primer_audio_t_ms === null) return "sin-respuesta";
  if (turno.rapidez_ms === null) return "sin-medir";
  return turno.rapidez_ms > topeMs ? "sin-respuesta" : "medido";
}

// Un audio del cliente tal como salio por el microfono.
export type Envio = {
  audio: string;
  variante: VarianteDeTurno;
  /** El turno del caso (indice en `caso.turnos`, desde 1). Si falta, vale el orden de envio. */
  turno_del_caso?: number;
  envio_inicio_t_ms: number;
  dur_ms: number;
  fin_voz_ms: number | null;
};

// Arma los turnos de la traza: a cada audio enviado le toca lo que paso desde que
// partio hasta que partio el siguiente. `turno` es el orden de envio; `turno_del_caso`,
// el turno del caso que se dijo (un segundo intento repite el mismo turno del caso).
export function armarTurnos(envios: Envio[], eventos: Evento[]): TurnoDeTraza[] {
  return envios.map((envio, i) => {
    const desde = envio.envio_inicio_t_ms;
    const hasta = envios[i + 1]?.envio_inicio_t_ms ?? Infinity;
    const tramo = eventos.filter((e) => e.t_ms >= desde && e.t_ms < hasta);
    const textos = (tipo: string): string | null => {
      const lista = tramo.filter((e) => e.tipo === tipo && typeof e.texto === "string").map((e) => (e.texto as string).trim());
      return lista.length ? lista.join(" ") : null;
    };
    const medida = medirTurno(desde, envio.fin_voz_ms, tramo.filter((e) => e.tipo === "audio").map((e) => e.t_ms));
    return {
      turno: i + 1,
      turno_del_caso: envio.turno_del_caso ?? i + 1,
      audio: envio.audio,
      variante: envio.variante,
      envio_inicio_t_ms: envio.envio_inicio_t_ms,
      dur_ms: envio.dur_ms,
      fin_voz_ms: envio.fin_voz_ms,
      transcrito: textos("user_transcript"),
      respuesta: textos("agent_response"),
      primer_audio_t_ms: medida.primer_audio_t_ms,
      rapidez_ms: medida.rapidez_ms,
      adelantado: medida.adelantado,
    };
  });
}
