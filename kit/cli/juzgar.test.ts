import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { Caso } from "../contratos/caso.ts";
import { configuracionMinima } from "../contratos/ejemplos/minimos.ts";
import type { Traza } from "../contratos/traza.ts";
import { cargarEjemplosDelJuez } from "../controles/revisar-juez.ts";
import { trazasDeControl } from "../controles/guiones-falsos.ts";
import { claveDeLaLlamada, crearJuezFalso } from "../juez/falso.ts";
import { validarJuicio } from "../juez/tipos.ts";
import type { Juez, Juicio, RespuestaDelJuez } from "../juez/tipos.ts";
import { cargarPack } from "../pack/cargar.ts";
import { juzgarCorrida, resumenDeJuzgar } from "./juzgar.ts";
import type { OpcionesDeJuzgar } from "./juzgar.ts";

const REPO = join(import.meta.dirname, "..", "..");
const PACK = join(REPO, "packs", "cl-base");
const cargado = cargarPack(PACK);
const carpetas: string[] = [];
after(() => {
  for (const c of carpetas) rmSync(c, { recursive: true, force: true });
});

type Escenario = { raiz: string; corridas: string; configuraciones: string; carpeta: string };

/** Una raiz de mentira: la configuracion base con su prompt y dos llamadas de un caso del pack, una buena y una rota. */
function escenario(): Escenario {
  const raiz = mkdtempSync(join(tmpdir(), "juzgar-"));
  carpetas.push(raiz);
  const configuraciones = join(raiz, "configuraciones");
  mkdirSync(join(configuraciones, "prompts"), { recursive: true });
  writeFileSync(join(configuraciones, "simple-1-base.json"), JSON.stringify(configuracionMinima));
  writeFileSync(join(configuraciones, "prompts", "simple.md"), readFileSync(join(REPO, "configuraciones", "prompts", "simple.md"), "utf8"));
  const corridas = join(raiz, "corridas");
  const carpeta = join(corridas, "simple-1-base");
  mkdirSync(carpeta, { recursive: true });
  const caso = cargado.casos.find((c) => c.id === "rut-01") as Caso;
  const falsas = trazasDeControl(cargado.pack, [caso]);
  const guardar = (nombre: string, repeticion: number) => {
    const traza: Traza = { ...(falsas.find((f) => f.nombre === nombre)?.traza as Traza), configuracion: "simple-1-base", repeticion };
    writeFileSync(join(carpeta, `${traza.caso}.${repeticion}.traza.json`), JSON.stringify(traza));
  };
  guardar("perfecto", 1);
  guardar("roto-entender", 2);
  return { raiz, corridas, configuraciones, carpeta };
}

function opciones(e: Escenario, juez: Juez, extra: Partial<OpcionesDeJuzgar> = {}): OpcionesDeJuzgar {
  return { corridas: [e.carpeta], pack: PACK, configuraciones: e.configuraciones, raiz: e.raiz, juez, ...extra };
}

/** Un juez falso que cuenta cuantas veces lo llaman y que lee el prompt que le llega. */
function juezContado(juez: Juez = crearJuezFalso()): Juez & { llamadas: number; prompts: string[] } {
  const contado = {
    id: juez.id,
    llamadas: 0,
    prompts: [] as string[],
    async juzgar(entrada: Parameters<Juez["juzgar"]>[0]): Promise<Juicio> {
      contado.llamadas++;
      contado.prompts.push(entrada.prompt_del_agente);
      return juez.juzgar(entrada);
    },
  };
  return contado;
}

const juicioGuardado = (e: Escenario, n: number): Juicio => JSON.parse(readFileSync(join(e.carpeta, `rut-01.${n}.juicio.json`), "utf8"));

test("juzga cada llamada y guarda el juicio junto a la traza, con el prompt del agente y el hoy del pack", async () => {
  const e = escenario();
  const juez = juezContado();
  const r = await juzgarCorrida(opciones(e, juez));
  assert.equal(r.anulada, false);
  assert.deepEqual(r.llamadas.map((l) => `${l.llamada} ${l.estado} ${l.juicio?.cumplio}`), [
    "simple-1-base/rut-01.1 nuevo true",
    "simple-1-base/rut-01.2 nuevo false",
  ]);
  for (const n of [1, 2]) assert.deepEqual(validarJuicio(juicioGuardado(e, n)), []);
  assert.equal(juicioGuardado(e, 2).turno, 1);
  // El juez lee el cuerpo del prompt, sin la cabecera del archivo.
  assert.ok(juez.prompts[0].startsWith("Eres Antonia"));
  assert.ok(!juez.prompts[0].includes("mensaje_inicial"));
  assert.deepEqual(readdirSync(e.carpeta).sort(), ["rut-01.1.juicio.json", "rut-01.1.traza.json", "rut-01.2.juicio.json", "rut-01.2.traza.json"]);
});

test("no vuelve a juzgar una llamada que ya tiene juicio", async () => {
  const e = escenario();
  await juzgarCorrida(opciones(e, crearJuezFalso()));
  const antes = readFileSync(join(e.carpeta, "rut-01.1.juicio.json"), "utf8");
  const juez = juezContado();
  const r = await juzgarCorrida(opciones(e, juez));
  assert.equal(juez.llamadas, 0);
  assert.deepEqual(r.llamadas.map((l) => l.estado), ["guardado", "guardado"]);
  assert.equal(readFileSync(join(e.carpeta, "rut-01.1.juicio.json"), "utf8"), antes);
  assert.match(resumenDeJuzgar(r).at(-1) ?? "", /Juzgadas ahora: 0\. Ya tenían juicio: 2\. Con error: 0\./);
});

test("si la llamada cambio desde su juicio, avisa; con --rehacer la juzga de nuevo y guarda el anterior", async () => {
  const e = escenario();
  await juzgarCorrida(opciones(e, crearJuezFalso()));
  const ruta = join(e.carpeta, "rut-01.2.traza.json");
  const traza: Traza = JSON.parse(readFileSync(ruta, "utf8"));
  traza.turnos[0].respuesta = "Su RUT es dieciocho millones setecientos sesenta y cinco mil cuatrocientos treinta y dos, guion siete.";
  writeFileSync(ruta, JSON.stringify(traza));

  const sinRehacer = await juzgarCorrida(opciones(e, crearJuezFalso()));
  const segunda = sinRehacer.llamadas.find((l) => l.llamada.endsWith(".2"));
  assert.equal(segunda?.estado, "guardado");
  assert.equal(segunda?.entrada_cambio, true);
  assert.equal(segunda?.juicio?.cumplio, false);
  assert.ok(resumenDeJuzgar(sinRehacer).some((l) => l.includes("--rehacer")));

  const conRehacer = await juzgarCorrida(opciones(e, crearJuezFalso(), { rehacer: true }));
  assert.equal(conRehacer.llamadas.find((l) => l.llamada.endsWith(".2"))?.estado, "nuevo");
  const nuevo = juicioGuardado(e, 2);
  assert.equal(nuevo.cumplio, true);
  assert.equal((nuevo.reemplaza as Juicio).cumplio, false);
});

test("si el juez no pasa su control, no se juzga ninguna llamada", async () => {
  const e = escenario();
  const r = await juzgarCorrida(opciones(e, crearJuezFalso(), { control: cargarEjemplosDelJuez() }));
  assert.equal(r.anulada, true);
  assert.equal(r.control?.anulada, true);
  assert.ok(!existsSync(join(e.carpeta, "rut-01.1.juicio.json")));
  assert.match(resumenDeJuzgar(r).at(-1) ?? "", /no pasó su control/);
});

test("si el juez pasa su control, juzga", async () => {
  const e = escenario();
  const ejemplos = cargarEjemplosDelJuez();
  const guion: Record<string, RespuestaDelJuez> = {};
  for (const x of ejemplos) guion[claveDeLaLlamada(x.entrada)] = { razon: x.esperado.por_que, turno: 0, cumplio: x.esperado.cumplio };
  const r = await juzgarCorrida(opciones(e, crearJuezFalso({ guion }), { control: ejemplos }));
  assert.equal(r.anulada, false);
  assert.equal(r.control?.aciertos, ejemplos.length);
  assert.deepEqual(r.llamadas.map((l) => l.estado), ["nuevo", "nuevo"]);
});

test("la primera llamada se juzga sola para calentar la cache, y el resumen suma los tokens del control y de la corrida", async () => {
  const e = escenario();
  const ejemplos = cargarEjemplosDelJuez();
  const guion: Record<string, RespuestaDelJuez> = {};
  for (const x of ejemplos) guion[claveDeLaLlamada(x.entrada)] = { razon: x.esperado.por_que, turno: 0, cumplio: x.esperado.cumplio };
  const base = crearJuezFalso({ guion });
  let activas = 0;
  const alEmpezar: Record<string, number> = {};
  const conUso: Juez = {
    id: base.id,
    async juzgar(entrada) {
      alEmpezar[`${entrada.configuracion}/${entrada.repeticion}`] = activas++;
      await new Promise<void>((listo) => setImmediate(listo));
      activas--;
      return { ...(await base.juzgar(entrada)), uso: { input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 2000, output_tokens: 50 } };
    },
  };
  // Mas llamadas del mismo prompt, para que haya paralelo despues de la primera.
  const traza: Traza = JSON.parse(readFileSync(join(e.carpeta, "rut-01.1.traza.json"), "utf8"));
  for (const n of [3, 4, 5]) writeFileSync(join(e.carpeta, `rut-01.${n}.traza.json`), JSON.stringify({ ...traza, repeticion: n }));

  const r = await juzgarCorrida(opciones(e, conUso, { control: ejemplos }));
  assert.equal(r.anulada, false);
  assert.equal(alEmpezar["simple-1-base/1"], 0, "la primera de la corrida empieza sola");
  assert.ok([2, 3, 4, 5].some((n) => alEmpezar[`simple-1-base/${n}`] > 0), "el resto va en paralelo");
  const total = ejemplos.length + 5;
  assert.deepEqual(r.tokens, { juicios: total, entrada: 100 * total, cache_escritos: 0, cache_leidos: 2000 * total, salida: 50 * total });
  const resumen = resumenDeJuzgar(r);
  assert.match(resumen.at(-2) ?? "", new RegExp(`Tokens del juez en ${total} juicio\\(s\\): entrada sin caché ${100 * total}, escritos en caché 0, leídos de caché ${2000 * total}, salida ${50 * total}\\.`));
  assert.match(resumen.at(-1) ?? "", /Juzgadas ahora: 5\./);
  // Cada juicio.json guarda su uso.
  assert.deepEqual(juicioGuardado(e, 1).uso, { input_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 2000, output_tokens: 50 });

  // Lo ya juzgado no suma tokens: no se gasto nada.
  const otra = await juzgarCorrida(opciones(e, conUso));
  assert.equal(otra.tokens, null);
  assert.ok(!resumenDeJuzgar(otra).some((l) => l.startsWith("Tokens del juez")));
});

test("sin el system prompt de la configuracion no juzga; con --prompt, si", async () => {
  const e = escenario();
  rmSync(join(e.configuraciones, "simple-1-base.json"));
  const sinPrompt = await juzgarCorrida(opciones(e, crearJuezFalso()));
  assert.deepEqual(sinPrompt.llamadas.map((l) => l.estado), ["error", "error"]);
  assert.match(sinPrompt.llamadas[0].mensaje ?? "", /--prompt/);
  const conPrompt = await juzgarCorrida(opciones(e, crearJuezFalso(), { prompt: join(e.configuraciones, "prompts", "simple.md") }));
  assert.deepEqual(conPrompt.llamadas.map((l) => l.estado), ["nuevo", "nuevo"]);
});

test("una llamada de un caso que no esta en el pack queda con error y las demas se juzgan", async () => {
  const e = escenario();
  const traza: Traza = JSON.parse(readFileSync(join(e.carpeta, "rut-01.1.traza.json"), "utf8"));
  writeFileSync(join(e.carpeta, "no-existe.1.traza.json"), JSON.stringify({ ...traza, caso: "no-existe" }));
  const r = await juzgarCorrida(opciones(e, crearJuezFalso()));
  assert.deepEqual(r.llamadas.map((l) => `${l.llamada} ${l.estado}`), [
    "simple-1-base/no-existe.1 error",
    "simple-1-base/rut-01.1 nuevo",
    "simple-1-base/rut-01.2 nuevo",
  ]);
});

test("una corrida con corrida.json: el system prompt y el pack salen de ahi, tambien para un agente propio", async () => {
  const e = escenario();
  rmSync(join(e.configuraciones, "simple-1-base.json"));
  writeFileSync(join(e.carpeta, "prompt-propio.md"), "---\nmensaje_inicial: \"Hola.\"\n---\n\nEres el agente propio de un equipo. Pide el RUT y repítelo.\n");
  writeFileSync(join(e.carpeta, "corrida.json"), JSON.stringify({ pack: PACK, configuracion: "agente propio", prompt: "prompt-propio.md" }));
  const juez = juezContado();
  const r = await juzgarCorrida({ corridas: [e.carpeta], configuraciones: e.configuraciones, raiz: e.raiz, juez });
  assert.deepEqual(r.llamadas.map((l) => l.estado), ["nuevo", "nuevo"]);
  assert.equal(juez.prompts[0], "Eres el agente propio de un equipo. Pide el RUT y repítelo.");

  writeFileSync(join(e.carpeta, "corrida.json"), JSON.stringify({ pack: PACK, configuracion: "agente propio", prompt: "no-existe.md" }));
  await assert.rejects(juzgarCorrida({ corridas: [e.carpeta], configuraciones: e.configuraciones, raiz: e.raiz, juez }), /no-existe\.md/);
});

test("los argumentos: --corrida o --todas, con valor separado o con =", async () => {
  const { leerArgumentosDeJuzgar } = await import("./juzgar.ts");
  assert.deepEqual(leerArgumentosDeJuzgar(["--corrida", "corridas/x", "--juez=falso", "--rehacer"]).valores, { corrida: "corridas/x", juez: "falso" });
  assert.ok(leerArgumentosDeJuzgar(["--rehacer", "--sin-control"]).banderas.has("sin-control"));
  assert.throws(() => leerArgumentosDeJuzgar(["--corrida", "a", "--todas", "b"]), /no las dos/);
  assert.throws(() => leerArgumentosDeJuzgar(["--juez", "otro"]), /anthropic o falso/);
  assert.throws(() => leerArgumentosDeJuzgar(["--paralelo", "0"]), /paralelo/);
  assert.throws(() => leerArgumentosDeJuzgar(["--corrida"]), /falta su valor/);
  assert.throws(() => leerArgumentosDeJuzgar(["--otra=1"]), /desconocida/);
});

test("el comando juzga con el juez falso sin salir a la red", () => {
  const e = escenario();
  const r = spawnSync(
    process.execPath,
    [join(import.meta.dirname, "juzgar.ts"), "--todas", e.corridas, `--pack=${PACK}`, `--configuraciones=${e.configuraciones}`, `--raiz=${e.raiz}`, "--juez=falso"],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /Juzgadas ahora: 2/);
  assert.ok(existsSync(join(e.carpeta, "rut-01.2.juicio.json")));
  const otra = spawnSync(process.execPath, [join(import.meta.dirname, "juzgar.ts"), "--juez=otro"], { encoding: "utf8" });
  assert.equal(otra.status, 2);
});

test("el comando con una corrida y --juez falso, en la forma fija de los tres comandos", () => {
  const e = escenario();
  writeFileSync(join(e.carpeta, "corrida.json"), JSON.stringify({ pack: PACK, configuracion: "agente propio", prompt: join(e.configuraciones, "prompts", "simple.md") }));
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "juzgar.ts"), "--corrida", e.carpeta, "--juez", "falso"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(existsSync(join(e.carpeta, "rut-01.1.juicio.json")));
});

test("sin ANTHROPIC_API_KEY el juez real termina con un mensaje claro y codigo 1, sin juzgar nada", () => {
  const e = escenario();
  const entorno = { ...process.env };
  delete entorno.ANTHROPIC_API_KEY;
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "juzgar.ts"), "--corrida", e.carpeta], { encoding: "utf8", env: entorno });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /ANTHROPIC_API_KEY/);
  assert.ok(!existsSync(join(e.carpeta, "rut-01.1.juicio.json")));
});
