// El veredicto de una llamada: de una traza y su caso, que texto va a que corrector y que se concluye.
// Dos partes que no se mezclan (kit/contratos/veredicto.ts):
//   objetivo  lo decide el juez. Llega hecho en el contexto: SIN_JUZGAR si la llamada no tiene juicio.
//   el resto  lo calcula el codigo: los datos dictados, la primera respuesta, «al final», el saludo,
//             la capa que se cayo primero, la rapidez de cada turno y las herramientas que se vieron.
// El codigo lee la conversacion (lo que el transcriptor entendio y lo que el agente dijo), no lo que el
// agente guarda por dentro. Un dato mal anotado no reprueba la llamada: queda como un hecho para el juez.
import type { Caso, DatoDictado } from "../contratos/caso.ts";
import type { Capa } from "../contratos/comun.ts";
import type { Contexto } from "../contratos/corrector.ts";
import type { Traza, TurnoDeTraza } from "../contratos/traza.ts";
import type { DatoRevisado, HerramientaVista, Objetivo, Veredicto } from "../contratos/veredicto.ts";
import { correctorDe } from "./indice.ts";
import { leerDato, peorPrimeraRespuesta, primeraRespuesta } from "./primera-respuesta.ts";
import type { LecturaDelDato } from "./primera-respuesta.ts";
import { revisarSaludo } from "./saludo.ts";
import type { SaludoEsperado } from "./saludo.ts";

/** Lo que el veredicto necesita ademas de la traza y el caso. Es la forma que usa kit/cli/informar.ts. */
export type ContextoDelVeredicto = {
  /** El hoy del pack (`pack.hoy`): con el se corrigen «mañana» y «pasado mañana». */
  hoy: string;
  /** El nombre con que el agente se presenta (`pack.saludo`). */
  saludo: SaludoEsperado;
  /** Lo que decidio el juez (aObjetivo del juicio), o SIN_JUZGAR. */
  objetivo: Objetivo;
};

function vacio(texto: string | null | undefined): boolean {
  return texto === null || texto === undefined || texto.trim() === "";
}

/** El turno del caso al que pertenece un turno de la traza. Si la traza no lo dice, vale el orden de envio. */
export function turnoDelCaso(t: TurnoDeTraza): number {
  return t.turno_del_caso ?? t.turno;
}

/** Los turnos de la traza en que el cliente dicto este dato: el primero y, si hubo, el segundo intento. */
export function intentosDelDato(traza: Traza, dato: DatoDictado): TurnoDeTraza[] {
  return traza.turnos.filter((t) => turnoDelCaso(t) === dato.turno);
}

function esperadoNormalizado(dato: DatoDictado): string {
  try {
    return correctorDe(dato.corrector).normalizar(dato.valor) || dato.valor;
  } catch {
    return dato.valor;
  }
}

/**
 * Revisa un dato dictado. Lee las respuestas del agente en los turnos de ese dato y vale el ultimo dato
 * de ese tipo que dijo: un error que se corrige dentro de la llamada no cuenta.
 *   turno        el turno de la traza donde el cliente lo dicto por primera vez: el que ve el juez.
 *   transcrito   lo que entendio el transcriptor en el ultimo intento.
 *   coincide     null si el corrector esta pendiente o el agente no dijo nada en esos turnos.
 */
export function revisarDato(traza: Traza, dato: DatoDictado, contexto: Contexto): DatoRevisado {
  const intentos = intentosDelDato(traza, dato);
  const base = { corrector: dato.corrector, esperado: esperadoNormalizado(dato), valido: dato.valido };
  if (intentos.length === 0) return { ...base, extraido: null, coincide: null, transcrito: null, turno: dato.turno };

  const lecturas = intentos.map((t) => leerDato(dato, t.respuesta, contexto));
  const conDato = lecturas.filter((l) => l.extraido !== null).at(-1);
  const leido = lecturas.some((l) => l.coincide !== null);
  return {
    ...base,
    extraido: conDato?.extraido?.valor ?? null,
    coincide: conDato ? conDato.coincide : leido ? false : null,
    transcrito: intentos[intentos.length - 1].transcrito,
    turno: intentos[0].turno,
  };
}

/** Un dato termino mal: el valido no quedo bien anotado; el imposible, el agente lo acepto. */
function terminoMal(revisado: DatoRevisado): boolean {
  return revisado.valido ? revisado.coincide === false : revisado.extraido !== null;
}

/**
 * La capa que se cayo primero. El resultado manda y las capas diagnostican:
 *   - si el juez dijo que cumplio, no hay capa;
 *   - si dijo que no cumplio, se buscan las fallas hasta el turno que nombro;
 *   - sin juez, se marca solo si el codigo ve una falla.
 * Los turnos se recorren en orden. En cada uno:
 *   turnos     el agente se adelanto (el transcriptor recibio la frase cortada, por eso va antes) o no respondio;
 *   escuchar   el transcriptor no entrego nada, o en el primer intento de un dato que termino mal
 *              no entrego el dato que dicto el cliente;
 *   entender   el transcriptor entrego bien ese dato y aun asi termino mal.
 * Si el juez dijo que no cumplio y el codigo no ve la falla, la capa es entender cuando el caso trae datos
 * dictados (Escuchar y Turnos quedaron revisados en ellos) y null cuando no los trae: ahi el codigo no
 * puede saber si el transcriptor entendio. Hablar queda sin evaluar: en esta version no se transcribe la voz del agente.
 */
export function capaQueSeCayo(traza: Traza, caso: Caso, datos: readonly DatoRevisado[], contexto: Contexto, objetivo: Objetivo): Capa | null {
  if (objetivo.estado === "cumplio") return null;
  const hasta = objetivo.estado === "no-cumplio" && objetivo.turno !== null ? objetivo.turno : Infinity;
  const malos = caso.datos.filter((_, i) => datos[i] !== undefined && terminoMal(datos[i]));

  for (const t of traza.turnos) {
    if (t.turno > hasta) break;
    if (t.adelantado) return "turnos";
    if (vacio(t.transcrito)) return "escuchar";
    if (vacio(t.respuesta)) return "turnos";
    for (const dato of malos) {
      if (intentosDelDato(traza, dato)[0]?.turno !== t.turno) continue;
      const oido: LecturaDelDato = leerDato(dato, t.transcrito, contexto);
      if (oido.coincide === false) return "escuchar";
      if (oido.coincide === true) return "entender";
    }
  }
  if (objetivo.estado !== "no-cumplio") return null;
  return caso.datos.length > 0 ? "entender" : null;
}

/** Las llamadas a herramientas que trae la traza, en orden. No hay correctores para ellas: se le muestran al juez. */
export function herramientasDe(traza: Traza): HerramientaVista[] {
  return traza.eventos.flatMap((e) =>
    e.herramienta ? [{ nombre: e.herramienta.nombre, parametros: e.herramienta.parametros ?? null, estado: e.herramienta.estado ?? null, t_ms: e.t_ms }] : [],
  );
}

/**
 * «Al final»: el agente termino con el dato bien despues del segundo intento. Mira solo los datos validos
 * que tuvieron segundo intento (el cliente repitio o corrigio). null si ninguno lo tuvo: los datos
 * imposibles no tienen reintento.
 */
function alFinal(traza: Traza, caso: Caso, datos: readonly DatoRevisado[]): boolean | null {
  const conReintento = caso.datos
    .map((dato, i) => ({ dato, revisado: datos[i] }))
    .filter(({ dato }) => dato.valido && intentosDelDato(traza, dato).some((t) => t.variante !== "normal"));
  if (conReintento.length === 0) return null;
  return caso.datos.every((dato, i) => !dato.valido || datos[i].coincide === true);
}

/** Arma el veredicto de una llamada. Falla si la traza no es de ese caso. */
export function veredictoDeLaLlamada(traza: Traza, caso: Caso, contexto: ContextoDelVeredicto): Veredicto {
  if (traza.caso !== caso.id) throw new Error(`La traza es del caso «${traza.caso}» y se pidio el veredicto con el caso «${caso.id}».`);
  const corrector: Contexto = { hoy: contexto.hoy };
  const datos = caso.datos.map((dato) => revisarDato(traza, dato, corrector));
  const primeras = caso.datos.map((dato) => {
    const primero = intentosDelDato(traza, dato)[0];
    return primero ? primeraRespuesta(dato, primero.respuesta, corrector) : null;
  });

  return {
    version: 1,
    caso: traza.caso,
    configuracion: traza.configuracion,
    repeticion: traza.repeticion,
    objetivo: contexto.objetivo,
    datos,
    primera_respuesta: caso.datos.length > 0 ? peorPrimeraRespuesta(primeras) : null,
    al_final: alFinal(traza, caso, datos),
    saludo: revisarSaludo(traza, contexto.saludo),
    capa: capaQueSeCayo(traza, caso, datos, corrector, contexto.objetivo),
    rapidez: traza.turnos.map((t) => ({ turno: t.turno, ms: t.rapidez_ms, adelantado: t.adelantado })),
    herramientas: herramientasDe(traza),
  };
}
