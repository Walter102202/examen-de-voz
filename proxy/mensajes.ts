export const INICIO = "(comienza la llamada)";
export const SILENCIO = "(el cliente no dice nada)";

export type PedidoComun = {
  modelo: string;
  sistema: string;
  mensajes: { rol: "user" | "assistant"; texto: string }[];
  maxTokens: number;
  temperatura: number | undefined;
  porPartes: boolean;
  descartados: number;
};

export function textoDePartes(contenido: unknown): string {
  if (typeof contenido === "string") return contenido;
  if (!Array.isArray(contenido)) return "";
  return contenido.filter(p => p?.type === "text" && typeof p.text === "string")
    .map(p => p.text).join("");
}

export function normalizar(p: any): PedidoComun {
  if (!p || typeof p.model !== "string" || !Array.isArray(p.messages)) {
    throw new Error("pedido invalido");
  }
  const sistema: string[] = [];
  const mensajes: PedidoComun["mensajes"] = [];
  let descartados = Array.isArray(p.tools) ? p.tools.length : 0;
  for (const m of p.messages) {
    const texto = textoDePartes(m?.content);
    if (m?.role === "system" && texto.trim()) {
      sistema.push(texto);
    } else if ((m?.role === "user" || m?.role === "assistant") && texto.trim()) {
      const ultimo = mensajes.at(-1);
      if (ultimo?.rol === m.role) ultimo.texto += "\n" + texto;
      else mensajes.push({ rol: m.role, texto });
    } else {
      descartados++;
    }
  }
  if (mensajes[0]?.rol !== "user") mensajes.unshift({ rol: "user", texto: INICIO });
  if (mensajes.at(-1)?.rol === "assistant") mensajes.push({ rol: "user", texto: SILENCIO });
  return {
    modelo: p.model, sistema: sistema.join("\n\n"), mensajes,
    maxTokens: Number.isInteger(p.max_tokens) && p.max_tokens > 0 ? p.max_tokens : 1024,
    temperatura: typeof p.temperature === "number" && Number.isFinite(p.temperature) ? p.temperature : undefined,
    porPartes: p.stream === true, descartados,
  };
}
