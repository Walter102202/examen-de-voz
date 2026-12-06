import { basename, extname } from "node:path";

const extensiones = new Set([
  ".html", ".css", ".js", ".svg", ".png", ".jpg", ".jpeg",
  ".webp", ".ico", ".wav", ".mp3", ".woff", ".woff2",
]);

export function extensionPermitida(nombre) {
  const archivo = basename(nombre);
  return !archivo.startsWith(".") && extensiones.has(extname(archivo).toLowerCase());
}

export const REGLAS = [
  { nombre: "identificador de agente", patron: /agent_[a-z0-9]{20,}/g },
  { nombre: "identificador de conversacion", patron: /conv_[a-z0-9]{20,}/g },
  { nombre: "clave", patron: /sk[-_][A-Za-z0-9_-]{20,}/g },
  { nombre: "clave en cabecera", patron: /Bearer [^\s]{20,}|xi-api-key/gi },
  { nombre: "clave privada", patron: /-----BEGIN[^\r\n]*PRIVATE KEY/g },
  { nombre: "variable con valor", patron: /(?:CLAVE_DEL_PROXY|ANTHROPIC_API_KEY|MISTRAL_API_KEY|INKLING_API_KEY)["']?\s*[=:]\s*[^\s]{8,}/g },
  { nombre: "ruta de esta maquina", patron: /[A-Za-z]?:\\Users\\[^\s\\/]+|\/(?:Users|home)\/[^\s/\\]+/g },
];

export function revisarTexto(nombre, texto) {
  const hallazgos = [];
  for (const [indice, renglon] of texto.split(/\r\n|\n|\r/).entries()) {
    for (const { nombre: regla, patron } of REGLAS) {
      for (const coincidencia of renglon.matchAll(patron)) {
        hallazgos.push({
          archivo: nombre,
          linea: indice + 1,
          regla,
          muestra: coincidencia[0].slice(0, 4) + "…",
        });
      }
    }
  }
  return hallazgos;
}
