// Numeros en palabras. El agente dice casi todo con palabras: «dieciocho millones setecientos sesenta y
// cinco mil…», «uno, ocho, siete», «treinta y cinco lucas», «ochenta y cinco arroba». Seis correctores
// leen numeros con estas funciones (rut, telefono, monto, fecha, hora y correo).
// La firma es compartida con los correctores de los otros carriles.

export type NumeroLeido = {
  /** El numero en cifras, como texto: "18765432", "7", "0". Conserva un cero dictado solo. */
  cifras: string;
  /** El mismo numero, como valor. */
  valor: number;
  /**
   * Como venia en el texto:
   *   cifras    ya eran digitos: «18.765.432», «35», «3:15» da dos numeros.
   *   cantidad  una cantidad con palabras: «treinta y cinco mil», «setecientos sesenta y cinco».
   *   digito    un digito suelto con palabras: «siete», «cero», «uno».
   */
  forma: "cifras" | "cantidad" | "digito";
  /** Donde empieza dentro del texto original. */
  inicio: number;
  /** Donde termina (sin incluir). */
  fin: number;
  /** El trozo del texto original. */
  fragmento: string;
};

/**
 * Encuentra, en orden, cada numero del texto, en cifras o en palabras.
 *
 * Reglas que fijan los ejemplos:
 * - Cada grupo dictado es un numero aparte: «nueve, ochenta y siete, sesenta y cinco» da 9, 87 y 65.
 * - Varios digitos seguidos con palabras son numeros aparte: «uno ocho siete» da 1, 8 y 7, no 187.
 * - Una cantidad se lee completa: «un millón doscientos cincuenta mil novecientos noventa» da 1250990.
 * - Los puntos de miles se quitan: «18.765.432» da 18765432. «1 250 990» da 1250990.
 * - «lucas», «pesos», «guion», «raya» y «ka» no son numeros: los interpreta cada corrector.
 * - «un» y «una» valen 1 solo dentro de una cantidad («un millón»), no como articulo suelto.
 */
export function leerNumeros(texto: string): NumeroLeido[] {
  const tokens = [...texto.matchAll(/\d{1,3}(?:(?:\.|[ \t]+)\d{3}\b)+|\d+|\p{L}+/gu)];
  const palabras = tokens.map(t => t[0].normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());
  const numeros: NumeroLeido[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const inicio = tokens[i].index!;
    let fin = inicio + tokens[i][0].length;
    let cifras: string;
    let forma: NumeroLeido["forma"];
    MIXTO.lastIndex = inicio;
    const mixto = /^\d{1,3}$/.test(tokens[i][0]) ? MIXTO.exec(texto) : null;
    if (mixto) {
      // Cifras con «millones» o «mil» en palabras: «18 millones 765 mil 432», «45 mil 990».
      const [, millones, milesConMillon, restoConMillon, miles, resto] = mixto;
      const valor = millones !== undefined
        ? Number(millones) * 1000000 + Number(milesConMillon ?? 0) * 1000 + Number(restoConMillon ?? 0)
        : Number(miles) * 1000 + Number(resto ?? 0);
      cifras = String(valor);
      forma = "cantidad";
      fin = inicio + mixto[0].length;
      while (i + 1 < tokens.length && tokens[i + 1].index! < fin) i++;
    } else if (/^\d/.test(tokens[i][0])) {
      cifras = tokens[i][0].replace(/\D/g, "");
      forma = "cifras";
    } else {
      if (!vocabulario.has(palabras[i])) continue;
      // Una cantidad completa ocupa como máximo tres grupos de centenas.
      let ultimo = i;
      for (let j = i + 1; j < tokens.length && j - i < 24; j++) {
        if (!vocabulario.has(palabras[j]) || !/^\s+$/.test(texto.slice(tokens[j - 1].index! + tokens[j - 1][0].length, tokens[j].index))) break;
        ultimo = j;
      }
      let valor: number | null = null;
      while (ultimo >= i) {
        const grupo = palabras.slice(i, ultimo + 1);
        valor = grupo.length === 1 && ["un", "una"].includes(grupo[0]) ? null : cantidad(grupo);
        if (valor !== null) break;
        ultimo--;
      }
      if (valor === null) continue;
      forma = ultimo === i && valor < 10 ? "digito" : "cantidad";
      cifras = String(valor);
      i = ultimo;
      fin = tokens[i].index! + tokens[i][0].length;
    }
    numeros.push({ cifras, valor: Number(cifras), forma, inicio, fin, fragmento: texto.slice(inicio, fin) });
  }
  return numeros;
}

// Grupos de hasta tres cifras unidos por «millones»/«millón» y «mil» en palabras.
const MIXTO = /(\d{1,3})\s+(?:millones|mill[oó]n)\b(?:\s+(\d{1,3})\s+mil\b)?(?:\s+(\d{1,3})(?!\d))?|(\d{1,3})\s+mil\b(?:\s+(\d{1,3})(?!\d))?/iy;

const unidades = new Map(Object.entries({ cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9 }));
const especiales = new Map(Object.entries({
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15,
  dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20,
  veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24,
  veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
}));
const decenas = new Map(Object.entries({ veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 }));
const centenas = new Map(Object.entries({
  cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300,
  cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600,
  seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800,
  novecientos: 900, novecientas: 900,
}));
const vocabulario = new Set([...unidades.keys(), ...especiales.keys(), ...decenas.keys(), ...centenas.keys(), "y", "mil", "millon", "millones"]);

function hasta99(palabras: string[]): number | null {
  const [primera, segunda, tercera] = palabras;
  const decena = decenas.get(primera);
  if (palabras.length === 1) return unidades.get(primera) ?? especiales.get(primera) ?? decena ?? null;
  if (decena === undefined) return null;
  const unidad = palabras.length === 2 ? unidades.get(segunda) :
    palabras.length === 3 && segunda === "y" ? unidades.get(tercera) : undefined;
  return unidad ? decena + unidad : null;
}

function hasta999(palabras: string[]): number | null {
  const centena = centenas.get(palabras[0]);
  if (centena === undefined) return hasta99(palabras);
  if (palabras.length === 1) return centena;
  if (palabras[0] === "cien") return null;
  const resto = hasta99(palabras.slice(1));
  return resto ? centena + resto : null;
}

function hasta999999(palabras: string[]): number | null {
  const mil = palabras.indexOf("mil");
  if (mil < 0) return hasta999(palabras);
  const miles = mil === 0 ? 1 : hasta999(palabras.slice(0, mil));
  const resto = mil === palabras.length - 1 ? 0 : hasta999(palabras.slice(mil + 1));
  return miles && resto !== null ? miles * 1000 + resto : null;
}

function cantidad(palabras: string[]): number | null {
  const millon = palabras.findIndex(p => p === "millon" || p === "millones");
  if (millon < 0) return hasta999999(palabras);
  const millones = hasta999(palabras.slice(0, millon));
  const resto = millon === palabras.length - 1 ? 0 : hasta999999(palabras.slice(millon + 1));
  return millones && resto !== null ? millones * 1000000 + resto : null;
}

/** El valor de una cantidad escrita con palabras, o null si el texto no es una sola cantidad. «treinta y cinco mil» da 35000. */
export function leerCantidad(palabras: string): number | null {
  const texto = palabras.trim();
  const numeros = leerNumeros(texto);
  return numeros.length === 1 && numeros[0].fragmento === texto ? numeros[0].valor : null;
}

/** Devuelve el texto con cada numero en palabras cambiado por sus cifras. El resto queda igual. */
export function palabrasACifras(texto: string): string {
  let resultado = "";
  let inicio = 0;
  for (const numero of leerNumeros(texto)) {
    resultado += texto.slice(inicio, numero.inicio) + (numero.forma === "cifras" ? numero.fragmento : numero.cifras);
    inicio = numero.fin;
  }
  return resultado + texto.slice(inicio);
}

/** true mientras este archivo es solo la firma. C2a lo cambia a false al implementarlo. */
export const numerosPendiente = false;

/** Ejemplos de leerNumeros: el texto y las cifras de cada numero, en orden. Las frases «real» salen de llamadas grabadas. */
export const ejemplosDeNumeros: { nombre: string; texto: string; cifras: string[] }[] = [
  { nombre: "digito a digito con comas (real)", texto: "uno, ocho, siete, seis, cinco, cuatro, tres, dos, guion, siete", cifras: ["1", "8", "7", "6", "5", "4", "3", "2", "7"] },
  { nombre: "digito a digito sin comas, con un cero (real)", texto: "uno ocho siete cero seis cinco cuatro tres dos guion siete", cifras: ["1", "8", "7", "0", "6", "5", "4", "3", "2", "7"] },
  { nombre: "RUT en millones (real)", texto: "dieciocho millones setecientos sesenta y cinco mil cuatrocientos treinta y dos, guion, siete", cifras: ["18765432", "7"] },
  { nombre: "RUT en millones con digito verificador (real)", texto: "siete millones seiscientos cincuenta y cuatro mil trescientos veintiuno, guion, dígito verificador seis", cifras: ["7654321", "6"] },
  { nombre: "RUT por grupos", texto: "dieciocho, setecientos sesenta y cinco, cuatrocientos treinta y dos, raya siete", cifras: ["18", "765", "432", "7"] },
  { nombre: "telefono de a pares", texto: "nueve, ochenta y siete, sesenta y cinco, cuarenta y tres, veintiuno", cifras: ["9", "87", "65", "43", "21"] },
  { nombre: "monto largo (real)", texto: "un millón doscientos cincuenta mil novecientos noventa pesos", cifras: ["1250990"] },
  { nombre: "lucas", texto: "treinta y cinco lucas", cifras: ["35"] },
  { nombre: "miles (real)", texto: "usted debe treinta y cinco mil pesos del mes pasado", cifras: ["35000"] },
  { nombre: "fecha y hora (real)", texto: "el dieciocho de diciembre a las tres y quince de la tarde", cifras: ["18", "3", "15"] },
  { nombre: "dentro de un correo (real)", texto: "m punto rojas ochenta y cinco arroba gmail punto com", cifras: ["85"] },
  { nombre: "cifras con puntos de miles", texto: "Su RUT es 18.765.432-7", cifras: ["18765432", "7"] },
  { nombre: "cifras separadas por espacios (real)", texto: "El total de la boleta es 1 250 990 pesos.", cifras: ["1250990"] },
  { nombre: "RUT en cifras con millones y mil (real)", texto: "18 millones 765 mil 432 guion 7", cifras: ["18765432", "7"] },
  { nombre: "monto en cifras con mil", texto: "45 mil 990 pesos", cifras: ["45990"] },
  { nombre: "cifras con mil, sin resto", texto: "debe 45 mil pesos", cifras: ["45000"] },
  { nombre: "el articulo no es un numero", texto: "le doy un paso a la vez", cifras: [] },
  { nombre: "sin numeros", texto: "¿Me repite su RUT, por favor?", cifras: [] },
];

/** Ejemplos de leerCantidad. */
export const ejemplosDeCantidad: { texto: string; valor: number | null }[] = [
  { texto: "treinta y cinco mil", valor: 35000 },
  { texto: "un millón doscientos cincuenta mil novecientos noventa", valor: 1250990 },
  { texto: "dieciocho millones setecientos sesenta y cinco mil cuatrocientos treinta y dos", valor: 18765432 },
  { texto: "veintiuno", valor: 21 },
  { texto: "cien", valor: 100 },
  { texto: "ciento uno", valor: 101 },
  { texto: "quinientos mil", valor: 500000 },
  { texto: "cero", valor: 0 },
  { texto: "uno ocho siete", valor: null },
  { texto: "hola", valor: null },
];
