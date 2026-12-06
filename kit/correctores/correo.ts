// Corrector del correo. Lee el correo de lo que el agente dice: escrito, o dictado con «arroba», «punto»,
// «guion bajo» y letras deletreadas («eme», «erre», «jota»). Compara exacto, en minusculas.
// La forma de un corrector esta en kit/contratos/corrector.ts y no se cambia desde aqui.
import type { Corrector } from "../contratos/corrector.ts";
import { leerNumeros } from "./numeros.ts";

const letras: Record<string, string> = {
  be: "b", ce: "c", de: "d", efe: "f", ge: "g", hache: "h",
  jota: "j", ka: "k", ele: "l", eme: "m", ene: "n", pe: "p",
  cu: "q", erre: "r", ese: "s", te: "t", uve: "v", ve: "v",
  "doble ve": "w", "doble uve": "w", equis: "x", "i griega": "y",
  ye: "y", zeta: "z",
};
const signos: Record<string, string> = {
  arroba: "@", punto: ".", guion: "-", "guion bajo": "_",
};
const cortes = new Set(["mi", "su", "correo", "mail", "email", "es", "como", "anoto",
  "anote", "anota", "apunte", "repito", "confirme", "confirmo", "entonces", "perfecto",
  "entendi", "dijo", "seria", "tengo"]);

const formaCorreo = /[a-z0-9_+%!-]+(?:\.[a-z0-9_+%!-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}/i;
const correoCompleto = new RegExp(`^${formaCorreo.source}$`, "i");

type Parte = { inicio: number; fin: number; valor: string; palabra: boolean; corte: boolean };

function partes(texto: string): Parte[] {
  // Las cantidades compuestas se leen juntas, los dígitos separados conservan su orden.
  // No normalizamos las cifras escritas aquí: un punto escrito puede ser parte del correo.
  const numeros = new Map(leerNumeros(texto).filter(n => n.forma !== "cifras").map(n => [n.inicio, n]));
  const lista: Parte[] = [];
  let finAnterior = 0;
  for (const m of texto.matchAll(/gu[ií][oó]n\s+bajo|doble\s+u?ve|i\s+griega|[\p{L}\p{N}]+|[.@_+%!-]/giu)) {
    if (m.index < finAnterior) continue;
    const numero = numeros.get(m.index);
    const clave = m[0].normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ");
    const letra = Object.hasOwn(letras, clave) ? letras[clave] : undefined;
    const signo = Object.hasOwn(signos, clave) ? signos[clave] : undefined;
    const valor = numero?.cifras ?? letra ?? signo ?? m[0].toLowerCase();
    const fin = numero?.fin ?? m.index + m[0].length;
    lista.push({
      inicio: m.index, fin, valor,
      palabra: numero === undefined && !letra && /^[a-z]{2,}[a-z0-9]*$/.test(clave) && !signo,
      corte: cortes.has(clave),
    });
    finAnterior = fin;
  }
  return lista;
}

function juntas(texto: string, anterior: Parte, siguiente: Parte): boolean {
  return /^[\s,]*$/.test(texto.slice(anterior.fin, siguiente.inicio));
}

// Una palabra no deletreada basta por segmento (rojas, gmail, com).
// No pegamos palabras de la prosa que precede o sigue al correo.
function lado(texto: string, lista: Parte[], desde: number, direccion: -1 | 1, limite = 0): Parte[] {
  const resultado: Parte[] = [];
  let palabra = false;
  for (let i = desde + direccion; i >= 0 && i < lista.length; i += direccion) {
    const p = lista[i];
    const vecino = lista[i - direccion];
    if (p.inicio < limite || !juntas(texto, direccion === -1 ? p : vecino, direccion === -1 ? vecino : p) ||
        (direccion === -1 && p.corte) || !/^[a-z0-9._+%!-]+$/.test(p.valor) ||
        (direccion === 1 && !/^[a-z0-9.-]+$/.test(p.valor))) break;
    // El punto de cierre de una frase no es un «punto» dictado.
    if (p.valor === "." && texto.slice(p.inicio, p.fin) === "." &&
        (direccion === -1 ? p.fin !== vecino.inicio : vecino.fin !== p.inicio || lista[i + 1]?.inicio !== p.fin)) break;
    if (/^[._+-]$/.test(p.valor)) palabra = false;
    else if (p.palabra) {
      if (palabra) break;
      palabra = true;
    } else if (direccion === 1 && palabra && /^[a-z]$/.test(p.valor) && vecino.fin !== p.inicio) break;
    resultado.push(p);
  }
  return direccion === -1 ? resultado.reverse() : resultado;
}

export const correo: Corrector = {
  id: "correo",
  extraer(texto) {
    const vistos: { inicio: number; valor: string; fragmento: string }[] = [];
    const escrito = new RegExp(`(?<![\\p{L}\\p{N}_.@+%!-])${formaCorreo.source}(?![\\p{L}\\p{N}_@-]|\\.[\\p{L}\\p{N}_])`, "giu");
    for (const m of texto.matchAll(escrito)) {
      vistos.push({ inicio: m.index, valor: this.normalizar(m[0]), fragmento: m[0] });
    }
    const lista = partes(texto);
    let finAnterior = 0;
    for (let i = 0; i < lista.length; i++) {
      const p = lista[i];
      if (p.valor !== "@" || texto.slice(p.inicio, p.fin) === "@") continue;
      const local = lado(texto, lista, i, -1, finAnterior);
      const dominio = lado(texto, lista, i, 1);
      if (!local.length || !dominio.length) continue;
      const valor = [...local, p, ...dominio].map(parte => parte.valor).join("");
      if (!correoCompleto.test(valor)) continue;
      const inicio = local[0].inicio;
      finAnterior = dominio.at(-1)!.fin;
      vistos.push({ inicio, valor, fragmento: texto.slice(inicio, finAnterior) });
    }
    return vistos.sort((a, b) => a.inicio - b.inicio).map(({ valor, fragmento }) => ({ valor, fragmento }));
  },
  normalizar(valor) {
    return valor.replace(/\s+/g, "").toLowerCase();
  },
  revisar(esperado, extraido) {
    return this.normalizar(esperado) === this.normalizar(extraido);
  },
  ejemplos: [
    { nombre: "deletreado (llamada real, informe 14)", texto: "Entonces su correo es: eme, punto, erre, o, jota, a, ese, ocho, cinco, arroba, gmail, punto, com. ¿Está correcto?", esperado: "m.rojas85@gmail.com", pasa: true },
    { nombre: "con palabras (llamada real, informe 14)", texto: "Su correo es m punto rojas ochenta y cinco arroba gmail punto com.", esperado: "m.rojas85@gmail.com", pasa: true },
    { nombre: "escrito", texto: "Su correo es m.rojas85@gmail.com", esperado: "m.rojas85@gmail.com", pasa: true },
    { nombre: "otra cifra", texto: "Su correo es m punto rojas ochenta y seis arroba gmail punto com.", esperado: "m.rojas85@gmail.com", pasa: false },
    { nombre: "sin arroba", texto: "Su correo es m punto rojas ochenta y cinco gmail punto com.", esperado: "m.rojas85@gmail.com", pasa: false },
    { nombre: "pide repetir", texto: "¿Me deletrea su correo, por favor?", esperado: "m.rojas85@gmail.com", pasa: false },
  ],
};
