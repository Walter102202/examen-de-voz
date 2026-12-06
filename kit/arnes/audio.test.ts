// El audio en disco es WAV de 16 kHz, 16 bits, mono; al enviarlo se le saca la cabecera.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { BYTES_POR_MS, FORMATO_CLIENTE, TROZO_BYTES, escribirWav, formatoDeAudio, leerWav, pcmDeWav, tonoDePrueba, volumenDb, wavDePcm } from "./audio.ts";

// Un WAV escrito a mano, con los campos que se quieran.
function wav(pcm: Buffer, { frecuencia = 16000, canales = 1, bits = 16, codigo = 1, extra = Buffer.alloc(0) } = {}): Buffer {
  const fmt = Buffer.alloc(24);
  fmt.write("fmt ", 0, "latin1");
  fmt.writeUInt32LE(16, 4);
  fmt.writeUInt16LE(codigo, 8);
  fmt.writeUInt16LE(canales, 10);
  fmt.writeUInt32LE(frecuencia, 12);
  fmt.writeUInt32LE((frecuencia * canales * bits) / 8, 16);
  fmt.writeUInt16LE((canales * bits) / 8, 20);
  fmt.writeUInt16LE(bits, 22);
  const data = Buffer.alloc(8);
  data.write("data", 0, "latin1");
  data.writeUInt32LE(pcm.length, 4);
  const cuerpo = Buffer.concat([Buffer.from("WAVE", "latin1"), fmt, extra, data, pcm]);
  const riff = Buffer.alloc(8);
  riff.write("RIFF", 0, "latin1");
  riff.writeUInt32LE(cuerpo.length, 4);
  return Buffer.concat([riff, cuerpo]);
}

test("las medidas del audio del cliente", () => {
  assert.equal(BYTES_POR_MS, 32);
  assert.equal(TROZO_BYTES, 3200);
  assert.deepEqual(formatoDeAudio("pcm_16000"), FORMATO_CLIENTE);
  assert.equal(formatoDeAudio("pcm_24000")?.bytes_por_ms, 48);
  assert.equal(formatoDeAudio("ulaw_8000")?.bytes_por_ms, 8);
  assert.equal(formatoDeAudio("mp3_44100"), null, "lo que no se sabe medir no se adivina");
});

test("al leer un WAV se le saca la cabecera: queda el PCM exacto", () => {
  const pcm = tonoDePrueba(300, 500);
  const archivo = wavDePcm(pcm);
  assert.equal(archivo.length, pcm.length + 44);
  assert.equal(archivo.toString("latin1", 0, 4), "RIFF");
  const leido = pcmDeWav(archivo);
  assert.ok(leido.equals(pcm));
  assert.notEqual(leido.toString("latin1", 0, 4), "RIFF");
});

test("la cabecera no siempre mide 44 bytes: se recorren los bloques", () => {
  const pcm = tonoDePrueba(100, 200);
  const lista = Buffer.alloc(8 + 10);
  lista.write("LIST", 0, "latin1");
  lista.writeUInt32LE(10, 4);
  assert.ok(pcmDeWav(wav(pcm, { extra: lista })).equals(pcm));
  assert.ok(pcmDeWav(wav(pcm, { codigo: 0xfffe })).equals(pcm), "el formato extendido vale si lo demas calza");
});

test("un audio que no es de 16 kHz, 16 bits, mono no se acepta", () => {
  const pcm = Buffer.alloc(640);
  assert.throws(() => pcmDeWav(wav(pcm, { frecuencia: 44100 })), /16000 Hz, 16 bits, mono/);
  assert.throws(() => pcmDeWav(wav(pcm, { canales: 2 })), /16000 Hz, 16 bits, mono/);
  assert.throws(() => pcmDeWav(wav(pcm, { bits: 8 })), /16000 Hz, 16 bits, mono/);
  assert.throws(() => pcmDeWav(wav(pcm, { codigo: 7 })), /16000 Hz, 16 bits, mono/);
  assert.throws(() => pcmDeWav(pcm), /no es un archivo WAV/);
});

test("escribir y leer un WAV en disco", (t) => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "audio-"));
  t.after(() => fs.rmSync(carpeta, { recursive: true, force: true }));
  const ruta = path.join(carpeta, "audio", "escritorio", "prueba.wav");
  const pcm = tonoDePrueba(200, 400);
  escribirWav(ruta, pcm);
  assert.ok(leerWav(ruta).equals(pcm));
});

test("el tono de prueba suena donde tiene voz y calla en el silencio", () => {
  const pcm = tonoDePrueba(200, 400);
  assert.equal(pcm.length, 400 * BYTES_POR_MS);
  assert.ok(volumenDb(pcm.subarray(0, 200 * BYTES_POR_MS)) > -20);
  assert.ok(volumenDb(pcm.subarray(200 * BYTES_POR_MS)) < -100);
});
