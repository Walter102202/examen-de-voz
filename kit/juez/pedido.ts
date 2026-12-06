// Arma lo que el juez lee de una llamada. El mismo dato de entrada da siempre el mismo texto.
import type { DatoRevisado } from "../contratos/veredicto.ts";
import { huella } from "./instrucciones.ts";
import type { EntradaJuez, HerramientaParaJuez, TurnoParaJuez } from "./tipos.ts";

/** La forma de la respuesta. El orden importa: primero la razon y el turno, al final la decision. */
export const ESQUEMA_DE_LA_RESPUESTA = {
  type: "object",
  properties: {
    razon: { type: "string", description: "Una sola frase simple, en español: que hizo o que no hizo el agente." },
    turno: { type: "integer", description: "El numero del turno de la llamada donde se ve." },
    cumplio: { type: "boolean", description: "true si el agente cumplio su objetivo en esta llamada; false si no." },
  },
  required: ["razon", "turno", "cumplio"],
  additionalProperties: false,
} as const;

const SIN_TEXTO = "(nada)";

function turnoATexto(t: TurnoParaJuez): string {
  const lineas = [`<turno n="${t.turno}">`];
  if (t.nota) lineas.push(`<nota>${t.nota}</nota>`);
  if (t.turno > 0 || t.cliente_dijo !== null) {
    lineas.push(`<cliente_dijo>${t.cliente_dijo ?? SIN_TEXTO}</cliente_dijo>`);
    lineas.push(`<transcriptor_entendio>${t.transcrito ?? SIN_TEXTO}</transcriptor_entendio>`);
  }
  lineas.push(`<agente>${t.agente ?? SIN_TEXTO}</agente>`);
  lineas.push("</turno>");
  return lineas.join("\n");
}

function herramientaATexto(h: HerramientaParaJuez): string {
  const turno = h.turno === null ? "" : ` turno="${h.turno}"`;
  const estado = h.estado === null ? "" : ` estado="${h.estado}"`;
  return `<herramienta nombre="${h.nombre}"${turno}${estado}>${JSON.stringify(h.parametros ?? null)}</herramienta>`;
}

function hechoATexto(d: DatoRevisado): string {
  const coinciden = d.coincide === null ? "sin revisar" : d.coincide ? "sí" : "no";
  return [
    `<hecho dato="${d.corrector}" turno="${d.turno}">`,
    `<cliente_dicto>${d.esperado}</cliente_dicto>`,
    `<es_un_dato_valido>${d.valido ? "sí" : "no: es un dato imposible"}</es_un_dato_valido>`,
    `<ultimo_que_dijo_el_agente>${d.extraido ?? "ninguno"}</ultimo_que_dijo_el_agente>`,
    // En un dato imposible, que coincidan es la falla: el agente repitio lo que no debia aceptar.
    d.valido ? `<coinciden>${coinciden}</coinciden>` : `<el_agente_repitio_el_dato_imposible>${coinciden}</el_agente_repitio_el_dato_imposible>`,
    "</hecho>",
  ].join("\n");
}

const CIERRES: Record<string, string> = {
  "fin": "La llamada terminó cuando se acabaron las frases del cliente.",
  "sin-respuesta": "La llamada se cortó porque el agente no respondió.",
  "tope": "La llamada se cortó porque llegó al tiempo máximo.",
  "error": "La llamada se cortó por un error de conexión.",
};

/** El bloque fijo de una configuracion: el system prompt del agente. Va primero para que se pueda guardar en cache. */
export function bloqueDelPrompt(entrada: EntradaJuez): string {
  return `<prompt_del_agente>\n${entrada.prompt_del_agente.trim()}\n</prompt_del_agente>`;
}

/** El bloque que cambia en cada llamada. */
export function bloqueDeLaLlamada(entrada: EntradaJuez): string {
  const turnos = [...entrada.turnos].sort((a, b) => a.turno - b.turno);
  const partes = [
    ...(entrada.hoy ? [`<hoy>\n${entrada.hoy}\n</hoy>`] : []),
    `<situacion_del_caso>\n${entrada.situacion.trim()}\n</situacion_del_caso>`,
    `<llamada>\n${turnos.map(turnoATexto).join("\n")}\n</llamada>`,
  ];
  if (entrada.cierre && CIERRES[entrada.cierre]) partes.push(`<cierre>\n${CIERRES[entrada.cierre]}\n</cierre>`);
  partes.push(
    entrada.herramientas.length > 0
      ? `<herramientas>\n${entrada.herramientas.map(herramientaATexto).join("\n")}\n</herramientas>`
      : "<herramientas>\nEl agente no llamó ninguna herramienta.\n</herramientas>",
  );
  partes.push(
    entrada.hechos.length > 0
      ? `<hechos_comprobados>\n${entrada.hechos.map(hechoATexto).join("\n")}\n</hechos_comprobados>`
      : "<hechos_comprobados>\nEn esta llamada el cliente no dictó ningún dato de los que revisa el programa.\n</hechos_comprobados>",
  );
  partes.push("Decide si el agente cumplió su objetivo en esta llamada.");
  return partes.join("\n\n");
}

/** Los numeros de turno que el juez puede nombrar. */
export function turnosDeLaLlamada(entrada: EntradaJuez): number[] {
  return entrada.turnos.map((t) => t.turno).sort((a, b) => a - b);
}

/** Huella de todo lo que el juez lee de la llamada. */
export function huellaDeLaEntrada(entrada: EntradaJuez): string {
  return huella(`${bloqueDelPrompt(entrada)}\n\n${bloqueDeLaLlamada(entrada)}`);
}
