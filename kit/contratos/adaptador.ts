// El adaptador conecta el arnes con la plataforma del agente. La 0.1 trae uno: ElevenLabs.
// Aqui va tambien la decision dentro de la llamada: quien mira la respuesta del agente y dice que audio sigue.
import type { Caso } from "./caso.ts";
import type { Configuracion } from "./configuracion.ts";
import type { Evento, VarianteDeTurno } from "./traza.ts";

/** Un evento que llega de la plataforma, antes de que el arnes le ponga su tiempo. */
export type EventoDePlataforma = Omit<Evento, "t_ms"> & {
  /** audio: el trozo de la voz del agente, PCM de 16 kHz, 16 bits, mono, sin cabecera. */
  bytes?: Uint8Array;
};

export type Sesion = {
  /** Un trozo del microfono del cliente: PCM de 16 kHz, 16 bits, mono, sin cabecera. Audio o silencio. */
  enviarAudio(trozo: Uint8Array): void;
  /** Lo que la plataforma va mandando. Termina cuando la conexion se cierra. */
  eventos: AsyncIterable<EventoDePlataforma>;
  cerrar(): Promise<void>;
};

export type OpcionesDeConexion = {
  configuracion: Configuracion;
  /** Solo para pruebas: la direccion del servidor falso, como "ws://127.0.0.1:8787/". */
  url?: string;
};

export type Adaptador = {
  /** "elevenlabs", "falso"… */
  id: string;
  /** El adaptador real no conecta sin la variable LLAMADAS_REALES=si. */
  conectar(opciones: OpcionesDeConexion): Promise<Sesion>;
};

/** Lo que el arnes sabe cuando el agente termina de hablar. */
export type EstadoDeLaLlamada = {
  caso: Caso;
  /**
   * El ultimo turno del caso que se envio (indice en `caso.turnos`, desde 1). 0 si todavia no habla el cliente.
   * Es el turno del caso, no el orden de envio: un segundo intento repite el mismo turno del caso.
   */
  turno: number;
  /** Con que variante se envio ese turno. */
  variante: VarianteDeTurno;
  /** Lo que el agente acaba de decir. */
  respuesta: string;
  /** Todo lo que el agente ha dicho en la llamada, en orden. */
  respuestas: string[];
};

/** En "enviar", `turno` es el turno del caso (indice en `caso.turnos`, desde 1), no el orden de envio. */
export type Decision =
  | { accion: "enviar"; turno: number; variante: VarianteDeTurno }
  | { accion: "colgar"; motivo: string };

/**
 * Mira la respuesta del agente y dice que audio sigue. El arnes la recibe desde afuera: asi no depende
 * de los correctores. Hay un solo segundo intento por dato.
 */
export type ElegirSiguiente = (estado: EstadoDeLaLlamada) => Decision;
