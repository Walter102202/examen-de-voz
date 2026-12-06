// El cliente grabado: el microfono que no se detiene, el guion fijo y los audios del caso.

import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { TROZO_BYTES, tonoDePrueba, volumenDb } from "./audio.ts";
import { Microfono, audioDeLaDecision, cargarAudios, rutasDeAudio, seguirElGuion } from "./cliente.ts";
import { carpetaTemporal, casoDePrueba, escribirAudioDePrueba, turnoDePrueba } from "./falso/apoyo-de-pruebas.ts";

test("el microfono envia un trozo de 100 ms cada 100 ms, con audio o con silencio", async () => {
  const t0 = performance.now();
  const reloj = () => performance.now() - t0;
  const trozos: { t: number; bytes: number; voz: boolean }[] = [];
  const marcas: { parte?: number; termina?: number } = {};
  let mic: Microfono;
  const listo = new Promise<void>((resolver) => {
    mic = new Microfono(
      (trozo) => trozos.push({ t: reloj(), bytes: trozo.length, voz: volumenDb(Buffer.from(trozo)) > -40 }),
      reloj,
      () => {
        if (trozos.length === 2) mic.hablar(tonoDePrueba(250), (t) => (marcas.parte = t), (t) => (marcas.termina = t));
        if (trozos.length === 8) {
          mic.detener();
          resolver();
        }
      },
    );
  });
  mic!.partir();
  await listo;

  assert.equal(trozos.length, 8);
  assert.ok(trozos.every((x) => x.bytes === TROZO_BYTES), "todos los trozos pesan 3.200 bytes, aunque el audio no llene el ultimo");
  // Silencio, silencio, tres trozos de voz (250 ms), y silencio de nuevo.
  assert.deepEqual(trozos.map((x) => x.voz), [false, false, true, true, true, false, false, false]);
  // El audio parte en el borde de un trozo y termina cuando sale su ultimo trozo.
  assert.equal(Math.round((marcas.parte ?? NaN) - mic!.inicio), 200);
  assert.equal(Math.round((marcas.termina ?? NaN) - mic!.inicio), 500);
  // Cada trozo sale cuando termina su intervalo, no antes.
  trozos.forEach((x, i) => assert.ok(x.t >= mic!.inicio + (i + 1) * 100 - 1, `el trozo ${i + 1} salio antes de tiempo`));
});

test("el microfono no deja hablar dos audios a la vez", () => {
  const mic = new Microfono(() => {}, () => 0);
  mic.hablar(Buffer.alloc(10), () => {}, () => {});
  assert.throws(() => mic.hablar(Buffer.alloc(10), () => {}, () => {}), /un audio a la vez/);
});

test("el guion fijo dice los turnos en orden y cuelga despues del ultimo", () => {
  const caso = casoDePrueba("guion", [turnoDePrueba("a"), turnoDePrueba("b")]);
  const estado = { caso, variante: "normal" as const, respuesta: "", respuestas: [] };
  assert.deepEqual(seguirElGuion({ ...estado, turno: 0 }), { accion: "enviar", turno: 1, variante: "normal" });
  assert.deepEqual(seguirElGuion({ ...estado, turno: 1 }), { accion: "enviar", turno: 2, variante: "normal" });
  assert.equal(seguirElGuion({ ...estado, turno: 2 }).accion, "colgar");
});

test("el audio de cada decision: normal, repetir y corregir", () => {
  const conReserva = turnoDePrueba("rut", {
    si_pide_repetir: { texto: "Le repito…", audio: "audio/escritorio/rut-repite.wav" },
    si_anota_mal: { texto: "No, es…", audio: "audio/escritorio/rut-no.wav" },
  });
  const caso = casoDePrueba("decision", [conReserva, turnoDePrueba("sin-reserva")]);
  assert.equal(audioDeLaDecision(caso, { accion: "enviar", turno: 1, variante: "normal" }), "audio/escritorio/rut.wav");
  assert.equal(audioDeLaDecision(caso, { accion: "enviar", turno: 1, variante: "repetir" }), "audio/escritorio/rut-repite.wav");
  assert.equal(audioDeLaDecision(caso, { accion: "enviar", turno: 1, variante: "corregir" }), "audio/escritorio/rut-no.wav");
  // Repetir sin audio propio repite el mismo; corregir sin audio propio no se inventa.
  assert.equal(audioDeLaDecision(caso, { accion: "enviar", turno: 2, variante: "repetir" }), "audio/escritorio/sin-reserva.wav");
  assert.throws(() => audioDeLaDecision(caso, { accion: "enviar", turno: 2, variante: "corregir" }), /si_anota_mal/);
  assert.throws(() => audioDeLaDecision(caso, { accion: "enviar", turno: 3, variante: "normal" }), /no tiene turno 3/);
  assert.deepEqual(rutasDeAudio(caso), ["audio/escritorio/rut.wav", "audio/escritorio/rut-repite.wav", "audio/escritorio/rut-no.wav", "audio/escritorio/sin-reserva.wav"]);
});

test("cargar los audios: falla antes de llamar si falta uno, y el caso con ruido hereda el fin de la voz del limpio", (t) => {
  const pack = carpetaTemporal(t);
  const limpio = casoDePrueba("rut-01", [turnoDePrueba("rut-01")]);
  const conRuido = casoDePrueba("rut-01-ruido", [{ texto: "…", audio: "audio/ruido/rut-01.wav" }], { tipo: "aguanta", base: "rut-01", audio: "ruido" });
  escribirAudioDePrueba(pack, "audio/escritorio/rut-01.wav", 600, 1000);
  // El audio con ruido dura lo mismo, pero el ruido tapa el final de la voz.
  escribirAudioDePrueba(pack, "audio/ruido/rut-01.wav", 1000, 1000);

  const propios = cargarAudios(conRuido, pack);
  assert.equal(propios.get("audio/ruido/rut-01.wav")?.fin_voz_ms, 1000);
  const heredados = cargarAudios(conRuido, pack, limpio);
  assert.equal(heredados.get("audio/ruido/rut-01.wav")?.fin_voz_ms, 600);
  assert.equal(heredados.get("audio/ruido/rut-01.wav")?.dur_ms, 1000);

  assert.throws(() => cargarAudios(casoDePrueba("falta", [turnoDePrueba("no-existe")]), pack));
});
