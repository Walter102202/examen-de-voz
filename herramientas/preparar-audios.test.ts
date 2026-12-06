import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  armarLista, degradarPack, principal, repartirVoces, separarRuta,
} from "./preparar-audios.ts";

const PROGRAMA = join(import.meta.dirname, "preparar-audios.ts");

type Turno = { texto: string; audio: string; cuando?: string; si_pide_repetir?: unknown; si_anota_mal?: unknown };

function caso(id: string, frase: string, condicion: string, turnos: Turno[], base: string | null = null) {
  return {
    id, momento: frase.split("-")[0], objetivo: "tomar", tipo: base ? "aguanta" : "base",
    situacion: "Llama por algo.", turnos, datos: [], audio: condicion, frase, base,
    gravedad: "normal", origen: "sintetico", repeticiones: 3,
  };
}

/** Un turno con su repeticion y su «No, …», en la condicion pedida. */
function turnoCompleto(nombre: string, condicion: string, texto: string): Turno {
  return {
    texto, audio: `audio/${condicion}/${nombre}.wav`,
    si_pide_repetir: { texto: `Le repito: ${texto}`, audio: `audio/${condicion}/${nombre}-repite.wav` },
    si_anota_mal: { texto: `No, es ${texto}`, audio: `audio/${condicion}/${nombre}-no.wav` },
  };
}

/** Un pack de juguete: rut-01 en dos condiciones, rut-02, plata-01, plata-02 y un guion de dos turnos. */
async function packDeJuguete(t: { after: (f: () => Promise<void>) => void }, voces: unknown = { Carlos: "voz-c", Lore: "voz-l" }) {
  const carpeta = await mkdtemp(join(tmpdir(), "prueba-preparar-audios-"));
  t.after(() => rm(carpeta, { recursive: true, force: true }));
  await mkdir(join(carpeta, "casos"));
  await mkdir(join(carpeta, "guiones"));
  await mkdir(join(carpeta, "audio"));
  await writeFile(join(carpeta, "pack.yaml"), JSON.stringify({
    id: "juguete", nombre: "Pack de juguete", version: "0.1", alcance: "en 5 casos", repeticiones: 3,
    hoy: "2026-12-07", ficha: "ficha.md", saludo: { nombre: "Empresa" },
    momentos: [{ id: "rut", nombre: "RUT", casos: 3 }, { id: "plata", nombre: "Plata", casos: 2 }],
  }));
  await writeFile(join(carpeta, "ficha.md"), "Ficha de juguete.\n");
  const casos = [
    caso("rut-01", "rut-01", "escritorio", [turnoCompleto("rut-01", "escritorio", "uno uno uno")]),
    caso("rut-01-telefono", "rut-01", "telefono", [turnoCompleto("rut-01", "telefono", "uno uno uno")], "rut-01"),
    caso("rut-02", "rut-02", "escritorio", [{ texto: "dos dos dos", audio: "audio/escritorio/rut-02.wav" }]),
    caso("plata-01", "plata-01", "escritorio", [{ texto: "cinco lucas", audio: "audio/escritorio/plata-01.wav" }]),
    caso("plata-02", "plata-02", "escritorio", [{ texto: "diez lucas", audio: "audio/escritorio/plata-02.wav" }]),
  ];
  for (const c of casos) await writeFile(join(carpeta, "casos", `${c.id}.json`), JSON.stringify(c));
  const guion = caso("charla", "charla", "escritorio", [
    { texto: "Hola, se me cayo el wifi.", audio: "audio/escritorio/charla-1.wav" },
    { texto: "Ya, listo.", audio: "audio/escritorio/charla-2.wav", cuando: "da-un-paso" },
  ]);
  await writeFile(join(carpeta, "guiones", "charla.json"), JSON.stringify({ ...guion, objetivo: "conversacion" }));
  if (voces !== null) await writeFile(join(carpeta, "audio", "voces-del-pack.json"), JSON.stringify(voces));
  return carpeta;
}

function correr(...argumentos: string[]) {
  return spawnSync(process.execPath, [PROGRAMA, ...argumentos], { encoding: "utf8" });
}

test("separa la condicion y el nombre de la ruta de un audio", () => {
  assert.deepEqual(separarRuta("audio/telefono/rut-01-no.wav"), { condicion: "telefono", nombre: "rut-01-no" });
  assert.deepEqual(separarRuta("audio\\ruido\\plata-02.wav"), { condicion: "ruido", nombre: "plata-02" });
  assert.equal(separarRuta("audio/calle/rut-01.wav"), null);
  assert.equal(separarRuta("audio/escritorio/rut-01.mp3"), null);
  assert.equal(separarRuta("audio/escritorio/sub/rut-01.wav"), null);
});

test("las frases fijas llevan su voz y las demas se alternan en orden", () => {
  const reparto = repartirVoces(["datos-01", "rut-02", "datos-01", "entregar-01", "rut-01", "fecha-01", "telefono-01", "telefono-02", "rut-03", "wifi"]);
  assert.deepEqual(Object.fromEntries(reparto), {
    "datos-01": "Carlos", "rut-02": "Lore", "entregar-01": "Lore", "rut-01": "Carlos",
    "fecha-01": "Carlos", "telefono-01": "Carlos", "telefono-02": "Lore", "rut-03": "Carlos", wifi: "Lore",
  });
  assert.equal(repartirVoces(["constructor"]).get("constructor"), "Carlos");
});

test("lista: un audio limpio por nombre, con su texto y el identificador de su voz", async (t) => {
  const carpeta = await packDeJuguete(t);
  const r = await armarLista(carpeta);
  assert.deepEqual(r.problemas, []);
  assert.equal(r.archivo, join(carpeta, "audio", "voces.json"));
  const escrito = JSON.parse(await readFile(r.archivo!, "utf8"));
  assert.deepEqual(escrito, r.lista);
  // plata-01 Carlos y plata-02 Lore (alternan); rut-01 Carlos y rut-02 Lore (fijas); charla Carlos (alterna).
  assert.deepEqual(escrito, [
    { id: "charla-1", texto: "Hola, se me cayo el wifi.", voz: "voz-c" },
    { id: "charla-2", texto: "Ya, listo.", voz: "voz-c" },
    { id: "plata-01", texto: "cinco lucas", voz: "voz-c" },
    { id: "plata-02", texto: "diez lucas", voz: "voz-l" },
    { id: "rut-01", texto: "uno uno uno", voz: "voz-c" },
    { id: "rut-01-no", texto: "No, es uno uno uno", voz: "voz-c" },
    { id: "rut-01-repite", texto: "Le repito: uno uno uno", voz: "voz-c" },
    { id: "rut-02", texto: "dos dos dos", voz: "voz-l" },
  ]);
  assert.deepEqual(r.porVoz, { Carlos: 6, Lore: 2 });

  const comando = correr("lista", carpeta);
  assert.equal(comando.status, 0, comando.stderr);
  assert.match(comando.stdout, /8 audios limpios: Carlos 6, Lore 2\./);
});

test("lista: un mismo nombre con dos textos termina con codigo 1 y no escribe la lista", async (t) => {
  const carpeta = await packDeJuguete(t);
  const otro = caso("rut-01-ruido", "rut-01", "ruido", [turnoCompleto("rut-01", "ruido", "uno uno dos")], "rut-01");
  await writeFile(join(carpeta, "casos", "rut-01-ruido.json"), JSON.stringify(otro));

  const r = await armarLista(carpeta);
  assert.equal(r.archivo, null);
  assert.ok(r.problemas.some((p) => p.includes("«rut-01»") && p.includes("dos textos distintos")));
  assert.ok(r.problemas.some((p) => p.includes("«rut-01-no»")));

  const comando = correr("lista", carpeta);
  assert.equal(comando.status, 1);
  assert.match(comando.stderr, /rut-01-ruido: el audio «rut-01» tiene dos textos distintos/);
  assert.equal(existsSync(join(carpeta, "audio", "voces.json")), false);
});

test("lista: sin el identificador de una voz termina con codigo 1 y dice cual falta", async (t) => {
  const vacia = await packDeJuguete(t, { Carlos: "voz-c", Lore: "" });
  const r = await armarLista(vacia);
  assert.equal(r.archivo, null);
  assert.deepEqual(r.problemas, ["audio/voces-del-pack.json: falta el identificador de la voz Lore"]);
  assert.deepEqual(r.porVoz, { Carlos: 6, Lore: 2 });
  const comando = correr("lista", vacia);
  assert.equal(comando.status, 1);
  assert.match(comando.stdout, /8 audios limpios/);
  assert.match(comando.stderr, /falta el identificador de la voz Lore/);

  const sinArchivo = await packDeJuguete(t, null);
  assert.match((await armarLista(sinArchivo)).problemas[0], /falta audio\/voces-del-pack\.json/);
});

test("degradar: llama al degradador por cada limpio y lista los audios que faltan", async (t) => {
  const carpeta = await packDeJuguete(t);
  const limpio = join(carpeta, "audio", "limpio");
  await mkdir(limpio);
  // Hay limpios para todo menos rut-02 y charla-2.
  const nombres = ["charla-1", "plata-01", "plata-02", "rut-01", "rut-01-no", "rut-01-repite"];
  for (const n of nombres) await writeFile(join(limpio, `${n}.wav`), "limpio");
  await writeFile(join(limpio, "nota.txt"), "no es audio");

  const llamadas: [string, string][] = [];
  const falso = async (entrada: string, destino: string) => {
    llamadas.push([entrada, destino]);
    if (basename(entrada) === "plata-02.wav") throw new Error("ffmpeg fallo");
    for (const condicion of ["escritorio", "telefono", "ruido"]) {
      await mkdir(join(destino, condicion), { recursive: true });
      await writeFile(join(destino, condicion, basename(entrada)), "degradado");
    }
  };

  const r = await degradarPack(carpeta, falso);
  const enOrden = ["charla-1", "plata-01", "plata-02", "rut-01-no", "rut-01-repite", "rut-01"];
  assert.deepEqual(llamadas, enOrden.map((n) => [join(limpio, `${n}.wav`), join(carpeta, "audio")]));
  assert.equal(r.degradados, 5);
  assert.deepEqual(r.problemas, ["plata-02.wav: no se pudo degradar (ffmpeg fallo)"]);
  assert.deepEqual(r.faltan, [
    "audio/escritorio/charla-2.wav",
    "audio/escritorio/plata-02.wav",
    "audio/escritorio/rut-02.wav",
  ]);
  assert.equal(await principal(["degradar", carpeta], falso), 1);
});

test("degradar: con todos los audios termina con codigo 0", async (t) => {
  const carpeta = await packDeJuguete(t);
  const limpio = join(carpeta, "audio", "limpio");
  await mkdir(limpio);
  const lista = (await armarLista(carpeta)).lista;
  for (const { id } of lista) await writeFile(join(limpio, `${id}.wav`), "limpio");
  const falso = async (entrada: string, destino: string) => {
    for (const condicion of ["escritorio", "telefono", "ruido"]) {
      await mkdir(join(destino, condicion), { recursive: true });
      await writeFile(join(destino, condicion, basename(entrada)), "degradado");
    }
  };
  assert.equal(await principal(["degradar", carpeta], falso), 0);
});

test("el comando sin limpios no llama a ffmpeg, lista lo que falta y termina con codigo 1", async (t) => {
  const carpeta = await packDeJuguete(t);
  const comando = correr("degradar", carpeta);
  assert.equal(comando.status, 1);
  assert.match(comando.stdout, /0 audios limpios degradados/);
  assert.match(comando.stderr, /Faltan 11 audio\(s\)/);
  assert.match(comando.stderr, /audio\/telefono\/rut-01-repite\.wav/);

  const uso = correr("otra-cosa", carpeta);
  assert.equal(uso.status, 1);
  assert.match(uso.stderr, /Uso:/);
});
