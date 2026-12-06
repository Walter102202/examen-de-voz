import { timingSafeEqual } from "node:crypto";
import { setTimeout as dormir } from "node:timers/promises";
import { normalizar } from "./mensajes.ts";
import type { PedidoComun } from "./mensajes.ts";
import { buscarModelo, CAMPOS_DE_USO, ErrorDeModelo } from "./modelos/indice.ts";
import type { UsoDeTokens } from "./modelos/indice.ts";
import { CABECERAS_PARTES, FIN, FALLO, salida } from "./salida.ts";

export type Pedido = {
  metodo: string;
  ruta: string;
  cabeceras: Record<string, string>;
  cuerpo: string;
};

export type Respuesta = {
  estado: number;
  cabeceras: Record<string, string>;
  cuerpo: string | AsyncIterable<string>;
};

export type Entorno = {
  variables: Record<string, string | undefined>;
  pedir: typeof fetch;
  ahora: () => number;
  registrar?: (linea: Record<string, unknown>) => void;
  dormir?: (ms: number) => Promise<void>;
};

const claves = [
  "CLAVE_DEL_PROXY",
  "ANTHROPIC_API_KEY",
  "MISTRAL_API_KEY",
  "INKLING_API_KEY",
];

function json(estado: number, cuerpo: object): Respuesta {
  return {
    estado,
    cabeceras: { "content-type": "application/json; charset=utf-8" },
    cuerpo: JSON.stringify(cuerpo),
  };
}

function coincide(valor: string | undefined, clave: string): boolean {
  if (valor === undefined) return false;
  const a = Buffer.from(valor), b = Buffer.from(clave);
  return a.length === b.length && timingSafeEqual(a, b);
}

function fallo(error: unknown): ErrorDeModelo {
  return error instanceof ErrorDeModelo ? error : new ErrorDeModelo("proveedor");
}

export async function atender(pedido: Pedido, entorno: Entorno, desconexion?: AbortSignal): Promise<Respuesta> {
  if (pedido.ruta === "/salud") {
    if (pedido.metodo !== "GET") return json(405, { error: "metodo no permitido" });
    return json(200, {
      ok: true,
      node: process.version,
      faltan: claves.filter((clave) => !entorno.variables[clave]),
    });
  }

  const salud = pedido.ruta === "/salud/partes";
  if (!salud && !["/v1/chat/completions", "/chat/completions"].includes(pedido.ruta)) {
    return json(404, { error: "no existe" });
  }
  const inicio = entorno.ahora();
  const salidaLog = {
    ruta: pedido.ruta, modelo: null as string | null, estado: 200, por_partes: salud,
    ms_primer_texto: null as number | null, ms_total: 0,
    caracteres: 0, descartados: 0, motivo: null as string | null,
    // Los tokens que informa el proveedor (hoy, solo Claude). Sirven para ver si la caché funciona.
    tokens_entrada: null as number | null, tokens_cache_escritos: null as number | null,
    tokens_cache_leidos: null as number | null, tokens_salida: null as number | null,
  };
  function anotarUso(uso: UsoDeTokens) {
    for (const campo of CAMPOS_DE_USO) {
      const valor = uso[campo];
      if (typeof valor === "number") salidaLog[campo] = valor;
    }
  }
  let registrado = false;
  function registrar() {
    if (registrado) return;
    registrado = true;
    salidaLog.ms_total = entorno.ahora() - inicio;
    entorno.registrar?.(salidaLog);
  }
  function rechazo(estado: number, motivo: string, mensaje: string) {
    salidaLog.estado = estado;
    salidaLog.motivo = motivo;
    registrar();
    return json(estado, { error: { motivo, mensaje } });
  }
  function contar(texto: string) {
    salidaLog.ms_primer_texto ??= entorno.ahora() - inicio;
    salidaLog.caracteres += texto.length;
  }

  if (pedido.metodo !== (salud ? "GET" : "POST")) return rechazo(405, "metodo", "metodo no permitido");
  const clave = entorno.variables.CLAVE_DEL_PROXY;
  if (!clave) return rechazo(503, "sin-clave", "proxy sin clave configurada");
  const bearer = pedido.cabeceras.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!coincide(bearer, clave) && !coincide(pedido.cabeceras["x-clave-proxy"], clave)) {
    return rechazo(401, "clave", "no autorizado");
  }
  if (salud) {
    const formato = salida("salud", inicio);
    async function* partes() {
      try {
        for (const texto of ["uno", "dos", "tres", "cuatro", "cinco"]) {
          await (entorno.dormir ?? dormir)(500);
          if (desconexion?.aborted) { salidaLog.motivo = "corte"; return; }
          contar(texto);
          yield formato.texto(texto);
        }
        yield formato.final();
        yield FIN;
      } finally {
        registrar();
      }
    }
    const generador = partes();
    return { estado: 200, cabeceras: CABECERAS_PARTES, cuerpo: {
      [Symbol.asyncIterator]() {
        return {
          next: () => generador.next(),
          async return() {
            if (!registrado) salidaLog.motivo = "corte";
            const resultado = await generador.return(undefined);
            registrar();
            return resultado;
          },
        };
      },
    } };
  }

  let p: PedidoComun;
  try { p = normalizar(JSON.parse(pedido.cuerpo)); }
  catch { return rechazo(400, "formato", "pedido invalido"); }
  const modelo = buscarModelo(p.modelo);
  if (!modelo) return rechazo(400, "modelo", "modelo desconocido");
  salidaLog.modelo = modelo.id;
  salidaLog.por_partes = p.porPartes;
  salidaLog.descartados = p.descartados;

  const control = new AbortController();
  const corte = desconexion ? AbortSignal.any([control.signal, desconexion]) : control.signal;
  const iterador = modelo.pedir(p, entorno, corte, anotarUso)[Symbol.asyncIterator]();
  const formato = salida(p.modelo, inicio);
  function errorInicial(error: unknown) {
    const { motivo } = fallo(error);
    return rechazo(motivo === "sin-clave" ? 503 : motivo === "tiempo" ? 504 : 502, motivo, "fallo del modelo");
  }
  function cerrar() {
    control.abort();
    void iterador.return?.().catch(() => {});
    registrar();
  }
  let primerTexto: string;
  try {
    const primero = await iterador.next();
    if (primero.done) throw new ErrorDeModelo("vacia");
    primerTexto = primero.value;
    contar(primerTexto);
  } catch (error) {
    const respuesta = errorInicial(error);
    cerrar();
    return respuesta;
  }

  if (!p.porPartes) {
    try {
      let texto = primerTexto;
      while (true) {
        const parte = await iterador.next();
        if (parte.done) break;
        contar(parte.value);
        texto += parte.value;
      }
      return json(200, formato.entera(texto));
    } catch (error) {
      return errorInicial(error);
    } finally {
      cerrar();
    }
  }

  async function* partes() {
    let terminado = false;
    try {
      yield formato.texto(primerTexto);
      while (true) {
        const parte = await iterador.next();
        if (parte.done) break;
        contar(parte.value);
        yield formato.texto(parte.value);
      }
      terminado = true;
      yield formato.final();
      yield FIN;
    } catch (error) {
      salidaLog.motivo = fallo(error).motivo;
      yield FALLO;
    } finally {
      if (!terminado && !salidaLog.motivo) salidaLog.motivo = "corte";
      cerrar();
    }
  }

  const generador = partes();
  // return() debe cortar incluso si el consumidor nunca pidió la primera parte.
  const cuerpo: AsyncIterable<string> = {
    [Symbol.asyncIterator]() {
      return {
        next: () => generador.next(),
        async return() {
          control.abort();
          const resultado = await generador.return(undefined);
          if (!registrado) {
            salidaLog.motivo = "corte";
            cerrar();
          }
          return resultado;
        },
      };
    },
  };
  return { estado: 200, cabeceras: CABECERAS_PARTES, cuerpo };
}
