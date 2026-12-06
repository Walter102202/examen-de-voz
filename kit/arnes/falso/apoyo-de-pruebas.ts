// Lo que comparten las pruebas del arnes: el servidor falso que se salta solo si no hay
// puerto, un pack de prueba con audio sintetico en una carpeta temporal y una
// configuracion de prueba. Nada de esto sale a la red.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import type { Caso, TurnoDelCliente } from "../../contratos/caso.ts";
import type { Configuracion } from "../../contratos/configuracion.ts";
import { escribirWav, tonoDePrueba } from "../audio.ts";
import { levantarServidorFalso } from "./servidor.ts";
import type { GuionFalso, ServidorFalso } from "./servidor.ts";

/** Levanta el servidor falso. Si el entorno no deja abrir un puerto, salta la prueba y lo dice. */
export async function servidorFalsoOSalta(
  t: TestContext,
  guion: GuionFalso | ((ruta: string, numero: number) => GuionFalso),
): Promise<ServidorFalso | null> {
  try {
    const servidor = await levantarServidorFalso(guion);
    t.after(() => servidor.cerrar());
    return servidor;
  } catch (error) {
    t.skip(`No se pudo abrir un puerto en esta maquina (${(error as NodeJS.ErrnoException).code ?? (error as Error).message}): la prueba se salta.`);
    return null;
  }
}

/** Una carpeta temporal que se borra al terminar la prueba. */
export function carpetaTemporal(t: TestContext): string {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "arnes-"));
  t.after(() => fs.rmSync(carpeta, { recursive: true, force: true }));
  return carpeta;
}

/** Escribe un audio de prueba: un tono de `vozMs` y silencio hasta `totalMs`. */
export function escribirAudioDePrueba(carpetaDelPack: string, ruta: string, vozMs: number, totalMs: number): void {
  escribirWav(path.join(carpetaDelPack, ruta), tonoDePrueba(vozMs, totalMs));
}

/** Un turno del cliente con su audio en `audio/escritorio/<nombre>.wav`. */
export function turnoDePrueba(nombre: string, extra: Partial<TurnoDelCliente> = {}): TurnoDelCliente {
  return { texto: `El cliente dice ${nombre}.`, audio: `audio/escritorio/${nombre}.wav`, ...extra };
}

/** Un caso de prueba con los turnos dados. */
export function casoDePrueba(id: string, turnos: TurnoDelCliente[], extra: Partial<Caso> = {}): Caso {
  return {
    id,
    momento: "rut",
    objetivo: "tomar",
    tipo: "base",
    situacion: "Una llamada de prueba contra el agente falso.",
    turnos,
    datos: [],
    audio: "escritorio",
    frase: id,
    base: null,
    gravedad: "normal",
    origen: "sintetico",
    repeticiones: 1,
    ...extra,
  };
}

/** Escribe todos los audios de los casos: cada uno con `vozMs` de tono y `totalMs` de largo. */
export function escribirAudiosDe(carpetaDelPack: string, casos: Caso[], vozMs = 500, totalMs = 700): void {
  for (const caso of casos) {
    for (const turno of caso.turnos) {
      for (const ruta of [turno.audio, turno.si_pide_repetir?.audio, turno.si_anota_mal?.audio]) {
        if (ruta && !fs.existsSync(path.join(carpetaDelPack, ruta))) escribirAudioDePrueba(carpetaDelPack, ruta, vozMs, totalMs);
      }
    }
  }
}

export const configuracionDePrueba: Configuracion = {
  id: "prueba-1-base",
  numero: 1,
  nombre: "Base de prueba",
  prompt: "simple",
  archivo_del_prompt: "configuraciones/prompts/simple.md",
  modelo: "haiku",
  turno: "normal",
  alojamiento: "directo",
  cambia: "nada",
  referencia: null,
  agente: "prueba-1-base",
};

/** Tiempos cortos para que las pruebas no tarden; los margenes son los del informe 18. */
export const tiemposDePrueba = { espera_saludo_ms: 1_500, espera_max_ms: 3_000, tope_ms: 30_000 };
