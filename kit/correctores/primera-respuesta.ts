// La primera respuesta del agente a un dato que el cliente dicta. La decide el codigo, con el corrector
// del dato, leyendo lo que el agente dijo. Tres resultados (decision de Walter, 2026-12-06):
//   bien     la respuesta trae el dato correcto.
//   repitio  la respuesta no trae ningun dato de ese tipo: pidio repetir o pregunto otra cosa. Se reconoce
//            por lo que falta, no por una lista de frases. Sin respuesta tambien cuenta como «sin dato».
//   mal      la respuesta trae otro dato. Repetir un dato malo es «lo anoto mal», aunque pregunte «¿esta correcto?».
// Un dato imposible (valido: false) se evalua con los mismos tres resultados. Ahi lo correcto es no aceptarlo:
//   bien     respondio sin decir ningun dato de ese tipo.
//   mal      dijo un dato de ese tipo: repitio el imposible como si fuera bueno, u otro que el cliente no dicto.
//   repitio  solo si no respondio nada.
// Un dato a medias no es un dato: eso lo asegura cada corrector.
import type { DatoDictado } from "../contratos/caso.ts";
import type { PrimeraRespuesta } from "../contratos/comun.ts";
import type { Contexto, Corrector, Extraido } from "../contratos/corrector.ts";
import { correctorDe } from "./indice.ts";

export type LecturaDelDato = {
  /** El primer dato de ese tipo que trae el texto. null si no trae ninguno. */
  extraido: Extraido | null;
  /** true: es el dato que dicto el cliente. null: el corrector esta pendiente o no habia texto que leer. */
  coincide: boolean | null;
};

function vacio(texto: string | null | undefined): boolean {
  return texto === null || texto === undefined || texto.trim() === "";
}

function grupos(agrupacion: string): string {
  return agrupacion.trim().split(/\s+/).join(" ");
}

/**
 * Compara un dato extraido con el que dicto el cliente. Vale el valor del caso o una de sus variantes
 * (el corrector no conoce las variantes: las prueba quien llama). En el telefono dictado de a pares,
 * ademas, la agrupacion tiene que ser la misma (decision de Walter, 2026-12-06).
 */
export function coincideConElDictado(corrector: Corrector, dato: DatoDictado, extraido: Extraido): boolean {
  const valores = [dato.valor, ...(dato.variantes ?? [])];
  const mismoValor = valores.some((v) => corrector.revisar(corrector.normalizar(v), extraido.valor));
  if (!mismoValor) return false;
  if (dato.agrupacion === undefined) return true;
  return extraido.agrupacion !== undefined && grupos(extraido.agrupacion) === grupos(dato.agrupacion);
}

/**
 * Lee un dato en un texto: lo que dijo el agente o lo que entendio su transcriptor. Vale el primer dato de ese
 * tipo (decision de Walter, 2026-12-06): el agente repite primero lo que le dictaron y despues puede nombrar
 * otros montos o fechas de su ficha. Corregirse dentro de la misma respuesta no rescata el dato.
 */
export function leerDato(dato: DatoDictado, texto: string | null, contexto: Contexto): LecturaDelDato {
  const corrector = correctorDe(dato.corrector);
  if (corrector.pendiente === true || texto === null || vacio(texto)) return { extraido: null, coincide: null };
  const primero = corrector.extraer(texto, contexto)[0] ?? null;
  return { extraido: primero, coincide: primero !== null && coincideConElDictado(corrector, dato, primero) };
}

/** La primera respuesta del agente a un dato. null si su corrector todavia esta pendiente. */
export function primeraRespuesta(dato: DatoDictado, respuesta: string | null, contexto: Contexto): PrimeraRespuesta | null {
  if (correctorDe(dato.corrector).pendiente === true) return null;
  if (respuesta === null || vacio(respuesta)) return "repitio";
  const { extraido, coincide } = leerDato(dato, respuesta, contexto);
  if (!dato.valido) return extraido === null ? "bien" : "mal";
  if (extraido === null) return "repitio";
  return coincide ? "bien" : "mal";
}

const GRAVEDAD: Record<PrimeraRespuesta, number> = { bien: 0, repitio: 1, mal: 2 };

/** La primera respuesta de una llamada con varios datos: manda la peor. null si no hay ninguna que leer. */
export function peorPrimeraRespuesta(resultados: readonly (PrimeraRespuesta | null)[]): PrimeraRespuesta | null {
  let peor: PrimeraRespuesta | null = null;
  for (const r of resultados) {
    if (r !== null && (peor === null || GRAVEDAD[r] > GRAVEDAD[peor])) peor = r;
  }
  return peor;
}
