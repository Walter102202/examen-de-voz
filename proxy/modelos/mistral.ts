import type { Modelo } from "./indice.ts";
import { exigirTexto, mensajesProveedor, pedirEventos } from "./indice.ts";

const URL = "https://api.mistral.ai/v1/chat/completions";
const CLAVE = "MISTRAL_API_KEY";
const MODELO = "mistral-small-latest";

export const mistral: Modelo = {
  id: "mistral", clave: CLAVE,
  pedir(p, entorno, corte) {
    async function* partes() {
      for await (const e of pedirEventos(entorno, corte, CLAVE, URL,
        valor => ({ authorization: "Bearer " + valor }),
        { model: MODELO, messages: mensajesProveedor(p), stream: true,
          max_tokens: p.maxTokens, temperature: p.temperatura })) {
        const contenido = e.choices?.[0]?.delta?.content;
        if (Array.isArray(contenido)) {
          for (const trozo of contenido) {
            if (trozo?.type === "text" && typeof trozo.text === "string") yield trozo.text;
          }
        } else if (typeof contenido === "string") yield contenido;
      }
    }
    return exigirTexto(partes());
  },
};
