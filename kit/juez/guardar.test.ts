import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { entradaDeEjemplo } from "./ejemplo-de-entrada.ts";
import { crearJuezFalso } from "./falso.ts";
import { juzgarUnaVez, leerJuicio, rutaDelJuicio } from "./guardar.ts";
import type { EntradaJuez, Juez, Juicio } from "./tipos.ts";

function carpetaDePrueba(): string {
  return mkdtempSync(join(tmpdir(), "juez-"));
}

/** Un juez que cuenta cuantas veces lo llaman. */
function juezQueCuenta(): { juez: Juez; llamadas: () => number } {
  const falso = crearJuezFalso();
  let n = 0;
  return {
    juez: {
      id: "falso",
      async juzgar(entrada: EntradaJuez): Promise<Juicio> {
        n++;
        return falso.juzgar(entrada);
      },
    },
    llamadas: () => n,
  };
}

test("el juicio va junto a la traza, con el mismo nombre", () => {
  assert.equal(rutaDelJuicio(join("corridas", "simple-1-base", "rut-01.2.traza.json")), join("corridas", "simple-1-base", "rut-01.2.juicio.json"));
  assert.throws(() => rutaDelJuicio("rut-01.2.json"), /no es una traza/);
});

test("juzga, guarda y no vuelve a juzgar una llamada que ya tiene juicio", async () => {
  const ruta = join(carpetaDePrueba(), "ejemplo", "rut-ejemplo.1.juicio.json");
  const { juez, llamadas } = juezQueCuenta();

  const primero = await juzgarUnaVez(juez, entradaDeEjemplo(), ruta);
  assert.equal(primero.nuevo, true);
  assert.ok(existsSync(ruta));
  const enDisco = readFileSync(ruta, "utf8");

  const segundo = await juzgarUnaVez(juez, entradaDeEjemplo(), ruta);
  assert.equal(segundo.nuevo, false);
  assert.equal(segundo.entrada_cambio, false);
  assert.equal(llamadas(), 1, "el juez se llamo una sola vez");
  assert.deepEqual(segundo.juicio, primero.juicio);
  assert.equal(readFileSync(ruta, "utf8"), enDisco, "el archivo no cambio");
});

test("si lo que lee el juez cambio, avisa y conserva el juicio guardado", async () => {
  const ruta = join(carpetaDePrueba(), "rut-ejemplo.1.juicio.json");
  const { juez, llamadas } = juezQueCuenta();
  const primero = await juzgarUnaVez(juez, entradaDeEjemplo(), ruta);

  const cambiada = entradaDeEjemplo({
    hechos: [{ corrector: "rut", esperado: "18765432-7", extraido: "18765423-7", coincide: false, transcrito: null, turno: 1, valido: true }],
  });
  const segundo = await juzgarUnaVez(juez, cambiada, ruta);
  assert.equal(segundo.nuevo, false);
  assert.equal(segundo.entrada_cambio, true);
  assert.equal(segundo.juicio.cumplio, primero.juicio.cumplio, "el puntaje no cambia al recalcular");
  assert.equal(llamadas(), 1);
});

test("solo a pedido juzga de nuevo, y guarda adentro el juicio anterior", async () => {
  const ruta = join(carpetaDePrueba(), "rut-ejemplo.1.juicio.json");
  const { juez, llamadas } = juezQueCuenta();
  const primero = await juzgarUnaVez(juez, entradaDeEjemplo(), ruta);

  const cambiada = entradaDeEjemplo({
    hechos: [{ corrector: "rut", esperado: "18765432-7", extraido: "18765423-7", coincide: false, transcrito: null, turno: 1, valido: true }],
  });
  const rehecho = await juzgarUnaVez(juez, cambiada, ruta, { rehacer_si_cambio: true });
  assert.equal(rehecho.nuevo, true);
  assert.equal(rehecho.juicio.cumplio, false);
  assert.deepEqual(rehecho.juicio.reemplaza, primero.juicio);
  assert.equal(llamadas(), 2);

  // Sin cambios en la entrada, el pedido de rehacer no hace nada.
  const tercero = await juzgarUnaVez(juez, cambiada, ruta, { rehacer_si_cambio: true });
  assert.equal(tercero.nuevo, false);
  assert.equal(llamadas(), 2);
});

test("un archivo de juicio dañado no se pisa", async () => {
  const ruta = join(carpetaDePrueba(), "rut-ejemplo.1.juicio.json");
  writeFileSync(ruta, "{ esto no es json", "utf8");
  const { juez, llamadas } = juezQueCuenta();
  await assert.rejects(juzgarUnaVez(juez, entradaDeEjemplo(), ruta), /no es un JSON/);
  assert.equal(llamadas(), 0);
  assert.equal(readFileSync(ruta, "utf8"), "{ esto no es json");
  assert.throws(() => leerJuicio(ruta));
});

test("un juicio de otra llamada no se guarda", async () => {
  const ruta = join(carpetaDePrueba(), "rut-ejemplo.1.juicio.json");
  const tramposo: Juez = {
    id: "falso",
    async juzgar(entrada) {
      return { ...(await crearJuezFalso().juzgar(entrada)), caso: "otro-caso" };
    },
  };
  await assert.rejects(juzgarUnaVez(tramposo, entradaDeEjemplo(), ruta), /no es de esta llamada/);
  assert.equal(existsSync(ruta), false);
});
