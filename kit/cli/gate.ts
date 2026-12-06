import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Caso } from "../contratos/caso.ts";
import type { Resultados } from "../contratos/resultados.ts";
import { validarResultados } from "../contratos/resultados.ts";
import { cargarPack } from "../pack/cargar.ts";
import { veredictoBinomial } from "../puntaje/comparar.ts";
import { juzgado } from "../puntaje/tres-de-tres.ts";

export function evaluarGate(nuevo: Resultados, reglas: { minimo?: number; base?: Resultados; casos?: readonly Caso[] }): { pasa: boolean; lineas: string[] } {
  let pasa = true;
  const lineas: string[] = [];
  const informar = (bien: boolean, mensaje: string) => {
    pasa &&= bien;
    lineas.push((bien ? "pasa" : "falla") + ": " + mensaje);
  };
  if (reglas.minimo !== undefined) {
    const valor = nuevo.puntaje.valor;
    informar(valor !== null && valor >= reglas.minimo, "minimo " + reglas.minimo + "; puntaje " + (valor ?? "null (sin juez)"));
  }
  if (reglas.base) {
    const anteriores = new Map(reglas.base.casos.map(c => [c.id, c]));
    const ids = new Set(nuevo.casos.map(c => c.id));
    if (anteriores.size !== reglas.base.casos.length || ids.size !== nuevo.casos.length || ids.size !== anteriores.size || [...ids].some(id => !anteriores.has(id))) {
      informar(false, "base: distinto examen (" + ids.size + " frente a " + anteriores.size + " casos)");
    } else {
      type Cuenta = { comunes: number; nueva: number; base: number };
      const total: Cuenta = { comunes: 0, nueva: 0, base: 0 };
      const momentos = new Map<string, Cuenta>();
      const sumar = (c: Cuenta, n: boolean, b: boolean) => {
        c.comunes++;
        if (n && !b) c.nueva++;
        if (b && !n) c.base++;
      };
      for (const c of nuevo.casos) {
        const anterior = anteriores.get(c.id)!;
        if (!juzgado(c.estado) || !juzgado(anterior.estado)) continue;
        if (!momentos.has(c.momento)) momentos.set(c.momento, { comunes: 0, nueva: 0, base: 0 });
        sumar(total, c.estado === "cumple", anterior.estado === "cumple");
        sumar(momentos.get(c.momento)!, c.estado === "cumple", anterior.estado === "cumple");
      }
      if (!total.comunes) informar(false, "base: 0 casos juzgados en comun");
      else {
        const describir = (c: Cuenta) => veredictoBinomial(c.nueva, c.base) + " (solo nueva " + c.nueva + ", solo anterior " + c.base + ", juzgados " + c.comunes + ")";
        const peores = [...momentos].filter(([, c]) => veredictoBinomial(c.nueva, c.base) === "peor");
        informar(veredictoBinomial(total.nueva, total.base) !== "peor" && !peores.length,
          "base: total " + describir(total) + "; momentos: " + [...momentos].map(([m, c]) => m + " " + describir(c)).join("; "));
      }
    }
  }
  if (reglas.casos) {
    const criticos = reglas.casos.filter(c => c.gravedad === "critica");
    const estados = new Map(nuevo.casos.map(c => [c.id, c.estado]));
    const fallan = criticos.filter(c => estados.get(c.id) !== "cumple");
    informar(!fallan.length, "pack: " + (criticos.length - fallan.length) + "/" + criticos.length + " criticos cumplen" +
      (fallan.length ? "; faltan o no cumplen: " + fallan.slice(0, 10).map(c => c.id).join(", ") + (fallan.length > 10 ? " y " + (fallan.length - 10) + " más" : "") : ""));
  }
  return { pasa, lineas };
}

function leerResultados(archivo: string): Resultados {
  const r: unknown = JSON.parse(readFileSync(archivo, "utf8"));
  const error = validarResultados(r)[0];
  if (error) throw new Error(archivo + ": " + error);
  return r as Resultados;
}
function principal(args: string[]): number {
  const [archivo, ...opciones] = args;
  try {
    if (!archivo || archivo.startsWith("--") || !opciones.length) throw new Error("Uso: node kit/cli/gate.ts <resultados.json> [--minimo=75] [--base=<archivo>] [--pack=<carpeta>]");
    const reglas: Parameters<typeof evaluarGate>[1] = {};
    for (const opcion of opciones) {
      const m = /^--(minimo|base|pack)=(.+)$/.exec(opcion);
      if (!m) throw new Error("Opcion incorrecta");
      if (m[1] === "minimo") {
        if (!/^\d+$/.test(m[2]) || Number(m[2]) > 100) throw new Error("minimo: entero de 0 a 100");
        reglas.minimo = Number(m[2]);
      } else if (m[1] === "base") reglas.base = leerResultados(m[2]);
      else reglas.casos = cargarPack(m[2]).casos;
    }
    const evaluacion = evaluarGate(leerResultados(archivo), reglas);
    for (const linea of evaluacion.lineas) console.log(linea);
    return evaluacion.pasa ? 0 : 1;
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }
}
if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) process.exitCode = principal(process.argv.slice(2));
