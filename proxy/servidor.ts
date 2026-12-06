import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { atender } from "./atender.ts";

const puertoTexto = process.env.PORT ?? "10000";
const puerto = Number(puertoTexto);
if (!/^\d+$/.test(puertoTexto) || !Number.isInteger(puerto) || puerto > 65535) {
  console.error("PORT debe ser un entero entre 0 y 65535");
  process.exit(1);
}

const limite = 1024 * 1024;

function errorJson(respuesta: ServerResponse, estado: number, error: string) {
  respuesta.writeHead(estado, { "content-type": "application/json; charset=utf-8" });
  respuesta.end(JSON.stringify({ error }));
}

async function recibir(solicitud: IncomingMessage, respuesta: ServerResponse) {
  const inicio = Date.now();
  const corte = new AbortController();
  respuesta.once("close", () => {
    if (!respuesta.writableFinished) corte.abort();
  });
  let registrado = false;
  const metodo = solicitud.method ?? "";
  const ruta = (solicitud.url ?? "/").split("?")[0];

  try {
    const partes: Buffer[] = [];
    let bytes = 0;
    for await (const parte of solicitud.iterator({ destroyOnReturn: false })) {
      const trozo = Buffer.from(parte);
      bytes += trozo.length;
      if (bytes > limite) {
        solicitud.resume();
        errorJson(respuesta, 413, "cuerpo demasiado grande");
        return;
      }
      partes.push(trozo);
    }

    const cabeceras: Record<string, string> = Object.create(null);
    for (const [nombre, valor] of Object.entries(solicitud.headers)) {
      if (valor !== undefined) cabeceras[nombre.toLowerCase()] = Array.isArray(valor) ? valor.join(", ") : valor;
    }
    const resultado = await atender(
      { metodo, ruta, cabeceras, cuerpo: Buffer.concat(partes).toString("utf8") },
      { variables: process.env, pedir: fetch, ahora: Date.now,
        registrar: linea => { registrado = true; console.log(JSON.stringify(linea)); } },
      corte.signal,
    );
    if (respuesta.destroyed) {
      if (typeof resultado.cuerpo !== "string") await resultado.cuerpo[Symbol.asyncIterator]().return?.();
      return;
    }
    respuesta.writeHead(resultado.estado, resultado.cabeceras);
    if (typeof resultado.cuerpo === "string") {
      respuesta.end(resultado.cuerpo);
    } else {
      respuesta.flushHeaders();
      for await (const parte of resultado.cuerpo) {
        if (respuesta.destroyed) break;
        respuesta.write(parte);
      }
      respuesta.end();
    }
  } catch {
    if (!respuesta.headersSent) errorJson(respuesta, 500, "fallo interno");
    else respuesta.destroy();
  } finally {
    if (!registrado) console.log(`${metodo} ${ruta} ${respuesta.statusCode} ${Date.now() - inicio}ms`);
  }
}

const servidor = createServer(recibir);
servidor.on("error", (error: NodeJS.ErrnoException) => {
  console.error(`No se pudo escuchar: ${error.code ?? "error"}`);
  process.exit(1);
});
servidor.listen(puerto, "0.0.0.0", () => {
  const direccion = servidor.address();
  if (direccion && typeof direccion !== "string") {
    console.log(`escuchando en ${direccion.port}`);
  }
});

process.on("SIGTERM", () => {
  servidor.close(() => process.exit(0));
});
