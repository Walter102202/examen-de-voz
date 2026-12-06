// El saludo se mide en todas las llamadas: el agente abre la llamada, se presenta con el nombre de su
// ficha y no habla encima del cliente. No es un dato dictado: por eso no tiene la forma de un corrector.
import type { Traza } from "../contratos/traza.ts";
import type { EstadoDePaso } from "../contratos/veredicto.ts";

export type SaludoEsperado = {
  /** El nombre con que el agente se presenta, segun la ficha del pack. Se compara sin tildes ni mayusculas. */
  nombre: string;
};

export type RevisionDelSaludo = { estado: EstadoDePaso; motivo: string | null };

/**
 * Revisa el saludo de una llamada.
 *   paso         el agente hablo primero, dijo el nombre de la ficha y no hablo encima del cliente.
 *   no-paso      con el motivo en una frase simple: «no se presento», «hablo encima del cliente»…
 *   sin-evaluar  la traza no trae saludo (las llamadas grabadas de los informes: el cliente hablaba primero).
 */
function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function revisarSaludo(traza: Traza, esperado: SaludoEsperado): RevisionDelSaludo {
  const saludo = traza.saludo;
  const texto = normalizar(saludo?.texto ?? "");
  // Las llamadas grabadas de los informes no traen saludo: ahí habló primero el cliente, y no se evalúa.
  // En una llamada del arnés (real o falsa) el agente tiene que hablar primero: si no lo hace, no pasa.
  if (!saludo || !texto) {
    return traza.origen === "grabada"
      ? { estado: "sin-evaluar", motivo: "la traza no trae saludo" }
      : { estado: "no-paso", motivo: "no saludo" };
  }

  const ficha = normalizar(esperado.nombre);
  if (!ficha || !` ${texto} `.includes(` ${ficha} `)) {
    return { estado: "no-paso", motivo: "no se presento con el nombre de la ficha" };
  }
  // Los tiempos ya medidos vienen de la traza; no volvemos a medir el audio.
  const primero = traza.turnos[0]?.envio_inicio_t_ms;
  if (primero !== undefined) {
    if (saludo.t_ms !== null && saludo.t_ms >= primero) {
      return { estado: "no-paso", motivo: "no hablo primero" };
    }
    if (saludo.fin_reproduccion_t_ms !== null && saludo.fin_reproduccion_t_ms > primero) {
      return { estado: "no-paso", motivo: "hablo encima del cliente" };
    }
  }
  return { estado: "paso", motivo: null };
}

/** true mientras este archivo es solo la firma. C2c lo cambia a false al implementarlo. */
export const saludoPendiente = false;

/** Ejemplos: el texto del saludo, el nombre de la ficha y si se presento con ese nombre. */
export const ejemplosDeSaludo: { nombre: string; texto: string | null; ficha: string; se_presenta: boolean }[] = [
  { nombre: "se presenta", texto: "Hola, habla con Sofía, de su compañía de internet. ¿En qué le puedo ayudar?", ficha: "Sofía", se_presenta: true },
  { nombre: "sin tilde", texto: "Buenas tardes, soy Sofia, su asistente. ¿En qué le ayudo?", ficha: "Sofía", se_presenta: true },
  { nombre: "no dice su nombre", texto: "Hola, ¿en qué le puedo ayudar?", ficha: "Sofía", se_presenta: false },
  { nombre: "otro nombre", texto: "Hola, habla con Camila. ¿En qué le ayudo?", ficha: "Sofía", se_presenta: false },
  { nombre: "no saluda", texto: null, ficha: "Sofía", se_presenta: false },
];
