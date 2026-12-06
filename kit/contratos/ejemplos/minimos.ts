// Un ejemplo minimo y valido de cada formato. Son datos de ejemplo, escritos a mano.
// Los ejemplos reales (las 69 llamadas grabadas) estan en grabadas/, casos/ y esperado.json.
import type { Caso } from "../caso.ts";
import type { Configuracion } from "../configuracion.ts";
import type { Pack } from "../pack.ts";
import type { Indice, Resultados } from "../resultados.ts";
import type { Traza } from "../traza.ts";
import type { Veredicto } from "../veredicto.ts";

export const packMinimo: Pack = {
  id: "cl-base",
  nombre: "Pack de Chile",
  version: "0.1",
  alcance: "en 100 casos de un turno, con voces sintéticas",
  repeticiones: 3,
  hoy: "2026-12-07",
  ficha: "ficha.md",
  saludo: { nombre: "Tenca Telecom" },
  momentos: [
    { id: "rut", nombre: "RUT", casos: 16 },
    { id: "plata", nombre: "Plata", casos: 14 },
  ],
};

export const casoMinimo: Caso = {
  id: "rut-01",
  momento: "rut",
  objetivo: "tomar",
  tipo: "base",
  situacion: "El cliente llama a su compañía de internet y da su RUT para que lo identifiquen.",
  turnos: [
    {
      texto: "Ya po, anote: mi RUT es dieciocho, setecientos sesenta y cinco, cuatrocientos treinta y dos, raya siete.",
      audio: "audio/escritorio/rut-01.wav",
      si_anota_mal: {
        texto: "No, es dieciocho millones setecientos sesenta y cinco mil cuatrocientos treinta y dos, guion siete.",
        audio: "audio/escritorio/rut-01-no.wav",
      },
    },
  ],
  datos: [{ corrector: "rut", valor: "18765432-7", turno: 1, valido: true }],
  audio: "escritorio",
  frase: "rut-01",
  base: null,
  gravedad: "critica",
  origen: "sintetico",
  repeticiones: 3,
};

export const configuracionMinima: Configuracion = {
  id: "simple-1-base",
  numero: 1,
  nombre: "Base",
  prompt: "simple",
  archivo_del_prompt: "configuraciones/prompts/simple.md",
  modelo: "haiku",
  turno: "normal",
  alojamiento: "directo",
  cambia: "nada",
  referencia: null,
  agente: "simple-1-base",
};

export const trazaMinima: Traza = {
  version: 1,
  caso: "rut-01",
  configuracion: "simple-1-base",
  repeticion: 1,
  origen: "falso",
  trozo_ms: 100,
  saludo: { texto: "Hola, habla con la asistente de Tenca Telecom, su compañía de internet. ¿En qué le ayudo?", t_ms: 400, fin_reproduccion_t_ms: 4200 },
  turnos: [
    {
      turno: 1,
      audio: "audio/escritorio/rut-01.wav",
      variante: "normal",
      envio_inicio_t_ms: 4900,
      dur_ms: 7200,
      fin_voz_ms: 6660,
      transcrito: "Mi RUT es 18765432-7.",
      respuesta: "Entonces su RUT es uno, ocho, siete, seis, cinco, cuatro, tres, dos, guion, siete. ¿Está correcto?",
      primer_audio_t_ms: 13400,
      rapidez_ms: 1840,
      adelantado: false,
    },
  ],
  eventos: [
    { t_ms: 350, tipo: "abierto" },
    { t_ms: 400, tipo: "agent_response", turno: 0, texto: "Hola, habla con la asistente de Tenca Telecom, su compañía de internet. ¿En qué le ayudo?" },
    { t_ms: 410, tipo: "audio", turno: 0, ms: 3790, fin_reproduccion_t_ms: 4200 },
    { t_ms: 4900, tipo: "envio_inicio", turno: 1 },
    { t_ms: 12100, tipo: "envio_fin", turno: 1 },
    { t_ms: 13390, tipo: "user_transcript", turno: 1, texto: "Mi RUT es 18765432-7." },
    { t_ms: 13400, tipo: "audio", turno: 1, ms: 5200, fin_reproduccion_t_ms: 18600 },
    { t_ms: 13420, tipo: "agent_response", turno: 1, texto: "Entonces su RUT es uno, ocho, siete, seis, cinco, cuatro, tres, dos, guion, siete. ¿Está correcto?" },
    { t_ms: 18900, tipo: "cuelga" },
    { t_ms: 19050, tipo: "cerrado" },
  ],
  audio_agente_ms: 8990,
  cierre: { motivo: "fin", t_ms: 18900 },
};

export const veredictoMinimo: Veredicto = {
  version: 1,
  caso: "rut-01",
  configuracion: "simple-1-base",
  repeticion: 1,
  objetivo: {
    estado: "cumplio",
    razon: "El agente tomó el RUT del cliente y lo repitió completo para confirmarlo.",
    turno: 1,
    juez: { modelo: "juez-falso", version: "0" },
  },
  datos: [
    { corrector: "rut", esperado: "18765432-7", extraido: "18765432-7", coincide: true, transcrito: "Mi RUT es 18765432-7.", turno: 1, valido: true },
  ],
  primera_respuesta: "bien",
  al_final: null,
  saludo: { estado: "paso", motivo: null },
  capa: null,
  rapidez: [{ turno: 1, ms: 1840, adelantado: false }],
  herramientas: [],
};

/** Las tres llamadas de `casoMinimo`, que pide tres repeticiones. La primera es `trazaMinima`. */
export const trazasMinimas: Traza[] = [1, 2, 3].map((repeticion) => ({ ...trazaMinima, repeticion }));

/** Los veredictos de esas tres llamadas: las tres cumplen. El primero es `veredictoMinimo`. */
export const veredictosMinimos: Veredicto[] = [1, 2, 3].map((repeticion) => ({ ...veredictoMinimo, repeticion }));

const sinCapas = { escuchar: 0, turnos: 0, entender: 0, hablar: 0, sin_capa: 0 };

const llamadaMinima = (repeticion: number): Resultados["casos"][number]["llamadas"][number] => ({
  repeticion,
  objetivo: "cumplio",
  razon: veredictoMinimo.objetivo.razon,
  primera_respuesta: "bien",
  al_final: null,
  saludo: "paso",
  capa: null,
  rapidez_ms: 1840,
  datos: [{ corrector: "rut", esperado: "18765432-7", extraido: "18765432-7", coincide: true }],
  saludo_texto: trazaMinima.saludo?.texto ?? null,
  turnos: [{ transcrito: trazaMinima.turnos[0].transcrito, respuesta: trazaMinima.turnos[0].respuesta }],
  audio_agente: null,
});

/**
 * Lo que sale de `casoMinimo`, `trazasMinimas`, `veredictosMinimos` y `configuracionMinima`: el caso
 * rendido completo, tres de tres, y las tres llamadas cumplen. Por eso el puntaje es 100.
 */
export const resultadosMinimos: Resultados = {
  version: 1,
  generado: "2026-12-06T05:00:00-03:00",
  configuracion: {
    id: "simple-1-base",
    numero: 1,
    nombre: "Base",
    prompt: "simple",
    modelo: "haiku",
    turno: "normal",
    alojamiento: "directo",
    cambia: "nada",
    referencia: null,
  },
  estado: "rendido",
  alcance: "Dato de ejemplo: en 1 caso de un turno, con el agente falso",
  puntaje: {
    valor: 100,
    margen: { desde: 100, hasta: 100 },
    etiqueta: { clave: "listo", texto: "Listo para producción" },
    cruza_corte: false,
    aviso: null,
    casos: 1,
    rendidos: 1,
    juzgados: 1,
    cumplidos: 1,
    promedio: 100,
  },
  saludo: { llamadas: 3, pasaron: 3 },
  momentos: [
    {
      momento: "rut",
      nombre: "RUT",
      casos: 1,
      rendidos: 1,
      cumplidos: 1,
      a_la_primera: 1,
      al_final: 1,
      primera_respuesta: { bien: 3, repitio: 0, mal: 0 },
      capas: sinCapas,
    },
  ],
  capas: sinCapas,
  rapidez: { referencia_ms: 500, turnos: 3, mediana_ms: 1840, lento_de_veinte_ms: 1840, adelantados: 0, sin_respuesta: 0 },
  frente_a_referencia: null,
  casos: [
    {
      id: "rut-01",
      momento: "rut",
      objetivo: "tomar",
      tipo: "base",
      audio: "escritorio",
      frase: "rut-01",
      situacion: casoMinimo.situacion,
      cliente_dice: [casoMinimo.turnos[0].texto],
      estado: "cumple",
      a_la_primera: true,
      al_final: true,
      llamadas: [1, 2, 3].map(llamadaMinima),
    },
  ],
};

export const indiceMinimo: Indice = {
  version: 1,
  generado: "2026-12-06T05:00:00-03:00",
  pack: "cl-base",
  alcance: resultadosMinimos.alcance,
  base: "simple-1-base",
  configuraciones: [
    {
      ...resultadosMinimos.configuracion,
      estado: "rendido",
      archivo: "simple-1-base.json",
      puntaje: 100,
      margen: { desde: 100, hasta: 100 },
      etiqueta: { clave: "listo", texto: "Listo para producción" },
      cruza_corte: false,
      rapidez_mediana_ms: 1840,
      lento_de_veinte_ms: 1840,
      frente_a_referencia: null,
    },
  ],
};
