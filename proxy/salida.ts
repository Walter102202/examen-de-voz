import { randomUUID } from "node:crypto";

export const CABECERAS_PARTES = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-cache",
  connection: "keep-alive",
  "x-accel-buffering": "no",
};
export const FIN = "data: [DONE]\n\n";
export const FALLO = 'data: {"error":"fallo del modelo"}\n\n';

export function salida(modelo: string, ahora: number) {
  const base = { id: "chatcmpl-" + randomUUID(), created: Math.floor(ahora / 1000), model: modelo };
  let primero = true;
  function parte(delta: object, razon: string | null) {
    return "data: " + JSON.stringify({
      ...base, object: "chat.completion.chunk",
      choices: [{ index: 0, delta, finish_reason: razon }],
    }) + "\n\n";
  }
  return {
    texto(content: string) {
      const delta = primero ? { role: "assistant", content } : { content };
      primero = false;
      return parte(delta, null);
    },
    final: () => parte({}, "stop"),
    entera: (content: string) => ({
      ...base, object: "chat.completion",
      choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    }),
  };
}
