# Plantilla: el examen de tu agente

Copia esta carpeta, cámbiale el nombre y llénala. Con eso tu agente de voz rinde un examen escrito por ti: llamadas con audio grabado, un puntaje de 0 a 100 y, en cada llamada que falla, el momento donde falló.

Estado al 2026-12-06: la versión 0.1 evalúa solo agentes de ElevenLabs.

## Qué trae

| Archivo | Qué pones ahí |
|---|---|
| `prompt-del-agente.md` | El system prompt de tu agente, tal cual. |
| `pack.yaml` | Los momentos de tu flujo y cuántos casos tiene cada uno. |
| `casos/ejemplo-01.yaml` | Un caso de ejemplo. Lo copias una vez por cada llamada de prueba. |

## Los pasos

1. **Pega el system prompt de tu agente** en `prompt-del-agente.md`. Un juez lo lee junto con cada llamada y decide si tu agente cumplió. La respuesta correcta de cada caso tiene que poder sacarse de ese texto: si tu agente consulta el dato con una herramienta, el juez también ve lo que la herramienta devolvió.
2. **Anota los momentos de tu flujo** en `pack.yaml`: los pasos de una llamada tuya, como pedir el RUT, informar una deuda o agendar una hora.
3. **Escribe los casos**, uno por archivo, en `casos/`. Cada caso trae para qué llama el cliente (`situacion`) y lo que dice, escrito como se dice en voz alta: «treinta y cinco lucas», no «$35.000». No escribes la respuesta esperada.
4. **Si el cliente dicta un dato**, decláralo en `datos`. Ese dato lo revisa el código, no el juez:

   ```yaml
   datos:
     - corrector: rut        # rut, monto, fecha, hora, telefono, nombre o correo
       valor: "18765432-7"   # el dato correcto, en su forma normal
       turno: 1              # en qué turno del cliente se dicta
       valido: true          # false si es un dato imposible, que tu agente no debe aceptar
   ```

5. **Arma cada momento con la misma receta** del pack de Chile: cuatro frases, cada una con audio limpio, de teléfono y con ruido (`tipo: base` la limpia, `tipo: aguanta` las otras dos), más al menos un caso que tu agente no debe aceptar ni inventar (`tipo: no-debe-aceptar`).
6. **Deja los audios** en `audio/escritorio/`, `audio/telefono/` y `audio/ruido/`, con el mismo nombre en las tres. Son WAV de 16 kHz, 16 bits, mono. `herramientas/voces.ts` genera la voz y `herramientas/degradar.ts` saca las tres condiciones; también puedes grabar los tuyos.
7. **Corre el examen** con el comando del README de la raíz, apuntando a tu carpeta.

## Reglas que conviene respetar

- Todo inventado: sin RUT, nombres, teléfonos ni correos de personas reales.
- Un caso por cosa que quieres saber. Si una llamada falla, tiene que quedar claro qué falló.
- Los ejemplos completos están en `packs/cl-base/casos/`: 100 casos con este mismo formato.
- Un puntaje con casos propios lleva la etiqueta «pack propio»: sirve para comparar versiones de tu agente, no para compararlo con el de otro equipo.
