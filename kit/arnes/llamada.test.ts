// Las pruebas de una llamada, todas contra el servidor falso: sin red y sin creditos.
// Criterios del brief C1: 1 (habla primero), 2 (cinco turnos), 3 (el segundo audio lo
// elige la funcion de afuera) y 5 (la rapidez con tiempos conocidos). Ademas, las
// herramientas y los identificadores.

import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import type { Adaptador, ElegirSiguiente, EstadoDeLaLlamada } from "../contratos/adaptador.ts";
import type { Caso } from "../contratos/caso.ts";
import { validarTraza } from "../contratos/traza.ts";
import type { Traza } from "../contratos/traza.ts";
import { revisarSaludo } from "../correctores/saludo.ts";
import { leerCasos } from "../pack/cargar.ts";
import { adaptadorElevenLabs } from "./adaptadores/elevenlabs.ts";
import { cargarAudios } from "./cliente.ts";
import type { GuionFalso } from "./falso/servidor.ts";
import {
  carpetaTemporal,
  casoDePrueba,
  configuracionDePrueba,
  escribirAudiosDe,
  servidorFalsoOSalta,
  tiemposDePrueba,
  turnoDePrueba,
} from "./falso/apoyo-de-pruebas.ts";
import { LlamadaNoPartio, llamar } from "./llamada.ts";
import type { OpcionesDeLlamada } from "./llamada.ts";
import { estadoDeRapidez } from "./tiempos.ts";

const SALUDO = "Hola, habla Antonia, de Tenca Telecom. ¿En qué le puedo ayudar?";

const deTipo = (traza: Traza, tipo: string) => traza.eventos.filter((e) => e.tipo === tipo);

async function llamarConPack(carpeta: string, url: string, caso: Caso, extra: Partial<OpcionesDeLlamada> = {}) {
  escribirAudiosDe(carpeta, [caso]);
  return llamar({
    adaptador: adaptadorElevenLabs,
    configuracion: configuracionDePrueba,
    caso,
    repeticion: 1,
    audios: cargarAudios(caso, carpeta),
    url,
    tiempos: tiemposDePrueba,
    ...extra,
  });
}

describe("una llamada contra el agente falso", { concurrency: true }, () => {
  it("criterio 1: el agente habla primero y el cliente no le habla encima", async (t) => {
    const guion: GuionFalso = {
      saludo: { dice: SALUDO, audio_ms: 2000, demora_ms: 300 },
      turnos: [{ transcribe: "Mi RUT es 18765432-7.", responde: "Su RUT es uno, ocho, siete, seis, cinco, cuatro, tres, dos, guion, siete.", audio_ms: 1000 }],
      silencio_fin_ms: 500,
    };
    const servidor = await servidorFalsoOSalta(t, guion);
    if (!servidor) return;
    const caso = casoDePrueba("habla-primero", [turnoDePrueba("habla-primero-1")]);
    const { traza, errores } = await llamarConPack(carpetaTemporal(t), servidor.url, caso);

    assert.deepEqual(errores, []);
    assert.equal(traza.origen, "falso");
    assert.ok(traza.saludo, "la traza trae el saludo");
    assert.equal(traza.saludo.texto, SALUDO);
    const primero = traza.turnos[0];
    assert.ok(traza.saludo.t_ms !== null && traza.saludo.t_ms < primero.envio_inicio_t_ms, "el agente hablo antes que el cliente");
    assert.ok(
      traza.saludo.fin_reproduccion_t_ms !== null && primero.envio_inicio_t_ms >= traza.saludo.fin_reproduccion_t_ms + 600,
      `el cliente espero que terminara el saludo, mas el margen (fin ${traza.saludo.fin_reproduccion_t_ms}, cliente ${primero.envio_inicio_t_ms})`,
    );
    // Lo que vio el agente: nadie le hablo encima, ni al saludo ni a la respuesta.
    const llamada = servidor.llamadas[0];
    assert.equal(llamada.cliente_hablo_encima, 0);
    assert.equal(llamada.colgo_faltando_ms, null, "el cliente colgo despues de que termino la respuesta");
    assert.equal(deTipo(traza, "interruption").length, 0);
    // Los eventos del saludo llevan el turno 0.
    assert.ok(traza.eventos.filter((e) => e.t_ms < primero.envio_inicio_t_ms && e.tipo === "agent_response").every((e) => e.turno === 0));
    // El corrector del saludo lo da por bueno.
    assert.deepEqual(revisarSaludo(traza, { nombre: "Tenca Telecom" }), { estado: "paso", motivo: null });
    assert.equal(traza.cierre.motivo, "fin");
  });

  it("si el agente no habla primero, el saludo queda vacio y el cliente habla igual", async (t) => {
    const servidor = await servidorFalsoOSalta(t, { turnos: [{ responde: "Hola, ¿en qué le ayudo?", audio_ms: 400 }], silencio_fin_ms: 400 });
    if (!servidor) return;
    const caso = casoDePrueba("sin-saludo", [turnoDePrueba("sin-saludo-1")]);
    const { traza, errores } = await llamarConPack(carpetaTemporal(t), servidor.url, caso);

    assert.deepEqual(errores, []);
    assert.equal(traza.saludo, null);
    assert.equal(traza.turnos.length, 1);
    assert.ok(traza.turnos[0].envio_inicio_t_ms >= tiemposDePrueba.espera_saludo_ms, "el cliente espero el saludo antes de hablar");
    assert.equal(traza.turnos[0].respuesta, "Hola, ¿en qué le ayudo?");
  });

  it("criterio 2: una llamada de cinco turnos del cliente, en orden", async (t) => {
    const turnos = [1, 2, 3, 4, 5].map((n) => ({ transcribe: `frase ${n} del cliente`, responde: `respuesta ${n} del agente`, audio_ms: 400, demora_ms: 600 }));
    const servidor = await servidorFalsoOSalta(t, { saludo: { dice: SALUDO, audio_ms: 600 }, turnos, silencio_fin_ms: 400 });
    if (!servidor) return;
    const caso = casoDePrueba("cinco-turnos", [1, 2, 3, 4, 5].map((n) => turnoDePrueba(`cinco-turnos-${n}`)), { objetivo: "conversacion" });
    const { traza, errores } = await llamarConPack(carpetaTemporal(t), servidor.url, caso);

    assert.deepEqual(errores, []);
    assert.equal(traza.turnos.length, 5);
    traza.turnos.forEach((turno, i) => {
      assert.equal(turno.turno, i + 1);
      assert.equal(turno.turno_del_caso, i + 1);
      assert.equal(turno.audio, `audio/escritorio/cinco-turnos-${i + 1}.wav`);
      assert.equal(turno.variante, "normal");
      assert.equal(turno.transcrito, `frase ${i + 1} del cliente`);
      assert.equal(turno.respuesta, `respuesta ${i + 1} del agente`);
      if (i > 0) assert.ok(turno.envio_inicio_t_ms > traza.turnos[i - 1].envio_inicio_t_ms);
    });
    const llamada = servidor.llamadas[0];
    assert.equal(llamada.turnos_cerrados, 5);
    assert.equal(llamada.cliente_hablo_encima, 0);
    assert.equal(llamada.colgo_faltando_ms, null);
    assert.equal(traza.cierre.motivo, "fin");
    // Los eventos de cada turno llevan su numero.
    const respuestas = deTipo(traza, "agent_response").filter((e) => e.turno !== 0);
    assert.deepEqual(respuestas.map((e) => e.turno), [1, 2, 3, 4, 5]);
  });

  it("criterio 3: el segundo audio lo elige la funcion de afuera, segun la respuesta del agente", async (t) => {
    const guiones: Record<string, GuionFalso> = {
      "pide-repetir": {
        saludo: { dice: SALUDO, audio_ms: 400 },
        turnos: [{ pide_repetir: true, audio_ms: 600 }, { responde: "Su RUT es dieciocho millones setecientos sesenta y cinco mil cuatrocientos treinta y dos, guion siete.", audio_ms: 600 }],
        silencio_fin_ms: 400,
      },
      "anota-mal": {
        saludo: { dice: SALUDO, audio_ms: 400 },
        turnos: [{ responde: "Su RUT es diecisiete millones, ¿correcto?", audio_ms: 600 }, { responde: "Disculpe. Su RUT es dieciocho millones, ¿correcto?", audio_ms: 600 }],
        silencio_fin_ms: 400,
      },
      "sigue-el-guion": {
        saludo: { dice: SALUDO, audio_ms: 400 },
        turnos: [{ responde: "Su RUT es dieciocho millones, ¿correcto?", audio_ms: 600 }],
        silencio_fin_ms: 400,
      },
    };
    const servidor = await servidorFalsoOSalta(t, (ruta) => guiones[ruta]);
    if (!servidor) return;
    const carpeta = carpetaTemporal(t);
    const turno = turnoDePrueba("rut", {
      si_pide_repetir: { texto: "Le repito: dieciocho millones…", audio: "audio/escritorio/rut-repite.wav" },
      si_anota_mal: { texto: "No, es dieciocho millones…", audio: "audio/escritorio/rut-no.wav" },
    });
    const caso = casoDePrueba("elige", [turno]);

    // Una funcion de prueba: mira la respuesta y elige. Guarda lo que vio.
    const crearElegir = () => {
      const vistos: EstadoDeLaLlamada[] = [];
      const elegir: ElegirSiguiente = (estado) => {
        vistos.push(estado);
        if (estado.turno === 0) return { accion: "enviar", turno: 1, variante: "normal" };
        if (estado.variante === "normal" && /repet/i.test(estado.respuesta)) return { accion: "enviar", turno: 1, variante: "repetir" };
        if (estado.variante === "normal" && /diecisiete/i.test(estado.respuesta)) return { accion: "enviar", turno: 1, variante: "corregir" };
        return { accion: "colgar", motivo: "el dato quedo bien" };
      };
      return { vistos, elegir };
    };
    const repetir = crearElegir();
    const corregir = crearElegir();
    const guionFijo = crearElegir();
    const [conRepetir, conCorregir, sinSegundo] = await Promise.all([
      llamarConPack(carpeta, `${servidor.url}pide-repetir`, caso, { elegir: repetir.elegir }),
      llamarConPack(carpeta, `${servidor.url}anota-mal`, caso, { elegir: corregir.elegir }),
      llamarConPack(carpeta, `${servidor.url}sigue-el-guion`, caso, { elegir: guionFijo.elegir }),
    ]);

    for (const r of [conRepetir, conCorregir, sinSegundo]) assert.deepEqual(r.errores, []);

    // Pidio repetir: sale el audio de si_pide_repetir, del mismo turno del caso.
    assert.deepEqual(
      conRepetir.traza.turnos.map((x) => [x.turno, x.turno_del_caso, x.variante, x.audio]),
      [
        [1, 1, "normal", "audio/escritorio/rut.wav"],
        [2, 1, "repetir", "audio/escritorio/rut-repite.wav"],
      ],
    );
    assert.equal(repetir.vistos[0].turno, 0, "la primera decision es despues del saludo");
    assert.equal(repetir.vistos[0].respuesta, SALUDO);
    assert.match(repetir.vistos[1].respuesta, /repetir/);
    assert.equal(repetir.vistos[1].turno, 1);
    assert.equal(repetir.vistos[2].variante, "repetir");
    assert.equal(repetir.vistos[2].respuestas.length, 3, "las respuestas de toda la llamada, en orden");

    // Lo anoto mal: sale el «No, …» de si_anota_mal.
    assert.deepEqual(
      conCorregir.traza.turnos.map((x) => [x.turno, x.turno_del_caso, x.variante, x.audio]),
      [
        [1, 1, "normal", "audio/escritorio/rut.wav"],
        [2, 1, "corregir", "audio/escritorio/rut-no.wav"],
      ],
    );
    assert.match(conCorregir.traza.turnos[1].respuesta ?? "", /dieciocho/);

    // Lo anoto bien: no hay segundo audio y la llamada cierra.
    assert.equal(sinSegundo.traza.turnos.length, 1);
    assert.equal(sinSegundo.traza.cierre.motivo, "fin");
    for (const llamada of servidor.llamadas) assert.equal(llamada.cliente_hablo_encima, 0);
  });

  it("criterio 5: la rapidez de cada turno sale bien con tiempos conocidos", async (t) => {
    // El agente falso responde `demora_ms` despues del ultimo trozo con voz del cliente.
    // El audio del cliente tiene 500 ms de voz: la rapidez tiene que ser la demora.
    const guion: GuionFalso = {
      saludo: { dice: SALUDO, audio_ms: 400 },
      turnos: [
        { responde: "primera", audio_ms: 400, demora_ms: 1200 },
        { responde: "segunda", audio_ms: 400, demora_ms: 2000 },
        { responde: "se adelanta y despues responde", audio_ms: 400, demora_ms: 600, interrumpe: { a_los_ms: 200, dice: "Ajá", audio_ms: 200 } },
        { transcribe: "frase 4", responde: null },
      ],
      silencio_fin_ms: 400,
    };
    const servidor = await servidorFalsoOSalta(t, guion);
    if (!servidor) return;
    const caso = casoDePrueba("rapidez", [1, 2, 3, 4].map((n) => turnoDePrueba(`rapidez-${n}`)));
    const { traza, errores } = await llamarConPack(carpetaTemporal(t), servidor.url, caso);

    assert.deepEqual(errores, []);
    const [uno, dos, tres, cuatro] = traza.turnos;
    assert.equal(uno.fin_voz_ms, 500);
    const tolerancia = 120;
    assert.ok(uno.rapidez_ms !== null && Math.abs(uno.rapidez_ms - 1200) <= tolerancia, `turno 1: ${uno.rapidez_ms} ms, se esperaban 1200`);
    assert.ok(dos.rapidez_ms !== null && Math.abs(dos.rapidez_ms - 2000) <= tolerancia, `turno 2: ${dos.rapidez_ms} ms, se esperaban 2000`);
    assert.equal(estadoDeRapidez(uno), "medido");
    assert.equal(estadoDeRapidez(dos), "medido");
    // Turno 3: el agente hablo antes de que terminara la voz del cliente.
    assert.equal(tres.adelantado, true);
    assert.equal(tres.rapidez_ms, null);
    assert.equal(estadoDeRapidez(tres), "se-adelanto");
    assert.equal(tres.respuesta?.endsWith("se adelanta y despues responde"), true, "el cliente espero la respuesta de verdad");
    // Turno 4: el agente no responde. La llamada cuelga sin respuesta.
    assert.equal(cuatro.primer_audio_t_ms, null);
    assert.equal(estadoDeRapidez(cuatro), "sin-respuesta");
    assert.equal(traza.cierre.motivo, "sin-respuesta");
  });

  it("guarda las herramientas y nunca el identificador de la conversacion", async (t) => {
    const guion: GuionFalso = {
      saludo: { dice: SALUDO, audio_ms: 400 },
      turnos: [
        { responde: "Ya encontré su cuenta.", audio_ms: 400, herramienta: { nombre: "buscar_cliente", parametros: { rut: "18765432-7" }, clase: "cliente" } },
        { responde: "Le agendé la visita.", audio_ms: 400, herramienta: { nombre: "agendar_visita", parametros: { dia: "2026-12-09" }, clase: "servidor", demora_ms: 200 } },
      ],
      silencio_fin_ms: 400,
    };
    const servidor = await servidorFalsoOSalta(t, guion);
    if (!servidor) return;
    const caso = casoDePrueba("herramientas", [turnoDePrueba("herramientas-1"), turnoDePrueba("herramientas-2")]);
    const { traza, errores } = await llamarConPack(carpetaTemporal(t), servidor.url, caso);

    assert.deepEqual(errores, []);
    const delCliente = deTipo(traza, "client_tool_call");
    assert.equal(delCliente.length, 1);
    assert.deepEqual(delCliente[0].herramienta, { nombre: "buscar_cliente", parametros: { rut: "18765432-7" }, estado: "pedida" });
    assert.equal(delCliente[0].turno, 1);
    assert.equal(servidor.llamadas[0].resultados_de_herramienta.length, 1, "el arnes contesto la herramienta del cliente");
    assert.equal(deTipo(traza, "agent_tool_request")[0].herramienta?.nombre, "agendar_visita");
    assert.equal(deTipo(traza, "agent_tool_response")[0].herramienta?.estado, "success");
    assert.equal(traza.turnos[1].respuesta, "Le agendé la visita.");

    // Todos los eventos llevan su tiempo y van en orden.
    assert.ok(traza.eventos.every((e, i) => typeof e.t_ms === "number" && (i === 0 || e.t_ms >= traza.eventos[i - 1].t_ms)));
    // El servidor falso manda un identificador de conversacion con la forma real: no queda.
    const texto = JSON.stringify(traza);
    assert.doesNotMatch(texto, /conv_[a-z0-9]{16,}/i);
    assert.doesNotMatch(texto, /conversation_id|agent_id/);
    assert.deepEqual(validarTraza(traza), []);
  });

  it("la llamada del wifi con la funcion que elige por defecto: confirma el RUT y el paso se dice tres veces", async (t) => {
    const wifi = leerCasos(path.join(import.meta.dirname, "..", "..", "packs", "cl-base", "guiones")).find((c) => c.id === "wifi") as Caso;
    const responde = (texto: string) => ({ responde: texto, audio_ms: 400, demora_ms: 600 });
    const servidor = await servidorFalsoOSalta(t, {
      saludo: { dice: SALUDO, audio_ms: 400 },
      turnos: [
        responde("Lamento lo del wifi. ¿Me puede dar su RUT?"),
        responde("Su RUT es uno, ocho, siete, seis, cinco, cuatro, tres, dos, guion, siete. ¿Está correcto?"),
        responde("Perfecto. ¿Me da su correo?"),
        responde("Su correo es catalina punto rojas arroba gmail punto com. Primero, desenchufe el router de la corriente."),
        responde("Ahora espere 30 segundos."),
        responde("Vuelva a enchufarlo."),
        responde("Espere 2 minutos, hasta que la luz de internet quede fija."),
        responde("¡Qué bueno! Que tenga buen día."),
      ],
      silencio_fin_ms: 400,
    });
    if (!servidor) return;
    const { traza, errores } = await llamarConPack(carpetaTemporal(t), servidor.url, wifi, { hoy: "2026-12-07", tiempos: { ...tiemposDePrueba, tope_ms: 60_000 } });

    assert.deepEqual(errores, []);
    assert.deepEqual(traza.turnos.map((x) => x.turno_del_caso), [1, 2, 4, 3, 5, 5, 5, 6]);
    assert.deepEqual(traza.turnos.map((x) => x.turno), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(traza.turnos[2].audio, "audio/escritorio/wifi-4-confirma.wav");
    assert.equal(traza.turnos[4].audio, "audio/escritorio/wifi-5-ya.wav");
    assert.equal(traza.cierre.motivo, "fin");
    assert.equal(servidor.llamadas[0].cliente_hablo_encima, 0);
  });

  it("si la funcion que elige falla, cuelga con cierre error y la traza queda valida", async (t) => {
    const servidor = await servidorFalsoOSalta(t, { saludo: { dice: SALUDO, audio_ms: 400 }, turnos: [] });
    if (!servidor) return;
    const caso = casoDePrueba("elige-falla", [turnoDePrueba("elige-falla-1")]);
    const { traza, errores } = await llamarConPack(carpetaTemporal(t), servidor.url, caso, {
      elegir: () => {
        throw new Error("no se que decir");
      },
    });
    assert.deepEqual(errores, []);
    assert.equal(traza.cierre.motivo, "error");
    assert.equal(traza.turnos.length, 0);
    assert.match(String(deTipo(traza, "cuelga")[0].detalle?.razon), /no se que decir/);
  });
});

it("si la plataforma corta antes de anunciar la llamada, no hay traza y se puede intentar de nuevo", async () => {
  // Un adaptador que conecta y se cierra en el acto, sin abrir ningun puerto.
  const adaptador: Adaptador = {
    id: "corta",
    async conectar() {
      return {
        enviarAudio() {},
        eventos: (async function* () {
          yield { tipo: "cerrado" as const, detalle: { code: 1008, reason: "agente no encontrado" } };
        })(),
        async cerrar() {},
      };
    },
  };
  const caso = casoDePrueba("no-parte", [turnoDePrueba("no-parte-1")]);
  await assert.rejects(
    llamar({ adaptador, configuracion: configuracionDePrueba, caso, repeticion: 1, audios: new Map() }),
    (error: Error) => error instanceof LlamadaNoPartio && /1008 agente no encontrado/.test(error.message),
  );
});
