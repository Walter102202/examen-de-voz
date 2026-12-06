import type { ResultadoDeCaso, ResultadoDeMomento } from "../contratos/resultados.ts";
import { juzgado } from "./tres-de-tres.ts";
import { capas } from "./capas.ts";

export function momentos(casos: readonly ResultadoDeCaso[], nombres: Readonly<Record<string, string>>): ResultadoDeMomento[] {
  const grupos = new Map<string, ResultadoDeCaso[]>();
  for (const caso of casos) {
    if (!grupos.has(caso.momento)) grupos.set(caso.momento, []);
    grupos.get(caso.momento)!.push(caso);
  }
  return Array.from(grupos, ([momento, grupo]) => {
    const aplica = grupo.some(c => c.a_la_primera !== null);
    const respuestas = { bien: 0, repitio: 0, mal: 0 };
    for (const c of grupo) {
      for (const l of c.llamadas) {
        if (l.primera_respuesta !== null) respuestas[l.primera_respuesta]++;
      }
    }
    return {
      momento,
      nombre: nombres[momento] ?? momento,
      casos: grupo.length,
      rendidos: grupo.filter(c => c.estado !== "sin-rendir").length,
      cumplidos: grupo.some(c => juzgado(c.estado)) ? grupo.filter(c => c.estado === "cumple").length : null,
      a_la_primera: aplica ? grupo.filter(c => c.a_la_primera === true).length : null,
      al_final: aplica ? grupo.filter(c => c.al_final === true).length : null,
      primera_respuesta: aplica ? respuestas : null,
      capas: capas(grupo),
    };
  });
}
