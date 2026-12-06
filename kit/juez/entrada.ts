// Arma lo que el juez lee de una llamada real: la traza, su caso, el system prompt del agente y lo que
// el codigo ya reviso de los datos dictados. Lee la conversacion, no lo que el agente guarda por dentro.
import type { Caso } from "../contratos/caso.ts";
import type { Traza, TurnoDeTraza } from "../contratos/traza.ts";
import type { DatoRevisado } from "../contratos/veredicto.ts";
import type { EntradaJuez, HerramientaParaJuez, TurnoParaJuez } from "./tipos.ts";

export const NOTA_REPETIR = "Segundo intento: el cliente repite el dato.";
export const NOTA_CORREGIR = "Segundo intento: el cliente dice que no y dicta el dato de nuevo.";

/** Lo que el cliente dijo de verdad en un turno de la traza: el texto del caso que corresponde al audio enviado. */
export function loQueDijoElCliente(caso: Caso, t: TurnoDeTraza): string | null {
  const delCaso = caso.turnos[(t.turno_del_caso ?? t.turno) - 1];
  if (!delCaso) return null;
  if (t.variante === "repetir") return delCaso.si_pide_repetir?.texto ?? delCaso.texto;
  if (t.variante === "corregir") return delCaso.si_anota_mal?.texto ?? delCaso.texto;
  return delCaso.texto;
}

/** El turno en que paso un evento: el que trae el evento o, si no lo trae, el ultimo turno que ya habia empezado. */
function turnoEn(traza: Traza, t_ms: number, turno: number | undefined): number | null {
  if (turno !== undefined) return turno;
  let visto: number | null = traza.saludo ? 0 : null;
  for (const t of traza.turnos) if (t.envio_inicio_t_ms <= t_ms) visto = t.turno;
  return visto;
}

function herramientasParaJuez(traza: Traza): HerramientaParaJuez[] {
  return traza.eventos.flatMap((e) =>
    e.herramienta
      ? [{ nombre: e.herramienta.nombre, parametros: e.herramienta.parametros ?? null, estado: e.herramienta.estado ?? null, turno: turnoEn(traza, e.t_ms, e.turno) }]
      : [],
  );
}

export type PiezasDeLaEntrada = {
  traza: Traza;
  caso: Caso;
  /** El system prompt del agente, sin la cabecera del archivo: `leerPrompt(...).prompt`. */
  prompt_del_agente: string;
  /** El hoy del pack. */
  hoy?: string;
  /** Lo que el codigo reviso de cada dato dictado: `veredictoDeLaLlamada(...).datos`. */
  datos: DatoRevisado[];
};

/**
 * La entrada del juez para una llamada. Los turnos van numerados como en la traza: 0 es el saludo, que
 * entra solo si el agente hablo primero, y desde 1 van los turnos del cliente en el orden en que se enviaron.
 */
export function entradaDelJuez(p: PiezasDeLaEntrada): EntradaJuez {
  const { traza, caso } = p;
  if (traza.caso !== caso.id) throw new Error(`La traza es del caso «${traza.caso}» y se pidio la entrada del juez con el caso «${caso.id}».`);
  const turnos: TurnoParaJuez[] = [];
  if (traza.saludo !== null) turnos.push({ turno: 0, cliente_dijo: null, transcrito: null, agente: traza.saludo.texto });
  for (const t of traza.turnos) {
    const turno: TurnoParaJuez = { turno: t.turno, cliente_dijo: loQueDijoElCliente(caso, t), transcrito: t.transcrito, agente: t.respuesta };
    if (t.variante === "repetir") turno.nota = NOTA_REPETIR;
    if (t.variante === "corregir") turno.nota = NOTA_CORREGIR;
    turnos.push(turno);
  }
  const entrada: EntradaJuez = {
    caso: traza.caso,
    configuracion: traza.configuracion,
    repeticion: traza.repeticion,
    prompt_del_agente: p.prompt_del_agente,
    situacion: caso.situacion,
    turnos,
    herramientas: herramientasParaJuez(traza),
    hechos: p.datos,
    cierre: traza.cierre.motivo,
  };
  if (p.hoy) entrada.hoy = p.hoy;
  return entrada;
}
