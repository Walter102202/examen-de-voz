import { test } from "node:test";
import assert from "node:assert/strict";
import { pcmAWav, wavAPcm } from "./wav.ts";

test("un segundo de PCM produce un WAV de 32044 bytes y conserva todas las muestras", () => {
  const pcm = Buffer.alloc(32000);
  for (let i = 0; i < 16000; i++) pcm.writeInt16LE(i - 8000, i * 2);
  const wav = pcmAWav(pcm);
  assert.equal(wav.length, 32044);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(4), 32036);
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.readUInt32LE(40), 32000);
  assert.deepEqual(wavAPcm(wav), pcm);
});

test("la lectura admite metadatos RIFF y rechaza audios fuera del formato", () => {
  const pcm = Buffer.from([1, 2, 3, 4]);
  const wav = pcmAWav(pcm);
  const metadatos = Buffer.alloc(12);
  metadatos.write("JUNK");
  metadatos.writeUInt32LE(3, 4);
  const conMetadatos = Buffer.concat([wav.subarray(0, 36), metadatos, wav.subarray(36)]);
  conMetadatos.writeUInt32LE(conMetadatos.length - 8, 4);
  assert.deepEqual(wavAPcm(conMetadatos), pcm);

  const otraFrecuencia = Buffer.from(wav);
  otraFrecuencia.writeUInt32LE(8000, 24);
  assert.throws(() => wavAPcm(otraFrecuencia), /16 kHz/);
  assert.throws(() => wavAPcm(wav.subarray(0, -1)), /truncado/);
  assert.throws(() => pcmAWav(Buffer.alloc(1)), /PCM incompleto/);
});
