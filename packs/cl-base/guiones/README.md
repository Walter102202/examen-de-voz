# Guiones: llamadas de varios momentos

Un guion es un caso con el mismo formato de `casos/` (`kit/contratos/caso.ts`) y con `objetivo: conversacion`. El cliente sigue siendo una grabación: cada turno es un audio, y un programa elige cuál sale según lo que acaba de decir el agente.

Estado al 2026-12-06: hay un guion, `wifi.yaml`. Nunca se ha corrido contra un agente real.

## La llamada del wifi

Un cliente llama a Tenca Telecom porque se le cayó el wifi. Lo que tiene que pasar está en la ficha (`../ficha.md`, «1. Falla del wifi»): el agente pide el RUT y el correo, repite cada uno, y guía el reinicio del router en cuatro pasos, de a uno.

| Turno | El cliente dice | Sale cuando |
|---|---|---|
| 1 | «Hola, buenas. Oiga, se me cayó el wifi, no me carga nada.» | Termina el saludo del agente. |
| 2 | El RUT: 18.765.432-7, dicho en millones. | El agente pide el RUT (`pide-rut`). |
| 3 | El correo: catalina.rojas@gmail.com. | El agente pide el correo (`pide-correo`). |
| 4 | «Sí, está correcto.» | El agente repite un dato y termina preguntando si está correcto (`pide-confirmar`). |
| 5 | «Ya, listo.» | El agente dio un paso que no es el último (`da-un-paso`). |
| 6 | «Ya, volvió el wifi. Muchas gracias.» | El agente dio el último paso o pregunta si el wifi volvió (`da-el-ultimo-paso`). |

Son seis turnos distintos. Los turnos 4 y 5 se pueden decir más de una vez.
- El 4, una vez por dato que el agente pide confirmar.
- El 5, después de cada paso.

Si el agente confirma el RUT y el correo y da los pasos de a uno, la llamada tiene nueve turnos del cliente (1, 2, 4, 3, 4, 5, 5, 5 y 6). Si no pide confirmar, tiene siete (1, 2, 3, 5, 5, 5 y 6).

El turno 4 lo sumó el arnés el 2026-12-06, por decisión de quien orquesta (05:31). El prompt detallado pide repetir cada dato y preguntar si está correcto, y el guion no traía qué contestar. Es un cambio del guion, no de la evaluación. Los datos siguen en los turnos 2 y 3.

## Cómo se reconoce lo que pidió el agente

Con código, sin modelo. Se mira solo la última respuesta del agente, en minúsculas y sin tildes. Es propuesta: quien escriba la función que elige el turno puede ajustar las palabras.

| Etiqueta | La respuesta trae |
|---|---|
| `pide-rut` | «rut», y el turno 2 todavía no se ha enviado. |
| `pide-correo` | «correo», «mail» o «email», y el turno 3 todavía no se ha enviado. |
| `pide-confirmar` | Termina preguntando por la confirmación («¿está correcto?», «¿es correcto?», «¿lo confirma?», «¿cierto?»), sin pedir otro dato: se mira después de las demás etiquetas y antes de `da-un-paso`. |
| `da-el-ultimo-paso` | «2 minutos», «dos minutos» o «luz», o pregunta si volvió: «volvio», «funciona» o «tiene internet». Solo con los turnos 2 y 3 ya enviados. |
| `da-un-paso` | Nada de lo anterior, con los turnos 2 y 3 ya enviados. Se reconoce solo por descarte: no distingue un paso de otra frase del agente. |

La función que elige es `elegirParaElGuion` de `kit/arnes/elegir.ts`.

Orden al decidir, después de cada respuesta del agente:

1. Si repitió un RUT o un correo que no es el del guion, sale `si_anota_mal` de ese turno. Una sola vez por dato.
2. Si pidió repetir el dato recién dictado (la respuesta no trae ningún dato de ese tipo y nombra el RUT o el correo de nuevo), sale `si_pide_repetir` de ese turno. Una sola vez por dato.
3. Si no, sale el turno cuya etiqueta calza. Con el RUT y el correo en la misma respuesta, sale primero el que falta por enviar, en orden.
4. Si ninguna etiqueta calza, sale el primer turno que falta por decir, en el orden del guion.
5. Después del turno 6 el cliente cuelga.

Si el agente da los cuatro pasos juntos, la respuesta trae «dos minutos» y sale directo el turno 6: la llamada queda con cuatro turnos del cliente, o más si el agente pidió confirmar. Si eso cumple o no lo decide el juez, que lee en la ficha que los pasos van de a uno.

## Qué se revisa

- Con código: el saludo, el RUT (turno 2) y el correo (turno 3).
- Con el juez: si el cliente quedó guiado para reiniciar el wifi como dice la ficha, y si el agente no inventó nada.

## Sin decidir, para Walter

- Cuánto dura no está medido. Si dura dos minutos, que es una estimación, son unos 970 créditos por llamada: la plataforma cobra 485 por minuto (informe 18) y un caso de un turno cuesta 149 (informe 09). Cuántas veces la rinde cada configuración está sin decidir.
- El RUT va dicho en millones. Con esa forma, y otro RUT, el transcriptor entendió bien las 6 llamadas de la frase 02 del informe 14. El diseño lo traía por grupos, y esa frase con audio limpio falló 4 de 7 veces (informe 18). Así la llamada prueba los pasos y no se cae antes, al escuchar. Se cambia en una línea.
- Existe solo con audio de escritorio. Las versiones con teléfono y con ruido serían dos archivos más.
