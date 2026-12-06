import type { Entorno } from "../atender.ts";
import type { PedidoComun } from "../mensajes.ts";
import { leerSse } from "../sse.ts";
import { haiku, sonnet } from "./claude.ts";
import { inkling } from "./inkling.ts";
import { mistral } from "./mistral.ts";

/** Los tokens que informa el proveedor en un pedido. Solo números: nunca texto del cliente ni del agente. */
export type UsoDeTokens = {
  tokens_entrada?: number;
  tokens_cache_escritos?: number;
  tokens_cache_leidos?: number;
  tokens_salida?: number;
};
export const CAMPOS_DE_USO = ["tokens_entrada", "tokens_cache_escritos", "tokens_cache_leidos", "tokens_salida"] as const;

export type Modelo = {
  id: string;
  clave: string;
  /** `anotar` recibe los tokens del pedido, si el proveedor los informa. */
  pedir(p: PedidoComun, entorno: Entorno, corte: AbortSignal, anotar?: (uso: UsoDeTokens) => void): AsyncIterable<string>;
};
export type Motivo = "sin-clave" | "proveedor" | "rechazo" | "vacia" | "tiempo" | "formato";
export class ErrorDeModelo extends Error {
  motivo: Motivo;
  estado?: number;
  constructor(motivo: Motivo, estado?: number) {
    super(motivo);
    this.motivo = motivo;
    this.estado = estado;
  }
}

export const PLAZO = 20000;
export function buscarModelo(id: string): Modelo | undefined {
  return [haiku, sonnet, inkling, mistral].find(m => m.id === id);
}

function esperar<T>(promesa: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolver, rechazar) => {
    const cancelar = () => {
      signal.removeEventListener("abort", cancelar);
      rechazar(new ErrorDeModelo("tiempo"));
    };
    signal.addEventListener("abort", cancelar, { once: true });
    if (signal.aborted) cancelar();
    promesa.then(resolver, rechazar).finally(() => signal.removeEventListener("abort", cancelar));
  });
}

async function* leerCuerpo(cuerpo: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const lector = cuerpo.getReader();
  try {
    while (true) {
      const parte = await esperar(lector.read(), signal);
      if (parte.done) return;
      yield parte.value;
    }
  } finally {
    void lector.cancel().catch(() => {});
    lector.releaseLock();
  }
}

export async function* pedirEventos(
  entorno: Entorno, corte: AbortSignal, clave: string, url: string,
  cabeceras: (valor: string) => Record<string, string>, cuerpo: object,
): AsyncIterable<any> {
  const valor = entorno.variables[clave];
  if (!valor) throw new ErrorDeModelo("sin-clave");
  const plazo = AbortSignal.timeout(PLAZO);
  const signal = AbortSignal.any([corte, plazo]);
  try {
    signal.throwIfAborted();
    const pedido = entorno.pedir(url, {
      method: "POST", headers: { "content-type": "application/json", ...cabeceras(valor) },
      body: JSON.stringify(cuerpo), signal,
    });
    // Si un fetch falso o un transporte entrega la respuesta tarde, cerrar su cuerpo.
    void pedido.then(respuesta => {
      if (signal.aborted) void respuesta.body?.cancel().catch(() => {});
    }, () => {});
    const respuesta = await esperar(pedido, signal);
    if (respuesta.status !== 200) {
      void respuesta.body?.cancel().catch(() => {});
      throw new ErrorDeModelo("proveedor", respuesta.status);
    }
    if (!respuesta.body) throw new ErrorDeModelo("vacia");
    for await (const { datos } of leerSse(leerCuerpo(respuesta.body, signal))) {
      signal.throwIfAborted();
      let evento: any;
      try { evento = JSON.parse(datos); }
      catch { throw new ErrorDeModelo("formato"); }
      if (!evento || typeof evento !== "object") throw new ErrorDeModelo("formato");
      if (evento.error || evento.type === "error") throw new ErrorDeModelo("proveedor");
      yield evento;
    }
    signal.throwIfAborted();
  } catch (error) {
    if (signal.aborted) throw new ErrorDeModelo("tiempo");
    if (error instanceof ErrorDeModelo) throw error;
    throw new ErrorDeModelo("proveedor");
  }
}

export function mensajesProveedor(p: PedidoComun) {
  return [
    ...(p.sistema ? [{ role: "system", content: p.sistema }] : []),
    ...p.mensajes.map(m => ({ role: m.rol, content: m.texto })),
  ];
}

export async function* exigirTexto(partes: AsyncIterable<string>): AsyncIterable<string> {
  let hubo = false;
  for await (const texto of partes) {
    if (texto) {
      hubo = true;
      yield texto;
    }
  }
  if (!hubo) throw new ErrorDeModelo("vacia");
}
