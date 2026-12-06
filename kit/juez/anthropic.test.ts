// Ninguna prueba sale a la red: todas pasan un fetch de mentira.
import assert from "node:assert/strict";
import { test } from "node:test";
import { armarPedido, crearJuezAnthropic, leerRespuesta, MODELO_POR_DEFECTO, motivoParaRechazarElModelo, VERSION_DE_LA_API } from "./anthropic.ts";
import { entradaDeEjemplo } from "./ejemplo-de-entrada.ts";
import { leerInstrucciones } from "./instrucciones.ts";
import { ErrorDelJuez, validarJuicio } from "./tipos.ts";

const INSTRUCCIONES = leerInstrucciones("---\nversion: juez-prueba\n---\nInstrucciones de prueba.\n");
const AHORA = () => new Date("2026-12-06T08:00:00.000Z");

type Llamado = { url: string; cabeceras: Record<string, string>; cuerpo: Record<string, any> };

/** Un fetch de mentira: responde lo que le pasan, en orden, y anota lo que le pidieron. */
function fetchFalso(respuestas: Array<{ estado?: number; cuerpo?: unknown; cabeceras?: Record<string, string>; falla?: string }>) {
  const llamados: Llamado[] = [];
  const pedir = (async (url: string | URL | Request, opciones?: RequestInit) => {
    llamados.push({
      url: String(url),
      cabeceras: opciones?.headers as Record<string, string>,
      cuerpo: JSON.parse(String(opciones?.body)),
    });
    const r = respuestas[Math.min(llamados.length - 1, respuestas.length - 1)];
    if (r.falla) throw new TypeError(r.falla);
    return new Response(JSON.stringify(r.cuerpo ?? {}), { status: r.estado ?? 200, headers: r.cabeceras });
  }) as typeof fetch;
  return { pedir, llamados };
}

function respuestaDeLaApi(veredicto: unknown, extra: Record<string, unknown> = {}) {
  return {
    cuerpo: {
      model: MODELO_POR_DEFECTO,
      stop_reason: "end_turn",
      content: [
        { type: "thinking", thinking: "" },
        { type: "text", text: JSON.stringify(veredicto) },
      ],
      usage: { input_tokens: 1200, output_tokens: 80 },
      ...extra,
    },
  };
}

const BUENA = { razon: "El agente repitió el RUT completo y correcto.", turno: 1, cumplio: true };

function juezDePrueba(pedir: typeof fetch, extra: Record<string, unknown> = {}) {
  const esperas: number[] = [];
  const juez = crearJuezAnthropic({
    clave: "clave-de-prueba",
    modelo: MODELO_POR_DEFECTO,
    esfuerzo: "medium",
    respaldo: true,
    instrucciones: INSTRUCCIONES,
    fetch: pedir,
    esperar: async (ms) => void esperas.push(ms),
    ahora: AHORA,
    ...extra,
  });
  return { juez, esperas };
}

test("el pedido lleva el modelo, las instrucciones, el esquema y el respaldo", () => {
  const pedido = armarPedido(entradaDeEjemplo(), { modelo: MODELO_POR_DEFECTO, esfuerzo: "medium", respaldo: true, instrucciones: INSTRUCCIONES });
  const c = pedido.cuerpo as Record<string, any>;
  assert.equal(pedido.url, "https://api.anthropic.com/v1/messages");
  assert.equal(pedido.cabeceras["anthropic-version"], VERSION_DE_LA_API);
  assert.equal(pedido.cabeceras["anthropic-beta"], "server-side-fallback-2026-07-01");
  assert.equal(pedido.cabeceras["x-api-key"], undefined, "la clave no va en el pedido armado");
  assert.equal(c.model, "claude-opus-5-5");
  assert.equal(c.fallbacks, "default");
  assert.deepEqual(c.thinking, { type: "adaptive" });
  assert.equal(c.output_config.effort, "medium");
  assert.equal(c.output_config.format.type, "json_schema");
  assert.deepEqual(c.output_config.format.schema.required, ["razon", "turno", "cumplio"]);
  assert.equal(c.system[0].text, "Instrucciones de prueba.");
  // Dos marcas de cache: las instrucciones y el prompt del agente. Lo que cambia en cada llamada va despues,
  // sin marca y sin la marca automatica del cuerpo (escribiria en cache lo que no se vuelve a leer).
  assert.deepEqual(c.system[0].cache_control, { type: "ephemeral" });
  assert.equal(c.cache_control, undefined);
  assert.equal(c.messages[0].content[1].cache_control, undefined);
  assert.equal(c.messages.length, 1);
  assert.ok(c.messages[0].content[0].text.startsWith("<prompt_del_agente>"));
  assert.deepEqual(c.messages[0].content[0].cache_control, { type: "ephemeral" });
  assert.ok(c.messages[0].content[1].text.includes("<llamada>"));
  // Estos modelos rechazan los parametros de muestreo y el uso forzado de herramientas.
  for (const prohibido of ["temperature", "top_p", "top_k", "tool_choice", "tools"]) assert.equal(c[prohibido], undefined);
});

test("sin respaldo, el pedido no lleva el parametro ni la cabecera", () => {
  const pedido = armarPedido(entradaDeEjemplo(), { modelo: "claude-opus-4-8", esfuerzo: "high", respaldo: false, instrucciones: INSTRUCCIONES });
  assert.equal(pedido.cuerpo.fallbacks, undefined);
  assert.equal(pedido.cabeceras["anthropic-beta"], undefined);
});

test("juzga una llamada y guarda el modelo que respondio y la version de las instrucciones", async () => {
  const { pedir, llamados } = fetchFalso([respuestaDeLaApi(BUENA)]);
  const { juez } = juezDePrueba(pedir);
  const juicio = await juez.juzgar(entradaDeEjemplo());

  assert.equal(llamados.length, 1);
  assert.equal(llamados[0].cabeceras["x-api-key"], "clave-de-prueba");
  assert.deepEqual(validarJuicio(juicio), []);
  assert.equal(juicio.cumplio, true);
  assert.equal(juicio.turno, 1);
  assert.equal(juicio.razon, BUENA.razon);
  assert.deepEqual(juicio.juez, {
    id: "anthropic",
    modelo: "claude-opus-5-5",
    modelo_pedido: "claude-opus-5-5",
    version: "juez-prueba",
    huella_instrucciones: INSTRUCCIONES.huella,
    esfuerzo: "medium",
  });
  assert.equal(juicio.juzgado_en, "2026-12-06T08:00:00.000Z");
  assert.deepEqual(juicio.uso, { input_tokens: 1200, output_tokens: 80 });
});

test("el juicio guarda los tokens de cache que informa la API, solo los numeros", async () => {
  const usage = {
    input_tokens: 850,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 2600,
    output_tokens: 95,
    cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 0 },
    service_tier: "standard",
  };
  const { pedir } = fetchFalso([respuestaDeLaApi(BUENA, { usage })]);
  const juicio = await juezDePrueba(pedir).juez.juzgar(entradaDeEjemplo());
  assert.deepEqual(juicio.uso, { input_tokens: 850, cache_creation_input_tokens: 0, cache_read_input_tokens: 2600, output_tokens: 95 });
  assert.deepEqual(validarJuicio(juicio), []);
});

test("si respondio el modelo de respaldo, el juicio lo dice", async () => {
  const { pedir } = fetchFalso([respuestaDeLaApi(BUENA, { model: "claude-opus-4-8" })]);
  const juicio = await juezDePrueba(pedir).juez.juzgar(entradaDeEjemplo());
  assert.equal(juicio.juez.modelo, "claude-opus-4-8");
  assert.equal(juicio.juez.modelo_pedido, "claude-opus-5-5");
});

test("un error pasajero se reintenta; el juicio sale del intento que funciono", async () => {
  const { pedir, llamados } = fetchFalso([
    { estado: 529, cuerpo: { error: { type: "overloaded_error", message: "Overloaded" } } },
    { falla: "fetch failed" },
    respuestaDeLaApi({ ...BUENA, cumplio: false, razon: "El agente no repitió el RUT." }),
  ]);
  const { juez, esperas } = juezDePrueba(pedir);
  const juicio = await juez.juzgar(entradaDeEjemplo());
  assert.equal(llamados.length, 3);
  assert.equal(esperas.length, 2);
  assert.equal(juicio.cumplio, false);
});

test("respeta la espera que pide la API", async () => {
  const { pedir } = fetchFalso([{ estado: 429, cuerpo: {}, cabeceras: { "retry-after": "7" } }, respuestaDeLaApi(BUENA)]);
  const { juez, esperas } = juezDePrueba(pedir);
  await juez.juzgar(entradaDeEjemplo());
  assert.deepEqual(esperas, [7000]);
});

test("una clave mala no se reintenta y el error no muestra la clave", async () => {
  const { pedir, llamados } = fetchFalso([{ estado: 401, cuerpo: { error: { type: "authentication_error", message: "invalid x-api-key" } } }]);
  const { juez } = juezDePrueba(pedir);
  await assert.rejects(juez.juzgar(entradaDeEjemplo()), (error: Error) => {
    assert.ok(error instanceof ErrorDelJuez);
    assert.match(error.message, /401/);
    assert.ok(!error.message.includes("clave-de-prueba"));
    return true;
  });
  assert.equal(llamados.length, 1);
});

test("si el modelo se niega, no hay juicio", async () => {
  const { pedir, llamados } = fetchFalso([
    { cuerpo: { model: MODELO_POR_DEFECTO, stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber" }, content: [] } },
  ]);
  await assert.rejects(juezDePrueba(pedir).juez.juzgar(entradaDeEjemplo()), /se negó.*cyber/);
  assert.equal(llamados.length, 1);
});

test("una respuesta que nombra un turno que no existe se reintenta y despues falla", async () => {
  const { pedir, llamados } = fetchFalso([respuestaDeLaApi({ ...BUENA, turno: 9 })]);
  await assert.rejects(juezDePrueba(pedir).juez.juzgar(entradaDeEjemplo()), /falló 3 veces.*turno/s);
  assert.equal(llamados.length, 3);
});

test("una respuesta que no es JSON no sirve", () => {
  assert.throws(() => leerRespuesta({ stop_reason: "end_turn", content: [{ type: "text", text: "Cumplió." }] }, [0, 1]), /no es un JSON/);
  assert.throws(() => leerRespuesta({ stop_reason: "max_tokens", content: [] }, [0, 1]), /cortada/);
});

test("solo hay dos respuestas: un cumplio que no es true ni false no pasa", () => {
  const cuerpo = { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ ...BUENA, cumplio: "a medias" }) }] };
  assert.throws(() => leerRespuesta(cuerpo, [0, 1]), /cumplio/);
});

test("el juez no puede ser un modelo de los que se evaluan como agente", () => {
  assert.match(motivoParaRechazarElModelo("claude-haiku-5-5") ?? "", /Haiku y Sonnet/);
  assert.match(motivoParaRechazarElModelo("claude-sonnet-5-5") ?? "", /Haiku y Sonnet/);
  assert.equal(motivoParaRechazarElModelo("claude-opus-5-5"), null);
  assert.throws(() => crearJuezAnthropic({ modelo: "claude-sonnet-5-5", instrucciones: INSTRUCCIONES }), ErrorDelJuez);
});

test("sin clave no llama a nadie", async () => {
  const { pedir, llamados } = fetchFalso([respuestaDeLaApi(BUENA)]);
  const anterior = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const juez = crearJuezAnthropic({ modelo: MODELO_POR_DEFECTO, esfuerzo: "medium", instrucciones: INSTRUCCIONES, fetch: pedir });
    await assert.rejects(juez.juzgar(entradaDeEjemplo()), /ANTHROPIC_API_KEY/);
    assert.equal(llamados.length, 0);
  } finally {
    if (anterior !== undefined) process.env.ANTHROPIC_API_KEY = anterior;
  }
});

test("una entrada sin el prompt del agente no se manda", async () => {
  const { pedir, llamados } = fetchFalso([respuestaDeLaApi(BUENA)]);
  await assert.rejects(juezDePrueba(pedir).juez.juzgar(entradaDeEjemplo({ prompt_del_agente: "" })), /prompt_del_agente/);
  assert.equal(llamados.length, 0);
});
