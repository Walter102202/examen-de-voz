// La prueba de punta a punta. La corren todos los trabajos antes de entregar:
//   node --test kit/integracion.test.ts
// Sin red y sin creditos. Crece a medida que llegan las piezas: cada parte comprueba lo que ya existe
// y se salta, con el motivo, lo que todavia no.
//   (a) el pack packs/cl-base carga y sus 100 casos cumplen el formato
//   (b) los correctores corren sus ejemplos sin fallas
//   (c) las llamadas grabadas de kit/contratos/ejemplos/: formato, informe y lo anotado a mano (55, 4 y 1)
//   (d) una llamada contra el servidor falso del arnes, juzgada con el juez falso e informada con informar.ts:
//       la de una configuracion, y la de un agente propio con los tres comandos en fila (llamar, juzgar e informar)
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { adaptadorElevenLabs } from "./arnes/adaptadores/elevenlabs.ts";
import { escribirWav, tonoDePrueba } from "./arnes/audio.ts";
import { cargarAudios, rutasDeAudio } from "./arnes/cliente.ts";
import { levantarServidorFalso } from "./arnes/falso/servidor.ts";
import type { GuionFalso, ServidorFalso } from "./arnes/falso/servidor.ts";
import { armarInformeDeTodas, cargarVeredictoDeLaLlamada, informarCorrida } from "./cli/informar.ts";
import { validarCaso } from "./contratos/caso.ts";
import type { Caso } from "./contratos/caso.ts";
import type { Configuracion } from "./contratos/configuracion.ts";
import { casoMinimo, configuracionMinima, packMinimo } from "./contratos/ejemplos/minimos.ts";
import { validarIndice, validarResultados } from "./contratos/resultados.ts";
import type { Resultados } from "./contratos/resultados.ts";
import { validarTraza } from "./contratos/traza.ts";
import type { Traza } from "./contratos/traza.ts";
import { SIN_JUZGAR, validarVeredicto } from "./contratos/veredicto.ts";
import { correctoresPendientes, revisarCorrectores } from "./correctores/indice.ts";
import { crearJuezFalso } from "./juez/falso.ts";
import { juzgarUnaVez, rutaDelJuicio } from "./juez/guardar.ts";
import { entradaDelJuez } from "./juez/entrada.ts";
import { cargarPack, leerPrompt } from "./pack/cargar.ts";

const RAIZ = join(import.meta.dirname, "..");
const PACK = join(RAIZ, "packs", "cl-base");
const EJEMPLOS = join(import.meta.dirname, "contratos", "ejemplos");
const GRABADAS = join(EJEMPLOS, "grabadas");
const GENERADO = "2026-12-06T12:00:00-03:00";

const leer = <T>(ruta: string): T => JSON.parse(readFileSync(ruta, "utf8").replace(/^﻿/, "")) as T;

// ── (a) el pack ──────────────────────────────────────────────────────────────

test("(a) el pack packs/cl-base carga y sus 100 casos cumplen el formato", () => {
  const cargado = cargarPack(PACK);
  assert.equal(cargado.casos.length, 100);
  for (const c of cargado.casos) assert.deepEqual(validarCaso(c), [], c.id);
  for (const m of cargado.pack.momentos) {
    assert.equal(cargado.casos.filter((c) => c.momento === m.id).length, m.casos, `momento ${m.id}`);
  }
  assert.ok(cargado.casos.every((c) => cargado.pack.momentos.some((m) => m.id === c.momento)), "cada caso va en un momento del pack");
});

// ── (b) los correctores ──────────────────────────────────────────────────────

test("(b) los correctores corren sus ejemplos sin fallas", (t) => {
  assert.deepEqual(revisarCorrectores(), []);
  const pendientes = correctoresPendientes();
  if (pendientes.length > 0) t.diagnostic(`correctores que todavia son solo la firma: ${pendientes.join(", ")}`);
});

// ── (c) las llamadas grabadas ────────────────────────────────────────────────

type Anotada = { traza: string; configuracion: string; caso: string; repeticion: number; resultado: "cumplio" | "fallo" | "dudoso"; capa: string | null; nota: string };
type Esperado = {
  totales: { cumplio: number; fallo: number; dudoso: number };
  llamadas: Anotada[];
  dos_turnos: { traza: string; caso: string; repeticion: number; primera_respuesta: "bien" | "repitio" | "mal" }[];
};

const esperado = (): Esperado => leer<Esperado>(join(EJEMPLOS, "esperado.json"));
const casosDeEjemplo = (): Map<string, Caso> =>
  new Map(readdirSync(join(EJEMPLOS, "casos")).map((f) => leer<Caso>(join(EJEMPLOS, "casos", f))).map((c) => [c.id, c]));
const carpetasGrabadas = (): string[] => readdirSync(GRABADAS, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();

test("(c) las 69 llamadas grabadas cumplen su formato y lo anotado a mano suma 55, 4 y 1", () => {
  const casos = casosDeEjemplo();
  for (const c of casos.values()) assert.deepEqual(validarCaso(c), [], c.id);
  let total = 0;
  for (const carpeta of carpetasGrabadas()) {
    for (const nombre of readdirSync(join(GRABADAS, carpeta)).filter((n) => n.endsWith(".traza.json"))) {
      const traza = leer<Traza>(join(GRABADAS, carpeta, nombre));
      assert.deepEqual(validarTraza(traza), [], `${carpeta}/${nombre}`);
      assert.equal(traza.configuracion, carpeta, `${carpeta}/${nombre}`);
      assert.ok(casos.has(traza.caso), `${carpeta}/${nombre}: su caso no esta en ejemplos/casos`);
      total++;
    }
  }
  assert.equal(total, 69);

  const e = esperado();
  assert.deepEqual(e.totales, { cumplio: 55, fallo: 4, dudoso: 1 });
  const contar = (r: Anotada["resultado"]) => e.llamadas.filter((l) => l.resultado === r).length;
  assert.deepEqual({ cumplio: contar("cumplio"), fallo: contar("fallo"), dudoso: contar("dudoso") }, e.totales);
  for (const l of [...e.llamadas, ...e.dos_turnos]) assert.ok(existsSync(join(GRABADAS, l.traza)), l.traza);
});

/** Un pack temporal con los casos de las grabadas y una configuracion por carpeta grabada. */
function escenarioDeGrabadas(): { raiz: string; pack: string; corridas: string; configuraciones: string; configs: Configuracion[] } {
  const raiz = mkdtempSync(join(tmpdir(), "integracion-grabadas-"));
  const pack = join(raiz, "pack");
  const casos = [...casosDeEjemplo().values()];
  mkdirSync(join(pack, "casos"), { recursive: true });
  for (const c of casos) writeFileSync(join(pack, "casos", `${c.id}.json`), JSON.stringify(c));
  const momentos = [...new Set(casos.map((c) => c.momento))].map((id) => ({ id, nombre: id, casos: casos.filter((c) => c.momento === id).length }));
  // El hoy de las grabadas es el dia en que se hicieron las llamadas de los informes 14 y 18.
  writeFileSync(join(pack, "pack.yaml"), JSON.stringify({
    id: "grabadas", nombre: "Llamadas grabadas", version: "0.1", alcance: "en las llamadas grabadas de los informes 09, 14 y 18",
    repeticiones: 1, hoy: "2026-12-06", ficha: "ficha.md", saludo: { nombre: "Tenca Telecom" }, momentos,
  }));
  writeFileSync(join(pack, "ficha.md"), "# Ficha\n");

  const configuraciones = join(raiz, "configuraciones");
  mkdirSync(configuraciones);
  const configs = carpetasGrabadas().map((id, i): Configuracion => {
    const detallado = id.includes("detallado");
    return {
      id, numero: detallado ? 1 : Math.min(i + 1, 7), nombre: id, prompt: detallado ? "detallado" : "simple",
      archivo_del_prompt: `configuraciones/prompts/${detallado ? "detallado" : "simple"}.md`,
      modelo: "haiku", turno: "normal", alojamiento: "directo", cambia: "nada", referencia: null, agente: id,
    };
  });
  for (const c of configs) writeFileSync(join(configuraciones, `${c.id}.json`), JSON.stringify(c));

  const corridas = join(raiz, "corridas");
  cpSync(GRABADAS, corridas, { recursive: true });
  for (const c of configs) writeFileSync(join(corridas, c.id, "corrida.json"), JSON.stringify({ pack, configuracion: c.id, prompt: c.archivo_del_prompt }));
  return { raiz, pack, corridas, configuraciones, configs };
}

test("(c) informar sobre las grabadas: sin juez quedan sin juzgar; con el juez falso, sale el puntaje", async (t) => {
  const armarVeredicto = await cargarVeredictoDeLaLlamada();
  if (!armarVeredicto) t.diagnostic("falta kit/correctores/llamada.ts: el informe sale sin revisar los datos dictados");
  const e = escenarioDeGrabadas();
  try {
    const opciones = { todas: e.corridas, configuraciones: e.configuraciones, generado: GENERADO };

    const sinJuez = await armarInformeDeTodas(opciones);
    assert.deepEqual(validarIndice(sinJuez.indice), []);
    for (const r of sinJuez.resultados) {
      assert.deepEqual(validarResultados(r), [], r.configuracion.id);
      assert.equal(r.puntaje.valor, null, r.configuracion.id);
      for (const c of r.casos.filter((c) => c.llamadas.length > 0)) assert.equal(c.estado, "sin-juzgar", `${r.configuracion.id}/${c.id}`);
    }
    assert.equal(sinJuez.resultados.find((r) => r.configuracion.id === "grabada-14-simple")?.estado, "parcial");

    // Se juzga cada llamada con el juez falso y se informa de nuevo.
    const casos = casosDeEjemplo();
    const juez = crearJuezFalso();
    for (const c of e.configs) {
      const { prompt } = leerPrompt(join(RAIZ, c.archivo_del_prompt));
      for (const nombre of readdirSync(join(e.corridas, c.id)).filter((n) => n.endsWith(".traza.json"))) {
        const ruta = join(e.corridas, c.id, nombre);
        const traza = leer<Traza>(ruta);
        const caso = casos.get(traza.caso) as Caso;
        const hechos = armarVeredicto ? armarVeredicto(traza, caso, { hoy: "2026-12-06", saludo: { nombre: "Tenca Telecom" }, objetivo: SIN_JUZGAR }).datos : [];
        await juzgarUnaVez(juez, entradaDelJuez({ traza, caso, prompt_del_agente: prompt, hoy: "2026-12-06", datos: hechos }), rutaDelJuicio(ruta));
      }
    }
    const conJuez = await armarInformeDeTodas(opciones);
    assert.deepEqual(validarIndice(conJuez.indice), []);
    assert.ok(!conJuez.avisos.some((a) => a.includes("sin juicio")), conJuez.avisos.join("\n"));
    for (const r of conJuez.resultados) {
      assert.deepEqual(validarResultados(r), [], r.configuracion.id);
      assert.equal(r.puntaje.juzgados, r.casos.filter((c) => c.estado === "cumple" || c.estado === "no-cumple").length);
    }
    const simple = conJuez.resultados.find((r) => r.configuracion.id === "grabada-14-simple");
    assert.equal(simple?.puntaje.juzgados, 30);
    assert.notEqual(simple?.puntaje.valor, null);
    t.diagnostic(conJuez.resultados.map((r) => `${r.configuracion.id}: ${r.puntaje.valor ?? "sin puntaje"}`).join(" · "));
  } finally {
    rmSync(e.raiz, { recursive: true, force: true });
  }
});

test("(c) con el veredicto de la llamada, las grabadas dan lo anotado a mano", async (t) => {
  const armarVeredicto = await cargarVeredictoDeLaLlamada();
  if (!armarVeredicto) {
    t.skip("falta kit/correctores/llamada.ts (trabajo C2d): sin el veredicto de la llamada no hay datos revisados que comparar");
    return;
  }
  const e = esperado();
  const casos = casosDeEjemplo();
  const contexto = { hoy: "2026-12-06", saludo: { nombre: "Tenca Telecom" }, objetivo: SIN_JUZGAR };
  const veredictoDe = (rutaRelativa: string) => {
    const traza = leer<Traza>(join(GRABADAS, rutaRelativa));
    const v = armarVeredicto(traza, casos.get(traza.caso) as Caso, contexto);
    assert.deepEqual(validarVeredicto(v), [], rutaRelativa);
    return v;
  };

  const distintos: { traza: string; texto: string }[] = [];
  const cuenta = { cumplio: 0, fallo: 0, dudoso: 0 };
  for (const l of e.llamadas) {
    const v = veredictoDe(l.traza);
    const todosBien = v.datos.length > 0 && v.datos.every((d) => d.coincide === true);
    const algunoMal = v.datos.some((d) => d.coincide === false);
    const dio = todosBien ? "cumplio" : algunoMal ? "fallo" : "sin revisar";
    if (l.resultado === "dudoso") {
      cuenta.dudoso++;
      t.diagnostic(`dudosa ${l.traza}: el codigo dio «${dio}». Nota: ${l.nota}`);
      continue;
    }
    if (dio === l.resultado) cuenta[l.resultado]++;
    else distintos.push({ traza: l.traza, texto: `anotado «${l.resultado}», el codigo dio «${dio}» (${v.datos.map((d) => `${d.corrector} ${d.extraido ?? "nada"}`).join(", ")})` });
    if (l.resultado === "fallo" && v.capa !== null && v.capa !== l.capa) distintos.push({ traza: l.traza, texto: `capa anotada «${l.capa}», el codigo dio «${v.capa}»` });
  }
  for (const l of e.dos_turnos) {
    const v = veredictoDe(l.traza);
    if (v.primera_respuesta !== l.primera_respuesta) distintos.push({ traza: l.traza, texto: `primera respuesta anotada «${l.primera_respuesta}», el codigo dio «${v.primera_respuesta}»` });
  }

  // No se cambia un corrector ni un caso para que calce. Lo que no calza y ya tiene explicacion
  // va en DIFERENCIAS_CONOCIDAS, con su motivo, y se muestra en cada corrida. Cualquier otra
  // diferencia hace fallar la prueba.
  for (const d of distintos.filter((d) => DIFERENCIAS_CONOCIDAS[d.traza])) {
    t.diagnostic(`diferencia conocida ${d.traza}: ${d.texto}. Motivo: ${DIFERENCIAS_CONOCIDAS[d.traza]}`);
  }
  for (const traza of Object.keys(DIFERENCIAS_CONOCIDAS).filter((x) => !distintos.some((d) => d.traza === x))) {
    t.diagnostic(`${traza} ya calza con lo anotado: se puede sacar de DIFERENCIAS_CONOCIDAS`);
  }
  assert.deepEqual(distintos.filter((d) => !DIFERENCIAS_CONOCIDAS[d.traza]).map((d) => `${d.traza}: ${d.texto}`), []);
  const conocidas = distintos.filter((d) => DIFERENCIAS_CONOCIDAS[d.traza] && e.llamadas.some((l) => l.traza === d.traza && l.resultado === "cumplio")).length;
  assert.deepEqual(cuenta, { ...e.totales, cumplio: e.totales.cumplio - conocidas });
});

const TELEFONO_DE_A_PARES =
  "regla de Walter del 2026-12-06: el telefono dictado de a pares pasa solo si el agente lo repite con la misma agrupacion. " +
  "El agente lo repitio digito por digito. La anotacion del informe 14 es anterior a la regla.";

/** Las diferencias entre el codigo y lo anotado a mano que ya tienen explicacion. */
const DIFERENCIAS_CONOCIDAS: Record<string, string> = {
  "grabada-14-detallado/07-telefono-pares-escritorio.1.traza.json": TELEFONO_DE_A_PARES,
  "grabada-14-detallado/07-telefono-pares-telefono.1.traza.json": TELEFONO_DE_A_PARES,
  "grabada-14-simple/07-telefono-pares-escritorio.1.traza.json": TELEFONO_DE_A_PARES,
  "grabada-14-simple/07-telefono-pares-ruido.1.traza.json": TELEFONO_DE_A_PARES,
  "grabada-14-simple/07-telefono-pares-telefono.1.traza.json": TELEFONO_DE_A_PARES,
};

// ── (d) una llamada contra el servidor falso ─────────────────────────────────

const RUTA_DE_LA_LLAMADA = join(import.meta.dirname, "arnes", "llamada.ts");

/** `llamar()` de kit/arnes/llamada.ts, en lo que esta prueba usa. */
type Llamar = (o: {
  adaptador: typeof adaptadorElevenLabs;
  configuracion: Configuracion;
  caso: Caso;
  repeticion: number;
  audios: ReturnType<typeof cargarAudios>;
  url?: string;
  tiempos?: Record<string, number>;
}) => Promise<{ traza: Traza; errores: string[] }>;

// El agente falso saluda con el nombre de la ficha, transcribe bien el RUT y lo repite.
const GUION_DE_LA_PRUEBA: GuionFalso = {
  saludo: { dice: "Hola, soy Antonia, la asistente virtual de Tenca Telecom. ¿En qué le ayudo?", audio_ms: 800, demora_ms: 200 },
  turnos: [{ transcribe: "Mi RUT es 18.765.432-7.", responde: "Anoto su RUT: 18.765.432-7. ¿Está correcto?", audio_ms: 800, demora_ms: 600 }],
  silencio_fin_ms: 400,
};

/** Un pack de un caso (rut-01), con una repeticion para que la prueba dure una sola llamada, y la configuracion minima. */
function packDeUnCaso(raiz: string): { pack: string; caso: Caso; configuraciones: string } {
  const pack = join(raiz, "pack");
  const caso: Caso = { ...casoMinimo, repeticiones: 1 };
  mkdirSync(join(pack, "casos"), { recursive: true });
  writeFileSync(join(pack, "pack.yaml"), JSON.stringify({ ...packMinimo, repeticiones: 1, momentos: [{ id: "rut", nombre: "RUT", casos: 1 }] }));
  writeFileSync(join(pack, "ficha.md"), "# Ficha\n");
  writeFileSync(join(pack, "casos", `${caso.id}.json`), JSON.stringify(caso));
  for (const ruta of rutasDeAudio(caso)) escribirWav(join(pack, ruta), tonoDePrueba(1200, 1500));
  const configuraciones = join(raiz, "configuraciones");
  mkdirSync(configuraciones);
  writeFileSync(join(configuraciones, "1-base.json"), JSON.stringify(configuracionMinima));
  return { pack, caso, configuraciones };
}

async function servidorOSalta(t: TestContext): Promise<ServidorFalso | null> {
  try {
    const servidor = await levantarServidorFalso(GUION_DE_LA_PRUEBA);
    t.after(() => servidor.cerrar());
    return servidor;
  } catch (error) {
    t.skip(`el entorno no deja abrir un puerto en 127.0.0.1: ${(error as Error).message}`);
    return null;
  }
}

function carpetaTemporal(t: TestContext): string {
  const raiz = mkdtempSync(join(tmpdir(), "integracion-falso-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  return raiz;
}

test("(d) una llamada contra el servidor falso, juzgada con el juez falso e informada, da resultados validos", async (t) => {
  if (!existsSync(RUTA_DE_LA_LLAMADA)) {
    t.skip("falta kit/arnes/llamada.ts (trabajo C1): sin la llamada no hay traza que juzgar ni informar");
    return;
  }
  const { llamar } = (await import(pathToFileURL(RUTA_DE_LA_LLAMADA).href)) as { llamar?: Llamar };
  assert.equal(typeof llamar, "function", "kit/arnes/llamada.ts no exporta llamar()");
  const servidor = await servidorOSalta(t);
  if (!servidor) return;
  const raiz = carpetaTemporal(t);
  const { pack, caso, configuraciones } = packDeUnCaso(raiz);

  // 1. llamar
  const { traza, errores } = await (llamar as Llamar)({
    adaptador: adaptadorElevenLabs,
    configuracion: configuracionMinima,
    caso,
    repeticion: 1,
    audios: cargarAudios(caso, pack),
    url: servidor.url,
    tiempos: { espera_max_ms: 6000, tope_ms: 30_000 },
  });
  assert.deepEqual(errores, []);
  assert.equal(traza.origen, "falso");
  assert.equal(traza.turnos.length, 1);
  // Lo que deja `llamar`: corrida.json y la traza, en la carpeta de la corrida.
  const corrida = join(raiz, "corridas", configuracionMinima.id);
  mkdirSync(corrida, { recursive: true });
  writeFileSync(join(corrida, "corrida.json"), JSON.stringify({ pack, configuracion: configuracionMinima.id, prompt: configuracionMinima.archivo_del_prompt }));
  const rutaDeLaTraza = join(corrida, `${caso.id}.1.traza.json`);
  writeFileSync(rutaDeLaTraza, JSON.stringify(traza, null, 2));

  // 2. juzgar, con el juez falso
  const armarVeredicto = await cargarVeredictoDeLaLlamada();
  const contexto = { hoy: packMinimo.hoy, saludo: packMinimo.saludo, objetivo: SIN_JUZGAR };
  const hechos = armarVeredicto ? armarVeredicto(traza, caso, contexto).datos : [];
  const { prompt } = leerPrompt(join(RAIZ, configuracionMinima.archivo_del_prompt));
  const { juicio } = await juzgarUnaVez(crearJuezFalso(), entradaDelJuez({ traza, caso, prompt_del_agente: prompt, hoy: packMinimo.hoy, datos: hechos }), rutaDelJuicio(rutaDeLaTraza));
  assert.equal(juicio.cumplio, true, juicio.razon);

  // 3. informar
  const { resultados: r } = await informarCorrida({ corrida, configuraciones, generado: GENERADO });
  assert.deepEqual(validarResultados(r), []);
  assert.deepEqual(leer(join(corrida, "resultados.json")), r);
  assert.equal(r.configuracion.id, configuracionMinima.id);
  assert.equal(r.estado, "rendido");
  assert.equal(r.puntaje.valor, 100);
  assert.equal(r.casos[0].estado, "cumple");
  assert.deepEqual(r.saludo, { llamadas: 1, pasaron: 1 });
  assert.equal(r.rapidez.turnos + r.rapidez.adelantados, 1);
  if (armarVeredicto) assert.equal(r.casos[0].a_la_primera, true);
});

/** Corre un comando de kit/cli sin bloquear: el servidor falso vive en este mismo proceso. Nunca con LLAMADAS_REALES. */
function correrComando(archivo: string, args: string[]): Promise<{ codigo: number | null; salida: string; errores: string }> {
  const entorno = { ...process.env };
  delete entorno.LLAMADAS_REALES;
  delete entorno.ANTHROPIC_API_KEY;
  return new Promise((resolver) => {
    const hijo = spawn(process.execPath, [join(import.meta.dirname, "cli", archivo), ...args], { env: entorno });
    let salida = "";
    let errores = "";
    hijo.stdout.on("data", (d) => (salida += d));
    hijo.stderr.on("data", (d) => (errores += d));
    hijo.on("close", (codigo) => resolver({ codigo, salida, errores }));
  });
}

test("(d) un agente propio, con los tres comandos en fila: llamar, juzgar e informar --corrida", async (t) => {
  for (const archivo of ["llamar.ts", "juzgar.ts"]) {
    if (!existsSync(join(import.meta.dirname, "cli", archivo))) {
      t.skip(`falta kit/cli/${archivo}`);
      return;
    }
  }
  const servidor = await servidorOSalta(t);
  if (!servidor) return;
  const raiz = carpetaTemporal(t);
  const { pack } = packDeUnCaso(raiz);
  const prompt = join(raiz, "mi-agente", "prompt.md");
  mkdirSync(join(raiz, "mi-agente"));
  writeFileSync(prompt, "Eres Antonia, de Tenca Telecom. Pide el RUT del cliente y repítelo para confirmarlo.\n");
  const corrida = join(raiz, "corridas", "mi-agente");

  // Como en la web, «Evalua el tuyo»: cada argumento como --x valor, sin =.
  const llamada = await correrComando("llamar.ts", ["--pack", pack, "--agente", "identificador-de-prueba", "--prompt", prompt, "--corrida", corrida, "--repeticiones", "1", "--url", servidor.url]);
  assert.equal(llamada.codigo, 0, llamada.errores + llamada.salida);
  assert.equal(servidor.llamadas.length, 1);
  const datos = leer<{ pack: string; configuracion: string; prompt: string }>(join(corrida, "corrida.json"));
  assert.equal(datos.configuracion, "agente propio");
  assert.ok(!readFileSync(join(corrida, "corrida.json"), "utf8").includes("identificador-de-prueba"), "corrida.json no guarda el identificador");

  const juicio = await correrComando("juzgar.ts", ["--corrida", corrida, "--juez", "falso"]);
  assert.equal(juicio.codigo, 0, juicio.errores + juicio.salida);
  assert.ok(existsSync(join(corrida, "rut-01.1.juicio.json")));

  const informe = await correrComando("informar.ts", ["--corrida", corrida]);
  assert.equal(informe.codigo, 0, informe.errores);
  assert.match(informe.salida, /1\. Cumplió el objetivo, 3 de 3 {3}1 de 1/);
  assert.match(informe.salida, /Puntaje 100 de 100/);
  const r = leer<Resultados>(join(corrida, "resultados.json"));
  assert.deepEqual(validarResultados(r), []);
  assert.equal(r.configuracion.id, "mi-agente");
  assert.equal(r.configuracion.nombre, "Agente propio");
  assert.deepEqual([r.configuracion.prompt, r.configuracion.modelo, r.configuracion.turno, r.configuracion.alojamiento], ["propio", "propio", "propio", "propio"]);
  assert.equal(r.estado, "rendido");
  assert.equal(r.puntaje.valor, 100);
  assert.deepEqual(r.saludo, { llamadas: 1, pasaron: 1 });
});
