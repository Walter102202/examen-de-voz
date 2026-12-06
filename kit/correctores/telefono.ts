// Corrector del telefono. Lee el numero de lo que el agente dice: en cifras, digito a digito o de a pares.
// Devuelve tambien como venia agrupado (agrupacion), porque un telefono dictado de a pares pasa solo si
// el agente lo repite con la misma agrupacion: eso lo decide quien arma el veredicto, no este corrector.
// La forma de un corrector esta en kit/contratos/corrector.ts y no se cambia desde aqui.
import type { Corrector, Extraido } from "../contratos/corrector.ts";
import { leerNumeros } from "./numeros.ts";

function quitarPrefijo(grupos: string[], explicito: boolean): string[] {
  const valor = grupos.join("");
  if (!valor.startsWith("569") || !(explicito || grupos[0] === "56" || valor.length === 11)) return grupos;
  let faltan = 2;
  return grupos.map(grupo => {
    const quitar = Math.min(faltan, grupo.length);
    faltan -= quitar;
    return grupo.slice(quitar);
  }).filter(Boolean);
}

export const telefono: Corrector = {
  id: "telefono",
  extraer(texto) {
    const numeros = leerNumeros(texto);
    const datos: Extraido[] = [];
    for (let i = 0; i < numeros.length;) {
      const primero = numeros[i];
      let grupos: string[] = [];
      let ultimo = i;
      while (ultimo < numeros.length) {
        const actual = numeros[ultimo];
        const anterior = numeros[ultimo - 1];
        const entre = ultimo === i ? "" : texto.slice(anterior.fin, actual.inicio);
        if (ultimo !== i && !/^[\s,]+$/.test(entre)) break;
        if (actual.forma === "cifras") {
          grupos.push(...actual.fragmento.split(/[.\s]+/));
        } else if (ultimo !== i && actual.forma === "digito" && anterior.forma === "digito" && /^\s+$/.test(entre)) {
          grupos[grupos.length - 1] += actual.cifras;
        } else {
          grupos.push(actual.cifras);
        }
        ultimo++;
      }
      const prefijo = /(?:\+|\bm[aá]s)[\s,]*$/i.exec(texto.slice(0, primero.inicio));
      grupos = quitarPrefijo(grupos, prefijo !== null);
      const valor = grupos.join("");
      if (/^(?:9\d{8}|\d{8}|\d{10})$/.test(valor)) {
        const inicio = prefijo ? prefijo.index : primero.inicio;
        datos.push({ valor, agrupacion: grupos.join(" "), fragmento: texto.slice(inicio, numeros[ultimo - 1].fin) });
      }
      i = ultimo;
    }
    return datos;
  },
  normalizar(valor) {
    const texto = valor.trim();
    const grupos = texto.replace(/^\+/, "").split(/[^\d]+/).filter(Boolean);
    return quitarPrefijo(grupos, texto.startsWith("+")).join("");
  },
  revisar(esperado, extraido) {
    return this.normalizar(esperado) === this.normalizar(extraido);
  },
  ejemplos: [
    { nombre: "digito a digito (llamada real, informe 14)", texto: "Entendido, su celular es nueve, seis, uno, dos, tres, cuatro, cinco, seis, siete. ¿Está correcto?", esperado: "961234567", pasa: true },
    { nombre: "en cifras con espacios", texto: "Su número es el 9 6123 4567", esperado: "961234567", pasa: true },
    { nombre: "de a pares", texto: "Su número es nueve, ochenta y siete, sesenta y cinco, cuarenta y tres, veintiuno.", esperado: "987654321", pasa: true },
    { nombre: "sobra un digito (llamada real, informe 14)", texto: "Entiendo, usted me dictó el número nueve, tres, ocho, siete, seis, cinco, cuatro, tres, dos, uno. ¿Está correcto?", esperado: "987654321", pasa: false },
    { nombre: "un digito cambiado", texto: "Su número es nueve, seis, uno, dos, tres, cuatro, cinco, seis, ocho.", esperado: "961234567", pasa: false },
    { nombre: "pide repetir", texto: "¿Me puede repetir su número de teléfono?", esperado: "961234567", pasa: false },
    { nombre: "de a tres", texto: "Anoto: nueve ocho siete, seis cinco cuatro, tres dos uno.", esperado: "987654321", pasa: true },
    { nombre: "de a uno", texto: "nueve, ocho, siete, seis, cinco, cuatro, tres, dos, uno", esperado: "987654321", pasa: true },
    { nombre: "con código de Chile", texto: "Más cincuenta y seis, nueve, ochenta y siete, sesenta y cinco, cuarenta y tres, veintiuno.", esperado: "987654321", pasa: true },
    { nombre: "falta un dígito", texto: "nueve, ocho, siete, seis, cinco, cuatro, tres, dos", esperado: "987654321", pasa: false },
  ],
};
