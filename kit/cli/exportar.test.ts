import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { leerIndiceJs, leerResultadosJs, textoDelIndice, textoDeResultados } from "./exportar.ts";
import { resultadosMinimos, indiceMinimo, trazaMinima } from "../contratos/ejemplos/minimos.ts";
import { validarIndice, validarResultados } from "../contratos/resultados.ts";
import type { Indice, Resultados } from "../contratos/resultados.ts";
import { armarIndice } from "../puntaje/armar.ts";

const raiz = join(import.meta.dirname, "..", "..");
const id = resultadosMinimos.configuracion.id;
const ejecutar = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, "exportar.ts"), ...args], { encoding: "utf8" });
const json = (ruta: string, x: unknown) => writeFileSync(ruta, JSON.stringify(x));
function escenario(t: { after: (f: () => void) => void }) {
  const temporal = mkdtempSync(join(tmpdir(), "exportar-"));
  t.after(() => rmSync(temporal, { recursive: true, force: true }));
  const fuente = join(temporal, "resultados");
  const destino = join(temporal, "web");
  const corridas = join(temporal, "corridas");
  mkdirSync(fuente);
  mkdirSync(destino);
  const r = structuredClone(resultadosMinimos);
  const indice = armarIndice([r], indiceMinimo.pack, id, r.alcance, r.generado);
  const guardar = () => {
    json(join(fuente, "indice.json"), indice);
    json(join(fuente, id + ".json"), r);
  };
  guardar();
  return { fuente, destino, corridas, r, indice, guardar, correr: (...args: string[]) => ejecutar(fuente, "--destino=" + destino, "--corridas=" + corridas, ...args) };
}

test("todos los JS de la web se reconstruyen byte a byte, con contratos validos", () => {
  const carpeta = join(raiz, "web", "datos");
  const nombres = readdirSync(carpeta).filter(n => n.endsWith(".js"));
  assert.ok(nombres.includes("indice.js"));
  for (const nombre of nombres) {
    const bytes = readFileSync(join(carpeta, nombre));
    const texto = bytes.toString("utf8");
    if (nombre === "indice.js") {
      const indice = leerIndiceJs(texto) as Indice;
      assert.deepEqual(validarIndice(indice), [], nombre);
      assert.deepEqual(Buffer.from(textoDelIndice(indice)), bytes, nombre);
    } else {
      const { id, resultados } = leerResultadosJs(texto);
      assert.equal(id + ".js", nombre);
      assert.deepEqual(validarResultados(resultados), [], nombre);
      assert.deepEqual(Buffer.from(textoDeResultados(resultados as Resultados)), bytes, nombre);
    }
  }
});

test("exporta y conserva los datos; omite sin-rendir; pasa el revisor de publicacion", t => {
  const e = escenario(t);
  e.indice.configuraciones.push({ ...e.indice.configuraciones[0], id: "otra", archivo: "otra.json", estado: "sin-rendir" });
  e.guardar();
  const salida = e.correr();
  assert.equal(salida.status, 0, salida.stderr);
  assert.deepEqual(readdirSync(e.destino).sort(), ["indice.js", id + ".js"].sort());
  const indice = leerIndiceJs(readFileSync(join(e.destino, "indice.js"), "utf8"));
  const resultados = leerResultadosJs(readFileSync(join(e.destino, id + ".js"), "utf8")).resultados;
  assert.deepEqual(indice, e.indice);
  assert.deepEqual(resultados, e.r);
  assert.deepEqual(validarIndice(indice), []);
  assert.deepEqual(validarResultados(resultados), []);
  const revision = spawnSync(process.execPath, [join(raiz, "despliegue", "revisar.mjs"), e.destino], { encoding: "utf8" });
  assert.equal(revision.status, 0, revision.stdout + revision.stderr);
});

test("sin los argumentos obligatorios sale 2", () => {
  assert.equal(ejecutar().status, 2);
  assert.equal(ejecutar("resultados").status, 2);
});

for (const problema of ["indice invalido", "resultados invalidos", "faltan resultados", "id fuera del indice", "clave", "ruta", "JS antiguo"] as const) {
  test("no escribe nada con " + problema, t => {
    const e = escenario(t);
    const anterior = join(e.destino, "indice.js");
    writeFileSync(anterior, "anterior");
    let secreto: string | undefined;
    switch (problema) {
      case "indice invalido": json(join(e.fuente, "indice.json"), { version: 2 }); break;
      case "resultados invalidos": json(join(e.fuente, id + ".json"), { version: 2 }); break;
      case "faltan resultados": rmSync(join(e.fuente, id + ".json")); break;
      case "id fuera del indice": json(join(e.fuente, "otra.json"), { ...e.r, configuracion: { ...e.r.configuracion, id: "otra" } }); break;
      case "clave": secreto = "sk-" + "x".repeat(30); e.r.casos[0].llamadas[0].razon = secreto; e.guardar(); break;
      case "ruta": secreto = "C:\\Users\\persona\\documento"; e.r.casos[0].llamadas[0].razon = secreto; e.guardar(); break;
      case "JS antiguo": writeFileSync(join(e.destino, "antiguo.js"), "antiguo"); break;
    }
    const antes = readdirSync(e.destino).map(n => [n, readFileSync(join(e.destino, n))]);
    const salida = e.correr();
    assert.equal(salida.status, 1, salida.stdout + salida.stderr);
    assert.ok(salida.stderr);
    if (secreto) assert.ok(!salida.stderr.includes(secreto));
    assert.deepEqual(readdirSync(e.destino).map(n => [n, readFileSync(join(e.destino, n))]), antes);
  });
}

test("solo copia audios seleccionados, avisa si faltan y valida el resultado publicado", t => {
  const e = escenario(t);
  const carpeta = join(e.corridas, id);
  mkdirSync(carpeta, { recursive: true });
  const bytes = Buffer.from("RIFF audio de prueba");
  writeFileSync(join(carpeta, "muestra.wav"), bytes);
  json(join(carpeta, "rut-01.1.traza.json"), { ...trazaMinima, audio_agente: "muestra.wav" });
  json(join(carpeta, "rut-01.2.traza.json"), { ...trazaMinima, repeticion: 2 });
  const caso = e.r.casos[0];
  // Exactamente tres llamadas, traiga resultadosMinimos una o tres.
  caso.llamadas = [caso.llamadas[0], { ...caso.llamadas[0], repeticion: 2 }, { ...caso.llamadas[0], repeticion: 3 }];
  json(join(carpeta, "rut-01.3.traza.json"), { ...trazaMinima, repeticion: 3, audio_agente: "ausente.wav" });
  e.r.casos.push({ ...structuredClone(caso), id: "sin-audio" });
  e.r.casos[1].llamadas[0].audio_agente = "viejo.wav";
  json(join(carpeta, "sin-audio.1.traza.json"), { ...trazaMinima, audio_agente: "muestra.wav" });
  e.guardar();
  const salida = e.correr("--audio=rut-01");
  assert.equal(salida.status, 0, salida.stderr);
  assert.match(salida.stderr, /Aviso:.*rut-01\.2/);
  assert.match(salida.stderr, /Aviso:.*rut-01\.3/);
  const { resultados } = leerResultadosJs(readFileSync(join(e.destino, id + ".js"), "utf8"));
  const r = resultados as Resultados;
  assert.match(r.casos[0].llamadas[0].audio_agente!, /^datos\/[\w./-]+\.(wav|mp3)$/);
  assert.equal(r.casos[0].llamadas[0].audio_agente, "datos/audio/" + id + "/rut-01.1.wav");
  assert.deepEqual(readFileSync(join(e.destino, "audio", id, "rut-01.1.wav")), bytes);
  assert.deepEqual(r.casos[0].llamadas.slice(1).map(l => l.audio_agente), [null, null]);
  assert.ok(r.casos[1].llamadas.every(l => l.audio_agente === null));
  assert.deepEqual(validarResultados(r), []);
  assert.deepEqual(validarIndice(leerIndiceJs(readFileSync(join(e.destino, "indice.js"), "utf8"))), []);
  const revision = spawnSync(process.execPath, [join(raiz, "despliegue", "revisar.mjs"), e.destino], { encoding: "utf8" });
  assert.equal(revision.status, 0, revision.stdout + revision.stderr);
});
