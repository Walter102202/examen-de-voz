import assert from "node:assert/strict";
import { test } from "node:test";
import { ejemplosDeCantidad, ejemplosDeNumeros, leerCantidad, leerNumeros, palabrasACifras, numerosPendiente } from "./numeros.ts";

for (const ejemplo of ejemplosDeNumeros) {
  test(ejemplo.nombre, () => {
    assert.deepEqual(leerNumeros(ejemplo.texto).map(n => n.cifras), ejemplo.cifras);
  });
}
for (const ejemplo of ejemplosDeCantidad) {
  test(`cantidad: ${ejemplo.texto}`, () => {
    assert.equal(leerCantidad(ejemplo.texto), ejemplo.valor);
  });
}

test("cantidades hasta 999.999.999, género y decenas sin y", () => {
  assert.equal(numerosPendiente, false);
  assert.equal(leerCantidad("novecientos noventa y nueve millones novecientos noventa y nueve mil novecientos noventa y nueve"), 999999999);
  assert.equal(leerCantidad("mil"), 1000);
  assert.equal(leerCantidad("una centena"), null);
  assert.equal(leerCantidad("doscientas treinta una"), 231);
  assert.equal(leerCantidad("veinte y una"), 21);
  assert.equal(leerCantidad("un millón una"), 1000001);
  assert.deepEqual(leerNumeros("tengo una duda"), []);
  assert.deepEqual(leerNumeros("cero cero ocho").map(n => n.cifras), ["0", "0", "8"]);
  assert.deepEqual(leerNumeros("001").map(n => n.cifras), ["001"]);
});

test("posiciones originales, formas y sustitución sin alterar lo demás", () => {
  const texto = "¡CERO, veintidós y 3:15!";
  assert.deepEqual(leerNumeros(texto), [
    { cifras: "0", valor: 0, forma: "digito", inicio: 1, fin: 5, fragmento: "CERO" },
    { cifras: "22", valor: 22, forma: "cantidad", inicio: 7, fin: 16, fragmento: "veintidós" },
    { cifras: "3", valor: 3, forma: "cifras", inicio: 19, fin: 20, fragmento: "3" },
    { cifras: "15", valor: 15, forma: "cifras", inicio: 21, fin: 23, fragmento: "15" },
  ]);
  assert.equal(palabrasACifras(texto), "¡0, 22 y 3:15!");
  assert.equal(palabrasACifras("18.765.432 y treinta y cinco mil"), "18.765.432 y 35000");
});
