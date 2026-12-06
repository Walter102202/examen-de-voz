import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";

const plantilla = join(import.meta.dirname, "..", "..", "packs", "plantilla");
const ejecutar = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, "init.ts"), ...args], { encoding: "utf8" });
function inventario(raiz: string, carpeta = raiz): unknown[] {
  return readdirSync(carpeta, { withFileTypes: true }).flatMap(e => {
    const ruta = join(carpeta, e.name);
    return e.isDirectory() ? [[relative(raiz, ruta), "carpeta"], ...inventario(raiz, ruta)] : [[relative(raiz, ruta), readFileSync(ruta)]];
  });
}
test("init copia bytes y subcarpetas, en destino nuevo o vacio", t => {
  const antes = inventario(plantilla);
  const dir = mkdtempSync(join(tmpdir(), "init-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const existe of [false, true]) {
    const destino = join(dir, String(existe));
    if (existe) mkdirSync(destino);
    const r = ejecutar(destino);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /README\.md/);
    assert.deepEqual(inventario(destino), antes);
  }
  assert.deepEqual(inventario(plantilla), antes);
});
test("init no sobrescribe y rechaza destino dentro de la plantilla o falta de argumento", t => {
  const antes = inventario(plantilla);
  const dir = mkdtempSync(join(tmpdir(), "init-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "existente.txt"), "intacto");
  const inventarioAntes = inventario(dir);
  assert.equal(ejecutar(dir).status, 1);
  assert.deepEqual(inventario(dir), inventarioAntes);
  assert.equal(ejecutar(join(plantilla, "no-crear")).status, 1);
  assert.deepEqual(inventario(plantilla), antes);
  assert.equal(ejecutar().status, 2);
});
