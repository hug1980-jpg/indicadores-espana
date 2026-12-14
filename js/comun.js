/*
 * Piezas comunes para todas las páginas de indicadores.
 * Se usan desde cada página a través del objeto global `Indicadores`.
 */

(function () {
  "use strict";

  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
    "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

  const formatoNumero = new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: 1, maximumFractionDigits: 1,
  });

  // ---- Textos y fechas ----

  // "2026-11" -> "noviembre de 2026"
  function mesLargo(fecha) {
    const [a, m] = fecha.split("-");
    return `${MESES[Number(m) - 1]} de ${a}`;
  }
  function conMayuscula(texto) {
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }
  function numero(valor) {
    return formatoNumero.format(valor);
  }
  const formatoEntero = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0, useGrouping: "always" });
  const formatoDosDecimales = new Intl.NumberFormat("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // 7518237 -> "7.518.237"
  function entero(valor) {
    return formatoEntero.format(valor);
  }
  // 7518237 -> "7,52 millones"
  function millones(valor) {
    return `${formatoDosDecimales.format(valor / 1e6)} millones`;
  }
  // Eje de personas: 7500000 -> "7,5 mill."
  function tickMillones(v) {
    return `${formatoNumero.format(v / 1e6).replace(/,0$/, "")} mill.`;
  }
  // Porcentaje con un decimal: 15.06 -> "15,1 %"
  function porcentaje(valor) {
    return `${formatoNumero.format(valor)}\u00a0%`; // espacio que no se parte: "15,1 %" siempre en una línea
  }
  function valorConUnidad(valor, unidad) {
    return `${formatoNumero.format(valor)} ${unidad}`;
  }
  // Fecha ISO -> "13/12/2026" (hora peninsular)
  function fechaCorta(iso) {
    return new Date(iso).toLocaleDateString("es-ES", {
      day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Madrid",
    });
  }
  function esNoDefinitivo(estado) {
    return Boolean(estado) && estado !== "Definitivo";
  }
  function etiquetaEstado(estado) {
    const span = document.createElement("span");
    span.className = "etiqueta " + String(estado).toLowerCase();
    span.textContent = estado;
    return span;
  }
  // Valor + etiqueta de estado si no es definitivo, como nodo HTML.
  function valorConEstado(punto, unidad) {
    const frag = document.createDocumentFragment();
    frag.append(valorConUnidad(punto.valor, unidad));
    if (esNoDefinitivo(punto.estado)) frag.append(" ", etiquetaEstado(punto.estado));
    return frag;
  }

  // Lee un color definido en el CSS (cambia entre modo claro y oscuro).
  function color(nombre) {
    return getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
  }

  // ---- Carga de datos ----

  async function cargarJSON(ruta) {
    // "no-cache" pide al navegador que compruebe si hay una versión más nueva.
    const respuesta = await fetch(ruta, { cache: "no-cache" });
    if (!respuesta.ok) throw new Error(`${ruta}: HTTP ${respuesta.status}`);
    return respuesta.json();
  }

  function mostrarError(error) {
    console.error(error);
    const aviso = document.createElement("p");
    aviso.className = "error";
    aviso.textContent = `No se han podido cargar los datos (${error.message}). Inténtalo de nuevo más tarde.`;
    document.querySelector("main").prepend(aviso);
  }

  // ---- Bloque de fuente bajo cada gráfica ----
  // filas: [["Fuente:", nodo o texto], ...]
  function pintarFuente(dl, filas) {
    dl.innerHTML = "";
    for (const [titulo, contenido] of filas) {
      const dt = document.createElement("dt");
      dt.textContent = titulo;
      const dd = document.createElement("dd");
      dd.append(contenido);
      dl.append(dt, dd);
    }
  }
  function enlace(url, texto) {
    const a = document.createElement("a");
    a.href = url;
    a.rel = "noopener";
    a.textContent = texto;
    return a;
  }
  // La más reciente de varias fechas ISO.
  function masReciente(fechas) {
    return fechas.filter(Boolean).sort().pop();
  }

  // ---- Botones de periodo ----
  function pintarRangos(contenedor, rangos, alElegir) {
    contenedor.innerHTML = "";
    rangos.forEach((rango, i) => {
      const boton = document.createElement("button");
      boton.type = "button";
      boton.textContent = rango.texto;
      boton.setAttribute("aria-pressed", i === 0 ? "true" : "false");
      boton.addEventListener("click", () => {
        contenedor.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", "false"));
        boton.setAttribute("aria-pressed", "true");
        alElegir(rango);
      });
      contenedor.append(boton);
    });
  }

  // ---- Complementos de Chart.js ----

  // Línea vertical donde está el ratón (ayuda a leer la gráfica).
  const lineaGuia = {
    id: "lineaGuia",
    afterDatasetsDraw(chart) {
      const activo = chart.tooltip && chart.tooltip.getActiveElements();
      if (!activo || !activo.length) return;
      const x = activo[0].element.x;
      const { top, bottom } = chart.chartArea;
      const ctx = chart.ctx;
      ctx.save();
      ctx.strokeStyle = color("--eje-cero");
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
      ctx.restore();
    },
  };

  // Escribe el nombre de cada línea junto a su último punto (además de la leyenda).
  // Si dos etiquetas quedarían montadas, las separa verticalmente.
  const etiquetasFinales = {
    id: "etiquetasFinales",
    afterDatasetsDraw(chart) {
      const ctx = chart.ctx;
      const etiquetas = [];
      chart.data.datasets.forEach((ds, i) => {
        const meta = chart.getDatasetMeta(i);
        if (meta.hidden || !ds.etiquetaFinal) return;
        for (let j = meta.data.length - 1; j >= 0; j--) {
          if (ds.data[j] !== null && ds.data[j] !== undefined) {
            etiquetas.push({ texto: ds.etiquetaFinal, x: meta.data[j].x, y: meta.data[j].y });
            break;
          }
        }
      });
      etiquetas.sort((a, b) => a.y - b.y);
      const separacion = 15;
      for (let i = 1; i < etiquetas.length; i++) {
        if (etiquetas[i].y - etiquetas[i - 1].y < separacion) etiquetas[i].y = etiquetas[i - 1].y + separacion;
      }
      ctx.save();
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.fillStyle = color("--texto");
      ctx.textBaseline = "middle";
      for (const e of etiquetas) ctx.fillText(e.texto, e.x + 10, e.y);
      ctx.restore();
    },
  };

  // Etiquetas del eje horizontal: un año cada 1, 2, 5 o 10, según el espacio.
  function ticksAnuales(fechas) {
    return function (_valor, indice) {
      const pxPorAnyo = this.width / (fechas.length / 12);
      const paso = [1, 2, 5, 10].find((k) => pxPorAnyo * k >= 48) || 20;
      const [a, m] = fechas[indice].split("-");
      return m === "01" && Number(a) % paso === 0 ? a : null;
    };
  }

  // Formato del eje de porcentajes: "4 %", "2,5 %"
  function tickPorcentaje(v) {
    return `${formatoNumero.format(v).replace(/,0$/, "")} %`;
  }

  /*
   * Crea un conjunto de datos de línea para Chart.js a partir de una serie
   * [{fecha, valor, estado}] alineada con `fechas` (valores que faltan = null).
   * El último punto se marca; si no es definitivo, va hueco y con tramo discontinuo.
   */
  function seriePorFechas(puntos, fechas) {
    const porFecha = new Map(puntos.map((p) => [p.fecha, p]));
    return fechas.map((f) => porFecha.get(f) || null);
  }
  function datasetLinea({ etiqueta, puntos, colorVar, unidad, formato }) {
    const serie = color(colorVar);
    const superficie = color("--superficie");
    let ultimo = -1;
    puntos.forEach((p, i) => { if (p) ultimo = i; });
    return {
      label: etiqueta,
      etiquetaFinal: etiqueta,
      unidad,
      formato,
      puntos,
      data: puntos.map((p) => (p ? p.valor : null)),
      borderColor: serie,
      backgroundColor: serie,
      borderWidth: 2,
      borderJoinStyle: "round",
      borderCapStyle: "round",
      tension: 0,
      spanGaps: false,
      pointRadius: puntos.map((_, i) => (i === ultimo ? 4.5 : 0)),
      pointHoverRadius: 4.5,
      pointBackgroundColor: puntos.map((p, i) => (i === ultimo && p && esNoDefinitivo(p.estado) ? superficie : serie)),
      pointBorderColor: serie,
      pointBorderWidth: 2,
      pointHitRadius: 6,
      segment: {
        borderDash: (ctx) => {
          const p = puntos[ctx.p1DataIndex];
          return p && esNoDefinitivo(p.estado) ? [4, 4] : undefined;
        },
      },
    };
  }

  // Opciones comunes de una gráfica de líneas temporal en porcentaje.
  function opcionesLinea(fechas, { leyenda = true, margenDerecho = 0, tickY = tickPorcentaje } = {}) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      layout: { padding: { right: margenDerecho } },
      plugins: {
        legend: {
          display: leyenda,
          align: "start",
          labels: { color: color("--texto"), boxWidth: 14, boxHeight: 2, padding: 14 },
        },
        tooltip: {
          callbacks: {
            title: (items) => conMayuscula(mesLargo(fechas[items[0].dataIndex])),
            label: (item) => {
              const p = item.dataset.puntos[item.dataIndex];
              if (!p) return null;
              const valor = item.dataset.formato ? item.dataset.formato(p.valor) : valorConUnidad(p.valor, item.dataset.unidad);
              const texto = `${item.dataset.label}: ${valor}`;
              return esNoDefinitivo(p.estado) ? `${texto} (${p.estado.toLowerCase()})` : texto;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: color("--borde") },
          ticks: { autoSkip: false, maxRotation: 0, color: color("--texto-2"), callback: ticksAnuales(fechas) },
        },
        y: {
          border: { display: false },
          grid: {
            // La línea del 0 % se ve un poco más marcada que el resto.
            color: (ctx) => (ctx.tick && ctx.tick.value === 0 ? color("--eje-cero") : color("--rejilla")),
          },
          ticks: { color: color("--texto-2"), callback: tickY },
        },
      },
    };
  }

  // Lista de meses consecutivos entre dos fechas "AAAA-MM" (ambas incluidas).
  function mesesEntre(desde, hasta) {
    const lista = [];
    let [a, m] = desde.split("-").map(Number);
    const [af, mf] = hasta.split("-").map(Number);
    while (a < af || (a === af && m <= mf)) {
      lista.push(`${a}-${String(m).padStart(2, "0")}`);
      m += 1;
      if (m > 12) { m = 1; a += 1; }
    }
    return lista;
  }

  // Al cambiar entre modo claro y oscuro, vuelve a dibujar con los nuevos colores.
  function alCambiarTema(funcion) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", funcion);
  }

  window.Indicadores = {
    mesLargo, conMayuscula, numero, entero, millones, tickMillones, porcentaje, valorConUnidad, valorConEstado, fechaCorta,
    esNoDefinitivo, etiquetaEstado, color, cargarJSON, mostrarError,
    pintarFuente, enlace, masReciente, pintarRangos,
    lineaGuia, etiquetasFinales, tickPorcentaje,
    seriePorFechas, datasetLinea, opcionesLinea, mesesEntre, alCambiarTema,
  };
})();
