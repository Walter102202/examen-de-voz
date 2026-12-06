import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { evaluarGate } from "./gate.ts";
import { casoMinimo, packMinimo, resultadosMinimos } from "../contratos/ejemplos/minimos.ts";
import { etiquetaDe } from "../contratos/resultados.ts";
import type { Resultados } from "../contratos/resultados.ts";

const ejecutar = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, "gate.ts"), ...args], { encoding: "utf8" });
function conPuntaje(valor: number | null): Resultados {
  const r = structuredClone(resultadosMinimos);
  r.puntaje.valor = valor;
  r.puntaje.etiqueta = valor === null ? null : etiquetaDe(valor);
  return r;
}

test("minimo inclusivo, sin juez falla", () => {
  for (const [valor, pasa] of [[74, false], [75, true], [null, false]] as const) {
    const r = evaluarGate(conPuntaje(valor), { minimo: 75 });
    assert.equal(r.pasa, pasa);
    assert.match(r.lineas[0], pasa ? /^pasa.*75/ : /^falla/);
    if (valor === null) assert.match(r.lineas[0], /sin juez/);
  }
});
function par(grupos: { momento: string; nueva: number; base: number }[]) {
  const nuevo = structuredClone(resultadosMinimos);
  const base = structuredClone(resultadosMinimos);
  nuevo.casos = [];
  base.casos = [];
  for (const g of grupos) {
    for (let n = 0; n < g.nueva + g.base; n++) {
      const c = { ...structuredClone(resultadosMinimos.casos[0]), id: "caso-" + nuevo.casos.length, momento: g.momento };
      nuevo.casos.push({ ...c, estado: n < g.nueva ? "cumple" : "no-cumple" });
      base.casos.push({ ...c, estado: n < g.nueva ? "no-cumple" : "cumple" });
    }
  }
  return { nuevo, base };
}
test("regresion binomial: 4-16 falla, 8-12 pasa; empate total no oculta momento peor", () => {
  for (const [n, b, pasa] of [[4, 16, false], [8, 12, true]] as const) {
    const p = par([{ momento: "rut", nueva: n, base: b }]);
    assert.equal(evaluarGate(p.nuevo, { base: p.base }).pasa, pasa);
  }
  const p = par([{ momento: "rut", nueva: 0, base: 10 }, { momento: "plata", nueva: 10, base: 0 }]);
  const r = evaluarGate(p.nuevo, { base: p.base });
  assert.equal(r.pasa, false);
  assert.match(r.lineas[0], /total empate.*rut peor/);
});
test("base requiere mismo examen y al menos un caso juzgado en comun", () => {
  const p = par([{ momento: "rut", nueva: 2, base: 2 }]);
  const otro = structuredClone(p.base);
  otro.casos.pop();
  assert.match(evaluarGate(p.nuevo, { base: otro }).lineas[0], /^falla.*distinto examen/);
  p.base.casos.forEach(c => c.estado = "sin-juzgar");
  assert.match(evaluarGate(p.nuevo, { base: p.base }).lineas[0], /^falla.*0 casos juzgados/);
});
test("pack exige los criticos, incluso ausentes; limita lista de fallas", () => {
  const r = structuredClone(resultadosMinimos);
  assert.equal(evaluarGate(r, { casos: [casoMinimo] }).pasa, true);
  r.casos[0].estado = "no-cumple";
  assert.match(evaluarGate(r, { casos: [casoMinimo] }).lineas[0], /^falla.*rut-01/);
  r.casos = [];
  assert.match(evaluarGate(r, { casos: [casoMinimo] }).lineas[0], /^falla.*rut-01/);
  const casos = Array.from({ length: 12 }, (_, i) => ({ ...casoMinimo, id: "critico-" + i }));
  const linea = evaluarGate(r, { casos }).lineas[0];
  assert.match(linea, /y 2 más/);
  assert.ok(!linea.includes("critico-10"));
});
test("CLI: codigos 0, 1, 2, carga --pack y combina reglas", t => {
  const dir = mkdtempSync(join(tmpdir(), "gate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const archivo = join(dir, "resultados.json");
  writeFileSync(archivo, JSON.stringify(resultadosMinimos));
  assert.equal(ejecutar(archivo, "--minimo=75").status, 0);
  assert.equal(ejecutar(archivo).status, 2);
  assert.equal(ejecutar(join(dir, "ausente.json"), "--minimo=75").status, 2);
  for (const minimo of ["101", "-1", "75.5", "abc"]) assert.equal(ejecutar(archivo, "--minimo=" + minimo).status, 2);
  const pack = join(dir, "pack");
  mkdirSync(join(pack, "casos"), { recursive: true });
  writeFileSync(join(pack, "pack.yaml"), JSON.stringify(packMinimo));
  writeFileSync(join(pack, packMinimo.ficha), "Ficha falsa");
  writeFileSync(join(pack, "casos", "caso.json"), JSON.stringify(casoMinimo));
  const pasa = ejecutar(archivo, "--pack=" + pack, "--base=" + archivo, "--minimo=75");
  assert.equal(pasa.status, 0, pasa.stderr);
  assert.equal(pasa.stdout.trim().split(/\r?\n/).length, 3);
  const r = conPuntaje(74);
  r.casos[0].estado = "no-cumple";
  writeFileSync(archivo, JSON.stringify(r));
  const falla = ejecutar(archivo, "--pack=" + pack, "--minimo=75");
  assert.equal(falla.status, 1);
  assert.match(falla.stdout, /rut-01/);
  for (const texto of ["{", "{}"]) {
    writeFileSync(archivo, texto);
    assert.equal(ejecutar(archivo, "--minimo=75").status, 2);
  }
});
