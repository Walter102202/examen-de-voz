// Ayudas compartidas por los formatos. Los formatos los cambia solo quien orquesta.

export function esObjeto(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

export function esTexto(x: unknown): x is string {
  return typeof x === "string" && x.trim().length > 0;
}

export function esNumero(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x);
}

export function esEntero(x: unknown): x is number {
  return esNumero(x) && Number.isInteger(x);
}

export function esUno<T extends string>(x: unknown, valores: readonly T[]): x is T {
  return typeof x === "string" && (valores as readonly string[]).includes(x);
}

export function esTextoONulo(x: unknown): x is string | null {
  return x === null || typeof x === "string";
}

export function esNumeroONulo(x: unknown): x is number | null {
  return x === null || esNumero(x);
}

export type Revisor = {
  errores: string[];
  exigir(condicion: boolean, mensaje: string): void;
};

/** Junta los errores de una validacion. Una lista vacia quiere decir que el dato cumple el formato. */
export function revisor(): Revisor {
  const errores: string[] = [];
  return {
    errores,
    exigir(condicion, mensaje) {
      if (!condicion) errores.push(mensaje);
    },
  };
}

// Un identificador real de agente o de conversacion: el prefijo, y despues 16 o mas letras y cifras con
// al menos una cifra. No calza con nombres de eventos como agent_response o agent_tool_request.
const IDENTIFICADOR = /\b(?:agent|conv)_(?=[a-z0-9]*\d)[a-z0-9]{16,}\b/i;

export function tieneIdentificador(texto: string): boolean {
  return IDENTIFICADOR.test(texto);
}

/** Recorre un valor entero y devuelve las rutas donde aparece un identificador de agente o de conversacion. */
export function buscarIdentificadores(valor: unknown, ruta = ""): string[] {
  if (typeof valor === "string") return tieneIdentificador(valor) ? [ruta || "(raiz)"] : [];
  if (Array.isArray(valor)) return valor.flatMap((v, i) => buscarIdentificadores(v, `${ruta}[${i}]`));
  if (esObjeto(valor)) {
    return Object.entries(valor).flatMap(([clave, v]) => {
      const aqui = ruta ? `${ruta}.${clave}` : clave;
      const enClave = /^(agent_?id|agentId|conversation_?id|conversationId)$/i.test(clave) ? [aqui] : [];
      return [...enClave, ...buscarIdentificadores(v, aqui)];
    });
  }
  return [];
}

export const CAPAS = ["escuchar", "turnos", "entender", "hablar"] as const;
export type Capa = (typeof CAPAS)[number];

export const PRIMERAS_RESPUESTAS = ["bien", "repitio", "mal"] as const;
/** Lo anoto bien, pidio repetir o lo anoto mal. */
export type PrimeraRespuesta = (typeof PRIMERAS_RESPUESTAS)[number];
