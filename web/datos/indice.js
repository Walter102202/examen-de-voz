window.INDICE = {
 "version": 1,
 "generado": "2026-12-06T14:45:28.465Z",
 "pack": "cl-base",
 "alcance": "en 100 casos de un turno, con voces sintéticas",
 "base": "simple-1-base",
 "configuraciones": [
  {
   "id": "simple-1-base",
   "numero": 1,
   "nombre": "Base",
   "prompt": "simple",
   "modelo": "haiku",
   "turno": "normal",
   "alojamiento": "directo",
   "cambia": "nada",
   "referencia": null,
   "estado": "rendido",
   "archivo": "simple-1-base.json",
   "puntaje": 71,
   "margen": {
    "desde": 58,
    "hasta": 83
   },
   "etiqueta": {
    "clave": "demo",
    "texto": "Sirve para demo"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 2390,
   "lento_de_veinte_ms": 4503,
   "frente_a_referencia": null
  },
  {
   "id": "simple-2-apurado",
   "numero": 2,
   "nombre": "Turno apurado",
   "prompt": "simple",
   "modelo": "haiku",
   "turno": "apurado",
   "alojamiento": "directo",
   "cambia": "turno",
   "referencia": "simple-1-base",
   "estado": "rendido",
   "archivo": "simple-2-apurado.json",
   "puntaje": 60,
   "margen": {
    "desde": 33,
    "hasta": 89
   },
   "etiqueta": {
    "clave": "demo",
    "texto": "Sirve para demo"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 2476.5,
   "lento_de_veinte_ms": 4994,
   "frente_a_referencia": null
  },
  {
   "id": "simple-3-paciente",
   "numero": 3,
   "nombre": "Turno paciente",
   "prompt": "simple",
   "modelo": "haiku",
   "turno": "paciente",
   "alojamiento": "directo",
   "cambia": "turno",
   "referencia": "simple-1-base",
   "estado": "rendido",
   "archivo": "simple-3-paciente.json",
   "puntaje": 60,
   "margen": {
    "desde": 22,
    "hasta": 90
   },
   "etiqueta": {
    "clave": "demo",
    "texto": "Sirve para demo"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 2276,
   "lento_de_veinte_ms": 5000,
   "frente_a_referencia": null
  },
  {
   "id": "simple-4-proxy",
   "numero": 4,
   "nombre": "Haiku por el proxy",
   "prompt": "simple",
   "modelo": "haiku",
   "turno": "normal",
   "alojamiento": "proxy",
   "cambia": "alojamiento",
   "referencia": "simple-1-base",
   "estado": "rendido",
   "archivo": "simple-4-proxy.json",
   "puntaje": 62,
   "margen": {
    "desde": 48,
    "hasta": 76
   },
   "etiqueta": {
    "clave": "demo",
    "texto": "Sirve para demo"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 1707,
   "lento_de_veinte_ms": 2397,
   "frente_a_referencia": null
  },
  {
   "id": "simple-5-sonnet",
   "numero": 5,
   "nombre": "Sonnet",
   "prompt": "simple",
   "modelo": "sonnet",
   "turno": "normal",
   "alojamiento": "proxy",
   "cambia": "modelo",
   "referencia": "simple-4-proxy",
   "estado": "rendido",
   "archivo": "simple-5-sonnet.json",
   "puntaje": 70,
   "margen": {
    "desde": 33,
    "hasta": 92
   },
   "etiqueta": {
    "clave": "demo",
    "texto": "Sirve para demo"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 1956.5,
   "lento_de_veinte_ms": 2624,
   "frente_a_referencia": null
  },
  {
   "id": "simple-6-inkling",
   "numero": 6,
   "nombre": "Inkling",
   "prompt": "simple",
   "modelo": "inkling",
   "turno": "normal",
   "alojamiento": "proxy",
   "cambia": "modelo",
   "referencia": "simple-4-proxy",
   "estado": "rendido",
   "archivo": "simple-6-inkling.json",
   "puntaje": 38,
   "margen": {
    "desde": 25,
    "hasta": 51
   },
   "etiqueta": {
    "clave": "reprobado",
    "texto": "Reprobado"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 1192,
   "lento_de_veinte_ms": 1526,
   "frente_a_referencia": {
    "referencia": "simple-4-proxy",
    "veredicto": "peor",
    "solo_esta": 2,
    "solo_referencia": 14,
    "diferencia": -24
   }
  },
  {
   "id": "simple-7-mistral",
   "numero": 7,
   "nombre": "Mistral",
   "prompt": "simple",
   "modelo": "mistral",
   "turno": "normal",
   "alojamiento": "proxy",
   "cambia": "modelo",
   "referencia": "simple-4-proxy",
   "estado": "rendido",
   "archivo": "simple-7-mistral.json",
   "puntaje": 34,
   "margen": {
    "desde": 22,
    "hasta": 48
   },
   "etiqueta": {
    "clave": "reprobado",
    "texto": "Reprobado"
   },
   "cruza_corte": false,
   "rapidez_mediana_ms": 1653.5,
   "lento_de_veinte_ms": 2266,
   "frente_a_referencia": {
    "referencia": "simple-4-proxy",
    "veredicto": "peor",
    "solo_esta": 1,
    "solo_referencia": 15,
    "diferencia": -28
   }
  },
  {
   "id": "detallado-1-base",
   "numero": 1,
   "nombre": "Base",
   "prompt": "detallado",
   "modelo": "haiku",
   "turno": "normal",
   "alojamiento": "directo",
   "cambia": "nada",
   "referencia": null,
   "estado": "rendido",
   "archivo": "detallado-1-base.json",
   "puntaje": 70,
   "margen": {
    "desde": 33,
    "hasta": 92
   },
   "etiqueta": {
    "clave": "demo",
    "texto": "Sirve para demo"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 2609.5,
   "lento_de_veinte_ms": 4468,
   "frente_a_referencia": null
  },
  {
   "id": "detallado-2-apurado",
   "numero": 2,
   "nombre": "Turno apurado",
   "prompt": "detallado",
   "modelo": "haiku",
   "turno": "apurado",
   "alojamiento": "directo",
   "cambia": "turno",
   "referencia": "detallado-1-base",
   "estado": "rendido",
   "archivo": "detallado-2-apurado.json",
   "puntaje": 60,
   "margen": {
    "desde": 22,
    "hasta": 90
   },
   "etiqueta": {
    "clave": "demo",
    "texto": "Sirve para demo"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 2143.5,
   "lento_de_veinte_ms": 5000,
   "frente_a_referencia": {
    "referencia": "detallado-1-base",
    "veredicto": "empate",
    "solo_esta": 0,
    "solo_referencia": 1,
    "diferencia": -10
   }
  },
  {
   "id": "detallado-3-paciente",
   "numero": 3,
   "nombre": "Turno paciente",
   "prompt": "detallado",
   "modelo": "haiku",
   "turno": "paciente",
   "alojamiento": "directo",
   "cambia": "turno",
   "referencia": "detallado-1-base",
   "estado": "rendido",
   "archivo": "detallado-3-paciente.json",
   "puntaje": 70,
   "margen": {
    "desde": 33,
    "hasta": 92
   },
   "etiqueta": {
    "clave": "demo",
    "texto": "Sirve para demo"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 2346,
   "lento_de_veinte_ms": 4445,
   "frente_a_referencia": {
    "referencia": "detallado-1-base",
    "veredicto": "empate",
    "solo_esta": 0,
    "solo_referencia": 0,
    "diferencia": 0
   }
  },
  {
   "id": "detallado-4-proxy",
   "numero": 4,
   "nombre": "Haiku por el proxy",
   "prompt": "detallado",
   "modelo": "haiku",
   "turno": "normal",
   "alojamiento": "proxy",
   "cambia": "alojamiento",
   "referencia": "detallado-1-base",
   "estado": "rendido",
   "archivo": "detallado-4-proxy.json",
   "puntaje": 30,
   "margen": {
    "desde": 0,
    "hasta": 64
   },
   "etiqueta": {
    "clave": "reprobado",
    "texto": "Reprobado"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 1604.5,
   "lento_de_veinte_ms": 1911,
   "frente_a_referencia": {
    "referencia": "detallado-1-base",
    "veredicto": "empate",
    "solo_esta": 0,
    "solo_referencia": 4,
    "diferencia": -40
   }
  },
  {
   "id": "detallado-5-sonnet",
   "numero": 5,
   "nombre": "Sonnet",
   "prompt": "detallado",
   "modelo": "sonnet",
   "turno": "normal",
   "alojamiento": "proxy",
   "cambia": "modelo",
   "referencia": "detallado-4-proxy",
   "estado": "rendido",
   "archivo": "detallado-5-sonnet.json",
   "puntaje": 60,
   "margen": {
    "desde": 22,
    "hasta": 90
   },
   "etiqueta": {
    "clave": "demo",
    "texto": "Sirve para demo"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 2253,
   "lento_de_veinte_ms": 2943,
   "frente_a_referencia": {
    "referencia": "detallado-4-proxy",
    "veredicto": "empate",
    "solo_esta": 3,
    "solo_referencia": 0,
    "diferencia": 30
   }
  },
  {
   "id": "detallado-6-inkling",
   "numero": 6,
   "nombre": "Inkling",
   "prompt": "detallado",
   "modelo": "inkling",
   "turno": "normal",
   "alojamiento": "proxy",
   "cambia": "modelo",
   "referencia": "detallado-4-proxy",
   "estado": "rendido",
   "archivo": "detallado-6-inkling.json",
   "puntaje": 20,
   "margen": {
    "desde": 0,
    "hasta": 42
   },
   "etiqueta": {
    "clave": "reprobado",
    "texto": "Reprobado"
   },
   "cruza_corte": false,
   "rapidez_mediana_ms": 1164,
   "lento_de_veinte_ms": 1445,
   "frente_a_referencia": {
    "referencia": "detallado-4-proxy",
    "veredicto": "empate",
    "solo_esta": 1,
    "solo_referencia": 2,
    "diferencia": -10
   }
  },
  {
   "id": "detallado-7-mistral",
   "numero": 7,
   "nombre": "Mistral",
   "prompt": "detallado",
   "modelo": "mistral",
   "turno": "normal",
   "alojamiento": "proxy",
   "cambia": "modelo",
   "referencia": "detallado-4-proxy",
   "estado": "rendido",
   "archivo": "detallado-7-mistral.json",
   "puntaje": 50,
   "margen": {
    "desde": 11,
    "hasta": 82
   },
   "etiqueta": {
    "clave": "demo",
    "texto": "Sirve para demo"
   },
   "cruza_corte": true,
   "rapidez_mediana_ms": 1520.5,
   "lento_de_veinte_ms": 3278,
   "frente_a_referencia": {
    "referencia": "detallado-4-proxy",
    "veredicto": "empate",
    "solo_esta": 3,
    "solo_referencia": 1,
    "diferencia": 20
   }
  }
 ]
};
