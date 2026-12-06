// El pack: el examen de un equipo. Este formato es el de su archivo `pack.yaml`.
// Los cortes de las etiquetas no van aqui: son los mismos para todos y estan en resultados.ts (ETIQUETAS).
import { esEntero, esObjeto, esTexto, revisor } from "./comun.ts";

/** Una fecha real con forma AAAA-MM-DD. */
function esFecha(x: unknown): boolean {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const fecha = new Date(x + "T00:00:00Z");
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === x;
}

export type MomentoDelPack = {
  /** La fila: "rut", "plata", "fecha", "telefono", "datos", "entregar", "resolver". Calza con `Caso.momento`. */
  id: string;
  /** El nombre que se muestra: "RUT", "Plata", "Resolver una duda". */
  nombre: string;
  /** Cuantos casos trae esta fila. La revision del pack lo compara con los casos que existen. */
  casos: number;
};

export type Pack = {
  /** "cl-base". */
  id: string;
  nombre: string;
  version: string;
  /** La linea que va bajo la etiqueta del puntaje: «en 100 casos de un turno, con voces sintéticas». */
  alcance: string;
  /** Cuantas veces se corre cada caso. Un caso puede traer su propio numero. */
  repeticiones: number;
  /**
   * El «hoy» fijo del examen, "2026-12-07": el mismo dia que la ficha le declara al agente.
   * Con el se resuelve «pasado mañana». No es la fecha en que se corrio la llamada.
   */
  hoy: string;
  /** Ruta a la ficha, relativa al pack. */
  ficha: string;
  /** Lo que se espera del saludo, que se mide en todas las llamadas. */
  saludo: {
    /** El nombre con que el agente se presenta. Calza con `SaludoEsperado.nombre`. */
    nombre: string;
  };
  momentos: MomentoDelPack[];
};

/**
 * Devuelve los errores del pack. Una lista vacia quiere decir que cumple el formato.
 * No exige que los momentos sumen 100: un pack propio puede tener otro tamaño. Eso lo revisa el control del pack.
 */
export function validarPack(x: unknown): string[] {
  const r = revisor();
  if (!esObjeto(x)) return ["el pack no es un objeto"];
  r.exigir(esTexto(x.id), "id: falta");
  r.exigir(esTexto(x.nombre), "nombre: falta");
  r.exigir(esTexto(x.version), 'version: falta; va entre comillas, como "0.1"');
  r.exigir(esTexto(x.alcance), "alcance: falta la linea de lo que se rinde");
  r.exigir(esEntero(x.repeticiones) && (x.repeticiones as number) >= 1, "repeticiones: entero de 1 o mas");
  r.exigir(esFecha(x.hoy), 'hoy: falta el dia del examen, con forma AAAA-MM-DD y entre comillas, como "2026-12-07"');
  r.exigir(esTexto(x.ficha), "ficha: falta la ruta a la ficha");
  r.exigir(esObjeto(x.saludo) && esTexto(x.saludo.nombre), "saludo.nombre: falta el nombre con que el agente se presenta");

  const momentos = Array.isArray(x.momentos) ? x.momentos : [];
  r.exigir(momentos.length > 0, "momentos: tiene que traer al menos uno");
  const vistos = new Set<string>();
  momentos.forEach((m, i) => {
    if (!esObjeto(m)) {
      r.errores.push(`momentos[${i}]: no es un objeto`);
      return;
    }
    r.exigir(esTexto(m.id), `momentos[${i}].id: falta`);
    r.exigir(esTexto(m.nombre), `momentos[${i}].nombre: falta`);
    r.exigir(esEntero(m.casos) && (m.casos as number) >= 1, `momentos[${i}].casos: entero de 1 o mas`);
    if (esTexto(m.id)) {
      r.exigir(!vistos.has(m.id), `momentos[${i}].id: «${m.id}» esta repetido`);
      vistos.add(m.id);
    }
  });
  return r.errores;
}
