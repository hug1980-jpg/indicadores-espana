/*
 * Página de Inmigración: residentes extranjeros (INE) y afiliados extranjeros
 * a la Seguridad Social.
 * Lee data/inmigracion_residentes.json, data/inmigracion_residentes_nacionalidades.json
 * y data/inmigracion_afiliados.json.
 */

(function () {
  "use strict";

  const I = window.Indicadores;
  const TOP = 10;

  function ultimo(datos) { return datos[datos.length - 1]; }
  function anchoEstrecho() { return window.innerWidth < 560; }
  function pct(parte, total) { return (100 * parte) / total; }

  // "2026-10" -> "1 de octubre de 2026" (dato a día 1) o "octubre de 2026" (media mensual)
  function fechaReferencia(fecha, tipo) {
    return tipo === "dia_1" ? `1 de ${I.mesLargo(fecha)}` : I.mesLargo(fecha);
  }
  function estadoTexto(estado) {
    return I.esNoDefinitivo(estado) ? ` (${estado.toLowerCase()})` : "";
  }

  // ---- 1. Tarjetas de último dato ----
  function pintarTarjetas(residentes, afiliados) {
    const caja = document.getElementById("destacado");
    caja.innerHTML = "";
    const r = ultimo(residentes.datos);
    const a = ultimo(afiliados.datos);
    const tarjetas = [
      {
        titulo: "Extranjeros residentes",
        cifra: I.millones(r.valor),
        exacto: `${I.entero(r.valor)} personas`,
        cuota: `${I.porcentaje(pct(r.valor, r.total))} de la población residente`,
        referencia: `A ${fechaReferencia(r.fecha, "dia_1")}`,
        estado: r.estado,
        publicacion: `Publicado por el INE el ${I.fechaCorta(residentes.fecha_publicacion)}`,
      },
      {
        titulo: "Afiliados extranjeros a la Seguridad Social",
        cifra: I.millones(a.valor),
        exacto: `${I.entero(a.valor)} afiliaciones`,
        cuota: `${I.porcentaje(pct(a.valor, a.total))} del total de afiliados`,
        referencia: `Media de ${fechaReferencia(a.fecha, "media_mensual")}`,
        estado: null,
        publicacion: `Publicado por la Seguridad Social el ${I.fechaCorta(afiliados.fecha_publicacion)}`,
      },
    ];
    for (const t of tarjetas) {
      const bloque = document.createElement("div");
      bloque.className = "cifra-bloque";
      const titulo = document.createElement("div");
      titulo.className = "cifra-titulo";
      titulo.textContent = t.titulo;
      const cifra = document.createElement("div");
      cifra.className = "cifra";
      cifra.textContent = t.cifra;
      const lineas = [t.exacto, t.cuota].map((texto) => {
        const d = document.createElement("div");
        d.className = "contexto";
        d.textContent = texto;
        return d;
      });
      const ref = document.createElement("div");
      ref.className = "contexto";
      ref.append(t.referencia + " ");
      if (I.esNoDefinitivo(t.estado)) ref.append(I.etiquetaEstado(t.estado));
      const pub = document.createElement("div");
      pub.className = "contexto";
      pub.textContent = t.publicacion;
      bloque.append(titulo, cifra, ...lineas, ref, pub);
      caja.append(bloque);
    }
  }

  // ---- 2. Gráfica de evolución: residentes y afiliados ----
  function graficaEvolucion(residentes, afiliados) {
    const lienzo = document.getElementById("grafica-evolucion");
    const fin = [ultimo(residentes.datos).fecha, ultimo(afiliados.datos).fecha].sort().pop();
    const rangos = [
      { texto: "Desde 2022", desde: afiliados.datos[0].fecha },
      { texto: "Desde 2002", desde: residentes.datos[0].fecha },
    ];
    let rango = rangos[0];
    let grafica = null;

    function dibujar() {
      const fechas = I.mesesEntre(rango.desde, fin);
      const conEtiquetas = !anchoEstrecho();
      const res = I.datasetLinea({
        etiqueta: "Residentes", puntos: I.seriePorFechas(residentes.datos, fechas),
        colorVar: "--serie-1", formato: I.entero,
      });
      // Los residentes tienen un dato cada 3 o 6 meses: se unen los puntos y se marca cada dato.
      const superficie = I.color("--superficie");
      const azul = I.color("--serie-1");
      res.spanGaps = true;
      res.pointRadius = res.puntos.map((p) => (p ? 2.5 : 0));
      res.pointBackgroundColor = res.puntos.map((p) => (p && I.esNoDefinitivo(p.estado) ? superficie : azul));
      const afi = I.datasetLinea({
        etiqueta: "Afiliados", puntos: I.seriePorFechas(afiliados.datos, fechas),
        colorVar: "--serie-2", formato: I.entero,
      });
      const datasets = [res, afi];
      if (!conEtiquetas) datasets.forEach((d) => { d.etiquetaFinal = null; });
      const opciones = I.opcionesLinea(fechas, { margenDerecho: conEtiquetas ? 84 : 0, tickY: I.tickMillones });
      opciones.scales.y.beginAtZero = true;
      if (grafica) grafica.destroy();
      grafica = new Chart(lienzo, { type: "line", data: { labels: fechas, datasets }, options: opciones,
        plugins: [I.lineaGuia, I.etiquetasFinales] });
      lienzo.setAttribute("aria-label",
        `Gráfica de líneas con los extranjeros residentes y los afiliados extranjeros desde ${I.mesLargo(fechas[0])}. ` +
        "Los valores de los últimos meses están en las tablas de esta página.");
      document.getElementById("nota-afiliados-2022").hidden = rango.desde >= afiliados.datos[0].fecha;
    }

    I.pintarRangos(document.getElementById("rangos-evolucion"), rangos, (r) => { rango = r; dibujar(); });
    dibujar();

    const r = ultimo(residentes.datos);
    const a = ultimo(afiliados.datos);
    I.pintarFuente(document.getElementById("fuente-evolucion"), [
      ["Fuente:", fuenteDoble(residentes, afiliados)],
      ["Último dato:", `residentes, ${fechaReferencia(r.fecha, "dia_1")}${estadoTexto(r.estado)}; ` +
        `afiliados, media de ${I.mesLargo(a.fecha)}`],
      ["Publicación:", `INE ${I.fechaCorta(residentes.fecha_publicacion)}; Seguridad Social ${I.fechaCorta(afiliados.fecha_publicacion)}`],
      ["Última actualización:", I.fechaCorta(I.masReciente([residentes.ultima_actualizacion, afiliados.ultima_actualizacion]))],
    ]);
    return dibujar;
  }

  function fuenteDoble(residentes, afiliados) {
    const frag = document.createDocumentFragment();
    frag.append("residentes: INE, ECP, ", I.enlace(residentes.fuente.url, `tabla ${residentes.fuente.tabla}`),
      ` (series ${residentes.fuente.series.extranjeros} y ${residentes.fuente.series.total}). Afiliados: `,
      I.enlace(afiliados.fuente.url, "Seguridad Social, afiliados medios extranjeros"), ".");
    return frag;
  }

  // ---- 3. Nacionalidades: top 10 + «Otras» ----

  // Ranking del último dato: los TOP primeros países y el resto agrupado en «Otras».
  function ranking(paises, total) {
    const ordenados = paises.filter((p) => p.valor > 0).sort((a, b) => b.valor - a.valor);
    const top = ordenados.slice(0, TOP);
    const resto = total - top.reduce((s, p) => s + p.valor, 0);
    return top.map((p) => ({ ...p, otras: false })).concat([{ nombre: "Otras nacionalidades", valor: resto, otras: true }]);
  }

  // Escribe número y porcentaje al final de cada barra.
  function valoresBarras(filas, total) {
    return {
      id: "valoresBarras",
      afterDatasetsDraw(chart) {
        const ctx = chart.ctx;
        const meta = chart.getDatasetMeta(0);
        const estrecho = anchoEstrecho();
        ctx.save();
        ctx.font = "12px system-ui, sans-serif";
        ctx.fillStyle = I.color("--texto");
        ctx.textBaseline = "middle";
        meta.data.forEach((barra, i) => {
          const f = filas[i];
          const cantidad = estrecho ? I.millones(f.valor).replace(" millones", " M") : I.entero(f.valor);
          ctx.fillText(`${cantidad} (${I.porcentaje(pct(f.valor, total))})`, barra.x + 6, barra.y);
        });
        ctx.restore();
      },
    };
  }

  // En móvil, el nombre va encima de cada barra.
  function nombresEncima(filas) {
    return {
      id: "nombresEncima",
      afterDatasetsDraw(chart) {
        if (!anchoEstrecho()) return;
        const ctx = chart.ctx;
        const meta = chart.getDatasetMeta(0);
        ctx.save();
        ctx.font = "12px system-ui, sans-serif";
        ctx.fillStyle = I.color("--texto");
        ctx.textBaseline = "bottom";
        meta.data.forEach((barra, i) => ctx.fillText(filas[i].nombre, chart.chartArea.left, barra.y - 8));
        ctx.restore();
      },
    };
  }

  function graficaBarras({ lienzo, contenedor, filas, total, colorVar, descripcion }) {
    let grafica = null;
    function dibujar() {
      const estrecho = anchoEstrecho();
      contenedor.style.height = `${filas.length * (estrecho ? 46 : 34) + 50}px`;
      const color = I.color(colorVar);
      const gris = I.color("--neutro");
      if (grafica) grafica.destroy();
      grafica = new Chart(lienzo, {
        type: "bar",
        data: {
          labels: filas.map((f) => f.nombre),
          datasets: [{
            data: filas.map((f) => f.valor),
            backgroundColor: filas.map((f) => (f.otras ? gris : color)),
            maxBarThickness: estrecho ? 14 : 20,
            borderRadius: 4,
            borderSkipped: "start",
          }],
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          layout: { padding: { right: estrecho ? 96 : 140 } },
          plugins: {
            legend: { display: false },
            tooltip: {
              displayColors: false,
              callbacks: {
                label: (item) => {
                  const f = filas[item.dataIndex];
                  return `${I.entero(f.valor)} (${I.porcentaje(pct(f.valor, total))} de los extranjeros)`;
                },
              },
            },
          },
          scales: {
            x: {
              beginAtZero: true,
              border: { display: false },
              grid: { color: I.color("--rejilla") },
              ticks: { color: I.color("--texto-2"), callback: I.tickMillones, maxTicksLimit: estrecho ? 4 : 8 },
            },
            y: {
              grid: { display: false },
              border: { display: false },
              ticks: { display: !estrecho, autoSkip: false, color: I.color("--texto"), font: { size: 12 } },
            },
          },
        },
        plugins: [valoresBarras(filas, total), nombresEncima(filas)],
      });
      lienzo.setAttribute("aria-label", descripcion + " " +
        filas.map((f) => `${f.nombre}: ${I.entero(f.valor)}`).join(". ") + ".");
    }
    dibujar();
    return dibujar;
  }

  function barrasResidentes(nac) {
    const fecha = nac.fecha_ultimo_dato;
    const total = nac.total_extranjeros.find((p) => p.fecha === fecha).valor;
    const paises = nac.series.map((s) => {
      const p = s.datos.find((d) => d.fecha === fecha);
      return { nombre: s.pais, valor: p ? p.valor : 0 };
    });
    const filas = ranking(paises, total);
    document.getElementById("titulo-nac-residentes").textContent =
      `Residentes extranjeros por nacionalidad, a ${fechaReferencia(fecha, "dia_1")}`;
    I.pintarFuente(document.getElementById("fuente-nac-residentes"), [
      ["Fuente:", (() => {
        const f = document.createDocumentFragment();
        f.append("INE, ECP, ", I.enlace(nac.fuente.url, `tabla ${nac.fuente.tabla}`), ".");
        return f;
      })()],
      ["Fecha del dato:", `${fechaReferencia(fecha, "dia_1")}${estadoTexto(nac.estado_ultimo_dato)}`],
      ["Publicación:", nac.fecha_publicacion ? I.fechaCorta(nac.fecha_publicacion) : "no disponible"],
      ["Última actualización:", I.fechaCorta(nac.ultima_actualizacion)],
    ]);
    return graficaBarras({
      lienzo: document.getElementById("grafica-nac-residentes"),
      contenedor: document.getElementById("contenedor-nac-residentes"),
      filas, total, colorVar: "--serie-1",
      descripcion: `Gráfica de barras: las ${TOP} nacionalidades con más residentes extranjeros y el resto agrupado.`,
    });
  }

  function barrasAfiliados(afiliados) {
    const i = afiliados.meses.length - 1;
    const fecha = afiliados.meses[i];
    const total = afiliados.datos[afiliados.datos.length - 1].valor;
    const paises = afiliados.paises.filter((p) => p.es_pais).map((p) => ({ nombre: p.pais, valor: p.valores[i] }));
    const filas = ranking(paises, total);
    document.getElementById("titulo-nac-afiliados").textContent =
      `Afiliados extranjeros por nacionalidad, media de ${I.mesLargo(fecha)}`;
    I.pintarFuente(document.getElementById("fuente-nac-afiliados"), [
      ["Fuente:", I.enlace(afiliados.fuente.url, "Seguridad Social, afiliados medios extranjeros")],
      ["Fecha del dato:", `media de ${I.mesLargo(fecha)}`],
      ["Publicación:", I.fechaCorta(afiliados.fecha_publicacion)],
      ["Última actualización:", I.fechaCorta(afiliados.ultima_actualizacion)],
    ]);
    return graficaBarras({
      lienzo: document.getElementById("grafica-nac-afiliados"),
      contenedor: document.getElementById("contenedor-nac-afiliados"),
      filas, total, colorVar: "--serie-2",
      descripcion: `Gráfica de barras: las ${TOP} nacionalidades con más afiliados extranjeros y el resto agrupado.`,
    });
  }

  // ---- 4. Tablas ----
  const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

  // Fecha en versión larga (pantallas anchas) y corta (móvil); el CSS muestra una u otra.
  function fechaDoble(largo, fecha, conDia) {
    const [a, m] = fecha.split("-");
    const frag = document.createDocumentFragment();
    const l = document.createElement("span");
    l.className = "solo-ancho";
    l.textContent = largo;
    const c = document.createElement("span");
    c.className = "solo-estrecho";
    c.textContent = `${conDia ? "1 " : ""}${MESES_CORTOS[Number(m) - 1]} ${a}`;
    frag.append(l, c);
    return frag;
  }
  function celda(contenido, numerica) {
    const td = document.createElement("td");
    if (numerica) td.className = "num";
    td.append(contenido);
    return td;
  }

  function tablaAfiliados(afiliados) {
    const cuerpo = document.querySelector("#tabla-afiliados tbody");
    cuerpo.innerHTML = "";
    for (const p of afiliados.datos.slice(-24).reverse()) {
      const tr = document.createElement("tr");
      tr.append(
        celda(fechaDoble(I.conMayuscula(I.mesLargo(p.fecha)), p.fecha, false)),
        celda(I.entero(p.valor), true),
        celda(I.entero(p.total), true),
        celda(I.porcentaje(pct(p.valor, p.total)), true),
      );
      cuerpo.append(tr);
    }
  }

  function tablaResidentes(residentes) {
    const cuerpo = document.querySelector("#tabla-residentes tbody");
    cuerpo.innerHTML = "";
    for (const p of residentes.datos.slice(-8).reverse()) {
      const tr = document.createElement("tr");
      const extranjeros = document.createDocumentFragment();
      extranjeros.append(I.entero(p.valor));
      if (I.esNoDefinitivo(p.estado)) extranjeros.append(" ", I.etiquetaEstado(p.estado));
      tr.append(
        celda(fechaDoble(I.conMayuscula(fechaReferencia(p.fecha, "dia_1")), p.fecha, true)),
        celda(extranjeros, true),
        celda(I.entero(p.total), true),
        celda(I.porcentaje(pct(p.valor, p.total)), true),
      );
      cuerpo.append(tr);
    }
  }

  // ---- Arranque ----
  async function iniciar() {
    try {
      const [residentes, nacionalidades, afiliados] = await Promise.all([
        I.cargarJSON("data/inmigracion_residentes.json"),
        I.cargarJSON("data/inmigracion_residentes_nacionalidades.json"),
        I.cargarJSON("data/inmigracion_afiliados.json"),
      ]);
      pintarTarjetas(residentes, afiliados);
      tablaAfiliados(afiliados);
      tablaResidentes(residentes);
      const redibujos = [
        graficaEvolucion(residentes, afiliados),
        barrasResidentes(nacionalidades),
        barrasAfiliados(afiliados),
      ];
      I.alCambiarTema(() => redibujos.forEach((f) => f()));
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
