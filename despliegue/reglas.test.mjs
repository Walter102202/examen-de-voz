import { test } from "node:test";
import assert from "node:assert/strict";
import { extensionPermitida, revisarTexto, REGLAS } from "./reglas.mjs";

const casos = [
  ["identificador de agente", ["agent_" + "0a".repeat(14)], ["agent_response", "agent_" + "a".repeat(19)]],
  ["identificador de conversacion", ["conv_" + "b".repeat(20)], ["conv_" + "b".repeat(10)]],
  ["clave", ["sk-" + "x".repeat(30), "sk_" + "aB_9-".repeat(4)], ["sk-" + "x".repeat(5)]],
  ["clave en cabecera", ["Bearer " + "a".repeat(20), "xi-api-key"], ["Bearer", "Bearer " + "x".repeat(19)]],
  ["clave privada", ["-----BEGIN " + "PRIVATE KEY-----"], ["-----BEGIN\nPRIVATE KEY-----"]],
  ["variable con valor",
    ["CLAVE_DEL_PROXY", "ANTHROPIC_API_KEY", "MISTRAL_API_KEY", "INKLING_API_KEY"]
      .map((nombre) => nombre + "=" + "x".repeat(8))
      .concat("CLAVE_DEL_PROXY: " + "y".repeat(8)),
    ["CLAVE_DEL_PROXY=", "CLAVE_DEL_PROXY: " + "x".repeat(7)]],
  ["ruta de esta maquina",
    ["C:" + "\\Users\\" + "ejemplo", "/Users/" + "ejemplo", "/home/" + "ejemplo"],
    ["C:" + "\\Users\\", "/Users/", "/home/"]],
];

test("cada regla detecta su forma y no el texto parecido", () => {
  assert.deepEqual(REGLAS.map((regla) => regla.nombre), casos.map(([nombre]) => nombre));
  for (const [regla, positivos, negativos] of casos) {
    for (const texto of positivos) {
      const hallazgos = revisarTexto("index.html", "primera linea\n" + texto);
      assert.deepEqual(hallazgos, [{
        archivo: "index.html", linea: 2, regla, muestra: texto.slice(0, 4) + "…",
      }], regla);
      assert.ok(!hallazgos[0].muestra.includes(texto));
    }
    for (const texto of negativos) assert.deepEqual(revisarTexto("index.html", texto), [], regla);
  }
});

test("extensiones permitidas, independientemente de mayusculas", () => {
  for (const extension of ["html", "css", "js", "svg", "png", "jpg", "jpeg", "webp", "ico", "wav", "mp3", "woff", "woff2"]) {
    assert.equal(extensionPermitida("archivo." + extension), true);
    assert.equal(extensionPermitida("archivo." + extension.toUpperCase()), true);
  }
  for (const nombre of ["notas.md", "a.ts", "a.mjs", "a.json", "a.yaml", "a.pcm", "a.map", ".env", "archivo", ".oculto.html"]) {
    assert.equal(extensionPermitida(nombre), false, nombre);
  }
});
