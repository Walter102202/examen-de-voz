import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { pcmAWav } from "./wav.ts";

type Frase = { id: string; texto: string; voz: string };

function validarFrases(datos: unknown): Frase[] {
  if (!Array.isArray(datos)) throw new Error("Se requiere una lista JSON de frases");
  const ids = new Set<string>();
  for (const frase of datos) {
    if (!frase || typeof frase.id !== "string" || !frase.id.trim() ||
        /[<>:"/\\|?*\x00-\x1f]/.test(frase.id) || /^[.]+$/.test(frase.id) ||
        /[. ]$/.test(frase.id) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(frase.id) ||
        typeof frase.texto !== "string" || !frase.texto.trim() ||
        typeof frase.voz !== "string" || !frase.voz.trim()) {
      throw new Error("Cada frase requiere un id de archivo valido, texto y voz");
    }
    const id = frase.id.toLowerCase();
    if (ids.has(id)) throw new Error("La lista contiene ids repetidos");
    ids.add(id);
  }
  return datos;
}

async function existe(ruta: string): Promise<boolean> {
  try {
    await access(ruta);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return false;
  }
}

export async function generarVoces(
  archivo: string,
  carpeta: string,
  solicitar: typeof fetch = fetch,
  entorno: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (entorno.TOCAR_ELEVENLABS !== "si") throw new Error("Se requiere TOCAR_ELEVENLABS=si");
  const clave = entorno.ELEVENLABS_API_KEY;
  if (!clave?.trim()) throw new Error("Falta ELEVENLABS_API_KEY");

  const frases = validarFrases(JSON.parse(await readFile(archivo, "utf8")));
  await mkdir(carpeta, { recursive: true });

  async function generar(frase: Frase): Promise<void> {
    const destino = join(carpeta, `${frase.id}.wav`);
    if (await existe(destino)) return;

    let pcm: Buffer;
    try {
      const respuesta = await solicitar(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(frase.voz)}?output_format=pcm_16000`,
        {
          method: "POST",
          headers: { "xi-api-key": clave!, "Content-Type": "application/json" },
          body: JSON.stringify({ text: frase.texto, model_id: "eleven_multilingual_v2" }),
        },
      );
      if (!respuesta.ok) throw new Error("Respuesta HTTP fallida");
      pcm = Buffer.from(await respuesta.arrayBuffer());
    } catch {
      // No incluir el cuerpo de la respuesta ni excepciones del transporte: pueden contener secretos.
      throw new Error("No se pudo obtener el audio de ElevenLabs");
    }
    if (pcm.length === 0) throw new Error("ElevenLabs devolvio audio vacio");
    await writeFile(destino, pcmAWav(pcm), { flag: "wx" });
  }

  // Esperar a ambos trabajos, incluso si uno falla, antes de iniciar otro par.
  for (let i = 0; i < frases.length; i += 2) {
    const resultados = await Promise.allSettled(frases.slice(i, i + 2).map(generar));
    for (const resultado of resultados) {
      if (resultado.status === "rejected") throw resultado.reason;
    }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [archivo, carpeta] = process.argv.slice(2);
  try {
    if (!archivo || !carpeta) throw new Error("Uso: node herramientas/voces.ts <lista.json> <carpeta>");
    await generarVoces(archivo, carpeta);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "No se pudieron generar las voces");
    process.exitCode = 1;
  }
}
