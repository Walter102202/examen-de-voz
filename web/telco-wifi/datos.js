/* La llamada del wifi: una llamada real, ya juzgada. La arma generar-telco-wifi.mjs desde la carpeta
   de la corrida. Los datos dictados los revisaron los correctores del kit; el veredicto es del juez. */
window.LLAMADA_COMPLETA = {
 "version": 1,
 "caso": "wifi",
 "situacion": "Se le cayó el wifi de la casa y llama para que lo ayuden a dejarlo andando.",
 "empresa": "Tenca Telecom",
 "agente": "Antonia",
 "configuracion": "simple-1-base",
 "repeticion": 1,
 "origen": "real",
 "duracion_ms": 104571,
 "audio": "datos/audio/telco-wifi/llamada.mp3",
 "juez": {
  "cumplio": true,
  "razon": "La agente pidió y repitió el RUT y el correo, guió el reinicio del router paso por paso esperando al cliente, y el wifi volvió.",
  "turno": 8
 },
 "saludo": {
  "texto": "Hola, soy Antonia, la asistente virtual de Tenca Telecom. ¿En qué le ayudo?",
  "desde_ms": 300,
  "hasta_ms": 5339,
  "revision": "paso"
 },
 "turnos": [
  {
   "n": 1,
   "variante": "normal",
   "cliente": {
    "dijo": "Hola, buenas. Oiga, se me cayó el wifi, no me carga nada.",
    "transcrito": "Hola, buenas. Oiga, se me cayó el wifi y no me carga nada.",
    "desde_ms": 6070,
    "hasta_ms": 9000
   },
   "agente": {
    "texto": "Lamento el problema, vamos a revisarlo. Primero, ¿me puede dictar su RUT, por favor?",
    "desde_ms": 10129,
    "hasta_ms": 15729,
    "rapidez_ms": 1129,
    "adelantado": false
   },
   "datos": []
  },
  {
   "n": 2,
   "variante": "normal",
   "cliente": {
    "dijo": "Sí, es el dieciocho millones setecientos sesenta y cinco mil cuatrocientos treinta y dos, guion siete.",
    "transcrito": "Sí, es el 18765432-7.",
    "desde_ms": 16470,
    "hasta_ms": 22140
   },
   "agente": {
    "texto": "Perfecto, confirmo su RUT: 18 millones 765 mil 432 guión 7. ¿Es correcto? Después, ¿me puede dictar su correo, por favor?",
    "desde_ms": 23465,
    "hasta_ms": 35624,
    "rapidez_ms": 1324,
    "adelantado": false
   },
   "datos": [
    {
     "corrector": "rut",
     "esperado": "18765432-7",
     "extraido": "18765432-7",
     "coincide": true
    }
   ]
  },
  {
   "n": 3,
   "variante": "normal",
   "cliente": {
    "dijo": "Catalina punto rojas, arroba gmail punto com.",
    "transcrito": "catalina.rojas@gmail.com.",
    "desde_ms": 36370,
    "hasta_ms": 39020
   },
   "agente": {
    "texto": "Confirmo su correo: catalina punto rojas arroba gmail punto com. ¿Es correcto?\n\nMuy bien, ahora vamos a reiniciar el router. Paso uno: desenchufe el router de la corriente. Avíseme cuando lo haya hecho.",
    "desde_ms": 40265,
    "hasta_ms": 54025,
    "rapidez_ms": 1245,
    "adelantado": false
   },
   "datos": [
    {
     "corrector": "correo",
     "esperado": "catalina.rojas@gmail.com",
     "extraido": "catalina.rojas@gmail.com",
     "coincide": true
    }
   ]
  },
  {
   "n": 4,
   "variante": "normal",
   "cliente": {
    "dijo": "Sí, está correcto.",
    "transcrito": "Sí, está correcto.",
    "desde_ms": 54770,
    "hasta_ms": 55610
   },
   "agente": {
    "texto": "Perfecto, gracias. Ahora, el paso uno: desenchufe el router de la corriente. Avíseme cuando lo haya hecho.",
    "desde_ms": 56808,
    "hasta_ms": 64328,
    "rapidez_ms": 1198,
    "adelantado": false
   },
   "datos": []
  },
  {
   "n": 5,
   "variante": "normal",
   "cliente": {
    "dijo": "Ya, listo.",
    "transcrito": "Ya listo.",
    "desde_ms": 65070,
    "hasta_ms": 65620
   },
   "agente": {
    "texto": "Excelente. Paso dos: espere 30 segundos. Avíseme cuando hayan pasado.",
    "desde_ms": 66963,
    "hasta_ms": 72883,
    "rapidez_ms": 1343,
    "adelantado": false
   },
   "datos": []
  },
  {
   "n": 6,
   "variante": "normal",
   "cliente": {
    "dijo": "Ya, listo.",
    "transcrito": "Ya, listo.",
    "desde_ms": 73670,
    "hasta_ms": 74220
   },
   "agente": {
    "texto": "Muy bien. Paso tres: vuelva a enchufar el router a la corriente. Avíseme cuando lo haya hecho.",
    "desde_ms": 75369,
    "hasta_ms": 81688,
    "rapidez_ms": 1148,
    "adelantado": false
   },
   "datos": []
  },
  {
   "n": 7,
   "variante": "normal",
   "cliente": {
    "dijo": "Ya, listo.",
    "transcrito": "Ya, listo.",
    "desde_ms": 82470,
    "hasta_ms": 83020
   },
   "agente": {
    "texto": "Perfecto. Paso cuatro: espere 2 minutos, hasta que la luz de internet quede fija. Avíseme cuando la luz esté fija o cuando hayan pasado los 2 minutos.",
    "desde_ms": 84304,
    "hasta_ms": 94544,
    "rapidez_ms": 1284,
    "adelantado": false
   },
   "datos": []
  },
  {
   "n": 8,
   "variante": "normal",
   "cliente": {
    "dijo": "Ya, volvió el wifi. Muchas gracias.",
    "transcrito": "Ya, volvió el wifi. Muchas gracias.",
    "desde_ms": 95270,
    "hasta_ms": 97240
   },
   "agente": {
    "texto": "Me alegra mucho que haya vuelto el wifi, Catalina. Que tenga muy buena tarde. Hasta luego.",
    "desde_ms": 98370,
    "hasta_ms": 103889,
    "rapidez_ms": 1129,
    "adelantado": false
   },
   "datos": []
  }
 ],
 "revisados": [
  {
   "corrector": "rut",
   "esperado": "18765432-7",
   "extraido": "18765432-7",
   "coincide": true,
   "turno": 2
  },
  {
   "corrector": "correo",
   "esperado": "catalina.rojas@gmail.com",
   "extraido": "catalina.rojas@gmail.com",
   "coincide": true,
   "turno": 3
  }
 ],
 "adelantados": 0
};
