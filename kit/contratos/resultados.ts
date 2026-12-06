// Los resultados, en dos niveles: un archivo por configuracion y un indice para compararlas.
// Todo va calculado: el puntaje, el margen, la etiqueta y el veredicto frente a la referencia.
// La web solo pinta. Aqui no entra ningun identificador de agente ni de conversacion.
import { buscarIdentificadores, CAPAS, esEntero, esNumero, esNumeroONulo, esObjeto, esTexto, esTextoONulo, esUno, PRIMERAS_RESPUESTAS, revisor } from "./comun.ts";
import type { Capa, PrimeraRespuesta } from "./comun.ts";
import { AUDIOS, OBJETIVOS, TIPOS_DE_CASO } from "./caso.ts";
import type { CondicionDeAudio, Objetivo as TipoDeObjetivo, TipoDeCaso } from "./caso.ts";
import { ALOJAMIENTOS, CAMBIOS, MODELOS, PROMPTS, RITMOS_DE_TURNO } from "./configuracion.ts";
import type { Alojamiento, Cambio, Modelo, Prompt, RitmoDeTurno } from "./configuracion.ts";
import { ESTADOS_DEL_OBJETIVO, ESTADOS_DE_PASO } from "./veredicto.ts";
import type { EstadoDelObjetivo, EstadoDePaso } from "./veredicto.ts";

/** Las etiquetas del puntaje y desde que valor rigen. Decision de Walter del 2026-12-05. */
export const ETIQUETAS = [
  { clave: "listo", texto: "Listo para producción", desde: 90 },
  { clave: "casi", texto: "Casi listo", desde: 75 },
  { clave: "demo", texto: "Sirve para demo", desde: 50 },
  { clave: "reprobado", texto: "Reprobado", desde: 0 },
] as const;
export type ClaveDeEtiqueta = (typeof ETIQUETAS)[number]["clave"];
export type Etiqueta = { clave: ClaveDeEtiqueta; texto: string };

/** La referencia de rapidez que propone ElevenLabs: medio segundo. */
export const REFERENCIA_DE_RAPIDEZ_MS = 500;

export const ESTADOS_DE_CASO = ["cumple", "no-cumple", "sin-juzgar", "sin-rendir"] as const;
/** cumple: el juez dijo que cumplio en sus tres llamadas. sin-juzgar: hay llamadas, falta el juez. */
export type EstadoDeCaso = (typeof ESTADOS_DE_CASO)[number];

export const ESTADOS_DE_CORRIDA = ["rendido", "parcial", "sin-rendir"] as const;
export type EstadoDeCorrida = (typeof ESTADOS_DE_CORRIDA)[number];

export const VEREDICTOS_DE_COMPARACION = ["mejor", "peor", "empate"] as const;
export type VeredictoDeComparacion = (typeof VEREDICTOS_DE_COMPARACION)[number];

/**
 * El agente propio de un equipo (`llamar --agente`): no es una de las 14 configuraciones de la comparacion,
 * asi que no se sabe su prompt, su modelo, su turno ni donde corre. Esos cuatro campos dicen «propio».
 * Lo decidio quien orquesta el 2026-12-06 a las 05:22.
 */
export const PROPIO = "propio";

export type ConfiguracionResumida = {
  id: string;
  numero: number;
  nombre: string;
  prompt: Prompt | typeof PROPIO;
  modelo: Modelo | typeof PROPIO;
  turno: RitmoDeTurno | typeof PROPIO;
  alojamiento: Alojamiento | typeof PROPIO;
  cambia: Cambio;
  referencia: string | null;
};

export type Margen = { desde: number; hasta: number };

export type Puntaje = {
  /** De 0 a 100: porcentaje de casos en que el juez dijo que cumplio, tres de tres. null si esta sin juzgar. */
  valor: number | null;
  /** 95 %, remuestreando por frase base. */
  margen: Margen | null;
  etiqueta: Etiqueta | null;
  /** El margen cruza un corte de etiqueta. Manda el numero central y la etiqueta lo avisa. */
  cruza_corte: boolean;
  /** El texto del aviso, listo para mostrar. null si no cruza. */
  aviso: string | null;
  /** Casos del examen. */
  casos: number;
  /** Casos con sus llamadas hechas. */
  rendidos: number;
  /** Casos con veredicto del juez. */
  juzgados: number;
  /** Casos que cumplieron, tres de tres. */
  cumplidos: number;
  /** Porcentaje de llamadas en que el juez dijo que cumplio. null si esta sin juzgar. */
  promedio: number | null;
};

export type PorCapa = Record<Capa, number> & {
  /** Casos que no cumplieron y a los que no se les pudo marcar una capa. */
  sin_capa: number;
};

export type ResultadoDeMomento = {
  momento: string;
  /** El nombre que se muestra: "RUT", "Plata", "Resolver una duda". */
  nombre: string;
  casos: number;
  rendidos: number;
  /** Segun el juez, tres de tres. null si esta sin juzgar. */
  cumplidos: number | null;
  /** Casos en que el agente anoto bien el dato a la primera, tres de tres. Lo calcula el codigo. null si el momento no trae dato dictado. */
  a_la_primera: number | null;
  /** Casos en que termino con el dato bien, tres de tres. null si no aplica. */
  al_final: number | null;
  /** Llamadas segun su primera respuesta. null si el momento no trae dato dictado. */
  primera_respuesta: Record<PrimeraRespuesta, number> | null;
  /** De los casos que no cumplieron, donde se cayeron primero. Es la fila de la grilla. */
  capas: PorCapa;
};

export type Rapidez = {
  referencia_ms: number;
  /** Turnos medidos. Se compara solo el primer turno de cada llamada. */
  turnos: number;
  mediana_ms: number | null;
  /** El turno lento de cada veinte. */
  lento_de_veinte_ms: number | null;
  /** Turnos en que el agente se adelanto: no tienen segundos y se cuentan aparte. */
  adelantados: number;
  /** Turnos sin respuesta en 5 segundos: cuentan como el mas lento. */
  sin_respuesta: number;
};

export type FrenteAReferencia = {
  referencia: string;
  veredicto: VeredictoDeComparacion;
  /** Casos que cumple solo esta configuracion. */
  solo_esta: number;
  /** Casos que cumple solo la referencia. */
  solo_referencia: number;
  /** Puntos de diferencia: esta menos la referencia. */
  diferencia: number;
};

export type LlamadaDeCaso = {
  repeticion: number;
  objetivo: EstadoDelObjetivo;
  /** La razon del juez. */
  razon: string | null;
  primera_respuesta: PrimeraRespuesta | null;
  al_final: boolean | null;
  saludo: EstadoDePaso;
  capa: Capa | null;
  /** La rapidez del primer turno. */
  rapidez_ms: number | null;
  datos: { corrector: string; esperado: string; extraido: string | null; coincide: boolean | null }[];
  /** Lo que el agente dijo antes del primer turno del cliente. */
  saludo_texto: string | null;
  /** Por turno: lo que entendio el transcriptor y lo que respondio el agente. */
  turnos: { transcrito: string | null; respuesta: string | null }[];
  /** Ruta al audio del agente dentro de lo que se publica. null si no se exporto. */
  audio_agente: string | null;
};

export type ResultadoDeCaso = {
  id: string;
  momento: string;
  objetivo: TipoDeObjetivo;
  tipo: TipoDeCaso;
  audio: CondicionDeAudio;
  frase: string;
  situacion: string;
  /** Lo que dice el cliente, turno por turno. */
  cliente_dice: string[];
  estado: EstadoDeCaso;
  a_la_primera: boolean | null;
  al_final: boolean | null;
  llamadas: LlamadaDeCaso[];
};

/** Los resultados de una configuracion. */
export type Resultados = {
  version: 1;
  /** Fecha y hora en que se calculo. */
  generado: string;
  configuracion: ConfiguracionResumida;
  estado: EstadoDeCorrida;
  /** La linea que va bajo la etiqueta: «en 100 casos de un turno, con voces sintéticas». */
  alcance: string;
  puntaje: Puntaje;
  /** El saludo se mide en todas las llamadas. */
  saludo: { llamadas: number; pasaron: number };
  momentos: ResultadoDeMomento[];
  capas: PorCapa;
  rapidez: Rapidez;
  /** null en la base y cuando falta la referencia. */
  frente_a_referencia: FrenteAReferencia | null;
  casos: ResultadoDeCaso[];
};

export type EntradaDeIndice = ConfiguracionResumida & {
  estado: EstadoDeCorrida;
  /** El archivo de esta configuracion, relativo al indice. */
  archivo: string;
  puntaje: number | null;
  margen: Margen | null;
  etiqueta: Etiqueta | null;
  cruza_corte: boolean;
  rapidez_mediana_ms: number | null;
  lento_de_veinte_ms: number | null;
  frente_a_referencia: FrenteAReferencia | null;
};

/** El indice: una fila por configuracion, para la pantalla que compara. */
export type Indice = {
  version: 1;
  generado: string;
  pack: string;
  alcance: string;
  /** El id de la configuracion base. */
  base: string;
  configuraciones: EntradaDeIndice[];
};

/** La etiqueta que corresponde a un puntaje. */
export function etiquetaDe(puntaje: number): Etiqueta {
  const e = ETIQUETAS.find((x) => puntaje >= x.desde) ?? ETIQUETAS[ETIQUETAS.length - 1];
  return { clave: e.clave, texto: e.texto };
}

function revisarConfiguracion(x: unknown, donde: string, errores: string[]): void {
  if (!esObjeto(x)) {
    errores.push(`${donde}: falta`);
    return;
  }
  const exigir = (c: boolean, m: string) => {
    if (!c) errores.push(`${donde}${m}`);
  };
  exigir(esTexto(x.id), ".id: falta");
  exigir(esEntero(x.numero), ".numero: falta");
  exigir(esTexto(x.nombre), ".nombre: falta");
  const propio = x.prompt === PROPIO;
  // El agente propio lleva «propio» en los cuatro campos a la vez; una configuracion de la tabla, ninguno.
  exigir(propio || esUno(x.prompt, PROMPTS), ".prompt: no vale");
  exigir(propio ? x.modelo === PROPIO : esUno(x.modelo, MODELOS), ".modelo: no vale");
  exigir(propio ? x.turno === PROPIO : esUno(x.turno, RITMOS_DE_TURNO), ".turno: no vale");
  exigir(propio ? x.alojamiento === PROPIO : esUno(x.alojamiento, ALOJAMIENTOS), ".alojamiento: no vale");
  exigir(esUno(x.cambia, CAMBIOS), ".cambia: no vale");
  exigir(x.referencia === null || esTexto(x.referencia), ".referencia: id o null");
}

function esMargen(x: unknown): boolean {
  return x === null || (esObjeto(x) && esNumero(x.desde) && esNumero(x.hasta) && x.desde <= x.hasta);
}

function esEtiqueta(x: unknown): boolean {
  return x === null || (esObjeto(x) && ETIQUETAS.some((e) => e.clave === x.clave) && esTexto(x.texto));
}

function esPorCapa(x: unknown): boolean {
  return esObjeto(x) && CAPAS.every((c) => esEntero(x[c])) && esEntero(x.sin_capa);
}

function esFrenteAReferencia(x: unknown): boolean {
  return (
    x === null ||
    (esObjeto(x) &&
      esTexto(x.referencia) &&
      esUno(x.veredicto, VEREDICTOS_DE_COMPARACION) &&
      esEntero(x.solo_esta) &&
      esEntero(x.solo_referencia) &&
      esNumero(x.diferencia))
  );
}

/** Devuelve los errores de los resultados de una configuracion. Una lista vacia quiere decir que cumplen el formato. */
export function validarResultados(x: unknown): string[] {
  const r = revisor();
  if (!esObjeto(x)) return ["los resultados no son un objeto"];
  r.exigir(x.version === 1, "version: tiene que ser 1");
  r.exigir(esTexto(x.generado), "generado: falta");
  revisarConfiguracion(x.configuracion, "configuracion", r.errores);
  r.exigir(esUno(x.estado, ESTADOS_DE_CORRIDA), `estado: uno de ${ESTADOS_DE_CORRIDA.join(", ")}`);
  r.exigir(esTexto(x.alcance), "alcance: falta la linea de lo que se rindio");

  if (!esObjeto(x.puntaje)) r.errores.push("puntaje: falta");
  else {
    const p = x.puntaje;
    r.exigir(p.valor === null || (esNumero(p.valor) && p.valor >= 0 && p.valor <= 100), "puntaje.valor: de 0 a 100 o null");
    r.exigir(esMargen(p.margen), "puntaje.margen: desde y hasta, o null");
    r.exigir(esEtiqueta(p.etiqueta), "puntaje.etiqueta: clave y texto, o null");
    r.exigir(typeof p.cruza_corte === "boolean", "puntaje.cruza_corte: true o false");
    r.exigir(esTextoONulo(p.aviso), "puntaje.aviso: texto o null");
    for (const campo of ["casos", "rendidos", "juzgados", "cumplidos"]) {
      r.exigir(esEntero(p[campo]) && (p[campo] as number) >= 0, `puntaje.${campo}: falta`);
    }
    r.exigir(esNumeroONulo(p.promedio), "puntaje.promedio: numero o null");
    r.exigir((p.valor === null) === (p.etiqueta === null), "puntaje: sin valor no hay etiqueta, y con valor si");
  }

  r.exigir(esObjeto(x.saludo) && esEntero(x.saludo.llamadas) && esEntero(x.saludo.pasaron), "saludo: llamadas y pasaron");
  r.exigir(esPorCapa(x.capas), "capas: las cuatro capas y sin_capa");

  r.exigir(Array.isArray(x.momentos), "momentos: tiene que ser una lista");
  (Array.isArray(x.momentos) ? x.momentos : []).forEach((m, i) => {
    if (!esObjeto(m)) {
      r.errores.push(`momentos[${i}]: no es un objeto`);
      return;
    }
    r.exigir(esTexto(m.momento) && esTexto(m.nombre), `momentos[${i}]: momento y nombre`);
    r.exigir(esEntero(m.casos) && esEntero(m.rendidos), `momentos[${i}]: casos y rendidos`);
    r.exigir(m.cumplidos === null || esEntero(m.cumplidos), `momentos[${i}].cumplidos: numero o null`);
    r.exigir(m.a_la_primera === null || esEntero(m.a_la_primera), `momentos[${i}].a_la_primera: numero o null`);
    r.exigir(m.al_final === null || esEntero(m.al_final), `momentos[${i}].al_final: numero o null`);
    r.exigir(
      m.primera_respuesta === null || (esObjeto(m.primera_respuesta) && PRIMERAS_RESPUESTAS.every((k) => esEntero((m.primera_respuesta as Record<string, unknown>)[k]))),
      `momentos[${i}].primera_respuesta: bien, repitio y mal, o null`,
    );
    r.exigir(esPorCapa(m.capas), `momentos[${i}].capas: las cuatro capas y sin_capa`);
  });

  if (!esObjeto(x.rapidez)) r.errores.push("rapidez: falta");
  else {
    const v = x.rapidez;
    r.exigir(esNumero(v.referencia_ms), "rapidez.referencia_ms: falta");
    r.exigir(esEntero(v.turnos) && esEntero(v.adelantados) && esEntero(v.sin_respuesta), "rapidez: turnos, adelantados y sin_respuesta");
    r.exigir(esNumeroONulo(v.mediana_ms) && esNumeroONulo(v.lento_de_veinte_ms), "rapidez: mediana_ms y lento_de_veinte_ms, numero o null");
  }

  r.exigir(esFrenteAReferencia(x.frente_a_referencia), "frente_a_referencia: referencia, veredicto y diferencias, o null");

  r.exigir(Array.isArray(x.casos), "casos: tiene que ser una lista");
  (Array.isArray(x.casos) ? x.casos : []).forEach((c, i) => {
    if (!esObjeto(c)) {
      r.errores.push(`casos[${i}]: no es un objeto`);
      return;
    }
    r.exigir(esTexto(c.id) && esTexto(c.momento) && esTexto(c.frase), `casos[${i}]: id, momento y frase`);
    r.exigir(esUno(c.objetivo, OBJETIVOS), `casos[${i}].objetivo: no vale`);
    r.exigir(esUno(c.tipo, TIPOS_DE_CASO), `casos[${i}].tipo: no vale`);
    r.exigir(esUno(c.audio, AUDIOS), `casos[${i}].audio: no vale`);
    r.exigir(typeof c.situacion === "string", `casos[${i}].situacion: falta`);
    r.exigir(Array.isArray(c.cliente_dice) && c.cliente_dice.every((t) => typeof t === "string"), `casos[${i}].cliente_dice: lista de textos`);
    r.exigir(esUno(c.estado, ESTADOS_DE_CASO), `casos[${i}].estado: uno de ${ESTADOS_DE_CASO.join(", ")}`);
    r.exigir(c.a_la_primera === null || typeof c.a_la_primera === "boolean", `casos[${i}].a_la_primera: true, false o null`);
    r.exigir(c.al_final === null || typeof c.al_final === "boolean", `casos[${i}].al_final: true, false o null`);
    r.exigir(Array.isArray(c.llamadas), `casos[${i}].llamadas: tiene que ser una lista`);
    (Array.isArray(c.llamadas) ? c.llamadas : []).forEach((l, j) => {
      const donde = `casos[${i}].llamadas[${j}]`;
      if (!esObjeto(l)) {
        r.errores.push(`${donde}: no es un objeto`);
        return;
      }
      r.exigir(esEntero(l.repeticion), `${donde}.repeticion: falta`);
      r.exigir(esUno(l.objetivo, ESTADOS_DEL_OBJETIVO), `${donde}.objetivo: no vale`);
      r.exigir(esTextoONulo(l.razon), `${donde}.razon: texto o null`);
      r.exigir(l.primera_respuesta === null || esUno(l.primera_respuesta, PRIMERAS_RESPUESTAS), `${donde}.primera_respuesta: no vale`);
      r.exigir(l.al_final === null || typeof l.al_final === "boolean", `${donde}.al_final: true, false o null`);
      r.exigir(esUno(l.saludo, ESTADOS_DE_PASO), `${donde}.saludo: no vale`);
      r.exigir(l.capa === null || esUno(l.capa, CAPAS), `${donde}.capa: no vale`);
      r.exigir(esNumeroONulo(l.rapidez_ms), `${donde}.rapidez_ms: numero o null`);
      r.exigir(Array.isArray(l.datos) && Array.isArray(l.turnos), `${donde}: datos y turnos son listas`);
      r.exigir(esTextoONulo(l.saludo_texto) && esTextoONulo(l.audio_agente), `${donde}: saludo_texto y audio_agente, texto o null`);
    });
  });

  for (const ruta of buscarIdentificadores(x)) r.errores.push(`${ruta}: trae un identificador de agente o de conversacion`);
  return r.errores;
}

/** Devuelve los errores del indice. Una lista vacia quiere decir que cumple el formato. */
export function validarIndice(x: unknown): string[] {
  const r = revisor();
  if (!esObjeto(x)) return ["el indice no es un objeto"];
  r.exigir(x.version === 1, "version: tiene que ser 1");
  r.exigir(esTexto(x.generado), "generado: falta");
  r.exigir(esTexto(x.pack), "pack: falta");
  r.exigir(esTexto(x.alcance), "alcance: falta");
  r.exigir(esTexto(x.base), "base: falta el id de la configuracion base");
  r.exigir(Array.isArray(x.configuraciones), "configuraciones: tiene que ser una lista");
  const lista = Array.isArray(x.configuraciones) ? x.configuraciones : [];
  lista.forEach((c, i) => {
    const donde = `configuraciones[${i}]`;
    revisarConfiguracion(c, donde, r.errores);
    if (!esObjeto(c)) return;
    r.exigir(esUno(c.estado, ESTADOS_DE_CORRIDA), `${donde}.estado: no vale`);
    r.exigir(esTexto(c.archivo), `${donde}.archivo: falta`);
    r.exigir(c.puntaje === null || (esNumero(c.puntaje) && c.puntaje >= 0 && c.puntaje <= 100), `${donde}.puntaje: de 0 a 100 o null`);
    r.exigir(esMargen(c.margen), `${donde}.margen: desde y hasta, o null`);
    r.exigir(esEtiqueta(c.etiqueta), `${donde}.etiqueta: clave y texto, o null`);
    r.exigir(typeof c.cruza_corte === "boolean", `${donde}.cruza_corte: true o false`);
    r.exigir(esNumeroONulo(c.rapidez_mediana_ms) && esNumeroONulo(c.lento_de_veinte_ms), `${donde}: rapidez, numero o null`);
    r.exigir(esFrenteAReferencia(c.frente_a_referencia), `${donde}.frente_a_referencia: no vale`);
  });
  r.exigir(lista.some((c) => esObjeto(c) && c.id === x.base) || lista.length === 0, "base: no esta en la lista de configuraciones");
  for (const ruta of buscarIdentificadores(x)) r.errores.push(`${ruta}: trae un identificador de agente o de conversacion`);
  return r.errores;
}
