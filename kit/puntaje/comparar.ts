import type { FrenteAReferencia, Resultados, VeredictoDeComparacion } from "../contratos/resultados.ts";
import { juzgado } from "./tres-de-tres.ts";

// P bilateral exacta de Binomial(n, 1/2). Se acumula en logaritmos para evitar
// el subdesborde de 2^-n cuando hay muchas discordancias.
export function veredictoBinomial(soloEsta: number, soloReferencia: number): VeredictoDeComparacion {
  const n = soloEsta + soloReferencia;
  if (soloEsta === soloReferencia) return "empate";
  const k = Math.min(soloEsta, soloReferencia);
  let logTermino = -n * Math.LN2;
  let logSuma = logTermino;
  for (let i = 1; i <= k; i++) {
    logTermino += Math.log(n - i + 1) - Math.log(i);
    logSuma = logTermino + Math.log1p(Math.exp(logSuma - logTermino));
  }
  if (Math.LN2 + logSuma > Math.log(0.05)) return "empate";
  return soloEsta > soloReferencia ? "mejor" : "peor";
}

export function comparar(esta: Resultados, referencia?: Resultados | null): FrenteAReferencia | null {
  if (!referencia || esta.configuracion.referencia !== referencia.configuracion.id ||
      esta.puntaje.valor === null || referencia.puntaje.valor === null) return null;
  const otros = new Map(referencia.casos.map(c => [c.id, c]));
  let solo_esta = 0, solo_referencia = 0;
  for (const c of esta.casos) {
    const otro = otros.get(c.id);
    if (!otro || !juzgado(c.estado) || !juzgado(otro.estado)) continue;
    if (c.estado === "cumple" && otro.estado === "no-cumple") solo_esta++;
    if (c.estado === "no-cumple" && otro.estado === "cumple") solo_referencia++;
  }
  return {
    referencia: referencia.configuracion.id,
    veredicto: veredictoBinomial(solo_esta, solo_referencia),
    solo_esta, solo_referencia,
    diferencia: esta.puntaje.valor - referencia.puntaje.valor,
  };
}
