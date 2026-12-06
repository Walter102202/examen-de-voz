// Suma los tokens que gasto el juez, como los informa la API en cada juicio (`uso`). Sirve para ver cuanto
// costo una corrida y si la cache funciono: en una corrida sana, casi toda la entrada sale de la cache.

export type SumaDeTokens = {
  /** Cuantos juicios traian su uso. */
  juicios: number;
  /** Entrada que no salio de la cache (precio completo). */
  entrada: number;
  /** Entrada escrita en la cache (un poco mas cara, una vez). */
  cache_escritos: number;
  /** Entrada leida de la cache (mucho mas barata). */
  cache_leidos: number;
  salida: number;
};

/** Suma el uso de varios juicios. null si ninguno lo trae: el juez falso no gasta tokens. */
export function sumarTokens(usos: Iterable<Record<string, number> | undefined>): SumaDeTokens | null {
  let suma: SumaDeTokens | null = null;
  for (const u of usos) {
    if (!u) continue;
    suma ??= { juicios: 0, entrada: 0, cache_escritos: 0, cache_leidos: 0, salida: 0 };
    suma.juicios++;
    suma.entrada += u.input_tokens ?? 0;
    suma.cache_escritos += u.cache_creation_input_tokens ?? 0;
    suma.cache_leidos += u.cache_read_input_tokens ?? 0;
    suma.salida += u.output_tokens ?? 0;
  }
  return suma;
}

/** Junta dos sumas, por ejemplo la del control y la de la corrida. null si las dos son null. */
export function juntarTokens(a: SumaDeTokens | null, b: SumaDeTokens | null): SumaDeTokens | null {
  if (!a || !b) return a ?? b;
  return {
    juicios: a.juicios + b.juicios,
    entrada: a.entrada + b.entrada,
    cache_escritos: a.cache_escritos + b.cache_escritos,
    cache_leidos: a.cache_leidos + b.cache_leidos,
    salida: a.salida + b.salida,
  };
}

/** La suma en una linea, para la consola. */
export function lineaDeTokens(s: SumaDeTokens): string {
  return `Tokens del juez en ${s.juicios} juicio(s): entrada sin caché ${s.entrada}, escritos en caché ${s.cache_escritos}, leídos de caché ${s.cache_leidos}, salida ${s.salida}.`;
}
