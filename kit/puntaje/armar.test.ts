import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { casoMinimo, configuracionMinima, trazaMinima, veredictoMinimo, resultadosMinimos, indiceMinimo } from "../contratos/ejemplos/minimos.ts";
import { validarIndice, validarResultados } from "../contratos/resultados.ts";
import type { Caso } from "../contratos/caso.ts";
import type { Traza } from "../contratos/traza.ts";
import { SIN_JUZGAR } from "../contratos/veredicto.ts";
import type { Veredicto } from "../contratos/veredicto.ts";
import { armarResultados, armarIndice } from "./armar.ts";

const { generado, alcance } = resultadosMinimos;
const nombres = { rut: "RUT" };
const armar = (casos: Caso[], trazas: Traza[], veredictos: Veredicto[]) =>
  armarResultados(configuracionMinima, casos, trazas, veredictos, nombres, alcance, generado);
const lasTres = [1, 2, 3].map(repeticion => ({ ...trazaMinima, repeticion }));
const veredictosTres = [1, 2, 3].map(repeticion => ({ ...veredictoMinimo, repeticion }));

test("el ejemplo minimo tiene una llamada de tres: no se puede declarar cumplido", () => {
  const resultado = armar([casoMinimo], [trazaMinima], [veredictoMinimo]);
  const esperado = structuredClone(resultadosMinimos);
  // Criterios 1, 4, 5, 7 y 13 prevalecen sobre la discrepancia del fixture.
  esperado.puntaje = { valor: null, margen: null, etiqueta: null, cruza_corte: false, aviso: null,
    casos: 1, rendidos: 0, juzgados: 0, cumplidos: 0, promedio: null };
  esperado.casos[0].estado = "sin-rendir";
  // resultadosMinimos trae las tres llamadas (minimos.ts, desde las 05:15); aquí se rindió solo la primera.
  esperado.casos[0].llamadas = esperado.casos[0].llamadas.slice(0, 1);
  esperado.estado = "parcial";
  esperado.saludo = { llamadas: 1, pasaron: 1 };
  esperado.rapidez.turnos = 1;
  esperado.momentos[0].primera_respuesta = { bien: 1, repitio: 0, mal: 0 };
  esperado.casos[0].a_la_primera = false;
  esperado.casos[0].al_final = false;
  Object.assign(esperado.momentos[0], { rendidos: 0, cumplidos: null, a_la_primera: 0, al_final: 0 });
  assert.deepEqual(resultado, esperado);
  assert.deepEqual(validarResultados(resultado), []);
});

test("con las tres llamadas, el ejemplo si alcanza 100 y el indice conserva todos los campos", () => {
  const resultado = armar([casoMinimo], lasTres, veredictosTres);
  assert.deepEqual(resultado.puntaje, resultadosMinimos.puntaje);
  assert.equal(resultado.estado, "rendido");
  assert.deepEqual(resultado.casos[0].llamadas, [1, 2, 3].map(repeticion => ({ ...resultadosMinimos.casos[0].llamadas[0], repeticion })));
  assert.deepEqual(resultado.saludo, { llamadas: 3, pasaron: 3 });
  assert.deepEqual(validarResultados(resultado), []);
  const indice = armarIndice([resultado], indiceMinimo.pack, indiceMinimo.base, alcance, generado);
  assert.deepEqual(indice, { ...indiceMinimo, configuraciones: [{ ...indiceMinimo.configuraciones[0], estado: "rendido" }] });
  assert.deepEqual(validarIndice(indice), []);
  const otra = { ...configuracionMinima, id: "otra", referencia: configuracionMinima.id };
  const conPendiente = armarIndice([resultado], indiceMinimo.pack, indiceMinimo.base, alcance, generado, [configuracionMinima, otra]);
  assert.deepEqual(conPendiente.configuraciones[1], {
    ...resultado.configuracion, id: "otra", referencia: configuracionMinima.id, estado: "sin-rendir", archivo: "otra.json",
    puntaje: null, margen: null, etiqueta: null, cruza_corte: false, rapidez_mediana_ms: null, lento_de_veinte_ms: null, frente_a_referencia: null,
  });
  assert.deepEqual(validarIndice(conPendiente), []);
});

test("una corrida parcial separa casos completos, juicio y promedio por llamada", () => {
  const casos = [casoMinimo, { ...casoMinimo, id: "falla" }, { ...casoMinimo, id: "sin-juez" }, { ...casoMinimo, id: "sin-rendir" }];
  const trazas = [...lasTres, ...lasTres.map(t => ({ ...t, caso: "falla" })), ...lasTres.map(t => ({ ...t, caso: "sin-juez" })),
    { ...trazaMinima, caso: "sin-rendir" }, trazaMinima, { ...trazaMinima, configuracion: "otra" }];
  const veredictos = [...veredictosTres,
    ...veredictosTres.map(v => ({ ...v, caso: "falla", objetivo: v.repeticion === 2 ? { ...v.objetivo, estado: "no-cumplio" as const } : v.objetivo,
      capa: v.repeticion === 2 ? "hablar" as const : null })),
    { ...veredictoMinimo, caso: "sin-rendir" },
    { ...veredictoMinimo, configuracion: "otra", objetivo: SIN_JUZGAR }];
  const r = armar(casos, trazas, veredictos);
  assert.deepEqual(r.casos.map(c => c.estado), ["cumple", "no-cumple", "sin-juzgar", "sin-rendir"]);
  assert.equal(r.estado, "parcial");
  assert.equal(r.puntaje.valor, 50);
  assert.equal(r.puntaje.promedio, 600 / 7);
  assert.equal(r.puntaje.casos, 4);
  assert.equal(r.puntaje.rendidos, 3);
  assert.equal(r.puntaje.juzgados, 2);
  assert.equal(r.puntaje.cumplidos, 1);
  assert.deepEqual(r.capas, { escuchar: 0, turnos: 0, entender: 0, hablar: 1, sin_capa: 0 });
  assert.deepEqual(r.momentos[0].capas, r.capas);
  assert.deepEqual(r.saludo, { llamadas: 7, pasaron: 7 });
  assert.equal(r.rapidez.turnos, 10);
  assert.deepEqual(validarResultados(r), []);
  const vacio = armar(casos, [], []);
  assert.equal(vacio.estado, "sin-rendir");
  assert.equal(vacio.puntaje.valor, null);
  assert.equal(vacio.puntaje.promedio, null);
  assert.deepEqual(validarResultados(vacio), []);
});

test("se conservan los reintentos de un mismo turno del caso y el detalle de una llamada", () => {
  const turno = trazaMinima.turnos[0];
  const traza: Traza = { ...trazaMinima, turnos: [
    { ...turno, turno: 3, turno_del_caso: 2, respuesta: "tercera respuesta" },
    { ...turno, turno: 1, turno_del_caso: 1 },
    { ...turno, turno: 2, turno_del_caso: 1, variante: "corregir", transcrito: "No, correccion", respuesta: "segunda respuesta" },
  ] };
  const r = armar([casoMinimo], [traza], [veredictoMinimo]);
  const llamada = r.casos[0].llamadas[0];
  assert.deepEqual(llamada, { ...resultadosMinimos.casos[0].llamadas[0], turnos: [
    { transcrito: turno.transcrito, respuesta: turno.respuesta },
    { transcrito: "No, correccion", respuesta: "segunda respuesta" },
    { transcrito: turno.transcrito, respuesta: "tercera respuesta" },
  ] });
  assert.deepEqual(validarResultados(r), []);
});

test("las 69 llamadas grabadas sin juicio: estados, momentos y formatos", () => {
  const raiz = join(import.meta.dirname, "../contratos/ejemplos");
  const leer = <T>(ruta: string): T => JSON.parse(readFileSync(ruta, "utf8"));
  const casos = readdirSync(join(raiz, "casos")).map(f => leer<Caso>(join(raiz, "casos", f)));
  const carpeta = join(raiz, "grabadas");
  const resultados = readdirSync(carpeta).map(id => {
    const trazas = readdirSync(join(carpeta, id)).filter(f => f.endsWith(".traza.json")).map(f => leer<Traza>(join(carpeta, id, f)));
    const idCasos = new Set(trazas.map(t => t.caso));
    const escogidos = casos.filter(c => idCasos.has(c.id));
    const r = armarResultados({ ...configuracionMinima, id }, escogidos, trazas, [], {}, alcance, generado);
    assert.equal(r.estado, "rendido", id);
    assert.equal(r.puntaje.valor, null);
    assert.equal(r.puntaje.promedio, null);
    assert.equal(r.puntaje.juzgados, 0);
    assert.equal(r.puntaje.rendidos, escogidos.length);
    assert.ok(r.casos.every(c => c.estado === "sin-juzgar"));
    assert.equal(r.casos.flatMap(c => c.llamadas).length, trazas.length);
    assert.equal(r.momentos.reduce((n, m) => n + m.rendidos, 0), escogidos.length);
    assert.ok(r.momentos.every(m => m.cumplidos === null));
    if (id.startsWith("grabada-14-")) {
      assert.deepEqual(Object.fromEntries(r.momentos.map(m => [m.momento, m.rendidos])),
        { rut: 9, plata: 6, fecha: 3, telefono: 6, datos: 6 });
    }
    assert.deepEqual(validarResultados(r), []);
    return r;
  });
  assert.equal(resultados.flatMap(r => r.casos.flatMap(c => c.llamadas)).length, 69);
  assert.deepEqual(validarIndice(armarIndice(resultados, "grabadas", resultados[0].configuracion.id, alcance, generado)), []);
});

test("las primeras respuestas observadas de dos turnos se agregan sin inventar un juicio", () => {
  const raiz = join(import.meta.dirname, "../contratos/ejemplos");
  const leer = <T>(ruta: string): T => JSON.parse(readFileSync(ruta, "utf8"));
  const esperado = leer<{ dos_turnos: { traza: string; caso: string; repeticion: number; primera_respuesta: "bien" | "mal" | "repitio" }[] }>(join(raiz, "esperado.json"));
  const trazas = esperado.dos_turnos.map(e => leer<Traza>(join(raiz, "grabadas", e.traza)));
  const casos = [...new Set(trazas.map(t => t.caso))].map(id => leer<Caso>(join(raiz, "casos", id + ".json")));
  // Solo se prueba el agregador: las primeras respuestas son las observadas
  // en el fixture, no son veredictos calculados por los correctores.
  const veredictos: Veredicto[] = esperado.dos_turnos.map(e => ({
    ...veredictoMinimo, caso: e.caso, configuracion: "grabada-18", repeticion: e.repeticion,
    objetivo: SIN_JUZGAR, primera_respuesta: e.primera_respuesta, al_final: null, datos: [],
    saludo: { estado: "sin-evaluar", motivo: null }, rapidez: [],
  }));
  const r = armarResultados({ ...configuracionMinima, id: "grabada-18" }, casos, trazas, veredictos, nombres, alcance, generado);
  assert.equal(r.puntaje.valor, null);
  assert.equal(r.momentos[0].rendidos, 2);
  assert.equal(r.momentos[0].a_la_primera, 0);
  // Informe 18: en «lo anotó mal», la llamada 1 anotó mal y las llamadas 3 y 5 anotaron bien (el «No» lo forzaba el guion).
  assert.deepEqual(r.momentos[0].primera_respuesta, { bien: 2, repitio: 2, mal: 1 });
  assert.deepEqual(validarResultados(r), []);
});
