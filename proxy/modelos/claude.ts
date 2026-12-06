import type { Modelo, UsoDeTokens } from "./indice.ts";
import { ErrorDeModelo, exigirTexto, pedirEventos } from "./indice.ts";

const URL = "https://api.anthropic.com/v1/messages";
const CLAVE = "ANTHROPIC_API_KEY";
const VERSION = "2026-10-21";
const ESFUERZO = "low";
// ElevenLabs manda en cada turno el mismo system prompt y la historia que crece. Se guardan en caché:
// el system prompt con su propia marca y, con la marca de arriba del cuerpo, la conversación hasta el
// último mensaje, que el turno siguiente lee. Nada que cambie entre pedidos va antes del último mensaje.
const CACHE = { type: "ephemeral" } as const;

function numero(valor: unknown): number | undefined {
  return typeof valor === "number" && Number.isFinite(valor) ? valor : undefined;
}

/** Los tokens de `message_start` (entrada y caché) o de `message_delta` (salida). Solo números. */
export function leerUso(uso: unknown): UsoDeTokens {
  if (!uso || typeof uso !== "object") return {};
  const u = uso as Record<string, unknown>;
  const leido: UsoDeTokens = {
    tokens_entrada: numero(u.input_tokens),
    tokens_cache_escritos: numero(u.cache_creation_input_tokens),
    tokens_cache_leidos: numero(u.cache_read_input_tokens),
    tokens_salida: numero(u.output_tokens),
  };
  return Object.fromEntries(Object.entries(leido).filter(([, v]) => v !== undefined));
}

function crear(id: string, modelo: string, pensamiento: string): Modelo {
  return {
    id, clave: CLAVE,
    pedir(p, entorno, corte, anotar) {
      async function* partes() {
        for await (const e of pedirEventos(entorno, corte, CLAVE, URL,
          valor => ({ "x-api-key": valor, "anthropic-version": VERSION }),
          {
            model: modelo, max_tokens: p.maxTokens, stream: true,
            cache_control: CACHE,
            ...(p.sistema ? { system: [{ type: "text", text: p.sistema, cache_control: CACHE }] } : {}),
            messages: p.mensajes.map(m => ({ role: m.rol, content: m.texto })),
            thinking: { type: pensamiento }, output_config: { effort: ESFUERZO },
          })) {
          if (e.type === "message_start") anotar?.(leerUso(e.message?.usage));
          if (e.type === "content_block_delta" && e.delta?.type === "text_delta" && typeof e.delta.text === "string") {
            yield e.delta.text;
          }
          if (e.type === "message_delta") {
            anotar?.(leerUso(e.usage));
            if (e.delta?.stop_reason === "refusal") throw new ErrorDeModelo("rechazo");
          }
          if (e.type === "message_stop") return;
        }
      }
      return exigirTexto(partes());
    },
  };
}

export const haiku = crear("haiku", "claude-haiku-5-5", "disabled");
export const sonnet = crear("sonnet", "claude-sonnet-5-5", "between_tools");
