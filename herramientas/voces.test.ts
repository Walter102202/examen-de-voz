import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import { generarVoces } from "./voces.ts";
import { wavAPcm } from "./wav.ts";

test("sin autorizacion o clave no se pide audio y el comando termina con codigo 1", async () => {
  let pedidos = 0;
  const falso: typeof fetch = async () => {
    pedidos++;
    throw new Error("No debe llamar al servicio");
  };
  await assert.rejects(generarVoces("inexistente.json", "inexistente", falso, {}), /TOCAR_ELEVENLABS=si/);
  await assert.rejects(generarVoces("inexistente.json", "inexistente", falso, {
    TOCAR_ELEVENLABS: "si",
  }), /ELEVENLABS_API_KEY/);
  assert.equal(pedidos, 0);
  const resultado = spawnSync(process.execPath, [
    join(import.meta.dirname, "voces.ts"), "inexistente.json", "inexistente",
  ], {
    env: { ...process.env, TOCAR_ELEVENLABS: "", ELEVENLABS_API_KEY: "" },
    encoding: "utf8",
  });
  assert.equal(resultado.status, 1);
  assert.match(resultado.stderr, /TOCAR_ELEVENLABS=si/);
});

test("guarda PCM como WAV, limita la concurrencia y reutiliza audios existentes", async (t) => {
  const carpeta = await mkdtemp(join(tmpdir(), "prueba-voces-"));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  const archivo = join(carpeta, "lista.json");
  const salida = join(carpeta, "salida");
  const frases = Array.from({ length: 5 }, (_, i) => ({
    id: `frase-${i}`, texto: `Texto ${i}`, voz: "voz-ficticia",
  }));
  await writeFile(archivo, JSON.stringify(frases));
  const entorno = { TOCAR_ELEVENLABS: "si", ELEVENLABS_API_KEY: randomUUID() };
  const pcm = Buffer.from([1, 2, 3, 4]);
  let activos = 0;
  let maximo = 0;
  const pedidos: string[] = [];
  const falso: typeof fetch = async (url, opciones) => {
    assert.equal(url, "https://api.elevenlabs.io/v1/text-to-speech/voz-ficticia?output_format=pcm_16000");
    assert.equal(opciones?.method, "POST");
    assert.ok(new Headers(opciones?.headers).get("xi-api-key") === entorno.ELEVENLABS_API_KEY);
    const cuerpo = JSON.parse(String(opciones?.body));
    assert.equal(cuerpo.model_id, "eleven_multilingual_v2");
    pedidos.push(cuerpo.text);
    maximo = Math.max(maximo, ++activos);
    await setTimeout(15);
    activos--;
    return new Response(pcm);
  };

  await generarVoces(archivo, salida, falso, entorno);
  assert.equal(maximo, 2);
  assert.deepEqual(pedidos.sort(), frases.map(f => f.texto).sort());
  assert.deepEqual((await readdir(salida)).sort(), frases.map(f => `${f.id}.wav`).sort());
  for (const frase of frases) {
    assert.deepEqual(wavAPcm(await readFile(join(salida, `${frase.id}.wav`))), pcm);
  }
  await generarVoces(archivo, salida, falso, entorno);
  assert.equal(pedidos.length, 5);
});

test("un error de la API no se guarda como audio y se puede reintentar", async (t) => {
  const carpeta = await mkdtemp(join(tmpdir(), "prueba-error-voces-"));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  const archivo = join(carpeta, "lista.json");
  const salida = join(carpeta, "salida");
  await writeFile(archivo, JSON.stringify([{ id: "frase", texto: "Hola", voz: "voz-ficticia" }]));
  const entorno = { TOCAR_ELEVENLABS: "si", ELEVENLABS_API_KEY: randomUUID() };
  await assert.rejects(generarVoces(archivo, salida, async () => new Response("error", { status: 429 }), entorno), /No se pudo obtener/);
  assert.deepEqual(await readdir(salida), []);
  await generarVoces(archivo, salida, async () => new Response(Buffer.alloc(2)), entorno);
  assert.deepEqual(await readdir(salida), ["frase.wav"]);
});
