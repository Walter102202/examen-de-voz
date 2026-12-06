import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { AUDIOS, TIPOS_DE_CASO, validarCaso } from "../contratos/caso.ts";
import type { Caso, TurnoDelCliente } from "../contratos/caso.ts";
import { buscarIdentificadores, esObjeto } from "../contratos/comun.ts";
import { pasaElTexto } from "../contratos/corrector.ts";
import { validarPack } from "../contratos/pack.ts";
import type { Pack } from "../contratos/pack.ts";
import { correctorDe, correctoresPendientes, revisarCorrectores } from "../correctores/indice.ts";
import { digitoVerificador } from "../correctores/rut.ts";

export type RevisionDelPack = {
  errores: string[];
  avisos: string[];
  resumen: { total: number; por_momento: Record<string, number>; por_tipo: Record<string, number> };
};

function textos(turnos: TurnoDelCliente[]): unknown {
  return turnos.map(t => [t.texto, t.si_pide_repetir?.texto, t.si_anota_mal?.texto]);
}

/** Control previo a la corrida: no lee disco ni modifica el pack. */
export function revisarPack(
  pack: unknown, casos: readonly unknown[], hoy: string,
  existe: (ruta: string) => boolean, exigirAudio = true,
): RevisionDelPack {
  const errores: string[] = [];
  const avisos: string[] = [];
  const resumen: RevisionDelPack["resumen"] = {
    total: casos.length, por_momento: {},
    por_tipo: Object.fromEntries(TIPOS_DE_CASO.map(tipo => [tipo, 0])),
  };
  for (const ruta of buscarIdentificadores({ pack, casos })) {
    errores.push(`[13] ${ruta}: quite el identificador de agente o conversacion.`);
  }
  for (const problema of revisarCorrectores()) errores.push(`[14] Correctores: arregle ${problema}.`);
  const erroresPack = buscarErroresPack(pack);
  errores.push(...erroresPack);
  const validos: Caso[] = [];
  casos.forEach((c, i) => {
    const id = esObjeto(c) && typeof c.id === "string" ? c.id : `caso ${i + 1}`;
    const problemas = validarCaso(c);
    if (problemas.length) {
      errores.push(...problemas.map(p => `[1] ${id}: ${p}.`));
    } else validos.push(c as Caso);
  });
  if (erroresPack.length) return { errores, avisos, resumen };
  const ficha = pack as Pack;
  const momentos = new Map(ficha.momentos.map(m => [m.id, m]));
  const porMomento = new Map(ficha.momentos.map(m => [m.id, 0]));
  const vistos = new Map<string, Caso>();
  const pendientes = new Set(correctoresPendientes());
  for (const caso of validos) {
    const error = (n: number, mensaje: string) => errores.push(`[${n}] ${caso.id}: ${mensaje}.`);
    if (vistos.has(caso.id)) error(2, "use un id de caso unico");
    else vistos.set(caso.id, caso);
    if (!momentos.has(caso.momento)) error(3, `declare el momento ${caso.momento} en el pack`);
    porMomento.set(caso.momento, (porMomento.get(caso.momento) ?? 0) + 1);
    resumen.por_tipo[caso.tipo]++;
    for (const dato of caso.datos) {
      const { valor, valido, turno } = dato;
      let corrector;
      try {
        corrector = correctorDe(dato.corrector);
      } catch {
        // El caso pide un corrector que no existe.
      }
      if (!corrector || corrector.id !== dato.corrector || pendientes.has(dato.corrector)) {
        error(4, `use un corrector disponible para ${dato.corrector}`);
      } else {
        if (corrector.normalizar(valor) !== valor) error(5, `escriba ${dato.corrector} normalizado en el turno ${turno}`);
        if (valido && !pasaElTexto(corrector, caso.turnos[turno - 1].texto, valor, { hoy })) {
          error(6, `haga coincidir el valor de ${dato.corrector} con el texto del turno ${turno}`);
        }
      }
      if (dato.corrector === "rut") {
        const partes = /^(\d{7,8})-([0-9K])$/.exec(corrector?.normalizar(valor) ?? valor);
        const correcto = partes !== null && digitoVerificador(partes[1]) === partes[2];
        if (correcto !== valido) error(7, `revise el cuerpo, digito verificador y valido del RUT del turno ${turno}`);
      }
      if (dato.corrector === "telefono" && dato.agrupacion !== undefined &&
          dato.agrupacion.replace(/\D/g, "") !== valor) {
        error(8, `haga coincidir los digitos de agrupacion y valor del turno ${turno}`);
      }
    }
    if (caso.tipo === "no-debe-aceptar" ? caso.datos.length > 0 && caso.datos.every(d => d.valido) : caso.datos.some(d => !d.valido)) {
      error(10, "haga coincidir el tipo de caso con los datos invalidos");
    }
    if (exigirAudio) {
      for (const turno of caso.turnos) {
        for (const audio of [turno, turno.si_pide_repetir, turno.si_anota_mal]) {
          if (audio && !existe(audio.audio)) error(12, `agregue el audio ${audio.audio}`);
        }
      }
    }
  }
  resumen.por_momento = Object.fromEntries(porMomento);
  for (const caso of validos) {
    if (caso.tipo !== "aguanta") continue;
    const base = vistos.get(caso.base!);
    if (!base || base.tipo !== "base" || base.frase !== caso.frase ||
        JSON.stringify(textos(base.turnos)) !== JSON.stringify(textos(caso.turnos))) {
      errores.push(`[9] ${caso.id}: apunte a un caso base existente con la misma frase y textos.`);
    }
  }
  // El brief exige aceptar tambien un pack minimo declarado de un solo caso.
  const minimo = ficha.momentos.length === 1 && ficha.momentos[0].casos === 1 && casos.length === 1;
  for (const momento of ficha.momentos) {
    const grupo = validos.filter(c => c.momento === momento.id);
    if (grupo.length !== momento.casos) errores.push(`[3] Momento ${momento.id}: declare ${grupo.length} casos o complete los ${momento.casos} declarados.`);
    if (!minimo && (new Set(grupo.map(c => c.frase)).size < 4 || !grupo.some(c => c.tipo === "no-debe-aceptar"))) {
      errores.push(`[11] Momento ${momento.id}: incluya al menos cuatro frases distintas y un caso no-debe-aceptar.`);
    }
    const conVariantes = grupo.filter(c => c.tipo !== "no-debe-aceptar");
    for (const frase of new Set(conVariantes.map(c => c.frase))) {
      const variantes = conVariantes.filter(c => c.frase === frase);
      const faltan = AUDIOS.filter(audio => !variantes.some(c => c.audio === audio));
      if (faltan.length) avisos.push(`[15] ${variantes[0].id}: complete los audios de la frase ${frase}: ${faltan.join(", ")}.`);
    }
  }
  if (new Set(validos.map(c => c.origen)).size > 1) {
    avisos.push(`[16] Casos ${validos.map(c => `${c.id} (${c.origen})`).join(", ")}: separe los origenes en puntajes distintos.`);
  }
  return { errores, avisos, resumen };
}

function buscarErroresPack(pack: unknown): string[] {
  return validarPack(pack).map(p => `[1] Pack: ${p}.`);
}

async function ejecutar(): Promise<void> {
  const args = process.argv.slice(2);
  const carpetas = args.filter(a => a !== "--sin-audio");
  if (carpetas.length !== 1 || carpetas[0].startsWith("--")) {
    console.error("Uso: node kit/controles/revisar-pack.ts packs/cl-base [--sin-audio]");
    process.exitCode = 1;
    return;
  }
  try {
    const { cargarPack } = await import("../pack/cargar.ts");
    const carpeta = resolve(carpetas[0]);
    const cargado = cargarPack(carpeta);
    const revision = revisarPack(cargado.pack, cargado.casos, cargado.pack.hoy,
      ruta => existsSync(join(carpeta, ruta)), !args.includes("--sin-audio"));
    for (const ruta of buscarIdentificadores({ ficha: cargado.ficha, guiones: cargado.guiones })) {
      revision.errores.push(`[13] ${ruta}: quite el identificador de agente o conversacion.`);
    }
    console.log("Errores:", revision.errores.length);
    for (const error of revision.errores) console.log(error);
    console.log("Avisos:", revision.avisos.length);
    for (const aviso of revision.avisos) console.log(aviso);
    console.log("Resumen:", JSON.stringify(revision.resumen));
    if (revision.errores.length) process.exitCode = 1;
  } catch (error) {
    console.error("No se pudo revisar el pack:", (error as Error).message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await ejecutar();
