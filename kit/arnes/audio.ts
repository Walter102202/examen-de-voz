// El audio del arnes. En disco todo es WAV de 16 kHz, 16 bits, mono. Al agente se le
// envia PCM sin cabecera, asi que al leer un WAV se le saca la cabecera.

import fs from "node:fs";
import path from "node:path";

export const FRECUENCIA_HZ = 16000;
export const BYTES_POR_MS = (FRECUENCIA_HZ * 2) / 1000; // 32 bytes por milisegundo
export const TROZO_MS = 100;
export const TROZO_BYTES = TROZO_MS * BYTES_POR_MS; // 3.200 bytes

export type FormatoAudio = {
  nombre: string; // como lo nombra la plataforma: pcm_16000, ulaw_8000
  frecuencia_hz: number;
  bytes_por_ms: number;
  codigo_wav: number; // 1 es PCM; 7 es mu-law
  bits: number;
};

// Lee el nombre de formato que anuncia el agente al conectar. Lo que no se reconoce
// devuelve null: el arnes no adivina cuanto dura un audio que no sabe medir.
export function formatoDeAudio(nombre: string): FormatoAudio | null {
  const pcm = /^pcm_(\d+)$/.exec(nombre);
  if (pcm) {
    const frecuencia_hz = Number(pcm[1]);
    return { nombre, frecuencia_hz, bytes_por_ms: (frecuencia_hz * 2) / 1000, codigo_wav: 1, bits: 16 };
  }
  const ulaw = /^ulaw_(\d+)$/.exec(nombre);
  if (ulaw) {
    const frecuencia_hz = Number(ulaw[1]);
    return { nombre, frecuencia_hz, bytes_por_ms: frecuencia_hz / 1000, codigo_wav: 7, bits: 8 };
  }
  return null;
}

export const FORMATO_CLIENTE: FormatoAudio = formatoDeAudio("pcm_16000") as FormatoAudio;

// Saca el PCM de un WAV. Recorre los bloques del archivo, porque la cabecera no
// siempre mide 44 bytes. Falla si el audio no es de 16 kHz, 16 bits, mono.
export function pcmDeWav(wav: Buffer, nombre = "audio"): Buffer {
  if (wav.length < 12 || wav.toString("latin1", 0, 4) !== "RIFF" || wav.toString("latin1", 8, 12) !== "WAVE") {
    throw new Error(`${nombre}: no es un archivo WAV`);
  }
  let formato: { codigo: number; canales: number; frecuencia: number; bits: number } | null = null;
  let pos = 12;
  while (pos + 8 <= wav.length) {
    const id = wav.toString("latin1", pos, pos + 4);
    const largo = wav.readUInt32LE(pos + 4);
    const inicio = pos + 8;
    if (id === "fmt ") {
      formato = {
        codigo: wav.readUInt16LE(inicio),
        canales: wav.readUInt16LE(inicio + 2),
        frecuencia: wav.readUInt32LE(inicio + 4),
        bits: wav.readUInt16LE(inicio + 14),
      };
    } else if (id === "data") {
      if (!formato) throw new Error(`${nombre}: el WAV trae el audio antes que su formato`);
      // 0xFFFE es el formato extendido: vale si los demas campos calzan.
      const esPcm = formato.codigo === 1 || formato.codigo === 0xfffe;
      if (!esPcm || formato.canales !== 1 || formato.frecuencia !== FRECUENCIA_HZ || formato.bits !== 16) {
        throw new Error(
          `${nombre}: el WAV tiene que ser PCM de ${FRECUENCIA_HZ} Hz, 16 bits, mono ` +
            `(trae formato ${formato.codigo}, ${formato.frecuencia} Hz, ${formato.bits} bits, ${formato.canales} canales)`,
        );
      }
      // Un WAV escrito al vuelo puede declarar un largo mayor que el archivo.
      const fin = Math.min(inicio + largo, wav.length);
      const pcm = wav.subarray(inicio, fin);
      return pcm.length % 2 === 0 ? pcm : pcm.subarray(0, pcm.length - 1);
    }
    pos = inicio + largo + (largo % 2);
  }
  throw new Error(`${nombre}: el WAV no trae audio`);
}

export function leerWav(ruta: string): Buffer {
  return pcmDeWav(fs.readFileSync(ruta), path.basename(ruta));
}

// Arma un WAV con su cabecera de 44 bytes.
export function wavDePcm(pcm: Buffer, formato: FormatoAudio = FORMATO_CLIENTE): Buffer {
  const bytesPorMuestra = formato.bits / 8;
  const cabecera = Buffer.alloc(44);
  cabecera.write("RIFF", 0, "latin1");
  cabecera.writeUInt32LE(36 + pcm.length, 4);
  cabecera.write("WAVE", 8, "latin1");
  cabecera.write("fmt ", 12, "latin1");
  cabecera.writeUInt32LE(16, 16);
  cabecera.writeUInt16LE(formato.codigo_wav, 20);
  cabecera.writeUInt16LE(1, 22);
  cabecera.writeUInt32LE(formato.frecuencia_hz, 24);
  cabecera.writeUInt32LE(formato.frecuencia_hz * bytesPorMuestra, 28);
  cabecera.writeUInt16LE(bytesPorMuestra, 32);
  cabecera.writeUInt16LE(formato.bits, 34);
  cabecera.write("data", 36, "latin1");
  cabecera.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([cabecera, pcm]);
}

export function escribirWav(ruta: string, pcm: Buffer, formato: FormatoAudio = FORMATO_CLIENTE): void {
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  fs.writeFileSync(ruta, wavDePcm(pcm, formato));
}

// Audio de prueba: un tono durante `vozMs` y silencio hasta completar `totalMs`.
// Sirve para las pruebas y para el servidor falso; no es voz.
export function tonoDePrueba(vozMs: number, totalMs: number = vozMs, hz = 220): Buffer {
  const pcm = Buffer.alloc(Math.round(totalMs * BYTES_POR_MS));
  const muestrasDeVoz = Math.round((vozMs * FRECUENCIA_HZ) / 1000);
  for (let i = 0; i < muestrasDeVoz; i++) {
    pcm.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * hz * i) / FRECUENCIA_HZ)), i * 2);
  }
  return pcm;
}

// Volumen de un trozo de PCM, en dBFS (RMS).
export function volumenDb(pcm: Buffer): number {
  const muestras = Math.floor(pcm.length / 2);
  if (muestras === 0) return -120;
  let suma = 0;
  for (let i = 0; i < muestras; i++) {
    const v = pcm.readInt16LE(i * 2) / 32768;
    suma += v * v;
  }
  return 10 * Math.log10(suma / muestras + 1e-12);
}
