// Una llamada: conecta con el agente, deja que salude, le habla con los audios del caso
// en el orden que elige una funcion de afuera y arma la traza.
//
// Reglas de espera (informe 18, 0 interrupciones en 5 llamadas):
//  1. El microfono no se detiene: un trozo de 100 ms cada 100 ms, con audio o con silencio.
//  2. El cliente habla solo cuando el agente termino de responder (llego su texto y su
//     audio) y ese audio termino de sonar, mas 0,7 s. Asi no le habla encima.
//  3. Cuelga cuando la ultima respuesta termino de sonar, mas 0,3 s.
//  4. Sin respuesta en 12 s, cuelga. La llamada tiene un tope de duracion.
//
// Que audio sigue lo decide `ElegirSiguiente` (kit/contratos/adaptador.ts), una vez por
// respuesta del agente, cuando esa respuesta termino de sonar. Despues del saludo se le
// pregunta con `turno: 0`.

import { performance } from "node:perf_hooks";
import type { Adaptador, Decision, ElegirSiguiente, EstadoDeLaLlamada, EventoDePlataforma } from "../contratos/adaptador.ts";
import type { Caso } from "../contratos/caso.ts";
import type { Configuracion } from "../contratos/configuracion.ts";
import { validarTraza } from "../contratos/traza.ts";
import type { Evento, MotivoDeCierre, Traza, VarianteDeTurno } from "../contratos/traza.ts";
import { FORMATO_CLIENTE, TROZO_MS, formatoDeAudio } from "./audio.ts";
import type { FormatoAudio } from "./audio.ts";
import { Microfono, audioDeLaDecision } from "./cliente.ts";
import { crearElegir, esGuion } from "./elegir.ts";
import type { AudioDelPack } from "./cliente.ts";
import { Reproduccion, SIN_RESPUESTA_MS, armarTurnos } from "./tiempos.ts";
import type { Envio } from "./tiempos.ts";

export type TiemposDeLlamada = {
  /** Cuanto espera el cliente, despues de que termina de sonar el agente, antes de hablar. */
  margen_turno_ms: number;
  /** Cuanto espera, despues de que termina de sonar el agente, antes de decidir y de colgar. */
  margen_corte_ms: number;
  /** Si el agente no habla en este tiempo desde que parte la llamada, habla el cliente. */
  espera_saludo_ms: number;
  /** Sin respuesta en este tiempo, cuelga. Cuenta desde que termina el audio del cliente o el ultimo del agente. */
  espera_max_ms: number;
  /** Si llega la voz del agente sin su texto, cuanto se espera el texto despues de que termina de sonar. */
  espera_texto_ms: number;
  /** Si la plataforma no anuncia la llamada en este tiempo, cuelga. */
  espera_inicio_ms: number;
  /** Duracion maxima de la llamada, desde que parte el microfono. */
  tope_ms: number;
  /** Cuantos audios puede enviar el cliente, como maximo. */
  max_envios: number;
};

/**
 * El tope de duracion de un guion, como la llamada del wifi: 180 s en total, no por turno
 * (decision de quien orquesta, 2026-12-06). Con nueve turnos deberia durar entre 90 y 135 s;
 * si alguna llega a 180, queda con cierre «tope» y se ve.
 */
export const TOPE_DE_UN_GUION_MS = 180_000;

/** Los tiempos del informe 18. En un caso, el tope crece con sus turnos; un guion tiene un tope fijo. */
export function tiemposPorDefecto(caso: Caso): TiemposDeLlamada {
  const turnos = Math.max(1, caso.turnos.length);
  return {
    margen_turno_ms: 700,
    margen_corte_ms: 300,
    espera_saludo_ms: SIN_RESPUESTA_MS,
    espera_max_ms: 12_000,
    espera_texto_ms: 1_500,
    espera_inicio_ms: 10_000,
    tope_ms: esGuion(caso) ? TOPE_DE_UN_GUION_MS : Math.max(60_000, 45_000 * turnos),
    max_envios: Math.max(12, 3 * turnos),
  };
}

export type OpcionesDeLlamada = {
  adaptador: Adaptador;
  configuracion: Configuracion;
  caso: Caso;
  /** Desde 1. */
  repeticion: number;
  /** Los audios del caso, cargados antes de llamar con `cargarAudios()` (cliente.ts). */
  audios: Map<string, AudioDelPack>;
  /** Quien elige el audio que sigue. Por defecto, `crearElegir(caso)` de elegir.ts: entiende las etiquetas `cuando` y el segundo intento. */
  elegir?: ElegirSiguiente;
  /** El hoy del pack (`pack.hoy`), para la funcion que elige por defecto. */
  hoy?: string;
  /** Solo para pruebas: la direccion del servidor falso. Con ella, la traza sale con `origen: "falso"`. */
  url?: string;
  tiempos?: Partial<TiemposDeLlamada>;
  /** Para seguir la llamada en pantalla. */
  avisar?: (mensaje: string) => void;
};

export type ResultadoDeLlamada = {
  traza: Traza;
  /** Lo que no cumple el formato de la traza. Vacio si esta bien. */
  errores: string[];
  /** La voz del agente tal como llego, en `formato`. */
  audio_agente: Buffer;
  formato: FormatoAudio;
};

/** La plataforma nunca anuncio la llamada: no hay nada que guardar y se puede intentar de nuevo. */
export class LlamadaNoPartio extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "LlamadaNoPartio";
  }
}

type Fase = "inicio" | "saludo" | "por-enviar" | "hablando" | "esperando" | "terminada";

type Pendiente = { turno: number; variante: VarianteDeTurno; ruta: string; audio: AudioDelPack };

const mensajeDe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

// Espera una promesa, pero no mas de `ms`. El temporizador se limpia: no deja el proceso abierto.
function esperarConTope(promesa: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolver) => {
    const tope = setTimeout(resolver, ms);
    promesa.finally(() => {
      clearTimeout(tope);
      resolver();
    });
  });
}

export async function llamar(o: OpcionesDeLlamada): Promise<ResultadoDeLlamada> {
  const { caso } = o;
  const tiempos: TiemposDeLlamada = { ...tiemposPorDefecto(caso), ...o.tiempos };
  const elegir = o.elegir ?? crearElegir(caso, { hoy: o.hoy });
  const etiqueta = `${caso.id}.${o.repeticion}`;

  const t0 = performance.now();
  const reloj = (): number => performance.now() - t0;
  const eventos: Evento[] = [];
  const anotar = (evento: Omit<Evento, "t_ms">, t: number = reloj()): void => {
    eventos.push({ t_ms: Math.round(t), ...evento });
  };

  const sesion = await o.adaptador.conectar({ configuracion: o.configuracion, url: o.url });
  anotar({ tipo: "abierto" });

  const envios: (Envio & { turno_del_caso: number })[] = [];
  const audioAgente: Buffer[] = [];
  const reproduccion = new Reproduccion();
  let formato: FormatoAudio = FORMATO_CLIENTE;
  let fase: Fase = "inicio";
  let inicioMic = 0;
  let finEnvio = 0;
  let turnoDelCaso = 0;
  let variante: VarianteDeTurno = "normal";
  let pendiente: Pendiente | null = null;
  let cierre: Traza["cierre"] = { motivo: "desconocido", t_ms: null };
  let avisarFin: () => void = () => {};
  const terminada = new Promise<void>((r) => {
    avisarFin = r;
  });

  const microfono = new Microfono((trozo) => sesion.enviarAudio(trozo), reloj, alTic);

  const esperaInicio = setTimeout(() => {
    if (fase === "inicio") colgar("error", "la plataforma no anuncio la llamada");
  }, tiempos.espera_inicio_ms);

  // Lo que respondio el agente desde `desde`. Si el transcriptor entrego algo, cuenta lo
  // que vino despues de la ultima transcripcion; si no, lo que vino despues de `sinTexto`
  // (el fin del audio del cliente), para no tomar como respuesta lo que el agente dijo
  // mientras el cliente todavia hablaba.
  function respuestaDesde(desde: number, sinTexto: number, ahora: number): { lista: boolean; huboAudio: boolean; texto: string } {
    const tramo = eventos.filter((e) => e.t_ms >= desde);
    let ultimo = -1;
    tramo.forEach((e, i) => {
      if (e.tipo === "user_transcript") ultimo = i;
    });
    const despues = ultimo >= 0 ? tramo.slice(ultimo + 1) : tramo.filter((e) => e.t_ms >= sinTexto);
    const huboAudio = despues.some((e) => e.tipo === "audio");
    const textos = despues
      .filter((e) => e.tipo === "agent_response" && typeof e.texto === "string")
      .map((e) => (e.texto as string).trim())
      .filter(Boolean);
    const pedidas = despues.filter((e) => e.tipo === "agent_tool_request").length;
    const respondidas = despues.filter((e) => e.tipo === "agent_tool_response").length;
    const conTexto = textos.length > 0 || (huboAudio && ahora >= reproduccion.fin + tiempos.espera_texto_ms);
    return { lista: huboAudio && conTexto && pedidas <= respondidas, huboAudio, texto: textos.join(" ") };
  }

  function decidir(respuesta: string): void {
    const estado: EstadoDeLaLlamada = {
      caso,
      turno: turnoDelCaso,
      variante,
      respuesta,
      respuestas: eventos.filter((e) => e.tipo === "agent_response" && typeof e.texto === "string").map((e) => e.texto as string),
    };
    let decision: Decision;
    try {
      decision = elegir(estado);
    } catch (error) {
      colgar("error", `la funcion que elige el audio fallo: ${mensajeDe(error)}`);
      return;
    }
    if (decision.accion === "colgar") {
      colgar("fin", decision.motivo);
      return;
    }
    if (envios.length >= tiempos.max_envios) {
      colgar("tope", `el cliente ya envio ${envios.length} audios`);
      return;
    }
    let ruta: string;
    try {
      ruta = audioDeLaDecision(caso, decision);
    } catch (error) {
      colgar("error", mensajeDe(error));
      return;
    }
    const audio = o.audios.get(ruta);
    if (!audio) {
      colgar("error", `el audio ${ruta} no se cargo antes de llamar`);
      return;
    }
    pendiente = { turno: decision.turno, variante: decision.variante, ruta, audio };
    fase = "por-enviar";
  }

  function hablar(p: Pendiente): void {
    fase = "hablando";
    microfono.hablar(
      p.audio.pcm,
      (t) => {
        const envio = {
          audio: p.ruta,
          variante: p.variante,
          turno_del_caso: p.turno,
          envio_inicio_t_ms: Math.round(t),
          dur_ms: p.audio.dur_ms,
          fin_voz_ms: p.audio.fin_voz_ms,
        };
        envios.push(envio);
        turnoDelCaso = p.turno;
        variante = p.variante;
        anotar(
          {
            tipo: "envio_inicio",
            detalle: { archivo: p.ruta, turno_del_caso: p.turno, variante: p.variante, dur_ms: p.audio.dur_ms, fin_voz_ms: p.audio.fin_voz_ms },
          },
          t,
        );
        o.avisar?.(`${etiqueta}: el cliente dice el turno ${p.turno}${p.variante === "normal" ? "" : ` (${p.variante})`}`);
      },
      (t) => {
        finEnvio = Math.round(t);
        anotar({ tipo: "envio_fin" }, t);
        fase = "esperando";
      },
    );
  }

  // Se llama despues de cada trozo del microfono: aqui se decide que sigue.
  function alTic(): void {
    if (fase === "terminada") return;
    const ahora = reloj();
    if (ahora - inicioMic >= tiempos.tope_ms) {
      colgar("tope", "la llamada llego a su duracion maxima");
      return;
    }
    const sonando = reproduccion.sonando(ahora);
    const callado = ahora - Math.max(fase === "saludo" ? inicioMic : finEnvio, reproduccion.fin);

    if (fase === "saludo") {
      const r = respuestaDesde(0, 0, ahora);
      if (r.lista) {
        if (!sonando && ahora >= reproduccion.fin + tiempos.margen_corte_ms) decidir(r.texto);
      } else if (!r.huboAudio && ahora - inicioMic >= tiempos.espera_saludo_ms) {
        o.avisar?.(`${etiqueta}: el agente no hablo primero`);
        decidir(r.texto);
      } else if (!sonando && callado >= tiempos.espera_max_ms) {
        decidir(r.texto);
      }
      return;
    }
    if (fase === "esperando") {
      const envio = envios[envios.length - 1];
      const r = respuestaDesde(envio.envio_inicio_t_ms, finEnvio, ahora);
      if (r.lista) {
        if (!sonando && ahora >= reproduccion.fin + tiempos.margen_corte_ms) decidir(r.texto);
      } else if (!sonando && callado >= tiempos.espera_max_ms) {
        colgar("sin-respuesta", `el agente no respondio al turno ${envios.length}`);
      }
      return;
    }
    if (fase === "por-enviar" && pendiente) {
      if (!sonando && ahora >= reproduccion.fin + tiempos.margen_turno_ms) {
        const p = pendiente;
        pendiente = null;
        hablar(p);
      }
    }
  }

  function colgar(motivo: MotivoDeCierre, razon: string): void {
    if (fase === "terminada") return;
    fase = "terminada";
    clearTimeout(esperaInicio);
    microfono.detener();
    const ahora = reloj();
    anotar({
      tipo: "cuelga",
      detalle: { motivo, razon, desde_fin_reproduccion_ms: reproduccion.fin ? Math.round(ahora - reproduccion.fin) : null },
    });
    cierre = { motivo, t_ms: Math.round(ahora) };
    o.avisar?.(`${etiqueta}: cuelga (${razon})`);
    sesion
      .cerrar()
      .catch(() => {})
      .finally(() => avisarFin());
  }

  // La plataforma corto antes que el cliente. Si el cliente ya habia dicho todos los
  // turnos del caso, la llamada termino; si no, no se sabe por que corto.
  function cortoLaPlataforma(t: number): void {
    if (fase === "terminada") return;
    fase = "terminada";
    clearTimeout(esperaInicio);
    microfono.detener();
    const dijoTodo = caso.turnos.every((_, i) => envios.some((e) => e.turno_del_caso === i + 1));
    cierre = { motivo: dijoTodo ? "fin" : "desconocido", t_ms: Math.round(t) };
    o.avisar?.(`${etiqueta}: la plataforma corto la llamada`);
    avisarFin();
  }

  function recibir(e: EventoDePlataforma): void {
    const t = reloj();
    const { bytes, ...evento } = e;
    if (evento.tipo === "metadata") {
      const anunciado = formatoDeAudio(String(evento.detalle?.agent_output_audio_format ?? ""));
      if (anunciado) formato = anunciado;
      anotar(evento, t);
      if (fase === "inicio") {
        clearTimeout(esperaInicio);
        fase = "saludo";
        inicioMic = t;
        microfono.partir();
      }
      return;
    }
    if (evento.tipo === "audio") {
      const ms = evento.ms ?? (bytes ? bytes.length / formato.bytes_por_ms : 0);
      if (bytes) audioAgente.push(Buffer.from(bytes));
      const fin = reproduccion.llega(t, ms);
      anotar({ ...evento, ms: Math.round(ms), fin_reproduccion_t_ms: Math.round(fin) }, t);
      return;
    }
    if (evento.tipo === "interruption") reproduccion.corta(t);
    anotar(evento, t);
    if (evento.tipo === "cerrado") cortoLaPlataforma(t);
  }

  const lector = (async () => {
    try {
      for await (const e of sesion.eventos) recibir(e);
    } catch (error) {
      anotar({ tipo: "otro", detalle: { type: "error", mensaje: mensajeDe(error) } });
    }
    cortoLaPlataforma(reloj());
  })();

  await terminada;
  await esperarConTope(lector, 3_000);
  if (!eventos.some((e) => e.tipo === "cerrado")) anotar({ tipo: "cerrado", detalle: { nota: "la plataforma no confirmo el cierre" } });

  if (!eventos.some((e) => e.tipo === "metadata")) {
    const cerrado = eventos.find((e) => e.tipo === "cerrado")?.detalle;
    const porque = cerrado && (cerrado.code !== undefined || cerrado.reason) ? ` Cierre: ${String(cerrado.code ?? "")} ${String(cerrado.reason ?? "")}`.trimEnd() + "." : "";
    throw new LlamadaNoPartio(`${etiqueta}: la llamada no partio (la plataforma no la anuncio).${porque}`);
  }

  // Los eventos del arnes llevan la hora que les tocaba en el reloj del microfono, que
  // puede ir unos milisegundos antes que la de llegada: se ordenan al final.
  eventos.sort((a, b) => a.t_ms - b.t_ms);
  const inicios = envios.map((e) => e.envio_inicio_t_ms);
  for (const e of eventos) e.turno = inicios.filter((t) => t <= e.t_ms).length;

  const primerEnvio = inicios[0] ?? Infinity;
  const delSaludo = eventos.filter((e) => e.t_ms < primerEnvio && (e.tipo === "audio" || e.tipo === "agent_response"));
  const textosDelSaludo = delSaludo.filter((e) => e.tipo === "agent_response" && e.texto).map((e) => (e.texto as string).trim());
  const finesDelSaludo = delSaludo.filter((e) => e.tipo === "audio" && typeof e.fin_reproduccion_t_ms === "number").map((e) => e.fin_reproduccion_t_ms as number);

  const traza: Traza = {
    version: 1,
    caso: caso.id,
    configuracion: o.configuracion.id,
    repeticion: o.repeticion,
    origen: o.url !== undefined ? "falso" : "real",
    trozo_ms: TROZO_MS,
    saludo:
      delSaludo.length === 0
        ? null
        : {
            texto: textosDelSaludo.length ? textosDelSaludo.join(" ") : null,
            t_ms: delSaludo[0].t_ms,
            fin_reproduccion_t_ms: finesDelSaludo.length ? Math.max(...finesDelSaludo) : null,
          },
    turnos: armarTurnos(envios, eventos),
    eventos,
    audio_agente_ms: Math.round(reproduccion.total_ms),
    cierre,
  };
  return { traza, errores: validarTraza(traza), audio_agente: Buffer.concat(audioAgente), formato };
}
