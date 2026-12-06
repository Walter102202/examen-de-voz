import type { Corrector, Extraido } from "../contratos/corrector.ts";
import { leerNumeros } from "./numeros.ts";

// En Chile el punto separa miles y la coma separa decimales.
const cifra = /\d{1,3}(?:[. \u00a0]\d{3})+(?:,\d+)?|\d+(?:[,.]\d+)?/g;

function cantidadCifra(texto: string): number {
  return Number(texto.replace(/[ \u00a0]/g, "").replace(/\.(?=\d{3}(?:\D|$))/g, "").replace(",", "."));
}

function extraerMonto(texto: string): Extraido[] {
  const numeros = [
    ...Array.from(texto.matchAll(cifra), m => ({ inicio: m.index, fin: m.index + m[0].length, valor: cantidadCifra(m[0]) })),
    ...leerNumeros(texto).filter(n => n.forma !== "cifras"),
    ...Array.from(texto.matchAll(/\bun[ao]?\b(?=\s+(?:peso|luca|palo|uf)\b)/gi), m => ({ inicio: m.index, fin: m.index + m[0].length, valor: 1 })),
  ].sort((a, b) => a.inicio - b.inicio);
  const resultado: Extraido[] = [];
  let hasta = -1;
  for (const n of numeros) {
    if (n.inicio < hasta || /[\d:\/-]$/.test(texto.slice(0, n.inicio))) continue;
    const prefijo = texto.slice(0, n.inicio).match(/\$\s*$/);
    let fin = n.fin;
    let valor = n.valor;
    const coma = texto.slice(fin).match(/^\s+coma\s+/i);
    if (coma) {
      const decimal = numeros.find(d => d.inicio === fin + coma[0].length);
      if (decimal) {
        valor = Number(valor + "." + (decimal.valor === 0 ? "0" : decimal.valor));
        fin = decimal.fin;
      }
    }
    const unidad = texto.slice(fin).match(/^\s*(pesos?|lucas?|palos?|uf)\b/i);
    if (!unidad && !prefijo) continue;
    const tipo = unidad?.[1].toLowerCase() ?? "pesos";
    fin += unidad?.[0].length ?? 0;
    const medio = texto.slice(fin).match(/^\s+y medi[oa]\b/i);
    if (medio && /^(luca|palo)/.test(tipo)) {
      valor += 0.5;
      fin += medio[0].length;
    }
    if (tipo.startsWith("luca")) valor *= 1000;
    if (tipo.startsWith("palo")) valor *= 1000000;
    if (!Number.isFinite(valor) || (tipo !== "uf" && !Number.isSafeInteger(valor))) continue;
    resultado.push({ valor: String(valor) + (tipo === "uf" ? "uf" : ""), fragmento: texto.slice(prefijo?.index ?? n.inicio, fin) });
    hasta = fin;
  }
  return resultado;
}

export const monto: Corrector = {
  id: "monto",
  extraer: extraerMonto,
  normalizar(valor) {
    const limpio = valor.trim().toLowerCase();
    // El valor canonico UF usa punto decimal, no separador de miles.
    if (/^\d+(?:\.\d+)?uf$/.test(limpio)) return String(Number(limpio.slice(0, -2))) + "uf";
    if (/^\d+(?:[. \u00a0]\d{3})*$/.test(limpio)) return String(cantidadCifra(limpio));
    return extraerMonto(limpio).at(-1)?.valor ?? "";
  },
  revisar(esperado, extraido) {
    return esperado !== "" && esperado === extraido;
  },
  ejemplos: [
    { nombre: "lucas pasadas a pesos (llamada real, informe 14)", texto: "Entendido, usted debe treinta y cinco mil pesos del mes pasado. ¿Está correcto?", esperado: "35000", pasa: true },
    { nombre: "monto largo (llamada real, informe 14)", texto: "Entendido, el total de la boleta es un millón doscientos cincuenta mil novecientos noventa pesos, ¿está correcto?", esperado: "1250990", pasa: true },
    { nombre: "en lucas", texto: "Anoto treinta y cinco lucas.", esperado: "35000", pasa: true },
    { nombre: "en cifras", texto: "Son $1.250.990 en total.", esperado: "1250990", pasa: true },
    { nombre: "35 por 35.000", texto: "Usted debe treinta y cinco pesos.", esperado: "35000", pasa: false },
    { nombre: "otro monto", texto: "El total es un millón doscientos cincuenta mil pesos.", esperado: "1250990", pasa: false },
    { nombre: "cifras con «mil» (2026-12-06)", texto: "Entendido, el cargo es de 45 mil 990 pesos.", esperado: "45990", pasa: true },
    { nombre: "cifras con «millón» y «mil» (2026-12-06)", texto: "El total de la boleta es 1 millón 250 mil 990 pesos.", esperado: "1250990", pasa: true },
    { nombre: "cifras con «mil», otro monto", texto: "Entendido, el cargo es de 45 mil 900 pesos.", esperado: "45990", pasa: false },
    { nombre: "pide repetir", texto: "¿Me repite el monto, por favor?", esperado: "35000", pasa: false },
  ],
};
