import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { degradar } from "./degradar.ts";
import { wavAPcm } from "./wav.ts";

test("degrada un WAV y un MP3 a las tres condiciones, como funcion y comando", async (t) => {
  const carpeta = await mkdtemp(join(tmpdir(), "prueba-degradar-"));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  const entrada = join(carpeta, "tono limpio.wav");
  const mp3 = join(carpeta, "tono.mp3");
  const salida = join(carpeta, "salida");
  execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
    "sine=frequency=1000:sample_rate=16000:duration=1", "-c:a", "pcm_s16le", entrada,
  ]);
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", entrada, mp3]);

  await degradar(entrada, salida);
  execFileSync(process.execPath, [join(import.meta.dirname, "degradar.ts"), mp3, salida]);

  for (const nombre of ["tono limpio.wav", "tono.wav"]) {
    const escritorio = wavAPcm(await readFile(join(salida, "escritorio", nombre)));
    const telefono = wavAPcm(await readFile(join(salida, "telefono", nombre)));
    const ruido = wavAPcm(await readFile(join(salida, "ruido", nombre)));
    for (const pcm of [escritorio, telefono, ruido]) {
      assert.ok(Math.abs(pcm.length / 32000 - 1) <= 0.05);
    }
    assert.notDeepEqual(telefono, escritorio);
    assert.notDeepEqual(ruido, telefono);
  }

  assert.deepEqual(
    wavAPcm(await readFile(join(salida, "escritorio", "tono limpio.wav"))),
    wavAPcm(await readFile(entrada)),
  );
  const ruido = await readFile(join(salida, "ruido", "tono limpio.wav"));
  await degradar(entrada, salida);
  assert.deepEqual(await readFile(join(salida, "ruido", "tono limpio.wav")), ruido);
});
