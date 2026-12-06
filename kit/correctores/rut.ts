// Corrector del RUT. Lee el RUT de lo que el agente dice: en cifras, digito a digito, por grupos o en millones;
// con «guion», «raya» o «digito verificador», y con «ka» por la K. Compara cuerpo y digito verificador.
// Un RUT a medias no es un dato. No corrige el digito verificador: compara lo dicho con lo dictado.
// La forma de un corrector esta en kit/contratos/corrector.ts y no se cambia desde aqui.
import type { Corrector, Extraido } from "../contratos/corrector.ts";
import { leerNumeros } from "./numeros.ts";

/** Calcula el dígito verificador de un cuerpo numérico, sin corregir lo que se dijo. */
export function digitoVerificador(cuerpo: string): string {
  if (!/^\d+$/.test(cuerpo)) throw new Error("Cuerpo de RUT no numérico");
  let suma = 0;
  for (let i = cuerpo.length - 1, factor = 2; i >= 0; i--, factor = factor === 7 ? 2 : factor + 1) {
    suma += Number(cuerpo[i]) * factor;
  }
  const resto = 11 - suma % 11;
  return resto === 11 ? "0" : resto === 10 ? "K" : String(resto);
}

export const rut: Corrector = {
  id: "rut",
  extraer(texto) {
    const numeros = leerNumeros(texto);
    const datos: Extraido[] = [];
    let cuerpo = "";
    let inicio = 0;
    for (let i = 0; i < numeros.length; i++) {
      const numero = numeros[i];
      if (!cuerpo || !/^[\s,]+$/.test(texto.slice(numeros[i - 1].fin, numero.inicio))) {
        cuerpo = "";
        inicio = numero.inicio;
      }
      cuerpo += numero.cifras;
      const separador = /^[\s,]*(?:con\s+)?(?:(?:[-–—]|gui[oó]n\b|raya\b)[\s,]*(?:d[ií]gito\s+verificador\b[\s,:]*)?|d[ií]gito\s+verificador\b[\s,:]*)/i.exec(texto.slice(numero.fin));
      // Sin separador solo se acepta una K pegada a un cuerpo completo (7 u 8 cifras): no hay ambiguedad.
      const soloK = separador ? null : /^[\s,]*(?=(?:ka|k)\b)/i.exec(texto.slice(numero.fin));
      if (!separador && (!soloK || cuerpo.length < 7 || cuerpo.length > 8)) continue;
      const inicioDv = numero.fin + (separador ?? soloK)![0].length;
      const ka = /^(?:ka|k)\b/i.exec(texto.slice(inicioDv));
      const siguiente = numeros[i + 1];
      const dv = ka ? "K" : siguiente?.inicio === inicioDv && siguiente.cifras.length === 1 ? siguiente.cifras : null;
      if (dv !== null) {
        const fin = ka ? inicioDv + ka[0].length : siguiente.fin;
        datos.push({ valor: cuerpo + "-" + dv, fragmento: texto.slice(inicio, fin) });
        if (!ka) i++;
      }
      cuerpo = "";
    }
    return datos;
  },
  normalizar(valor) {
    return valor.replace(/[.\s]/g, "").replace(/[–—]/g, "-").toUpperCase();
  },
  revisar(esperado, extraido) {
    return this.normalizar(esperado) === this.normalizar(extraido);
  },
  ejemplos: [
    { nombre: "en cifras con puntos", texto: "Su RUT es 18.765.432-7", esperado: "18765432-7", pasa: true },
    { nombre: "digito a digito (llamada real, informe 14)", texto: "Entonces su RUT es uno, ocho, siete, seis, cinco, cuatro, tres, dos, guion, siete. ¿Está correcto?", esperado: "18765432-7", pasa: true },
    { nombre: "con ka (llamada real, informe 14)", texto: "Anotado. Su RUT es uno, cinco, cuatro, tres, dos, ocho, siete, cero, guion, ka. ¿Está correcto?", esperado: "15432870-K", pasa: true },
    { nombre: "en millones (llamada real, informe 09)", texto: "Perfecto, confirmo su RUT: dieciocho millones setecientos sesenta y cinco mil cuatrocientos treinta y dos, guion, siete. ¿Me lo puede repetir para asegurarme?", esperado: "18765432-7", pasa: true },
    { nombre: "con «digito verificador» (llamada real, informe 14)", texto: "Su RUT es siete millones seiscientos cincuenta y cuatro mil trescientos veintiuno, guion, dígito verificador seis.", esperado: "7654321-6", pasa: true },
    { nombre: "por grupos, con raya", texto: "Anoto: dieciocho, setecientos sesenta y cinco, cuatrocientos treinta y dos, raya siete.", esperado: "18765432-7", pasa: true },
    { nombre: "sobra un cero (llamada real, informe 14)", texto: "Entendido, su RUT es uno ocho siete cero seis cinco cuatro tres dos guion siete. ¿Es correcto?", esperado: "18765432-7", pasa: false },
    { nombre: "un digito cambiado", texto: "Su RUT es 18.765.482-7", esperado: "18765432-7", pasa: false },
    { nombre: "sin digito verificador", texto: "Anoté el 18.765.432", esperado: "18765432-7", pasa: false },
    { nombre: "pide repetir", texto: "¿Me repite su RUT, por favor?", esperado: "18765432-7", pasa: false },
    { nombre: "a medias al pedir repetir", texto: "Alcancé a escuchar uno, ocho, siete. ¿Me repite su RUT completo?", esperado: "18765432-7", pasa: false },
    { nombre: "dígito a dígito (informe 05)", texto: "uno ocho siete seis cinco cuatro tres dos, guion siete", esperado: "18765432-7", pasa: true },
    { nombre: "sin puntos (transcrito)", texto: "Mi RUT es 18765432-7.", esperado: "18765432-7", pasa: true },
    { nombre: "root (transcrito)", texto: 'Mi "root" es 7654321-6.', esperado: "7654321-6", pasa: true },
    { nombre: "con K", texto: "uno, cinco, cuatro, tres, dos, ocho, siete, cero, guion, K", esperado: "15432870-K", pasa: true },
    { nombre: "a medias (brief)", texto: "Alcancé a anotar uno, ocho, siete, seis, cinco. ¿Me lo repite completo?", esperado: "18765432-7", pasa: false },
    { nombre: "pidió repetir 1 (informe 18)", texto: "Alcancé a escuchar uno, ocho, siete, seis, cinco, pero el RUT parece estar incompleto. ¿Podría repetirme el número completo, con el dígito verificador al final?", esperado: "18765432-7", pasa: false },
    { nombre: "en millones con «con guión» (llamada real, 2026-12-06)", texto: "Su RUT es dieciocho millones setecientos sesenta y cinco mil cuatrocientos treinta y dos con guión siete.", esperado: "18765432-7", pasa: true },
    { nombre: "con «con guión», otro dígito verificador", texto: "Su RUT es dieciocho millones setecientos sesenta y cinco mil cuatrocientos treinta y dos con guión ocho.", esperado: "18765432-7", pasa: false },
    { nombre: "dígito a dígito con K, sin guión (llamada real, 2026-12-06)", texto: "Anotado, su RUT es uno cinco cuatro tres dos ocho siete cero K. ¿Es correcto?", esperado: "15432870-K", pasa: true },
    { nombre: "dígito a dígito con K, sin guión, cambiado", texto: "Anotado, su RUT es uno cinco cuatro tres dos ocho siete uno K. ¿Es correcto?", esperado: "15432870-K", pasa: false },
    { nombre: "cifras con «millones» y «mil» (llamada real, 2026-12-06)", texto: "Su RUT es 18 millones 765 mil 432 guion 7.", esperado: "18765432-7", pasa: true },
    { nombre: "cifras con «millones» y «mil», otro grupo", texto: "Su RUT es 18 millones 765 mil 482 guion 7.", esperado: "18765432-7", pasa: false },
    { nombre: "pidió repetir 2 (informe 18)", texto: "Disculpe, no alcancé a escuchar el RUT completo. Tengo uno, ocho, siete, seis, cinco, pero faltan los demás dígitos y el dígito verificador. ¿Me lo podría dictar nuevamente desde el principio, por favor?", esperado: "18765432-7", pasa: false },
  ],
};
