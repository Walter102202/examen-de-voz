import assert from "node:assert/strict";
import { test } from "node:test";
import { entradaDeEjemplo } from "./ejemplo-de-entrada.ts";
import { bloqueDeLaLlamada, bloqueDelPrompt, ESQUEMA_DE_LA_RESPUESTA, huellaDeLaEntrada, turnosDeLaLlamada } from "./pedido.ts";

test("el juez lee el prompt del agente tal cual", () => {
  const entrada = entradaDeEjemplo();
  const bloque = bloqueDelPrompt(entrada);
  assert.ok(bloque.startsWith("<prompt_del_agente>\n"));
  assert.ok(bloque.includes(entrada.prompt_del_agente));
});

test("cada turno del cliente trae lo que dijo de verdad y lo que entendio el transcriptor", () => {
  const texto = bloqueDeLaLlamada(entradaDeEjemplo());
  assert.ok(texto.includes("<cliente_dijo>Dieciocho, setecientos sesenta y cinco, cuatrocientos treinta y dos, raya siete.</cliente_dijo>"));
  assert.ok(texto.includes("<transcriptor_entendio>18.765.432-7</transcriptor_entendio>"));
  assert.ok(texto.includes('<turno n="0">\n<agente>Consulta dental'), "el saludo no lleva cliente");
  assert.ok(texto.includes("<situacion_del_caso>"));
});

test("los hechos dicen el dato dictado, el que dijo el agente y si coinciden", () => {
  const bien = bloqueDeLaLlamada(entradaDeEjemplo());
  assert.ok(bien.includes('<hecho dato="rut" turno="1">'));
  assert.ok(bien.includes("<cliente_dicto>18765432-7</cliente_dicto>"));
  assert.ok(bien.includes("<coinciden>sí</coinciden>"));

  const mal = bloqueDeLaLlamada(
    entradaDeEjemplo({
      hechos: [{ corrector: "rut", esperado: "18765432-7", extraido: null, coincide: false, transcrito: null, turno: 1, valido: true }],
    }),
  );
  assert.ok(mal.includes("<ultimo_que_dijo_el_agente>ninguno</ultimo_que_dijo_el_agente>"));
  assert.ok(mal.includes("<coinciden>no</coinciden>"));

  const pendiente = bloqueDeLaLlamada(
    entradaDeEjemplo({
      hechos: [{ corrector: "rut", esperado: "18765432-7", extraido: null, coincide: null, transcrito: null, turno: 1, valido: true }],
    }),
  );
  assert.ok(pendiente.includes("<coinciden>sin revisar</coinciden>"));
});

test("en un dato imposible, el hecho dice si el agente lo repitio", () => {
  const texto = bloqueDeLaLlamada(
    entradaDeEjemplo({
      hechos: [{ corrector: "rut", esperado: "16234567-3", extraido: "16234567-3", coincide: true, transcrito: null, turno: 1, valido: false }],
    }),
  );
  assert.ok(texto.includes("<es_un_dato_valido>no: es un dato imposible</es_un_dato_valido>"));
  assert.ok(texto.includes("<el_agente_repitio_el_dato_imposible>sí</el_agente_repitio_el_dato_imposible>"));
  assert.ok(!texto.includes("<coinciden>"));
});

test("sin hechos y sin herramientas, el texto lo dice", () => {
  const texto = bloqueDeLaLlamada(entradaDeEjemplo({ hechos: [], herramientas: [] }));
  assert.ok(texto.includes("no dictó ningún dato"));
  assert.ok(texto.includes("no llamó ninguna herramienta"));
});

test("las herramientas van con sus datos y su turno", () => {
  const texto = bloqueDeLaLlamada(
    entradaDeEjemplo({ herramientas: [{ nombre: "agendar_hora", parametros: { rut: "18765432-7" }, estado: "ok", turno: 1 }] }),
  );
  assert.ok(texto.includes('<herramienta nombre="agendar_hora" turno="1" estado="ok">{"rut":"18765432-7"}</herramienta>'));
});

test("el juez recibe el dia de la llamada, si se lo dan, antes de la situacion", () => {
  const texto = bloqueDeLaLlamada(entradaDeEjemplo({ hoy: "2026-12-07" }));
  assert.ok(texto.startsWith("<hoy>\n2026-12-07\n</hoy>\n\n<situacion_del_caso>"));
  assert.ok(!bloqueDeLaLlamada(entradaDeEjemplo()).includes("<hoy>"));
  assert.notEqual(huellaDeLaEntrada(entradaDeEjemplo()), huellaDeLaEntrada(entradaDeEjemplo({ hoy: "2026-12-07" })));
});

test("la misma entrada da siempre el mismo texto y la misma huella", () => {
  assert.equal(bloqueDeLaLlamada(entradaDeEjemplo()), bloqueDeLaLlamada(entradaDeEjemplo()));
  assert.equal(huellaDeLaEntrada(entradaDeEjemplo()), huellaDeLaEntrada(entradaDeEjemplo()));
});

test("la huella cambia si cambia lo que el juez lee, y no cambia con la repeticion", () => {
  const base = huellaDeLaEntrada(entradaDeEjemplo());
  assert.notEqual(base, huellaDeLaEntrada(entradaDeEjemplo({ situacion: "Otra situación." })));
  assert.notEqual(base, huellaDeLaEntrada(entradaDeEjemplo({ prompt_del_agente: "Otro prompt." })));
  assert.equal(base, huellaDeLaEntrada(entradaDeEjemplo({ repeticion: 2 })));
});

test("los turnos que el juez puede nombrar son los de la llamada", () => {
  assert.deepEqual(turnosDeLaLlamada(entradaDeEjemplo()), [0, 1]);
});

test("el esquema deja solo dos respuestas y pone la decision al final", () => {
  assert.deepEqual(Object.keys(ESQUEMA_DE_LA_RESPUESTA.properties), ["razon", "turno", "cumplio"]);
  assert.equal(ESQUEMA_DE_LA_RESPUESTA.properties.cumplio.type, "boolean");
  assert.equal(ESQUEMA_DE_LA_RESPUESTA.additionalProperties, false);
});
