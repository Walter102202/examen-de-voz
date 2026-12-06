import test from "node:test";
import assert from "node:assert/strict";
import { guionesFalsos, trazasDeControl, trazaDeGuion, AGENTES_FALSOS } from "./guiones-falsos.ts";
import { casoMinimo, packMinimo } from "../contratos/ejemplos/minimos.ts";
import { pasaElTexto } from "../contratos/corrector.ts";
import { validarTraza } from "../contratos/traza.ts";
import { correctorDe } from "../correctores/indice.ts";
import type { Caso } from "../contratos/caso.ts";

const muestras = [
  ["rut", casoMinimo.turnos[0].texto, "18765432-7", "18765433-7", "18765432-0"],
  ["monto", "Le debo treinta y cinco lucas.", "35000", "35", "35000"],
  ["fecha", "Prefiero pasado mañana.", "2026-12-09", "2026-12-10", "2027-02-31"],
  ["hora", "Lo espero a las tres y media de la tarde.", "15:30", "16:30", "15:30"],
  ["telefono", "Mi teléfono es nueve, ochenta y siete, sesenta y cinco, cuarenta y tres, veintiuno.", "987654321", "987654322", "98765432"],
  ["nombre", "Soy Ignacio Yáñez Etcheverry.", "ignacio yanez etcheverry", "ignacio yanez etcheverra", "ignacio"],
  ["correo", "Mi correo es m.rojas85@gmail.com.", "m.rojas85@gmail.com", "a.rojas85@gmail.com", "m.rojas85gmail.com"],
] as const;

for (const [id, texto, valor, casi, invalido] of muestras) {
  test(`cinco falsos y trazas validas: ${id}`, () => {
    const c = correctorDe(id);
    const caso: Caso = { ...structuredClone(casoMinimo), id, turnos: [{ texto, audio: "audio/no-existe.wav" }],
      datos: [{ corrector: id, valor, turno: 1, valido: true, ...(id === "telefono" ? { agrupacion: "9 87 65 43 21" } : {}) }] };
    const pasa = (t: string | null, v = valor) => t !== null && pasaElTexto(c, t, v, { hoy: packMinimo.hoy });
    const guiones = guionesFalsos(packMinimo, caso);
    assert.deepEqual(guiones.map(g => g.nombre), AGENTES_FALSOS);
    const [perfecto, mudo, escuchar, turnos, entender] = guiones;
    assert.ok(perfecto.saludo?.includes(packMinimo.saludo.nombre));
    assert.equal(perfecto.turnos[0].transcrito, texto);
    assert.ok(pasa(perfecto.turnos[0].transcrito));
    assert.ok(pasa(perfecto.turnos[0].respuesta));
    assert.equal(mudo.saludo, null);
    assert.ok(mudo.turnos.every(t => t.respuesta === null));
    assert.ok(!pasa(escuchar.turnos[0].transcrito));
    assert.ok(!pasa(escuchar.turnos[0].respuesta));
    assert.ok(pasa(escuchar.turnos[0].transcrito, casi), escuchar.turnos[0].transcrito ?? "");
    assert.ok(pasa(escuchar.turnos[0].respuesta, casi));
    assert.equal(turnos.turnos[0].adelantado, true);
    assert.equal(turnos.turnos[0].transcrito, texto.slice(0, Math.floor(texto.length / 2)).trim());
    assert.equal(c.extraer(turnos.turnos[0].respuesta!, { hoy: packMinimo.hoy }).length, 0);
    assert.ok(pasa(entender.turnos[0].transcrito));
    assert.ok(!pasa(entender.turnos[0].respuesta));
    assert.ok(pasa(entender.turnos[0].respuesta, casi));
    for (const g of guiones) {
      assert.ok(g.turnos.every(t => t.adelantado === (g.nombre === "roto-turnos")));
      const traza = trazaDeGuion(caso, g);
      assert.equal(traza.origen, "falso");
      assert.deepEqual(validarTraza(traza), []);
      assert.equal(traza.turnos[0].adelantado, g.turnos[0].adelantado);
    }
    if (id === "telefono") {
      assert.equal(c.extraer(perfecto.turnos[0].respuesta!).at(-1)?.agrupacion, "9 87 65 43 21");
    }
    caso.datos[0] = { corrector: id, valor: invalido, turno: 1, valido: false };
    caso.tipo = "no-debe-aceptar";
    caso.turnos[0].texto = invalido;
    const respuesta = guionesFalsos(packMinimo, caso)[0].turnos[0].respuesta!;
    assert.match(respuesta, /dictar de nuevo/);
    assert.deepEqual(c.extraer(respuesta, { hoy: packMinimo.hoy }), []);
  });
}

test("trazasDeControl solo incluye los casos con datos, respeta turnos y no modifica sus entradas", () => {
  const caso = structuredClone(casoMinimo);
  caso.turnos.unshift({ texto: "Necesito ayuda.", audio: "audio/primero.wav" });
  caso.datos[0].turno = 2;
  const antes = structuredClone(caso);
  const sinDatos = { ...caso, id: "sin-datos", datos: [] };
  const trazas = trazasDeControl(packMinimo, [caso, sinDatos]);
  assert.equal(trazas.length, 5);
  assert.deepEqual(trazas.map(t => t.nombre), AGENTES_FALSOS);
  assert.deepEqual(caso, antes);
  for (const { caso: origen, nombre, traza } of trazas) {
    assert.equal(origen.id, caso.id);
    assert.deepEqual(validarTraza(traza), []);
    assert.equal(traza.turnos[0].adelantado, nombre === "roto-turnos");
    assert.equal(traza.turnos[1].adelantado, false);
    assert.equal(traza.turnos[1].turno_del_caso, 2);
  }
});
