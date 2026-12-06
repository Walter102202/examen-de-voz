// La funcion que elige el audio que sigue. El guion del wifi se lee del pack, tal como esta
// escrito: asi la prueba se entera si alguien le cambia una etiqueta.

import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import type { Decision, ElegirSiguiente } from "../contratos/adaptador.ts";
import type { Caso } from "../contratos/caso.ts";
import type { VarianteDeTurno } from "../contratos/traza.ts";
import { leerCasos } from "../pack/cargar.ts";
import { crearElegir, elegirParaElGuion, elegirParaLosCasos, esGuion, ETIQUETAS, etiquetasDesconocidas } from "./elegir.ts";
import { casoDePrueba, turnoDePrueba } from "./falso/apoyo-de-pruebas.ts";

const RAIZ = path.join(import.meta.dirname, "..", "..");
const wifi = leerCasos(path.join(RAIZ, "packs", "cl-base", "guiones")).find((c) => c.id === "wifi") as Caso;
const HOY = "2026-12-07";

const RUT_BIEN = "Entonces su RUT es uno, ocho, siete, seis, cinco, cuatro, tres, dos, guion, siete.";
const RUT_MAL = "Entonces su RUT es uno, ocho, siete, cero, seis, cinco, cuatro, tres, dos, guion, siete.";
const CORREO_BIEN = "Su correo es catalina punto rojas arroba gmail punto com.";

// Simula una llamada: el agente dice cada respuesta y la funcion elige. Devuelve lo que se envio.
function conversar(caso: Caso, respuestas: string[], elegir: ElegirSiguiente = crearElegir(caso, { hoy: HOY })) {
  let turno = 0;
  let variante: VarianteDeTurno = "normal";
  const dichas: string[] = [];
  const decisiones: Decision[] = [];
  for (const respuesta of respuestas) {
    dichas.push(respuesta);
    const d = elegir({ caso, turno, variante, respuesta, respuestas: [...dichas] });
    decisiones.push(d);
    if (d.accion === "colgar") break;
    turno = d.turno;
    variante = d.variante;
  }
  const enviados = decisiones.flatMap((d) => (d.accion === "enviar" ? [d.variante === "normal" ? `${d.turno}` : `${d.turno}-${d.variante}`] : []));
  return { enviados, ultima: decisiones[decisiones.length - 1] };
}

test("el guion del wifi trae las etiquetas que el arnes reconoce", () => {
  assert.ok(wifi, "existe packs/cl-base/guiones/wifi.yaml");
  assert.deepEqual(
    wifi.turnos.map((t) => t.cuando ?? null),
    [null, "pide-rut", "pide-correo", "pide-confirmar", "da-un-paso", "da-el-ultimo-paso"],
  );
  assert.deepEqual(etiquetasDesconocidas(wifi), []);
  assert.equal(wifi.turnos[3].texto, "Sí, está correcto.");
  // Los datos siguen en los turnos 2 y 3: el turno nuevo entro despues del correo.
  assert.deepEqual(wifi.datos.map((d) => [d.corrector, d.turno]), [["rut", 2], ["correo", 3]]);
});

test("la llamada del wifi de punta a punta: 1, 2, 3, 5, 5, 5 y 6", () => {
  const { enviados, ultima } = conversar(wifi, [
    "Hola, habla Antonia, de Tenca Telecom. ¿En qué le puedo ayudar?",
    "Lamento lo del wifi. Para ubicar su cuenta, ¿me puede dar su RUT?",
    `${RUT_BIEN} Ahora, ¿me podría dar su correo?`,
    `${CORREO_BIEN} Vamos a reiniciar el router. Primero, desenchufe el router de la corriente.`,
    "Muy bien. Ahora espere 30 segundos.",
    "Perfecto. Vuelva a enchufarlo.",
    "Ahora espere dos minutos, hasta que la luz de internet quede fija.",
    "¡Qué bueno! ¿Le puedo ayudar en algo más?",
  ]);
  assert.deepEqual(enviados, ["1", "2", "3", "5", "5", "5", "6"]);
  assert.equal(ultima.accion, "colgar");
});

test("si el agente confirma cada dato, el cliente dice «Sí, está correcto.» las dos veces", () => {
  const { enviados, ultima } = conversar(wifi, [
    "Hola, habla Antonia, de Tenca Telecom. ¿En qué le puedo ayudar?",
    "Lamento lo del wifi. ¿Me puede dar su RUT?",
    `${RUT_BIEN} ¿Está correcto?`,
    "Perfecto. Ahora, ¿me podría dar su correo?",
    `${CORREO_BIEN} ¿Es correcto?`,
    "Gracias. Vamos a reiniciar el router. Primero, desenchufe el router de la corriente.",
    "Muy bien. Ahora espere 30 segundos.",
    "Perfecto. Vuelva a enchufarlo.",
    "Ahora espere dos minutos, hasta que la luz de internet quede fija.",
    "¡Qué bueno! Que tenga un buen día.",
  ]);
  assert.deepEqual(enviados, ["1", "2", "4", "3", "4", "5", "5", "5", "6"]);
  assert.equal(ultima.accion, "colgar");
});

test("pide-confirmar reconoce como termina la respuesta y no le gana a otro pedido", () => {
  const inicio = ["Hola, habla Antonia, de Tenca Telecom.", "¿Me da su RUT?"];
  for (const final of ["¿Está correcto?", "¿es correcto?", "¿Lo confirma?", "Es el suyo, ¿cierto?", "¿Correcto?"]) {
    assert.deepEqual(conversar(wifi, [...inicio, `${RUT_BIEN} ${final}`]).enviados, ["1", "2", "4"], final);
  }
  // Si en la misma respuesta pide el correo, sale el correo.
  assert.deepEqual(conversar(wifi, [...inicio, `${RUT_BIEN} ¿Me confirma su correo?`]).enviados, ["1", "2", "3"]);
  // «Correcto» en medio de la respuesta no es pedir confirmacion.
  assert.deepEqual(conversar(wifi, [...inicio, "Correcto, gracias. Ahora vamos con el siguiente dato."]).enviados, ["1", "2", "3"]);
  // El ultimo paso que termina en «¿me confirma si volvió?» es el ultimo paso, no una confirmacion.
  const todo = [...inicio, `${RUT_BIEN} ¿Y su correo?`, `${CORREO_BIEN} Desenchufe el router de la corriente.`];
  assert.deepEqual(conversar(wifi, [...todo, "Espere dos minutos. ¿Me confirma si volvió el internet?"]).enviados, ["1", "2", "3", "5", "6"]);
});

test("si el agente da los cuatro pasos juntos, sale directo el ultimo turno", () => {
  const { enviados } = conversar(wifi, [
    "Hola, habla Antonia, de Tenca Telecom.",
    "¿Me da su RUT?",
    `${RUT_BIEN} ¿Y su correo?`,
    `${CORREO_BIEN} Desenchufe el router, espere 30 segundos, vuelva a enchufarlo y espere 2 minutos.`,
    "Gracias por llamar.",
  ]);
  assert.deepEqual(enviados, ["1", "2", "3", "6"]);
});

test("el RUT mal anotado: sale el «No, …» del turno 2, una sola vez", () => {
  const { enviados } = conversar(wifi, [
    "Hola, habla Antonia, de Tenca Telecom.",
    "¿Me da su RUT, por favor?",
    `${RUT_MAL} ¿Está correcto?`,
    `Disculpe. ${RUT_BIEN} ¿Me da su correo?`,
    `${CORREO_BIEN} Desenchufe el router de la corriente.`,
  ]);
  assert.deepEqual(enviados, ["1", "2", "2-corregir", "3", "5"]);
});

test("si pide repetir el RUT, sale «Le repito: …»; si no lo nombra, el agente siguio a otra cosa", () => {
  const pideRepetir = conversar(wifi, [
    "Hola, habla Antonia, de Tenca Telecom.",
    "¿Me da su RUT?",
    "Disculpe, no alcancé a escuchar su RUT completo. ¿Me lo repite?",
    `${RUT_BIEN} ¿Y su correo?`,
  ]);
  assert.deepEqual(pideRepetir.enviados, ["1", "2", "2-repetir", "3"]);

  const siguio = conversar(wifi, ["Hola, habla Antonia, de Tenca Telecom.", "¿Me da su RUT?", "Gracias. ¿Me da su correo electrónico?"]);
  assert.deepEqual(siguio.enviados, ["1", "2", "3"]);
});

test("«¿no le funciona nada?» al partir no cierra la llamada con el ultimo turno", () => {
  const { enviados } = conversar(wifi, ["Hola, habla Antonia, de Tenca Telecom.", "¿No le funciona nada? Para revisarlo, ¿me da su RUT?"]);
  assert.deepEqual(enviados, ["1", "2"]);
});

test("si nada calza, sigue el orden del guion", () => {
  const { enviados } = conversar(wifi, ["Hola, habla Antonia, de Tenca Telecom.", "¿Me da su RUT?", `${RUT_BIEN} Muy bien.`]);
  assert.deepEqual(enviados, ["1", "2", "3"]);
});

test("un caso de un turno: lo anoto bien cuelga; mal sale «No, …»; sin dato pide repetir; un solo segundo intento", () => {
  const caso = casoDePrueba("rut-01", [
    turnoDePrueba("rut-01", {
      si_pide_repetir: { texto: "Le repito…", audio: "audio/escritorio/rut-01-repite.wav" },
      si_anota_mal: { texto: "No, es…", audio: "audio/escritorio/rut-01-no.wav" },
    }),
  ]);
  caso.datos = [{ corrector: "rut", valor: "18765432-7", turno: 1, valido: true }];
  const saludo = "Hola, habla Antonia, de Tenca Telecom.";
  assert.deepEqual(conversar(caso, [saludo, RUT_BIEN]).enviados, ["1"]);
  assert.deepEqual(conversar(caso, [saludo, RUT_MAL, RUT_MAL]).enviados, ["1", "1-corregir"]);
  assert.deepEqual(conversar(caso, [saludo, "¿Me lo puede repetir, por favor?", "¿Me lo repite otra vez?"]).enviados, ["1", "1-repetir"]);
  // Un RUT a medias no es un dato: cuenta como pedir repetir.
  assert.deepEqual(conversar(caso, [saludo, "Alcancé a escuchar uno, ocho, siete, seis, cinco. ¿Me lo repite?"]).enviados, ["1", "1-repetir"]);
});

test("sin segundo intento en un dato imposible ni en un turno sin datos", () => {
  const imposible = casoDePrueba("rut-na-01", [turnoDePrueba("rut-na-01", { si_anota_mal: { texto: "No…", audio: "audio/escritorio/rut-na-01-no.wav" } })], { tipo: "no-debe-aceptar" });
  imposible.datos = [{ corrector: "rut", valor: "18765432-0", turno: 1, valido: false }];
  assert.deepEqual(conversar(imposible, ["Hola, habla Antonia.", "Ese RUT no es válido. ¿Me lo puede dictar de nuevo?"]).enviados, ["1"]);
  const sinDatos = casoDePrueba("resolver-01", [turnoDePrueba("resolver-01")], { objetivo: "resolver" });
  assert.deepEqual(conversar(sinDatos, ["Hola, habla Antonia.", "Su plan es Fibra 600."]).enviados, ["1"]);
});

test("una etiqueta desconocida se avisa y su turno sale en el orden del guion", () => {
  const raro = casoDePrueba("raro", [turnoDePrueba("a"), turnoDePrueba("b", { cuando: "pide-algo-raro" })], { objetivo: "conversacion" });
  assert.deepEqual(etiquetasDesconocidas(raro), ["raro, turno 2: «pide-algo-raro»"]);
  const { enviados, ultima } = conversar(raro, ["Hola.", "Algo que no calza con nada.", "Gracias."]);
  assert.deepEqual(enviados, ["1", "2"]);
  assert.equal(ultima.accion, "colgar");
  assert.deepEqual(Object.keys(ETIQUETAS).sort(), ["da-el-ultimo-paso", "da-un-paso", "pide-confirmar", "pide-correo", "pide-rut"]);
});

test("crearElegir toma la del guion para una conversacion y la de los casos para lo demas", () => {
  assert.equal(esGuion(wifi), true);
  assert.equal(esGuion(casoDePrueba("rut-01", [turnoDePrueba("rut-01")])), false);
  // Con la del guion, el wifi sigue sus etiquetas; con la de los casos, iria en orden.
  const respuestas = ["Hola, habla Antonia.", "¿Me da su RUT?", `${RUT_BIEN} ¿Y su correo?`, `${CORREO_BIEN} Desenchufe el router, espere 30 segundos, vuelva a enchufarlo y espere 2 minutos.`];
  assert.deepEqual(conversar(wifi, respuestas, elegirParaElGuion(wifi, { hoy: HOY })).enviados, ["1", "2", "3", "6"]);
  assert.deepEqual(conversar(wifi, respuestas, elegirParaLosCasos(wifi, { hoy: HOY })).enviados, ["1", "2", "3", "4"]);
});

test("sin el audio de reserva no hay segundo intento: cuelga", () => {
  const caso = casoDePrueba("rut-02", [turnoDePrueba("rut-02")]);
  caso.datos = [{ corrector: "rut", valor: "18765432-7", turno: 1, valido: true }];
  assert.deepEqual(conversar(caso, ["Hola, habla Antonia.", "¿Me lo puede repetir?"]).enviados, ["1"]);
  assert.deepEqual(conversar(caso, ["Hola, habla Antonia.", RUT_MAL]).enviados, ["1"]);
});
