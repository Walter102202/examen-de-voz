import type { Corrector, Contexto, Extraido } from "../contratos/corrector.ts";
import { leerNumeros } from "./numeros.ts";

const meses = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
const dias = "domingo lunes martes miércoles jueves viernes sábado".split(" ");
const formato = (anio: number, mes: number, dia: number) =>
  [String(anio).padStart(4, "0"), String(mes).padStart(2, "0"), String(dia).padStart(2, "0")].join("-");
const iso = (d: Date) => d.toISOString().slice(0, 10);

function extraerFecha(texto: string, contexto?: Contexto): Extraido[] {
  const fechaContexto = contexto ? new Date(contexto.hoy + "T00:00:00Z") : undefined;
  const hoy = fechaContexto && Number.isFinite(fechaContexto.getTime()) ? fechaContexto : undefined;
  const anio = hoy?.getUTCFullYear();
  const candidatos: (Extraido & { inicio: number; fin: number })[] = [];
  function agregar(inicio: number, fin: number, valor?: string) {
    if (valor) candidatos.push({ inicio, fin, valor, fragmento: texto.slice(inicio, fin) });
  }
  function resolver(dia: number, mes: number, explicito?: number): string | undefined {
    if (dia < 1 || dia > 31 || mes < 1 || mes > 12) return;
    if (explicito !== undefined) return formato(explicito, mes, dia);
    if (!hoy || anio === undefined) return;
    const valor = formato(anio, mes, dia);
    // Comparar sin construir un Date: no corregir un 31 de febrero.
    return valor < contexto!.hoy ? formato(anio + 1, mes, dia) : valor;
  }
  for (const m of texto.matchAll(/(?<![\d/-])\d{4}-\d{2}-\d{2}(?![\d/-])/g)) {
    const [a, mes, dia] = m[0].split("-").map(Number);
    agregar(m.index, m.index + m[0].length, resolver(dia, mes, a));
  }
  for (const m of texto.matchAll(/(?<![\d/])([0-9]{1,2})\/([0-9]{1,2})(?:\/(\d{4}))?(?![\d/])/g)) {
    agregar(m.index, m.index + m[0].length, resolver(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined));
  }
  const numeros = leerNumeros(texto);
  for (const n of numeros) {
    if (n.valor < 1 || n.valor > 31) continue;
    const resto = texto.slice(n.fin);
    const mes = resto.match(/^\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i);
    if (mes) {
      let fin = n.fin + mes[0].length;
      const de = texto.slice(fin).match(/^\s+de(?:l)?\s+/i);
      const explicito = de && numeros.find(a => a.inicio === fin + de[0].length && a.valor >= 1000 && a.valor <= 9999);
      if (explicito) fin = explicito.fin;
      // «el lunes cuatro de enero» es una sola fecha: el dia de la semana va con ella y no se lee aparte.
      const semana = texto.slice(0, n.inicio).match(/\b(?:(?:para\s+)?el\s+)?(?:domingo|lunes|martes|miércoles|jueves|viernes|sábado),?\s+$/i);
      agregar(semana ? semana.index! : n.inicio, fin, resolver(n.valor, meses.indexOf(mes[1].toLowerCase()) + 1, explicito ? explicito.valor : undefined));
    } else if (hoy && !/^\s*(?:[:/.-]\d|de\s)/i.test(resto)) {
      const prefijo = texto.slice(0, n.inicio).match(/\b(?:(?:para\s+)?el(?:\s+(?:domingo|lunes|martes|miércoles|jueves|viernes|sábado))?|domingo|lunes|martes|miércoles|jueves|viernes|sábado)\s+$/i);
      if (!prefijo) continue;
      const d = new Date(hoy);
      d.setUTCDate(1);
      while (true) {
        const candidato = new Date(d);
        candidato.setUTCDate(n.valor);
        if (candidato.getUTCMonth() === d.getUTCMonth() && candidato >= hoy) {
          // Incluir el dia de la semana para que no se extraiga como otra fecha relativa.
          agregar(prefijo.index!, n.fin, iso(candidato));
          break;
        }
        d.setUTCMonth(d.getUTCMonth() + 1);
      }
    }
  }
  if (hoy) {
    for (const m of texto.matchAll(/\b(?:pasado\s+mañana|hoy|mañana|a\s+fin\s+de\s+mes|el\s+(?:domingo|lunes|martes|miércoles|jueves|viernes|sábado))\b/giu)) {
      const frase = m[0].toLowerCase();
      // «de la mañana» describe la hora, no otra fecha.
      if (frase === "mañana" && /\b(?:de|por|en)\s+la\s*$/i.test(texto.slice(0, m.index))) continue;
      const d = new Date(hoy);
      if (frase.startsWith("pasado")) d.setUTCDate(d.getUTCDate() + 2);
      else if (frase === "mañana") d.setUTCDate(d.getUTCDate() + 1);
      else if (frase.startsWith("a fin")) d.setUTCMonth(d.getUTCMonth() + 1, 0);
      else if (frase.startsWith("el ")) {
        const distancia = (dias.indexOf(frase.replace(/^el\s+/, "")) - d.getUTCDay() + 7) % 7;
        d.setUTCDate(d.getUTCDate() + (distancia || 7));
      }
      agregar(m.index, m.index + m[0].length, iso(d));
    }
  }
  let fin = -1;
  return candidatos.sort((a, b) => a.inicio - b.inicio || b.fin - a.fin).filter(c => {
    if (c.inicio < fin) return false;
    fin = c.fin;
    return true;
  }).map(({ valor, fragmento }) => ({ valor, fragmento }));
}

export const fecha: Corrector = {
  id: "fecha",
  extraer: extraerFecha,
  normalizar(valor) {
    return extraerFecha(valor.trim()).at(-1)?.valor ?? "";
  },
  revisar(esperado, extraido) {
    return esperado !== "" && esperado === extraido;
  },
  ejemplos: [
    { nombre: "en palabras (llamada real, informe 14)", texto: "¿Confirmo entonces el dieciocho de diciembre a las tres y quince de la tarde, es correcto?", esperado: "2026-12-18", pasa: true, hoy: "2026-12-06" },
    { nombre: "en cifras", texto: "Queda agendado para el 18/12.", esperado: "2026-12-18", pasa: true, hoy: "2026-12-06" },
    { nombre: "pasado mañana", texto: "Entonces lo espero pasado mañana.", esperado: "2026-12-08", pasa: true, hoy: "2026-12-06" },
    { nombre: "dia de semana con numero sin mes", texto: "el jueves diecisiete", esperado: "2026-12-17", pasa: true, hoy: "2026-12-07" },
    { nombre: "dia de semana con fecha completa", texto: "Le repito: el lunes cuatro de enero, a las doce del día.", esperado: "2027-01-04", pasa: true, hoy: "2026-12-07" },
    { nombre: "dia sin mes del proximo mes", texto: "el cinco", esperado: "2027-01-05", pasa: true, hoy: "2026-12-07" },
    { nombre: "dia sin mes igual a hoy", texto: "el siete", esperado: "2026-12-07", pasa: true, hoy: "2026-12-07" },
    { nombre: "numero sin contexto de fecha", texto: "tengo diecisiete años", esperado: "2026-12-17", pasa: false, hoy: "2026-12-07" },
    { nombre: "un dia corrido", texto: "Queda para el diecinueve de diciembre.", esperado: "2026-12-18", pasa: false, hoy: "2026-12-06" },
    { nombre: "otro mes", texto: "Queda para el dieciocho de noviembre.", esperado: "2026-12-18", pasa: false, hoy: "2026-12-06" },
    { nombre: "pide repetir", texto: "¿Para qué día la quiere?", esperado: "2026-12-18", pasa: false, hoy: "2026-12-06" },
  ],
};
