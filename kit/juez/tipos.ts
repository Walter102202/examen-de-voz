// El juez: lee el system prompt del agente y una llamada completa, y dice si el agente cumplio su objetivo.
// Solo dos respuestas posibles. El codigo no decide el objetivo: le informa al juez los datos que reviso.
import { esEntero, esObjeto, esTexto, esTextoONulo, revisor } from "../contratos/comun.ts";
import type { DatoRevisado, Objetivo } from "../contratos/veredicto.ts";

/** Un turno de la llamada, numerado como en la traza: 0 es el saludo y desde 1 van los turnos del cliente. */
export type TurnoParaJuez = {
  turno: number;
  /** Lo que el cliente dijo de verdad, segun el caso. null en el saludo. */
  cliente_dijo: string | null;
  /** Lo que el transcriptor del agente entendio. null si no llego o en el saludo. */
  transcrito: string | null;
  /** Lo que el agente dijo: el saludo en el turno 0 y su respuesta en los demas. null si no dijo nada. */
  agente: string | null;
  /** Solo en un segundo intento: "el cliente repite el dato" o "el cliente dice que no y lo dicta de nuevo". */
  nota?: string;
};

export type HerramientaParaJuez = {
  nombre: string;
  parametros: unknown;
  estado: string | null;
  /** Durante que turno se llamo. null si no se sabe. */
  turno: number | null;
};

/** Todo lo que el juez lee de una llamada. */
export type EntradaJuez = {
  caso: string;
  configuracion: string;
  repeticion: number;
  /** El system prompt del agente, tal cual. */
  prompt_del_agente: string;
  /** Para que llama el cliente. Es contexto, no una respuesta esperada. */
  situacion: string;
  /** El dia de la llamada segun el agente: el hoy del pack, "2026-12-07". Con el se leen «mañana» o «el viernes». */
  hoy?: string;
  turnos: TurnoParaJuez[];
  herramientas: HerramientaParaJuez[];
  /** Lo que el codigo comprobo de cada dato que el cliente dicto. */
  hechos: DatoRevisado[];
  /** Como termino la llamada, si se sabe: "fin", "sin-respuesta", "tope", "error". */
  cierre?: string;
};

/** Lo que responde el modelo. */
export type RespuestaDelJuez = {
  /** Una frase simple. */
  razon: string;
  /** El turno donde se ve. */
  turno: number;
  cumplio: boolean;
};

/** Lo que se guarda junto a la traza, en <caso>.<n>.juicio.json. */
export type Juicio = RespuestaDelJuez & {
  version: 1;
  caso: string;
  configuracion: string;
  repeticion: number;
  juez: {
    /** "anthropic" o "falso". */
    id: string;
    /** El modelo que respondio. */
    modelo: string;
    /** El modelo que se pidio. Es distinto del que respondio solo si entro el modelo de respaldo. */
    modelo_pedido: string;
    /** La version de las instrucciones. */
    version: string;
    /** Huella del texto de las instrucciones: delata un cambio sin subir la version. */
    huella_instrucciones: string;
    esfuerzo: string | null;
  };
  /** Huella de lo que el juez leyo. Si la traza o los hechos cambian despues, deja de calzar. */
  huella_entrada: string;
  juzgado_en: string;
  /** Los tokens que gasto el juicio, como los informa la API. */
  uso?: Record<string, number>;
  /** Solo si este juicio reemplazo a otro a pedido: el anterior, completo. */
  reemplaza?: unknown;
};

export type Juez = {
  id: string;
  juzgar(entrada: EntradaJuez): Promise<Juicio>;
};

/** Un error del juez que no se arregla reintentando: clave mala, pedido mal armado, el modelo se nego. */
export class ErrorDelJuez extends Error {
  definitivo: boolean;
  constructor(mensaje: string, definitivo = true) {
    super(mensaje);
    this.name = "ErrorDelJuez";
    this.definitivo = definitivo;
  }
}

export function validarEntradaJuez(x: unknown): string[] {
  const r = revisor();
  if (!esObjeto(x)) return ["la entrada del juez no es un objeto"];
  r.exigir(esTexto(x.caso), "caso: falta");
  r.exigir(esTexto(x.configuracion), "configuracion: falta");
  r.exigir(esEntero(x.repeticion) && (x.repeticion as number) >= 1, "repeticion: tiene que ser 1 o mas");
  r.exigir(esTexto(x.prompt_del_agente), "prompt_del_agente: falta el system prompt del agente");
  r.exigir(esTexto(x.situacion), "situacion: falta para que llama el cliente");
  if (x.hoy !== undefined) r.exigir(typeof x.hoy === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.hoy), 'hoy: una fecha como "2026-12-07"');
  const turnos = Array.isArray(x.turnos) ? x.turnos : [];
  r.exigir(turnos.length > 0, "turnos: la llamada no trae ningun turno");
  const vistos = new Set<number>();
  turnos.forEach((t, i) => {
    if (!esObjeto(t)) {
      r.errores.push(`turnos[${i}]: no es un objeto`);
      return;
    }
    r.exigir(esEntero(t.turno) && (t.turno as number) >= 0, `turnos[${i}].turno: 0 o mas`);
    r.exigir(!vistos.has(t.turno as number), `turnos[${i}].turno: repetido`);
    vistos.add(t.turno as number);
    r.exigir(esTextoONulo(t.cliente_dijo), `turnos[${i}].cliente_dijo: texto o null`);
    r.exigir(esTextoONulo(t.transcrito), `turnos[${i}].transcrito: texto o null`);
    r.exigir(esTextoONulo(t.agente), `turnos[${i}].agente: texto o null`);
  });
  r.exigir(Array.isArray(x.herramientas), "herramientas: tiene que ser una lista, aunque venga vacia");
  r.exigir(Array.isArray(x.hechos), "hechos: tiene que ser una lista, aunque venga vacia");
  return r.errores;
}

/** Revisa lo que respondio el modelo contra los turnos de la llamada. */
export function validarRespuestaDelJuez(x: unknown, turnosValidos: number[]): string[] {
  const r = revisor();
  if (!esObjeto(x)) return ["la respuesta del juez no es un objeto"];
  r.exigir(typeof x.cumplio === "boolean", "cumplio: tiene que ser true o false");
  r.exigir(esTexto(x.razon), "razon: falta la frase");
  r.exigir(
    esEntero(x.turno) && turnosValidos.includes(x.turno as number),
    `turno: tiene que ser uno de los turnos de la llamada (${turnosValidos.join(", ")})`,
  );
  return r.errores;
}

export function validarJuicio(x: unknown): string[] {
  const r = revisor();
  if (!esObjeto(x)) return ["el juicio no es un objeto"];
  r.exigir(x.version === 1, "version: tiene que ser 1");
  r.exigir(esTexto(x.caso), "caso: falta");
  r.exigir(esTexto(x.configuracion), "configuracion: falta");
  r.exigir(esEntero(x.repeticion) && (x.repeticion as number) >= 1, "repeticion: tiene que ser 1 o mas");
  r.exigir(typeof x.cumplio === "boolean", "cumplio: tiene que ser true o false");
  r.exigir(esTexto(x.razon), "razon: falta la frase");
  r.exigir(esEntero(x.turno) && (x.turno as number) >= 0, "turno: 0 o mas");
  if (!esObjeto(x.juez)) r.errores.push("juez: falta");
  else {
    r.exigir(esTexto(x.juez.id), "juez.id: falta");
    r.exigir(esTexto(x.juez.modelo), "juez.modelo: falta el modelo que respondio");
    r.exigir(esTexto(x.juez.modelo_pedido), "juez.modelo_pedido: falta");
    r.exigir(esTexto(x.juez.version), "juez.version: falta la version de las instrucciones");
    r.exigir(esTexto(x.juez.huella_instrucciones), "juez.huella_instrucciones: falta");
  }
  r.exigir(esTexto(x.huella_entrada), "huella_entrada: falta");
  r.exigir(esTexto(x.juzgado_en), "juzgado_en: falta");
  return r.errores;
}

/** Pasa un juicio guardado a la parte «objetivo» del veredicto de la llamada. */
export function aObjetivo(juicio: Juicio): Objetivo {
  return {
    estado: juicio.cumplio ? "cumplio" : "no-cumplio",
    razon: juicio.razon,
    turno: juicio.turno,
    juez: { modelo: juicio.juez.modelo, version: juicio.juez.version },
  };
}
