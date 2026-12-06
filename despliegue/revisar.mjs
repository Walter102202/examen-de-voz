import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { extensionPermitida, revisarTexto } from "./reglas.mjs";

const argumento = process.argv[2];
if (!argumento) {
  console.error("Uso: node despliegue/revisar.mjs <carpeta>");
  process.exit(2);
}

const raiz = resolve(argumento);
const extensionesTexto = new Set([".html", ".css", ".js", ".svg"]);
let archivos = 0;
let hallazgos = 0;

function informar(archivo, linea, regla, muestra = "…") {
  hallazgos++;
  console.log(`${archivo}:${linea} | ${regla} | ${muestra}`);
}

function recorrer(ruta, esRaiz = false) {
  const nombre = relative(raiz, ruta) || ".";
  let info;
  try {
    info = lstatSync(ruta);
  } catch {
    informar(nombre, 0, "archivo o carpeta que no se puede leer");
    return;
  }
  if (info.isSymbolicLink()) {
    informar(nombre, 0, "enlace simbolico no permitido");
    return;
  }
  if (info.isDirectory()) {
    let entradas;
    try {
      entradas = readdirSync(ruta);
    } catch {
      informar(nombre, 0, "carpeta que no se puede leer");
      return;
    }
    for (const entrada of entradas) recorrer(join(ruta, entrada));
    return;
  }
  if (esRaiz || !info.isFile()) {
    informar(nombre, 0, "archivo que no es de pagina");
    return;
  }
  archivos++;
  if (!extensionPermitida(nombre)) {
    informar(nombre, 0, "archivo que no es de pagina");
    return;
  }
  let contenido;
  try {
    contenido = readFileSync(ruta);
  } catch {
    informar(nombre, 0, "archivo que no se puede leer");
    return;
  }
  if (extensionesTexto.has(extname(nombre).toLowerCase())) {
    for (const hallazgo of revisarTexto(nombre, contenido.toString("utf8"))) {
      informar(hallazgo.archivo, hallazgo.linea, hallazgo.regla, hallazgo.muestra);
    }
  }
}

recorrer(raiz, true);
console.log(`${archivos} archivos revisados; ${hallazgos} hallazgos`);
process.exitCode = hallazgos === 0 && archivos > 0 ? 0 : 1;
