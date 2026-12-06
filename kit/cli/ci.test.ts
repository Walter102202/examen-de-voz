import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const workflow = readFileSync(join(import.meta.dirname, "..", "..", ".github", "workflows", "pruebas.yml"), "utf8");
test("workflow corre en cada subida y PR con Node del repo y permisos de lectura", () => {
  assert.match(workflow, /^on: \[push, pull_request\]$/m);
  assert.match(workflow, /^permissions:\r?\n  contents: read$/m);
  assert.match(workflow, /node-version-file: \.node-version/);
  assert.match(workflow, /run: npm ci/);
  assert.match(workflow, /sudo apt-get update && sudo apt-get install -y ffmpeg/);
});
test("workflow cubre las cinco suites y revisa la web, sin llamadas ni despliegues", () => {
  assert.ok(workflow.includes('run: node --test "kit/**/*.test.ts" "herramientas/**/*.test.ts" "configuraciones/**/*.test.ts" "proxy/**/*.test.ts" "despliegue/**/*.test.mjs"'));
  assert.match(workflow, /run: node despliegue\/revisar\.mjs web/);
  assert.match(workflow, /LLAMADAS_REALES: "no"/);
  assert.match(workflow, /TOCAR_ELEVENLABS: "no"/);
  assert.doesNotMatch(workflow, /secrets\.|deploy|render|curl|wget|ELEVENLABS_API_KEY|ANTHROPIC_API_KEY|MISTRAL_API_KEY|INKLING_API_KEY|CLAVE_DEL_PROXY/i);
});
