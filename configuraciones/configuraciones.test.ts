import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { leerConfiguraciones, leerPrompt } from "../kit/pack/cargar.ts";

const raiz = join(import.meta.dirname, "..");
const variantes = [
  ["base", "Base", "haiku", "normal", "directo", "nada", null],
  ["apurado", "Turno apurado", "haiku", "apurado", "directo", "turno", "1-base"],
  ["paciente", "Turno paciente", "haiku", "paciente", "directo", "turno", "1-base"],
  ["proxy", "Haiku por el proxy", "haiku", "normal", "proxy", "alojamiento", "1-base"],
  ["sonnet", "Sonnet", "sonnet", "normal", "proxy", "modelo", "4-proxy"],
  ["inkling", "Inkling", "inkling", "normal", "proxy", "modelo", "4-proxy"],
  ["mistral", "Mistral", "mistral", "normal", "proxy", "modelo", "4-proxy"],
] as const;

test("las 14 configuraciones coinciden con la tabla, la web y su archivo", () => {
  const configuraciones = leerConfiguraciones(import.meta.dirname);
  const esperadas = ["simple", "detallado"].flatMap((prompt) =>
    variantes.map(([sufijo, nombre, modelo, turno, alojamiento, cambia, referencia], i) => {
      const id = `${prompt}-${i + 1}-${sufijo}`;
      return {
        id, numero: i + 1, nombre, prompt,
        archivo_del_prompt: `configuraciones/prompts/${prompt}.md`,
        modelo, turno, alojamiento, cambia,
        referencia: referencia === null ? null : `${prompt}-${referencia}`,
        agente: id,
      };
    }),
  );
  assert.deepEqual(configuraciones, esperadas);
  const idsWeb = Array.from(
    readFileSync(join(raiz, "web", "datos", "indice.js"), "utf8").matchAll(/"id"\s*:\s*"([^"]+)"/g),
    (m) => m[1],
  );
  assert.deepEqual(idsWeb.sort(), configuraciones.map((c) => c.id).sort());
  assert.equal(new Set(configuraciones.map((c) => c.agente)).size, 14);
  for (const prompt of ["simple", "detallado"]) {
    assert.deepEqual(readdirSync(join(import.meta.dirname, prompt)).sort(),
      configuraciones.filter((c) => c.prompt === prompt).map((c) => `${c.id}.yaml`).sort());
  }
  for (const c of configuraciones) {
    if (c.referencia !== null) {
      const referencia = configuraciones.find((r) => r.id === c.referencia)!;
      const campos = ["modelo", "turno", "alojamiento"] as const;
      assert.deepEqual(campos.filter((campo) => c[campo] !== referencia[campo]), [c.cambia], c.id);
      assert.equal(c.prompt, referencia.prompt);
      assert.equal(c.archivo_del_prompt, referencia.archivo_del_prompt);
    }
    const prompt = leerPrompt(join(raiz, c.archivo_del_prompt));
    assert.ok(prompt.prompt.trim());
    assert.ok(prompt.mensaje_inicial?.trim());
  }
});
