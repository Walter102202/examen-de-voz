// Una configuracion: el mismo agente con una sola cosa cambiada frente a su referencia.
// Son 14: siete con el prompt simple y siete con el detallado.
import { buscarIdentificadores, esEntero, esObjeto, esTexto, esUno, revisor } from "./comun.ts";

export const PROMPTS = ["simple", "detallado"] as const;
export type Prompt = (typeof PROMPTS)[number];

export const MODELOS = ["haiku", "sonnet", "inkling", "mistral"] as const;
export type Modelo = (typeof MODELOS)[number];

export const RITMOS_DE_TURNO = ["apurado", "normal", "paciente"] as const;
export type RitmoDeTurno = (typeof RITMOS_DE_TURNO)[number];

export const ALOJAMIENTOS = ["directo", "proxy"] as const;
export type Alojamiento = (typeof ALOJAMIENTOS)[number];

export const CAMBIOS = ["nada", "turno", "alojamiento", "modelo"] as const;
export type Cambio = (typeof CAMBIOS)[number];

export type Configuracion = {
  /** "simple-1-base", "detallado-5-sonnet"… */
  id: string;
  /** Del 1 al 7, dentro de su prompt. */
  numero: number;
  nombre: string;
  prompt: Prompt;
  /** Ruta al system prompt, relativa a la raiz: "configuraciones/prompts/simple.md". El juez lo lee de aqui. */
  archivo_del_prompt: string;
  modelo: Modelo;
  turno: RitmoDeTurno;
  alojamiento: Alojamiento;
  /** La unica cosa que cambia frente a la referencia. */
  cambia: Cambio;
  /** El id de la configuracion contra la que se compara. null en la base. */
  referencia: string | null;
  /** La clave con que se busca el agente en configuraciones/agentes.local.json. Nunca el identificador. */
  agente: string;
};

/** Devuelve los errores de la configuracion. Una lista vacia quiere decir que cumple el formato. */
export function validarConfiguracion(x: unknown): string[] {
  const r = revisor();
  if (!esObjeto(x)) return ["la configuracion no es un objeto"];
  r.exigir(esTexto(x.id), "id: falta");
  r.exigir(esEntero(x.numero) && (x.numero as number) >= 1 && (x.numero as number) <= 7, "numero: del 1 al 7");
  r.exigir(esTexto(x.nombre), "nombre: falta");
  r.exigir(esUno(x.prompt, PROMPTS), `prompt: uno de ${PROMPTS.join(", ")}`);
  r.exigir(esTexto(x.archivo_del_prompt), "archivo_del_prompt: falta");
  r.exigir(esUno(x.modelo, MODELOS), `modelo: uno de ${MODELOS.join(", ")}`);
  r.exigir(esUno(x.turno, RITMOS_DE_TURNO), `turno: uno de ${RITMOS_DE_TURNO.join(", ")}`);
  r.exigir(esUno(x.alojamiento, ALOJAMIENTOS), `alojamiento: uno de ${ALOJAMIENTOS.join(", ")}`);
  r.exigir(esUno(x.cambia, CAMBIOS), `cambia: uno de ${CAMBIOS.join(", ")}`);
  r.exigir(x.referencia === null || esTexto(x.referencia), "referencia: el id de otra configuracion o null");
  r.exigir((x.cambia === "nada") === (x.referencia === null), "referencia: solo la base no cambia nada y no tiene referencia");
  r.exigir(esTexto(x.agente), "agente: falta la clave para buscar el agente");
  for (const ruta of buscarIdentificadores(x)) r.errores.push(`${ruta}: trae un identificador de agente o de conversacion`);
  return r.errores;
}
