import { REFERENCIA_DE_RAPIDEZ_MS } from "../contratos/resultados.ts";
import type { Rapidez } from "../contratos/resultados.ts";
import type { Traza, TurnoDeTraza } from "../contratos/traza.ts";
import { estadoDeRapidez, SIN_RESPUESTA_MS } from "../arnes/tiempos.ts";

export function primerTurno(traza: Traza): TurnoDeTraza | undefined {
  return traza.turnos.reduce<TurnoDeTraza | undefined>((primero, turno) =>
    !primero || turno.turno < primero.turno ? turno : primero, undefined);
}

export function rapidez(trazas: readonly Traza[]): Rapidez {
  const medidas: number[] = [];
  let adelantados = 0, sin_respuesta = 0;
  for (const traza of trazas) {
    const turno = primerTurno(traza);
    if (!turno) continue;
    switch (estadoDeRapidez(turno)) {
      case "medido": medidas.push(turno.rapidez_ms!); break;
      case "sin-respuesta": medidas.push(SIN_RESPUESTA_MS); sin_respuesta++; break;
      case "se-adelanto": adelantados++; break;
      case "sin-medir": break;
    }
  }
  medidas.sort((a, b) => a - b);
  const n = medidas.length;
  return {
    referencia_ms: REFERENCIA_DE_RAPIDEZ_MS,
    turnos: n,
    mediana_ms: n ? (medidas[Math.floor((n - 1) / 2)] + medidas[Math.floor(n / 2)]) / 2 : null,
    lento_de_veinte_ms: n ? medidas[Math.ceil(0.95 * n) - 1] : null,
    adelantados,
    sin_respuesta,
  };
}
