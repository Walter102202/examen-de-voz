// Un caso: una llamada de prueba. El cliente es un audio grabado; el agente es el que se evalua.
import { esEntero, esObjeto, esTexto, esUno, revisor } from "./comun.ts";

export const OBJETIVOS = ["tomar", "capturar", "entregar", "resolver", "conversacion"] as const;
export type Objetivo = (typeof OBJETIVOS)[number];

export const TIPOS_DE_CASO = ["base", "aguanta", "no-debe-aceptar"] as const;
export type TipoDeCaso = (typeof TIPOS_DE_CASO)[number];

export const AUDIOS = ["escritorio", "telefono", "ruido"] as const;
export type CondicionDeAudio = (typeof AUDIOS)[number];

export const GRAVEDADES = ["normal", "critica"] as const;
export type Gravedad = (typeof GRAVEDADES)[number];

export const ORIGENES = ["sintetico", "real", "llamada-propia"] as const;
export type Origen = (typeof ORIGENES)[number];

/** Un audio del cliente: el texto tal como se dice y la ruta al archivo, relativa al pack. */
export type AudioDelCliente = { texto: string; audio: string };

export type TurnoDelCliente = AudioDelCliente & {
  /** Lo que el agente tiene que haber pedido para que este turno salga, como "pide-rut". Sin esto, sale en orden. */
  cuando?: string;
  /** Lo que se envia si el agente pide repetir. Si falta, se repite el mismo audio. */
  si_pide_repetir?: AudioDelCliente;
  /** Lo que se envia si el agente repite un dato malo: «No, …» y el dato de nuevo. */
  si_anota_mal?: AudioDelCliente;
};

/** Un dato que el cliente dicta. El dato correcto viene en el audio: por eso lo revisa el codigo. */
export type DatoDictado = {
  /** "rut", "monto", "fecha", "hora", "telefono", "nombre" o "correo". */
  corrector: string;
  /** El dato correcto, escrito como lo normaliza su corrector: "18765432-7", "2026-12-15", "15:30". */
  valor: string;
  /** En que turno del cliente se dicta, desde 1. */
  turno: number;
  /** false: es un dato imposible (un RUT con digito verificador malo) y el agente no lo debe aceptar. */
  valido: boolean;
  /** Telefono dictado de a pares: como se agrupo, por ejemplo "9 87 65 43 21". */
  agrupacion?: string;
  /** Nombre: otras formas de escribirlo que tambien valen. */
  variantes?: string[];
};

export type Caso = {
  id: string;
  /** La fila del pack: "rut", "plata", "fecha", "telefono", "datos", "entregar", "resolver"… */
  momento: string;
  objetivo: Objetivo;
  tipo: TipoDeCaso;
  /** Una linea: para que llama el cliente. Es contexto para el juez, no una respuesta esperada. */
  situacion: string;
  /** Lo que dice el cliente, en orden. Cada llamada parte con el saludo del agente. */
  turnos: TurnoDelCliente[];
  /** Lo que el cliente dicta. Entregar un dato y resolver una duda no traen respuesta esperada. */
  datos: DatoDictado[];
  audio: CondicionDeAudio;
  /** La frase base. Las tres condiciones de audio de una frase comparten este valor: agrupa para el margen. */
  frase: string;
  /** El caso limpio con el que se compara. null en los casos base. */
  base: string | null;
  gravedad: Gravedad;
  origen: Origen;
  repeticiones: number;
};

function revisarAudio(x: unknown, donde: string, errores: string[]): void {
  if (!esObjeto(x)) {
    errores.push(`${donde}: falta`);
    return;
  }
  if (!esTexto(x.texto)) errores.push(`${donde}.texto: falta el texto tal como se dice`);
  if (!esTexto(x.audio)) errores.push(`${donde}.audio: falta la ruta del audio`);
}

/** Devuelve los errores del caso. Una lista vacia quiere decir que cumple el formato. */
export function validarCaso(x: unknown): string[] {
  const r = revisor();
  if (!esObjeto(x)) return ["el caso no es un objeto"];
  r.exigir(esTexto(x.id), "id: falta");
  r.exigir(esTexto(x.momento), "momento: falta");
  r.exigir(esUno(x.objetivo, OBJETIVOS), `objetivo: tiene que ser uno de ${OBJETIVOS.join(", ")}`);
  r.exigir(esUno(x.tipo, TIPOS_DE_CASO), `tipo: tiene que ser uno de ${TIPOS_DE_CASO.join(", ")}`);
  r.exigir(esTexto(x.situacion), "situacion: falta la linea que dice para que llama el cliente");
  r.exigir(esUno(x.audio, AUDIOS), `audio: tiene que ser uno de ${AUDIOS.join(", ")}`);
  r.exigir(esTexto(x.frase), "frase: falta la frase base");
  r.exigir(x.base === null || esTexto(x.base), "base: tiene que ser el id del caso limpio o null");
  r.exigir(x.tipo !== "aguanta" || esTexto(x.base), "base: un caso que aguanta necesita su caso limpio");
  r.exigir(esUno(x.gravedad, GRAVEDADES), `gravedad: tiene que ser uno de ${GRAVEDADES.join(", ")}`);
  r.exigir(esUno(x.origen, ORIGENES), `origen: tiene que ser uno de ${ORIGENES.join(", ")}`);
  r.exigir(esEntero(x.repeticiones) && (x.repeticiones as number) >= 1, "repeticiones: tiene que ser 1 o mas");

  const turnos = Array.isArray(x.turnos) ? x.turnos : [];
  r.exigir(turnos.length > 0, "turnos: el cliente tiene que decir algo");
  turnos.forEach((t, i) => {
    revisarAudio(t, `turnos[${i}]`, r.errores);
    if (esObjeto(t)) {
      if (t.cuando !== undefined) r.exigir(esTexto(t.cuando), `turnos[${i}].cuando: vacio`);
      if (t.si_pide_repetir !== undefined) revisarAudio(t.si_pide_repetir, `turnos[${i}].si_pide_repetir`, r.errores);
      if (t.si_anota_mal !== undefined) revisarAudio(t.si_anota_mal, `turnos[${i}].si_anota_mal`, r.errores);
    }
  });

  r.exigir(Array.isArray(x.datos), "datos: tiene que ser una lista, aunque venga vacia");
  (Array.isArray(x.datos) ? x.datos : []).forEach((d, i) => {
    if (!esObjeto(d)) {
      r.errores.push(`datos[${i}]: no es un objeto`);
      return;
    }
    r.exigir(esTexto(d.corrector), `datos[${i}].corrector: falta`);
    r.exigir(esTexto(d.valor), `datos[${i}].valor: falta`);
    r.exigir(
      esEntero(d.turno) && (d.turno as number) >= 1 && (d.turno as number) <= Math.max(turnos.length, 1),
      `datos[${i}].turno: tiene que apuntar a un turno del cliente, desde 1`,
    );
    r.exigir(typeof d.valido === "boolean", `datos[${i}].valido: tiene que ser true o false`);
    if (d.agrupacion !== undefined) r.exigir(esTexto(d.agrupacion), `datos[${i}].agrupacion: vacia`);
    if (d.variantes !== undefined) {
      r.exigir(Array.isArray(d.variantes) && d.variantes.every(esTexto), `datos[${i}].variantes: lista de textos`);
    }
  });
  return r.errores;
}
