import { ETIQUETAS, etiquetaDe } from "../contratos/resultados.ts";
import type { Margen, Puntaje, ResultadoDeCaso } from "../contratos/resultados.ts";
import { juzgado } from "./tres-de-tres.ts";

const REMUESTREOS = 2000;

// Generador congruencial de 32 bits; su estado vive solo en este calculo.
function generador(): () => number {
  let semilla = 20261206;
  return () => {
    semilla = (Math.imul(1664525, semilla) + 1013904223) >>> 0;
    return semilla / 4294967296;
  };
}

export function margen(casos: readonly Pick<ResultadoDeCaso, "frase" | "estado">[], valor: number): Margen {
  const grupos = new Map<string, { total: number; cumplen: number }>();
  for (const caso of casos) {
    if (!juzgado(caso.estado)) continue;
    if (!grupos.has(caso.frase)) grupos.set(caso.frase, { total: 0, cumplen: 0 });
    const g = grupos.get(caso.frase)!;
    g.total++;
    if (caso.estado === "cumple") g.cumplen++;
  }
  const frases = [...grupos.values()];
  if (!frases.length) throw new Error("No hay casos juzgados para calcular el margen");
  const azar = generador();
  const muestras: number[] = [];
  for (let i = 0; i < REMUESTREOS; i++) {
    let total = 0, cumplen = 0;
    for (let j = 0; j < frases.length; j++) {
      const g = frases[Math.floor(azar() * frases.length)];
      total += g.total;
      cumplen += g.cumplen;
    }
    muestras.push(100 * cumplen / total);
  }
  muestras.sort((a, b) => a - b);
  return {
    desde: Math.min(valor, Math.round(muestras[Math.ceil(REMUESTREOS * 0.025) - 1])),
    hasta: Math.max(valor, Math.round(muestras[Math.ceil(REMUESTREOS * 0.975) - 1])),
  };
}

export function avisoDeMargen(intervalo: Margen | null): Pick<Puntaje, "cruza_corte" | "aviso"> {
  if (!intervalo || etiquetaDe(intervalo.desde).clave === etiquetaDe(intervalo.hasta).clave) {
    return { cruza_corte: false, aviso: null };
  }
  const cortes = ETIQUETAS.filter(e => e.desde > intervalo.desde && e.desde <= intervalo.hasta)
    .map(e => e.desde).sort((a, b) => a - b);
  const texto = cortes.length === 1 ? "el corte de " + cortes[0] : "los cortes de " + cortes.join(", ");
  return { cruza_corte: true, aviso: `Su margen, entre ${intervalo.desde} y ${intervalo.hasta}, cruza ${texto}.` };
}
