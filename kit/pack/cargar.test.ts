import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { cargarPack, ErrorDeCarga, leerCasos, leerConfiguraciones, leerPrompt } from "./cargar.ts";

const PACK = `id: prueba
nombre: Pack de prueba
version: "0.1"
alcance: en 2 casos de un turno, con voces sintéticas
repeticiones: 3
hoy: "2026-12-07"
ficha: ficha.md
saludo:
  nombre: Antonia
momentos:
  - { id: rut, nombre: RUT, casos: 2 }
`;

const CASO = (id: string, extra = "") => `id: ${id}
momento: rut
objetivo: tomar
tipo: base
situacion: "El cliente da su RUT para que ubiquen su cuenta."
turnos:
  - texto: "Mi RUT es dieciocho, setecientos sesenta y cinco, cuatrocientos treinta y dos, raya siete."
    audio: audio/escritorio/${id}.wav
datos:
  - { corrector: rut, valor: "18765432-7", turno: 1, valido: true }
audio: escritorio
frase: ${id}
base: null
gravedad: critica
origen: sintetico
${extra}`;

function packDePrueba(casos: Record<string, string>): string {
  const carpeta = mkdtempSync(join(tmpdir(), "pack-"));
  writeFileSync(join(carpeta, "pack.yaml"), PACK);
  writeFileSync(join(carpeta, "ficha.md"), "# Ficha\n\nAtiende de lunes a viernes.\n");
  mkdirSync(join(carpeta, "casos"));
  for (const [nombre, texto] of Object.entries(casos)) writeFileSync(join(carpeta, "casos", nombre), texto);
  return carpeta;
}

test("carga el pack, la ficha y los casos, ordenados por id", () => {
  const carpeta = packDePrueba({ "rut-02.yaml": CASO("rut-02", "repeticiones: 1\n"), "rut-01.yaml": CASO("rut-01") });
  try {
    const cargado = cargarPack(carpeta);
    assert.equal(cargado.pack.id, "prueba");
    assert.equal(cargado.pack.hoy, "2026-12-07");
    assert.match(cargado.ficha, /lunes a viernes/);
    assert.deepEqual(cargado.casos.map((c) => c.id), ["rut-01", "rut-02"]);
    assert.equal(cargado.casos[0].repeticiones, 3, "sin repeticiones propias valen las del pack");
    assert.equal(cargado.casos[1].repeticiones, 1);
    assert.deepEqual(cargado.guiones, []);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

test("un caso que no cumple el formato frena la carga y dice cual es", () => {
  const carpeta = packDePrueba({ "rut-01.yaml": CASO("rut-01"), "malo.yaml": CASO("malo").replace("tipo: base", "tipo: aguanta") });
  try {
    assert.throws(() => cargarPack(carpeta), (error: unknown) => {
      assert.ok(error instanceof ErrorDeCarga);
      assert.ok(error.problemas.some((p) => p.startsWith("malo.yaml: base:")));
      return true;
    });
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

test("dos casos con el mismo id no cargan", () => {
  const carpeta = packDePrueba({ "a.yaml": CASO("rut-01"), "b.yaml": CASO("rut-01") });
  try {
    assert.throws(() => leerCasos(join(carpeta, "casos"), { repeticiones: 3 }), /ya lo usa/);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

test("el prompt se lee sin su cabecera", () => {
  const carpeta = mkdtempSync(join(tmpdir(), "prompt-"));
  try {
    const conCabecera = join(carpeta, "simple.md");
    writeFileSync(conCabecera, '---\nmensaje_inicial: "Hola, soy Antonia. ¿En qué le ayudo?"\n---\n\nEres Antonia.\n\nHabla breve.\n');
    assert.deepEqual(leerPrompt(conCabecera), { mensaje_inicial: "Hola, soy Antonia. ¿En qué le ayudo?", prompt: "Eres Antonia.\n\nHabla breve." });
    const sinCabecera = join(carpeta, "otro.md");
    writeFileSync(sinCabecera, "Eres Antonia.\n");
    assert.deepEqual(leerPrompt(sinCabecera), { mensaje_inicial: null, prompt: "Eres Antonia." });
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

test("las configuraciones se leen sin los prompts ni los archivos locales", () => {
  const carpeta = mkdtempSync(join(tmpdir(), "config-"));
  try {
    mkdirSync(join(carpeta, "simple"));
    mkdirSync(join(carpeta, "prompts"));
    const base = { id: "simple-1-base", numero: 1, nombre: "Base", prompt: "simple", archivo_del_prompt: "configuraciones/prompts/simple.md", modelo: "haiku", turno: "normal", alojamiento: "directo", cambia: "nada", referencia: null, agente: "simple-1-base" };
    writeFileSync(join(carpeta, "simple", "1-base.json"), JSON.stringify(base));
    writeFileSync(join(carpeta, "simple", "2-turno-apurado.json"), JSON.stringify({ ...base, id: "simple-2-turno-apurado", numero: 2, nombre: "Turno apurado", turno: "apurado", cambia: "turno", referencia: "simple-1-base", agente: "simple-2-turno-apurado" }));
    writeFileSync(join(carpeta, "prompts", "simple.md"), "Eres Antonia.");
    writeFileSync(join(carpeta, "agentes.local.json"), "{}");
    assert.deepEqual(leerConfiguraciones(carpeta).map((c) => c.id), ["simple-1-base", "simple-2-turno-apurado"]);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});
