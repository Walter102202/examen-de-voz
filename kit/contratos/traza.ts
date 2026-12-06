// La traza: todo lo que paso en una llamada, con sus tiempos. Es lo unico que leen el codigo y el juez.
// No guarda identificadores de agente ni de conversacion.
import { buscarIdentificadores, esEntero, esNumero, esNumeroONulo, esObjeto, esTexto, esTextoONulo, esUno, revisor } from "./comun.ts";

// Los eventos de la plataforma conservan su nombre original; los del arnes van en espanol.
export const TIPOS_DE_EVENTO = [
  "abierto", //            arnes: se abrio la conexion
  "metadata", //           plataforma: formatos de audio de la llamada
  "envio_inicio", //       arnes: empieza a enviarse un audio del cliente
  "envio_fin", //          arnes: termino de enviarse
  "user_transcript", //    plataforma: lo que el transcriptor del agente entendio del cliente
  "agent_response", //     plataforma: lo que el agente responde, en texto
  "audio", //              plataforma: un trozo de la voz del agente
  "interruption", //       plataforma: el agente fue interrumpido
  "client_tool_call", //   plataforma: el agente pide una herramienta del cliente
  "agent_tool_request", // plataforma: el agente va a llamar una herramienta
  "agent_tool_response", // plataforma: la herramienta respondio
  "cuelga", //             arnes: el cliente cuelga
  "cerrado", //            arnes: la conexion se cerro
  "otro",
] as const;
export type TipoDeEvento = (typeof TIPOS_DE_EVENTO)[number];

export type Evento = {
  /** Milisegundos desde que partio la llamada. */
  t_ms: number;
  tipo: TipoDeEvento;
  /** A que turno del cliente pertenece, desde 1. 0 es el saludo. */
  turno?: number;
  /** user_transcript y agent_response. */
  texto?: string;
  /** audio: cuanto dura el trozo. */
  ms?: number;
  /** audio: cuando termina de sonar ese trozo. */
  fin_reproduccion_t_ms?: number;
  /** Las llamadas a herramientas, con los datos que el agente mando. */
  herramienta?: { nombre: string; parametros?: unknown; estado?: string };
  /** Lo demas que traia el evento, sin identificadores. */
  detalle?: Record<string, unknown>;
};

export const VARIANTES_DE_TURNO = ["normal", "repetir", "corregir"] as const;
export type VarianteDeTurno = (typeof VARIANTES_DE_TURNO)[number];

export type TurnoDeTraza = {
  /** El orden de envio, desde 1. */
  turno: number;
  /** El turno del caso (indice en `caso.turnos`, desde 1). Con un segundo intento deja de coincidir con `turno`. Si falta, vale igual a `turno`. */
  turno_del_caso?: number;
  /** El archivo que se envio. */
  audio: string;
  /** normal, o el segundo intento: repetir el mismo dato o corregir con «No, …». */
  variante: VarianteDeTurno;
  envio_inicio_t_ms: number;
  /** Cuanto dura el audio enviado. */
  dur_ms: number;
  /** Donde termina la voz dentro del audio. null si no se midio. */
  fin_voz_ms: number | null;
  /** Lo que el transcriptor del agente entendio en este turno. */
  transcrito: string | null;
  /** Lo que el agente respondio despues de este turno. */
  respuesta: string | null;
  /** Primer audio del agente despues de este turno. */
  primer_audio_t_ms: number | null;
  /** primer_audio_t_ms − (envio_inicio_t_ms + fin_voz_ms). null si falta alguno o si el agente se adelanto. */
  rapidez_ms: number | null;
  /** El agente empezo a hablar antes de que terminara la voz del cliente. */
  adelantado: boolean;
};

export const MOTIVOS_DE_CIERRE = ["fin", "sin-respuesta", "tope", "error", "desconocido"] as const;
export type MotivoDeCierre = (typeof MOTIVOS_DE_CIERRE)[number];

export const ORIGENES_DE_TRAZA = ["real", "falso", "grabada"] as const;
export type OrigenDeTraza = (typeof ORIGENES_DE_TRAZA)[number];

export type Traza = {
  version: 1;
  caso: string;
  configuracion: string;
  /** Desde 1. Cada caso se corre tres veces. */
  repeticion: number;
  /** real: contra un agente de verdad. falso: contra el servidor falso. grabada: una llamada de los informes. */
  origen: OrigenDeTraza;
  /** Cada cuantos milisegundos se envio un trozo de audio. */
  trozo_ms: number;
  /** Lo que el agente dijo antes del primer turno del cliente. null si el agente no hablo primero. */
  saludo: { texto: string | null; t_ms: number | null; fin_reproduccion_t_ms: number | null } | null;
  turnos: TurnoDeTraza[];
  eventos: Evento[];
  /** Cuanto audio del agente llego en total. */
  audio_agente_ms: number;
  cierre: { motivo: MotivoDeCierre; t_ms: number | null };
  /** Ruta al audio del agente, si se guardo. */
  audio_agente?: string;
};

/** Devuelve los errores de la traza. Una lista vacia quiere decir que cumple el formato. */
export function validarTraza(x: unknown): string[] {
  const r = revisor();
  if (!esObjeto(x)) return ["la traza no es un objeto"];
  r.exigir(x.version === 1, "version: tiene que ser 1");
  r.exigir(esTexto(x.caso), "caso: falta");
  r.exigir(esTexto(x.configuracion), "configuracion: falta");
  r.exigir(esEntero(x.repeticion) && (x.repeticion as number) >= 1, "repeticion: tiene que ser 1 o mas");
  r.exigir(esUno(x.origen, ORIGENES_DE_TRAZA), `origen: tiene que ser uno de ${ORIGENES_DE_TRAZA.join(", ")}`);
  r.exigir(esNumero(x.trozo_ms) && (x.trozo_ms as number) > 0, "trozo_ms: falta");
  r.exigir(esNumero(x.audio_agente_ms) && (x.audio_agente_ms as number) >= 0, "audio_agente_ms: falta");

  if (x.saludo !== null) {
    if (!esObjeto(x.saludo)) r.errores.push("saludo: tiene que ser un objeto o null");
    else {
      r.exigir(esTextoONulo(x.saludo.texto), "saludo.texto: texto o null");
      r.exigir(esNumeroONulo(x.saludo.t_ms), "saludo.t_ms: numero o null");
      r.exigir(esNumeroONulo(x.saludo.fin_reproduccion_t_ms), "saludo.fin_reproduccion_t_ms: numero o null");
    }
  }

  if (!esObjeto(x.cierre)) r.errores.push("cierre: falta");
  else {
    r.exigir(esUno(x.cierre.motivo, MOTIVOS_DE_CIERRE), `cierre.motivo: uno de ${MOTIVOS_DE_CIERRE.join(", ")}`);
    r.exigir(esNumeroONulo(x.cierre.t_ms), "cierre.t_ms: numero o null");
  }

  r.exigir(Array.isArray(x.turnos), "turnos: tiene que ser una lista");
  (Array.isArray(x.turnos) ? x.turnos : []).forEach((t, i) => {
    if (!esObjeto(t)) {
      r.errores.push(`turnos[${i}]: no es un objeto`);
      return;
    }
    r.exigir(t.turno === i + 1, `turnos[${i}].turno: tiene que ser ${i + 1}`);
    if (t.turno_del_caso !== undefined) {
      r.exigir(esEntero(t.turno_del_caso) && (t.turno_del_caso as number) >= 1, `turnos[${i}].turno_del_caso: entero de 1 o mas`);
    }
    r.exigir(esTexto(t.audio), `turnos[${i}].audio: falta`);
    r.exigir(esUno(t.variante, VARIANTES_DE_TURNO), `turnos[${i}].variante: uno de ${VARIANTES_DE_TURNO.join(", ")}`);
    r.exigir(esNumero(t.envio_inicio_t_ms), `turnos[${i}].envio_inicio_t_ms: falta`);
    r.exigir(esNumero(t.dur_ms), `turnos[${i}].dur_ms: falta`);
    r.exigir(esNumeroONulo(t.fin_voz_ms), `turnos[${i}].fin_voz_ms: numero o null`);
    r.exigir(esTextoONulo(t.transcrito), `turnos[${i}].transcrito: texto o null`);
    r.exigir(esTextoONulo(t.respuesta), `turnos[${i}].respuesta: texto o null`);
    r.exigir(esNumeroONulo(t.primer_audio_t_ms), `turnos[${i}].primer_audio_t_ms: numero o null`);
    r.exigir(esNumeroONulo(t.rapidez_ms), `turnos[${i}].rapidez_ms: numero o null`);
    r.exigir(typeof t.adelantado === "boolean", `turnos[${i}].adelantado: true o false`);
  });

  r.exigir(Array.isArray(x.eventos), "eventos: tiene que ser una lista");
  let anterior = -Infinity;
  (Array.isArray(x.eventos) ? x.eventos : []).forEach((e, i) => {
    if (!esObjeto(e)) {
      r.errores.push(`eventos[${i}]: no es un objeto`);
      return;
    }
    r.exigir(esNumero(e.t_ms), `eventos[${i}].t_ms: falta`);
    r.exigir(esUno(e.tipo, TIPOS_DE_EVENTO), `eventos[${i}].tipo: «${String(e.tipo)}» no es un tipo de evento`);
    if (esNumero(e.t_ms)) {
      r.exigir(e.t_ms >= anterior, `eventos[${i}]: va antes que el evento anterior`);
      anterior = e.t_ms;
    }
    if (e.herramienta !== undefined) {
      r.exigir(esObjeto(e.herramienta) && esTexto(e.herramienta.nombre), `eventos[${i}].herramienta.nombre: falta`);
    }
  });

  for (const ruta of buscarIdentificadores(x)) r.errores.push(`${ruta}: trae un identificador de agente o de conversacion`);
  return r.errores;
}
