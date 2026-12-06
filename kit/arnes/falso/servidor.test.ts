// El servidor falso tiene que darse cuenta cuando el cliente le habla encima: si no, la
// prueba del criterio 1 no probaria nada.

import assert from "node:assert/strict";
import { test } from "node:test";
import { TROZO_BYTES, tonoDePrueba } from "../audio.ts";
import { servidorFalsoOSalta } from "./apoyo-de-pruebas.ts";

test("si el cliente habla mientras suena el saludo, el agente falso lo anota y se corta", async (t) => {
  const servidor = await servidorFalsoOSalta(t, { saludo: { dice: "Hola, habla Antonia.", audio_ms: 2000, demora_ms: 50 }, turnos: [] });
  if (!servidor) return;
  const ws = new WebSocket(servidor.url);
  const recibidos: string[] = [];
  await new Promise<void>((resolver, rechazar) => {
    ws.addEventListener("error", () => rechazar(new Error("no conecto con el servidor falso")));
    ws.addEventListener("open", () => ws.send(JSON.stringify({ type: "conversation_initiation_client_data" })));
    ws.addEventListener("message", (m) => {
      const tipo = JSON.parse(String(m.data)).type as string;
      recibidos.push(tipo);
      // En cuanto llega el primer audio del saludo, el cliente habla encima.
      if (tipo === "audio" && recibidos.filter((x) => x === "audio").length === 1) {
        ws.send(JSON.stringify({ user_audio_chunk: tonoDePrueba(100).subarray(0, TROZO_BYTES).toString("base64") }));
      }
      if (tipo === "interruption") resolver();
    });
  });
  ws.close();
  assert.equal(servidor.llamadas[0].cliente_hablo_encima, 1);
  assert.ok(recibidos.includes("agent_response_correction"));
  assert.ok(recibidos.filter((x) => x === "audio").length < 10, "despues de la interrupcion deja de enviar audio");
});
