import type { Modelo } from "./indice.ts";
import { exigirTexto, mensajesProveedor, pedirEventos } from "./indice.ts";

const URL = "https://inkling.velum.sh/v1/chat/completions";
const CLAVE = "INKLING_API_KEY";
const MODELO = "inkling-2-mini";
const RAZONAMIENTO = "none";

export const inkling: Modelo = {
  id: "inkling", clave: CLAVE,
  pedir(p, entorno, corte) {
    async function* partes() {
      for await (const e of pedirEventos(entorno, corte, CLAVE, URL,
        valor => ({ authorization: "Bearer " + valor }),
        { model: MODELO, messages: mensajesProveedor(p), stream: true,
          max_tokens: p.maxTokens, temperature: p.temperatura, reasoning_effort: RAZONAMIENTO })) {
        const texto = e.choices?.[0]?.delta?.content;
        if (typeof texto === "string") yield texto;
      }
    }
    return exigirTexto(partes());
  },
};
