import type { Corrector, Extraido } from "../contratos/corrector.ts";
import { leerNumeros } from "./numeros.ts";

const formato = (h: number, m: number) => String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");

function extraerHora(texto: string): Extraido[] {
  const candidatos: (Extraido & { inicio: number; fin: number })[] = [];
  function agregar(inicio: number, fin: number, h: number, m: number, cuartoAntes = false) {
    const periodo = texto.slice(fin).match(/^\s*(?:([ap])\.?\s*m\b\.?|de\s+la\s+(mañana|tarde|noche|madrugada)\b)/i);
    if (periodo) {
      if (h < 1 || h > 12) return;
      const pm = /^(?:p|tarde|noche)$/i.test(periodo[1] ?? periodo[2]);
      h = h % 12 + (pm ? 12 : 0);
      fin += periodo[0].length;
    } else if (cuartoAntes && h < 12) {
      // El brief fija «un cuarto para las cuatro» en 15:45.
      h += 12;
    }
    if (h < 0 || h > 23 || m < 0 || m > 59) return;
    if (cuartoAntes) {
      h = (h + 23) % 24;
      m = 45;
    }
    candidatos.push({ inicio, fin, valor: formato(h, m), fragmento: texto.slice(inicio, fin) });
  }
  for (const m of texto.matchAll(/(?<![\d:])(\d{1,2}):(\d{2})(?![\d:])/g)) {
    agregar(m.index, m.index + m[0].length, Number(m[1]), Number(m[2]));
  }
  for (const m of texto.matchAll(/\b(?:mediod[ií]a|medianoche)\b/gi)) {
    agregar(m.index, m.index + m[0].length, m[0].toLowerCase() === "medianoche" ? 0 : 12, 0);
  }
  const numeros = leerNumeros(texto);
  for (const n of numeros) {
    if (n.valor < 1 || n.valor > 23) continue;
    const antes = texto.slice(0, n.inicio);
    const despues = texto.slice(n.fin);
    if (/:$/.test(antes) || /^:/.test(despues)) continue;
    const cuarto = antes.match(/\bun\s+cuarto\s+para\s+la(?:s)?\s*$/i);
    if (cuarto) {
      agregar(cuarto.index!, n.fin, n.valor, 45, true);
      continue;
    }
    const y = despues.match(/^\s+y\s+/i);
    if (y) {
      const finY = n.fin + y[0].length;
      const especial = texto.slice(finY).match(/^(cuarto|media)\b/i);
      if (especial) {
        agregar(n.inicio, finY + especial[0].length, n.valor, especial[1].toLowerCase() === "cuarto" ? 15 : 30);
        continue;
      }
      const minutos = numeros.find(v => v.inicio === finY);
      if (minutos) {
        agregar(n.inicio, minutos.fin, n.valor, minutos.valor);
        continue;
      }
    }
    if (/\b(?:a\s+la(?:s)?|tipo)\s*$/i.test(antes) || /^\s*(?:[ap]\.?\s*m\b|de\s+la\s+(?:mañana|tarde|noche|madrugada)\b)/i.test(despues)) {
      agregar(n.inicio, n.fin, n.valor, 0);
      continue;
    }
    // «las quince horas»: con «las» delante y «horas» detras es una hora, no una duracion («dura dos horas»).
    const horas = despues.match(/^\s+horas\b/i);
    if (horas && /\blas\s*$/i.test(antes)) {
      agregar(n.inicio, n.fin + horas[0].length, n.valor, 0);
    }
  }
  let fin = -1;
  return candidatos.sort((a, b) => a.inicio - b.inicio || b.fin - a.fin).filter(c => {
    if (c.inicio < fin) return false;
    fin = c.fin;
    return true;
  }).map(({ valor, fragmento }) => ({ valor, fragmento }));
}

export const hora: Corrector = {
  id: "hora",
  extraer: extraerHora,
  normalizar(valor) {
    return extraerHora(valor.trim()).at(-1)?.valor ?? "";
  },
  revisar(esperado, extraido) {
    if (!esperado || !extraido) return false;
    if (esperado === extraido) return true;
    // Una hora en palabras sin periodo se expresa con la hora menor.
    // El contrato solo transmite HH:MM; no lleva la indicacion de ambiguedad.
    const [h, m] = extraido.split(":").map(Number);
    return h >= 1 && h < 12 && esperado === formato(h + 12, m);
  },
  ejemplos: [
    { nombre: "en palabras (llamada real, informe 14)", texto: "¿Confirmo entonces el dieciocho de diciembre a las tres y quince de la tarde, es correcto?", esperado: "15:15", pasa: true },
    { nombre: "en cifras", texto: "Queda a las 15:15.", esperado: "15:15", pasa: true },
    { nombre: "y media", texto: "Lo esperamos a las tres y media de la tarde.", esperado: "15:30", pasa: true },
    { nombre: "otra hora", texto: "Queda a las cuatro y quince de la tarde.", esperado: "15:15", pasa: false },
    { nombre: "las quince horas (llamada real, 2026-12-06)", texto: "La visita queda agendada para el martes, entre las quince horas.", esperado: "15:00", pasa: true },
    { nombre: "las dieciséis horas, otra hora", texto: "La visita queda agendada para el martes, entre las dieciséis horas.", esperado: "15:00", pasa: false },
    { nombre: "pide repetir", texto: "¿A qué hora le acomoda?", esperado: "15:15", pasa: false },
  ],
};
