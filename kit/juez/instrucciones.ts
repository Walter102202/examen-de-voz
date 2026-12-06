// Las instrucciones del juez viven en un archivo aparte, con version. Un cambio en el texto sube la version.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type Instrucciones = {
  /** La version declarada en la cabecera del archivo. */
  version: string;
  /** El texto que se le manda al modelo, sin la cabecera. */
  texto: string;
  /** Los primeros 12 caracteres del sha256 del texto. */
  huella: string;
};

export const RUTA_DE_LAS_INSTRUCCIONES = join(import.meta.dirname, "instrucciones.md");

export function huella(texto: string): string {
  return createHash("sha256").update(texto, "utf8").digest("hex").slice(0, 12);
}

/** Separa la cabecera (--- version: … ---) del texto. Falla si el archivo no declara su version. */
export function leerInstrucciones(contenido: string): Instrucciones {
  const limpio = contenido.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const cabecera = /^---\n([\s\S]*?)\n---\n/.exec(limpio);
  const version = cabecera ? /^version:\s*(\S+)\s*$/m.exec(cabecera[1])?.[1] : undefined;
  if (!cabecera || !version) throw new Error("Las instrucciones del juez no declaran su version en la cabecera.");
  const texto = limpio.slice(cabecera[0].length).trim();
  if (texto.length === 0) throw new Error("Las instrucciones del juez estan vacias.");
  return { version, texto, huella: huella(texto) };
}

export function cargarInstrucciones(ruta: string = RUTA_DE_LAS_INSTRUCCIONES): Instrucciones {
  return leerInstrucciones(readFileSync(ruta, "utf8"));
}
