const FRECUENCIA = 16000;
const BYTES_MUESTRA = 2;

export function pcmAWav(pcm: Buffer): Buffer {
  if (pcm.length % BYTES_MUESTRA !== 0) {
    throw new Error("PCM incompleto: se requieren muestras de 16 bits");
  }
  const cabecera = Buffer.alloc(44);
  cabecera.write("RIFF", 0);
  cabecera.writeUInt32LE(36 + pcm.length, 4);
  cabecera.write("WAVEfmt ", 8);
  cabecera.writeUInt32LE(16, 16);
  cabecera.writeUInt16LE(1, 20); // PCM lineal.
  cabecera.writeUInt16LE(1, 22); // Mono.
  cabecera.writeUInt32LE(FRECUENCIA, 24);
  cabecera.writeUInt32LE(FRECUENCIA * BYTES_MUESTRA, 28);
  cabecera.writeUInt16LE(BYTES_MUESTRA, 32);
  cabecera.writeUInt16LE(16, 34);
  cabecera.write("data", 36);
  cabecera.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([cabecera, pcm]);
}

export function wavAPcm(wav: Buffer): Buffer {
  if (wav.length < 12 || wav.toString("ascii", 0, 4) !== "RIFF" ||
      wav.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Cabecera WAV invalida");
  }
  const limite = wav.readUInt32LE(4) + 8;
  if (limite > wav.length || limite < 12) throw new Error("WAV truncado");

  let formatoValido = false;
  let pcm: Buffer | undefined;
  // RIFF permite secciones de metadatos entre fmt y data (por ejemplo, LIST).
  for (let pos = 12; pos < limite;) {
    if (pos + 8 > limite) throw new Error("Seccion WAV truncada");
    const tipo = wav.toString("ascii", pos, pos + 4);
    const longitud = wav.readUInt32LE(pos + 4);
    const inicio = pos + 8;
    const fin = inicio + longitud;
    if (fin + (longitud % 2) > limite) throw new Error("Seccion WAV truncada");
    if (tipo === "fmt ") {
      formatoValido = longitud >= 16 &&
        wav.readUInt16LE(inicio) === 1 &&
        wav.readUInt16LE(inicio + 2) === 1 &&
        wav.readUInt32LE(inicio + 4) === FRECUENCIA &&
        wav.readUInt32LE(inicio + 8) === FRECUENCIA * BYTES_MUESTRA &&
        wav.readUInt16LE(inicio + 12) === BYTES_MUESTRA &&
        wav.readUInt16LE(inicio + 14) === 16;
    } else if (tipo === "data") {
      if (longitud % BYTES_MUESTRA !== 0) throw new Error("PCM incompleto");
      pcm = wav.subarray(inicio, fin);
    }
    pos = fin + (longitud % 2);
  }
  if (!formatoValido || pcm === undefined) {
    throw new Error("Se requiere WAV PCM de 16 kHz, 16 bits, mono");
  }
  return pcm;
}
