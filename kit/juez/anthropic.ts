// El juez de verdad: le pregunta a un modelo de Anthropic por HTTP, sin dependencias.
// La clave se lee de la variable de entorno ANTHROPIC_API_KEY. Las pruebas pasan un fetch de mentira.
import { esObjeto } from "../contratos/comun.ts";
import { cargarInstrucciones } from "./instrucciones.ts";
import type { Instrucciones } from "./instrucciones.ts";
import { bloqueDeLaLlamada, bloqueDelPrompt, ESQUEMA_DE_LA_RESPUESTA, huellaDeLaEntrada, turnosDeLaLlamada } from "./pedido.ts";
import { ErrorDelJuez, validarEntradaJuez, validarRespuestaDelJuez } from "./tipos.ts";
import type { EntradaJuez, Juez, Juicio, RespuestaDelJuez } from "./tipos.ts";

export const URL_DE_LA_API = "https://api.anthropic.com/v1/messages";
export const VERSION_DE_LA_API = "2026-10-21";
export const MODELO_POR_DEFECTO = "claude-opus-5-5";
export const ESFUERZOS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Esfuerzo = (typeof ESFUERZOS)[number];
export const ESFUERZO_POR_DEFECTO: Esfuerzo = "medium";

// Si el modelo del juez se niega a responder por un filtro de seguridad, la API puede repetir el pedido en otro
// modelo. El juicio guarda el modelo que respondio de verdad.
const BETA_DE_RESPALDO = "server-side-fallback-2026-07-01";
const MODELOS_CON_RESPALDO = ["claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1"];

export type OpcionesDelJuez = {
  /** Por defecto, ANTHROPIC_API_KEY. */
  clave?: string;
  /** Por defecto, JUEZ_MODELO o claude-opus-5-5. No puede ser un modelo de los que se evaluan como agente. */
  modelo?: string;
  /** Por defecto, JUEZ_ESFUERZO o medium. */
  esfuerzo?: Esfuerzo;
  /** Por defecto, true si el modelo lo admite. JUEZ_RESPALDO=no lo apaga. */
  respaldo?: boolean;
  instrucciones?: Instrucciones;
  /** Cuantas veces se reintenta un error pasajero. Por defecto, 2. */
  reintentos?: number;
  tiempo_maximo_ms?: number;
  url?: string;
  /** Solo para pruebas. */
  fetch?: typeof fetch;
  esperar?: (ms: number) => Promise<void>;
  ahora?: () => Date;
};

/** Devuelve por que un modelo no puede ser juez, o null si puede. */
export function motivoParaRechazarElModelo(modelo: string): string | null {
  if (modelo.trim().length === 0) return "Falta el modelo del juez.";
  if (/haiku|sonnet/i.test(modelo)) {
    return `El juez no puede ser «${modelo}»: Haiku y Sonnet son modelos que se evalúan como agente.`;
  }
  return null;
}

export type Pedido = { url: string; cabeceras: Record<string, string>; cuerpo: Record<string, unknown> };

/** Arma el pedido HTTP. No lleva la clave: la agrega quien lo envia. */
export function armarPedido(
  entrada: EntradaJuez,
  opciones: { modelo: string; esfuerzo: Esfuerzo; respaldo: boolean; instrucciones: Instrucciones; url?: string },
): Pedido {
  const cuerpo: Record<string, unknown> = {
    model: opciones.modelo,
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    output_config: {
      effort: opciones.esfuerzo,
      format: { type: "json_schema", schema: ESQUEMA_DE_LA_RESPUESTA },
    },
    // Las instrucciones y el prompt del agente se repiten en todas las llamadas de una configuracion:
    // van primero y marcados para que la API los guarde en cache.
    system: [{ type: "text", text: opciones.instrucciones.texto, cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: bloqueDelPrompt(entrada), cache_control: { type: "ephemeral" } },
          { type: "text", text: bloqueDeLaLlamada(entrada) },
        ],
      },
    ],
  };
  const cabeceras: Record<string, string> = {
    "content-type": "application/json",
    "anthropic-version": VERSION_DE_LA_API,
  };
  if (opciones.respaldo) {
    cuerpo.fallbacks = "default";
    cabeceras["anthropic-beta"] = BETA_DE_RESPALDO;
  }
  return { url: opciones.url ?? URL_DE_LA_API, cabeceras, cuerpo };
}

/** Saca la respuesta del juez de lo que devolvio la API. Lanza un error si no sirve. */
export function leerRespuesta(cuerpo: unknown, turnosValidos: number[]): { respuesta: RespuestaDelJuez; modelo: string | null; uso: Record<string, number> } {
  if (!esObjeto(cuerpo)) throw new ErrorDelJuez("La API devolvió algo que no es un objeto.", false);
  if (cuerpo.stop_reason === "refusal") {
    const categoria = esObjeto(cuerpo.stop_details) && typeof cuerpo.stop_details.category === "string" ? ` (${cuerpo.stop_details.category})` : "";
    throw new ErrorDelJuez(`El modelo se negó a juzgar esta llamada${categoria}.`);
  }
  if (cuerpo.stop_reason === "max_tokens") throw new ErrorDelJuez("La respuesta del juez quedó cortada por el tope de tokens.", false);
  const bloques = Array.isArray(cuerpo.content) ? cuerpo.content : [];
  const texto = bloques
    .filter((b): b is { type: "text"; text: string } => esObjeto(b) && b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("");
  let leido: unknown;
  try {
    leido = JSON.parse(texto);
  } catch {
    throw new ErrorDelJuez("La respuesta del juez no es un JSON.", false);
  }
  const errores = validarRespuestaDelJuez(leido, turnosValidos);
  if (errores.length > 0) throw new ErrorDelJuez(`La respuesta del juez no cumple el formato: ${errores.join("; ")}`, false);
  const r = leido as RespuestaDelJuez;
  const uso: Record<string, number> = {};
  if (esObjeto(cuerpo.usage)) {
    for (const [clave, valor] of Object.entries(cuerpo.usage)) if (typeof valor === "number") uso[clave] = valor;
  }
  return {
    respuesta: { razon: r.razon.trim(), turno: r.turno, cumplio: r.cumplio },
    modelo: typeof cuerpo.model === "string" ? cuerpo.model : null,
    uso,
  };
}

const PASAJEROS = new Set([408, 409, 429]);

function esperaAntesDeReintentar(intento: number, respuesta: Response | null): number {
  const pedida = Number(respuesta?.headers.get("retry-after"));
  if (Number.isFinite(pedida) && pedida > 0) return Math.min(pedida * 1000, 60_000);
  return Math.min(1000 * 2 ** intento, 30_000);
}

async function mensajeDeError(respuesta: Response): Promise<string> {
  let detalle = "";
  try {
    const cuerpo: unknown = await respuesta.json();
    if (esObjeto(cuerpo) && esObjeto(cuerpo.error) && typeof cuerpo.error.message === "string") detalle = `: ${cuerpo.error.message}`;
  } catch {
    // Sin cuerpo que leer: basta con el codigo.
  }
  return `La API respondió ${respuesta.status}${detalle}`;
}

export function crearJuezAnthropic(opciones: OpcionesDelJuez = {}): Juez {
  const modelo = opciones.modelo ?? process.env.JUEZ_MODELO ?? MODELO_POR_DEFECTO;
  const rechazo = motivoParaRechazarElModelo(modelo);
  if (rechazo) throw new ErrorDelJuez(rechazo);

  const esfuerzoPedido = opciones.esfuerzo ?? process.env.JUEZ_ESFUERZO ?? ESFUERZO_POR_DEFECTO;
  if (!(ESFUERZOS as readonly string[]).includes(esfuerzoPedido)) {
    throw new ErrorDelJuez(`JUEZ_ESFUERZO tiene que ser uno de ${ESFUERZOS.join(", ")}.`);
  }
  const esfuerzo = esfuerzoPedido as Esfuerzo;
  const respaldo = opciones.respaldo ?? (MODELOS_CON_RESPALDO.includes(modelo) && process.env.JUEZ_RESPALDO !== "no");
  const instrucciones = opciones.instrucciones ?? cargarInstrucciones();
  const reintentos = opciones.reintentos ?? 2;
  const tiempoMaximo = opciones.tiempo_maximo_ms ?? 180_000;
  const pedir = opciones.fetch ?? fetch;
  const esperar = opciones.esperar ?? ((ms: number) => new Promise<void>((listo) => setTimeout(listo, ms)));
  const ahora = opciones.ahora ?? (() => new Date());

  return {
    id: "anthropic",
    async juzgar(entrada: EntradaJuez): Promise<Juicio> {
      const errores = validarEntradaJuez(entrada);
      if (errores.length > 0) throw new ErrorDelJuez(`La entrada del juez no cumple el formato: ${errores.join("; ")}`);
      const clave = opciones.clave ?? process.env.ANTHROPIC_API_KEY;
      if (!clave) throw new ErrorDelJuez("Falta la variable de entorno ANTHROPIC_API_KEY.");

      const pedido = armarPedido(entrada, { modelo, esfuerzo, respaldo, instrucciones, url: opciones.url });
      const turnosValidos = turnosDeLaLlamada(entrada);
      let ultimo: Error = new ErrorDelJuez("El juez no llegó a responder.", false);

      for (let intento = 0; intento <= reintentos; intento++) {
        let respuesta: Response | null = null;
        try {
          respuesta = await pedir(pedido.url, {
            method: "POST",
            headers: { ...pedido.cabeceras, "x-api-key": clave },
            body: JSON.stringify(pedido.cuerpo),
            signal: AbortSignal.timeout(tiempoMaximo),
          });
          if (!respuesta.ok) {
            const pasajero = PASAJEROS.has(respuesta.status) || respuesta.status >= 500;
            throw new ErrorDelJuez(await mensajeDeError(respuesta), !pasajero);
          }
          const leido = leerRespuesta(await respuesta.json(), turnosValidos);
          return {
            version: 1,
            caso: entrada.caso,
            configuracion: entrada.configuracion,
            repeticion: entrada.repeticion,
            ...leido.respuesta,
            juez: {
              id: "anthropic",
              modelo: leido.modelo ?? modelo,
              modelo_pedido: modelo,
              version: instrucciones.version,
              huella_instrucciones: instrucciones.huella,
              esfuerzo,
            },
            huella_entrada: huellaDeLaEntrada(entrada),
            juzgado_en: ahora().toISOString(),
            uso: leido.uso,
          };
        } catch (error) {
          ultimo = error instanceof Error ? error : new Error(String(error));
          if (ultimo instanceof ErrorDelJuez && ultimo.definitivo) throw ultimo;
          if (intento < reintentos) await esperar(esperaAntesDeReintentar(intento, respuesta));
        }
      }
      throw new ErrorDelJuez(`El juez falló ${reintentos + 1} veces. Último error: ${ultimo.message}`);
    },
  };
}
