import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const ejecutar = promisify(execFile);
const FILTRO_TELEFONO = "highpass=f=300,lowpass=f=3400";

async function ffmpeg(argumentos: string[]): Promise<void> {
  await ejecutar("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "error", "-y", ...argumentos]);
}

async function nivel(archivo: string): Promise<number> {
  const { stderr } = await ejecutar("ffmpeg", [
    "-hide_banner", "-nostdin", "-i", archivo, "-af", "volumedetect", "-f", "null", "-",
  ]);
  const coincidencia = stderr.match(/mean_volume:\s*(-?[\d.]+) dB/);
  if (!coincidencia) throw new Error(`No se pudo medir el volumen de ${archivo}`);
  return Number(coincidencia[1]);
}

async function wav16(entrada: string, salida: string): Promise<void> {
  await ffmpeg(["-i", entrada, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", salida]);
}

export async function degradar(entrada: string, carpeta: string): Promise<void> {
  entrada = resolve(entrada);
  carpeta = resolve(carpeta);
  const extension = extname(entrada);
  if (![".wav", ".mp3"].includes(extension.toLowerCase())) {
    throw new Error("La entrada debe ser WAV o MP3");
  }
  const nombre = `${basename(entrada, extension)}.wav`;
  for (const condicion of ["escritorio", "telefono", "ruido"]) {
    await mkdir(join(carpeta, condicion), { recursive: true });
  }

  const temporal = await mkdtemp(join(tmpdir(), "degradar-audio-"));
  try {
    const rosa = join(temporal, "ruido-rosa.wav");
    const telefono = join(temporal, "telefono.wav");
    const ruido = join(temporal, "ruido.wav");
    await ffmpeg([
      "-f", "lavfi", "-i", "anoisesrc=color=pink:sample_rate=44100:duration=30:seed=7", rosa,
    ]);
    const ganancia = ((await nivel(entrada)) - 10 - (await nivel(rosa))).toFixed(2);

    await wav16(entrada, join(carpeta, "escritorio", nombre));
    await ffmpeg([
      "-i", entrada, "-ac", "1", "-af", FILTRO_TELEFONO,
      "-ar", "8000", "-c:a", "pcm_mulaw", telefono,
    ]);
    await wav16(telefono, join(carpeta, "telefono", nombre));

    await ffmpeg([
      "-i", entrada, "-i", rosa, "-filter_complex",
      `[1:a]volume=${ganancia}dB[r];[0:a][r]amix=inputs=2:duration=first:normalize=0[m];[m]${FILTRO_TELEFONO}[o]`,
      "-map", "[o]", "-ac", "1", "-ar", "8000", "-c:a", "pcm_mulaw", ruido,
    ]);
    await wav16(ruido, join(carpeta, "ruido", nombre));
  } finally {
    await rm(temporal, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [entrada, carpeta] = process.argv.slice(2);
  try {
    if (!entrada || !carpeta) throw new Error("Uso: node herramientas/degradar.ts <entrada> <carpeta>");
    await degradar(entrada, carpeta);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "No se pudo degradar el audio");
    process.exitCode = 1;
  }
}
