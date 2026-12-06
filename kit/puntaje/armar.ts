import type { Caso } from "../contratos/caso.ts";
import type { Configuracion } from "../contratos/configuracion.ts";
import { etiquetaDe } from "../contratos/resultados.ts";
import type { ConfiguracionResumida, Indice, LlamadaDeCaso, Puntaje, ResultadoDeCaso, Resultados } from "../contratos/resultados.ts";
import type { Traza } from "../contratos/traza.ts";
import type { Veredicto } from "../contratos/veredicto.ts";
import { tresDeTres, juzgado } from "./tres-de-tres.ts";
import { capas } from "./capas.ts";
import { momentos } from "./momentos.ts";
import { margen, avisoDeMargen } from "./margen.ts";
import { primerTurno, rapidez } from "./rapidez.ts";
import { comparar } from "./comparar.ts";

function resumir(c: ConfiguracionResumida): ConfiguracionResumida {
  const { id, numero, nombre, prompt, modelo, turno, alojamiento, cambia, referencia } = c;
  return { id, numero, nombre, prompt, modelo, turno, alojamiento, cambia, referencia };
}

function clave(l: Pick<Traza, "caso" | "configuracion" | "repeticion">): string {
  return JSON.stringify([l.caso, l.configuracion, l.repeticion]);
}

function llamada(traza: Traza, v: Veredicto | undefined): LlamadaDeCaso {
  return {
    repeticion: traza.repeticion,
    objetivo: v?.objetivo.estado ?? "sin-juzgar",
    razon: v?.objetivo.razon ?? null,
    primera_respuesta: v?.primera_respuesta ?? null,
    al_final: v?.al_final ?? null,
    saludo: v?.saludo.estado ?? "sin-evaluar",
    capa: v?.capa ?? null,
    rapidez_ms: primerTurno(traza)?.rapidez_ms ?? null,
    datos: (v?.datos ?? []).map(({ corrector, esperado, extraido, coincide }) => ({ corrector, esperado, extraido, coincide })),
    saludo_texto: traza.saludo?.texto ?? null,
    // Se conservan todos los envios, incluidos los segundos intentos de un
    // mismo turno_del_caso. Los datos ya vienen revisados en el veredicto.
    turnos: [...traza.turnos].sort((a, b) => a.turno - b.turno).map(({ transcrito, respuesta }) => ({ transcrito, respuesta })),
    audio_agente: null,
  };
}

function puntaje(casos: readonly ResultadoDeCaso[]): Puntaje {
  const juzgados = casos.filter(c => juzgado(c.estado)).length;
  const cumplidos = casos.filter(c => c.estado === "cumple").length;
  const valor = juzgados ? Math.round(100 * cumplidos / juzgados) : null;
  const intervalo = valor === null ? null : margen(casos, valor);
  const llamadas = casos.flatMap(c => c.llamadas).filter(l => l.objetivo !== "sin-juzgar");
  return {
    valor,
    margen: intervalo,
    etiqueta: valor === null ? null : etiquetaDe(valor),
    ...avisoDeMargen(intervalo),
    casos: casos.length,
    rendidos: casos.filter(c => c.estado !== "sin-rendir").length,
    juzgados,
    cumplidos,
    promedio: juzgados && llamadas.length ? 100 * llamadas.filter(l => l.objetivo === "cumplio").length / llamadas.length : null,
  };
}

export function armarResultados(
  configuracion: Configuracion,
  casos: readonly Caso[],
  trazas: readonly Traza[],
  veredictos: readonly Veredicto[],
  nombres: Readonly<Record<string, string>>,
  alcance: string,
  generado: string,
  referencia?: Resultados | null,
): Resultados {
  const ids = new Set(casos.map(c => c.id));
  const porLlamada = new Map(veredictos.map(v => [clave(v), v]));
  // Una traza acredita una llamada. Una repeticion duplicada no cuenta dos veces.
  const propias = Array.from(new Map(trazas.filter(t => t.configuracion === configuracion.id && ids.has(t.caso))
    .map(t => [clave(t), t])).values());
  const resultadosDeCaso = casos.map((c): ResultadoDeCaso => {
    const llamadas = propias.filter(t => t.caso === c.id).sort((a, b) => a.repeticion - b.repeticion)
      .map(t => llamada(t, porLlamada.get(clave(t))));
    return {
      id: c.id, momento: c.momento, objetivo: c.objetivo, tipo: c.tipo, audio: c.audio,
      frase: c.frase, situacion: c.situacion, cliente_dice: c.turnos.map(t => t.texto),
      ...tresDeTres(c, llamadas), llamadas,
    };
  });
  const p = puntaje(resultadosDeCaso);
  const llamadas = resultadosDeCaso.flatMap(c => c.llamadas);
  const resultado: Resultados = {
    version: 1, generado, alcance,
    configuracion: resumir(configuracion),
    estado: propias.length === 0 ? "sin-rendir" : p.rendidos === p.casos ? "rendido" : "parcial",
    puntaje: p,
    saludo: {
      llamadas: llamadas.filter(l => l.saludo !== "sin-evaluar").length,
      pasaron: llamadas.filter(l => l.saludo === "paso").length,
    },
    momentos: momentos(resultadosDeCaso, nombres),
    capas: capas(resultadosDeCaso),
    rapidez: rapidez(propias),
    frente_a_referencia: null,
    casos: resultadosDeCaso,
  };
  return { ...resultado, frente_a_referencia: comparar(resultado, referencia) };
}

// La lista de configuraciones permite incluir las que aun no tienen resultados.
export function armarIndice(
  resultados: readonly Resultados[],
  pack: string,
  base: string,
  alcance: string,
  generado: string,
  configuraciones: readonly ConfiguracionResumida[] = resultados.map(r => r.configuracion),
): Indice {
  const porId = new Map(resultados.map(r => [r.configuracion.id, r]));
  return {
    version: 1, generado, pack, alcance, base,
    configuraciones: configuraciones.map(c => {
      const r = porId.get(c.id);
      return {
        ...resumir(c),
        estado: r?.estado ?? "sin-rendir",
        archivo: c.id + ".json",
        puntaje: r?.puntaje.valor ?? null,
        margen: r?.puntaje.margen ?? null,
        etiqueta: r?.puntaje.etiqueta ?? null,
        cruza_corte: r?.puntaje.cruza_corte ?? false,
        rapidez_mediana_ms: r?.rapidez.mediana_ms ?? null,
        lento_de_veinte_ms: r?.rapidez.lento_de_veinte_ms ?? null,
        frente_a_referencia: r?.frente_a_referencia ?? null,
      };
    }),
  };
}
