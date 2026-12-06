// El adaptador de ElevenLabs: habla con un agente por WebSocket y traduce lo que llega
// al formato de la traza. El protocolo sale del informe 04 y de las pruebas de los
// informes 09, 14 y 18.
//
// EL CANDADO. Una llamada a un agente real gasta creditos y la autoriza Walter, una por
// una. Por eso este archivo no conecta fuera de esta maquina si no esta la variable
// LLAMADAS_REALES=si, y los identificadores de los agentes no estan en el codigo: se
// leen de configuraciones/agentes.local.json, que queda fuera de git.

import fs from "node:fs";
import path from "node:path";
import type { Adaptador, EventoDePlataforma, OpcionesDeConexion, Sesion } from "../../contratos/adaptador.ts";
import { formatoDeAudio } from "../audio.ts";
import type { FormatoAudio } from "../audio.ts";

const RAIZ = path.join(import.meta.dirname, "..", "..", "..");
export const ARCHIVO_DE_AGENTES = path.join(RAIZ, "configuraciones", "agentes.local.json");
const SERVIDOR = "wss://api.elevenlabs.io/v1/convai/conversation";
const ESPERA_AL_CONECTAR_MS = 10_000;
const ESPERA_AL_CERRAR_MS = 1_500;

export class LlamadasRealesNoPermitidas extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "LlamadasRealesNoPermitidas";
  }
}

export function llamadasRealesPermitidas(entorno: Record<string, string | undefined> = process.env): boolean {
  return entorno.LLAMADAS_REALES === "si";
}

function esDeEstaMaquina(url: string): boolean {
  const { protocol, hostname } = new URL(url);
  return (protocol === "ws:" || protocol === "wss:") && (hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]");
}

// Busca el identificador del agente por la clave de la configuracion. El archivo es
// { "<clave>": "<identificador>" }; tambien vale { "<clave>": { "id": "<identificador>" } }.
export function identificadorDelAgente(clave: string, archivo: string = ARCHIVO_DE_AGENTES): string {
  if (!fs.existsSync(archivo)) {
    throw new Error(`Falta ${path.basename(archivo)} en configuraciones/: ahi van los identificadores de los agentes, fuera de git.`);
  }
  const mapa = JSON.parse(fs.readFileSync(archivo, "utf8")) as Record<string, unknown>;
  const valor = mapa[clave];
  const id = typeof valor === "string" ? valor : typeof valor === "object" && valor !== null ? (valor as Record<string, unknown>).id : undefined;
  if (typeof id !== "string" || id.trim() === "") {
    throw new Error(`${path.basename(archivo)} no trae un agente para la clave «${clave}».`);
  }
  return id.trim();
}

// Lo que se guarda no puede llevar identificadores de agente ni de conversacion.
const CLAVE_PROHIBIDA = /^(agent_?id|agentId|conversation_?id|conversationId)$/i;
const IDENTIFICADOR = /\b(?:agent|conv)_(?=[a-z0-9]*\d)[a-z0-9]{16,}\b/gi;
const DIRECCION = /\bwss?:\/\/[^\s"']+/gi;

export function sinIdentificadores<T>(valor: T): T {
  if (typeof valor === "string") {
    return valor.replace(IDENTIFICADOR, "[identificador]").replace(DIRECCION, "[direccion]") as T;
  }
  if (Array.isArray(valor)) return valor.map((v) => sinIdentificadores(v)) as T;
  if (typeof valor === "object" && valor !== null) {
    const limpio: Record<string, unknown> = {};
    for (const [clave, v] of Object.entries(valor)) {
      if (CLAVE_PROHIBIDA.test(clave)) continue;
      limpio[clave] = sinIdentificadores(v);
    }
    return limpio as T;
  }
  return valor;
}

// Una cola que se lee con `for await`: lo que llega del agente, en orden.
function colaDeEventos<T>(): { poner(x: T): void; terminar(): void; lector: AsyncIterable<T> } {
  const pendientes: T[] = [];
  let esperando: ((r: IteratorResult<T>) => void) | null = null;
  let terminada = false;
  return {
    poner(x) {
      if (terminada) return;
      if (esperando) {
        const entregar = esperando;
        esperando = null;
        entregar({ value: x, done: false });
      } else pendientes.push(x);
    },
    terminar() {
      terminada = true;
      if (esperando) {
        const entregar = esperando;
        esperando = null;
        entregar({ value: undefined, done: true });
      }
    },
    lector: {
      [Symbol.asyncIterator]() {
        return {
          next(): Promise<IteratorResult<T>> {
            if (pendientes.length) return Promise.resolve({ value: pendientes.shift() as T, done: false });
            if (terminada) return Promise.resolve({ value: undefined, done: true });
            return new Promise((resolver) => {
              esperando = resolver;
            });
          },
        };
      },
    },
  };
}

type Objeto = Record<string, unknown>;
const comoObjeto = (x: unknown): Objeto => (typeof x === "object" && x !== null ? (x as Objeto) : {});
const comoTexto = (x: unknown): string => (typeof x === "string" ? x : "");

// Traduce un mensaje del agente al formato de la traza. Devuelve tambien lo que hay
// que contestarle a la plataforma, si corresponde.
export function traducir(mensaje: Objeto, formatoSalida: FormatoAudio): { eventos: EventoDePlataforma[]; respuestas: Objeto[] } {
  const tipo = comoTexto(mensaje.type);
  switch (tipo) {
    case "conversation_initiation_metadata": {
      const m = comoObjeto(mensaje.conversation_initiation_metadata_event);
      return {
        eventos: [
          {
            tipo: "metadata",
            detalle: {
              agent_output_audio_format: comoTexto(m.agent_output_audio_format),
              user_input_audio_format: comoTexto(m.user_input_audio_format),
            },
          },
        ],
        respuestas: [],
      };
    }
    case "ping": {
      const p = comoObjeto(mensaje.ping_event);
      return {
        eventos: [{ tipo: "otro", detalle: { type: "ping", ping_ms: p.ping_ms ?? null } }],
        respuestas: [{ type: "pong", event_id: p.event_id }],
      };
    }
    case "user_transcript":
      return {
        eventos: [{ tipo: "user_transcript", texto: comoTexto(comoObjeto(mensaje.user_transcription_event).user_transcript) }],
        respuestas: [],
      };
    case "agent_response":
      return {
        eventos: [{ tipo: "agent_response", texto: comoTexto(comoObjeto(mensaje.agent_response_event).agent_response) }],
        respuestas: [],
      };
    case "audio": {
      const a = comoObjeto(mensaje.audio_event);
      const bytes = Buffer.from(comoTexto(a.audio_base_64), "base64");
      const detalle: Objeto = { event_id: a.event_id ?? null };
      const letras = comoObjeto(a.alignment).chars;
      if (Array.isArray(letras)) detalle.texto_alineado = letras.join("");
      return { eventos: [{ tipo: "audio", ms: bytes.length / formatoSalida.bytes_por_ms, bytes, detalle }], respuestas: [] };
    }
    case "interruption":
      return { eventos: [{ tipo: "interruption", detalle: sinIdentificadores(comoObjeto(mensaje.interruption_event)) }], respuestas: [] };
    case "client_tool_call": {
      const h = comoObjeto(mensaje.client_tool_call);
      const pedido: EventoDePlataforma = {
        tipo: "client_tool_call",
        herramienta: { nombre: comoTexto(h.tool_name) || "(sin nombre)", parametros: sinIdentificadores(h.parameters), estado: "pedida" },
        detalle: { tool_call_id: h.tool_call_id ?? null, expects_response: h.expects_response ?? null },
      };
      if (h.expects_response === false) return { eventos: [pedido], respuestas: [] };
      // El arnes no ejecuta herramientas: contesta un resultado neutro para que la
      // llamada siga, y lo deja anotado.
      const resultado = { type: "client_tool_result", tool_call_id: h.tool_call_id, result: "ok", is_error: false };
      return {
        eventos: [pedido, { tipo: "otro", detalle: { ...resultado, nota: "resultado neutro que contesta el arnes" } }],
        respuestas: [resultado],
      };
    }
    case "agent_tool_request": {
      const h = comoObjeto(mensaje.agent_tool_request);
      const { tool_name, ...resto } = h;
      return {
        eventos: [{ tipo: "agent_tool_request", herramienta: { nombre: comoTexto(tool_name) || "(sin nombre)", estado: "pedida" }, detalle: sinIdentificadores(resto) }],
        respuestas: [],
      };
    }
    case "agent_tool_response": {
      const h = comoObjeto(mensaje.agent_tool_response);
      const { tool_name, ...resto } = h;
      const estado = comoTexto(h.status) || (h.is_error ? "error" : "success");
      return {
        eventos: [{ tipo: "agent_tool_response", herramienta: { nombre: comoTexto(tool_name) || "(sin nombre)", estado }, detalle: sinIdentificadores(resto) }],
        respuestas: [],
      };
    }
    default: {
      // Todo lo demas se guarda tal como llego, sin identificadores: correcciones,
      // cola de espera, puntajes de voz y lo que la plataforma sume despues.
      const { type, ...resto } = mensaje;
      return { eventos: [{ tipo: "otro", detalle: sinIdentificadores({ type: tipo || "(sin tipo)", ...resto }) }], respuestas: [] };
    }
  }
}

async function conectar(opciones: OpcionesDeConexion, identificadorFijo?: string): Promise<Sesion> {
  let url: string;
  if (opciones.url !== undefined) {
    // `url` es solo para el servidor falso de esta maquina.
    if (!esDeEstaMaquina(opciones.url)) {
      throw new LlamadasRealesNoPermitidas("La direccion de prueba tiene que ser de esta maquina (127.0.0.1 o localhost). No se conecto.");
    }
    url = opciones.url;
  } else {
    if (!llamadasRealesPermitidas()) {
      throw new LlamadasRealesNoPermitidas(
        "No se conecto: falta la variable LLAMADAS_REALES=si. Una llamada a un agente real gasta creditos y la autoriza Walter, una por una.",
      );
    }
    url = `${SERVIDOR}?agent_id=${encodeURIComponent(identificadorFijo ?? identificadorDelAgente(opciones.configuracion.agente))}`;
  }

  const cola = colaDeEventos<EventoDePlataforma>();
  let formatoSalida = formatoDeAudio("pcm_16000") as FormatoAudio;
  const ws = new WebSocket(url);
  let cerrada = false;
  const avisosDeCierre: (() => void)[] = [];

  const abierta = new Promise<void>((resolver, rechazar) => {
    const tope = setTimeout(() => {
      rechazar(new Error("No se pudo conectar con el agente: paso el tiempo de espera."));
      try {
        ws.close();
      } catch {
        // ya estaba cerrada
      }
    }, ESPERA_AL_CONECTAR_MS);
    ws.addEventListener("open", () => {
      clearTimeout(tope);
      ws.send(JSON.stringify({ type: "conversation_initiation_client_data" }));
      resolver();
    });
    ws.addEventListener("error", (e) => {
      clearTimeout(tope);
      const mensaje = sinIdentificadores(String((e as unknown as { message?: string }).message ?? "error de conexion"));
      cola.poner({ tipo: "otro", detalle: { type: "error", mensaje } });
      rechazar(new Error(`No se pudo conectar con el agente: ${mensaje}`));
    });
  });

  ws.addEventListener("message", (m) => {
    let mensaje: Objeto;
    try {
      mensaje = comoObjeto(JSON.parse(String(m.data)));
    } catch {
      cola.poner({ tipo: "otro", detalle: { type: "ilegible" } });
      return;
    }
    if (mensaje.type === "conversation_initiation_metadata") {
      const anunciado = comoTexto(comoObjeto(mensaje.conversation_initiation_metadata_event).agent_output_audio_format);
      formatoSalida = formatoDeAudio(anunciado) ?? formatoSalida;
    }
    const { eventos, respuestas } = traducir(mensaje, formatoSalida);
    for (const r of respuestas) if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(r));
    for (const e of eventos) cola.poner(e);
  });

  ws.addEventListener("close", (e) => {
    cerrada = true;
    cola.poner({ tipo: "cerrado", detalle: { code: e.code, reason: sinIdentificadores(e.reason ?? "") } });
    cola.terminar();
    for (const avisar of avisosDeCierre) avisar();
  });

  await abierta;

  return {
    enviarAudio(trozo) {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ user_audio_chunk: Buffer.from(trozo.buffer, trozo.byteOffset, trozo.byteLength).toString("base64") }));
    },
    eventos: cola.lector,
    cerrar() {
      if (cerrada) return Promise.resolve();
      return new Promise<void>((resolver) => {
        const tope = setTimeout(() => {
          // La plataforma no confirmo el cierre: se da por cerrada igual.
          cola.terminar();
          resolver();
        }, ESPERA_AL_CERRAR_MS);
        avisosDeCierre.push(() => {
          clearTimeout(tope);
          resolver();
        });
        try {
          ws.close();
        } catch {
          clearTimeout(tope);
          cola.terminar();
          resolver();
        }
      });
    },
  };
}

export const adaptadorElevenLabs: Adaptador = { id: "elevenlabs", conectar: (opciones) => conectar(opciones) };

/**
 * El adaptador para el agente propio de un equipo: el identificador llega por el comando
 * (`--agente`), no por agentes.local.json. Tiene el mismo candado y el identificador no se
 * guarda en ninguna parte.
 */
export function adaptadorElevenLabsPara(identificador: string): Adaptador {
  const id = identificador.trim();
  if (!id) throw new Error("Falta el identificador del agente.");
  return { id: "elevenlabs", conectar: (opciones) => conectar(opciones, id) };
}
