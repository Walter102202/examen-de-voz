// El primer paso del comando: llama al agente con los casos de un pack y deja una traza por
// llamada. Despues vienen `juzgar` e `informar`, sobre la misma carpeta de corrida.
//
// GASTA CREDITOS. Contra un agente real exige la variable LLAMADAS_REALES=si y un tope,
// --tope-creditos <n>; cada corrida real la autoriza Walter, una por una. Sin la variable
// solo acepta --url de un servidor falso de esta maquina (node kit/arnes/falso/servidor.ts),
// sin red y sin creditos.
//
// El tope: el gasto se estima con lo medido, 485 creditos por minuto de conexion (informe 18),
// con la duracion real de cada llamada. Antes de abrir una llamada se reserva lo que costaria
// a su duracion maxima; si con ella podria pasarse del tope, no se abre. El tope cuenta lo que
// ya se gasto en la carpeta, sumado en corrida.json entre reanudaciones.
//
// Uso:
//   El agente propio de un equipo:
//     node kit/cli/llamar.ts --pack packs/cl-base --agente <identificador> --prompt <archivo con su system prompt> --corrida corridas/<nombre>
//   Una de las 14 configuraciones (el identificador sale de configuraciones/agentes.local.json):
//     node kit/cli/llamar.ts --pack packs/cl-base --configuracion simple-1-base --corrida corridas/simple-1-base
//
//   Opcionales: --caso <id> (se puede repetir; tambien vale un guion, como wifi), --repeticiones <n>,
//   --url ws://127.0.0.1:<puerto>/ (servidor falso). Ademas: --momentos rut,plata, --maximo <n>
//   (tope de llamadas nuevas), --a-la-vez <1|2>, --en-seco (muestra que llamadas haria, sin llamar)
//   y --tope-creditos <n> (obligatorio contra un agente real). Solo con --url, para las pruebas:
//   --creditos-por-minuto <n>, para no esperar minutos.
//   Cada opcion va como «--nombre valor» o «--nombre=valor». Un nombre suelto, sin --, vale como
//   --configuracion.
//
// Que casos corre: con --configuracion, todos los del pack (100 en cl-base). Con --agente, solo
// los que el cliente dicta, de objetivo `tomar` y `capturar` (72 en cl-base): entregar un dato y
// resolver una duda preguntan por la ficha de la telco de ejemplo, que el agente de otro equipo
// no tiene (decision de quien orquesta, 2026-12-06 05:27). --caso y --momentos eligen a mano.
//
// Quien elige el audio que sigue: `crearElegir()` de kit/arnes/elegir.ts. En los casos, el
// segundo intento; en un guion, como el del wifi, sus etiquetas `cuando`.
//
// Lo que deja en la carpeta de la corrida:
//   corrida.json             el pack, la configuracion (o «agente propio»), la ruta del system prompt
//                            y `gasto`: llamadas, minutos de conexion y creditos estimados, sumados
//                            entre reanudaciones. Nunca el identificador del agente.
//   <caso>.<n>.traza.json    una por caso y repeticion
//   <caso>.<n>.agente.wav    la voz del agente
// Se reanuda: una llamada que ya tiene su traza no se repite.

import fs from "node:fs";
import path from "node:path";
import type { Adaptador } from "../contratos/adaptador.ts";
import type { Caso } from "../contratos/caso.ts";
import type { Configuracion } from "../contratos/configuracion.ts";
import { adaptadorElevenLabs, adaptadorElevenLabsPara, llamadasRealesPermitidas } from "../arnes/adaptadores/elevenlabs.ts";
import { CREDITOS_POR_MINUTO, correr, creditosDe, MAX_A_LA_VEZ, peorCasoMs, planDeCorrida, SIN_GASTO } from "../arnes/corrida.ts";
import type { Gasto } from "../arnes/corrida.ts";
import { crearElegir, etiquetasDesconocidas } from "../arnes/elegir.ts";
import { cargarPack, leerConfiguraciones } from "../pack/cargar.ts";

const RAIZ = path.join(import.meta.dirname, "..", "..");
const ARCHIVO_DE_CORRIDA = "corrida.json";
const AGENTE_PROPIO = "agente propio";
/** Lo que cuesta un turno del cliente, mas o menos: 149 creditos una llamada de un turno (informe 09), 293 una de dos (informe 18). */
const CREDITOS_POR_TURNO = 150;

const CON_VALOR = new Set([
  "pack", "agente", "prompt", "corrida", "configuracion", "caso", "repeticiones", "url", "momentos", "momento", "maximo", "a-la-vez",
  "tope-creditos", "creditos-por-minuto",
]);
/** Los objetivos de los casos donde el cliente dicta el dato: los que corre por defecto el agente de otro equipo. */
const LO_QUE_EL_CLIENTE_DICTA = new Set(["tomar", "capturar"]);
const BANDERAS = new Set(["en-seco"]);

class ErrorDeUso extends Error {}

const USO = [
  "Uso:",
  "  node kit/cli/llamar.ts --pack packs/cl-base --configuracion simple-1-base --corrida corridas/simple-1-base --tope-creditos <n>",
  "  node kit/cli/llamar.ts --pack packs/cl-base --agente <identificador> --prompt <archivo> --corrida corridas/<nombre> --tope-creditos <n>",
  "Opcionales: --caso <id> (se puede repetir), --repeticiones <n>, --url ws://127.0.0.1:<puerto>/, --momentos rut,plata, --maximo <n>, --a-la-vez <1|2>, --en-seco",
  "Contra un agente real, --tope-creditos <n> es obligatorio.",
].join("\n");

type Argumentos = { valores: Map<string, string[]>; banderas: Set<string> };

function leerArgumentos(lista: string[]): Argumentos {
  const valores = new Map<string, string[]>();
  const banderas = new Set<string>();
  for (let i = 0; i < lista.length; i++) {
    const a = lista[i];
    if (!a.startsWith("--")) {
      // Un nombre suelto vale como --configuracion.
      if (valores.has("configuracion")) throw new ErrorDeUso(`No se entiende «${a}»: cada argumento va con su nombre.\n${USO}`);
      valores.set("configuracion", [a]);
      continue;
    }
    const igual = a.indexOf("=");
    const nombre = igual > 0 ? a.slice(2, igual) : a.slice(2);
    if (BANDERAS.has(nombre)) {
      banderas.add(nombre);
      continue;
    }
    if (!CON_VALOR.has(nombre)) throw new ErrorDeUso(`No existe la opcion --${nombre}.\n${USO}`);
    let valor: string | undefined;
    if (igual > 0) valor = a.slice(igual + 1);
    else {
      valor = lista[i + 1];
      if (valor === undefined || valor.startsWith("--")) throw new ErrorDeUso(`--${nombre}: falta su valor.`);
      i++;
    }
    valores.set(nombre, [...(valores.get(nombre) ?? []), valor]);
  }
  return { valores, banderas };
}

function uno(a: Argumentos, nombre: string): string | undefined {
  const lista = a.valores.get(nombre);
  if (lista && lista.length > 1) throw new ErrorDeUso(`--${nombre} va una sola vez.`);
  return lista?.[0];
}

function entero(valor: string | undefined, nombre: string, minimo: number): number | undefined {
  if (valor === undefined) return undefined;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < minimo) throw new ErrorDeUso(`--${nombre}: tiene que ser un entero de ${minimo} o mas.`);
  return n;
}

/** Una ruta que da el usuario: desde donde corre el comando y, si ahi no existe, desde la raiz del repositorio. */
function resolverRuta(ruta: string): string {
  const desdeAqui = path.resolve(ruta);
  if (path.isAbsolute(ruta) || fs.existsSync(desdeAqui)) return desdeAqui;
  const desdeLaRaiz = path.resolve(RAIZ, ruta);
  return fs.existsSync(desdeLaRaiz) ? desdeLaRaiz : desdeAqui;
}

/** Como se escribe una ruta en corrida.json: relativa a la raiz si esta dentro del repositorio; si no, absoluta. */
function rutaParaGuardar(ruta: string): string {
  const relativa = path.relative(RAIZ, ruta);
  return relativa && !relativa.startsWith("..") && !path.isAbsolute(relativa) ? relativa.split(path.sep).join("/") : ruta;
}

/** Una cifra como se escribe en Chile: 1.500 y 1,25. */
const cifra = (n: number): string => n.toLocaleString("es-CL", { maximumFractionDigits: 2 });

const textoDelGasto = (g: Gasto): string => `${g.llamadas} llamada(s), ${cifra(g.minutos)} minutos de conexion, ${cifra(g.creditos)} creditos`;

const lista = (valores: string[]): string[] => valores.flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean);

/** Que casos corre y como se dice en la salida. */
function elegirCasos(todos: Caso[], guiones: Caso[], ids: string[], momentos: string[], agentePropio: boolean): { casos: Caso[]; cuales: string } {
  if (ids.length > 0) {
    const disponibles = [...todos, ...guiones];
    const casos = lista(ids).map((id) => {
      const caso = disponibles.find((c) => c.id === id);
      if (!caso) throw new ErrorDeUso(`El caso «${id}» no esta en el pack.`);
      return caso;
    });
    return { casos, cuales: `${casos.length} caso(s) elegidos con --caso` };
  }
  if (momentos.length > 0) {
    const pedidos = lista(momentos);
    for (const m of pedidos) if (!todos.some((c) => c.momento === m)) throw new ErrorDeUso(`El pack no trae casos del momento «${m}».`);
    const casos = todos.filter((c) => pedidos.includes(c.momento));
    return { casos, cuales: `${casos.length} casos de ${pedidos.join(", ")}` };
  }
  if (agentePropio) {
    const casos = todos.filter((c) => LO_QUE_EL_CLIENTE_DICTA.has(c.objetivo));
    return { casos, cuales: `${casos.length} casos: los que el cliente dicta` };
  }
  return { casos: todos, cuales: `${todos.length} casos: todo el pack` };
}

// La configuracion de relleno de un agente propio: el arnes solo usa su id, que es el nombre
// de la carpeta de la corrida. `informar` usa ese mismo id.
function configuracionPropia(id: string, prompt: string): Configuracion {
  return {
    id,
    numero: 1,
    nombre: "Agente propio",
    prompt: "simple",
    archivo_del_prompt: prompt,
    modelo: "haiku",
    turno: "normal",
    alojamiento: "directo",
    cambia: "nada",
    referencia: null,
    agente: id,
  };
}

function buscarConfiguracion(id: string, contraElFalso: boolean): Configuracion {
  const configuraciones = leerConfiguraciones(path.join(RAIZ, "configuraciones"));
  const encontrada = configuraciones.find((c) => c.id === id);
  if (encontrada) return encontrada;
  // Contra el servidor falso basta un nombre: no hay agente que buscar.
  if (contraElFalso) return { ...configuracionPropia(id, "configuraciones/prompts/simple.md"), nombre: "Prueba contra el agente falso" };
  const existentes = configuraciones.map((c) => c.id).join(", ") || "ninguna";
  throw new ErrorDeUso(`La configuracion «${id}» no existe en configuraciones/. Las que hay: ${existentes}.`);
}

type DatosDeCorrida = { pack: string; configuracion: string; prompt: string };

const esGasto = (x: unknown): x is Gasto =>
  typeof x === "object" && x !== null && ["llamadas", "minutos", "creditos"].every((k) => typeof (x as Record<string, unknown>)[k] === "number");

/** Lo que ya se gasto en la carpeta, segun su corrida.json. Sin archivo o sin gasto, nada. */
function gastoPrevio(carpeta: string): Gasto {
  const ruta = path.join(carpeta, ARCHIVO_DE_CORRIDA);
  if (!fs.existsSync(ruta)) return SIN_GASTO;
  try {
    const gasto = JSON.parse(fs.readFileSync(ruta, "utf8").replace(/^\uFEFF/, "")).gasto;
    return esGasto(gasto) ? gasto : SIN_GASTO;
  } catch {
    return SIN_GASTO;
  }
}

// Escribe corrida.json de una vez: un corte a mitad de camino no deja el gasto a medias.
function escribirCorrida(carpeta: string, datos: DatosDeCorrida, gasto: Gasto): void {
  const ruta = path.join(carpeta, ARCHIVO_DE_CORRIDA);
  const temporal = `${ruta}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, `${JSON.stringify({ ...datos, gasto }, null, 2)}\n`);
  fs.renameSync(temporal, ruta);
}

// Una carpeta de corrida es de una sola configuracion, de un solo pack y de un solo origen:
// una llamada al falso no puede pasar por hecha en una corrida real, ni al reves.
function revisarLaCarpeta(carpeta: string, datos: DatosDeCorrida, configuracion: string, origen: "real" | "falso"): void {
  const ruta = path.join(carpeta, ARCHIVO_DE_CORRIDA);
  if (fs.existsSync(ruta)) {
    let previa: Partial<DatosDeCorrida>;
    try {
      previa = JSON.parse(fs.readFileSync(ruta, "utf8").replace(/^﻿/, ""));
    } catch {
      throw new ErrorDeUso(`${ruta}: no es un JSON. Use otra carpeta con --corrida.`);
    }
    if (previa.configuracion !== datos.configuracion || previa.pack !== datos.pack) {
      throw new ErrorDeUso(
        `${carpeta} ya es de otra corrida (configuracion «${previa.configuracion}», pack «${previa.pack}»). Use otra carpeta con --corrida.`,
      );
    }
  }
  if (!fs.existsSync(carpeta)) return;
  for (const nombre of fs.readdirSync(carpeta).filter((n) => n.endsWith(".traza.json"))) {
    let traza: { configuracion?: unknown; origen?: unknown };
    try {
      traza = JSON.parse(fs.readFileSync(path.join(carpeta, nombre), "utf8"));
    } catch {
      continue;
    }
    if (traza.origen !== origen) throw new ErrorDeUso(`${nombre} es una llamada ${String(traza.origen)} y esta corrida es ${origen}: no se mezclan. Use otra carpeta con --corrida.`);
    if (traza.configuracion !== configuracion) throw new ErrorDeUso(`${nombre} es de «${String(traza.configuracion)}» y esta corrida es de «${configuracion}». Use otra carpeta con --corrida.`);
  }
}

async function principal(lista: string[]): Promise<number> {
  const a = leerArgumentos(lista);
  const url = uno(a, "url");
  const enSeco = a.banderas.has("en-seco");
  const idDeConfiguracion = uno(a, "configuracion");
  const identificador = uno(a, "agente");
  const rutaDelPromptPropio = uno(a, "prompt");
  const rutaDeLaCorrida = uno(a, "corrida");

  if (!rutaDeLaCorrida) throw new ErrorDeUso(`Falta --corrida <carpeta>.\n${USO}`);
  if ((idDeConfiguracion === undefined) === (identificador === undefined)) throw new ErrorDeUso(`Va --configuracion o --agente, uno de los dos.\n${USO}`);
  if (identificador !== undefined && !rutaDelPromptPropio) throw new ErrorDeUso("Con --agente va --prompt <archivo con su system prompt>: el juez lo lee.");
  if (idDeConfiguracion !== undefined && rutaDelPromptPropio) throw new ErrorDeUso("Con --configuracion el prompt sale de la configuracion: --prompt va solo con --agente.");
  const topeCreditos = entero(uno(a, "tope-creditos"), "tope-creditos", 1);
  const tarifaPedida = uno(a, "creditos-por-minuto");
  if (tarifaPedida !== undefined && url === undefined) {
    throw new ErrorDeUso(`--creditos-por-minuto va solo con --url: contra un agente real vale lo medido, ${CREDITOS_POR_MINUTO} por minuto (informe 18).`);
  }
  const porMinuto = tarifaPedida === undefined ? CREDITOS_POR_MINUTO : Number(tarifaPedida);
  if (!(porMinuto > 0)) throw new ErrorDeUso("--creditos-por-minuto: tiene que ser un numero mayor que 0.");

  // Los candados, antes de leer nada: contra un agente real hace falta un tope y la variable.
  if (url === undefined && !enSeco && topeCreditos === undefined) {
    console.error("No se llamo a nadie: toda corrida real lleva tope. Falta --tope-creditos <n>.");
    console.error(`El gasto se estima con ${CREDITOS_POR_MINUTO} creditos por minuto de conexion (informe 18); --en-seco muestra el peor caso.`);
    return 1;
  }
  if (url === undefined && !enSeco && !llamadasRealesPermitidas()) {
    console.error("No se llamo a nadie: falta la variable LLAMADAS_REALES=si.");
    console.error("Cada llamada a un agente real gasta creditos y la autoriza Walter, una por una.");
    console.error("Para probar sin red y sin creditos: --url ws://127.0.0.1:<puerto>/ con node kit/arnes/falso/servidor.ts.");
    return 1;
  }

  const pack = cargarPack(resolverRuta(uno(a, "pack") ?? path.join(RAIZ, "packs", "cl-base")));
  const { casos, cuales } = elegirCasos(
    pack.casos,
    pack.guiones,
    a.valores.get("caso") ?? [],
    [...(a.valores.get("momentos") ?? []), ...(a.valores.get("momento") ?? [])],
    identificador !== undefined,
  );
  if (casos.length === 0) throw new ErrorDeUso("No hay casos que correr.");
  for (const d of casos.flatMap(etiquetasDesconocidas)) console.log(`Aviso: el arnes no reconoce la etiqueta ${d}; ese turno sale en el orden del guion.`);

  const carpeta = path.resolve(rutaDeLaCorrida);
  let configuracion: Configuracion;
  let adaptador: Adaptador;
  let prompt: string;
  if (identificador !== undefined) {
    const rutaDelPrompt = resolverRuta(rutaDelPromptPropio as string);
    if (!fs.existsSync(rutaDelPrompt)) throw new ErrorDeUso(`--prompt: no existe ${rutaDelPromptPropio}.`);
    prompt = rutaParaGuardar(rutaDelPrompt);
    configuracion = configuracionPropia(path.basename(carpeta), prompt);
    adaptador = adaptadorElevenLabsPara(identificador);
  } else {
    configuracion = buscarConfiguracion(idDeConfiguracion as string, url !== undefined);
    prompt = configuracion.archivo_del_prompt;
    adaptador = adaptadorElevenLabs;
  }
  const datos: DatosDeCorrida = { pack: rutaParaGuardar(pack.carpeta), configuracion: identificador !== undefined ? AGENTE_PROPIO : configuracion.id, prompt };
  revisarLaCarpeta(carpeta, datos, configuracion.id, url !== undefined ? "falso" : "real");

  const repeticiones = entero(uno(a, "repeticiones"), "repeticiones", 1);
  const maximo = entero(uno(a, "maximo"), "maximo", 0);
  const aLaVez = entero(uno(a, "a-la-vez"), "a-la-vez", 1) ?? MAX_A_LA_VEZ;
  const plan = planDeCorrida({ casos, repeticiones, carpeta });
  const porHacer = plan.filter((p) => !p.hecha);
  const vanAHacerse = maximo === undefined ? porHacer : porHacer.slice(0, maximo);
  const turnos = vanAHacerse.reduce((suma, p) => suma + p.caso.turnos.length, 0);
  const peorCaso = Math.ceil(vanAHacerse.reduce((suma, p) => suma + creditosDe(peorCasoMs(p.caso), porMinuto), 0));
  const previo = gastoPrevio(carpeta);
  const quien = identificador !== undefined ? "del agente propio" : `de la configuracion ${configuracion.id}`;
  console.log(`Corrida ${quien}, pack ${pack.pack.id}. ${cuales}.`);
  console.log(`${plan.length} llamada(s) en el plan, ${plan.length - porHacer.length} ya hecha(s).`);
  console.log(
    url !== undefined
      ? `Contra el servidor falso (${url}): sin red y sin creditos. ${vanAHacerse.length} llamada(s) nuevas.`
      : `Contra el agente real: ${vanAHacerse.length} llamada(s) nuevas, unos ${cifra(turnos * CREDITOS_POR_TURNO)} creditos (estimacion: ${CREDITOS_POR_TURNO} por turno del cliente, informes 09 y 18).`,
  );
  console.log(`Peor caso: ${cifra(peorCaso)} creditos, si todas llegan a su duracion maxima (${cifra(porMinuto)} por minuto de conexion).`);
  if (previo.llamadas > 0) console.log(`Ya gastado en esta carpeta: ${textoDelGasto(previo)} (estimado).`);
  if (topeCreditos !== undefined) {
    console.log(`Tope: ${cifra(topeCreditos)} creditos, contando lo ya gastado. No se abre una llamada que, a su duracion maxima, podria pasarlo.`);
  }
  console.log(`La corrida queda en ${carpeta}`);
  if (enSeco) {
    for (const p of vanAHacerse) console.log(`  ${p.nombre}  (${p.caso.turnos.length} turno(s) del cliente)`);
    console.log("En seco: no se llamo a nadie.");
    return 0;
  }

  // corrida.json se escribe al partir: con el, `juzgar` e `informar` saben de que es la carpeta.
  // El gasto se vuelve a escribir despues de cada llamada.
  fs.mkdirSync(carpeta, { recursive: true });
  escribirCorrida(carpeta, datos, previo);
  if (vanAHacerse.length === 0) {
    console.log("No hay llamadas nuevas que hacer.");
    return 0;
  }

  const resumen = await correr({
    adaptador,
    configuracion,
    carpetaDelPack: pack.carpeta,
    casos,
    todosLosCasos: [...pack.casos, ...pack.guiones],
    repeticiones,
    carpeta,
    a_la_vez: aLaVez,
    maximo,
    elegirPara: (caso) => crearElegir(caso, { hoy: pack.pack.hoy }),
    hoy: pack.pack.hoy,
    url,
    tope_creditos: topeCreditos,
    creditos_por_minuto: porMinuto,
    gasto_previo: previo,
    alGastar: (total) => escribirCorrida(carpeta, datos, total),
    avisar: (mensaje) => console.log(`  ${mensaje}`),
  });

  const porQue = resumen.tope_de_creditos_alcanzado ? "por el tope de creditos" : "por --maximo";
  console.log(
    `Listo: ${resumen.hechas.length} guardada(s), ${resumen.ya_estaban.length} ya estaban, ` +
      `${resumen.fallidas.length} fallida(s), ${resumen.invalidas.length} con traza invalida, ${resumen.sin_hacer.length} sin hacer${resumen.sin_hacer.length ? ` ${porQue}` : ""}.`,
  );
  console.log(`Gasto estimado de esta corrida: ${textoDelGasto(resumen.gasto)}.`);
  if (previo.llamadas > 0) console.log(`En total en esta carpeta: ${textoDelGasto(resumen.gasto_total)}.`);
  if (resumen.tope_de_creditos_alcanzado) {
    console.log(`Se detuvo antes de pasar el tope de ${cifra(topeCreditos as number)} creditos. Para seguir hace falta un tope mayor, autorizado por Walter.`);
  }
  if (url !== undefined) console.log("Contra el servidor falso no se gasto nada: es lo que costaria contra un agente real.");
  for (const f of resumen.fallidas) console.log(`  fallo ${f.llamada}: ${f.error} (se intenta de nuevo al reanudar)`);
  for (const i of resumen.invalidas) console.log(`  traza invalida ${i.llamada}: ${i.errores.join("; ")}`);
  return resumen.fallidas.length > 0 || resumen.invalidas.length > 0 ? 1 : 0;
}

try {
  process.exitCode = await principal(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof ErrorDeUso ? 2 : 1;
}
