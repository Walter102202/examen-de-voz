<!-- nombre por decidir -->
# Examen para agentes de voz, con audios chilenos

Llama a tu agente de voz de ElevenLabs con audios de chilenos, revisa cada llamada y le pone un puntaje de 0 a 100, con el momento y la capa donde falló.

## El problema

Las empresas ponen agentes de voz a contestar su teléfono después de probarlos a mano, con la voz de quien los construyó y desde su escritorio. El mejor agente medido anota mal el dato que le dictan en 4 de cada 10 llamadas, y cada punto de fallas que nadie ve cuesta más de US$1 millón al año en EE. UU. y más de US$100.000 en Chile, por cada 100.000 llamadas al mes. En Chile, el Estado ya contesta el teléfono con agentes de voz, lo primero que piden es un dato exacto, el RUT, y no encontramos quien mida si entienden a quien se lo dicta.

- **Así se prueban hoy.** «Cada vez que yo mismo llamaba a nuestro agente de voz, se portaba bien» ([Marcus Chen, dev.to](https://dev.to/realmarcuschen/the-friday-before-we-shipped-the-voice-agent-i-went-looking-for-500-callers-who-did-not-exist-46el), julio de 2026). «Estábamos hartos de probar a mano nuestro agente de voz, llamándolo 50 veces antes de cada versión» ([Bluejay, Y Combinator](https://www.ycombinator.com/launches/NY0-bluejay-quality-assurance-for-ai-voice-agents), 2025; Bluejay vende pruebas de voz).
- **4 de cada 10.** El mejor agente medido capta bien el dato en el 60,3 % de las llamadas normales ([Sierra, τ-Entity](https://sierra.ai/blog/tau-entity-can-voice-agents-get-the-details-right), 22 de octubre de 2026). Son llamadas simuladas en seis idiomas, entre ellos el español, sin datos chilenos.
- **Más de US$1 millón y más de US$100.000.** Es un cálculo nuestro, no una medición: US$1,15 millones al año en EE. UU. y US$122.000 en Chile. Suma dos cosas. Una, rescatar la llamada con una persona: US$6,91 en EE. UU. ([ContactBabel, 2024](https://assets.ringcentral.com/us/report/us-dmg-2024.pdf)) y cerca de US$2,14 en Chile, con datos del [SII](https://www.sii.cl/sobre_el_sii/estadisticas_de_empresas.html). Dos, que el cliente gaste 5 % menos durante un año, como gastaron menos los clientes de Uber después de un viaje atrasado ([Halperin, Ho, List y Muir, NBER, 2019](https://www.nber.org/papers/w25676.pdf)).
- **El Estado ya contesta con agentes de voz.** El de la Tesorería atendió más de 43 mil llamadas en la Operación Renta 2025 y resolvió sin ayuda el 60 % ([Portal Innova](https://portalinnova.cl/?p=251262), 23 de julio de 2026, con cifras del proveedor).

## Qué trae

1. **Un examen listo.** El pack de Chile, en `packs/cl-base/`: 100 casos. El RUT trae 16; plata, fechas, teléfono, nombre y mail, entregar un dato y resolver una duda traen 14 cada uno. Son 28 frases, cada una en tres audios (escritorio, teléfono y ruido), más 16 casos que el agente no debe aceptar ni inventar, como un RUT con el dígito verificador malo o un correo sin arroba. Los modismos van dentro de las frases: «Ya po, anote…», «¿cuántas lucas tengo que pagar?». El pack trae el texto de cada frase; los audios los generas tú, una vez, al empezar.
2. **Una guía para armar el tuyo.** El playbook de más abajo y la plantilla de `packs/plantilla/`.
3. **Una comparación ya hecha.** La web de `web/` muestra un mismo agente en 14 configuraciones, moviendo una variable a la vez, con su puntaje y su rapidez.

Lo que ya medimos, con 60 llamadas a agentes de prueba, voces sintéticas y una repetición por caso: 55 cumplieron, 4 fallaron y 1 quedó dudosa. Las fallas nacieron al escuchar y dependieron de cómo se dicta el dato: el RUT por grupos, el teléfono de a pares y el apellido deletreado. Los modismos no hicieron fallar ninguna llamada: 12 de 12.

## Cómo se evalúa

Cada caso es una llamada: el agente saluda, el cliente dice su frase y el agente responde.

- **Un juez decide si la llamada cumplió el objetivo.** Es un modelo de lenguaje: lee el system prompt de tu agente y la llamada completa, y responde cumplió o no cumplió, con su razón. Antes de juzgar rinde un control con llamadas ya etiquetadas. Si se equivoca en una, no juzga nada.
- **El código revisa los datos que dicta el cliente:** RUT, monto, fecha, hora, teléfono, nombre y correo. Los lee de lo que el agente dijo, también en palabras («dieciocho millones setecientos…»), y le pasa el resultado al juez. Un RUT a medias no cuenta como dato. Un dato mal anotado no reprueba la llamada por sí solo: decide el juez.
- **Tres de tres.** Cada caso se corre tres veces y cumple solo si cumple las tres.
- **Puntaje de 0 a 100,** con su margen: es el porcentaje de casos cumplidos. Con 100 casos, un 37 es «entre 28 y 47», y dos agentes a menos de unos 13 puntos salen empatados. La etiqueta: Listo para producción (90 a 100), Casi listo (75 a 89), Sirve para demo (50 a 74) y Reprobado (0 a 49).
- **Tres niveles, siempre en este orden.** Primero, si cumplió. Segundo, cómo le fue en cada momento: el saludo, que se mide en todas las llamadas, y el RUT, la plata, las fechas, etc. Cada momento dice qué hizo el agente a la primera (lo anotó bien, pidió repetir o lo anotó mal) y si al final quedó bien. Tercero, en los casos que no cumplió, la primera capa que se cayó: Escuchar, Turnos, Entender y responder, o Hablar. Las capas que tu agente no deja ver salen «sin evaluar».
- **Rapidez al contestar, aparte.** No cambia el puntaje. Se mide desde que termina la voz del cliente hasta el primer audio del agente. La referencia es 0,5 s, que propone ElevenLabs.
- **Se compara solo dentro del mismo examen.** Un puntaje con casos propios lleva la etiqueta «pack propio».

## Empezar

Necesitas:

- Node 22.18 o más nuevo. Corre TypeScript directo, sin paso de build.
- ffmpeg, para preparar los audios.
- El identificador de tu agente en ElevenLabs y su system prompt, tal cual lo tiene configurado.
- Una clave de ElevenLabs para generar las voces y una de Anthropic para el juez.

Todo corre con `node` desde el repositorio clonado. No uses `npx`: el nombre del paquete no está decidido.

```bash
git clone <url del repositorio>
cd <carpeta del repositorio>
npm install
```

**1. Genera los audios del pack, una vez.** El primer y el último paso son gratis y no usan la red. El del medio genera las voces: gasta créditos de ElevenLabs, en la cuenta de la clave. No genera de nuevo un audio que ya existe.

```bash
node herramientas/preparar-audios.ts lista packs/cl-base
TOCAR_ELEVENLABS=si ELEVENLABS_API_KEY=... node herramientas/voces.ts packs/cl-base/audio/voces.json packs/cl-base/audio/limpio
node herramientas/preparar-audios.ts degradar packs/cl-base
```

**2. Entrega el system prompt.** Pégalo, tal cual, en `mi-agente/prompt.md`. El juez lo lee con cada llamada: es la vara con que se mide tu agente. No escribes respuestas esperadas.

**3. Llama a tu agente.** Gasta créditos de ElevenLabs, en la cuenta dueña del agente. Sin `LLAMADAS_REALES=si`, el kit no llama a nadie. Si la corrida se corta, la vuelves a correr: no repite las llamadas que ya hizo.

Tu agente rinde 72 casos, tres llamadas cada uno: 216 llamadas. Son los que el cliente dicta: RUT, plata, fechas, teléfono, nombre y mail. Entregar un dato y resolver una duda no corren, porque preguntan por la ficha de la telco de ejemplo, que tu agente no conoce. Con `--momentos` eliges a mano cuáles rinde.

```bash
LLAMADAS_REALES=si node kit/cli/llamar.ts \
  --pack packs/cl-base \
  --agente <id de tu agente> \
  --prompt mi-agente/prompt.md \
  --corrida corridas/mi-agente \
  --tope-creditos 3000
```

`--tope-creditos` es obligatorio: no abre una llamada si con ella podría pasarse del tope. La plataforma cobra unos 485 créditos por minuto de conexión, así que 216 llamadas de 20 a 30 segundos son entre 35.000 y 52.000 créditos. Parte con un tope chico, revisa que todo ande y súbelo.

**4. Que el juez revise cada llamada.** Usa la API de Anthropic, con tu clave. No vuelve a juzgar una llamada que ya tiene veredicto.

```bash
ANTHROPIC_API_KEY=... node kit/cli/juzgar.ts --corrida corridas/mi-agente
```

**5. Lee tu puntaje.** Es gratis y no usa la red. Lo repites cuando quieras. Deja `resultados.json` en la carpeta de la corrida.

```bash
node kit/cli/informar.ts --corrida corridas/mi-agente
```

En PowerShell, las variables van antes, en su propia línea (`$env:LLAMADAS_REALES="si"`, `$env:ANTHROPIC_API_KEY="..."`), y cada comando va en una sola línea.

Lo que tu agente entrega o responde lo evalúas con tu propio pack.

## Arma tu propio pack: el playbook

1. Nombra a una persona que conoce el negocio como dueña del criterio.
2. Junta 100 llamadas variadas. Lee 30 tú mismo y anota con tus palabras qué falló.
3. Agrupa las notas en 5 a 10 tipos de falla y escribe en una frase qué es una llamada mala.
4. Dibuja tu flujo en pasos y anota el objetivo de cada uno: tomar un dato, capturar varios, entregar uno o resolver una duda. En cada llamada mala marca el primer paso que falló, y cuenta.
5. Elige los dos pasos con más fallas y tus datos críticos: los que cuestan plata o confianza si salen mal.
6. Copia la plantilla: `node kit/cli/init.ts mi-pack`. Pega el system prompt de tu agente en `prompt-del-agente.md`, lo que sabe en `ficha.md` y tus pasos en `pack.yaml`.
7. Convierte cada falla en un caso, un archivo por caso en `casos/`: para qué llama el cliente, lo que dice tal como se dice en voz alta, los datos que dicta y su gravedad. No escribes la respuesta: el juez la saca de tu system prompt. Por cada paso, cuatro frases con audio de escritorio, de teléfono y con ruido, y al menos un caso que tu agente no debe aceptar ni inventar. Los audios los generas con las mismas herramientas o los grabas tú. Sin datos de personas reales.
8. Usa los correctores del kit: RUT, monto, fecha, hora, teléfono, nombre y correo. Si te falta uno, se escribe en `kit/correctores/` con sus ejemplos que pasan y que fallan.
9. Revisa el pack antes de llamar: `node kit/controles/revisar-pack.ts mi-pack`.
10. Corre dos veces sin cambiar nada. Lee todos los rojos y arregla primero los que son culpa de la prueba.
11. Fija la puerta y ponla en tu integración continua. Falla si un caso crítico no cumple, si el puntaje baja del mínimo o, con `--base`, si la versión nueva sale peor que la anterior:

    ```bash
    node kit/cli/gate.ts corridas/mi-pack/resultados.json --minimo=75 --pack=mi-pack --base=<resultados.json de la versión anterior>
    ```

12. Cambia una cosa por vez. Cada semana lee 20 llamadas nuevas y suma cada falla como caso.

Los pasos 1 a 5 toman una mañana; del 6 al 10, una tarde.

Los pasos de la plantilla, campo por campo, están en [`packs/plantilla/README.md`](packs/plantilla/README.md). Los 100 casos de `packs/cl-base/casos/` usan el mismo formato y sirven de ejemplo. Tu pack corre con el mismo comando:

```bash
LLAMADAS_REALES=si node kit/cli/llamar.ts \
  --pack mi-pack \
  --agente <id de tu agente> \
  --prompt mi-pack/prompt-del-agente.md \
  --corrida corridas/mi-pack \
  --tope-creditos 3000
```

Un puntaje con casos propios sirve para comparar versiones de tu agente, no para compararlo con el de otro equipo.

## La comparación de 14 configuraciones

Un mismo agente, una variable a la vez, para ver cuánto cambian el puntaje y la rapidez antes de elegir prompt y modelo. La base: prompt simple, Haiku, turno normal y directo en ElevenLabs. Con cada prompt, simple y detallado, hay siete:

| Configuración | Qué cambia | Se compara con |
|---|---|---|
| Base | Nada | — |
| Turno apurado | La rapidez del turno | La base |
| Turno paciente | La rapidez del turno | La base |
| Haiku por el proxy | Pasa por un proxy propio | La base |
| Sonnet, Inkling y Mistral | El modelo, por el mismo proxy | Haiku por el proxy |

El audio no es una configuración: cada frase va con audio de escritorio, de teléfono y con ruido en todas.

La web se abre directo en el navegador, sin servidor ni build: `web/index.html`. Mientras no haya corridas reales, sus cifras van marcadas «Dato de ejemplo». Para cargar corridas:

```bash
node kit/cli/informar.ts --todas corridas --salida resultados
node kit/cli/exportar.ts resultados --destino=web/datos
```

## Lo que la versión 0.1 no hace

- Evalúa solo agentes de ElevenLabs.
- Llama por internet, no por línea telefónica: el audio de teléfono es simulado.
- Trae solo el pack de Chile.
- No trae casos de comunas y calles, del formulario completo ni del saludo de ventas.
- Lee la conversación, no lo que el agente guarda por dentro. Las llamadas a herramientas se guardan y se le muestran al juez, sin correctores propios.
- La llamada completa del wifi va aparte y no suma al puntaje.
- No hay ranking público.

## Cómo se prueba el kit

Sin red y sin créditos: las pruebas usan un agente falso local y un juez falso.

```bash
npm test
```

Todas, como en la integración continua:

```bash
node --test "kit/**/*.test.ts" "herramientas/**/*.test.ts" "configuraciones/**/*.test.ts" "proxy/**/*.test.ts" "despliegue/**/*.test.mjs"
```
