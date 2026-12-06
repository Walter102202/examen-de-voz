import test from "node:test";
import assert from "node:assert/strict";
import { revisarPack } from "./revisar-pack.ts";
import { casoMinimo, packMinimo } from "../contratos/ejemplos/minimos.ts";
import type { Caso, DatoDictado } from "../contratos/caso.ts";
import { correctorDe } from "../correctores/indice.ts";

function caso(dato?: Partial<DatoDictado>, texto?: string): Caso {
  const c = structuredClone(casoMinimo);
  if (dato) Object.assign(c.datos[0], dato);
  if (texto) c.turnos[0].texto = texto;
  return c;
}

function pack(casos: number) {
  return { ...structuredClone(packMinimo), momentos: [{ id: "rut", nombre: "RUT", casos }] };
}

const revisar = (casos: Caso[] = [caso()], p = pack(casos.length), existe = (_ruta: string) => true, exigir = false) =>
  revisarPack(p, casos, p.hoy, existe, exigir);
const tiene = (errores: string[], numero: number) => assert.ok(errores.some(e => e.startsWith(`[${numero}]`)), errores.join("\n"));

function diverso(): Caso[] {
  return [caso(), ...[2, 3].map(i => ({ ...caso(), id: `rut-0${i}`, frase: `rut-0${i}` })),
    { ...caso({ valor: "18765432-0", valido: false }, "mi RUT es 18765432-0"), id: "rut-04", frase: "rut-04", tipo: "no-debe-aceptar" }];
}

test("pack minimo sin audio: no hay errores y resume momento y tipo", () => {
  const r = revisar([caso()], pack(1), () => { throw new Error("no debe consultar el disco"); });
  assert.deepEqual(r.errores, []);
  assert.deepEqual(r.resumen, { total: 1, por_momento: { rut: 1 }, por_tipo: { base: 1, aguanta: 0, "no-debe-aceptar": 0 } });
  tiene(r.avisos, 15);
});

test("1: formatos de pack y caso invalidos sin lanzar excepcion", () => {
  const p = pack(1);
  p.hoy = "ayer";
  tiene(revisar([caso()], p).errores, 1);
  const c = caso();
  c.turnos = [];
  tiene(revisar([c]).errores, 1);
});

test("2: id duplicado", () => {
  const casos = diverso();
  casos[1].id = casos[0].id;
  tiene(revisar(casos).errores, 2);
});

test("3: momento desconocido o cantidad incorrecta", () => {
  const c = caso();
  c.momento = "otro";
  tiene(revisar([c]).errores, 3);
  tiene(revisar([caso()], pack(2)).errores, 3);
});

test("4: corrector inexistente o pendiente", () => {
  tiene(revisar([caso({ corrector: "inexistente" })]).errores, 4);
  const c = correctorDe("rut");
  const pendiente = c.pendiente;
  try {
    c.pendiente = true;
    tiene(revisar().errores, 4);
  } finally {
    c.pendiente = pendiente;
  }
});

test("5: valor sin normalizar", () => {
  const errores = revisar([caso({ valor: "18.765.432-7" })]).errores;
  assert.equal(errores.length, 1);
  tiene(errores, 5);
});

test("6: el texto dicta otro RUT; fecha relativa usa hoy del pack", () => {
  const c = caso({ valor: "7654321-6" });
  tiene(revisar([c]).errores, 6);
  assert.deepEqual(revisar([caso({ corrector: "fecha", valor: "2026-12-09" }, "pasado mañana")]).errores, []);
});

test("7: modulo 11, longitud y validez declarada", () => {
  const malo = caso({ valor: "18765432-0" }, "mi RUT es 18765432-0");
  tiene(revisar([malo]).errores, 7);
  malo.tipo = "no-debe-aceptar";
  malo.datos[0].valido = false;
  assert.deepEqual(revisar([malo]).errores, []);
  tiene(revisar([caso({ valor: "187654321-7" }, "mi RUT es 187654321-7")]).errores, 7);
  tiene(revisar([{ ...caso({ valido: false }), tipo: "no-debe-aceptar" }]).errores, 7);
});

test("8: agrupacion del telefono no coincide", () => {
  const c = caso({ corrector: "telefono", valor: "987654321", agrupacion: "9 87 65 43 21" }, "el telefono es 9 87 65 43 21");
  assert.deepEqual(revisar([c]).errores, []);
  c.datos[0].agrupacion = "9 87 65 43 22";
  tiene(revisar([c]).errores, 8);
});

test("9: aguanta debe apuntar a un base con igual frase y texto", () => {
  const casos = diverso();
  const c: Caso = { ...structuredClone(casos[0]), id: "rut-01-ruido", tipo: "aguanta", audio: "ruido", base: casos[0].id };
  casos.push(c);
  assert.deepEqual(revisar(casos).errores, []);
  c.base = "ausente";
  tiene(revisar(casos).errores, 9);
  c.base = casos[3].id;
  tiene(revisar(casos).errores, 9);
  c.base = casos[0].id;
  c.frase = "otra";
  tiene(revisar(casos).errores, 9);
  c.frase = casos[0].frase;
  c.turnos[0].texto += " ¿Anotó?";
  tiene(revisar(casos).errores, 9);
});

test("10: tipo no-debe-aceptar y datos invalidos", () => {
  tiene(revisar([{ ...caso(), tipo: "no-debe-aceptar" }]).errores, 10);
  tiene(revisar([caso({ valido: false, valor: "18765432-0" })]).errores, 10);
});

test("11: menos de cuatro frases o sin caso de rechazo", () => {
  const casos = diverso();
  assert.deepEqual(revisar(casos).errores, []);
  tiene(revisar(casos.slice(0, 3)).errores, 11);
  casos[3].frase = casos[0].frase;
  tiene(revisar(casos).errores, 11);
  casos[3] = { ...caso(), id: "rut-04", frase: "rut-04" };
  tiene(revisar(casos).errores, 11);
});

test("12: exige cada audio normal, repetir y corregir", () => {
  const c = caso();
  c.turnos[0].si_pide_repetir = { texto: c.turnos[0].texto, audio: "audio/repetir.wav" };
  const rutas = [c.turnos[0].audio, c.turnos[0].si_pide_repetir.audio, c.turnos[0].si_anota_mal!.audio];
  for (const ruta of rutas) {
    const errores = revisar([c], pack(1), r => r !== ruta, true).errores;
    assert.equal(errores.length, 1);
    tiene(errores, 12);
    assert.ok(errores[0].includes(ruta));
  }
});

test("13: campos de identificador prohibidos en pack o caso", () => {
  tiene(revisar([caso()], { ...pack(1), ...{ agentId: "omitido" } }).errores, 13);
  const c = { ...caso(), detalle: { conversationId: "omitido" } };
  tiene(revisar([c]).errores, 13);
});

test("14: ejemplo del corrector que no cumple su declaracion", () => {
  const c = correctorDe("rut");
  const ejemplos = c.ejemplos;
  try {
    c.ejemplos = [...ejemplos, { nombre: "ejemplo roto", texto: "sin dato", esperado: "18765432-7", pasa: true }];
    tiene(revisar().errores, 14);
  } finally {
    c.ejemplos = ejemplos;
  }
});

test("15 y 16: faltan condiciones de audio y se mezclan origenes", () => {
  const casos = diverso();
  casos[1].origen = "real";
  const r = revisar(casos);
  assert.deepEqual(r.errores, []);
  tiene(r.avisos, 15);
  tiene(r.avisos, 16);
  const c = caso();
  const variantes: Caso[] = ["telefono", "ruido"].map(audio => ({
    ...c, id: `${c.id}-${audio}`, audio: audio as Caso["audio"], tipo: "aguanta", base: c.id,
  }));
  assert.ok(!revisar([c, ...variantes]).avisos.some(a => a.startsWith("[15]")));
});

test("15: excluye los rechazos, pero exige las tres condiciones de base y aguanta", () => {
  const [base, , , rechazo] = diverso();
  const aguanta: Caso = { ...base, id: `${base.id}-ruido`, tipo: "aguanta", audio: "ruido", base: base.id };
  const avisosAudio = (casos: Caso[]) => revisar(casos).avisos.filter(a => a.startsWith("[15]"));
  assert.deepEqual(avisosAudio([rechazo]), []);
  assert.equal(avisosAudio([base, rechazo]).length, 1);
  assert.equal(avisosAudio([base, aguanta, rechazo]).length, 1);
  assert.match(avisosAudio([base, aguanta, rechazo])[0], /telefono\.$/);
});
