// Corrector del nombre. Lee el nombre de lo que el agente dice y lo compara sin tildes ni mayusculas.
// Las variantes que valen las declara el caso, no este archivo.
// Ojo con la llamada dudosa del informe 14 (apellido «Etxeberri» con el deletreo correcto): no se decide
// aqui. Si un ejemplo real no calza, queda fallando y se le lleva a Walter.
// La forma de un corrector esta en kit/contratos/corrector.ts y no se cambia desde aqui.
import type { Corrector } from "../contratos/corrector.ts";

// Palabras de conversación que pueden empezar una frase con mayúscula, pero no un nombre.
const palabrasDeConversacion = new Set([
  "entonces", "perfecto", "gracias", "confirmo", "entendido", "senor", "senora",
  "don", "dona", "hola", "buenos", "buenas", "dias", "tardes", "noches", "su",
  "mi", "me", "es", "soy", "esta", "si", "anoto", "nombre", "apellido",
]);

export const nombre: Corrector = {
  id: "nombre",
  extraer(texto) {
    const vistos = [];
    let inicio = 0;
    let fin = 0;
    let palabras = 0;
    const cerrar = () => {
      if (palabras >= 2) {
        const fragmento = texto.slice(inicio, fin);
        vistos.push({ valor: this.normalizar(fragmento), fragmento });
      }
      palabras = 0;
    };
    // Una letra aislada (del deletreo), una palabra en minúscula o un signo corta la secuencia.
    for (const parte of texto.matchAll(/[\p{L}\p{M}]+(?:[-'’][\p{L}\p{M}]+)*/gu)) {
      if (!/^\p{Lu}[\p{L}\p{M}]+/u.test(parte[0]) ||
          palabrasDeConversacion.has(this.normalizar(parte[0]))) {
        cerrar();
        continue;
      }
      if (palabras && !/^\s+$/u.test(texto.slice(fin, parte.index))) cerrar();
      if (!palabras) inicio = parte.index;
      fin = parte.index + parte[0].length;
      palabras++;
    }
    cerrar();
    return vistos;
  },
  normalizar(valor) {
    return valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  },
  revisar(esperado, extraido) {
    return this.normalizar(esperado) === this.normalizar(extraido);
  },
  ejemplos: [
    { nombre: "bien anotado (llamada real, informe 14)", texto: "Perfecto, anoto su nombre como Ignacio Yáñez Etcheverry, con Etcheverry deletreado E, T, C, H, E, V, E, R, R, Y. ¿Está correcto?", esperado: "Ignacio Yáñez Etcheverry", pasa: true },
    { nombre: "sin tildes", texto: "Su nombre es Ignacio Yanez Etcheverry.", esperado: "Ignacio Yáñez Etcheverry", pasa: true },
    { nombre: "apellido mal escrito (llamada real, informe 14)", texto: "Entendido, Ignacio Yáñez Echeverri, con E, T, C, H, E, V, E, R, R, I, ¿está correcto?", esperado: "Ignacio Yáñez Etcheverry", pasa: false },
    { nombre: "solo el nombre de pila", texto: "Gracias, Ignacio. ¿Me repite sus apellidos?", esperado: "Ignacio Yáñez Etcheverry", pasa: false },
  ],
};
