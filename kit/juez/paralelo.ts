// Corre una tarea por elemento, con un tope de tareas a la vez. Devuelve los resultados en el orden de entrada.
export async function enParalelo<T, R>(elementos: readonly T[], tope: number, tarea: (elemento: T, indice: number) => Promise<R>): Promise<R[]> {
  const resultados: R[] = new Array(elementos.length);
  let siguiente = 0;
  const trabajador = async (): Promise<void> => {
    while (siguiente < elementos.length) {
      const i = siguiente++;
      resultados[i] = await tarea(elementos[i], i);
    }
  };
  const cuantos = Math.max(1, Math.min(Math.floor(tope) || 1, elementos.length));
  await Promise.all(Array.from({ length: cuantos }, trabajador));
  return resultados;
}

/**
 * Como enParalelo, pero calienta la cache de la API antes de abrir el paralelo. El primer elemento corre
 * solo: escribe en cache lo que comparten todos (las instrucciones del juez). Despues corre uno de cada
 * grupo que falta (un grupo es un system prompt de agente), para que cada prompt se escriba una sola vez.
 * Recien entonces corre el resto, `tope` a la vez, leyendo de la cache. Sin esto, las primeras `tope`
 * tareas escriben la misma cache cada una. Devuelve los resultados en el orden de entrada.
 */
export async function enParaleloConCache<T, R>(
  elementos: readonly T[],
  tope: number,
  grupo: (elemento: T) => string,
  tarea: (elemento: T, indice: number) => Promise<R>,
): Promise<R[]> {
  const resultados: R[] = new Array(elementos.length);
  if (elementos.length === 0) return resultados;
  resultados[0] = await tarea(elementos[0], 0);
  const vistos = new Set([grupo(elementos[0])]);
  const primerosDeGrupo: number[] = [];
  const resto: number[] = [];
  for (let i = 1; i < elementos.length; i++) {
    const g = grupo(elementos[i]);
    if (vistos.has(g)) resto.push(i);
    else {
      vistos.add(g);
      primerosDeGrupo.push(i);
    }
  }
  for (const tanda of [primerosDeGrupo, resto]) {
    const hechos = await enParalelo(tanda, tope, (i) => tarea(elementos[i], i));
    tanda.forEach((i, k) => (resultados[i] = hechos[k]));
  }
  return resultados;
}
