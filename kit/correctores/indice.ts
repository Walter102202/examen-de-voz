// La lista de correctores, completa desde la ola 0. Lo cambia solo quien orquesta.
// Quien necesite un corrector lo pide aqui por su id; nadie importa rut.ts o monto.ts directamente,
// salvo sus propias pruebas.
import { probarEjemplos, validarCorrector } from "../contratos/corrector.ts";
import type { Corrector } from "../contratos/corrector.ts";
import { correo } from "./correo.ts";
import { fecha } from "./fecha.ts";
import { hora } from "./hora.ts";
import { monto } from "./monto.ts";
import { nombre } from "./nombre.ts";
import { rut } from "./rut.ts";
import { telefono } from "./telefono.ts";

/** Los correctores de los datos que el cliente dicta. El saludo va aparte, en saludo.ts. */
export const correctores: Record<string, Corrector> = { rut, monto, fecha, hora, telefono, nombre, correo };

/** El corrector de ese id. Falla si no existe: un caso no puede pedir un corrector que el kit no trae. */
export function correctorDe(id: string): Corrector {
  const c = correctores[id];
  if (!c) throw new Error(`No existe el corrector «${id}». Los que hay: ${Object.keys(correctores).join(", ")}.`);
  return c;
}

/** Los correctores que todavia son solo la firma. Sus datos salen «sin evaluar». */
export function correctoresPendientes(): string[] {
  return Object.values(correctores).filter((c) => c.pendiente === true).map((c) => c.id);
}

/**
 * El control de los correctores: la forma de cada uno y, en los que ya estan implementados, sus ejemplos.
 * Devuelve los problemas. Una lista vacia quiere decir que todos cargan. Si no, la corrida se anula.
 */
export function revisarCorrectores(): string[] {
  const problemas: string[] = [];
  for (const [id, c] of Object.entries(correctores)) {
    if (c.id !== id) problemas.push(`${id}: su id dice «${c.id}»`);
    for (const e of validarCorrector(c)) problemas.push(`${id}: ${e}`);
    if (c.pendiente !== true) {
      for (const nombreDelEjemplo of probarEjemplos(c)) problemas.push(`ejemplo que no da lo que declara: ${nombreDelEjemplo}`);
    }
  }
  return problemas;
}
