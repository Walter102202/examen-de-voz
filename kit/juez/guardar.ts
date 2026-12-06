// El juicio se guarda junto a la traza: <caso>.<n>.traza.json → <caso>.<n>.juicio.json.
// Una llamada que ya tiene juicio no se vuelve a juzgar: el puntaje no puede cambiar al recalcular.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { buscarIdentificadores } from "../contratos/comun.ts";
import { huellaDeLaEntrada } from "./pedido.ts";
import { ErrorDelJuez, validarJuicio } from "./tipos.ts";
import type { EntradaJuez, Juez, Juicio } from "./tipos.ts";

const FIN_DE_TRAZA = ".traza.json";
const FIN_DE_JUICIO = ".juicio.json";

export function rutaDelJuicio(rutaDeLaTraza: string): string {
  if (!rutaDeLaTraza.endsWith(FIN_DE_TRAZA)) throw new Error(`«${rutaDeLaTraza}» no es una traza: tiene que terminar en ${FIN_DE_TRAZA}`);
  return rutaDeLaTraza.slice(0, -FIN_DE_TRAZA.length) + FIN_DE_JUICIO;
}

/** Lee un juicio guardado. null si no existe. Falla si el archivo existe y no cumple el formato. */
export function leerJuicio(ruta: string): Juicio | null {
  if (!existsSync(ruta)) return null;
  let leido: unknown;
  try {
    leido = JSON.parse(readFileSync(ruta, "utf8"));
  } catch {
    throw new Error(`${ruta}: no es un JSON. No se toca: revísalo a mano.`);
  }
  const errores = validarJuicio(leido);
  if (errores.length > 0) throw new Error(`${ruta}: no cumple el formato del juicio (${errores.join("; ")}). No se toca: revísalo a mano.`);
  return leido as Juicio;
}

export type ResultadoDeJuzgar = {
  juicio: Juicio;
  /** true si el juez se llamo ahora; false si el juicio ya estaba guardado. */
  nuevo: boolean;
  /** true si el juicio guardado se hizo leyendo algo distinto de lo que hoy dice la traza. */
  entrada_cambio: boolean;
};

export type OpcionesDeJuzgar = {
  /** Solo a pedido: si lo que lee el juez cambio desde el juicio guardado, juzga de nuevo y conserva el anterior adentro. */
  rehacer_si_cambio?: boolean;
};

function revisar(juicio: Juicio, entrada: EntradaJuez): void {
  const errores = validarJuicio(juicio);
  if (juicio.caso !== entrada.caso || juicio.configuracion !== entrada.configuracion || juicio.repeticion !== entrada.repeticion) {
    errores.push("el juicio no es de esta llamada");
  }
  for (const ruta of buscarIdentificadores(juicio)) errores.push(`${ruta}: trae un identificador de agente o de conversacion`);
  if (errores.length > 0) throw new ErrorDelJuez(`El juicio no se guarda: ${errores.join("; ")}`);
}

function escribir(ruta: string, juicio: Juicio, pisar: boolean): void {
  mkdirSync(dirname(ruta), { recursive: true });
  writeFileSync(ruta, JSON.stringify(juicio, null, 2) + "\n", { encoding: "utf8", flag: pisar ? "w" : "wx" });
}

/** Juzga una llamada y guarda el juicio. Si ya hay uno guardado, lo devuelve sin llamar al juez. */
export async function juzgarUnaVez(juez: Juez, entrada: EntradaJuez, ruta: string, opciones: OpcionesDeJuzgar = {}): Promise<ResultadoDeJuzgar> {
  const guardado = leerJuicio(ruta);
  if (guardado) {
    const cambio = guardado.huella_entrada !== huellaDeLaEntrada(entrada);
    if (!cambio || !opciones.rehacer_si_cambio) return { juicio: guardado, nuevo: false, entrada_cambio: cambio };
    const rehecho: Juicio = { ...(await juez.juzgar(entrada)), reemplaza: guardado };
    revisar(rehecho, entrada);
    escribir(ruta, rehecho, true);
    return { juicio: rehecho, nuevo: true, entrada_cambio: true };
  }

  const juicio = await juez.juzgar(entrada);
  revisar(juicio, entrada);
  try {
    escribir(ruta, juicio, false);
  } catch (error) {
    // Otro proceso lo guardo mientras este juzgaba: vale el que llego primero.
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const ganador = leerJuicio(ruta);
    if (ganador) return { juicio: ganador, nuevo: false, entrada_cambio: ganador.huella_entrada !== huellaDeLaEntrada(entrada) };
    throw error;
  }
  return { juicio, nuevo: true, entrada_cambio: false };
}
