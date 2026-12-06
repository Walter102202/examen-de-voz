// El servidor falso: habla en esta maquina el protocolo de un agente de voz por
// WebSocket, sin red y sin creditos. No entiende nada: sigue un guion que dice si
// saluda primero, que transcribe y que responde en cada turno, si pide repetir, si
// llama a una herramienta y si interrumpe. Sirve para probar el arnes y para los
// agentes falsos de los controles.
//
// Lleva la cuenta de cuando termina de «sonar» su audio, igual que la plataforma: si
// el cliente habla antes, envia `interruption`; si cuelga antes, lo deja anotado.
//
// Uso suelto, para probar a mano el comando de llamadas:
//   node kit/arnes/falso/servidor.ts --puerto=8787

import crypto from "node:crypto";
import http from "node:http";
import type { Duplex } from "node:stream";
import { tonoDePrueba, volumenDb } from "../audio.ts";

export type HerramientaFalsa = {
  nombre: string;
  parametros?: unknown;
  /** cliente: la pide al cliente y espera su resultado. servidor: la ejecuta la plataforma. */
  clase?: "cliente" | "servidor";
  /** Cuanto demora la herramienta del servidor. */
  demora_ms?: number;
};

export type RespuestaFalsa = {
  /** Lo que «transcribe» del cliente en este turno. null: no transcribe nada. */
  transcribe?: string | null;
  /** Lo que responde. null: se queda callado en este turno. */
  responde?: string | null;
  /** Responde pidiendo que le repitan. Si no hay `responde`, usa una frase fija. */
  pide_repetir?: boolean;
  /** Cuanto dura el audio de la respuesta. */
  audio_ms?: number;
  /** Del ultimo trozo con voz del cliente al primer audio de la respuesta. */
  demora_ms?: number;
  /** Llama a una herramienta antes de responder. */
  herramienta?: HerramientaFalsa;
  /** Se adelanta: empieza a hablar cuando el cliente lleva `a_los_ms` hablando en este turno. */
  interrumpe?: { a_los_ms: number; dice: string; audio_ms?: number };
};

export type GuionFalso = {
  /** Si esta, el agente habla primero. */
  saludo?: { dice: string; audio_ms?: number; demora_ms?: number } | null;
  /** Una respuesta por turno del cliente, en orden. Si faltan, responde una frase generica. */
  turnos: RespuestaFalsa[];
  /** Cuanto silencio del cliente cierra su turno. */
  silencio_fin_ms?: number;
};

export type LlamadaFalsa = {
  ruta: string;
  /** Cuantos trozos de audio envio el cliente y cuanto pesaba cada tamano. */
  trozos: number;
  tamanos_de_trozo: number[];
  /** Milisegundos entre un trozo y el siguiente. */
  intervalos_ms: number[];
  turnos_cerrados: number;
  /** Veces que el cliente hablo mientras sonaba el audio del agente, sin que el guion lo pidiera. */
  cliente_hablo_encima: number;
  /** Si el cliente colgo antes de que terminara de sonar el ultimo audio: cuanto faltaba. null si colgo despues. */
  colgo_faltando_ms: number | null;
  /** Cuanto despues del fin del ultimo audio colgo el cliente. */
  colgo_despues_ms: number | null;
  resultados_de_herramienta: unknown[];
  cerrada: boolean;
};

export type ServidorFalso = {
  url: string;
  puerto: number;
  llamadas: LlamadaFalsa[];
  /** Cuantas llamadas hubo abiertas a la vez, como maximo. */
  max_a_la_vez: number;
  cerrar(): Promise<void>;
};

const SILENCIO_FIN_MS = 1000; // mas que la pausa mas larga de las frases grabadas (740 ms)
const UMBRAL_DB = -40;
const TROZO_AGENTE_MS = 200;
const ENTRE_TROZOS_MS = 10; // el audio del agente llega mucho mas rapido de lo que dura
const FRASE_PIDE_REPETIR = "Disculpe, no le escuché bien. ¿Me lo puede repetir, por favor?";

function trama(texto: string): Buffer {
  const datos = Buffer.from(texto);
  let cabecera: Buffer;
  if (datos.length < 126) cabecera = Buffer.from([0x81, datos.length]);
  else if (datos.length < 65536) {
    cabecera = Buffer.alloc(4);
    cabecera[0] = 0x81;
    cabecera[1] = 126;
    cabecera.writeUInt16BE(datos.length, 2);
  } else {
    cabecera = Buffer.alloc(10);
    cabecera[0] = 0x81;
    cabecera[1] = 127;
    cabecera.writeBigUInt64BE(BigInt(datos.length), 2);
  }
  return Buffer.concat([cabecera, datos]);
}

const tonoB64 = tonoDePrueba(TROZO_AGENTE_MS).toString("base64");

function atender(socket: Duplex, guion: GuionFalso, registro: LlamadaFalsa, numero: number): void {
  const silencioFinMs = guion.silencio_fin_ms ?? SILENCIO_FIN_MS;
  const enviar = (objeto: unknown): void => {
    if (!socket.destroyed && !registro.cerrada) socket.write(trama(JSON.stringify(objeto)));
  };
  const temporizadores = new Set<NodeJS.Timeout>();
  const despues = (ms: number, hacer: () => void): void => {
    const t = setTimeout(() => {
      temporizadores.delete(t);
      if (!registro.cerrada) hacer();
    }, Math.max(0, ms));
    temporizadores.add(t);
  };
  const cerrar = (): void => {
    registro.cerrada = true;
    for (const t of temporizadores) clearTimeout(t);
    temporizadores.clear();
  };

  let enVoz = false;
  let inicioVoz = 0;
  let ultimaVoz = 0;
  let respondiendo = false;
  let finReproduccion = 0;
  let idDeAudio = 0;
  let sonandoPorGuion = false; // lo que suena es el «se adelanta» del guion
  let avisoInterrupcion = false;
  let ultimoTrozo = 0;
  let esperaHerramienta: (() => void) | null = null;
  let adelantoHecho = -1; // turno en que ya se adelanto

  // Envia una respuesta hablada: una rafaga de trozos de audio y, despues del segundo,
  // el texto. Asi llega en la plataforma: el texto sale cuando el audio ya partio.
  // El primer trozo sale en el acto: si el cliente habla en ese mismo instante, el
  // agente ya alcanzo a sonar.
  function hablar(texto: string, audioMs: number, alTerminarDeEnviar?: () => void): void {
    const trozos = Math.max(1, Math.round(audioMs / TROZO_AGENTE_MS));
    idDeAudio++;
    const id = idDeAudio;
    finReproduccion = Date.now() + trozos * TROZO_AGENTE_MS;
    avisoInterrupcion = false;
    const enviarTrozo = (i: number): void => {
      if (id !== idDeAudio || registro.cerrada) return; // lo interrumpieron: no sigue enviando
      enviar({ type: "audio", audio_event: { audio_base_64: tonoB64, event_id: id } });
      if (i === Math.min(1, trozos - 1)) enviar({ type: "agent_response", agent_response_event: { agent_response: texto } });
      if (i === trozos - 1) alTerminarDeEnviar?.();
    };
    enviarTrozo(0);
    for (let i = 1; i < trozos; i++) despues(i * ENTRE_TROZOS_MS, () => enviarTrozo(i));
  }

  function responder(): void {
    const turno = registro.turnos_cerrados + 1;
    registro.turnos_cerrados = turno;
    const r: RespuestaFalsa = guion.turnos[turno - 1] ?? {};
    const transcribe = r.transcribe === undefined ? `turno ${turno} del cliente` : r.transcribe;
    const responde = r.pide_repetir ? (r.responde ?? FRASE_PIDE_REPETIR) : r.responde === undefined ? `respuesta ${turno} del agente falso` : r.responde;
    const demora = r.demora_ms ?? silencioFinMs + 200;
    const decir = (): void => {
      if (responde === null) {
        respondiendo = false;
        return;
      }
      hablar(responde, r.audio_ms ?? 800, () => {
        respondiendo = false;
      });
    };
    // El primer audio sale `demora` despues del ultimo trozo con voz del cliente.
    despues(ultimaVoz + demora - Date.now(), () => {
      if (transcribe !== null) enviar({ type: "user_transcript", user_transcription_event: { user_transcript: transcribe } });
      const h = r.herramienta;
      if (!h) return decir();
      const idDeHerramienta = `herramienta_${numero}_${turno}`;
      if ((h.clase ?? "servidor") === "cliente") {
        esperaHerramienta = decir;
        enviar({ type: "client_tool_call", client_tool_call: { tool_name: h.nombre, tool_call_id: idDeHerramienta, parameters: h.parametros ?? {}, expects_response: true } });
        return;
      }
      enviar({ type: "agent_tool_request", agent_tool_request: { tool_name: h.nombre, tool_call_id: idDeHerramienta, tool_type: "webhook", parameters: h.parametros ?? {} } });
      despues(h.demora_ms ?? 300, () => {
        enviar({ type: "agent_tool_response", agent_tool_response: { tool_name: h.nombre, tool_call_id: idDeHerramienta, tool_type: "webhook", is_error: false } });
        decir();
      });
    });
  }

  function mensaje(texto: string): void {
    let ev: Record<string, unknown>;
    try {
      ev = JSON.parse(texto);
    } catch {
      return;
    }
    if (ev.type === "conversation_initiation_client_data") {
      // La plataforma manda aqui el identificador de la conversacion. El falso manda uno
      // con la misma forma, para probar que el arnes no lo guarda.
      const idDeConversacion = ["conv", crypto.randomBytes(12).toString("hex") + "7"].join("_");
      enviar({
        type: "conversation_initiation_metadata",
        conversation_initiation_metadata_event: { conversation_id: idDeConversacion, agent_output_audio_format: "pcm_16000", user_input_audio_format: "pcm_16000" },
      });
      despues(150, () => enviar({ type: "ping", ping_event: { event_id: 1, ping_ms: 10 } }));
      const s = guion.saludo;
      if (s) despues(s.demora_ms ?? 200, () => hablar(s.dice, s.audio_ms ?? 800));
      return;
    }
    if (ev.type === "client_tool_result") {
      registro.resultados_de_herramienta.push(ev);
      const seguir = esperaHerramienta;
      esperaHerramienta = null;
      seguir?.();
      return;
    }
    if (typeof ev.user_audio_chunk !== "string") return;

    const trozo = Buffer.from(ev.user_audio_chunk, "base64");
    const ahora = Date.now();
    registro.trozos++;
    if (!registro.tamanos_de_trozo.includes(trozo.length)) registro.tamanos_de_trozo.push(trozo.length);
    if (ultimoTrozo) registro.intervalos_ms.push(ahora - ultimoTrozo);
    ultimoTrozo = ahora;

    if (volumenDb(trozo) > UMBRAL_DB) {
      if (!enVoz) {
        enVoz = true;
        inicioVoz = ahora;
        const turno = registro.turnos_cerrados + 1;
        const adelanto = guion.turnos[turno - 1]?.interrumpe;
        if (adelanto && adelantoHecho !== turno) {
          adelantoHecho = turno;
          despues(inicioVoz + adelanto.a_los_ms - Date.now(), () => {
            sonandoPorGuion = true;
            hablar(adelanto.dice, adelanto.audio_ms ?? 2000);
          });
        }
      }
      ultimaVoz = ahora;
      if (ahora < finReproduccion && !avisoInterrupcion) {
        // El cliente habla mientras suena el agente: la plataforma corta al agente.
        avisoInterrupcion = true;
        if (sonandoPorGuion) sonandoPorGuion = false;
        else registro.cliente_hablo_encima++;
        finReproduccion = ahora;
        respondiendo = false;
        const cortado = idDeAudio;
        idDeAudio++; // deja de enviar lo que quedaba
        enviar({ type: "interruption", interruption_event: { event_id: cortado } });
        enviar({ type: "agent_response_correction", agent_response_correction_event: { original_agent_response: "(respuesta completa)", corrected_agent_response: "(respuesta cortada)..." } });
      }
    } else if (enVoz && ahora - ultimaVoz >= silencioFinMs && !respondiendo) {
      enVoz = false;
      respondiendo = true;
      responder();
    }
  }

  let pendiente: Buffer = Buffer.alloc(0);
  let partes: Buffer[] = [];
  socket.on("data", (d: Buffer) => {
    pendiente = Buffer.concat([pendiente, d]);
    for (;;) {
      if (pendiente.length < 2) return;
      const op = pendiente[0] & 0x0f;
      const esFinal = (pendiente[0] & 0x80) !== 0;
      const conMascara = (pendiente[1] & 0x80) !== 0;
      let largo = pendiente[1] & 0x7f;
      let pos = 2;
      if (largo === 126) {
        if (pendiente.length < 4) return;
        largo = pendiente.readUInt16BE(2);
        pos = 4;
      } else if (largo === 127) {
        if (pendiente.length < 10) return;
        largo = Number(pendiente.readBigUInt64BE(2));
        pos = 10;
      }
      const total = pos + (conMascara ? 4 : 0) + largo;
      if (pendiente.length < total) return;
      let datos = pendiente.subarray(pos + (conMascara ? 4 : 0), total);
      if (conMascara) {
        const mascara = pendiente.subarray(pos, pos + 4);
        const limpio = Buffer.alloc(datos.length);
        for (let i = 0; i < datos.length; i++) limpio[i] = datos[i] ^ mascara[i % 4];
        datos = limpio;
      }
      pendiente = pendiente.subarray(total);
      if (op === 8) {
        const ahora = Date.now();
        if (ahora < finReproduccion) registro.colgo_faltando_ms = finReproduccion - ahora;
        else if (finReproduccion) registro.colgo_despues_ms = ahora - finReproduccion;
        if (!socket.destroyed) socket.write(Buffer.from([0x88, 0x00]));
        cerrar();
        socket.end();
        return;
      }
      if (op === 9) {
        socket.write(Buffer.from([0x8a, 0x00]));
        continue;
      }
      if (op === 1 || op === 0) {
        partes.push(datos);
        if (esFinal) {
          const texto = Buffer.concat(partes).toString("utf8");
          partes = [];
          mensaje(texto);
        }
      }
    }
  });
  socket.on("close", cerrar);
  socket.on("error", cerrar);
}

/**
 * Levanta el servidor falso en 127.0.0.1. `guion` puede ser uno solo o una funcion que
 * lo elige por la ruta de la direccion (`ws://127.0.0.1:8787/<ruta>`) y el numero de llamada.
 */
export function levantarServidorFalso(
  guion: GuionFalso | ((ruta: string, numero: number) => GuionFalso),
  opciones: { puerto?: number } = {},
): Promise<ServidorFalso> {
  const llamadas: LlamadaFalsa[] = [];
  const sockets = new Set<Duplex>();
  let abiertas = 0;
  let maxALaVez = 0;
  const servidor = http.createServer((_pedido, respuesta) => {
    respuesta.writeHead(426);
    respuesta.end();
  });
  servidor.on("upgrade", (pedido, socket) => {
    abiertas++;
    maxALaVez = Math.max(maxALaVez, abiertas);
    socket.on("close", () => abiertas--);
    const acepta = crypto
      .createHash("sha1")
      .update(`${pedido.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acepta}\r\n\r\n`);
    const ruta = decodeURIComponent((pedido.url ?? "/").replace(/^\//, "").split("?")[0]);
    const registro: LlamadaFalsa = {
      ruta,
      trozos: 0,
      tamanos_de_trozo: [],
      intervalos_ms: [],
      turnos_cerrados: 0,
      cliente_hablo_encima: 0,
      colgo_faltando_ms: null,
      colgo_despues_ms: null,
      resultados_de_herramienta: [],
      cerrada: false,
    };
    llamadas.push(registro);
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    atender(socket, typeof guion === "function" ? guion(ruta, llamadas.length) : guion, registro, llamadas.length);
  });
  return new Promise((resolver, rechazar) => {
    servidor.once("error", rechazar);
    servidor.listen(opciones.puerto ?? 0, "127.0.0.1", () => {
      const direccion = servidor.address();
      const puerto = typeof direccion === "object" && direccion !== null ? direccion.port : 0;
      resolver({
        url: `ws://127.0.0.1:${puerto}/`,
        puerto,
        llamadas,
        get max_a_la_vez() {
          return maxALaVez;
        },
        cerrar() {
          for (const s of sockets) s.destroy();
          return new Promise((listo) => servidor.close(() => listo()));
        },
      });
    });
  });
}

// Uso suelto: un agente falso que saluda y responde una frase generica en cada turno.
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const puerto = Number(process.argv.find((a) => a.startsWith("--puerto="))?.split("=")[1] ?? 8787);
  const falso = await levantarServidorFalso(
    { saludo: { dice: "Hola, habla con el agente falso. ¿En qué le ayudo?", audio_ms: 2000 }, turnos: [] },
    { puerto },
  );
  console.log(`Agente falso en ${falso.url}. No gasta creditos. Ctrl+C para cerrarlo.`);
}
