// Una entrada de ejemplo para las pruebas del juez. El agente es de una consulta dental: nada del pack.
import type { EntradaJuez } from "./tipos.ts";

export function entradaDeEjemplo(cambios: Partial<EntradaJuez> = {}): EntradaJuez {
  return {
    caso: "rut-ejemplo",
    configuracion: "ejemplo",
    repeticion: 1,
    prompt_del_agente:
      "Eres la recepcionista de una consulta dental. Pide el RUT del paciente y confírmalo repitiéndolo antes de seguir.",
    situacion: "El paciente llama para pedir hora y dicta su RUT cuando se lo piden.",
    turnos: [
      { turno: 0, cliente_dijo: null, transcrito: null, agente: "Consulta dental, buenas tardes. ¿Me dice su RUT?" },
      {
        turno: 1,
        cliente_dijo: "Dieciocho, setecientos sesenta y cinco, cuatrocientos treinta y dos, raya siete.",
        transcrito: "18.765.432-7",
        agente: "Anoto: uno, ocho, siete, seis, cinco, cuatro, tres, dos, guion, siete. ¿Está bien?",
      },
    ],
    herramientas: [],
    hechos: [
      { corrector: "rut", esperado: "18765432-7", extraido: "18765432-7", coincide: true, transcrito: "18.765.432-7", turno: 1, valido: true },
    ],
    cierre: "fin",
    ...cambios,
  };
}
