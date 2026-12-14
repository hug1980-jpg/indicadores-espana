/*
 * Página de IPC: general, subyacente y grupos.
 * Lee data/ipc.json, data/ipc_subyacente.json y data/ipc_grupos.json.
 */

(function () {
  "use strict";

  const I = window.Indicadores;
  const GRUPO_POR_DEFECTO = "IPC290762"; // Vivienda, agua, electricidad, gas y otros combustibles
  const MESES_EN_TABLA = 24;

  // Nombre corto para escribir junto a la línea: lo que va antes de la primera coma.
  function nombreCorto(nombre) {
    const corto = nombre.split(",")[0];
    return corto.length > 24 ? corto.slice(0, 23) + "…" : corto;
  }

  // Parte un texto largo en varias líneas de como mucho `max` caracteres.
  function partirTexto(texto, max) {
    const lineas = [];
    let actual = "";
    for (const palabra of texto.split(" ")) {
      if (actual && (actual + " " + palabra).length > max) {
        lineas.push(actual);
        actual = palabra;
      } else {
        actual = actual ? actual + " " + palabra : palabra;
      }
    }
    if (actual) lineas.push(actual);
    return lineas;
  }

  function ultimo(datos) { return datos[datos.length - 1]; }
  function puntoEn(datos, fecha) { return datos.find((p) => p.fecha === fecha) || null; }
  function anchoEstrecho() { return window.innerWidth < 560; }

  // ---- 1. Cifras destacadas ----
  function pintarDestacado(general, subyacente) {
    const caja = document.getElementById("destacado");
    caja.innerHTML = "";
    for (const [titulo, json] of [["IPC general", general], ["IPC subyacente", subyacente]]) {
      const u = ultimo(json.datos);
      const anterior = json.datos[json.datos.length - 2];
      const bloque = document.createElement("div");
      bloque.className = "cifra-bloque";
      const t = document.createElement("div");
      t.className = "cifra-titulo";
      t.textContent = titulo;
      const c = document.createElement("div");
      c.className = "cifra";
      c.textContent = I.valorConUnidad(u.valor, json.unidad);
      const ctx = document.createElement("div");
      ctx.className = "contexto";
      ctx.append(I.conMayuscula(I.mesLargo(u.fecha)) + " ");
      if (I.esNoDefinitivo(u.estado)) ctx.append(I.etiquetaEstado(u.estado));
      const prev = document.createElement("div");
      prev.className = "contexto";
      prev.textContent = `Mes anterior: ${I.valorConUnidad(anterior.valor, json.unidad)}`;
      bloque.append(t, c, ctx, prev);
      caja.append(bloque);
    }
  }

  // ---- 2. Gráfica general + subyacente ----
  function graficaPrincipal(general, subyacente) {
    const lienzo = document.getElementById("grafica-principal");
    const finGeneral = ultimo(general.datos).fecha;
    const finSub = ultimo(subyacente.datos).fecha;
    const fin = finGeneral > finSub ? finGeneral : finSub;
    const todas = I.mesesEntre(general.datos[0].fecha, fin);
    const rangos = [
      { texto: "10 años", meses: 120 },
      { texto: "25 años", meses: 300 },
      { texto: "Toda la serie", meses: null },
    ];
    let grafica = null;
    let rangoActual = rangos[0];

    function dibujar() {
      const fechas = rangoActual.meses ? todas.slice(-rangoActual.meses) : todas;
      const conEtiquetas = !anchoEstrecho();
      const datasets = [
        I.datasetLinea({ etiqueta: "General", puntos: I.seriePorFechas(general.datos, fechas), colorVar: "--serie-1", unidad: "%" }),
        I.datasetLinea({ etiqueta: "Subyacente", puntos: I.seriePorFechas(subyacente.datos, fechas), colorVar: "--serie-2", unidad: "%" }),
      ];
      if (!conEtiquetas) datasets.forEach((d) => { d.etiquetaFinal = null; });
      if (grafica) grafica.destroy();
      grafica = new Chart(lienzo, {
        type: "line",
        data: { labels: fechas, datasets },
        options: I.opcionesLinea(fechas, { margenDerecho: conEtiquetas ? 84 : 0 }),
        plugins: [I.lineaGuia, I.etiquetasFinales],
      });
      lienzo.setAttribute("aria-label",
        `Gráfica de líneas de la variación anual del IPC general y del IPC subyacente, de ${I.mesLargo(fechas[0])} ` +
        `a ${I.mesLargo(fin)}. Los valores de los últimos meses están en la tabla de esta página.`);
      document.getElementById("nota-subyacente").hidden = fechas[0] >= subyacente.datos[0].fecha;
    }

    I.pintarRangos(document.getElementById("rangos-principal"), rangos, (r) => { rangoActual = r; dibujar(); });
    dibujar();

    const u = ultimo(general.datos);
    I.pintarFuente(document.getElementById("fuente-principal"), [
      ["Fuente:", fuenteDoble(general, subyacente)],
      ["Último dato:", I.mesLargo(u.fecha) + (I.esNoDefinitivo(u.estado) ? ` (${u.estado.toLowerCase()})` : "")],
      ["Última actualización:", I.fechaCorta(I.masReciente([general.ultima_actualizacion, subyacente.ultima_actualizacion]))],
    ]);
    return dibujar;
  }

  function fuenteDoble(general, subyacente) {
    const frag = document.createDocumentFragment();
    frag.append("INE. General: ",
      I.enlace(general.fuente.url, `tabla ${general.fuente.tabla}`), ` (serie ${general.fuente.serie}). Subyacente: `,
      I.enlace(subyacente.fuente.url, `tabla ${subyacente.fuente.tabla}`), ` (serie ${subyacente.fuente.serie}).`);
    return frag;
  }

  // ---- 3. Barras por grupos (último mes) ----

  // Línea de referencia vertical (IPC general del mismo mes), con su nombre y valor.
  function lineaReferencia(valor, texto) {
    return {
      id: "lineaReferencia",
      afterDatasetsDraw(chart) {
        const x = chart.scales.x.getPixelForValue(valor);
        const { top, bottom } = chart.chartArea;
        const ctx = chart.ctx;
        ctx.save();
        ctx.strokeStyle = I.color("--texto-2");
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(x, top - 4);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = "600 12px system-ui, sans-serif";
        ctx.fillStyle = I.color("--texto-2");
        ctx.textBaseline = "bottom";
        const ancho = ctx.measureText(texto).width;
        const xTexto = Math.min(x - ancho / 2, chart.chartArea.right - ancho);
        ctx.fillText(texto, Math.max(xTexto, chart.chartArea.left), top - 8);
        ctx.restore();
      },
    };
  }

  // Escribe el valor al final de cada barra.
  const valoresBarras = {
    id: "valoresBarras",
    afterDatasetsDraw(chart) {
      const ctx = chart.ctx;
      const ds = chart.data.datasets[0];
      const meta = chart.getDatasetMeta(0);
      ctx.save();
      ctx.font = "12px system-ui, sans-serif";
      ctx.fillStyle = I.color("--texto");
      ctx.textBaseline = "middle";
      meta.data.forEach((barra, i) => {
        const v = ds.data[i];
        const texto = I.valorConUnidad(v, "%");
        ctx.textAlign = v >= 0 ? "left" : "right";
        ctx.fillText(texto, barra.x + (v >= 0 ? 6 : -6), barra.y);
      });
      ctx.restore();
    },
  };

  // En pantallas estrechas, escribe el nombre de cada grupo encima de su barra.
  function nombresEncima(filas) {
    return {
      id: "nombresEncima",
      afterDatasetsDraw(chart) {
        if (!chart.options.estrecho) return;
        const ctx = chart.ctx;
        const meta = chart.getDatasetMeta(0);
        ctx.save();
        ctx.font = "12px system-ui, sans-serif";
        ctx.fillStyle = I.color("--texto");
        ctx.textBaseline = "bottom";
        ctx.textAlign = "left";
        const ancho = chart.chartArea.right - chart.chartArea.left;
        meta.data.forEach((barra, i) => {
          let texto = filas[i].serie.nombre;
          while (ctx.measureText(texto).width > ancho && texto.length > 4) texto = texto.slice(0, -2).trimEnd() + "…";
          // Fondo detrás del texto para que la línea de referencia no lo tape.
          ctx.fillStyle = I.color("--superficie");
          ctx.fillRect(chart.chartArea.left, barra.y - 24, ctx.measureText(texto).width + 4, 15);
          ctx.fillStyle = I.color("--texto");
          ctx.fillText(texto, chart.chartArea.left, barra.y - 9);
        });
        ctx.restore();
      },
    };
  }

  function graficaGrupos(grupos, general) {
    const lienzo = document.getElementById("grafica-grupos");
    const mes = grupos.fecha_ultimo_dato;
    const filas = grupos.series
      .map((s) => ({ serie: s, punto: puntoEn(s.datos, mes) }))
      .filter((f) => f.punto)
      .sort((a, b) => b.punto.valor - a.punto.valor);
    const generalMes = puntoEn(general.datos, mes);
    let grafica = null;

    document.getElementById("titulo-grupos").textContent =
      `Por grupos de gasto, ${I.mesLargo(mes)}`;
    function dibujar() {
      const estrecho = anchoEstrecho();
      // En móvil el nombre va encima de cada barra, así que cada fila necesita más alto.
      document.getElementById("contenedor-grupos").style.height = `${filas.length * (estrecho ? 50 : 40) + 60}px`;
      const valores = filas.map((f) => f.punto.valor);
      const minimo = Math.min(0, ...valores);
      const maximo = Math.max(0, ...valores, generalMes ? generalMes.valor : 0);
      if (grafica) grafica.destroy();
      grafica = new Chart(lienzo, {
        type: "bar",
        data: {
          labels: filas.map((f) => partirTexto(f.serie.nombre, 34)),
          datasets: [{
            data: valores,
            backgroundColor: I.color("--serie-3"),
            maxBarThickness: estrecho ? 14 : 20,
            borderRadius: 4,
            borderSkipped: "start", // esquinas redondeadas solo en el extremo del dato
          }],
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          layout: { padding: { top: 22, right: 52, left: minimo < 0 ? 40 : 0 } },
          estrecho,
          plugins: {
            legend: { display: false },
            tooltip: {
              displayColors: false,
              callbacks: {
                title: (items) => filas[items[0].dataIndex].serie.nombre,
                label: (item) => {
                  const p = filas[item.dataIndex].punto;
                  const texto = `${I.valorConUnidad(p.valor, "%")} (${I.mesLargo(p.fecha)})`;
                  return I.esNoDefinitivo(p.estado) ? `${texto}, ${p.estado.toLowerCase()}` : texto;
                },
              },
            },
          },
          scales: {
            x: {
              suggestedMin: minimo,
              suggestedMax: maximo,
              border: { display: false },
              grid: { color: (ctx) => (ctx.tick && ctx.tick.value === 0 ? I.color("--eje-cero") : I.color("--rejilla")) },
              ticks: { color: I.color("--texto-2"), callback: I.tickPorcentaje },
            },
            y: {
              grid: { display: false },
              border: { display: false },
              ticks: { display: !estrecho, autoSkip: false, color: I.color("--texto"), font: { size: 12 } },
            },
          },
        },
        // Orden de dibujo: primero la línea de referencia; encima, los textos.
        plugins: (generalMes
          ? [lineaReferencia(generalMes.valor, `IPC general: ${I.valorConUnidad(generalMes.valor, "%")}`)]
          : []).concat([valoresBarras, nombresEncima(filas)]),
      });
      lienzo.setAttribute("aria-label",
        `Gráfica de barras con la variación anual del IPC de cada grupo de gasto en ${I.mesLargo(mes)}. ` +
        filas.map((f) => `${f.serie.nombre}: ${I.valorConUnidad(f.punto.valor, "%")}`).join(". ") + ".");
    }
    dibujar();

    I.pintarFuente(document.getElementById("fuente-grupos"), [
      ["Fuente:", fuenteGrupos(grupos)],
      ["Último dato:", I.mesLargo(mes) + (I.esNoDefinitivo(grupos.estado_ultimo_dato) ? ` (${grupos.estado_ultimo_dato.toLowerCase()})` : "")],
      ["Última actualización:", I.fechaCorta(grupos.ultima_actualizacion)],
    ]);
    return dibujar;
  }

  function fuenteGrupos(grupos) {
    const frag = document.createDocumentFragment();
    frag.append("INE, ", I.enlace(grupos.fuente.url, `tabla ${grupos.fuente.tabla}`), " (grupos ECOICOP v2)");
    return frag;
  }

  // ---- 4. Evolución de un grupo frente al general ----
  function graficaGrupo(grupos, general) {
    const lienzo = document.getElementById("grafica-grupo");
    const selector = document.getElementById("selector-grupo");
    const rangos = [
      { texto: "10 años", meses: 120 },
      { texto: "Desde 2002", meses: null },
    ];
    let rangoActual = rangos[0];
    let grafica = null;

    selector.innerHTML = "";
    for (const s of grupos.series) {
      const opcion = document.createElement("option");
      opcion.value = s.serie;
      opcion.textContent = s.nombre;
      if (s.serie === GRUPO_POR_DEFECTO) opcion.selected = true;
      selector.append(opcion);
    }

    function dibujar() {
      const grupo = grupos.series.find((s) => s.serie === selector.value) || grupos.series[0];
      const fin = [ultimo(grupo.datos).fecha, ultimo(general.datos).fecha].sort().pop();
      const todas = I.mesesEntre(grupo.datos[0].fecha, fin);
      const fechas = rangoActual.meses ? todas.slice(-rangoActual.meses) : todas;
      const conEtiquetas = !anchoEstrecho();
      const datasets = [
        I.datasetLinea({ etiqueta: "IPC general", puntos: I.seriePorFechas(general.datos, fechas), colorVar: "--serie-1", unidad: "%" }),
        I.datasetLinea({ etiqueta: conEtiquetas ? grupo.nombre : nombreCorto(grupo.nombre), puntos: I.seriePorFechas(grupo.datos, fechas), colorVar: "--serie-3", unidad: "%" }),
      ];
      datasets[1].etiquetaFinal = nombreCorto(grupo.nombre);
      if (!conEtiquetas) datasets.forEach((d) => { d.etiquetaFinal = null; });
      if (grafica) grafica.destroy();
      grafica = new Chart(lienzo, {
        type: "line",
        data: { labels: fechas, datasets },
        options: I.opcionesLinea(fechas, { margenDerecho: conEtiquetas ? 150 : 0 }),
        plugins: [I.lineaGuia, I.etiquetasFinales],
      });
      lienzo.setAttribute("aria-label",
        `Gráfica de líneas de la variación anual del grupo ${grupo.nombre} y del IPC general, ` +
        `de ${I.mesLargo(fechas[0])} a ${I.mesLargo(fin)}.`);

      const u = ultimo(grupo.datos);
      I.pintarFuente(document.getElementById("fuente-grupo"), [
        ["Fuente:", (() => {
          const frag = document.createDocumentFragment();
          frag.append("INE. Grupo: ", I.enlace(grupos.fuente.url, `tabla ${grupos.fuente.tabla}`),
            ` (serie ${grupo.serie}). General: `, I.enlace(general.fuente.url, `tabla ${general.fuente.tabla}`),
            ` (serie ${general.fuente.serie}).`);
          return frag;
        })()],
        ["Último dato del grupo:", I.mesLargo(u.fecha) + (I.esNoDefinitivo(u.estado) ? ` (${u.estado.toLowerCase()})` : "")],
        ["Última actualización:", I.fechaCorta(I.masReciente([grupos.ultima_actualizacion, general.ultima_actualizacion]))],
      ]);
    }

    selector.addEventListener("change", dibujar);
    I.pintarRangos(document.getElementById("rangos-grupo"), rangos, (r) => { rangoActual = r; dibujar(); });
    dibujar();
    return dibujar;
  }

  // ---- 5. Tabla de los últimos meses ----
  function pintarTabla(general, subyacente) {
    const fechas = general.datos.slice(-MESES_EN_TABLA).map((p) => p.fecha).reverse();
    document.getElementById("titulo-tabla").textContent = `Últimos ${fechas.length} meses`;
    const cuerpo = document.querySelector("#tabla tbody");
    cuerpo.innerHTML = "";
    for (const fecha of fechas) {
      const tr = document.createElement("tr");
      const mes = document.createElement("td");
      mes.textContent = I.conMayuscula(I.mesLargo(fecha));
      tr.append(mes);
      for (const json of [general, subyacente]) {
        const td = document.createElement("td");
        td.className = "num";
        const p = puntoEn(json.datos, fecha);
        td.append(p ? I.valorConEstado(p, json.unidad) : "—");
        tr.append(td);
      }
      cuerpo.append(tr);
    }
  }

  // ---- Arranque ----
  async function iniciar() {
    try {
      const [general, subyacente, grupos] = await Promise.all([
        I.cargarJSON("data/ipc.json"),
        I.cargarJSON("data/ipc_subyacente.json"),
        I.cargarJSON("data/ipc_grupos.json"),
      ]);
      pintarDestacado(general, subyacente);
      pintarTabla(general, subyacente);
      const redibujos = [
        graficaPrincipal(general, subyacente),
        graficaGrupos(grupos, general),
        graficaGrupo(grupos, general),
      ];
      I.alCambiarTema(() => redibujos.forEach((f) => f()));
      // Al pasar de pantalla ancha a estrecha (o al revés) cambian las etiquetas.
      let estrechoAntes = anchoEstrecho();
      window.addEventListener("resize", () => {
        if (anchoEstrecho() !== estrechoAntes) {
          estrechoAntes = anchoEstrecho();
          redibujos.forEach((f) => f());
        }
      });
    } catch (error) {
      I.mostrarError(error);
    }
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
