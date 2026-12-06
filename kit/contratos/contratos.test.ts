import assert from "node:assert/strict";
import { test } from "node:test";

import { validarCaso } from "./caso.ts";
import { buscarIdentificadores, tieneIdentificador } from "./comun.ts";
import { validarConfiguracion } from "./configuracion.ts";
import { probarEjemplos, validarCorrector } from "./corrector.ts";
import type { Corrector } from "./corrector.ts";
import { casoMinimo, configuracionMinima, indiceMinimo, packMinimo, resultadosMinimos, trazaMinima, veredictoMinimo } from "./ejemplos/minimos.ts";
import { validarPack } from "./pack.ts";
import { etiquetaDe, validarIndice, validarResultados } from "./resultados.ts";
import { validarTraza } from "./traza.ts";
import { validarVeredicto } from "./veredicto.ts";

// Se arma al correr: en el codigo no se escribe ningun identificador.
const identificadorFalso = "agent_" + "0123456789abcdefghij";

test("los ejemplos minimos cumplen su formato", () => {
  assert.deepEqual(validarCaso(casoMinimo), []);
  assert.deepEqual(validarConfiguracion(configuracionMinima), []);
  assert.deepEqual(validarTraza(trazaMinima), []);
  assert.deepEqual(validarVeredicto(veredictoMinimo), []);
  assert.deepEqual(validarResultados(resultadosMinimos), []);
  assert.deepEqual(validarIndice(indiceMinimo), []);
  assert.deepEqual(validarPack(packMinimo), []);
});

test("el pack: momentos con id unico y casos de 1 o mas; no exige que sumen 100", () => {
  const repetido = { ...packMinimo, momentos: [{ id: "rut", nombre: "RUT", casos: 16 }, { id: "rut", nombre: "RUT", casos: 1 }] };
  assert.ok(validarPack(repetido).some((e) => e.includes("repetido")));
  assert.ok(validarPack({ ...packMinimo, momentos: [] }).some((e) => e.startsWith("momentos:")));
  assert.ok(validarPack({ ...packMinimo, momentos: [{ id: "rut", nombre: "RUT", casos: 0 }] }).some((e) => e.includes("casos")));
  assert.ok(validarPack({ ...packMinimo, repeticiones: 0 }).some((e) => e.startsWith("repeticiones:")));
  assert.ok(validarPack({ ...packMinimo, hoy: "7 de diciembre" }).some((e) => e.startsWith("hoy:")));
  assert.ok(validarPack({ ...packMinimo, hoy: "2026-02-30" }).some((e) => e.startsWith("hoy:")));
  assert.deepEqual(validarPack({ ...packMinimo, momentos: [{ id: "propio", nombre: "Mi fila", casos: 5 }] }), []);
});

test("un caso que aguanta necesita su caso limpio", () => {
  const errores = validarCaso({ ...casoMinimo, tipo: "aguanta", base: null });
  assert.ok(errores.some((e) => e.startsWith("base:")));
});

test("un dato dictado apunta a un turno que existe", () => {
  const errores = validarCaso({ ...casoMinimo, datos: [{ corrector: "rut", valor: "18765432-7", turno: 2, valido: true }] });
  assert.ok(errores.some((e) => e.includes("datos[0].turno")));
});

test("una traza con un identificador no pasa", () => {
  const conIdentificador = { ...trazaMinima, eventos: [{ t_ms: 1, tipo: "metadata", detalle: { conversation_id: "x", agente: identificadorFalso } }] };
  const errores = validarTraza(conIdentificador);
  assert.ok(errores.some((e) => e.includes("identificador")));
});

test("los nombres de los eventos no se confunden con identificadores", () => {
  assert.equal(tieneIdentificador("agent_response"), false);
  assert.equal(tieneIdentificador("agent_tool_response"), false);
  assert.equal(tieneIdentificador(identificadorFalso), true);
  assert.deepEqual(buscarIdentificadores(trazaMinima), []);
});

test("los eventos de una traza van en orden", () => {
  const desordenada = { ...trazaMinima, eventos: [{ t_ms: 10, tipo: "abierto" }, { t_ms: 5, tipo: "cerrado" }] };
  assert.ok(validarTraza(desordenada).some((e) => e.includes("va antes")));
});

test("un objetivo juzgado lleva razon y juez; uno sin juzgar, no", () => {
  const sinRazon = { ...veredictoMinimo, objetivo: { estado: "no-cumplio", razon: null, turno: null, juez: null } };
  assert.ok(validarVeredicto(sinRazon).length >= 2);
  const sinJuzgar = { ...veredictoMinimo, objetivo: { estado: "sin-juzgar", razon: null, turno: null, juez: null } };
  assert.deepEqual(validarVeredicto(sinJuzgar), []);
});

test("solo la base no tiene referencia", () => {
  const errores = validarConfiguracion({ ...configuracionMinima, cambia: "modelo", referencia: null });
  assert.ok(errores.some((e) => e.startsWith("referencia:")));
});

test("las etiquetas siguen los cortes decididos", () => {
  assert.equal(etiquetaDe(100).clave, "listo");
  assert.equal(etiquetaDe(90).clave, "listo");
  assert.equal(etiquetaDe(89).clave, "casi");
  assert.equal(etiquetaDe(75).clave, "casi");
  assert.equal(etiquetaDe(74).clave, "demo");
  assert.equal(etiquetaDe(50).clave, "demo");
  assert.equal(etiquetaDe(49).clave, "reprobado");
  assert.equal(etiquetaDe(0).clave, "reprobado");
});

test("sin puntaje no hay etiqueta", () => {
  const sinJuzgar = { ...resultadosMinimos, puntaje: { ...resultadosMinimos.puntaje, valor: null } };
  assert.ok(validarResultados(sinJuzgar).some((e) => e.startsWith("puntaje:")));
});

test("un corrector sin ejemplos no carga, salvo que este pendiente", () => {
  const base: Corrector = {
    id: "prueba",
    extraer: (texto) => (texto.includes("7") ? [{ valor: "7", fragmento: "7" }] : []),
    normalizar: (v) => v.trim(),
    revisar: (esperado, extraido) => esperado === extraido,
    ejemplos: [],
  };
  assert.ok(validarCorrector(base).length > 0);
  assert.deepEqual(validarCorrector({ ...base, pendiente: true }), []);
  const completo: Corrector = {
    ...base,
    ejemplos: [
      { nombre: "lo trae", texto: "es el 7", esperado: "7", pasa: true },
      { nombre: "no lo trae", texto: "no sé", esperado: "7", pasa: false },
    ],
  };
  assert.deepEqual(validarCorrector(completo), []);
  assert.deepEqual(probarEjemplos(completo), []);
});
