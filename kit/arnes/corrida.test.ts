// Criterio 4 del brief C1: la corrida se reanuda sin repetir llamadas. Contra el servidor
// falso: sin red y sin creditos.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { Adaptador } from "../contratos/adaptador.ts";
import { validarTraza } from "../contratos/traza.ts";
import { adaptadorElevenLabs, LlamadasRealesNoPermitidas } from "./adaptadores/elevenlabs.ts";
import { leerWav } from "./audio.ts";
import { correr, creditosDe, FaltaElTopeDeCreditos, peorCasoMs, planDeCorrida, SIN_GASTO, sumarGastos } from "./corrida.ts";
import type { Gasto, OpcionesDeCorrida } from "./corrida.ts";
import {
  carpetaTemporal,
  casoDePrueba,
  configuracionDePrueba,
  escribirAudiosDe,
  servidorFalsoOSalta,
  tiemposDePrueba,
  turnoDePrueba,
} from "./falso/apoyo-de-pruebas.ts";

const GUION = { saludo: { dice: "Hola, habla Antonia, de Tenca Telecom.", audio_ms: 400 }, turnos: [{ responde: "Anotado.", audio_ms: 400, demora_ms: 600 }], silencio_fin_ms: 400 };

test("criterio 4: la corrida se reanuda sin repetir llamadas", async (t) => {
  const servidor = await servidorFalsoOSalta(t, GUION);
  if (!servidor) return;
  const carpeta = carpetaTemporal(t);
  const pack = path.join(carpeta, "pack");
  const dir = path.join(carpeta, "corridas", "prueba");
  const casos = [casoDePrueba("caso-a", [turnoDePrueba("caso-a")]), casoDePrueba("caso-b", [turnoDePrueba("caso-b")])];
  escribirAudiosDe(pack, casos);
  const opciones = {
    adaptador: adaptadorElevenLabs,
    configuracion: configuracionDePrueba,
    carpetaDelPack: pack,
    casos,
    repeticiones: 2,
    carpeta: dir,
    url: servidor.url,
    tiempos: tiemposDePrueba,
  };

  // Primera vez, con tope de 3 llamadas: hace 3 y deja 1.
  const primera = await correr({ ...opciones, maximo: 3 });
  assert.equal(primera.hechas.length, 3);
  assert.deepEqual(primera.ya_estaban, []);
  assert.deepEqual(primera.sin_hacer, ["caso-b.2"]);
  assert.deepEqual(primera.fallidas, []);
  assert.deepEqual(primera.invalidas, []);
  assert.equal(servidor.llamadas.length, 3);
  assert.ok(servidor.max_a_la_vez <= 2, `nunca mas de dos a la vez (hubo ${servidor.max_a_la_vez})`);

  // Segunda vez: solo la que faltaba.
  const segunda = await correr(opciones);
  assert.deepEqual(segunda.hechas, ["caso-b.2"]);
  assert.equal(segunda.ya_estaban.length, 3);
  assert.equal(servidor.llamadas.length, 4);

  // Tercera vez: nada que hacer, ninguna llamada.
  const tercera = await correr(opciones);
  assert.deepEqual(tercera.hechas, []);
  assert.equal(tercera.ya_estaban.length, 4);
  assert.equal(servidor.llamadas.length, 4);
  assert.ok(planDeCorrida(opciones).every((p) => p.hecha));

  // Lo que quedo en disco, directo en la carpeta de la corrida: una traza valida y la voz del agente en WAV de 16 kHz, mono.
  const archivos = fs.readdirSync(dir).sort();
  assert.deepEqual(
    archivos.filter((a) => a.endsWith(".traza.json")),
    ["caso-a.1.traza.json", "caso-a.2.traza.json", "caso-b.1.traza.json", "caso-b.2.traza.json"],
  );
  assert.ok(!archivos.some((a) => a.endsWith(".tmp")), "no quedan temporales");
  const traza = JSON.parse(fs.readFileSync(path.join(dir, "caso-a.1.traza.json"), "utf8"));
  assert.deepEqual(validarTraza(traza), []);
  assert.equal(traza.configuracion, configuracionDePrueba.id);
  assert.equal(traza.caso, "caso-a");
  assert.equal(traza.repeticion, 1);
  assert.equal(traza.origen, "falso");
  assert.equal(traza.audio_agente, "caso-a.1.agente.wav");
  const voz = leerWav(path.join(dir, traza.audio_agente));
  assert.equal(voz.length / 32, traza.audio_agente_ms, "el WAV trae todo el audio del agente");
});

test("la corrida no parte si falta un audio, y no llama", async (t) => {
  const servidor = await servidorFalsoOSalta(t, GUION);
  if (!servidor) return;
  const carpeta = carpetaTemporal(t);
  const casos = [casoDePrueba("con-audio", [turnoDePrueba("con-audio")]), casoDePrueba("sin-audio", [turnoDePrueba("sin-audio")])];
  escribirAudiosDe(carpeta, casos.slice(0, 1));
  await assert.rejects(
    correr({ adaptador: adaptadorElevenLabs, configuracion: configuracionDePrueba, carpetaDelPack: carpeta, casos, carpeta: path.join(carpeta, "corridas", "prueba"), url: servidor.url }),
    /sin-audio.*no se hizo ninguna llamada|No se hizo ninguna llamada[\s\S]*sin-audio/i,
  );
  assert.equal(servidor.llamadas.length, 0);
});

test("sin LLAMADAS_REALES=si la corrida se detiene y no deja archivos", async (t) => {
  const antes = process.env.LLAMADAS_REALES;
  delete process.env.LLAMADAS_REALES;
  t.after(() => {
    if (antes !== undefined) process.env.LLAMADAS_REALES = antes;
  });
  const carpeta = carpetaTemporal(t);
  const casos = [casoDePrueba("real", [turnoDePrueba("real")])];
  escribirAudiosDe(carpeta, casos);
  const dir = path.join(carpeta, "corridas", "prueba");
  await assert.rejects(
    correr({ adaptador: adaptadorElevenLabs, configuracion: configuracionDePrueba, carpetaDelPack: carpeta, casos, carpeta: dir, tope_creditos: 1_000 }),
    LlamadasRealesNoPermitidas,
  );
  assert.deepEqual(fs.existsSync(dir) ? fs.readdirSync(dir) : [], []);
});

test("contra un agente real, sin tope de creditos la corrida no parte y no conecta", async (t) => {
  const carpeta = carpetaTemporal(t);
  const casos = [casoDePrueba("real", [turnoDePrueba("real")])];
  escribirAudiosDe(carpeta, casos);
  let conexiones = 0;
  const espia: Adaptador = {
    id: "espia",
    conectar: async () => {
      conexiones++;
      throw new Error("no deberia conectar");
    },
  };
  const dir = path.join(carpeta, "corridas", "prueba");
  await assert.rejects(correr({ adaptador: espia, configuracion: configuracionDePrueba, carpetaDelPack: carpeta, casos, carpeta: dir }), FaltaElTopeDeCreditos);
  assert.equal(conexiones, 0);
  assert.equal(fs.existsSync(dir), false);
});

test("el peor caso: un caso de un turno reserva 75 s; el guion del wifi, 195 s (su tope de 180 s en total)", () => {
  const unTurno = casoDePrueba("rut-01", [turnoDePrueba("rut-01")]);
  assert.equal(peorCasoMs(unTurno), 75_000);
  assert.equal(Math.ceil(creditosDe(peorCasoMs(unTurno))), 607);
  const wifi = casoDePrueba("wifi", ["1", "2", "3", "4", "5", "6"].map((n) => turnoDePrueba(`wifi-${n}`)), { objetivo: "conversacion" });
  assert.equal(peorCasoMs(wifi), 195_000);
  assert.equal(Math.ceil(creditosDe(peorCasoMs(wifi))), 1_577);
});

// Con 60 creditos por minuto, un credito es un segundo de conexion: las pruebas no esperan minutos.
const UNO_POR_SEGUNDO = 60;

function opcionesConTres(carpeta: string, url: string): OpcionesDeCorrida {
  const pack = path.join(carpeta, "pack");
  const casos = ["caso-a", "caso-b", "caso-c"].map((id) => casoDePrueba(id, [turnoDePrueba(id)]));
  escribirAudiosDe(pack, casos);
  return {
    adaptador: adaptadorElevenLabs,
    configuracion: configuracionDePrueba,
    carpetaDelPack: pack,
    casos,
    repeticiones: 1,
    carpeta: path.join(carpeta, "corridas", "prueba"),
    url,
    tiempos: tiemposDePrueba,
    creditos_por_minuto: UNO_POR_SEGUNDO,
  };
}

test("el gasto se estima con lo que duro cada llamada, y se suma al de antes", async (t) => {
  const servidor = await servidorFalsoOSalta(t, GUION);
  if (!servidor) return;
  const opciones = opcionesConTres(carpetaTemporal(t), servidor.url);
  const previo: Gasto = { llamadas: 3, minutos: 1.5, creditos: 90 };
  const avisos: Gasto[] = [];
  const r = await correr({ ...opciones, a_la_vez: 1, maximo: 2, creditos_por_minuto: 60_000, gasto_previo: previo, alGastar: (g) => avisos.push(g) });

  assert.equal(r.hechas.length, 2);
  assert.equal(r.gasto.llamadas, 2);
  assert.ok(r.gasto.minutos > 0);
  // Con 60.000 creditos por minuto, un credito es un milisegundo: los creditos son la duracion real.
  assert.ok(Math.abs(r.gasto.creditos - r.gasto.minutos * 60_000) <= 601, `${r.gasto.creditos} creditos y ${r.gasto.minutos} minutos`);
  // Cada llamada al falso dura mucho menos que su peor caso.
  assert.ok(r.gasto.creditos < 2 * peorCasoMs(opciones.casos[0], tiemposDePrueba));
  assert.deepEqual(r.gasto_total, sumarGastos(previo, r.gasto));
  assert.deepEqual(avisos.map((g) => g.llamadas), [4, 5], "avisa despues de cada llamada, con el total");
  assert.deepEqual(avisos.at(-1), r.gasto_total);
  assert.equal(r.tope_de_creditos_alcanzado, false);
});

test("no abre una llamada que, a su duracion maxima, podria pasarse del tope", async (t) => {
  const servidor = await servidorFalsoOSalta(t, GUION);
  if (!servidor) return;
  const opciones = opcionesConTres(carpetaTemporal(t), servidor.url);
  const peor = creditosDe(peorCasoMs(opciones.casos[0], tiemposDePrueba), UNO_POR_SEGUNDO);

  // Un tope justo para una llamada: con lo que gasto la primera, la segunda podria pasarse.
  const una = await correr({ ...opciones, tope_creditos: peor });
  assert.equal(una.hechas.length, 1);
  assert.equal(una.sin_hacer.length, 2);
  assert.equal(una.tope_de_creditos_alcanzado, true);
  assert.equal(servidor.llamadas.length, 1);
  assert.equal(una.gasto.llamadas, 1);

  // Al reanudar con el mismo tope, cuenta lo ya gastado en la carpeta: no abre ninguna.
  const ninguna = await correr({ ...opciones, tope_creditos: peor, gasto_previo: una.gasto_total });
  assert.deepEqual(ninguna.hechas, []);
  assert.equal(ninguna.tope_de_creditos_alcanzado, true);
  assert.deepEqual(ninguna.gasto, SIN_GASTO);
  assert.deepEqual(ninguna.gasto_total, una.gasto_total);
  assert.equal(servidor.llamadas.length, 1);

  // Un tope menor que el peor caso de una llamada: no abre ninguna.
  const menor = await correr({ ...opciones, carpeta: path.join(opciones.carpeta, "..", "otra"), tope_creditos: peor - 1 });
  assert.deepEqual(menor.hechas, []);
  assert.equal(menor.tope_de_creditos_alcanzado, true);
  assert.equal(servidor.llamadas.length, 1);
});

test("el tope reserva el peor caso de cada llamada en curso: con lugar para una, van de a una", async (t) => {
  const deAUna = await servidorFalsoOSalta(t, GUION);
  const deADos = await servidorFalsoOSalta(t, GUION);
  if (!deAUna || !deADos) return;
  const carpeta = carpetaTemporal(t);
  const opciones = opcionesConTres(carpeta, deAUna.url);
  const peor = creditosDe(peorCasoMs(opciones.casos[0], tiemposDePrueba), UNO_POR_SEGUNDO);

  const a = await correr({ ...opciones, maximo: 2, tope_creditos: peor * 1.5 });
  assert.equal(a.hechas.length, 2, "cada llamada gasta poco: caben las dos, una despues de otra");
  assert.equal(deAUna.max_a_la_vez, 1);

  const b = await correr({ ...opciones, maximo: 2, carpeta: path.join(carpeta, "corridas", "otra"), url: deADos.url, tope_creditos: peor * 2 });
  assert.equal(b.hechas.length, 2);
  assert.equal(deADos.max_a_la_vez, 2);
});

test("mas de dos llamadas a la vez no se permite", async () => {
  await assert.rejects(
    correr({ adaptador: adaptadorElevenLabs, configuracion: configuracionDePrueba, carpetaDelPack: ".", casos: [], carpeta: ".", a_la_vez: 3 }),
    /1 o 2/,
  );
});
