// Los tiempos de una llamada, con un guion de tiempos conocidos (criterio 5 del brief C1).
// Estas pruebas no abren ningun puerto: la prueba contra el servidor falso esta en llamada.test.ts.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Evento } from "../contratos/traza.ts";
import { tonoDePrueba } from "./audio.ts";
import { Reproduccion, armarTurnos, estadoDeRapidez, limitesDeVoz, medirTurno } from "./tiempos.ts";
import type { Envio } from "./tiempos.ts";

test("donde termina la voz dentro de un audio con silencio al final", () => {
  assert.deepEqual(limitesDeVoz(tonoDePrueba(660, 7200)), { inicio_ms: 0, fin_ms: 660 });
  assert.deepEqual(limitesDeVoz(Buffer.concat([Buffer.alloc(300 * 32), tonoDePrueba(500, 800)])), { inicio_ms: 300, fin_ms: 800 });
  assert.deepEqual(limitesDeVoz(Buffer.alloc(32 * 500)), { inicio_ms: null, fin_ms: null });
});

test("el reloj de reproduccion pone cada trozo a la cola del anterior", () => {
  const r = new Reproduccion();
  // El audio llega mucho mas rapido de lo que dura.
  assert.equal(r.llega(1000, 200), 1200);
  assert.equal(r.llega(1010, 200), 1400);
  assert.equal(r.llega(1020, 200), 1600);
  assert.equal(r.total_ms, 600);
  assert.equal(r.sonando(1599), true);
  assert.equal(r.sonando(1600), false);
  // Si llega despues de que termino, parte de nuevo desde que llega.
  assert.equal(r.llega(5000, 100), 5100);
  // Una interrupcion corta lo que quedaba.
  r.corta(5050);
  assert.equal(r.fin, 5050);
  assert.equal(r.sonando(5060), false);
});

test("la rapidez parte en el fin de la voz y termina en el primer audio del agente", () => {
  // El audio del cliente parte a los 4.900 ms y su voz termina a los 6.660 ms de el.
  assert.deepEqual(medirTurno(4900, 6660, [13400, 13500]), { primer_audio_t_ms: 13400, rapidez_ms: 1840, adelantado: false });
  // El agente hablo antes de que terminara la voz: se adelanto, sin segundos.
  assert.deepEqual(medirTurno(4900, 6660, [9000, 13400]), { primer_audio_t_ms: 9000, rapidez_ms: null, adelantado: true });
  // Sin audio del agente: no hay rapidez.
  assert.deepEqual(medirTurno(4900, 6660, []), { primer_audio_t_ms: null, rapidez_ms: null, adelantado: false });
  // Sin saber donde termina la voz: hay primer audio, no hay rapidez.
  assert.deepEqual(medirTurno(4900, null, [13400]), { primer_audio_t_ms: 13400, rapidez_ms: null, adelantado: false });
});

test("como se lee la rapidez de un turno", () => {
  assert.equal(estadoDeRapidez({ rapidez_ms: 1840, adelantado: false, primer_audio_t_ms: 13400 }), "medido");
  assert.equal(estadoDeRapidez({ rapidez_ms: 5000, adelantado: false, primer_audio_t_ms: 13400 }), "medido");
  assert.equal(estadoDeRapidez({ rapidez_ms: 5001, adelantado: false, primer_audio_t_ms: 13400 }), "sin-respuesta", "despues de 5 s cuenta como sin respuesta");
  assert.equal(estadoDeRapidez({ rapidez_ms: null, adelantado: false, primer_audio_t_ms: null }), "sin-respuesta");
  assert.equal(estadoDeRapidez({ rapidez_ms: null, adelantado: true, primer_audio_t_ms: 9000 }), "se-adelanto");
  assert.equal(estadoDeRapidez({ rapidez_ms: null, adelantado: false, primer_audio_t_ms: 13400 }), "sin-medir");
});

test("los turnos de la traza salen de un guion de tiempos conocidos", () => {
  const envios: Envio[] = [
    { audio: "audio/escritorio/rut-01.wav", variante: "normal", turno_del_caso: 1, envio_inicio_t_ms: 1000, dur_ms: 7200, fin_voz_ms: 6660 },
    { audio: "audio/escritorio/rut-01-no.wav", variante: "corregir", turno_del_caso: 1, envio_inicio_t_ms: 20000, dur_ms: 6400, fin_voz_ms: 5800 },
    { audio: "audio/escritorio/rut-02.wav", variante: "normal", envio_inicio_t_ms: 40000, dur_ms: 3000, fin_voz_ms: 2500 },
  ];
  const eventos: Evento[] = [
    { t_ms: 300, tipo: "audio", ms: 2000 },
    { t_ms: 310, tipo: "agent_response", texto: "Hola, habla Antonia." },
    { t_ms: 1000, tipo: "envio_inicio" },
    { t_ms: 9500, tipo: "user_transcript", texto: "Mi RUT es 187065432-7." },
    { t_ms: 9760, tipo: "audio", ms: 200 },
    { t_ms: 9800, tipo: "agent_response", texto: "Entendí uno, ocho, siete, cero…" },
    { t_ms: 20000, tipo: "envio_inicio" },
    { t_ms: 26900, tipo: "user_transcript", texto: "No, mi RUT es 18765432-7." },
    { t_ms: 27550, tipo: "audio", ms: 200 },
    { t_ms: 27600, tipo: "agent_response", texto: "Entonces es uno, ocho, siete, seis…" },
    { t_ms: 40000, tipo: "envio_inicio" },
    { t_ms: 41000, tipo: "audio", ms: 200 },
    { t_ms: 43100, tipo: "audio", ms: 200 },
  ];
  const turnos = armarTurnos(envios, eventos);
  assert.deepEqual(
    turnos.map((t) => [t.turno, t.turno_del_caso, t.variante, t.rapidez_ms, t.adelantado]),
    [
      [1, 1, "normal", 9760 - (1000 + 6660), false],
      [2, 1, "corregir", 27550 - (20000 + 5800), false],
      [3, 3, "normal", null, true],
    ],
  );
  assert.equal(turnos[0].transcrito, "Mi RUT es 187065432-7.");
  assert.equal(turnos[0].respuesta, "Entendí uno, ocho, siete, cero…");
  assert.equal(turnos[1].primer_audio_t_ms, 27550);
  assert.equal(turnos[2].respuesta, null);
});
