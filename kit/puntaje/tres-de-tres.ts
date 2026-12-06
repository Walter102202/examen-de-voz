import type { Caso } from "../contratos/caso.ts";
import type { EstadoDeCaso, LlamadaDeCaso, ResultadoDeCaso } from "../contratos/resultados.ts";

export function juzgado(estado: EstadoDeCaso): boolean {
  return estado === "cumple" || estado === "no-cumple";
}

export function tresDeTres(caso: Caso, llamadas: readonly LlamadaDeCaso[]): Pick<ResultadoDeCaso, "estado" | "a_la_primera" | "al_final"> {
  const completa = llamadas.length >= caso.repeticiones;
  const estado = !completa ? "sin-rendir"
    : llamadas.some(l => l.objetivo === "sin-juzgar") ? "sin-juzgar"
    : llamadas.every(l => l.objetivo === "cumplio") ? "cumple" : "no-cumple";
  return {
    estado,
    a_la_primera: caso.datos.length ? completa && llamadas.every(l => l.primera_respuesta === "bien") : null,
    al_final: caso.datos.length ? completa && llamadas.every(l => l.primera_respuesta === "bien" || l.al_final === true) : null,
  };
}
