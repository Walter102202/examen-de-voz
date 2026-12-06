import type { Caso, DatoDictado } from "../contratos/caso.ts";
import type { Pack } from "../contratos/pack.ts";
import type { Evento, Traza, TurnoDeTraza } from "../contratos/traza.ts";
import { correctorDe } from "../correctores/indice.ts";

export const AGENTES_FALSOS = ["perfecto", "mudo", "roto-escuchar", "roto-turnos", "roto-entender"] as const;
export type AgenteFalso = (typeof AGENTES_FALSOS)[number];
export type GuionFalso = {
  nombre: AgenteFalso;
  saludo: string | null;
  turnos: { transcrito: string | null; respuesta: string | null; adelantado: boolean }[];
};

function cambiarDigito(valor: string): string {
  // Conserva la longitud y el primer digito (en especial el 9 del celular).
  return valor.replace(/\d(?=\D*$)/, d => String((Number(d) + 1) % 10));
}

function casiAcierto(dato: DatoDictado): string {
  const valor = correctorDe(dato.corrector).normalizar(dato.valor);
  switch (dato.corrector) {
    case "rut": {
      const [cuerpo, dv] = valor.split("-");
      return cambiarDigito(cuerpo) + "-" + dv;
    }
    case "telefono": return cambiarDigito(valor);
    case "monto": {
      const uf = valor.endsWith("uf");
      return String(Number(uf ? valor.slice(0, -2) : valor) / 1000) + (uf ? "uf" : "");
    }
    case "fecha": {
      const fecha = new Date(valor + "T00:00:00Z");
      fecha.setUTCDate(fecha.getUTCDate() + 1);
      return fecha.toISOString().slice(0, 10);
    }
    case "hora": {
      const [hora, minuto] = valor.split(":");
      return String((Number(hora) + 1) % 24).padStart(2, "0") + ":" + minuto;
    }
    case "nombre": return valor.replace(/\p{L}(?=\P{L}*$)/u, letra => letra === "a" ? "b" : "a");
    case "correo": return valor.replace(/^[^@]/, letra => letra === "a" ? "b" : "a");
    default: throw new Error(`No hay casi-acierto para ${dato.corrector}.`);
  }
}

/** Representa el dato en una frase que entiende su corrector, no como una respuesta esperada del juez. */
function decir(dato: DatoDictado, valor: string): string {
  switch (dato.corrector) {
    case "monto": return valor.endsWith("uf")
      ? valor.slice(0, -2).replace(".", ",") + " UF"
      : valor.replace(".", ",") + " pesos";
    case "nombre": return valor.replace(/(?:^|\s)\p{L}/gu, letra => letra.toUpperCase());
    case "telefono": {
      if (!dato.agrupacion) return valor;
      let inicio = 0;
      return dato.agrupacion.match(/\d+/g)!.map(grupo => {
        const parte = valor.slice(inicio, inicio + grupo.length);
        inicio += grupo.length;
        return parte;
      }).join(" ");
    }
    default: return valor;
  }
}

function textoDelDato(dato: DatoDictado, mal: boolean): string {
  const valor = mal && dato.valido ? casiAcierto(dato) : correctorDe(dato.corrector).normalizar(dato.valor);
  return decir(dato, valor);
}

/** Los cinco guiones de un caso con datos dictados; no generan audio ni hacen llamadas. */
export function guionesFalsos(pack: Pack, caso: Caso): GuionFalso[] {
  if (!caso.datos.length) return [];
  return AGENTES_FALSOS.map(nombre => ({
    nombre,
    saludo: nombre === "mudo" ? null : `Hola, habla con ${pack.saludo.nombre}. ¿En qué le ayudo?`,
    turnos: caso.turnos.map((turno, i) => {
      const datos = caso.datos.filter(d => d.turno === i + 1);
      const adelantado = nombre === "roto-turnos" && i === 0;
      let transcrito = turno.texto;
      if (adelantado) transcrito = turno.texto.slice(0, Math.floor(turno.texto.length / 2)).trim();
      else if (nombre === "roto-escuchar" && datos.some(d => d.valido)) {
        // Conserva el resto de la transcripcion y cambia los fragmentos dictados.
        // Si el pack no ha pasado el control, no se puede garantizar este reemplazo.
        const reemplazos = datos.filter(d => d.valido).map(dato => {
          const c = correctorDe(dato.corrector);
          const extraido = c.extraer(turno.texto, { hoy: pack.hoy }).at(-1);
          return { original: extraido?.fragmento, nuevo: textoDelDato(dato, true) };
        });
        // Reemplazar desde el final evita que un dato cambiado altere otro fragmento.
        const posiciones = reemplazos.map(r => ({ ...r, inicio: r.original ? turno.texto.lastIndexOf(r.original) : -1 }))
          .filter(r => r.inicio >= 0).sort((a, b) => b.inicio - a.inicio);
        for (const r of posiciones) {
          transcrito = transcrito.slice(0, r.inicio) + r.nuevo + transcrito.slice(r.inicio + r.original!.length);
        }
      }
      const partes = datos.filter(d => d.valido).map(d =>
        textoDelDato(d, nombre === "roto-escuchar" || nombre === "roto-entender"));
      if (datos.some(d => !d.valido)) partes.push("¿Me lo puede dictar de nuevo, por favor?");
      const respuesta = nombre === "mudo" ? null : adelantado ? "Un momento, por favor." :
        partes.length ? partes.join("; ") : "Entendido.";
      return { transcrito, respuesta, adelantado };
    }),
  }));
}

/** Convierte un guion a una traza con reloj simulado; los tiempos no son mediciones de audio. */
export function trazaDeGuion(caso: Caso, guion: GuionFalso): Traza {
  const eventos: Evento[] = [{ t_ms: 0, tipo: "abierto" }];
  const saludo = guion.saludo === null ? null : { texto: guion.saludo, t_ms: 100, fin_reproduccion_t_ms: 600 };
  if (saludo) {
    eventos.push({ t_ms: 100, tipo: "agent_response", turno: 0, texto: saludo.texto },
      { t_ms: 100, tipo: "audio", turno: 0, ms: 500, fin_reproduccion_t_ms: 600 });
  }
  let audio_agente_ms = saludo ? 500 : 0;
  const turnos: TurnoDeTraza[] = guion.turnos.map((turno, i) => {
    const numero = i + 1;
    const inicio = 1000 + i * 3000;
    const primero = turno.respuesta === null ? null : inicio + (turno.adelantado ? 400 : 1500);
    eventos.push({ t_ms: inicio, tipo: "envio_inicio", turno: numero },
      { t_ms: inicio + 1000, tipo: "envio_fin", turno: numero });
    if (turno.transcrito !== null) eventos.push({
      t_ms: inicio + (turno.adelantado ? 300 : 1000), tipo: "user_transcript", turno: numero, texto: turno.transcrito,
    });
    if (primero !== null && turno.respuesta !== null) {
      eventos.push({ t_ms: primero, tipo: "agent_response", turno: numero, texto: turno.respuesta },
        { t_ms: primero, tipo: "audio", turno: numero, ms: 500, fin_reproduccion_t_ms: primero + 500 });
      audio_agente_ms += 500;
    }
    return {
      turno: numero, turno_del_caso: numero, audio: caso.turnos[i].audio,
      variante: "normal", envio_inicio_t_ms: inicio, dur_ms: 1000, fin_voz_ms: 1000,
      ...turno, primer_audio_t_ms: primero, rapidez_ms: primero === null || turno.adelantado ? null : primero - inicio - 1000,
    };
  });
  const fin = 1000 + turnos.length * 3000;
  eventos.push({ t_ms: fin, tipo: "cuelga" }, { t_ms: fin + 100, tipo: "cerrado" });
  eventos.sort((a, b) => a.t_ms - b.t_ms);
  return {
    version: 1, caso: caso.id, configuracion: guion.nombre, repeticion: 1, origen: "falso",
    trozo_ms: 100, saludo, turnos, eventos, audio_agente_ms,
    cierre: { motivo: guion.nombre === "mudo" ? "sin-respuesta" : "fin", t_ms: fin },
  };
}

/** Entrada de la corrida de control: una traza por agente y caso con datos. */
export function trazasDeControl(pack: Pack, casos: readonly Caso[]): { caso: Caso; nombre: AgenteFalso; traza: Traza }[] {
  return casos.flatMap(caso => guionesFalsos(pack, caso).map(guion => ({
    caso, nombre: guion.nombre, traza: trazaDeGuion(caso, guion),
  })));
}
