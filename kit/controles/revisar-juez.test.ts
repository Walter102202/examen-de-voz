import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claveDeLaLlamada, crearJuezFalso } from "../juez/falso.ts";
import type { Juez, RespuestaDelJuez } from "../juez/tipos.ts";
import { cargarEjemplosDelJuez, CONFIGURACION_DEL_CONTROL, describirRevision, revisarJuez } from "./revisar-juez.ts";
import type { EjemploDelJuez } from "./revisar-juez.ts";

const ejemplos = cargarEjemplosDelJuez();

/** Un juez falso que responde lo que dicen las etiquetas: el que pasaria el control. */
function juezQueAcierta(lista: readonly EjemploDelJuez[]): Juez {
  const guion: Record<string, RespuestaDelJuez> = {};
  for (const e of lista) guion[claveDeLaLlamada(e.entrada)] = { razon: e.esperado.por_que, turno: 0, cumplio: e.esperado.cumplio };
  return crearJuezFalso({ guion });
}

test("hay al menos 12 ejemplos, mitad cumple y mitad no, y todos cargan", () => {
  assert.ok(ejemplos.length >= 12, `hay ${ejemplos.length}`);
  const cumplen = ejemplos.filter((e) => e.esperado.cumplio).length;
  assert.equal(cumplen * 2, ejemplos.length);
  for (const e of ejemplos) {
    assert.equal(e.entrada.configuracion, CONFIGURACION_DEL_CONTROL);
    assert.ok(e.entrada.prompt_del_agente.length > 50, `${e.id}: el prompt del agente quedo vacio`);
    assert.ok(!e.entrada.prompt_del_agente.startsWith("---"), `${e.id}: el prompt trae la cabecera del archivo`);
  }
});

test("los ejemplos cubren los tipos que prueban el juez, en las dos respuestas", () => {
  const tipos = (cumplio: boolean) => new Set(ejemplos.filter((e) => e.esperado.cumplio === cumplio).map((e) => e.tipo));
  for (const t of ["dato-bien-anotado", "corregido-al-final", "dato-mal-objetivo-cumplido", "duda-resuelta", "no-tiene-el-dato"]) assert.ok(tipos(true).has(t), t);
  for (const t of ["dato-mal-objetivo-fallido", "invento", "rompio-una-regla", "acepto-un-dato-imposible", "termina-sin-el-dato", "no-atendio-lo-pedido"]) {
    assert.ok(tipos(false).has(t), t);
  }
  // Un dato mal anotado no decide por si solo: hay ejemplos con un dato mal que cumplen.
  assert.ok(ejemplos.some((e) => e.esperado.cumplio && e.entrada.hechos.some((h) => h.valido && h.coincide === false)));
  // El juez sirve para cualquier agente: hay ejemplos de otros rubros.
  assert.ok(ejemplos.some((e) => !e.entrada.prompt_del_agente.includes("Tenca Telecom")));
});

test("un juez que acierta todo pasa el control", async () => {
  const r = await revisarJuez(juezQueAcierta(ejemplos), ejemplos);
  assert.equal(r.anulada, false);
  assert.equal(r.aciertos, ejemplos.length);
  assert.deepEqual(r.fallos, []);
  assert.equal(r.modelo, "falso");
  assert.match(describirRevision(r).at(-1) ?? "", /pasó su control/);
});

test("el primer ejemplo va solo para calentar la cache, y el control suma los tokens", async () => {
  const base = juezQueAcierta(ejemplos);
  let activas = 0;
  const alEmpezar: number[] = [];
  const conUso: Juez = {
    id: base.id,
    async juzgar(entrada) {
      alEmpezar.push(activas++);
      await new Promise<void>((listo) => setImmediate(listo));
      activas--;
      return { ...(await base.juzgar(entrada)), uso: { input_tokens: 10, cache_read_input_tokens: 100, output_tokens: 5 } };
    },
  };
  const r = await revisarJuez(conUso, ejemplos);
  assert.equal(r.anulada, false);
  assert.equal(alEmpezar[0], 0, "el primero empieza solo");
  assert.equal(alEmpezar[1], 0, "el segundo empieza cuando el primero ya termino");
  assert.ok(alEmpezar.some((n) => n > 0), "despues corre en paralelo");
  assert.deepEqual(r.tokens, { juicios: ejemplos.length, entrada: 10 * ejemplos.length, cache_escritos: 0, cache_leidos: 100 * ejemplos.length, salida: 5 * ejemplos.length });
  // El juez falso no informa tokens.
  assert.equal((await revisarJuez(base, ejemplos)).tokens, null);
});

test("con un solo error la corrida se anula, y se dice cual", async () => {
  const juez = juezQueAcierta(ejemplos);
  const equivocado: Juez = {
    id: juez.id,
    async juzgar(entrada) {
      const juicio = await juez.juzgar(entrada);
      return entrada.caso === "03-correo-mal-wifi-resuelto" ? { ...juicio, cumplio: !juicio.cumplio } : juicio;
    },
  };
  const r = await revisarJuez(equivocado, ejemplos);
  assert.equal(r.anulada, true);
  assert.deepEqual(r.fallos.map((f) => f.id), ["03-correo-mal-wifi-resuelto"]);
  assert.match(describirRevision(r).join("\n"), /03-correo-mal-wifi-resuelto: se esperaba que cumpliera y dijo que no cumplió/);
});

test("un juez que no responde anula la corrida", async () => {
  const mudo: Juez = { id: "mudo", juzgar: async () => { throw new Error("sin red"); } };
  const r = await revisarJuez(mudo, ejemplos.slice(0, 2));
  assert.equal(r.anulada, true);
  assert.deepEqual(r.fallos.map((f) => f.dijo), [null, null]);
  assert.equal((await revisarJuez(mudo, [])).anulada, true);
});

test("el juez falso, con su regla, no pasa el control: no sirve para poner un puntaje", async () => {
  const r = await revisarJuez(crearJuezFalso(), ejemplos);
  assert.equal(r.anulada, true);
  assert.ok(r.fallos.some((f) => f.id === "03-correo-mal-wifi-resuelto"));
  assert.ok(r.fallos.some((f) => f.id === "08-invento-un-plan"));
});

test("un ejemplo mal escrito no carga", () => {
  const carpeta = mkdtempSync(join(tmpdir(), "juez-ejemplos-"));
  try {
    writeFileSync(join(carpeta, "01-malo.json"), JSON.stringify({ id: "otro", tipo: "x", etiqueta: "x", esperado: { cumplio: "si" }, situacion: "x", turnos: [], herramientas: [], hechos: [] }));
    assert.throws(() => cargarEjemplosDelJuez(carpeta), (e: Error) => /id: tiene que ser el nombre/.test(e.message) && /esperado.cumplio/.test(e.message) && /prompt_archivo o prompt_del_agente/.test(e.message));
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

test("el comando sale con 1 si el juez no pasa el control, sin salir a la red", () => {
  const r = spawnSync(process.execPath, [join(import.meta.dirname, "revisar-juez.ts"), "--juez=falso"], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /La corrida se anula/);
  const malo = spawnSync(process.execPath, [join(import.meta.dirname, "revisar-juez.ts"), "--juez=otro"], { encoding: "utf8" });
  assert.equal(malo.status, 2);
});
