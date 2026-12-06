// Prueba de informar.ts con corridas armadas a mano en una carpeta temporal. Sin red y sin creditos:
// los juicios los pone el juez falso.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Configuracion } from "../contratos/configuracion.ts";
import { casoMinimo, configuracionMinima, packMinimo, resultadosMinimos, trazaMinima, trazasMinimas, veredictosMinimos } from "../contratos/ejemplos/minimos.ts";
import { PROPIO, validarIndice, validarResultados } from "../contratos/resultados.ts";
import type { Traza } from "../contratos/traza.ts";
import { crearJuezFalso } from "../juez/falso.ts";
import { juzgarUnaVez, rutaDelJuicio } from "../juez/guardar.ts";
import { entradaDelJuez } from "../juez/entrada.ts";
import { ErrorDeCarga } from "../pack/cargar.ts";
import {
  armarInformeDeCorrida,
  armarInformeDeTodas,
  FALTA_EL_VEREDICTO,
  informarCorrida,
  informarTodas,
  leerArgumentos,
} from "./informar.ts";
import type { ArmarVeredicto } from "./informar.ts";

const GENERADO = "2026-12-06T05:00:00-03:00";
const PROMPT = "Eres la asistente de una compañía de internet. Pide el RUT y repítelo para confirmarlo.";
const COMANDO = join(import.meta.dirname, "informar.ts");

const config = (cambios: Partial<Configuracion>): Configuracion => ({ ...configuracionMinima, ...cambios });
const CONFIGURACIONES: Record<string, Configuracion> = {
  "simple/1-base.yaml": configuracionMinima,
  "simple/2-turno-apurado.yaml": config({ id: "simple-2-turno-apurado", numero: 2, nombre: "Turno apurado", turno: "apurado", cambia: "turno", referencia: "simple-1-base", agente: "simple-2-turno-apurado" }),
  "simple/3-proxy.yaml": config({ id: "simple-3-proxy", numero: 3, nombre: "Por el proxy", alojamiento: "proxy", cambia: "alojamiento", referencia: "simple-1-base", agente: "simple-3-proxy" }),
  "detallado/1-base.yaml": config({ id: "detallado-1-base", prompt: "detallado", archivo_del_prompt: "configuraciones/prompts/detallado.md", agente: "detallado-1-base" }),
};

type Escenario = { raiz: string; pack: string; corridas: string; configuraciones: string; salida: string; carpetaDe: (configuracion: string) => string };

function guardarTraza(carpeta: string, traza: Traza): string {
  mkdirSync(carpeta, { recursive: true });
  const ruta = join(carpeta, `${traza.caso}.${traza.repeticion}.traza.json`);
  writeFileSync(ruta, JSON.stringify(traza, null, 2));
  return ruta;
}

function guardarCorrida(carpeta: string, pack: string, configuracion: string): void {
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, "corrida.json"), JSON.stringify({ pack, configuracion, prompt: "configuraciones/prompts/simple.md" }));
}

/**
 * Un pack de un caso (rut-01, tres repeticiones) y una conversacion aparte, cuatro configuraciones y tres corridas:
 *   corridas/simple-1-base           tres llamadas, las tres cumplen; mas una de la conversacion y una de un caso fuera del pack
 *   corridas/apurado-de-la-manana    simple-2-turno-apurado: tres llamadas, la segunda no cumple
 *   corridas/simple-3-proxy          tres llamadas, la tercera sin juicio
 *   detallado-1-base                 sin corrida
 */
async function armarEscenario(): Promise<Escenario> {
  const raiz = mkdtempSync(join(tmpdir(), "informar-"));
  const carpetas: Record<string, string> = {
    "simple-1-base": join(raiz, "corridas", "simple-1-base"),
    "simple-2-turno-apurado": join(raiz, "corridas", "apurado-de-la-manana"),
    "simple-3-proxy": join(raiz, "corridas", "simple-3-proxy"),
  };
  const e: Escenario = {
    raiz,
    pack: join(raiz, "pack"),
    corridas: join(raiz, "corridas"),
    configuraciones: join(raiz, "configuraciones"),
    salida: join(raiz, "resultados"),
    carpetaDe: (c) => carpetas[c],
  };

  mkdirSync(join(e.pack, "casos"), { recursive: true });
  mkdirSync(join(e.pack, "guiones"), { recursive: true });
  writeFileSync(join(e.pack, "pack.yaml"), JSON.stringify({ ...packMinimo, momentos: [{ id: "rut", nombre: "RUT", casos: 1 }] }));
  writeFileSync(join(e.pack, "ficha.md"), "# Ficha de prueba\n");
  writeFileSync(join(e.pack, "casos", "rut-01.json"), JSON.stringify(casoMinimo));
  writeFileSync(join(e.pack, "guiones", "wifi.json"), JSON.stringify({ ...casoMinimo, id: "wifi-01", objetivo: "conversacion", frase: "wifi-01" }));

  for (const [nombre, c] of Object.entries(CONFIGURACIONES)) {
    mkdirSync(join(e.configuraciones, nombre.split("/")[0]), { recursive: true });
    writeFileSync(join(e.configuraciones, nombre), JSON.stringify(c));
  }

  const juez = crearJuezFalso({
    guion: { "simple-2-turno-apurado/rut-01.2": { razon: "El agente no repitió el RUT.", turno: 1, cumplio: false } },
  });
  for (const [configuracion, carpeta] of Object.entries(carpetas)) {
    guardarCorrida(carpeta, e.pack, configuracion);
    for (const repeticion of [1, 2, 3]) {
      const traza: Traza = { ...trazaMinima, configuracion, repeticion };
      const ruta = guardarTraza(carpeta, traza);
      if (configuracion === "simple-3-proxy" && repeticion === 3) continue;
      await juzgarUnaVez(juez, entradaDelJuez({ traza, caso: casoMinimo, prompt_del_agente: PROMPT, hoy: packMinimo.hoy, datos: [] }), rutaDelJuicio(ruta));
    }
  }
  guardarTraza(carpetas["simple-1-base"], { ...trazaMinima, caso: "wifi-01" });
  guardarTraza(carpetas["simple-1-base"], { ...trazaMinima, caso: "no-esta-en-el-pack" });
  return e;
}

const comunes = (e: Escenario) => ({ configuraciones: e.configuraciones, generado: GENERADO, veredicto: null });
const todas = (e: Escenario) => ({ ...comunes(e), todas: e.corridas });

async function conEscenario(probar: (e: Escenario) => Promise<void>): Promise<void> {
  const e = await armarEscenario();
  try {
    await probar(e);
  } finally {
    rmSync(e.raiz, { recursive: true, force: true });
  }
}

// ── --todas ──────────────────────────────────────────────────────────────────

test("--todas arma un resultado por configuracion y el indice, y todos cumplen su formato", () =>
  conEscenario(async (e) => {
    const informe = await armarInformeDeTodas(todas(e));
    assert.deepEqual(informe.resultados.map((r) => r.configuracion.id), ["simple-1-base", "simple-2-turno-apurado", "simple-3-proxy", "detallado-1-base"]);
    for (const r of informe.resultados) assert.deepEqual(validarResultados(r), [], r.configuracion.id);
    assert.deepEqual(validarIndice(informe.indice), []);
    assert.equal(informe.indice.base, "simple-1-base");
    assert.equal(informe.indice.pack, "cl-base");

    const [base, apurado, proxy, detallado] = informe.resultados;
    assert.equal(base.estado, "rendido");
    assert.equal(base.puntaje.valor, 100);
    assert.equal(base.casos[0].estado, "cumple");
    assert.equal(apurado.puntaje.valor, 0, "la corrida se encuentra por corrida.json, no por el nombre de la carpeta");
    assert.equal(apurado.casos[0].estado, "no-cumple");
    assert.equal(proxy.casos[0].estado, "sin-juzgar");
    assert.equal(proxy.puntaje.valor, null);
    assert.equal(detallado.estado, "sin-rendir");
    assert.equal(informe.indice.configuraciones.find((c) => c.id === "detallado-1-base")?.estado, "sin-rendir");
  }));

test("--todas arma primero la referencia y compara cada configuracion con ella", () =>
  conEscenario(async (e) => {
    const { resultados } = await armarInformeDeTodas(todas(e));
    const apurado = resultados.find((r) => r.configuracion.id === "simple-2-turno-apurado");
    assert.deepEqual(apurado?.frente_a_referencia, { referencia: "simple-1-base", veredicto: "empate", solo_esta: 0, solo_referencia: 1, diferencia: -100 });
    assert.equal(resultados[0].frente_a_referencia, null);
  }));

test("avisa lo que no suma: sin juicio, conversaciones, casos fuera del pack, trazas sin corrida.json o invalidas", () =>
  conEscenario(async (e) => {
    guardarTraza(join(e.corridas, "suelta"), trazaMinima);
    writeFileSync(join(e.carpetaDe("simple-1-base"), "rut-01.4.traza.invalida.json"), "{}");
    const { avisos } = await armarInformeDeTodas(todas(e));
    const hay = (inicio: string) => assert.ok(avisos.some((a) => a.startsWith(inicio)), `falta «${inicio}» en:\n${avisos.join("\n")}`);
    assert.ok(avisos.includes(FALTA_EL_VEREDICTO));
    hay("simple-3-proxy: 1 llamada(s) sin juicio");
    hay("simple-1-base: 1 llamada(s) de conversaciones completas");
    hay("simple-1-base: 1 llamada(s) de casos que no estan en el pack");
    hay("simple-1-base: 1 traza(s) invalida(s)");
    hay("suelta: trae trazas pero no corrida.json");
  }));

test("sin el veredicto de la llamada, las cifras del codigo salen en null y no en cero", () =>
  conEscenario(async (e) => {
    const [base] = (await armarInformeDeTodas(todas(e))).resultados;
    assert.equal(base.casos[0].a_la_primera, null);
    assert.equal(base.momentos[0].a_la_primera, null);
    assert.equal(base.momentos[0].primera_respuesta, null);
    assert.equal(base.casos[0].llamadas[0].saludo, "paso"); // trazaMinima se presenta como «Tenca Telecom»
  }));

test("con el veredicto de la llamada, se usa ese y recibe el objetivo del juez y el hoy del pack", () =>
  conEscenario(async (e) => {
    const vistos: string[] = [];
    const veredicto: ArmarVeredicto = (traza, caso, contexto) => {
      vistos.push(`${traza.configuracion}/${caso.id}.${traza.repeticion}:${contexto.objetivo.estado}:${contexto.hoy}`);
      return { ...veredictosMinimos[traza.repeticion - 1], configuracion: traza.configuracion, objetivo: contexto.objetivo };
    };
    const { resultados, avisos } = await armarInformeDeTodas({ ...todas(e), veredicto });
    assert.ok(!avisos.includes(FALTA_EL_VEREDICTO));
    assert.ok(vistos.includes("simple-2-turno-apurado/rut-01.2:no-cumplio:2026-12-07"));
    assert.ok(vistos.includes("simple-3-proxy/rut-01.3:sin-juzgar:2026-12-07"));
    assert.equal(resultados[0].casos[0].a_la_primera, true);
    assert.deepEqual(resultados[0].momentos[0].primera_respuesta, { bien: 3, repitio: 0, mal: 0 });
  }));

test("el ejemplo minimo, informado con sus tres veredictos, da resultadosMinimos", () =>
  conEscenario(async (e) => {
    const carpeta = join(e.raiz, "minima");
    guardarCorrida(carpeta, e.pack, configuracionMinima.id);
    for (const t of trazasMinimas) guardarTraza(carpeta, t);
    const veredicto: ArmarVeredicto = (traza) => veredictosMinimos[traza.repeticion - 1];
    const { resultados } = await armarInformeDeCorrida({ ...comunes(e), corrida: carpeta, veredicto, generado: resultadosMinimos.generado });
    assert.deepEqual({ ...resultados, alcance: resultadosMinimos.alcance }, resultadosMinimos);
  }));

test("una traza que no cumple su formato frena el informe y no se escribe nada", () =>
  conEscenario(async (e) => {
    writeFileSync(join(e.carpetaDe("simple-1-base"), "rut-01.9.traza.json"), JSON.stringify({ ...trazaMinima, repeticion: 9, turnos: "no es una lista" }));
    await assert.rejects(informarTodas({ ...todas(e), salida: e.salida }), (error: unknown) => {
      assert.ok(error instanceof ErrorDeCarga);
      assert.match(error.message, /rut-01\.9\.traza\.json: turnos/);
      return true;
    });
    assert.equal(existsSync(e.salida), false);
  }));

test("un juicio de otra llamada, una traza de otra configuracion o dos corridas de la misma frenan el informe", () =>
  conEscenario(async (e) => {
    const carpeta = e.carpetaDe("simple-1-base");
    writeFileSync(join(carpeta, "rut-01.2.juicio.json"), readFileSync(join(carpeta, "rut-01.1.juicio.json")));
    await assert.rejects(armarInformeDeTodas(todas(e)), /rut-01\.2\.traza\.json: su juicio es de otra llamada/);
  }).then(() =>
    conEscenario(async (e) => {
      guardarTraza(e.carpetaDe("simple-1-base"), { ...trazaMinima, configuracion: "simple-3-proxy", repeticion: 7 });
      await assert.rejects(armarInformeDeTodas(todas(e)), /rut-01\.7\.traza\.json: es de la configuracion «simple-3-proxy»/);
    }),
  ).then(() =>
    conEscenario(async (e) => {
      guardarCorrida(join(e.corridas, "otra-vez"), e.pack, "simple-1-base");
      await assert.rejects(armarInformeDeTodas(todas(e)), /Dos corridas de «simple-1-base»/);
    }),
  ));

// ── --corrida ────────────────────────────────────────────────────────────────

test("--corrida escribe resultados.json en su carpeta, sin compararse con la referencia", () =>
  conEscenario(async (e) => {
    const carpeta = e.carpetaDe("simple-2-turno-apurado");
    const { resultados, escritos } = await informarCorrida({ ...comunes(e), corrida: carpeta });
    assert.deepEqual(escritos, [join(carpeta, "resultados.json")]);
    assert.equal(resultados.configuracion.id, "simple-2-turno-apurado");
    assert.equal(resultados.puntaje.valor, 0);
    assert.equal(resultados.frente_a_referencia, null);
    assert.deepEqual(JSON.parse(readFileSync(escritos[0], "utf8")), resultados);
  }));

test("--corrida sin corrida.json, o con una configuracion que no existe, falla con un mensaje claro", () =>
  conEscenario(async (e) => {
    const sinArchivo = join(e.raiz, "sin-archivo");
    guardarTraza(sinArchivo, trazaMinima);
    await assert.rejects(armarInformeDeCorrida({ ...comunes(e), corrida: sinArchivo }), /falta corrida\.json/);
    const otra = join(e.raiz, "otra");
    guardarCorrida(otra, e.pack, "no-existe");
    await assert.rejects(armarInformeDeCorrida({ ...comunes(e), corrida: otra }), /no hay una configuracion «no-existe»/);
  }));

test("un agente propio lleva «propio» en prompt, modelo, turno y alojamiento, sin aviso", () =>
  conEscenario(async (e) => {
    const carpeta = join(e.corridas, "mi-agente");
    guardarCorrida(carpeta, e.pack, "agente propio");
    for (const repeticion of [1, 2, 3]) guardarTraza(carpeta, { ...trazaMinima, configuracion: "mi-agente", repeticion });
    const solo = await armarInformeDeCorrida({ ...comunes(e), corrida: carpeta });
    assert.ok(!solo.avisos.some((a) => a.includes("agente propio")), solo.avisos.join("\n"));
    assert.deepEqual(solo.resultados.configuracion, {
      id: "mi-agente", numero: 1, nombre: "Agente propio",
      prompt: PROPIO, modelo: PROPIO, turno: PROPIO, alojamiento: PROPIO,
      cambia: "nada", referencia: null,
    });
    assert.equal(solo.resultados.estado, "rendido");
    assert.deepEqual(validarResultados(solo.resultados), []);

    const informe = await armarInformeDeTodas(todas(e));
    assert.equal(informe.resultados.at(-1)?.configuracion.id, "mi-agente");
    assert.equal(informe.indice.configuraciones.find((c) => c.id === "mi-agente")?.modelo, PROPIO);
    assert.equal(informe.indice.base, "simple-1-base", "un agente propio no es la base de la comparacion");
    assert.deepEqual(validarIndice(informe.indice), []);
  }));

// ── El comando ───────────────────────────────────────────────────────────────

const correr = (args: string[]) => spawnSync(process.execPath, [COMANDO, ...args], { encoding: "utf8" });

test("el comando --todas escribe <id>.json e indice.json, y se puede repetir", () =>
  conEscenario(async (e) => {
    for (let vez = 0; vez < 2; vez++) {
      const r = correr(["--todas", e.corridas, "--salida", e.salida, "--configuraciones", e.configuraciones]);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /simple-1-base: rendido; 1 de 1 casos rendidos, 1 juzgados; puntaje 100/);
      assert.match(r.stdout, /Listo: 5 archivo\(s\)/);
    }
    const indice = JSON.parse(readFileSync(join(e.salida, "indice.json"), "utf8"));
    assert.deepEqual(validarIndice(indice), []);
    for (const c of indice.configuraciones) {
      assert.deepEqual(validarResultados(JSON.parse(readFileSync(join(e.salida, c.archivo), "utf8"))), [], c.archivo);
    }
  }));

test("el comando --corrida escribe resultados.json", () =>
  conEscenario(async (e) => {
    const carpeta = e.carpetaDe("simple-1-base");
    const r = correr([`--corrida=${carpeta}`, `--configuraciones=${e.configuraciones}`]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Listo: 1 archivo\(s\)/);
    // Los tres niveles, en orden, y la rapidez aparte.
    const niveles = ["1. Cumplió el objetivo, 3 de 3   1 de 1", "Puntaje 100 de 100", "2. Por momento", "Saludo  3 de 3 llamadas", "3. Qué capa se cayó primero, en 0 casos", "Aparte, rapidez al contestar"];
    let desde = 0;
    for (const n of niveles) {
      const i = r.stdout.indexOf(n, desde);
      assert.ok(i >= 0, `falta «${n}» despues de la posicion ${desde}:\n${r.stdout}`);
      desde = i + n.length;
    }
    assert.deepEqual(validarResultados(JSON.parse(readFileSync(join(carpeta, "resultados.json"), "utf8"))), []);
  }));

test("los argumentos: una de --corrida o --todas, --salida solo con --todas, y nada desconocido", () => {
  assert.deepEqual(leerArgumentos(["--corrida", "corridas/x"]), { corrida: "corridas/x" });
  assert.deepEqual(leerArgumentos(["--todas=corridas", "--salida", "r", "--base", "simple-1-base"]), { todas: "corridas", salida: "r", base: "simple-1-base" });
  assert.deepEqual(leerArgumentos(["--corridas", "corridas", "--salida=r", "--configuraciones", "c"]), { todas: "corridas", salida: "r", configuraciones: "c" });
  assert.throws(() => leerArgumentos(["--corridas", "a", "--todas", "b", "--salida", "c"]), /--todas: va una sola vez/);
  assert.throws(() => leerArgumentos([]), /--corrida o --todas/);
  assert.throws(() => leerArgumentos(["--corrida", "a", "--todas", "b", "--salida", "c"]), /--corrida o --todas/);
  assert.throws(() => leerArgumentos(["--corrida", "a", "--salida", "c"]), /--salida y --base van solo con --todas/);
  assert.throws(() => leerArgumentos(["--todas", "corridas"]), /--todas necesita --salida/);
  assert.throws(() => leerArgumentos(["--corrida"]), /--corrida: falta su valor/);
  assert.throws(() => leerArgumentos(["--salidas=x"]), /Opcion desconocida: --salidas=x/);
  const r = correr(["--salidas=x"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /Opcion desconocida/);
});
