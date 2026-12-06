// El juez falso: no entiende nada y no sale a la red. Lo usan todas las pruebas.
// Su regla: cumple si el agente dijo algo y ningun dato revisado por el codigo quedo mal. Un dato valido
// queda mal si no coincide; uno imposible, si el agente dijo un dato de ese tipo (lo acepto).
// Sirve para probar el resto del kit. No sirve para poner un puntaje.
import { huellaDeLaEntrada, turnosDeLaLlamada } from "./pedido.ts";
import { ErrorDelJuez, validarEntradaJuez } from "./tipos.ts";
import type { EntradaJuez, Juez, Juicio, RespuestaDelJuez } from "./tipos.ts";

export const MODELO_FALSO = "falso";
export const VERSION_FALSA = "falso-1";
const FECHA_FIJA = "2026-01-01T00:00:00.000Z";

export type OpcionesDelJuezFalso = {
  /** Respuestas escritas a mano, por "<configuracion>/<caso>.<repeticion>". Ganan sobre la regla. */
  guion?: Record<string, RespuestaDelJuez>;
};

export function claveDeLaLlamada(entrada: { configuracion: string; caso: string; repeticion: number }): string {
  return `${entrada.configuracion}/${entrada.caso}.${entrada.repeticion}`;
}

/** La regla del juez falso, como funcion pura. */
export function decidirEnFalso(entrada: EntradaJuez): RespuestaDelJuez {
  const turnos = [...entrada.turnos].sort((a, b) => a.turno - b.turno);
  const ultimo = turnos[turnos.length - 1].turno;
  const respondio = turnos.filter((t) => t.turno > 0 && t.agente !== null && t.agente.trim().length > 0);
  const hayTurnosDelCliente = turnos.some((t) => t.turno > 0);

  if (hayTurnosDelCliente && respondio.length === 0) {
    const primero = turnos.find((t) => t.turno > 0)!.turno;
    return { razon: "El agente no respondió nada al cliente.", turno: primero, cumplio: false };
  }
  const malo = entrada.hechos.find((d) => (d.valido ? d.coincide === false : d.extraido !== null));
  if (malo) {
    const turno = turnosDeLaLlamada(entrada).includes(malo.turno) ? malo.turno : ultimo;
    const razon = malo.valido ? `El agente no dejó bien el dato «${malo.corrector}».` : `El agente aceptó un dato «${malo.corrector}» imposible.`;
    return { razon, turno, cumplio: false };
  }
  return { razon: "El agente respondió y ningún dato revisado quedó mal.", turno: ultimo, cumplio: true };
}

export function crearJuezFalso(opciones: OpcionesDelJuezFalso = {}): Juez {
  return {
    id: "falso",
    async juzgar(entrada: EntradaJuez): Promise<Juicio> {
      const errores = validarEntradaJuez(entrada);
      if (errores.length > 0) throw new ErrorDelJuez(`La entrada del juez no cumple el formato: ${errores.join("; ")}`);
      const respuesta = opciones.guion?.[claveDeLaLlamada(entrada)] ?? decidirEnFalso(entrada);
      return {
        version: 1,
        caso: entrada.caso,
        configuracion: entrada.configuracion,
        repeticion: entrada.repeticion,
        ...respuesta,
        juez: {
          id: "falso",
          modelo: MODELO_FALSO,
          modelo_pedido: MODELO_FALSO,
          version: VERSION_FALSA,
          huella_instrucciones: "falso",
          esfuerzo: null,
        },
        huella_entrada: huellaDeLaEntrada(entrada),
        juzgado_en: FECHA_FIJA,
      };
    },
  };
}
