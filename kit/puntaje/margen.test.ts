import test from "node:test";
import assert from "node:assert/strict";
import { margen, avisoDeMargen } from "./margen.ts";
import { etiquetaDe } from "../contratos/resultados.ts";
import type { EstadoDeCaso } from "../contratos/resultados.ts";

const casos = Array.from({ length: 100 }, (_, i) => ({ frase: String(i), estado: (i < 37 ? "cumple" : "no-cumple") as EstadoDeCaso }));

test("bootstrap al 95% reproducible por frase, con extremos enteros", () => {
  const m = margen(casos, 37);
  assert.deepEqual(margen(casos, 37), m);
  assert.ok(Math.abs(m.desde - 28) <= 3);
  assert.ok(Math.abs(m.hasta - 47) <= 3);
  assert.ok(Number.isInteger(m.desde) && Number.isInteger(m.hasta));
  const tripletas = casos.map((c, i) => ({ ...c, frase: i < 84 ? String(Math.floor(i / 3)) : String(i) }));
  const agrupado = margen(tripletas, 37);
  assert.ok(agrupado.hasta - agrupado.desde > m.hasta - m.desde);
  assert.deepEqual(margen([{ frase: "a", estado: "cumple" }, { frase: "a", estado: "no-cumple" }], 50), { desde: 50, hasta: 50 });
  assert.deepEqual(margen([{ frase: "a", estado: "cumple" }, { frase: "b", estado: "sin-juzgar" }], 100), { desde: 100, hasta: 100 });
});

test("etiquetas y aviso de cortes inclusivos", () => {
  assert.deepEqual([90, 89, 75, 74, 50, 49].map(n => etiquetaDe(n).clave), ["listo", "casi", "casi", "demo", "demo", "reprobado"]);
  assert.deepEqual(avisoDeMargen({ desde: 68, hasta: 81 }), { cruza_corte: true, aviso: "Su margen, entre 68 y 81, cruza el corte de 75." });
  assert.deepEqual(avisoDeMargen({ desde: 75, hasta: 89 }), { cruza_corte: false, aviso: null });
  assert.equal(avisoDeMargen({ desde: 74, hasta: 75 }).cruza_corte, true);
  assert.deepEqual(avisoDeMargen(null), { cruza_corte: false, aviso: null });
});
