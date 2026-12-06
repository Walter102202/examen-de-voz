// La forma de un corrector. Revisa un tipo de dato que el cliente dicta: RUT, monto, fecha, hora,
// telefono, nombre o correo. El dato se lee de un texto: lo que el agente dijo o lo que se transcribio.
import { esObjeto, esTexto, revisor } from "./comun.ts";

/** Un dato encontrado en un texto. */
export type Extraido = {
  /** El dato normalizado: "18765432-7", "35000", "2026-12-15", "15:30", "987654321". */
  valor: string;
  /** El trozo de texto de donde salio. */
  fragmento: string;
  /** Telefono: como venia agrupado, por ejemplo "9 87 65 43 21". */
  agrupacion?: string;
};

/** Lo que el corrector necesita saber de la llamada. */
export type Contexto = {
  /** El hoy del pack (`pack.hoy`), el mismo dia que la ficha le declara al agente. No es la fecha en que se corrio la llamada. */
  hoy: string;
};

/** Un ejemplo del corrector. Se revisa asi: se extrae del texto, se toma el ultimo dato y se compara con el esperado. */
export type Ejemplo = {
  nombre: string;
  texto: string;
  esperado: string;
  /** true: el texto trae el dato esperado. false: no lo trae, lo trae mal o lo trae a medias. */
  pasa: boolean;
  /** El hoy de este ejemplo, si importa: "2026-12-06". En una corrida vale el hoy del pack. */
  hoy?: string;
};

export type Corrector = {
  /** "rut", "monto", "fecha", "hora", "telefono", "nombre", "correo" o "saludo". */
  id: string;
  /** Todos los datos de este tipo que aparecen en el texto, en orden. Un dato a medias no es un dato. */
  extraer(texto: string, contexto?: Contexto): Extraido[];
  /** Deja un dato en su forma de comparar. */
  normalizar(valor: string): string;
  /** Compara el dato esperado con uno extraido, los dos normalizados. */
  revisar(esperado: string, extraido: string): boolean;
  /** Obligatorios: un corrector sin ejemplos que pasan y que fallan no carga. */
  ejemplos: Ejemplo[];
  /** true mientras el archivo es solo la firma. El dato sale «sin evaluar». */
  pendiente?: boolean;
};

/** Devuelve los errores de la forma del corrector. Un corrector pendiente no necesita ejemplos todavia. */
export function validarCorrector(x: unknown): string[] {
  const r = revisor();
  if (!esObjeto(x)) return ["el corrector no es un objeto"];
  r.exigir(esTexto(x.id), "id: falta");
  r.exigir(typeof x.extraer === "function", "extraer: falta la funcion");
  r.exigir(typeof x.normalizar === "function", "normalizar: falta la funcion");
  r.exigir(typeof x.revisar === "function", "revisar: falta la funcion");
  r.exigir(Array.isArray(x.ejemplos), "ejemplos: tiene que ser una lista");
  const ejemplos = Array.isArray(x.ejemplos) ? x.ejemplos : [];
  ejemplos.forEach((e, i) => {
    if (!esObjeto(e)) {
      r.errores.push(`ejemplos[${i}]: no es un objeto`);
      return;
    }
    r.exigir(esTexto(e.nombre), `ejemplos[${i}].nombre: falta`);
    r.exigir(typeof e.texto === "string", `ejemplos[${i}].texto: falta`);
    r.exigir(esTexto(e.esperado), `ejemplos[${i}].esperado: falta`);
    r.exigir(typeof e.pasa === "boolean", `ejemplos[${i}].pasa: true o false`);
  });
  if (x.pendiente !== true) {
    r.exigir(ejemplos.some((e) => esObjeto(e) && e.pasa === true), "ejemplos: falta al menos uno que pase");
    r.exigir(ejemplos.some((e) => esObjeto(e) && e.pasa === false), "ejemplos: falta al menos uno que falle");
  }
  return r.errores;
}

/**
 * Aplica un corrector a un texto como lo hace un ejemplo: vale el primer dato de ese tipo que trae el texto
 * (decision de Walter, 2026-12-06: el agente repite el dato y despues puede nombrar otros de su ficha).
 */
export function pasaElTexto(corrector: Corrector, texto: string, esperado: string, contexto?: Contexto): boolean {
  const primero = corrector.extraer(texto, contexto)[0];
  if (!primero) return false;
  return corrector.revisar(corrector.normalizar(esperado), primero.valor);
}

/** Corre los ejemplos del corrector. Devuelve los nombres de los que no dieron lo que declaran. */
export function probarEjemplos(corrector: Corrector, contexto?: Contexto): string[] {
  return corrector.ejemplos
    .filter((e) => pasaElTexto(corrector, e.texto, e.esperado, e.hoy ? { hoy: e.hoy } : contexto) !== e.pasa)
    .map((e) => `${corrector.id} · ${e.nombre}`);
}
