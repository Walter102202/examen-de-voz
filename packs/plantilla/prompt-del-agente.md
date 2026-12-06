---
mensaje_inicial: "Hola, habla con la asistente de Nombre de tu empresa. ¿En qué le ayudo?"
---

Borra este texto y pega aquí el system prompt de tu agente, tal cual lo tiene configurado.

En la cabecera, `mensaje_inicial` es la frase con que tu agente abre la llamada.

El juez lee este archivo junto con cada llamada para decidir si tu agente cumplió. Por eso tiene que traer todo lo que tu agente sabe y lo que debe hacer: su rol, sus reglas y los datos con que responde (horarios, precios, procedimientos). Lo que no esté aquí, el juez lo va a contar como inventado.

Un ejemplo completo: `configuraciones/prompts/detallado.md`.
