/* Lo común a las cinco páginas: carga los datos, los adapta y arma la navegación.
   JavaScript puro, sin build. La página abre con doble clic.

   Los datos llegan como variables que dejan los archivos de datos/:
     window.INDICE               datos/indice.js: una fila por configuración
     window.RESULTADOS["<id>"]   datos/<id>.js: los resultados de una configuración
   Su forma es la de kit/contratos/resultados.ts.

   La web no calcula puntaje, margen ni etiqueta: pinta lo que trae el archivo.
   Lo que falta sale como «sin rendir». */
(function () {
  "use strict";

  // Nombre de trabajo. Se cambia solo aquí.
  const PRODUCTO = "Cachai";

  // Un solo camino, en este orden: el problema, el resultado en tres niveles, la comparación, una llamada y cómo usarlo.
  const PAGINAS = [
    ["index.html", "El problema"],
    ["configuracion.html", "El resultado"],
    ["comparar.html", "Comparar"],
    ["caso.html", "Escucha una llamada"],
    ["evalua-el-tuyo.html", "Úsalo con tu agente"],
  ];
  // Si una página es parte de otra entrada del menú, se anota aquí. Hoy cada página tiene su entrada.
  const SECCION_DE = {};

  // Los nombres que se muestran. Las claves son las de los formatos.
  const NOMBRE = {
    prompt: { simple: "Simple", detallado: "Detallado" },
    modelo: { haiku: "Haiku", sonnet: "Sonnet", inkling: "Inkling", mistral: "Mistral" },
    turno: { apurado: "Apurado", normal: "Normal", paciente: "Paciente" },
    alojamiento: { directo: "Directo en ElevenLabs", proxy: "Por el proxy propio" },
    audio: { escritorio: "Escritorio", telefono: "Teléfono", ruido: "Ruido de calle" },
    capa: { escuchar: "Escuchar", turnos: "Turnos", entender: "Entender y responder", hablar: "Hablar" },
    tipo: { base: "Audio limpio", aguanta: "Aguanta el ruido", "no-debe-aceptar": "No debe aceptar ni inventar" },
    objetivo: { tomar: "Tomar un dato", capturar: "Capturar datos", entregar: "Entregar un dato", resolver: "Resolver una duda", conversacion: "Conversación completa" },
    corrector: { rut: "RUT", monto: "Monto", fecha: "Fecha", hora: "Hora", telefono: "Teléfono", nombre: "Nombre", correo: "Correo" },
  };
  const ORDEN = {
    capa: ["escuchar", "turnos", "entender", "hablar"],
    audio: ["escritorio", "telefono", "ruido"],
    turno: ["apurado", "normal", "paciente"],
    modelo: ["haiku", "sonnet", "inkling", "mistral"],
    // Los momentos, en el orden fijo del sistema de diseño. El saludo va aparte. Un momento que no está aquí va al final.
    momento: ["rut", "plata", "fecha", "telefono", "datos", "entregar", "resolver"],
  };
  function posicionDelMomento(clave) {
    const i = ORDEN.momento.indexOf(clave);
    return i < 0 ? ORDEN.momento.length : i;
  }
  // De la clave de la etiqueta al nivel del sistema de diseño (data-level).
  const NIVEL = { listo: "ready", casi: "almost", demo: "demo", reprobado: "failed" };
  const FRENTE = { mejor: ["better", "Mejor"], peor: ["worse", "Peor"], empate: ["tie", "Empata"] };

  // ---------------------------------------------------------------- utilidades
  function esc(texto) {
    return String(texto == null ? "" : texto).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }
  function parametro(nombre) {
    return new URLSearchParams(window.location.search).get(nombre);
  }
  /** Cambia los parámetros de la dirección sin recargar, para que la vista se pueda enlazar. */
  function fijarParametros(valores) {
    try {
      const p = new URLSearchParams(window.location.search);
      Object.keys(valores).forEach((k) => (valores[k] == null ? p.delete(k) : p.set(k, valores[k])));
      const q = p.toString();
      window.history.replaceState(null, "", window.location.pathname + (q ? "?" + q : "") + window.location.hash);
    } catch (e) { /* Abierta con doble clic, algún navegador no deja: la vista funciona igual. */ }
  }
  function enlace(pagina, valores) {
    const p = new URLSearchParams();
    Object.keys(valores || {}).forEach((k) => valores[k] != null && p.set(k, valores[k]));
    const q = p.toString();
    return pagina + (q ? "?" + q : "");
  }
  /** Segundos con un decimal y coma: «1,2 s». */
  function seg(s) {
    return s.toFixed(1).replace(".", ",") + " s";
  }
  function aSegundos(ms) {
    return typeof ms === "number" ? ms / 1000 : null;
  }
  /** «2026-12-06T05:30:00-03:00» pasa a «6 de diciembre de 2026, 05:30», sin mover la hora. */
  function fecha(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(iso || "");
    if (!m) return iso || "";
    const meses = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
    return Number(m[3]) + " de " + meses[Number(m[2]) - 1] + " de " + m[1] + (m[4] ? ", " + m[4] + ":" + m[5] : "");
  }
  function nombreDe(grupo, clave) {
    return (NOMBRE[grupo] && NOMBRE[grupo][clave]) || clave || "";
  }

  // ---------------------------------------------------------------- adaptar
  // El único lugar donde la forma de los archivos de datos se traduce a lo que pintan las
  // páginas. Si cambia kit/contratos/resultados.ts, se cambia aquí y en ninguna otra parte.
  // Solo cambia nombres y unidades, busca y cuenta filas. No calcula puntaje, margen ni etiqueta.

  /** Un archivo marca sus cifras como inventadas empezando su alcance con «Dato de ejemplo». */
  function esEjemplo(alcance) {
    return /^datos? de ejemplo/i.test(alcance || "");
  }
  /** Lo que se rindió, sin el aviso de ejemplo del principio: el aviso va aparte, como etiqueta. */
  function loRendido(alcance) {
    return String(alcance || "").replace(/^datos? de ejemplo\s*[:·,-]?\s*/i, "");
  }
  function adaptarMargen(m) {
    return m && Number.isFinite(m.desde) && Number.isFinite(m.hasta) ? { desde: m.desde, hasta: m.hasta } : null;
  }
  /** El audio publicado: solo un archivo de sonido dentro de datos/. Cualquier otra ruta se descarta. */
  function adaptarAudio(ruta) {
    return typeof ruta === "string" && /^datos\/[\w./-]+\.(wav|mp3)$/i.test(ruta) && ruta.indexOf("..") < 0 ? ruta : null;
  }
  function adaptarEtiqueta(e) {
    return e ? { nivel: NIVEL[e.clave] || "failed", texto: e.texto } : null;
  }
  function adaptarFrente(f) {
    if (!f) return null;
    const v = FRENTE[f.veredicto] || ["tie", f.veredicto];
    return { referencia: f.referencia, vs: v[0], texto: v[1], soloEsta: f.solo_esta, soloReferencia: f.solo_referencia, diferencia: f.diferencia };
  }
  function tituloDe(c) {
    return "Prompt " + nombreDe("prompt", c.prompt).toLowerCase() + " · " + nombreDe("modelo", c.modelo) + " · turno " + nombreDe("turno", c.turno).toLowerCase() + " · " + nombreDe("alojamiento", c.alojamiento).toLowerCase().replace("elevenlabs", "ElevenLabs");
  }
  function adaptarConfiguracion(c) {
    return {
      id: c.id, numero: c.numero, nombre: c.nombre, prompt: c.prompt, modelo: c.modelo, turno: c.turno,
      alojamiento: c.alojamiento, cambia: c.cambia, referencia: c.referencia, titulo: tituloDe(c),
    };
  }
  /** Solo se cargan archivos que están junto al índice y que terminan en .js. */
  function rutaDelArchivo(entrada) {
    const nombre = String(entrada.archivo || entrada.id + ".js").split(/[\\/]/).pop().replace(/\.json$/i, ".js");
    return /^[\w.-]+\.js$/.test(nombre) ? "datos/" + nombre : null;
  }

  function adaptarIndice(crudo) {
    if (!crudo || !Array.isArray(crudo.configuraciones)) return null;
    const configuraciones = crudo.configuraciones.map((c) => Object.assign(adaptarConfiguracion(c), {
      estado: c.estado,
      rendida: c.estado !== "sin-rendir",
      archivo: rutaDelArchivo(c),
      puntaje: typeof c.puntaje === "number" ? c.puntaje : null,
      margen: adaptarMargen(c.margen),
      etiqueta: adaptarEtiqueta(c.etiqueta),
      cruza: c.cruza_corte === true,
      mediana: aSegundos(c.rapidez_mediana_ms),
      lento: aSegundos(c.lento_de_veinte_ms),
      frente: adaptarFrente(c.frente_a_referencia),
    }));
    const porId = {};
    configuraciones.forEach((c) => (porId[c.id] = c));
    return {
      pack: crudo.pack, alcance: crudo.alcance, rinde: loRendido(crudo.alcance), generado: crudo.generado, ejemplo: esEjemplo(crudo.alcance),
      base: crudo.base, configuraciones, porId,
      /** La base de cada prompt: la configuración que no cambia nada. */
      baseDe(prompt) {
        return configuraciones.find((c) => c.prompt === prompt && c.cambia === "nada") || null;
      },
    };
  }

  function adaptarCapas(p) {
    return { valores: ORDEN.capa.map((k) => (p && typeof p[k] === "number" ? p[k] : 0)), sinCapa: (p && p.sin_capa) || 0 };
  }
  function adaptarCaso(c, nombreDelMomento) {
    return {
      id: c.id, momento: c.momento, momentoNombre: nombreDelMomento[c.momento] || c.momento, objetivo: c.objetivo,
      tipo: c.tipo, audio: c.audio, frase: c.frase, situacion: c.situacion, clienteDice: c.cliente_dice || [],
      estado: c.estado, primera: c.a_la_primera, final: c.al_final,
      llamadas: (c.llamadas || []).map((l) => ({
        n: l.repeticion, objetivo: l.objetivo, razon: l.razon, respuesta: l.primera_respuesta, final: l.al_final,
        saludo: l.saludo, capa: l.capa, rapidez: aSegundos(l.rapidez_ms), datos: l.datos || [],
        saludoTexto: l.saludo_texto, turnos: l.turnos || [], audio: adaptarAudio(l.audio_agente),
      })),
    };
  }
  /** Cuenta, por audio, las frases que cumplen y cuántas de las que cumplen en escritorio siguen
      cumpliendo. Es un conteo de filas: no trae puntaje, margen ni etiqueta, porque el archivo no los da. */
  function contarPorAudio(casos) {
    const frases = casos.filter((c) => c.tipo !== "no-debe-aceptar");
    const limpias = new Set(frases.filter((c) => c.audio === "escritorio" && c.estado === "cumple").map((c) => c.frase));
    const filas = ORDEN.audio.map((audio) => {
      const suyos = frases.filter((c) => c.audio === audio);
      return {
        audio, nombre: nombreDe("audio", audio), frases: suyos.length,
        rendidas: suyos.filter((c) => c.estado === "cumple" || c.estado === "no-cumple").length,
        cumplen: suyos.filter((c) => c.estado === "cumple").length,
        siguen: suyos.filter((c) => c.estado === "cumple" && limpias.has(c.frase)).length,
      };
    }).filter((f) => f.frases > 0);
    return { limpias: limpias.size, filas };
  }

  function adaptarResultados(crudo) {
    if (!crudo || !crudo.configuracion) return null;
    const p = crudo.puntaje || {};
    const nombreDelMomento = {};
    (crudo.momentos || []).forEach((m) => (nombreDelMomento[m.momento] = m.nombre));
    const casos = (crudo.casos || []).map((c) => adaptarCaso(c, nombreDelMomento));
    const v = crudo.rapidez || {};
    return {
      configuracion: adaptarConfiguracion(crudo.configuracion),
      estado: crudo.estado, rendida: crudo.estado !== "sin-rendir", generado: crudo.generado,
      alcance: crudo.alcance, rinde: loRendido(crudo.alcance), ejemplo: esEjemplo(crudo.alcance),
      puntaje: {
        valor: typeof p.valor === "number" ? p.valor : null, margen: adaptarMargen(p.margen), etiqueta: adaptarEtiqueta(p.etiqueta),
        cruza: p.cruza_corte === true, aviso: p.aviso || null,
        casos: p.casos, rendidos: p.rendidos, juzgados: p.juzgados, cumplidos: p.cumplidos, promedio: p.promedio,
      },
      saludo: crudo.saludo || null,
      momentos: (crudo.momentos || []).slice().sort((a, b) => posicionDelMomento(a.momento) - posicionDelMomento(b.momento)).map((m) => ({
        clave: m.momento, nombre: m.nombre, casos: m.casos, rendidos: m.rendidos, cumplidos: m.cumplidos,
        primera: m.a_la_primera, final: m.al_final, respuestas: m.primera_respuesta, capas: adaptarCapas(m.capas),
      })),
      capas: adaptarCapas(crudo.capas),
      rapidez: {
        referencia: aSegundos(v.referencia_ms), turnos: v.turnos, mediana: aSegundos(v.mediana_ms),
        lento: aSegundos(v.lento_de_veinte_ms), adelantados: v.adelantados, sinRespuesta: v.sin_respuesta,
      },
      frente: adaptarFrente(crudo.frente_a_referencia),
      casos,
      porAudio: contarPorAudio(casos),
    };
  }

  // ---------------------------------------------------------------- carga
  const indice = adaptarIndice(window.INDICE);
  const resultadosListos = {};

  /** Carga los resultados de una configuración. Entrega null si no hay archivo: «sin rendir». */
  function cargarResultados(id, alTerminar) {
    const entrada = indice && indice.porId[id];
    if (!entrada || !entrada.rendida || !entrada.archivo) return alTerminar(null);
    if (id in resultadosListos) return alTerminar(resultadosListos[id]);
    const entregar = () => {
      resultadosListos[id] = adaptarResultados(window.RESULTADOS && window.RESULTADOS[id]);
      alTerminar(resultadosListos[id]);
    };
    const s = document.createElement("script");
    s.src = entrada.archivo;
    s.onload = entregar;
    s.onerror = entregar;
    document.head.appendChild(s);
  }

  // ---------------------------------------------------------------- piezas
  // Devuelven HTML con los componentes del sistema de diseño. Todo estado lleva símbolo y texto.

  function estado(valor, texto) {
    return '<span class="state" data-state="' + valor + '"><i class="sym"></i>' + esc(texto) + "</span>";
  }
  function sinRendir(texto) {
    return estado("na", texto || "Sin rendir");
  }
  function etiqueta(e) {
    return e ? '<span class="state" data-level="' + e.nivel + '"><i class="sym"></i>' + esc(e.texto) + "</span>" : sinRendir("Sin juzgar");
  }
  function ejemplo(texto) {
    return '<span class="tag tag--example">' + esc(texto || "Dato de ejemplo") + "</span>";
  }
  /** El puntaje va en tinta y siempre con su margen. tam: "", "s" o "xs".
      El margen no va al lado del número: va debajo, en gris chico y en palabras («con otros casos podría salir 58 a 83»). */
  function puntaje(valor, margen, tam) {
    if (valor === null) return sinRendir();
    const numero = '<span class="score' + (tam ? " score--" + tam : "") + '"><span class="score__num">' + esc(valor) + "</span>" +
      (tam === "xs" ? "" : '<span class="score__meta"><span>de 100</span></span>') + "</span>";
    const rango = margen ? '<span class="puntaje-rango">con otros casos podría salir ' + esc(margen.desde) + " a " + esc(margen.hasta) + "</span>" : "";
    return '<span class="puntaje-con-rango">' + numero + rango + "</span>";
  }
  /** La rapidez va en tinta, con la marca de la referencia. */
  function medidor(s, referencia, grueso) {
    if (s === null) return sinRendir("Sin medir");
    const ref = referencia || 0.5;
    const cifra = grueso ? "<b>" + seg(s) + "</b>" : seg(s);
    return '<span class="meter" style="--v:' + s.toFixed(2) + ";--ref:" + ref + '"><i class="meter__bar" role="img" aria-label="' + seg(s).replace(" s", " segundos") + "; la referencia es " + seg(ref).replace(" s", "") + '"></i>' + cifra + "</span>";
  }
  function versus(vs, texto) {
    return '<span class="versus" data-vs="' + vs + '">' + esc(texto) + "</span>";
  }
  /** La regla del puntaje: en qué tramo cae y, encima, su margen. */
  function regla(p) {
    if (p.valor === null) return "";
    const tramos = ["failed", "demo", "almost", "ready"];
    const nivel = p.etiqueta ? p.etiqueta.nivel : "";
    const rango = p.margen ? '<b class="scale__range"></b>' : "";
    const descripcion = p.valor + " de 100" + (p.margen ? ", con margen entre " + p.margen.desde + " y " + p.margen.hasta : "") + (p.etiqueta ? ", en el tramo " + p.etiqueta.texto : "");
    return '<div class="scale" style="--v:' + p.valor + (p.margen ? ";--lo:" + p.margen.desde + ";--hi:" + p.margen.hasta : "") + '" role="img" aria-label="' + esc(descripcion) + '">' +
      '<div class="scale__track">' + tramos.map((t) => "<i" + (t === nivel ? ' class="is-on"' : "") + ' data-level="' + t + '"></i>').join("") + rango + '<b class="scale__pin"></b></div>' +
      '<div class="scale__ticks" aria-hidden="true"><span style="--at:0">0</span><span style="--at:50">50</span><span style="--at:75">75</span><span style="--at:90">90</span></div></div>';
  }
  const ESTADO_DE_CASO = { cumple: ["pass", "Cumple"], "no-cumple": ["fail", "No cumple"], "sin-juzgar": ["na", "Sin juzgar"], "sin-rendir": ["na", "Sin rendir"] };
  const ESTADO_DE_LLAMADA = { cumplio: ["pass", "Cumplió"], "no-cumplio": ["fail", "No cumplió"], "sin-juzgar": ["na", "Sin juzgar"] };
  const PRIMERA = { bien: ["pass", "Lo anotó bien"], repitio: ["repeat", "Pidió repetir"], mal: ["fail", "Lo anotó mal"] };
  const PASO = { paso: ["pass", "Pasó"], "no-paso": ["fail", "No pasó"], "sin-evaluar": ["na", "Sin evaluar"] };
  function estadoDe(tabla, clave, antes) {
    const e = tabla[clave] || ["na", "Sin evaluar"];
    return estado(e[0], (antes || "") + e[1]);
  }
  /** El largo de una barra: n de cada «de», de 0 a 100. Es ancho de dibujo, no un puntaje. */
  function largo(n, de) {
    return typeof n === "number" && de > 0 ? Math.round((n / de) * 1000) / 10 : 0;
  }
  /** Llena un <select> con las 14 configuraciones, agrupadas por prompt. Al elegir, abre la página con esa
      configuración y con los parámetros de «extra» (por ejemplo, el mismo caso). */
  function llenarElegirConfiguracion(select, actual, pagina, extra) {
    if (!select || !indice) return;
    select.innerHTML = ["simple", "detallado"].map((p) => {
      const suyas = indice.configuraciones.filter((c) => c.prompt === p);
      return '<optgroup label="Prompt ' + esc(nombreDe("prompt", p).toLowerCase()) + '">' +
        suyas.map((c) => '<option value="' + esc(c.id) + '"' + (c.id === actual ? " selected" : "") + ">" + esc(c.numero + ". " + c.nombre) + (c.rendida ? "" : " · sin rendir") + "</option>").join("") +
        "</optgroup>";
    }).join("");
    select.addEventListener("change", () => { window.location.href = enlace(pagina, Object.assign({ configuracion: select.value }, extra || {})); });
  }

  // ---------------------------------------------------------------- navegación
  function paginaActual() {
    const nombre = window.location.pathname.split("/").pop();
    return nombre || "index.html";
  }
  function temaActual() {
    const fijo = document.documentElement.getAttribute("data-theme");
    if (fijo) return fijo;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  function armarCabecera() {
    const cab = document.getElementById("cabecera");
    if (!cab) return;
    const actual = SECCION_DE[paginaActual()] || paginaActual();
    // La configuración que se está mirando viaja en los enlaces, para no perderla al cambiar de página.
    const conf = parametro("configuracion");
    const llevaConf = { "configuracion.html": true, "caso.html": true };
    cab.innerHTML =
      '<div class="ancho cabecera__in">' +
      '<a class="wordmark" href="index.html"><span class="wordmark__glyph" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span data-producto></span></a>' +
      '<nav class="cabecera__nav" aria-label="Páginas">' +
      PAGINAS.map(([archivo, texto]) => '<a href="' + enlace(archivo, llevaConf[archivo] && conf ? { configuracion: conf } : null) + '"' + (archivo === actual ? ' aria-current="page"' : "") + ">" + texto + "</a>").join("") +
      "</nav>" +
      '<div class="cabecera__aparte">' +
      '<button type="button" class="btn btn--quiet btn--s" id="tema"></button></div>' +
      "</div>";
    const boton = document.getElementById("tema");
    const rotular = () => (boton.textContent = temaActual() === "dark" ? "Tema claro" : "Tema oscuro");
    rotular();
    boton.addEventListener("click", () => {
      const nuevo = temaActual() === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", nuevo);
      try { window.localStorage.setItem("tema", nuevo); } catch (e) { /* sin memoria: vale para esta página */ }
      rotular();
    });
  }
  function armarPie() {
    const pie = document.getElementById("pie");
    if (!pie) return;
    let texto = "«" + esc(PRODUCTO) + "» es un nombre de trabajo.";
    if (indice) {
      texto += " Todos los puntajes son mediciones con llamadas reales, con voces sintéticas. Las cifras de El problema llevan su fuente.";
    } else {
      texto += " Todavía no hay resultados publicados.";
    }
    pie.innerHTML = "<p>" + texto + "</p>";
  }
  function ponerNombre() {
    document.querySelectorAll("[data-producto]").forEach((n) => (n.textContent = PRODUCTO));
    document.title = document.title + " · " + PRODUCTO;
  }

  armarCabecera();
  armarPie();
  ponerNombre();

  window.sitio = {
    PRODUCTO, NOMBRE, ORDEN, indice, cargarResultados,
    esc, parametro, fijarParametros, enlace, seg, fecha, nombreDe,
    estado, sinRendir, etiqueta, ejemplo, puntaje, medidor, versus, regla, estadoDe, largo, llenarElegirConfiguracion,
    ESTADO_DE_CASO, ESTADO_DE_LLAMADA, PRIMERA, PASO,
  };
})();
