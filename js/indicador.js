/*
 * Dibuja la página de un indicador a partir de su JSON en /data.
 * Es común a todos los indicadores: cada página solo indica qué JSON leer.
 *
 * La página necesita estos elementos (por id):
 *   destacado, grafica, rangos, fuente, tabla, titulo-tabla
 * y un atributo data-json en <main> con la ruta del fichero.
 */

(function () {
  "use strict";

  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
    "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago",
    "sep", "oct", "nov", "dic"];

  // Rangos de la gráfica: número de años (null = toda la serie).
  const RANGOS = [
    { texto: "10 años", anyos: 10 },
    { texto: "25 años", anyos: 25 },
    { texto: "Toda la serie", anyos: null },
  ];
  const MESES_EN_TABLA = 24;

  const formatoNumero = new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: 1, maximumFractionDigits: 1,
  });

  // "2026-11" -> "noviembre de 2026" / "nov 2026"
  function mesLargo(fecha) {
    const [a, m] = fecha.split("-");
    return `${MESES[Number(m) - 1]} de ${a}`;
  }
  function mesCorto(fecha) {
    const [a, m] = fecha.split("-");
    return `${MESES_CORTOS[Number(m) - 1]} ${a}`;
  }
  function conMayuscula(texto) {
    return texto.charAt(0).toUpperCase() + texto.slice(1);
  }
  function valorConUnidad(valor, unidad) {
    return `${formatoNumero.format(valor)} ${unidad}`;
  }
  // Fecha ISO -> "13/12/2026"
  function fechaCorta(iso) {
    return new Date(iso).toLocaleDateString("es-ES", {
      day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Madrid",
    });
  }
  function esNoDefinitivo(estado) {
    return estado && estado !== "Definitivo";
  }
  function etiquetaEstado(estado) {
    const span = document.createElement("span");
    span.className = "etiqueta " + String(estado).toLowerCase();
    span.textContent = estado;
    return span;
  }
  function color(nombre) {
    return getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
  }

  // ---- Cifra destacada ----
  function pintarDestacado(json) {
    const datos = json.datos;
    const ultimo = datos[datos.length - 1];
    const penultimo = datos[datos.length - 2];
    const caja = document.getElementById("destacado");
    caja.innerHTML = "";

    const cifra = document.createElement("span");
    cifra.className = "cifra";
    cifra.textContent = valorConUnidad(ultimo.valor, json.unidad);

    const contexto = document.createElement("span");
    contexto.className = "contexto";
    contexto.append(conMayuscula(mesLargo(ultimo.fecha)) + " ");
    if (esNoDefinitivo(ultimo.estado)) contexto.append(etiquetaEstado(ultimo.estado));
    if (penultimo) {
      contexto.append(` · Mes anterior: ${valorConUnidad(penultimo.valor, json.unidad)} (${mesLargo(penultimo.fecha)})`);
    }
    caja.append(cifra, contexto);
  }

  // ---- Fuente y fechas ----
  function pintarFuente(json) {
    const f = json.fuente;
    const ultimo = json.datos[json.datos.length - 1];
    const dl = document.getElementById("fuente");
    dl.innerHTML = "";
    const filas = [
      ["Fuente:", () => {
        const a = document.createElement("a");
        a.href = f.url;
        a.rel = "noopener";
        a.textContent = `${f.organismo}, serie ${f.serie}`;
        return a;
      }],
      ["Último dato:", () => mesLargo(ultimo.fecha) + (esNoDefinitivo(ultimo.estado) ? ` (${ultimo.estado.toLowerCase()})` : "")],
      ["Última actualización:", () => fechaCorta(json.ultima_actualizacion)],
    ];
    for (const [titulo, contenido] of filas) {
      const dt = document.createElement("dt");
      dt.textContent = titulo;
      const dd = document.createElement("dd");
      dd.append(contenido());
      dl.append(dt, dd);
    }
  }

  // ---- Tabla (últimos meses, el más reciente arriba) ----
  function pintarTabla(json) {
    const ultimos = json.datos.slice(-MESES_EN_TABLA).reverse();
    document.getElementById("titulo-tabla").textContent = `Últimos ${ultimos.length} meses`;
    const cuerpo = document.querySelector("#tabla tbody");
    cuerpo.innerHTML = "";
    for (const p of ultimos) {
      const tr = document.createElement("tr");
      const mes = document.createElement("td");
      mes.textContent = conMayuscula(mesLargo(p.fecha));
      const valor = document.createElement("td");
      valor.className = "num";
      valor.textContent = valorConUnidad(p.valor, json.unidad);
      const estado = document.createElement("td");
      estado.append(esNoDefinitivo(p.estado) ? etiquetaEstado(p.estado) : p.estado);
      tr.append(mes, valor, estado);
      cuerpo.append(tr);
    }
  }

  // ---- Gráfica ----

  // Dibuja una línea vertical donde está el ratón (ayuda a leer la gráfica).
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

  function recortar(datos, anyos) {
    if (!anyos) return datos;
    return datos.slice(-anyos * 12);
  }

  function crearGrafica(json, lienzo) {
    let grafica = null;

    function configuracion(puntos) {
      const n = puntos.length;
      const anyosVisibles = n / 12;
      const serie = color("--serie-1");
      const superficie = color("--superficie");
      const ultimo = n - 1;
      const ultimoProvisional = esNoDefinitivo(puntos[ultimo].estado);

      return {
        type: "line",
        data: {
          labels: puntos.map((p) => p.fecha),
          datasets: [{
            label: json.indicador,
            data: puntos.map((p) => p.valor),
            borderColor: serie,
            borderWidth: 2,
            borderJoinStyle: "round",
            borderCapStyle: "round",
            tension: 0,
            // Solo se marca el último punto. Si no es definitivo, va hueco.
            pointRadius: puntos.map((_, i) => (i === ultimo ? 5 : 0)),
            pointHoverRadius: 5,
            pointBackgroundColor: puntos.map((p, i) =>
              i === ultimo && ultimoProvisional ? superficie : serie),
            pointBorderColor: serie,
            pointBorderWidth: 2,
            pointHitRadius: 6,
            // El tramo que llega a un dato no definitivo va discontinuo.
            segment: {
              borderDash: (ctx) => (esNoDefinitivo(puntos[ctx.p1DataIndex].estado) ? [4, 4] : undefined),
            },
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              displayColors: false,
              callbacks: {
                title: (items) => conMayuscula(mesLargo(puntos[items[0].dataIndex].fecha)),
                label: (item) => {
                  const p = puntos[item.dataIndex];
                  const texto = valorConUnidad(p.valor, json.unidad);
                  return esNoDefinitivo(p.estado) ? `${texto} (${p.estado.toLowerCase()})` : texto;
                },
              },
            },
          },
          scales: {
            x: {
              grid: { display: false },
              border: { color: color("--borde") },
              ticks: {
                autoSkip: false,
                maxRotation: 0,
                color: color("--texto-2"),
                // Se escribe el año cada 1, 2, 5 o 10 años, según el espacio
                // disponible (en el móvil caben menos etiquetas).
                callback: function (_valor, indice) {
                  const pxPorAnyo = this.width / anyosVisibles;
                  const paso = [1, 2, 5, 10].find((k) => pxPorAnyo * k >= 48) || 20;
                  const [a, m] = puntos[indice].fecha.split("-");
                  return m === "01" && Number(a) % paso === 0 ? a : null;
                },
              },
            },
            y: {
              border: { display: false },
              grid: {
                // La línea del 0 % se ve un poco más marcada que el resto.
                color: (ctx) => (ctx.tick && ctx.tick.value === 0 ? color("--eje-cero") : color("--rejilla")),
                lineWidth: 1,
              },
              ticks: {
                color: color("--texto-2"),
                callback: (v) => `${formatoNumero.format(v).replace(",0", "")} ${json.unidad}`,
              },
            },
          },
        },
        plugins: [lineaGuia],
      };
    }

    function dibujar(anyos) {
      const puntos = recortar(json.datos, anyos);
      if (grafica) grafica.destroy();
      grafica = new Chart(lienzo, configuracion(puntos));
      const primero = puntos[0].fecha;
      const ultimo = puntos[puntos.length - 1].fecha;
      lienzo.setAttribute("aria-label",
        `Gráfica de líneas: ${json.indicador}, de ${mesLargo(primero)} a ${mesLargo(ultimo)}. ` +
        `Último valor: ${valorConUnidad(json.datos[json.datos.length - 1].valor, json.unidad)}. ` +
        "Los datos de los últimos meses están en la tabla de abajo.");
    }

    return { dibujar };
  }

  function pintarRangos(contenedor, alElegir) {
    contenedor.innerHTML = "";
    RANGOS.forEach((rango, i) => {
      const boton = document.createElement("button");
      boton.type = "button";
      boton.textContent = rango.texto;
      boton.setAttribute("aria-pressed", i === 0 ? "true" : "false");
      boton.addEventListener("click", () => {
        contenedor.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", "false"));
        boton.setAttribute("aria-pressed", "true");
        alElegir(rango.anyos);
      });
      contenedor.append(boton);
    });
  }

  // ---- Arranque ----
  async function iniciar() {
    const main = document.querySelector("main");
    const ruta = main.dataset.json;
    try {
      // "no-cache" pide al navegador que compruebe si hay una versión más nueva.
      const respuesta = await fetch(ruta, { cache: "no-cache" });
      if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
      const json = await respuesta.json();
      if (!json.datos || !json.datos.length) throw new Error("el fichero no contiene datos");

      pintarDestacado(json);
      pintarFuente(json);
      pintarTabla(json);

      const grafica = crearGrafica(json, document.getElementById("grafica"));
      let rangoActual = RANGOS[0].anyos;
      pintarRangos(document.getElementById("rangos"), (anyos) => {
        rangoActual = anyos;
        grafica.dibujar(anyos);
      });
      grafica.dibujar(rangoActual);

      // Si el usuario cambia entre modo claro y oscuro, se redibuja con los nuevos colores.
      window.matchMedia("(prefers-color-scheme: dark)")
        .addEventListener("change", () => grafica.dibujar(rangoActual));
    } catch (error) {
      console.error(error);
      const aviso = document.createElement("p");
      aviso.className = "error";
      aviso.textContent = `No se han podido cargar los datos (${error.message}). Inténtalo de nuevo más tarde.`;
      main.prepend(aviso);
    }
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
