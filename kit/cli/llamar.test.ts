// El comando que llama, contra el servidor falso. Sin red y sin creditos.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { Caso } from "../contratos/caso.ts";
import { packMinimo } from "../contratos/ejemplos/minimos.ts";
import { validarTraza } from "../contratos/traza.ts";
import { creditosDe, peorCasoMs } from "../arnes/corrida.ts";
import { carpetaTemporal, casoDePrueba, escribirAudiosDe, servidorFalsoOSalta, turnoDePrueba } from "../arnes/falso/apoyo-de-pruebas.ts";
import type { GuionFalso } from "../arnes/falso/servidor.ts";

const COMANDO = path.join(import.meta.dirname, "llamar.ts");
const GUION: GuionFalso = {
  saludo: { dice: "Hola, habla Antonia, de Tenca Telecom.", audio_ms: 400 },
  turnos: [{ responde: "Anotado.", audio_ms: 400, demora_ms: 600 }],
  silencio_fin_ms: 400,
};
// Un identificador de mentira, sin la forma de uno real.
const IDENTIFICADOR = "identificador-de-prueba-que-no-se-guarda";

// Corre el comando sin bloquear: el servidor falso vive en este mismo proceso.
function correrComando(args: string[]): Promise<{ codigo: number | null; salida: string; errores: string }> {
  const entorno = { ...process.env };
  delete entorno.LLAMADAS_REALES;
  return new Promise((resolver) => {
    const hijo = spawn(process.execPath, [COMANDO, ...args], { env: entorno });
    let salida = "";
    let errores = "";
    hijo.stdout.on("data", (d) => (salida += d));
    hijo.stderr.on("data", (d) => (errores += d));
    hijo.on("close", (codigo) => resolver({ codigo, salida, errores }));
  });
}

// Un pack chico en una carpeta temporal: pack.yaml (JSON tambien es YAML), la ficha y sus casos.
function escribirPack(carpeta: string, casos: Caso[] = [casoDePrueba("rut-01", [turnoDePrueba("rut-01")])]): string {
  const pack = path.join(carpeta, "pack");
  fs.mkdirSync(path.join(pack, "casos"), { recursive: true });
  fs.writeFileSync(path.join(pack, "pack.yaml"), JSON.stringify({ ...packMinimo, momentos: [{ id: "rut", nombre: "RUT", casos: casos.length }] }));
  fs.writeFileSync(path.join(pack, "ficha.md"), "Ficha de prueba.\n");
  for (const caso of casos) fs.writeFileSync(path.join(pack, "casos", `${caso.id}.json`), JSON.stringify(caso));
  escribirAudiosDe(pack, casos);
  return pack;
}

const leerJson = (ruta: string) => JSON.parse(fs.readFileSync(ruta, "utf8"));

test("sin LLAMADAS_REALES=si el comando no llama a nadie", async (t) => {
  const carpeta = carpetaTemporal(t);
  const corrida = path.join(carpeta, "corridas", "prueba-1-base");
  const r = await correrComando(["--pack", escribirPack(carpeta), "--configuracion", "prueba-1-base", "--corrida", corrida, "--tope-creditos", "1000"]);
  assert.equal(r.codigo, 1);
  assert.match(r.errores, /LLAMADAS_REALES=si/);
  assert.equal(fs.existsSync(corrida), false);
});

test("toda corrida real lleva tope: sin --tope-creditos no parte, y la tarifa solo se cambia contra el falso", async (t) => {
  const carpeta = carpetaTemporal(t);
  const pack = escribirPack(carpeta);
  const corrida = path.join(carpeta, "corridas", "prueba-1-base");
  const sinTope = await correrComando(["--pack", pack, "--configuracion", "prueba-1-base", "--corrida", corrida]);
  assert.equal(sinTope.codigo, 1);
  assert.match(sinTope.errores, /--tope-creditos/);
  assert.equal(fs.existsSync(corrida), false);

  const tarifa = await correrComando(["--pack", pack, "--configuracion", "prueba-1-base", "--corrida", corrida, "--tope-creditos", "1000", "--creditos-por-minuto", "1"]);
  assert.equal(tarifa.codigo, 2);
  assert.match(tarifa.errores, /--creditos-por-minuto va solo con --url/);

  // En seco no llama: no pide tope, y muestra el peor caso.
  const enSeco = await correrComando(["--pack", pack, "--configuracion", "simple-1-base", "--corrida", corrida, "--repeticiones", "1", "--en-seco"]);
  assert.equal(enSeco.codigo, 0, enSeco.errores);
  assert.match(enSeco.salida, /Peor caso: 607 creditos/, "75 s a 485 por minuto");
  assert.equal(fs.existsSync(corrida), false);
});

test("--tope-creditos contra el falso: no abre la llamada que podria pasarlo, y el gasto se suma en corrida.json", async (t) => {
  const servidor = await servidorFalsoOSalta(t, GUION);
  if (!servidor) return;
  const carpeta = carpetaTemporal(t);
  const casos = ["rut-01", "rut-02", "rut-03"].map((id) => casoDePrueba(id, [turnoDePrueba(id)]));
  const pack = escribirPack(carpeta, casos);
  const corrida = path.join(carpeta, "corridas", "prueba-1-base");
  // A 60 creditos por minuto, un credito es un segundo de conexion: la prueba no espera minutos.
  const peor = creditosDe(peorCasoMs(casos[0]), 60);
  assert.ok(Number.isInteger(peor));
  const comun = ["--pack", pack, "--configuracion", "prueba-1-base", "--corrida", corrida, "--repeticiones", "1", "--url", servidor.url, "--creditos-por-minuto", "60"];

  // Un tope justo para una llamada.
  const una = await correrComando([...comun, "--tope-creditos", String(peor)]);
  assert.equal(una.codigo, 0, una.errores + una.salida);
  assert.equal(servidor.llamadas.length, 1);
  assert.match(una.salida, /Gasto estimado de esta corrida: 1 llamada\(s\), [\d,]+ minutos de conexion, \d+ creditos/);
  assert.match(una.salida, /Se detuvo antes de pasar el tope/);
  const primero = leerJson(path.join(corrida, "corrida.json")).gasto;
  assert.equal(primero.llamadas, 1);
  assert.ok(primero.minutos > 0 && primero.creditos > 0);

  // Al reanudar con el mismo tope, cuenta lo ya gastado: no abre ninguna.
  const ninguna = await correrComando([...comun, "--tope-creditos", String(peor)]);
  assert.equal(ninguna.codigo, 0, ninguna.errores);
  assert.equal(servidor.llamadas.length, 1);
  assert.match(ninguna.salida, /Ya gastado en esta carpeta: 1 llamada/);
  assert.deepEqual(leerJson(path.join(corrida, "corrida.json")).gasto, primero);

  // Con un tope mayor, hace las que faltan y suma el gasto.
  const resto = await correrComando([...comun, "--tope-creditos", String(peor * 10)]);
  assert.equal(resto.codigo, 0, resto.errores);
  assert.equal(servidor.llamadas.length, 3);
  assert.match(resto.salida, /En total en esta carpeta: 3 llamada/);
  const total = leerJson(path.join(corrida, "corrida.json"));
  assert.equal(total.gasto.llamadas, 3);
  assert.ok(total.gasto.creditos > primero.creditos);
  assert.equal(total.configuracion, "prueba-1-base", "corrida.json sigue trayendo lo de antes");
});

test("los argumentos van con su nombre y en la forma fija", async (t) => {
  const carpeta = carpetaTemporal(t);
  const pack = escribirPack(carpeta);
  const sinCorrida = await correrComando(["--pack", pack, "--configuracion", "x", "--url", "ws://127.0.0.1:1/"]);
  assert.equal(sinCorrida.codigo, 2);
  assert.match(sinCorrida.errores, /--corrida/);
  const losDos = await correrComando(["--pack", pack, "--configuracion", "x", "--agente", IDENTIFICADOR, "--corrida", "c", "--url", "ws://127.0.0.1:1/"]);
  assert.equal(losDos.codigo, 2);
  const sinPrompt = await correrComando(["--pack", pack, "--agente", IDENTIFICADOR, "--corrida", "c", "--url", "ws://127.0.0.1:1/"]);
  assert.equal(sinPrompt.codigo, 2);
  assert.match(sinPrompt.errores, /--prompt/);
  // Un nombre suelto vale como --configuracion.
  const suelto = await correrComando(["prueba-1-base", "--pack", pack, "--corrida", "c", "--en-seco", "--url", "ws://127.0.0.1:1/"]);
  assert.equal(suelto.codigo, 0, suelto.errores);
  assert.match(suelto.salida, /configuracion prueba-1-base/);
  const inventada = await correrComando(["--corrdia", "c"]);
  assert.equal(inventada.codigo, 2);
  assert.match(inventada.errores, /--corrdia/);
});

test("en seco muestra el plan, no conecta y no escribe nada", async (t) => {
  const servidor = await servidorFalsoOSalta(t, { turnos: [] });
  if (!servidor) return;
  const carpeta = carpetaTemporal(t);
  const corrida = path.join(carpeta, "corridas", "prueba-1-base");
  const r = await correrComando(["--pack", escribirPack(carpeta), "--configuracion", "prueba-1-base", "--corrida", corrida, "--repeticiones", "2", "--en-seco", "--url", servidor.url]);
  assert.equal(r.codigo, 0, r.errores);
  assert.match(r.salida, /rut-01\.1/);
  assert.match(r.salida, /rut-01\.2/);
  assert.match(r.salida, /no se llamo a nadie/);
  assert.equal(servidor.llamadas.length, 0);
  assert.equal(fs.existsSync(corrida), false);
});

test("una configuracion contra el servidor falso: corrida.json y la traza en la carpeta de la corrida, y se reanuda", async (t) => {
  const servidor = await servidorFalsoOSalta(t, GUION);
  if (!servidor) return;
  const carpeta = carpetaTemporal(t);
  const pack = escribirPack(carpeta, [casoDePrueba("rut-01", [turnoDePrueba("rut-01")]), casoDePrueba("rut-02", [turnoDePrueba("rut-02")])]);
  const corrida = path.join(carpeta, "corridas", "prueba-1-base");
  const args = ["--pack", pack, "--configuracion", "prueba-1-base", "--corrida", corrida, "--caso", "rut-01", "--caso", "rut-02", "--repeticiones", "1", "--url", servidor.url];

  const primera = await correrComando(args);
  assert.equal(primera.codigo, 0, primera.errores + primera.salida);
  assert.match(primera.salida, /2 guardada/);
  const datos = leerJson(path.join(corrida, "corrida.json"));
  assert.equal(datos.configuracion, "prueba-1-base");
  assert.equal(path.resolve(datos.pack), path.resolve(pack));
  assert.equal(datos.prompt, "configuraciones/prompts/simple.md");
  for (const nombre of ["rut-01.1.traza.json", "rut-02.1.traza.json"]) {
    const traza = leerJson(path.join(corrida, nombre));
    assert.deepEqual(validarTraza(traza), []);
    assert.equal(traza.origen, "falso");
    assert.equal(traza.configuracion, "prueba-1-base");
  }
  assert.ok(fs.existsSync(path.join(corrida, "rut-01.1.agente.wav")));

  const segunda = await correrComando(args);
  assert.equal(segunda.codigo, 0, segunda.errores);
  assert.match(segunda.salida, /No hay llamadas nuevas/);
  assert.equal(servidor.llamadas.length, 2);

  // La misma carpeta no puede recibir otra configuracion.
  const otra = await correrComando(["--pack", pack, "--configuracion", "prueba-2-otra", "--corrida", corrida, "--url", servidor.url]);
  assert.equal(otra.codigo, 2);
  assert.match(otra.errores, /otra corrida/);
  assert.equal(servidor.llamadas.length, 2);
});

test("un agente propio: corrida.json dice «agente propio», trae su prompt y nunca el identificador", async (t) => {
  const servidor = await servidorFalsoOSalta(t, GUION);
  if (!servidor) return;
  const carpeta = carpetaTemporal(t);
  const pack = escribirPack(carpeta);
  const prompt = path.join(carpeta, "mi-prompt.md");
  fs.writeFileSync(prompt, "Eres Antonia, de Tenca Telecom.\n");
  const corrida = path.join(carpeta, "corridas", "mi-agente");
  const r = await correrComando(["--pack", pack, "--agente", IDENTIFICADOR, "--prompt", prompt, "--corrida", corrida, "--repeticiones", "1", "--url", servidor.url]);
  assert.equal(r.codigo, 0, r.errores + r.salida);
  const datos = leerJson(path.join(corrida, "corrida.json"));
  assert.equal(datos.configuracion, "agente propio");
  assert.equal(path.resolve(datos.prompt), path.resolve(prompt));
  const traza = leerJson(path.join(corrida, "rut-01.1.traza.json"));
  assert.equal(traza.configuracion, "mi-agente", "el id de un agente propio es el nombre de su carpeta");
  for (const nombre of fs.readdirSync(corrida)) {
    assert.ok(!fs.readFileSync(path.join(corrida, nombre)).includes(IDENTIFICADOR), `${nombre} trae el identificador del agente`);
  }
  assert.ok(!r.salida.includes(IDENTIFICADOR), "el comando no muestra el identificador");
});

test("una etiqueta «cuando» que el arnes no reconoce se avisa: ese turno sale en el orden del guion", async (t) => {
  const carpeta = carpetaTemporal(t);
  const raro = casoDePrueba("raro", [turnoDePrueba("raro-1"), turnoDePrueba("raro-2", { cuando: "pide-algo-raro" })], { objetivo: "conversacion" });
  const r = await correrComando(["--pack", escribirPack(carpeta, [raro]), "--configuracion", "prueba-1-base", "--corrida", path.join(carpeta, "c"), "--en-seco", "--url", "ws://127.0.0.1:1/"]);
  assert.equal(r.codigo, 0, r.errores);
  assert.match(r.salida, /Aviso: .*pide-algo-raro.*orden del guion/);
});

test("con --agente corre por defecto solo lo que el cliente dicta; con --configuracion, todo el pack", async (t) => {
  const carpeta = carpetaTemporal(t);
  const casos = [
    casoDePrueba("rut-01", [turnoDePrueba("rut-01")]),
    casoDePrueba("datos-01", [turnoDePrueba("datos-01")], { momento: "datos", objetivo: "capturar" }),
    casoDePrueba("entregar-01", [turnoDePrueba("entregar-01")], { momento: "entregar", objetivo: "entregar" }),
    casoDePrueba("resolver-01", [turnoDePrueba("resolver-01")], { momento: "resolver", objetivo: "resolver" }),
  ];
  const pack = escribirPack(carpeta, casos);
  const prompt = path.join(carpeta, "mi-prompt.md");
  fs.writeFileSync(prompt, "Eres un agente.\n");
  const comun = ["--pack", pack, "--corrida", path.join(carpeta, "c"), "--repeticiones", "1", "--en-seco", "--url", "ws://127.0.0.1:1/"];

  const propio = await correrComando([...comun, "--agente", IDENTIFICADOR, "--prompt", prompt]);
  assert.equal(propio.codigo, 0, propio.errores);
  assert.match(propio.salida, /2 casos: los que el cliente dicta/);
  assert.match(propio.salida, /rut-01\.1/);
  assert.match(propio.salida, /datos-01\.1/);
  assert.doesNotMatch(propio.salida, /entregar-01|resolver-01/);

  const telco = await correrComando([...comun, "--configuracion", "prueba-1-base"]);
  assert.match(telco.salida, /4 casos: todo el pack/);
  assert.match(telco.salida, /resolver-01\.1/);

  const aMano = await correrComando([...comun, "--agente", IDENTIFICADOR, "--prompt", prompt, "--momentos", "entregar,rut"]);
  assert.match(aMano.salida, /2 casos de entregar, rut/);
  assert.match(aMano.salida, /entregar-01\.1/);
});
