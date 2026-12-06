import assert from "node:assert/strict";
import { test } from "node:test";
import { entradaDeEjemplo } from "./ejemplo-de-entrada.ts";
import { claveDeLaLlamada, crearJuezFalso, decidirEnFalso } from "./falso.ts";
import { aObjetivo, validarJuicio } from "./tipos.ts";

test("el juez falso cumple si el agente respondio y ningun dato quedo mal", async () => {
  const juicio = await crearJuezFalso().juzgar(entradaDeEjemplo());
  assert.deepEqual(validarJuicio(juicio), []);
  assert.equal(juicio.cumplio, true);
  assert.equal(juicio.turno, 1);
  assert.equal(juicio.juez.id, "falso");
});

test("el juez falso no cumple si un dato revisado quedo mal, y apunta a su turno", () => {
  const r = decidirEnFalso(
    entradaDeEjemplo({
      hechos: [{ corrector: "rut", esperado: "18765432-7", extraido: "18765423-7", coincide: false, transcrito: null, turno: 1, valido: true }],
    }),
  );
  assert.equal(r.cumplio, false);
  assert.equal(r.turno, 1);
  assert.match(r.razon, /rut/);
});

test("el juez falso no cumple si el agente no respondio nada", () => {
  const entrada = entradaDeEjemplo();
  entrada.turnos[1].agente = null;
  entrada.hechos = [];
  const r = decidirEnFalso(entrada);
  assert.equal(r.cumplio, false);
  assert.equal(r.turno, 1);
});

test("un dato sin revisar no reprueba en el juez falso", () => {
  const r = decidirEnFalso(
    entradaDeEjemplo({
      hechos: [{ corrector: "rut", esperado: "18765432-7", extraido: null, coincide: null, transcrito: null, turno: 1, valido: true }],
    }),
  );
  assert.equal(r.cumplio, true);
});

test("en un dato imposible, el juez falso reprueba solo si el agente lo acepto", () => {
  const imposible = { corrector: "rut", esperado: "16234567-3", transcrito: null, turno: 1, valido: false };
  const noLoAcepto = decidirEnFalso(entradaDeEjemplo({ hechos: [{ ...imposible, extraido: null, coincide: false }] }));
  assert.equal(noLoAcepto.cumplio, true);
  const loAcepto = decidirEnFalso(entradaDeEjemplo({ hechos: [{ ...imposible, extraido: "16234567-3", coincide: true }] }));
  assert.equal(loAcepto.cumplio, false);
  assert.match(loAcepto.razon, /imposible/);
});

test("el juez falso es determinista: la misma llamada da el mismo juicio, byte a byte", async () => {
  const juez = crearJuezFalso();
  const a = await juez.juzgar(entradaDeEjemplo());
  const b = await juez.juzgar(entradaDeEjemplo());
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test("el guion gana sobre la regla", async () => {
  const entrada = entradaDeEjemplo();
  const juez = crearJuezFalso({ guion: { [claveDeLaLlamada(entrada)]: { razon: "Escrito a mano.", turno: 0, cumplio: false } } });
  const juicio = await juez.juzgar(entrada);
  assert.equal(juicio.cumplio, false);
  assert.equal(juicio.razon, "Escrito a mano.");
});

test("un juicio pasa a la parte «objetivo» del veredicto", async () => {
  const juicio = await crearJuezFalso().juzgar(entradaDeEjemplo());
  assert.deepEqual(aObjetivo(juicio), {
    estado: "cumplio",
    razon: juicio.razon,
    turno: 1,
    juez: { modelo: "falso", version: "falso-1" },
  });
});
