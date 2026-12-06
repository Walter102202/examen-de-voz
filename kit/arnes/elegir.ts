// Quien elige el audio que sigue, con codigo y sin modelo. Mira solo la ultima respuesta del
// agente. Hay dos, y `crearElegir()` toma la que corresponde:
//
//   elegirParaLosCasos   los casos del pack: el cliente dicta un dato y puede tener un segundo
//                        intento. Es la que se usa por defecto.
//   elegirParaElGuion    las conversaciones de guiones/, como la llamada del wifi: el turno que
//                        sigue lo dicen sus etiquetas `cuando`.
//
// El segundo intento (las dos usan la misma regla): despues de un turno con un dato, la
// primera respuesta del agente la decide `primeraRespuesta()` (kit/correctores/primera-respuesta.ts).
//   «lo anoto mal»   sale `si_anota_mal` del turno, con variante `corregir`.
//   «pidio repetir»  sale `si_pide_repetir` del turno, con variante `repetir`. En un turno con
//                    etiqueta, ademas el agente tiene que nombrar el dato de nuevo («rut»,
//                    «correo»): si no, siguio a otra cosa.
//   Si el turno no trae ese audio, no hay segundo intento. Uno solo por turno. Ninguno en un
//   caso que no debe aceptar el dato ni en un turno sin datos.

import type { Decision, ElegirSiguiente, EstadoDeLaLlamada } from "../contratos/adaptador.ts";
import type { Caso } from "../contratos/caso.ts";
import type { VarianteDeTurno } from "../contratos/traza.ts";
import { peorPrimeraRespuesta, primeraRespuesta } from "../correctores/primera-respuesta.ts";

/** En minusculas y sin tildes, como se comparan las palabras. */
export function sinTildes(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

type Etiqueta = {
  /** Si la respuesta, ya sin tildes, calza con la etiqueta. */
  reconoce(texto: string): boolean;
  /** Sale una sola vez: no calza si su turno ya se dijo. */
  unaVez: boolean;
  /** Solo calza cuando ya se dijeron los turnos anteriores que no se pueden saltar. */
  despuesDeLosAnteriores: boolean;
  /**
   * Cuando se mira. `normal`: primero, en el orden del guion. `baja`: despues de las normales, asi
   * no le gana a una etiqueta que pide otra cosa. `descarte`: al final, cuando ninguna otra calzo.
   */
  prioridad: "normal" | "baja" | "descarte";
};

const conPalabras = (palabras: RegExp) => (texto: string) => palabras.test(texto);

/** Lo ultimo que dice el agente: desde la ultima pregunta («¿…»), o la ultima frase si no pregunta. */
export function finalDeLaRespuesta(texto: string): string {
  const t = texto.trim();
  const pregunta = t.lastIndexOf("¿");
  if (pregunta >= 0) return t.slice(pregunta);
  const frases = t.split(/(?<=[.!?])\s+/).filter(Boolean);
  return frases[frases.length - 1] ?? "";
}

// Las etiquetas de packs/cl-base/guiones/README.md, con sus palabras.
export const ETIQUETAS: Record<string, Etiqueta> = {
  // «rut», y el turno todavia no se ha enviado.
  "pide-rut": { reconoce: conPalabras(/\brut\b/), unaVez: true, despuesDeLosAnteriores: false, prioridad: "normal" },
  // «correo», «mail» o «email», y el turno todavia no se ha enviado.
  "pide-correo": { reconoce: conPalabras(/\b(correo|mail|email)\b/), unaVez: true, despuesDeLosAnteriores: false, prioridad: "normal" },
  // La respuesta termina pidiendo confirmacion («¿está correcto?», «¿es correcto?», «¿lo confirma?»,
  // «¿cierto?») y no pide otro dato: por eso se mira despues de las normales. Se puede decir mas de
  // una vez, una por dato (decision de quien orquesta, 2026-12-06 05:31).
  "pide-confirmar": {
    reconoce: (texto) => /\bcorrect[oa]\b|\bconfirma\b|\bcierto\b/.test(finalDeLaRespuesta(texto)),
    unaVez: false,
    despuesDeLosAnteriores: false,
    prioridad: "baja",
  },
  // «2 minutos», «dos minutos» o «luz», o pregunta si volvio: «volvio», «funciona» o «tiene internet».
  // Ajuste del arnes: solo despues del RUT y del correo, para que un «¿no le funciona nada?» al
  // partir no cierre la llamada.
  "da-el-ultimo-paso": {
    reconoce: conPalabras(/\b(2|dos) minutos\b|\bluz\b|\bvolvio\b|\bfunciona\b|\btiene internet\b/),
    unaVez: false,
    despuesDeLosAnteriores: true,
    prioridad: "normal",
  },
  // Nada de lo anterior, con el RUT y el correo ya enviados. Se envia de nuevo despues de cada paso.
  // Se reconoce solo por descarte: no distingue un paso de otra frase del agente.
  "da-un-paso": { reconoce: () => true, unaVez: false, despuesDeLosAnteriores: true, prioridad: "descarte" },
};

/** Las etiquetas de un caso que el arnes no sabe reconocer. Esos turnos salen en el orden del guion. */
export function etiquetasDesconocidas(caso: Caso): string[] {
  return caso.turnos.flatMap((t, i) => (t.cuando !== undefined && !ETIQUETAS[t.cuando] ? [`${caso.id}, turno ${i + 1}: «${t.cuando}»`] : []));
}

/** Un guion es una conversacion de varios momentos: objetivo `conversacion` o turnos con etiqueta. */
export function esGuion(caso: Caso): boolean {
  return caso.objetivo === "conversacion" || caso.turnos.some((t) => t.cuando !== undefined);
}

export type OpcionesDeElegir = {
  /** El hoy del pack (`pack.hoy`): con el se leen «mañana» y «pasado mañana». */
  hoy?: string;
};

// Lo que comparten las dos: lo que ya se dijo y el segundo intento.
function memoria(caso: Caso, opciones: OpcionesDeElegir) {
  const contexto = { hoy: opciones.hoy ?? "" };
  const dichos = new Set<number>();
  const conSegundoIntento = new Set<number>();

  const enviar = (turno: number, variante: VarianteDeTurno): Decision => {
    dichos.add(turno);
    if (variante !== "normal") conSegundoIntento.add(turno);
    return { accion: "enviar", turno, variante };
  };

  /** El segundo intento del turno recien dicho, o null si no corresponde. */
  function segundoIntento(estado: EstadoDeLaLlamada, debeNombrar: ((texto: string) => boolean) | null): Decision | null {
    const turno = estado.turno;
    if (turno < 1 || estado.variante !== "normal" || conSegundoIntento.has(turno) || caso.tipo === "no-debe-aceptar") return null;
    const datos = caso.datos.filter((d) => d.turno === turno && d.valido);
    if (datos.length === 0) return null;
    const primera = peorPrimeraRespuesta(datos.map((d) => primeraRespuesta(d, estado.respuesta, contexto)));
    const delCaso = caso.turnos[turno - 1];
    if (primera === "mal" && delCaso.si_anota_mal) return enviar(turno, "corregir");
    if (primera === "repitio" && delCaso.si_pide_repetir) {
      if (debeNombrar && !debeNombrar(sinTildes(estado.respuesta))) return null;
      return enviar(turno, "repetir");
    }
    return null;
  }

  return { dichos, enviar, segundoIntento };
}

/**
 * Los casos del pack. Despues de cada turno, el segundo intento si corresponde; si no, el
 * turno siguiente en orden. Despues del ultimo, cuelga. Se crea una por llamada.
 */
export function elegirParaLosCasos(caso: Caso, opciones: OpcionesDeElegir = {}): ElegirSiguiente {
  const m = memoria(caso, opciones);
  return (estado) => {
    const otraVez = m.segundoIntento(estado, null);
    if (otraVez) return otraVez;
    if (estado.turno >= caso.turnos.length) return { accion: "colgar", motivo: "el cliente dijo su ultimo turno" };
    return m.enviar(estado.turno + 1, "normal");
  };
}

/**
 * Una conversacion de guiones/, como la llamada del wifi. Despues de cada respuesta:
 *  1. el segundo intento del turno recien dicho, si corresponde;
 *  2. si no, el primer turno, en orden, que toca: uno sin etiqueta (o con una que el arnes no
 *     reconoce) sale cuando ya se dijeron los anteriores; uno con etiqueta, cuando su etiqueta
 *     calza con la respuesta. `da-un-paso` se mira al final y se puede decir varias veces;
 *  3. si nada calza, sigue el orden del guion: el primer turno que falta por decir;
 *  4. despues de la respuesta al ultimo turno del guion, o si ya no queda nada por decir, cuelga.
 * Se crea una por llamada.
 */
export function elegirParaElGuion(caso: Caso, opciones: OpcionesDeElegir = {}): ElegirSiguiente {
  const m = memoria(caso, opciones);
  const n = caso.turnos.length;
  const etiquetaDe = (i: number): Etiqueta | null => {
    const cuando = caso.turnos[i - 1].cuando;
    return cuando !== undefined ? (ETIQUETAS[cuando] ?? null) : null;
  };
  // Los turnos que no se pueden saltar: todos menos los que se repiten (`da-un-paso`). Si el
  // agente da todos los pasos juntos, sale directo el ultimo.
  const obligatorio = (i: number): boolean => {
    const e = etiquetaDe(i);
    return e === null || e.unaVez;
  };
  const anterioresDichos = (turno: number): boolean => {
    for (let i = 1; i < turno; i++) if (obligatorio(i) && !m.dichos.has(i)) return false;
    return true;
  };

  // Primero los turnos sin etiqueta y los de etiqueta normal, en orden; despues los de prioridad
  // baja; al final el de descarte.
  function turnoQueToca(respuesta: string): number | null {
    const texto = sinTildes(respuesta);
    const disponible = (i: number, e: Etiqueta): boolean =>
      !(e.unaVez && m.dichos.has(i)) && !(e.despuesDeLosAnteriores && !anterioresDichos(i));
    for (const prioridad of ["normal", "baja", "descarte"] as const) {
      for (let i = 1; i <= n; i++) {
        const e = etiquetaDe(i);
        if (e === null) {
          if (prioridad === "normal" && !m.dichos.has(i) && anterioresDichos(i)) return i;
          continue;
        }
        if (e.prioridad === prioridad && disponible(i, e) && e.reconoce(texto)) return i;
      }
    }
    return null;
  }

  return (estado) => {
    const recien = estado.turno >= 1 ? etiquetaDe(estado.turno) : null;
    const otraVez = m.segundoIntento(estado, recien && recien.prioridad === "normal" ? recien.reconoce : null);
    if (otraVez) return otraVez;
    if (estado.turno === n) return { accion: "colgar", motivo: "el cliente dijo su ultimo turno" };
    const turno = turnoQueToca(estado.respuesta);
    if (turno !== null) return m.enviar(turno, "normal");
    // Nada calza: sigue el orden del guion.
    for (let i = 1; i <= n; i++) if (!m.dichos.has(i)) return m.enviar(i, "normal");
    return { accion: "colgar", motivo: "el cliente ya dijo todo su guion" };
  };
}

/** La que corresponde al caso: la del guion para una conversacion; la de los casos para lo demas. */
export function crearElegir(caso: Caso, opciones: OpcionesDeElegir = {}): ElegirSiguiente {
  return esGuion(caso) ? elegirParaElGuion(caso, opciones) : elegirParaLosCasos(caso, opciones);
}
