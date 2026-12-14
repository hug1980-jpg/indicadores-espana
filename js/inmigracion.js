/*
 * Página de Inmigración: residentes extranjeros (INE) y afiliados extranjeros
 * a la Seguridad Social.
 * Lee data/inmigracion_residentes.json, data/inmigracion_nacidos_extranjero.json,
 * data/inmigracion_residentes_nacionalidades.json y data/inmigracion_afiliados.json.
 *
 * Filtro «Incluir nacionalizados» (solo residentes): cambia la población contada de
 * «nacionalidad extranjera» a «nacidos en el extranjero» (que incluye a los nacionalizados).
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

  // ---- Las dos formas de contar a los residentes ----
  // Cada «vista» tiene la serie [{fecha, valor, total, estado}] y los textos que la describen.
  function crearVistas(residentes, nacidos) {
    return {
      nacionalidad: {
        datos: residentes.datos,
        fichero: residentes,
        titulo: "Extranjeros residentes",
        nombreCorto: "Residentes extranjeros",
        columna: ["Extranjeros residentes", "Extranjeros"],
        definicion: "Personas sin nacionalidad española.",
        series: `serie ${residentes.fuente.series.extranjeros}`,
      },
      nacimiento: {
        datos: nacidos.datos.map((p) => ({ fecha: p.fecha, valor: p.nacidos_extranjero, total: p.total, estado: p.estado })),
        fichero: nacidos,
        titulo: "Residentes nacidos en el extranjero",
        nombreCorto: "Residentes nacidos fuera",
        columna: ["Nacidos en el extranjero", "Nacidos fuera"],
        definicion: "Personas nacidas fuera de España, tengan o no la nacionalidad española (incluye a los nacionalizados).",
        series: `serie ${nacidos.fuente.series.nacidos_extranjero}`,
      },
    };
  }

  // ---- 1. Tarjetas de último dato ----
  function pintarTarjetas(vista, afiliados) {
    const caja = document.getElementById("destacado");
    caja.innerHTML = "";
    const r = ultimo(vista.datos);
    const a = ultimo(afiliados.datos);
    const tarjetas = [
      {
        titulo: vista.titulo,
        definicion: vista.definicion,
        cifra: I.millones(r.valor),
        exacto: `${I.entero(r.valor)} personas`,
        cuota: `${I.porcentaje(pct(r.valor, r.total))} de la población residente (${I.entero(r.total)} personas)`,
        referencia: `A ${fechaReferencia(r.fecha, "dia_1")}`,
        estado: r.estado,
        publicacion: `INE, ECP, tabla ${vista.fichero.fuente.tabla}. Publicado el ${I.fechaCorta(vista.fichero.fecha_publicacion)}`,
      },
      {
        titulo: "Afiliados extranjeros a la Seguridad Social",
        definicion: "Afiliaciones de personas sin nacionalidad española (no personas: quien tiene dos empleos cuenta dos veces).",
        cifra: I.millones(a.valor),
        exacto: `${I.entero(a.valor)} afiliaciones`,
        cuota: `${I.porcentaje(pct(a.valor, a.total))} del total de afiliados (${I.entero(a.total)})`,
        referencia: `Media de ${fechaReferencia(a.fecha, "media_mensual")}`,
        estado: null,
        publicacion: `Seguridad Social. Publicado el ${I.fechaCorta(afiliados.fecha_publicacion)}`,
      },
    ];
    for (const t of tarjetas) {
      const bloque = document.createElement("div");
      bloque.className = "cifra-bloque";
      const titulo = document.createElement("div");
      titulo.className = "cifra-titulo";
      titulo.textContent = t.titulo;
      const definicion = document.createElement("div");
      definicion.className = "cifra-definicion";
      definicion.textContent = t.definicion;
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
      bloque.append(titulo, definicion, cifra, ...lineas, ref, pub);
      caja.append(bloque);
    }
  }

  // ---- 2. Gráfica de evolución: residentes y afiliados ----
  function graficaEvolucion(vistaActual, afiliados) {
    const lienzo = document.getElementById("grafica-evolucion");
    const residentes = vistaActual().fichero;
    const fin = [ultimo(residentes.datos).fecha, ultimo(afiliados.datos).fecha].sort().pop();
    const rangos = [
      { texto: "Desde 2022", desde: afiliados.datos[0].fecha },
      { texto: "Desde 2002", desde: residentes.datos[0].fecha },
    ];
    let rango = rangos[0];
    let grafica = null;

    function dibujar() {
      const vista = vistaActual();
      const fechas = I.mesesEntre(rango.desde, fin);
      const conEtiquetas = !anchoEstrecho();
      const res = I.datasetLinea({
        etiqueta: vista.nombreCorto, puntos: I.seriePorFechas(vista.datos, fechas),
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
      const opciones = I.opcionesLinea(fechas, { margenDerecho: conEtiquetas ? 168 : 0, tickY: I.tickMillones });
      opciones.scales.y.beginAtZero = true;
      if (grafica) grafica.destroy();
      grafica = new Chart(lienzo, { type: "line", data: { labels: fechas, datasets }, options: opciones,
        plugins: [I.lineaGuia, I.etiquetasFinales] });
      lienzo.setAttribute("aria-label",
        `Gráfica de líneas con los ${vista.nombreCorto.toLowerCase()} y los afiliados extranjeros desde ${I.mesLargo(fechas[0])}. ` +
        "Los valores de los últimos meses están en las tablas de esta página.");
      document.getElementById("nota-afiliados-2022").hidden = rango.desde >= afiliados.datos[0].fecha;
      pintarFuenteEvolucion(vista);
    }

    function pintarFuenteEvolucion(vista) {
      const r = ultimo(vista.datos);
      const a = ultimo(afiliados.datos);
      const fichero = vista.fichero;
      I.pintarFuente(document.getElementById("fuente-evolucion"), [
        ["Fuente:", fuenteDoble(vista, afiliados)],
        ["Último dato:", `residentes, ${fechaReferencia(r.fecha, "dia_1")}${estadoTexto(r.estado)}; ` +
          `afiliados, media de ${I.mesLargo(a.fecha)}`],
        ["Publicación:", `INE ${I.fechaCorta(fichero.fecha_publicacion)}; Seguridad Social ${I.fechaCorta(afiliados.fecha_publicacion)}`],
        ["Última actualización:", I.fechaCorta(I.masReciente([fichero.ultima_actualizacion, afiliados.ultima_actualizacion]))],
      ]);
    }

    I.pintarRangos(document.getElementById("rangos-evolucion"), rangos, (r) => { rango = r; dibujar(); });
    dibujar();
    return dibujar;
  }

  function fuenteDoble(vista, afiliados) {
    const frag = document.createDocumentFragment();
    frag.append("residentes: INE, ECP, ", I.enlace(vista.fichero.fuente.url, `tabla ${vista.fichero.fuente.tabla}`),
      ` (${vista.series}). Afiliados: `,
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
      ["Porcentajes:", `sobre ${I.entero(total)} residentes extranjeros (INE, misma tabla); cálculo propio`],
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
      ["Porcentajes:", `sobre ${I.entero(total)} afiliados extranjeros (Seguridad Social, mismo fichero); cálculo propio`],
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

  function tablaResidentes(vista) {
    const cabecera = document.getElementById("columna-residentes");
    cabecera.querySelector(".solo-ancho").textContent = vista.columna[0];
    cabecera.querySelector(".solo-estrecho").textContent = vista.columna[1];
    const cuerpo = document.querySelector("#tabla-residentes tbody");
    cuerpo.innerHTML = "";
    for (const p of vista.datos.slice(-8).reverse()) {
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

  // ---- 5. Porcentajes y relaciones ----

  // Gráfica: peso de los extranjeros (por nacionalidad) en residentes y en afiliados.
  function graficaPeso(residentes, afiliados) {
    const lienzo = document.getElementById("grafica-peso");
    const fin = [ultimo(residentes.datos).fecha, ultimo(afiliados.datos).fecha].sort().pop();
    const rangos = [
      { texto: "Desde 2022", desde: afiliados.datos[0].fecha },
      { texto: "Desde 2002", desde: residentes.datos[0].fecha },
    ];
    let rango = rangos[0];
    let grafica = null;
    const cuotas = (datos) => datos.map((p) => ({ ...p, valor: pct(p.valor, p.total), numerador: p.valor }));
    const cuotaResidentes = cuotas(residentes.datos);
    const cuotaAfiliados = cuotas(afiliados.datos);

    function dibujar() {
      const fechas = I.mesesEntre(rango.desde, fin);
      const conEtiquetas = !anchoEstrecho();
      const res = I.datasetLinea({
        etiqueta: "% en residentes", puntos: I.seriePorFechas(cuotaResidentes, fechas),
        colorVar: "--serie-1", formato: (v) => I.porcentaje(v),
      });
      const superficie = I.color("--superficie");
      const azul = I.color("--serie-1");
      res.spanGaps = true;
      res.pointRadius = res.puntos.map((p) => (p ? 2.5 : 0));
      res.pointBackgroundColor = res.puntos.map((p) => (p && I.esNoDefinitivo(p.estado) ? superficie : azul));
      const afi = I.datasetLinea({
        etiqueta: "% en afiliados", puntos: I.seriePorFechas(cuotaAfiliados, fechas),
        colorVar: "--serie-2", formato: (v) => I.porcentaje(v),
      });
      const datasets = [res, afi];
      if (!conEtiquetas) datasets.forEach((d) => { d.etiquetaFinal = null; });
      const opciones = I.opcionesLinea(fechas, { margenDerecho: conEtiquetas ? 110 : 0 });
      opciones.scales.y.beginAtZero = true;
      // En el detalle de cada punto se ven también el numerador y el denominador.
      const etiquetaBase = opciones.plugins.tooltip.callbacks.label;
      opciones.plugins.tooltip.callbacks.label = (item) => {
        const texto = etiquetaBase(item);
        const p = item.dataset.puntos[item.dataIndex];
        return texto && p ? `${texto} (${I.entero(p.numerador)} de ${I.entero(p.total)})` : texto;
      };
      if (grafica) grafica.destroy();
      grafica = new Chart(lienzo, { type: "line", data: { labels: fechas, datasets }, options: opciones,
        plugins: [I.lineaGuia, I.etiquetasFinales] });
      const r = ultimo(cuotaResidentes);
      const a = ultimo(cuotaAfiliados);
      lienzo.setAttribute("aria-label",
        `Gráfica de líneas con el porcentaje de extranjeros entre los residentes (último dato ${I.porcentaje(r.valor)}) ` +
        `y entre los afiliados a la Seguridad Social (último dato ${I.porcentaje(a.valor)}).`);
    }
    I.pintarRangos(document.getElementById("rangos-peso"), rangos, (r) => { rango = r; dibujar(); });
    dibujar();

    const r = ultimo(residentes.datos);
    const a = ultimo(afiliados.datos);
    const fuente = document.createDocumentFragment();
    fuente.append("residentes: INE, ECP, ", I.enlace(residentes.fuente.url, `tabla ${residentes.fuente.tabla}`),
      ` (extranjeros ${residentes.fuente.series.extranjeros} ÷ población total ${residentes.fuente.series.total}). Afiliados: `,
      I.enlace(afiliados.fuente.url, "Seguridad Social"), " (afiliados extranjeros ÷ total de afiliados). División: cálculo propio.");
    I.pintarFuente(document.getElementById("fuente-peso"), [
      ["Fuente:", fuente],
      ["Último dato:", `residentes, ${fechaReferencia(r.fecha, "dia_1")}${estadoTexto(r.estado)}: ` +
        `${I.entero(r.valor)} ÷ ${I.entero(r.total)} = ${I.porcentaje(pct(r.valor, r.total))}; ` +
        `afiliados, media de ${I.mesLargo(a.fecha)}: ${I.entero(a.valor)} ÷ ${I.entero(a.total)} = ${I.porcentaje(pct(a.valor, a.total))}`],
      ["Publicación:", `INE ${I.fechaCorta(residentes.fecha_publicacion)}; Seguridad Social ${I.fechaCorta(afiliados.fecha_publicacion)}`],
      ["Última actualización:", I.fechaCorta(I.masReciente([residentes.ultima_actualizacion, afiliados.ultima_actualizacion]))],
    ]);
    return dibujar;
  }

  // Bloque con un cociente: resultado grande y debajo numerador, denominador y fuente.
  function bloqueCociente({ titulo, etiqueta, numerador, denominador, notas }) {
    const bloque = document.createElement("div");
    bloque.className = "cociente";
    const h = document.createElement("h3");
    h.textContent = titulo;
    const cifra = document.createElement("div");
    cifra.className = "cociente-cifra";
    cifra.textContent = I.porcentaje(pct(numerador.valor, denominador.valor));
    const tipo = document.createElement("span");
    tipo.className = "etiqueta";
    tipo.textContent = etiqueta;
    cifra.append(" ", tipo);
    const dl = document.createElement("dl");
    dl.className = "cociente-partes";
    for (const [nombre, parte] of [["Numerador", numerador], ["Denominador", denominador]]) {
      const dt = document.createElement("dt");
      dt.textContent = nombre;
      const dd = document.createElement("dd");
      const cantidad = document.createElement("strong");
      cantidad.textContent = I.entero(parte.valor);
      dd.append(cantidad, ` ${parte.que}`);
      const detalle = document.createElement("div");
      detalle.className = "cociente-detalle";
      detalle.append(parte.fecha);
      if (I.esNoDefinitivo(parte.estado)) detalle.append(" ", I.etiquetaEstado(parte.estado));
      detalle.append(". ", parte.fuente);
      dd.append(detalle);
      dl.append(dt, dd);
    }
    bloque.append(h, cifra, dl);
    for (const texto of notas) {
      const p = document.createElement("p");
      p.className = "nota";
      p.append(...[].concat(texto));
      bloque.append(p);
    }
    return bloque;
  }

  function negrita(texto) {
    const b = document.createElement("strong");
    b.textContent = texto;
    return b;
  }

  function fuenteEnlace(prefijo, url, texto, sufijo) {
    const f = document.createDocumentFragment();
    f.append(prefijo, I.enlace(url, texto), sufijo || "");
    return f;
  }

  function pintarCocientes(residentes, nacidos, afiliados) {
    const caja = document.getElementById("cocientes");
    caja.innerHTML = "";

    // 1. Afiliados ÷ residentes extranjeros, en la fecha más reciente que tengan ambos
    //    (residentes a día 1 del mes M y afiliados de media del mes M).
    const mesesAfiliados = new Map(afiliados.datos.map((p) => [p.fecha, p]));
    const comun = residentes.datos.filter((p) => mesesAfiliados.has(p.fecha)).pop();
    if (comun) {
      const a = mesesAfiliados.get(comun.fecha);
      caja.append(bloqueCociente({
        titulo: "Relación entre afiliados extranjeros y residentes extranjeros",
        etiqueta: "Relación · cálculo propio",
        numerador: {
          valor: a.valor, que: "afiliaciones de extranjeros a la Seguridad Social",
          fecha: `Media de ${I.mesLargo(a.fecha)}`, estado: null,
          fuente: fuenteEnlace("", afiliados.fuente.url, "Seguridad Social", ""),
        },
        denominador: {
          valor: comun.valor, que: "residentes de nacionalidad extranjera",
          fecha: `A ${fechaReferencia(comun.fecha, "dia_1")}`, estado: comun.estado,
          fuente: fuenteEnlace("INE, ECP, ", residentes.fuente.url, `tabla ${residentes.fuente.tabla}`,
            ` (serie ${residentes.fuente.series.extranjeros})`),
        },
        notas: [
          [negrita("Afiliados ≠ personas."),
            " Es una relación entre dos fuentes distintas, no una tasa: no dice qué parte de los extranjeros trabaja. " +
            "El numerador cuenta afiliaciones (una persona con dos empleos cuenta dos veces); el denominador cuenta " +
            "personas de todas las edades, trabajen o no. El filtro «Incluir nacionalizados» no se aplica: la afiliación " +
            "solo existe por nacionalidad."],
        ],
      }));
    }

    // 2. Españoles nacidos en el extranjero ÷ nacidos en el extranjero.
    const n = ultimo(nacidos.datos);
    const fuenteNacidos = (serie) => fuenteEnlace("INE, ECP, ", nacidos.fuente.url, `tabla ${nacidos.fuente.tabla}`, ` (serie ${serie})`);
    caja.append(bloqueCociente({
      titulo: "Con nacionalidad española entre los nacidos en el extranjero",
      etiqueta: "Porcentaje · cálculo propio",
      numerador: {
        valor: n.espanoles_nacidos_extranjero, que: "españoles nacidos en el extranjero (incluye nacionalizados)",
        fecha: `A ${fechaReferencia(n.fecha, "dia_1")}`, estado: n.estado,
        fuente: fuenteNacidos(nacidos.fuente.series.espanoles_nacidos_extranjero),
      },
      denominador: {
        valor: n.nacidos_extranjero, que: "residentes nacidos en el extranjero",
        fecha: `A ${fechaReferencia(n.fecha, "dia_1")}`, estado: n.estado,
        fuente: fuenteNacidos(nacidos.fuente.series.nacidos_extranjero),
      },
      notas: [
        "El numerador es una cifra oficial del INE, pero no son solo personas nacionalizadas: incluye también a " +
        "españoles de nacimiento que nacieron fuera (por ejemplo, hijos de emigrantes españoles). El INE no publica " +
        "una serie de nacionalizados residentes.",
      ],
    }));

    // 3. Pendiente: tasa de afiliación de la población extranjera de 16 a 64 años.
    const pendiente = document.createElement("div");
    pendiente.className = "cociente pendiente";
    pendiente.innerHTML = "<h3>Tasa de afiliación (16 a 64 años)</h3>" +
      '<div class="cociente-cifra"><span class="etiqueta">Pendiente</span></div>' +
      '<p class="nota">Sería afiliados extranjeros ÷ residentes extranjeros de 16 a 64 años. El INE sí publica ' +
      "la población por edad, pero la Seguridad Social solo publica la edad de los afiliados extranjeros en tres " +
      "tramos (menos de 34 años, de 35 a 54 y 55 o más), que no permiten separar a los mayores de 64. " +
      "Por eso no se calcula.</p>";
    caja.append(pendiente);
  }

  // ---- 6. Filtro «Incluir nacionalizados» ----
  function pintarDefinicionNacidos(nacidos) {
    const n = ultimo(nacidos.datos);
    document.getElementById("dato-definicion-nacidos").textContent =
      `A ${fechaReferencia(n.fecha, "dia_1")}${estadoTexto(n.estado)}: ${I.entero(n.nacidos_extranjero)} personas, ` +
      `de las que ${I.entero(n.espanoles_nacidos_extranjero)} tienen nacionalidad española.`;
  }

  // ---- Arranque ----
  async function iniciar() {
    try {
      const [residentes, nacidos, nacionalidades, afiliados] = await Promise.all([
        I.cargarJSON("data/inmigracion_residentes.json"),
        I.cargarJSON("data/inmigracion_nacidos_extranjero.json"),
        I.cargarJSON("data/inmigracion_residentes_nacionalidades.json"),
        I.cargarJSON("data/inmigracion_afiliados.json"),
      ]);
      const vistas = crearVistas(residentes, nacidos);
      const filtro = document.getElementById("filtro-residentes");
      const vistaActual = () => (filtro.checked ? vistas.nacimiento : vistas.nacionalidad);

      pintarDefinicionNacidos(nacidos);
      pintarTarjetas(vistaActual(), afiliados);
      tablaAfiliados(afiliados);
      tablaResidentes(vistaActual());
      pintarCocientes(residentes, nacidos, afiliados);
      const redibujarEvolucion = graficaEvolucion(vistaActual, afiliados);
      const redibujos = [
        redibujarEvolucion,
        barrasResidentes(nacionalidades),
        barrasAfiliados(afiliados),
        graficaPeso(residentes, afiliados),
      ];

      function aplicarFiltro() {
        const vista = vistaActual();
        document.getElementById("filtro-residentes-estado").textContent =
          filtro.checked ? "Ahora: nacidos en el extranjero" : "Ahora: nacionalidad extranjera";
        pintarTarjetas(vista, afiliados);
        tablaResidentes(vista);
        redibujarEvolucion();
      }
      filtro.addEventListener("change", aplicarFiltro);
      aplicarFiltro();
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
