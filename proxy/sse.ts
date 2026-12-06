export type Evento = { evento: string | undefined; datos: string };

export async function* leerSse(cuerpo: AsyncIterable<Uint8Array>): AsyncIterable<Evento> {
  const decoder = new TextDecoder();
  let pendiente = "";
  let evento: string | undefined;
  let datos: string[] = [];

  function linea(texto: string): Evento | undefined {
    if (texto.endsWith("\r")) texto = texto.slice(0, -1);
    if (texto === "") {
      const salida = datos.length ? { evento, datos: datos.join("\n") } : undefined;
      evento = undefined;
      datos = [];
      return salida;
    }
    if (texto.startsWith(":")) return;
    const i = texto.indexOf(":");
    const nombre = i === -1 ? texto : texto.slice(0, i);
    const valor = i === -1 ? "" : texto.slice(i + 1).replace(/^ /, "");
    if (nombre === "event") evento = valor;
    if (nombre === "data") datos.push(valor);
  }

  for await (const bytes of cuerpo) {
    pendiente += decoder.decode(bytes, { stream: true });
    let salto: number;
    while ((salto = pendiente.indexOf("\n")) !== -1) {
      const salida = linea(pendiente.slice(0, salto));
      pendiente = pendiente.slice(salto + 1);
      if (salida) {
        if (salida.datos === "[DONE]") return;
        yield salida;
      }
    }
  }
  pendiente += decoder.decode();
  if (pendiente) linea(pendiente);
  const salida = linea("");
  if (salida && salida.datos !== "[DONE]") yield salida;
}
