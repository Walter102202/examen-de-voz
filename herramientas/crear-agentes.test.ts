import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { leerConfiguraciones, leerPrompt } from "../kit/pack/cargar.ts";
import { crearAgentes, principal } from "./crear-agentes.ts";

const raiz = join(import.meta.dirname, "..");
const configuraciones = leerConfiguraciones(join(raiz, "configuraciones"));
const prompts = Object.fromEntries(configuraciones.map((c) => [c.id, leerPrompt(join(raiz, c.archivo_del_prompt))]));
const clave = "clave-falsa-reconocible";
const direccion = "https://" + "ejemplo.invalid";
const secreto = "referencia-falsa";
const idFalso = (n: number) => "agent_" + n.toString(16).padStart(28, "0");

function escenario(t: TestContext) {
  const carpeta = mkdtempSync(join(tmpdir(), "crear-agentes-"));
  const archivoDeAgentes = join(carpeta, "agentes.local.json");
  t.after(() => {
    rmSync(archivoDeAgentes, { force: true });
    rmdirSync(carpeta);
  });
  const pedidos: { url: string; init: RequestInit }[] = [];
  const lineas: string[] = [];
  const opciones = {
    configuraciones, prompts, archivoDeAgentes,
    entorno: { TOCAR_ELEVENLABS: "si", ELEVENLABS_API_KEY: clave, DIRECCION_DEL_PROXY: direccion,
      ID_DEL_SECRETO_DEL_PROXY: secreto } as Record<string, string | undefined>,
    pedir: (async (url, init) => {
      pedidos.push({ url: String(url), init: init! });
      return Response.json({ agent_id: idFalso(pedidos.length) });
    }) as typeof fetch,
    escribir: (linea: string) => lineas.push(linea),
  };
  const leer = () => JSON.parse(readFileSync(archivoDeAgentes, "utf8"));
  const guardar = (mapa: Record<string, unknown>) => writeFileSync(archivoDeAgentes, JSON.stringify(mapa));
  return { opciones, pedidos, lineas, leer, guardar };
}

test("candados sin autorizacion o sin clave: cero pedidos y codigo 1", async (t) => {
  for (const variable of ["TOCAR_ELEVENLABS", "ELEVENLABS_API_KEY"]) {
    const e = escenario(t);
    delete e.opciones.entorno[variable];
    assert.equal(await principal([], e.opciones), 1);
    assert.equal(e.pedidos.length, 0);
    assert.match(e.lineas.join("\n"), new RegExp(variable));
    assert.match(e.lineas.join("\n"), /Walter/);
    assert.ok(!existsSync(e.opciones.archivoDeAgentes));
  }
});

test("las 14 solicitudes tienen todos y solo los campos acordados", async (t) => {
  const e = escenario(t);
  const r = await crearAgentes(e.opciones);
  assert.deepEqual(r, { creados: configuraciones.map((c) => c.id), ya_estaban: [], pendientes: [], falla: null });
  assert.equal(e.pedidos.length, 14);
  for (const [i, c] of configuraciones.entries()) {
    const { url, init } = e.pedidos[i];
    assert.equal(url, "https://api.elevenlabs.io/v1/convai/agents/create");
    assert.equal(init.method, "POST");
    assert.deepEqual(init.headers, { "xi-api-key": clave, "content-type": "application/json" });
    assert.ok(!String(init.body).includes(clave));
    const p = prompts[c.id];
    assert.ok(!p.prompt.startsWith("---"));
    assert.ok(!p.prompt.includes("mensaje_inicial:"));
    assert.deepEqual(JSON.parse(String(init.body)), {
      name: "examen-de-voz-" + c.id,
      conversation_config: {
        agent: {
          language: "es",
          first_message: p.mensaje_inicial,
          prompt: {
            prompt: p.prompt,
            ...(c.numero <= 3 ? { llm: "claude-haiku-5-5" } : {
              llm: "custom-llm",
              custom_llm: { url: direccion, model_id: c.modelo, api_key: { secret_id: secreto }, api_type: "chat_completions" },
            }),
            backup_llm_config: { preference: "disabled" },
          },
        },
        turn: { turn_eagerness: ["normal", "eager", "patient", "normal", "normal", "normal", "normal"][c.numero - 1] },
        asr: { user_input_audio_format: "pcm_16000" },
        tts: { agent_output_audio_format: "pcm_16000", voice_id: "kVp3G6YINMUwOL7ROfIF" },
      },
    }, c.id);
    assert.equal(e.leer()[c.agente], idFalso(i + 1));
    assert.ok(!e.lineas.join("\n").includes(idFalso(i + 1)));
  }
  assert.ok(!e.lineas.join("\n").includes(clave));
});

test("reusa texto u objeto con id, conserva claves ajenas y rellena las vacias", async (t) => {
  const e = escenario(t);
  const anteriores = {
    "simple-1-base": idFalso(50),
    "simple-2-apurado": { id: idFalso(51), otro: "conservar" },
    "ajeno": { id: idFalso(52) },
    "simple-3-paciente": { id: " " },
  };
  e.guardar(anteriores);
  const r = await crearAgentes(e.opciones);
  assert.deepEqual(r.ya_estaban, ["simple-1-base", "simple-2-apurado"]);
  assert.equal(e.pedidos.length, 12);
  const mapa = e.leer();
  for (const k of ["simple-1-base", "simple-2-apurado", "ajeno"] as const) assert.deepEqual(mapa[k], anteriores[k]);
  assert.equal(mapa["simple-3-paciente"], idFalso(1));
  const otro = await crearAgentes(e.opciones);
  assert.equal(otro.ya_estaban.length, 14);
  assert.equal(e.pedidos.length, 12);
});

test("persiste el primero antes del segundo, detiene al fallar y oculta clave e identificadores", async (t) => {
  for (const tipo of ["HTTP", "sin id", "red"]) {
    const e = escenario(t);
    const pedir = e.opciones.pedir;
    e.opciones.pedir = async (url, init) => {
      if (e.pedidos.length === 0) return pedir(url, init);
      assert.deepEqual(e.leer(), { "simple-1-base": idFalso(1) });
      e.pedidos.push({ url: String(url), init: init! });
      if (tipo === "red") throw new Error("Error de red");
      if (tipo === "sin id") return Response.json({});
      return new Response(clave + " " + idFalso(1) + " " + idFalso(99), { status: 422 });
    };
    const r = await crearAgentes(e.opciones);
    assert.equal(e.pedidos.length, 2);
    assert.deepEqual(e.leer(), { "simple-1-base": idFalso(1) });
    assert.deepEqual(r.creados, ["simple-1-base"]);
    assert.equal(r.falla?.id, "simple-2-apurado");
    assert.match(r.falla!.mensaje, tipo === "HTTP" ? /422/ : tipo === "sin id" ? /agent_id/ : /red/);
    assert.equal(r.pendientes.length, 13);
    const salida = e.lineas.join("\n");
    for (const privado of [clave, idFalso(1), idFalso(99)]) assert.ok(!salida.includes(privado));
    if (tipo === "HTTP") assert.ok(salida.includes("[clave]"));
    // El comando propaga la falla a su codigo de salida al reanudar.
    assert.equal(await principal(["--solo=simple-2-apurado"], e.opciones), 1);
  }
});

test("faltas de proxy no impiden las seis directas, dejan ocho pendientes y codigo 1", async (t) => {
  for (const [variable, valor] of [
    ["DIRECCION_DEL_PROXY", undefined],
    ["ID_DEL_SECRETO_DEL_PROXY", undefined],
    ["DIRECCION_DEL_PROXY", "http://" + "ejemplo.invalid"],
  ] as const) {
    const e = escenario(t);
    e.opciones.entorno[variable] = valor;
    const r = await crearAgentes(e.opciones);
    assert.equal(r.falla, null);
    assert.deepEqual(r.creados, configuraciones.filter((c) => c.alojamiento === "directo").map((c) => c.id));
    assert.equal(e.pedidos.length, 6);
    assert.deepEqual(r.pendientes.map((p) => p.id), configuraciones.filter((c) => c.alojamiento === "proxy").map((c) => c.id));
    for (const p of r.pendientes) assert.ok(p.motivo.includes(variable));
    assert.equal(await principal([], e.opciones), 1);
    assert.equal(e.pedidos.length, 6);
  }
});

test("--solo selecciona y rechaza ids desconocidos antes de pedir", async (t) => {
  const e = escenario(t);
  assert.equal(await principal(["--solo=simple-1-base,desconocido"], e.opciones), 1);
  assert.equal(e.pedidos.length, 0);
  assert.equal(await principal(["--solo=simple-1-base,detallado-7-mistral"], e.opciones), 0);
  assert.deepEqual(Object.keys(e.leer()), ["simple-1-base", "detallado-7-mistral"]);
  assert.equal(e.pedidos.length, 2);
});

test("--mostrar sin credenciales ni proxy no pide ni escribe el mapa", async (t) => {
  const e = escenario(t);
  e.opciones.entorno = {};
  assert.equal(await principal(["--mostrar", "--solo=simple-1-base,simple-5-sonnet"], e.opciones), 0);
  assert.equal(e.pedidos.length, 0);
  assert.ok(!existsSync(e.opciones.archivoDeAgentes));
  const cuerpos = e.lineas.filter((l) => l.startsWith("Vista previa")).map((l) => JSON.parse(l.slice(l.indexOf("\n") + 1)));
  assert.equal(cuerpos.length, 2);
  assert.equal(cuerpos[0].conversation_config.agent.prompt.llm, "claude-haiku-5-5");
  assert.equal(cuerpos[1].conversation_config.agent.prompt.custom_llm.model_id, "sonnet");
  assert.equal(cuerpos[1].conversation_config.agent.prompt.custom_llm.url, "<DIRECCION_DEL_PROXY>");
});

test("sin saludo o mapa invalido no se crea ningun agente", async (t) => {
  const e = escenario(t);
  const p = { ...prompts, "simple-1-base": { mensaje_inicial: null, prompt: "texto" } };
  const r = await crearAgentes({ ...e.opciones, prompts: p });
  assert.match(r.falla!.mensaje, /mensaje_inicial/);
  assert.equal(e.pedidos.length, 0);
  writeFileSync(e.opciones.archivoDeAgentes, "{");
  assert.equal(await principal([], e.opciones), 1);
  assert.equal(e.pedidos.length, 0);
  assert.equal(readFileSync(e.opciones.archivoDeAgentes, "utf8"), "{");
});

