import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const leer = (archivo) => readFileSync(join(raiz, archivo), "utf8");
const blueprint = leer("render.yaml");
const claves = ["CLAVE_DEL_PROXY", "ANTHROPIC_API_KEY", "MISTRAL_API_KEY", "INKLING_API_KEY"];

test("dos servicios de Render con despliegue automatico desactivado", () => {
  assert.equal([...blueprint.matchAll(/^\s*- type: web\s*$/gm)].length, 2);
  assert.equal([...blueprint.matchAll(/^\s+autoDeployTrigger:\s*'off'\s*$/gm)].length, 2);
  assert.equal([...blueprint.matchAll(/autoDeployTrigger:/g)].length, 2);
  assert.doesNotMatch(blueprint, /^\s*autoDeploy:/m);
  for (const linea of [
    "runtime: static", "staticPublishPath: ./web", "buildCommand: node despliegue/revisar.mjs web",
    "rootDir: proxy", "runtime: node", "startCommand: node servidor.ts", "healthCheckPath: /salud",
    "buildCommand: npm install",
  ]) assert.ok(blueprint.split(/\r?\n/).some((texto) => texto.trim() === linea), linea);
  // Plan y region los eligio Walter el 2026-12-06.
  assert.match(blueprint, /^\s+plan:\s+0\.5c-512mb\s+#/m);
  assert.match(blueprint, /^\s+region:\s+virginia\s+#/m);
});

test("ambos archivos de configuracion declaran cuatro claves sin valores", () => {
  const entradasRender = [...blueprint.matchAll(/^\s+- key: (\w+)\s*$/gm)].map((m) => m[1]);
  const sinValor = [...blueprint.matchAll(/^\s+- key: (\w+)\r?\n\s+sync: false\s*$/gm)].map((m) => m[1]);
  assert.deepEqual(entradasRender, claves);
  assert.deepEqual(sinValor, claves);
  assert.doesNotMatch(blueprint, /^\s*value:/m);
  const ejemplo = leer("proxy/variables.ejemplo").split(/\r?\n/).filter((linea) => linea.trim() && !linea.startsWith("#"));
  assert.deepEqual(ejemplo, claves.map((clave) => clave + "="));
});

test("version fijada y paquete del proxy sin dependencias", () => {
  assert.match(leer(".node-version"), /^22\.18\.0\r?\n$/);
  assert.deepEqual(JSON.parse(leer("proxy/package.json")), {
    name: "proxy-de-modelos", private: true, type: "module",
    scripts: { start: "node servidor.ts" },
  });
});
