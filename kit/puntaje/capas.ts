import type { PorCapa, ResultadoDeCaso } from "../contratos/resultados.ts";

export function capas(casos: readonly ResultadoDeCaso[]): PorCapa {
  const total: PorCapa = { escuchar: 0, turnos: 0, entender: 0, hablar: 0, sin_capa: 0 };
  for (const caso of casos) {
    if (caso.estado !== "no-cumple") continue;
    const primera = caso.llamadas.filter(l => l.objetivo === "no-cumplio")
      .sort((a, b) => a.repeticion - b.repeticion)[0];
    total[primera?.capa ?? "sin_capa"]++;
  }
  return total;
}
