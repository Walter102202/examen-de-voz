import assert from "node:assert/strict";
import { test } from "node:test";
import { cargarInstrucciones, leerInstrucciones } from "./instrucciones.ts";

test("las instrucciones cargan con su version y su huella", () => {
  const i = cargarInstrucciones();
  assert.match(i.version, /^juez-\d+$/);
  assert.match(i.huella, /^[0-9a-f]{12}$/);
  assert.ok(i.texto.length > 500);
  assert.ok(!i.texto.startsWith("---"), "el texto no lleva la cabecera");
});

test("las instrucciones sirven para cualquier agente: no nombran el pack ni el producto", () => {
  const { texto } = cargarInstrucciones();
  for (const palabra of ["telco", "wifi", "router", "internet", "cachai", "elevenlabs"]) {
    assert.ok(!texto.toLowerCase().includes(palabra), `las instrucciones nombran «${palabra}»`);
  }
});

test("las instrucciones piden solo dos respuestas y dicen que un dato malo no decide solo", () => {
  const { texto } = cargarInstrucciones();
  assert.match(texto, /cumplió o no cumplió/);
  assert.match(texto, /Un dato mal anotado no decide por sí solo/);
});

test("la huella no depende de los saltos de linea de Windows", () => {
  const unix = leerInstrucciones("---\nversion: juez-9\n---\n\nUno.\nDos.\n");
  const windows = leerInstrucciones("---\r\nversion: juez-9\r\n---\r\n\r\nUno.\r\nDos.\r\n");
  assert.equal(unix.version, "juez-9");
  assert.equal(unix.huella, windows.huella);
});

test("un cambio en el texto cambia la huella", () => {
  const a = leerInstrucciones("---\nversion: juez-9\n---\nUno.\n");
  const b = leerInstrucciones("---\nversion: juez-9\n---\nUno!\n");
  assert.notEqual(a.huella, b.huella);
});

test("sin version en la cabecera no carga", () => {
  assert.throws(() => leerInstrucciones("Sin cabecera.\n"), /version/);
  assert.throws(() => leerInstrucciones("---\nautor: nadie\n---\nTexto.\n"), /version/);
});
