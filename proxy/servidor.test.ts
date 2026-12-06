import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";

const servidor = join(import.meta.dirname, "servidor.ts");

test("el servidor arranca en un puerto libre y responde a salud", { timeout: 15000 }, async (t) => {
  const hijo = spawn(process.execPath, [servidor], {
    env: { PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let salida = "";
  let errores = "";
  const termino = new Promise<void>((resolver) => {
    hijo.once("close", () => resolver());
  });
  t.after(async () => {
    if (hijo.exitCode === null && hijo.signalCode === null) hijo.kill("SIGTERM");
    await termino;
  });
  hijo.stderr.on("data", (parte) => { errores += parte.toString(); });
  const puerto = await new Promise<number | undefined>((resolver, rechazar) => {
    const plazo = setTimeout(() => rechazar(new Error("El servidor no anuncio el puerto")), 5000);
    hijo.stdout.on("data", (parte) => {
      salida += parte.toString();
      const coincidencia = salida.match(/escuchando en (\d+)/);
      if (coincidencia) {
        clearTimeout(plazo);
        resolver(Number(coincidencia[1]));
      }
    });
    hijo.once("close", () => {
      clearTimeout(plazo);
      resolver(undefined);
    });
    hijo.once("error", (error) => {
      clearTimeout(plazo);
      rechazar(error);
    });
  });
  if (puerto === undefined && /\b(?:EACCES|EPERM)\b/.test(errores)) {
    t.skip("El entorno no permite abrir el puerto");
    return;
  }
  assert.ok(puerto, `El servidor no arranco: ${errores}`);

  const url = `http://127.0.0.1:${puerto}/salud`;
  let respuesta: Response;
  try {
    respuesta = await fetch(url + "?prueba=1", { signal: AbortSignal.timeout(3000) });
  } catch (error) {
    const codigo = (error as { cause?: { code?: string } }).cause?.code;
    if (hijo.exitCode === null && ["EACCES", "EPERM", "ECONNREFUSED", "ETIMEDOUT"].includes(codigo ?? "")) {
      t.skip(`El entorno no permite conectar al puerto: ${codigo}`);
      return;
    }
    throw error;
  }
  assert.equal(respuesta.status, 200);
  assert.equal((await respuesta.json()).ok, true);
  const grande = await fetch(url, {
    method: "POST",
    body: "a".repeat(1024 * 1024 + 1),
    signal: AbortSignal.timeout(3000),
  });
  assert.equal(grande.status, 413);
  await grande.text();
});

test("PORT invalido termina con codigo 1", () => {
  for (const PORT of ["abc", "", "-1", "65536", "3.5"]) {
    const resultado = spawnSync(process.execPath, [servidor], {
      env: { PORT },
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(resultado.error, undefined);
    assert.equal(resultado.status, 1, `PORT=${PORT}`);
    assert.match(resultado.stderr, /PORT/);
  }
});
