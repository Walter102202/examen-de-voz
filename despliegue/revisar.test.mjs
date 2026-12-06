import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const carpeta = dirname(fileURLToPath(import.meta.url));
const comando = join(carpeta, "revisar.mjs");

function temporal(t) {
  let ruta;
  try {
    ruta = mkdtempSync(join(tmpdir(), "revisar-"));
  } catch {
    ruta = mkdtempSync(join(carpeta, ".prueba-"));
    t.diagnostic("Carpeta temporal del sistema no disponible; se uso despliegue/");
  }
  t.after(() => rmSync(ruta, { recursive: true, force: true }));
  return ruta;
}

function revisar(...args) {
  const resultado = spawnSync(process.execPath, [comando, ...args], { encoding: "utf8", timeout: 5000 });
  assert.equal(resultado.error, undefined);
  return resultado;
}

test("una pagina limpia se puede publicar", (t) => {
  const ruta = temporal(t);
  writeFileSync(join(ruta, "index.html"), "<h1>Bienvenido</h1>");
  writeFileSync(join(ruta, "estilo.css"), "body { color: black; }");
  const resultado = revisar(ruta);
  assert.equal(resultado.status, 0);
  assert.match(resultado.stdout, /2 archivos revisados; 0 hallazgos/);
});

test("identificadores y claves impiden publicar sin aparecer completos", (t) => {
  const ruta = temporal(t);
  const identificador = "agent_" + "0a".repeat(14);
  const clave = "sk-" + "x".repeat(30);
  writeFileSync(join(ruta, "datos.js"), identificador + "\n" + clave);
  const resultado = revisar(ruta);
  assert.equal(resultado.status, 1);
  assert.match(resultado.stdout, /datos\.js:1 \| identificador de agente/);
  assert.match(resultado.stdout, /datos\.js:2 \| clave/);
  const salida = resultado.stdout + resultado.stderr;
  assert.ok(!salida.includes(identificador));
  assert.ok(!salida.includes(clave));
});

test("extensiones no permitidas impiden publicar incluso en subcarpetas", (t) => {
  const ruta = temporal(t);
  const primera = join(ruta, "primera");
  const segunda = join(ruta, "segunda");
  mkdirSync(primera);
  mkdirSync(join(segunda, "sub"), { recursive: true });
  writeFileSync(join(primera, "notas.md"), "notas");
  writeFileSync(join(segunda, "sub", "datos.json"), "{}");
  for (const [directorio, archivo] of [[primera, "notas.md"], [segunda, join("sub", "datos.json")]]) {
    const resultado = revisar(directorio);
    assert.equal(resultado.status, 1);
    assert.ok(resultado.stdout.includes(archivo + ":0 | archivo que no es de pagina"));
  }
});

test("no publicar si no hay archivos, la carpeta no existe o falta el argumento", (t) => {
  const ruta = temporal(t);
  assert.equal(revisar(ruta).status, 1);
  assert.equal(revisar(join(ruta, "inexistente")).status, 1);
  assert.equal(revisar().status, 2);
});
