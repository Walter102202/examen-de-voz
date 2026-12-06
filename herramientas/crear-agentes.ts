import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Configuracion } from "../kit/contratos/configuracion.ts";
import { leerConfiguraciones, leerPrompt } from "../kit/pack/cargar.ts";
import type { PromptLeido } from "../kit/pack/cargar.ts";

// POR VERIFICAR CONTRA LA DOCUMENTACION
const URL_CREAR = "https://api.elevenlabs.io/v1/convai/agents/create";
const CABECERA_CLAVE = "xi-api-key";
const CAMPO_IDENTIFICADOR = "agent_id";
const HAIKU_DIRECTO = "claude-haiku-5-5";
const MODELO_PROPIO = "custom-llm";
const TIPO_API = "chat_completions";
const IDIOMA = "es";
const RESERVA = "disabled";
const FORMATO_AUDIO = "pcm_16000";
// La voz de Antonia: mujer, español latinoamericano (biblioteca de ElevenLabs, «Selena - AI assistant & receptionist»).
// Sin voz, ElevenLabs pone una de hombre en inglés y el agente dice «soy Antonia, la asistente» con voz de hombre
// (Walter, 2026-12-06: voz de hombre con «el», voz de mujer con «la»). La voz se agrega antes a la cuenta.
export const VOZ_DEL_AGENTE = "kVp3G6YINMUwOL7ROfIF";
const TURNOS = { apurado: "eager", normal: "normal", paciente: "patient" } as const;

export type AjustesDelProxy = { direccion: string | null; secreto: string | null };

export function cuerpoDelAgente(c: Configuracion, p: PromptLeido, proxy: AjustesDelProxy): Record<string, unknown> {
  if (!p?.mensaje_inicial?.trim()) throw new Error("Falta mensaje_inicial del prompt");
  const modelo = c.alojamiento === "directo" ? { llm: HAIKU_DIRECTO } : {
    llm: MODELO_PROPIO,
    custom_llm: {
      url: proxy.direccion,
      model_id: c.modelo,
      api_key: { secret_id: proxy.secreto },
      api_type: TIPO_API,
    },
  };
  return {
    name: "examen-de-voz-" + c.id,
    conversation_config: {
      agent: {
        language: IDIOMA,
        first_message: p.mensaje_inicial,
        prompt: {
          prompt: p.prompt,
          ...modelo,
          backup_llm_config: { preference: RESERVA },
        },
      },
      turn: { turn_eagerness: TURNOS[c.turno] },
      asr: { user_input_audio_format: FORMATO_AUDIO },
      tts: { agent_output_audio_format: FORMATO_AUDIO, voice_id: VOZ_DEL_AGENTE },
    },
  };
}

type Opciones = {
  configuraciones: Configuracion[];
  prompts: Record<string, PromptLeido>;
  archivoDeAgentes: string;
  entorno: Record<string, string | undefined>;
  pedir: typeof fetch;
  escribir: (linea: string) => void;
  solo?: string[];
  mostrar?: boolean;
};

type Resultado = {
  creados: string[];
  ya_estaban: string[];
  pendientes: { id: string; motivo: string }[];
  falla: { id: string; mensaje: string } | null;
};

function identificador(valor: unknown): string | null {
  const id = typeof valor === "string" ? valor
    : valor && typeof valor === "object" && "id" in valor ? valor.id : null;
  return typeof id === "string" && id.trim() ? id.trim() : null;
}

function leerMapa(archivo: string): Record<string, unknown> {
  if (!existsSync(archivo)) return {};
  const mapa = JSON.parse(readFileSync(archivo, "utf8"));
  if (!mapa || typeof mapa !== "object" || Array.isArray(mapa)) throw new Error("Mapa invalido");
  return mapa;
}

function motivoDelProxy(proxy: AjustesDelProxy): string | null {
  if (!proxy.direccion) return "Falta DIRECCION_DEL_PROXY";
  if (!proxy.direccion.startsWith("https://")) return "DIRECCION_DEL_PROXY debe partir con https://";
  if (!proxy.secreto) return "Falta ID_DEL_SECRETO_DEL_PROXY";
  return null;
}

export async function crearAgentes(o: Opciones): Promise<Resultado> {
  const r: Resultado = { creados: [], ya_estaban: [], pendientes: [], falla: null };
  const clave = o.entorno.ELEVENLABS_API_KEY;
  const idsPrivados = new Set<string>();
  const limpiar = (texto: string) => {
    if (clave) texto = texto.split(clave).join("[clave]");
    for (const id of idsPrivados) texto = texto.split(id).join("[identificador]");
    return texto.replace(/\b(?:agent|conv)_[a-zA-Z0-9-]{8,}\b/g, "[identificador]");
  };
  const escribir = (texto: string) => o.escribir(limpiar(texto));
  const seleccionadas = o.configuraciones.filter((c) => !o.solo || o.solo.includes(c.id));
  const finalizar = () => {
    escribir(`Creados: ${r.creados.length}; ya estaban: ${r.ya_estaban.length}; pendientes: ${r.pendientes.length}.`);
    for (const p of r.pendientes) escribir(`Pendiente ${p.id}: ${p.motivo}`);
    if (r.falla) escribir(`Falla ${r.falla.id}: ${r.falla.mensaje}`);
    return r;
  };
  const detener = (id: string, mensaje: string) => {
    r.falla = { id, mensaje: limpiar(mensaje) };
  };
  const desconocido = o.solo?.find((id) => !o.configuraciones.some((c) => c.id === id));
  if (desconocido !== undefined) detener("seleccion", "Configuracion desconocida: " + desconocido);
  else if (!o.mostrar && o.entorno.TOCAR_ELEVENLABS !== "si") {
    detener("autorizacion", "Falta TOCAR_ELEVENLABS=si; crear agentes lo autoriza Walter.");
  } else if (!o.mostrar && !clave?.trim()) {
    detener("autorizacion", "Falta ELEVENLABS_API_KEY; crear agentes lo autoriza Walter.");
  }
  let mapa: Record<string, unknown> = {};
  if (!r.falla) {
    try {
      mapa = leerMapa(o.archivoDeAgentes);
      for (const valor of Object.values(mapa)) {
        const id = identificador(valor);
        if (id) idsPrivados.add(id);
      }
    } catch {
      detener("archivo", "No se pudo leer el mapa local de agentes");
    }
  }
  const proxy = {
    direccion: o.entorno.DIRECCION_DEL_PROXY || null,
    secreto: o.entorno.ID_DEL_SECRETO_DEL_PROXY?.trim() ? o.entorno.ID_DEL_SECRETO_DEL_PROXY : null,
  };
  for (const c of seleccionadas) {
    if (identificador(mapa[c.agente])) {
      r.ya_estaban.push(c.id);
      escribir("Ya estaba " + c.id);
      continue;
    }
    if (r.falla) {
      r.pendientes.push({ id: c.id, motivo: "Detenido por la falla anterior" });
      continue;
    }
    const motivo = c.alojamiento === "proxy" ? motivoDelProxy(proxy) : null;
    if (motivo && !o.mostrar) {
      r.pendientes.push({ id: c.id, motivo });
      continue;
    }
    try {
      // La vista previa permite revisar los campos aunque todavia falten ajustes del proxy.
      const cuerpo = cuerpoDelAgente(c, o.prompts[c.id], o.mostrar ? {
        direccion: proxy.direccion || "<DIRECCION_DEL_PROXY>",
        secreto: proxy.secreto || "<ID_DEL_SECRETO_DEL_PROXY>",
      } : proxy);
      if (o.mostrar) {
        escribir(`Vista previa ${c.id}:\n${JSON.stringify(cuerpo, null, 2)}`);
        if (motivo) escribir(`Aviso ${c.id}: ${motivo}`);
        continue;
      }
      const respuesta = await o.pedir(URL_CREAR, {
        method: "POST",
        headers: { [CABECERA_CLAVE]: clave!, "content-type": "application/json" },
        body: JSON.stringify(cuerpo),
      });
      if (!respuesta.ok) {
        const detalle = await respuesta.text().catch(() => "");
        throw new Error(`HTTP ${respuesta.status}${detalle ? ": " + detalle : ""}`);
      }
      const datos = await respuesta.json().catch(() => null);
      const id = datos?.[CAMPO_IDENTIFICADOR];
      if (typeof id !== "string" || !id.trim()) throw new Error("Respuesta sin " + CAMPO_IDENTIFICADOR);
      idsPrivados.add(id.trim());
      mapa[c.agente] = id.trim();
      try {
        writeFileSync(o.archivoDeAgentes, JSON.stringify(mapa, null, 2) + "\n", "utf8");
      } catch {
        throw new Error("El agente se creo pero no se pudo guardar el mapa local; revisar la cuenta antes de reintentar");
      }
      r.creados.push(c.id);
      escribir("Creado " + c.id);
    } catch (error) {
      const mensaje = error instanceof Error ? error.message : "Error al crear el agente";
      detener(c.id, mensaje);
      r.pendientes.push({ id: c.id, motivo: r.falla!.mensaje });
    }
  }
  return finalizar();
}

function opcionesDelComando(): Opciones {
  const raiz = join(import.meta.dirname, "..");
  const carpeta = join(raiz, "configuraciones");
  const configuraciones = leerConfiguraciones(carpeta);
  const prompts = Object.fromEntries(configuraciones.map((c) => [c.id, leerPrompt(join(raiz, c.archivo_del_prompt))]));
  return { configuraciones, prompts, archivoDeAgentes: join(carpeta, "agentes.local.json"),
    entorno: process.env, pedir: fetch, escribir: console.log };
}

export async function principal(argumentos: string[], opciones?: Opciones): Promise<number> {
  const escribir = opciones?.escribir ?? console.log;
  let solo: string[] | undefined;
  let mostrar = false;
  for (const arg of argumentos) {
    if (arg === "--mostrar") mostrar = true;
    else if (arg.startsWith("--solo=") && solo === undefined) solo = arg.slice("--solo=".length).split(",");
    else {
      escribir("Uso: node herramientas/crear-agentes.ts [--solo=<id>,<id>] [--mostrar]");
      return 1;
    }
  }
  try {
    const r = await crearAgentes({ ...(opciones ?? opcionesDelComando()), solo, mostrar });
    return r.falla || r.pendientes.length > 0 ? 1 : 0;
  } catch {
    escribir("No se pudo cargar las configuraciones o ejecutar el comando.");
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await principal(process.argv.slice(2));
}

