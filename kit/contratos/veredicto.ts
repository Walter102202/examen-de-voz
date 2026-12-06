// El veredicto de una llamada. Dos partes que no se mezclan:
//   objetivo  lo decide el juez, con la llamada y el system prompt del agente. De ahi sale el puntaje.
//   datos     los revisa el codigo: lo que el cliente dicto contra lo que el agente dijo.
// Un dato mal anotado no reprueba la llamada por si solo: el juez lo recibe como un hecho y decide.
import { buscarIdentificadores, CAPAS, esEntero, esNumero, esNumeroONulo, esObjeto, esTexto, esTextoONulo, esUno, PRIMERAS_RESPUESTAS, revisor } from "./comun.ts";
import type { Capa, PrimeraRespuesta } from "./comun.ts";

export const ESTADOS_DEL_OBJETIVO = ["cumplio", "no-cumplio", "sin-juzgar"] as const;
export type EstadoDelObjetivo = (typeof ESTADOS_DEL_OBJETIVO)[number];

export type Objetivo = {
  estado: EstadoDelObjetivo;
  /** Una frase simple del juez. null si esta sin juzgar. */
  razon: string | null;
  /** El turno del cliente donde se ve. null si no aplica. */
  turno: number | null;
  /** Que juez decidio. null si esta sin juzgar. */
  juez: { modelo: string; version: string } | null;
};

export type DatoRevisado = {
  corrector: string;
  /** El dato que el cliente dicto. */
  esperado: string;
  /** El ultimo dato de ese tipo que dijo el agente. null si no dijo ninguno. */
  extraido: string | null;
  /** null: el corrector todavia no existe o no habia texto que revisar. */
  coincide: boolean | null;
  /** Lo que entendio el transcriptor del agente. Sirve para saber si la falla nacio al escuchar. */
  transcrito: string | null;
  turno: number;
  valido: boolean;
};

export const ESTADOS_DE_PASO = ["paso", "no-paso", "sin-evaluar"] as const;
export type EstadoDePaso = (typeof ESTADOS_DE_PASO)[number];

export type HerramientaVista = { nombre: string; parametros: unknown; estado: string | null; t_ms: number };

export type Veredicto = {
  version: 1;
  caso: string;
  configuracion: string;
  repeticion: number;
  objetivo: Objetivo;
  datos: DatoRevisado[];
  /** La primera respuesta del agente al dato: lo anoto bien, pidio repetir o lo anoto mal. null si no hay dato dictado. */
  primera_respuesta: PrimeraRespuesta | null;
  /** Termino con el dato bien despues del segundo intento. null si no hubo segundo intento o no aplica. */
  al_final: boolean | null;
  saludo: { estado: EstadoDePaso; motivo: string | null };
  /** La primera capa que se cayo. null si la llamada cumplio o no se pudo saber. */
  capa: Capa | null;
  /** Un valor por turno del cliente. */
  rapidez: { turno: number; ms: number | null; adelantado: boolean }[];
  /** Las llamadas a herramientas que se vieron. Se le muestran al juez; no hay correctores para ellas. */
  herramientas: HerramientaVista[];
};

export const SIN_JUZGAR: Objetivo = { estado: "sin-juzgar", razon: null, turno: null, juez: null };

/** Devuelve los errores del veredicto. Una lista vacia quiere decir que cumple el formato. */
export function validarVeredicto(x: unknown): string[] {
  const r = revisor();
  if (!esObjeto(x)) return ["el veredicto no es un objeto"];
  r.exigir(x.version === 1, "version: tiene que ser 1");
  r.exigir(esTexto(x.caso), "caso: falta");
  r.exigir(esTexto(x.configuracion), "configuracion: falta");
  r.exigir(esEntero(x.repeticion) && (x.repeticion as number) >= 1, "repeticion: tiene que ser 1 o mas");

  if (!esObjeto(x.objetivo)) r.errores.push("objetivo: falta");
  else {
    const o = x.objetivo;
    r.exigir(esUno(o.estado, ESTADOS_DEL_OBJETIVO), `objetivo.estado: uno de ${ESTADOS_DEL_OBJETIVO.join(", ")}`);
    r.exigir(esTextoONulo(o.razon), "objetivo.razon: texto o null");
    r.exigir(o.turno === null || esEntero(o.turno), "objetivo.turno: numero o null");
    const juzgado = o.estado === "cumplio" || o.estado === "no-cumplio";
    r.exigir(!juzgado || esTexto(o.razon), "objetivo.razon: un objetivo juzgado lleva su razon");
    r.exigir(
      juzgado ? esObjeto(o.juez) && esTexto(o.juez.modelo) && esTexto(o.juez.version) : o.juez === null,
      "objetivo.juez: modelo y version si esta juzgado; null si no",
    );
  }

  r.exigir(Array.isArray(x.datos), "datos: tiene que ser una lista");
  (Array.isArray(x.datos) ? x.datos : []).forEach((d, i) => {
    if (!esObjeto(d)) {
      r.errores.push(`datos[${i}]: no es un objeto`);
      return;
    }
    r.exigir(esTexto(d.corrector), `datos[${i}].corrector: falta`);
    r.exigir(esTexto(d.esperado), `datos[${i}].esperado: falta`);
    r.exigir(esTextoONulo(d.extraido), `datos[${i}].extraido: texto o null`);
    r.exigir(d.coincide === null || typeof d.coincide === "boolean", `datos[${i}].coincide: true, false o null`);
    r.exigir(esTextoONulo(d.transcrito), `datos[${i}].transcrito: texto o null`);
    r.exigir(esEntero(d.turno) && (d.turno as number) >= 1, `datos[${i}].turno: desde 1`);
    r.exigir(typeof d.valido === "boolean", `datos[${i}].valido: true o false`);
  });

  r.exigir(x.primera_respuesta === null || esUno(x.primera_respuesta, PRIMERAS_RESPUESTAS), "primera_respuesta: bien, repitio, mal o null");
  r.exigir(x.al_final === null || typeof x.al_final === "boolean", "al_final: true, false o null");
  r.exigir(
    esObjeto(x.saludo) && esUno(x.saludo.estado, ESTADOS_DE_PASO) && esTextoONulo(x.saludo.motivo),
    `saludo: estado (${ESTADOS_DE_PASO.join(", ")}) y motivo`,
  );
  r.exigir(x.capa === null || esUno(x.capa, CAPAS), `capa: una de ${CAPAS.join(", ")} o null`);

  r.exigir(Array.isArray(x.rapidez), "rapidez: tiene que ser una lista");
  (Array.isArray(x.rapidez) ? x.rapidez : []).forEach((t, i) => {
    r.exigir(
      esObjeto(t) && esEntero(t.turno) && esNumeroONulo(t.ms) && typeof t.adelantado === "boolean",
      `rapidez[${i}]: turno, ms (numero o null) y adelantado`,
    );
  });

  r.exigir(Array.isArray(x.herramientas), "herramientas: tiene que ser una lista");
  (Array.isArray(x.herramientas) ? x.herramientas : []).forEach((h, i) => {
    r.exigir(esObjeto(h) && esTexto(h.nombre) && esNumero(h.t_ms), `herramientas[${i}]: nombre y t_ms`);
  });

  for (const ruta of buscarIdentificadores(x)) r.errores.push(`${ruta}: trae un identificador de agente o de conversacion`);
  return r.errores;
}
