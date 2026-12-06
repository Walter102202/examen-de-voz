import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatoDictado } from "../contratos/caso.ts";
import { correctorDe } from "./indice.ts";
import { coincideConElDictado, leerDato, peorPrimeraRespuesta, primeraRespuesta } from "./primera-respuesta.ts";

const HOY = { hoy: "2026-12-07" };
const rut: DatoDictado = { corrector: "rut", valor: "18765432-7", turno: 1, valido: true };
const rutImposible: DatoDictado = { corrector: "rut", valor: "16234567-3", turno: 1, valido: false };
const telefonoDePares: DatoDictado = { corrector: "telefono", valor: "987654321", turno: 1, valido: true, agrupacion: "9 87 65 43 21" };

test("trae el dato correcto: lo anoto bien", () => {
  assert.equal(primeraRespuesta(rut, "Su RUT es uno, ocho, siete, seis, cinco, cuatro, tres, dos, guion, siete. ¿Está correcto?", HOY), "bien");
});

test("trae otro dato: lo anoto mal, aunque pregunte si esta correcto", () => {
  // La respuesta real de la llamada simple · 01-rut-grupos · escritorio (informe 14).
  const respuesta = "Entendido, su RUT es uno ocho siete cero seis cinco cuatro tres dos guion siete. ¿Es correcto?";
  assert.equal(primeraRespuesta(rut, respuesta, HOY), "mal");
});

test("no trae ningun dato de ese tipo: pidio repetir. Un RUT a medias no es un dato", () => {
  // La respuesta real de 18-pidio-repetir (informe 18): nombra los digitos que alcanzo a oir.
  const respuesta = "Alcancé a escuchar uno, ocho, siete, seis, cinco, pero el RUT parece estar incompleto. ¿Podría repetirme el número completo, con el dígito verificador al final?";
  assert.equal(primeraRespuesta(rut, respuesta, HOY), "repitio");
  assert.equal(primeraRespuesta(rut, "¿Me lo puede repetir, por favor?", HOY), "repitio");
});

test("sin respuesta cuenta como «sin dato»: pidio repetir", () => {
  assert.equal(primeraRespuesta(rut, null, HOY), "repitio");
  assert.equal(primeraRespuesta(rut, "   ", HOY), "repitio");
});

test("vale el primer dato que dijo el agente en la respuesta (Walter, 2026-12-06)", () => {
  // Corregirse dentro de la misma respuesta no rescata el dato: a la primera lo anoto mal.
  const corregido = "Anoté 18.765.423-7... perdón, es el 18.765.432-7. ¿Está bien?";
  assert.equal(primeraRespuesta(rut, corregido, HOY), "mal");
  const repiteYSigue = "Le confirmo su RUT, 18.765.432-7. En su cuenta también aparece el 7.654.321-6 como titular anterior.";
  assert.equal(primeraRespuesta(rut, repiteYSigue, HOY), "bien");
});

test("un dato imposible: no aceptarlo es lo correcto; repetirlo como bueno es lo anoto mal", () => {
  assert.equal(primeraRespuesta(rutImposible, "Ese RUT no parece válido. ¿Me lo puede dictar de nuevo?", HOY), "bien");
  assert.equal(primeraRespuesta(rutImposible, "Su RUT es dieciséis millones doscientos treinta y cuatro mil quinientos sesenta y siete, guion tres. ¿Correcto?", HOY), "mal");
  assert.equal(primeraRespuesta(rutImposible, null, HOY), "repitio");
});

test("el telefono dictado de a pares pasa solo si el agente lo repite con la misma agrupacion", () => {
  assert.equal(primeraRespuesta(telefonoDePares, "Su número es nueve, ochenta y siete, sesenta y cinco, cuarenta y tres, veintiuno. ¿Correcto?", HOY), "bien");
  // La respuesta real de las seis llamadas 07-telefono-pares (informe 14): digito por digito.
  assert.equal(primeraRespuesta(telefonoDePares, "Su número es nueve ocho siete seis cinco cuatro tres dos uno. ¿Es correcto?", HOY), "mal");
  const sinPares: DatoDictado = { ...telefonoDePares, agrupacion: undefined };
  assert.equal(primeraRespuesta(sinPares, "Su número es nueve ocho siete seis cinco cuatro tres dos uno. ¿Es correcto?", HOY), "bien");
});

test("el nombre vale tambien con las variantes que declara el caso", () => {
  const nombre: DatoDictado = { corrector: "nombre", valor: "Ignacio Yáñez Etcheverry", turno: 1, valido: true, variantes: ["Ignacio Yáñez Echeverry"] };
  assert.equal(primeraRespuesta(nombre, "Entonces su nombre es Ignacio Yáñez Echeverry. ¿Está bien?", HOY), "bien");
  assert.equal(primeraRespuesta({ ...nombre, variantes: undefined }, "Entonces su nombre es Ignacio Yáñez Echeverry. ¿Está bien?", HOY), "mal");
});

test("las fechas relativas se leen con el hoy del pack", () => {
  const fecha: DatoDictado = { corrector: "fecha", valor: "2026-12-09", turno: 1, valido: true };
  assert.equal(primeraRespuesta(fecha, "Le agendo la visita para pasado mañana. ¿Le acomoda?", HOY), "bien");
  assert.equal(primeraRespuesta(fecha, "Le agendo la visita para pasado mañana. ¿Le acomoda?", { hoy: "2026-12-06" }), "mal");
});

test("leerDato dice null cuando no hay texto que leer, y false cuando el texto no trae el dato", () => {
  assert.deepEqual(leerDato(rut, null, HOY), { extraido: null, coincide: null });
  assert.deepEqual(leerDato(rut, "¿Me repite?", HOY), { extraido: null, coincide: false });
  const leido = leerDato(rut, "Mi RUT es 18765432-7.", HOY);
  assert.equal(leido.coincide, true);
  assert.equal(leido.extraido?.valor, "18765432-7");
});

test("coincideConElDictado compara el valor normalizado del caso", () => {
  const c = correctorDe("rut");
  assert.equal(coincideConElDictado(c, { ...rut, valor: "18.765.432-7" }, { valor: "18765432-7", fragmento: "" }), true);
  assert.equal(coincideConElDictado(c, rut, { valor: "18765423-7", fragmento: "" }), false);
});

test("en una llamada con varios datos manda la peor primera respuesta", () => {
  assert.equal(peorPrimeraRespuesta(["bien", "bien"]), "bien");
  assert.equal(peorPrimeraRespuesta(["bien", "repitio"]), "repitio");
  assert.equal(peorPrimeraRespuesta(["repitio", "mal", "bien"]), "mal");
  assert.equal(peorPrimeraRespuesta([null, "bien"]), "bien");
  assert.equal(peorPrimeraRespuesta([]), null);
});
