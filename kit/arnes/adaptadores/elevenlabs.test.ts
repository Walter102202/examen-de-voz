// Criterio 6 del brief C1: el adaptador real se niega a conectar sin LLAMADAS_REALES=si.
// Ademas, como traduce lo que llega de la plataforma. Nada de esto sale a la red.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { configuracionDePrueba } from "../falso/apoyo-de-pruebas.ts";
import { formatoDeAudio } from "../audio.ts";
import type { FormatoAudio } from "../audio.ts";
import { adaptadorElevenLabs, adaptadorElevenLabsPara, identificadorDelAgente, LlamadasRealesNoPermitidas, llamadasRealesPermitidas, sinIdentificadores, traducir } from "./elevenlabs.ts";

const PCM = formatoDeAudio("pcm_16000") as FormatoAudio;
// Se arman al correr: en el codigo no se escribe ningun identificador.
const idDeConversacion = ["conv", "0123456789abcdef0123"].join("_");
const idDeAgente = ["agent", "9876543210fedcba9876"].join("_");

function sinLaVariable(t: { after(fn: () => void): void }): void {
  const antes = process.env.LLAMADAS_REALES;
  delete process.env.LLAMADAS_REALES;
  t.after(() => {
    if (antes !== undefined) process.env.LLAMADAS_REALES = antes;
  });
}

test("criterio 6: sin LLAMADAS_REALES=si el adaptador real no conecta", async (t) => {
  sinLaVariable(t);
  await assert.rejects(adaptadorElevenLabs.conectar({ configuracion: configuracionDePrueba }), (error: Error) => {
    assert.ok(error instanceof LlamadasRealesNoPermitidas);
    assert.match(error.message, /LLAMADAS_REALES=si/);
    return true;
  });
});

test("criterio 6: el adaptador del agente propio tiene el mismo candado", async (t) => {
  sinLaVariable(t);
  await assert.rejects(adaptadorElevenLabsPara("identificador-de-prueba").conectar({ configuracion: configuracionDePrueba }), LlamadasRealesNoPermitidas);
  assert.throws(() => adaptadorElevenLabsPara("  "), /Falta el identificador/);
});

test("criterio 6: cualquier otro valor tampoco abre la puerta", () => {
  assert.equal(llamadasRealesPermitidas({}), false);
  assert.equal(llamadasRealesPermitidas({ LLAMADAS_REALES: "" }), false);
  assert.equal(llamadasRealesPermitidas({ LLAMADAS_REALES: "1" }), false);
  assert.equal(llamadasRealesPermitidas({ LLAMADAS_REALES: "true" }), false);
  assert.equal(llamadasRealesPermitidas({ LLAMADAS_REALES: "SI" }), false);
  assert.equal(llamadasRealesPermitidas({ LLAMADAS_REALES: "si" }), true);
});

test("la direccion de prueba tiene que ser de esta maquina", async () => {
  for (const url of ["wss://api.elevenlabs.io/v1/convai/conversation", "ws://192.168.0.10:8787/", "http://127.0.0.1:8787/"]) {
    await assert.rejects(adaptadorElevenLabs.conectar({ configuracion: configuracionDePrueba, url }), LlamadasRealesNoPermitidas, url);
  }
});

test("el identificador del agente se lee del archivo local, en sus dos formas", (t) => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "agentes-"));
  t.after(() => fs.rmSync(carpeta, { recursive: true, force: true }));
  const archivo = path.join(carpeta, "agentes.local.json");
  fs.writeFileSync(archivo, JSON.stringify({ "simple-1-base": "id-de-prueba-uno", "simple-2-turno": { id: " id-de-prueba-dos " } }));
  assert.equal(identificadorDelAgente("simple-1-base", archivo), "id-de-prueba-uno");
  assert.equal(identificadorDelAgente("simple-2-turno", archivo), "id-de-prueba-dos");
  assert.throws(() => identificadorDelAgente("no-existe", archivo), /no trae un agente/);
  assert.throws(() => identificadorDelAgente("simple-1-base", path.join(carpeta, "otro.json")), /Falta otro\.json/);
});

test("el metadata guarda los formatos y no el identificador de la conversacion", () => {
  const { eventos } = traducir(
    { type: "conversation_initiation_metadata", conversation_initiation_metadata_event: { conversation_id: idDeConversacion, agent_output_audio_format: "pcm_16000", user_input_audio_format: "pcm_16000" } },
    PCM,
  );
  assert.deepEqual(eventos, [{ tipo: "metadata", detalle: { agent_output_audio_format: "pcm_16000", user_input_audio_format: "pcm_16000" } }]);
});

test("el ping se contesta con pong", () => {
  const { eventos, respuestas } = traducir({ type: "ping", ping_event: { event_id: 7, ping_ms: 30 } }, PCM);
  assert.deepEqual(respuestas, [{ type: "pong", event_id: 7 }]);
  assert.equal(eventos[0].tipo, "otro");
});

test("el audio trae sus bytes y lo que dura segun el formato anunciado", () => {
  const bytes = Buffer.alloc(3200);
  const pcm = traducir({ type: "audio", audio_event: { audio_base_64: bytes.toString("base64"), event_id: 3 } }, PCM);
  assert.equal(pcm.eventos[0].ms, 100);
  assert.equal(pcm.eventos[0].bytes?.length, 3200);
  const ulaw = traducir({ type: "audio", audio_event: { audio_base_64: bytes.toString("base64"), event_id: 3 } }, formatoDeAudio("ulaw_8000") as FormatoAudio);
  assert.equal(ulaw.eventos[0].ms, 400);
});

test("una herramienta del cliente queda como client_tool_call y se contesta con un resultado neutro", () => {
  const { eventos, respuestas } = traducir(
    { type: "client_tool_call", client_tool_call: { tool_name: "buscar_cliente", tool_call_id: "llamada-1", parameters: { rut: "18765432-7" }, expects_response: true } },
    PCM,
  );
  assert.equal(eventos[0].tipo, "client_tool_call");
  assert.deepEqual(eventos[0].herramienta, { nombre: "buscar_cliente", parametros: { rut: "18765432-7" }, estado: "pedida" });
  assert.deepEqual(respuestas, [{ type: "client_tool_result", tool_call_id: "llamada-1", result: "ok", is_error: false }]);
  const sinRespuesta = traducir({ type: "client_tool_call", client_tool_call: { tool_name: "avisar", tool_call_id: "llamada-2", expects_response: false } }, PCM);
  assert.deepEqual(sinRespuesta.respuestas, []);
});

test("las herramientas del agente quedan con su nombre y su estado", () => {
  const pedida = traducir({ type: "agent_tool_request", agent_tool_request: { tool_name: "agendar", tool_call_id: "x", tool_type: "webhook" } }, PCM);
  assert.deepEqual(pedida.eventos[0].herramienta, { nombre: "agendar", estado: "pedida" });
  const respondida = traducir({ type: "agent_tool_response", agent_tool_response: { tool_name: "agendar", tool_call_id: "x", is_error: true } }, PCM);
  assert.deepEqual(respondida.eventos[0].herramienta, { nombre: "agendar", estado: "error" });
});

test("agent_response_correction y lo desconocido van como otro, con su type y sin identificadores", () => {
  const correccion = traducir(
    { type: "agent_response_correction", agent_response_correction_event: { original_agent_response: "Su RUT es…", corrected_agent_response: "Su RUT…" } },
    PCM,
  );
  assert.equal(correccion.eventos[0].tipo, "otro");
  assert.equal(correccion.eventos[0].detalle?.type, "agent_response_correction");
  const raro = traducir({ type: "algo_nuevo", agent_id: idDeAgente, texto: `para ${idDeConversacion}` }, PCM);
  assert.deepEqual(raro.eventos[0].detalle, { type: "algo_nuevo", texto: "para [identificador]" });
});

test("sinIdentificadores borra claves e identificadores dentro del texto", () => {
  const limpio = sinIdentificadores({ conversation_id: idDeConversacion, agentId: idDeAgente, nota: `wss://api.elevenlabs.io/x?agent_id=${idDeAgente}`, lista: [idDeAgente] });
  assert.deepEqual(limpio, { nota: "[direccion]", lista: ["[identificador]"] });
});
