/*
 * Página de Inmigración: residentes extranjeros (INE) y afiliados extranjeros
 * a la Seguridad Social, en España y por comunidad autónoma.
 *
 * Lee:
 *   data/inmigracion_residentes_ccaa.json           residentes por nacionalidad (ECP, tabla 59587)
 *   data/inmigracion_nacidos_extranjero_ccaa.json   residentes por lugar de nacimiento (ECP, tabla 79274)
 *   data/inmigracion_residentes_nacionalidades.json residentes por país de nacionalidad (censo, tabla 68527)
 *   data/inmigracion_afiliados.json                 afiliados por país de nacionalidad (solo España)
 *   data/inmigracion_afiliados_ccaa.json            afiliados extranjeros y totales por comunidad
 *
 * Territorio A (obligatorio) y B (opcional), elegidos en la cabecera.
 *  - Solo A: las cifras de A, como en la vista nacional.
 *  - A y B: cada gráfica compara A, B y España (referencia) en porcentaje; nunca cifras absolutas.
 * Filtro «Incluir nacionalizados» (solo residentes): cuenta a los nacidos en el extranjero.
 */

(function () {
  "use strict";

  const I = window.Indicadores;
  const TOP = 10;
  const ESPANA = "espana";
  // Colores fijos de cada papel, iguales en todas las gráficas de comparación.
  const COLOR_A = "--serie-1";
  const COLOR_B = "--serie-3";
  const COLOR_ESPANA = "--neutro";

  function ultimo(datos) { return datos[datos.length - 1]; }
  function anchoEstrecho() { return window.innerWidth < 560; }
  function pct(parte, total) { return (100 * parte) / total; }
  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }
  function negrita(texto) { return crear("strong", null, texto); }
  // Cifra grande de las tarjetas: "7,52 millones" o, por debajo del millón, "723.683".
  function cifraGrande(v) { return v >= 1e6 ? I.millones(v) : I.entero(v); }

  // "2026-10" -> "1 de octubre de 2026" (dato a día 1) o "octubre de 2026" (media mensual)
  function fechaReferencia(fecha, tipo) {
    return tipo === "dia_1" ? `1 de ${I.mesLargo(fecha)}` : I.mesLargo(fecha);
  }
  function estadoTexto(estado) {
    return I.esNoDefinitivo(estado) ? ` (${estado.toLowerCase()})` : "";
  }

  // =====================================================================
  //  Datos y estado de la página
  // =====================================================================
  const D = {};        // ficheros JSON cargados
  const estado = { a: ESPANA, b: null, nacionalizados: false };

  function nombre(id) { return D.nombres.get(id); }
  function comparando() { return Boolean(estado.b); }
  // Territorios que se dibujan: A, B y España como referencia si no es ya A o B.
  function territoriosComparados() {
    const lista = [{ id: estado.a, papel: "A", color: COLOR_A }];
    if (estado.b) lista.push({ id: estado.b, papel: "B", color: COLOR_B });
    if (estado.b && estado.a !== ESPANA && estado.b !== ESPANA) {
      lista.push({ id: ESPANA, papel: "ref", color: COLOR_ESPANA });
    }
    return lista;
  }

  // Residentes de un territorio: [{fecha, valor, total, estado}], según el filtro.
  function serieResidentes(id) {
    if (!estado.nacionalizados) return D.residentes.datos[id];
    return D.nacidos.datos[id].map((p) => ({ fecha: p.fecha, valor: p.nacidos_extranjero, total: p.total, estado: p.estado }));
  }
  function ficheroResidentes() { return estado.nacionalizados ? D.nacidos : D.residentes; }
  // Afiliados de un territorio: [{fecha, valor (extranjeros), total}]
  function serieAfiliados(id) {
    const d = D.afiliadosCcaa.datos[id];
    return D.afiliadosCcaa.meses.map((m, i) => ({ fecha: m, valor: d.extranjeros[i], total: d.total[i] }));
  }
  function cuotas(serie) {
    return serie.map((p) => ({ fecha: p.fecha, valor: pct(p.valor, p.total), numerador: p.valor, total: p.total, estado: p.estado }));
  }

  function textosResidentes() {
    return estado.nacionalizados
      ? { titulo: "Residentes nacidos en el extranjero", corto: "Nacidos fuera", columna: ["Nacidos en el extranjero", "Nacidos fuera"],
          definicion: "Personas nacidas fuera de España, tengan o no la nacionalidad española (incluye a los nacionalizados).",
          cuota: "% de nacidos en el extranjero en la población residente" }
      : { titulo: "Extranjeros residentes", corto: "Residentes", columna: ["Extranjeros residentes", "Extranjeros"],
          definicion: "Personas sin nacionalidad española.",
          cuota: "% de extranjeros en la población residente" };
  }

  function fuenteResidentes() {
    const f = ficheroResidentes();
    const frag = document.createDocumentFragment();
    frag.append("INE, ECP, ", I.enlace(f.fuente.url, `tabla ${f.fuente.tabla}`));
    return frag;
  }
  function fuenteAfiliados() {
    const frag = document.createDocumentFragment();
    frag.append("Seguridad Social, ", I.enlace(D.afiliadosCcaa.fuente.url, "afiliados extranjeros"), " y ",
      I.enlace(D.afiliadosCcaa.fuente.url_totales, "afiliados totales"), " por provincia");
    return frag;
  }

  // =====================================================================
  //  Selectores de territorio (cabecera)
  // =====================================================================
  function leerTerritoriosIniciales() {
    const validos = new Set(D.nombres.keys());
    const url = new URLSearchParams(window.location.search);
    let a = url.get("a");
    let b = url.get("b");
    if (!url.has("a")) {
      try {
        const guardado = JSON.parse(window.localStorage.getItem("territorios") || "null");
        if (guardado) { a = guardado.a; b = guardado.b; }
      } catch (_e) { /* sin memoria del navegador: se usa España */ }
    }
    estado.a = validos.has(a) ? a : ESPANA;
    estado.b = validos.has(b) && b !== estado.a ? b : null;
  }

  function guardarTerritorios() {
    const url = new URL(window.location.href);
    url.searchParams.set("a", estado.a);
    if (estado.b) url.searchParams.set("b", estado.b); else url.searchParams.delete("b");
    window.history.replaceState(null, "", url);
    try {
      window.localStorage.setItem("territorios", JSON.stringify({ a: estado.a, b: estado.b }));
    } catch (_e) { /* el navegador no deja guardar: no pasa nada */ }
  }

  function pintarSelectores(alCambiar) {
    const selA = document.getElementById("territorio-a");
    const selB = document.getElementById("territorio-b");
    selA.innerHTML = "";
    selB.innerHTML = "";
    selB.append(new Option("Ninguno", ""));
    for (const t of D.residentes.territorios) {
      selA.append(new Option(t.nombre, t.id));
      selB.append(new Option(t.nombre, t.id));
    }
    function sincronizar() {
      selA.value = estado.a;
      selB.value = estado.b || "";
      for (const o of selB.options) o.disabled = o.value === estado.a;
    }
    selA.addEventListener("change", () => {
      estado.a = selA.value;
      if (estado.b === estado.a) estado.b = null;
      sincronizar();
      alCambiar();
    });
    selB.addEventListener("change", () => {
      estado.b = selB.value || null;
      sincronizar();
      alCambiar();
    });
    sincronizar();
  }

  // =====================================================================
  //  1. Definiciones: cifra de nacidos en el extranjero de cada territorio
  // =====================================================================
  function pintarDefinicionNacidos() {
    const caja = document.getElementById("dato-definicion-nacidos");
    const ids = comparando() ? [estado.a, estado.b] : [estado.a];
    caja.textContent = ids.map((id) => {
      const n = ultimo(D.nacidos.datos[id]);
      return `${nombre(id)}, a ${fechaReferencia(n.fecha, "dia_1")}${estadoTexto(n.estado)}: ` +
        `${I.entero(n.nacidos_extranjero)} personas, de las que ${I.entero(n.espanoles_nacidos_extranjero)} ` +
        "tienen nacionalidad española.";
    }).join(" ");
  }

  // =====================================================================
  //  2. Tarjetas de último dato
  // =====================================================================
  function bloqueTarjeta(titulo, definicion) {
    const bloque = crear("div", "cifra-bloque");
    bloque.append(crear("div", "cifra-titulo", titulo), crear("div", "cifra-definicion", definicion));
    return bloque;
  }
  function lineaContexto(...partes) {
    const d = crear("div", "contexto");
    d.append(...partes);
    return d;
  }
  function etiquetaSiProvisional(estadoDato) {
    return I.esNoDefinitivo(estadoDato) ? [I.etiquetaEstado(estadoDato)] : [];
  }

  function pintarTarjetas() {
    const caja = document.getElementById("destacado");
    caja.innerHTML = "";
    const tx = textosResidentes();
    const fRes = ficheroResidentes();
    const afi = D.afiliadosCcaa;

    if (!comparando()) {
      const r = ultimo(serieResidentes(estado.a));
      const a = ultimo(serieAfiliados(estado.a));
      const res = bloqueTarjeta(`${tx.titulo} · ${nombre(estado.a)}`, tx.definicion);
      res.append(
        crear("div", "cifra", cifraGrande(r.valor)),
        lineaContexto(`${I.entero(r.valor)} personas`),
        lineaContexto(`${I.porcentaje(pct(r.valor, r.total))} de la población residente (${I.entero(r.total)} personas)`),
        lineaContexto(`A ${fechaReferencia(r.fecha, "dia_1")} `, ...etiquetaSiProvisional(r.estado)),
        lineaContexto(`INE, ECP, tabla ${fRes.fuente.tabla}. Publicado el ${I.fechaCorta(fRes.fecha_publicacion)}`),
      );
      const af = bloqueTarjeta(`Afiliados extranjeros a la Seguridad Social · ${nombre(estado.a)}`,
        "Afiliaciones de personas sin nacionalidad española (no personas: quien tiene dos empleos cuenta dos veces).");
      af.append(
        crear("div", "cifra", cifraGrande(a.valor)),
        lineaContexto(`${I.entero(a.valor)} afiliaciones`),
        lineaContexto(`${I.porcentaje(pct(a.valor, a.total))} del total de afiliados (${I.entero(a.total)})`),
        lineaContexto(`Media de ${I.mesLargo(a.fecha)}`),
        lineaContexto(`Seguridad Social. Publicado el ${I.fechaCorta(afi.fecha_publicacion)}`),
      );
      caja.append(res, af);
      return;
    }

    // Comparación: solo porcentajes, con numerador y denominador de cada territorio.
    function bloqueComparado(titulo, definicion, filas, pie) {
      const bloque = bloqueTarjeta(titulo, definicion);
      const lista = crear("dl", "comparacion-cifras");
      for (const f of filas) {
        const dd = crear("dd");
        dd.append(crear("span", "cifra-media", I.porcentaje(pct(f.valor, f.total))),
          crear("span", "contexto", ` ${I.entero(f.valor)} de ${I.entero(f.total)}`));
        lista.append(crear("dt", `papel-${f.papel}`, f.papel === "ref" ? `${f.nombre} (referencia)` : f.nombre), dd);
      }
      bloque.append(lista, ...pie);
      caja.append(bloque);
    }
    const ts = territoriosComparados();
    const r0 = ultimo(serieResidentes(estado.a));
    bloqueComparado(tx.cuota, tx.definicion,
      ts.map((t) => ({ ...ultimo(serieResidentes(t.id)), nombre: nombre(t.id), papel: t.papel })),
      [lineaContexto(`A ${fechaReferencia(r0.fecha, "dia_1")} `, ...etiquetaSiProvisional(r0.estado)),
        lineaContexto(`INE, ECP, tabla ${fRes.fuente.tabla}. Publicado el ${I.fechaCorta(fRes.fecha_publicacion)}`)]);
    const a0 = ultimo(serieAfiliados(estado.a));
    bloqueComparado("% de extranjeros entre los afiliados a la Seguridad Social",
      "Afiliaciones de extranjeros sobre el total de afiliaciones de cada territorio (afiliados ≠ personas).",
      ts.map((t) => ({ ...ultimo(serieAfiliados(t.id)), nombre: nombre(t.id), papel: t.papel })),
      [lineaContexto(`Media de ${I.mesLargo(a0.fecha)}`),
        lineaContexto(`Seguridad Social. Publicado el ${I.fechaCorta(afi.fecha_publicacion)}`)]);
  }

  // =====================================================================
  //  3. Gráficas de líneas
  // =====================================================================

  // Serie con un dato cada 3 o 6 meses (residentes): se unen los puntos y se marca cada dato.
  function marcarPuntos(ds, colorVar) {
    const superficie = I.color("--superficie");
    const c = I.color(colorVar);
    ds.spanGaps = true;
    ds.pointRadius = ds.puntos.map((p) => (p ? 2.5 : 0));
    ds.pointBackgroundColor = ds.puntos.map((p) => (p && I.esNoDefinitivo(p.estado) ? superficie : c));
  }
  // España como referencia: gris, más fina y discontinua.
  function comoReferencia(ds) {
    ds.borderDash = [6, 4];
    ds.segment = {};
    ds.borderWidth = 1.5;
    ds.pointRadius = ds.puntos.map(() => 0);
    ds.label = `${ds.label} (referencia)`;
    return ds;
  }
  // Máximo común del eje de porcentajes: el mismo en todas las gráficas de comparación.
  function maximoComun() {
    const valores = [];
    for (const t of territoriosComparados()) {
      cuotas(serieResidentes(t.id)).forEach((p) => valores.push(p.valor));
      cuotas(serieAfiliados(t.id)).forEach((p) => valores.push(p.valor));
    }
    return Math.ceil(Math.max(...valores) / 5) * 5;
  }
  function etiquetaConPartes(opciones) {
    const base = opciones.plugins.tooltip.callbacks.label;
    opciones.plugins.tooltip.callbacks.label = (item) => {
      const texto = base(item);
      const p = item.dataset.puntos[item.dataIndex];
      return texto && p ? `${texto} (${I.entero(p.numerador)} de ${I.entero(p.total)})` : texto;
    };
  }

  function lineasComparadas(fechas, medida) {
    return territoriosComparados().map((t) => {
      const serie = cuotas(medida === "residentes" ? serieResidentes(t.id) : serieAfiliados(t.id));
      const ds = I.datasetLinea({ etiqueta: nombre(t.id), puntos: I.seriePorFechas(serie, fechas), colorVar: t.color,
        formato: (v) => I.porcentaje(v) });
      if (medida === "residentes") marcarPuntos(ds, t.color);
      return t.papel === "ref" ? comoReferencia(ds) : ds;
    });
  }

  function opcionesComparacion(fechas, datasets) {
    const conEtiquetas = !anchoEstrecho();
    if (!conEtiquetas) datasets.forEach((d) => { d.etiquetaFinal = null; });
    const opciones = I.opcionesLinea(fechas, { margenDerecho: conEtiquetas ? 150 : 0 });
    opciones.scales.y.beginAtZero = true;
    opciones.scales.y.max = maximoComun();
    etiquetaConPartes(opciones);
    return opciones;
  }

  function crearGraficaLineas({ lienzo, rangosId, titulo, alDibujar, construir }) {
    let grafica = null;
    const rangos = [
      { texto: "Desde 2022", desde: D.afiliadosCcaa.meses[0] },
      { texto: "Desde 2002", desde: D.residentes.datos[ESPANA][0].fecha },
    ];
    let rango = rangos[0];
    function dibujar() {
      const fin = [ultimo(D.residentes.datos[ESPANA]).fecha, ultimo(D.afiliadosCcaa.meses)].sort().pop();
      const fechas = I.mesesEntre(rango.desde, fin);
      const conf = construir(fechas);
      titulo.textContent = conf.titulo;
      if (grafica) grafica.destroy();
      grafica = new Chart(lienzo, { type: "line", data: { labels: fechas, datasets: conf.datasets }, options: conf.opciones,
        plugins: [I.lineaGuia, I.etiquetasFinales] });
      lienzo.setAttribute("aria-label", conf.descripcion);
      alDibujar(rango);
    }
    I.pintarRangos(document.getElementById(rangosId), rangos, (r) => { rango = r; dibujar(); });
    return dibujar;
  }

  function graficaEvolucion() {
    return crearGraficaLineas({
      lienzo: document.getElementById("grafica-evolucion"),
      rangosId: "rangos-evolucion",
      titulo: document.getElementById("titulo-evolucion"),
      alDibujar(rango) {
        document.getElementById("nota-afiliados-2022").hidden = rango.desde >= D.afiliadosCcaa.meses[0];
        pintarFuenteEvolucion();
      },
      construir(fechas) {
        const tx = textosResidentes();
        if (comparando()) {
          const datasets = lineasComparadas(fechas, "residentes");
          return { titulo: tx.cuota, datasets, opciones: opcionesComparacion(fechas, datasets),
            descripcion: `Gráfica de líneas: ${tx.cuota} en ${datasets.map((d) => d.label).join(", ")}.` };
        }
        const conEtiquetas = !anchoEstrecho();
        const res = I.datasetLinea({ etiqueta: tx.corto, puntos: I.seriePorFechas(serieResidentes(estado.a), fechas),
          colorVar: "--serie-1", formato: I.entero });
        marcarPuntos(res, "--serie-1");
        const afi = I.datasetLinea({ etiqueta: "Afiliados", puntos: I.seriePorFechas(serieAfiliados(estado.a), fechas),
          colorVar: "--serie-2", formato: I.entero });
        const datasets = [res, afi];
        if (!conEtiquetas) datasets.forEach((d) => { d.etiquetaFinal = null; });
        const opciones = I.opcionesLinea(fechas, { margenDerecho: conEtiquetas ? 110 : 0,
          tickY: ultimo(serieResidentes(estado.a)).valor >= 2e6 ? I.tickMillones : I.entero });
        opciones.scales.y.beginAtZero = true;
        return { titulo: `Evolución · ${nombre(estado.a)}`, datasets, opciones,
          descripcion: `Gráfica de líneas con los ${tx.corto.toLowerCase()} y los afiliados extranjeros de ${nombre(estado.a)} ` +
            `desde ${I.mesLargo(fechas[0])}. Los valores de los últimos meses están en las tablas de esta página.` };
      },
    });
  }

  function pintarFuenteEvolucion() {
    const fRes = ficheroResidentes();
    const r = ultimo(serieResidentes(estado.a));
    const a = ultimo(serieAfiliados(estado.a));
    const fuente = document.createDocumentFragment();
    if (comparando()) {
      fuente.append(fuenteResidentes(), ` (${textosResidentes().columna[0].toLowerCase()} ÷ población total). División: cálculo propio.`);
    } else {
      fuente.append("residentes: ", fuenteResidentes(), ". Afiliados: ", fuenteAfiliados(), ".");
    }
    const filas = [["Fuente:", fuente]];
    if (comparando()) {
      filas.push(["Último dato:", `${fechaReferencia(r.fecha, "dia_1")}${estadoTexto(r.estado)}: ` +
        territoriosComparados().map((t) => {
          const p = ultimo(serieResidentes(t.id));
          return `${nombre(t.id)} ${I.entero(p.valor)} ÷ ${I.entero(p.total)} = ${I.porcentaje(pct(p.valor, p.total))}`;
        }).join("; ")],
      ["Publicación:", I.fechaCorta(fRes.fecha_publicacion)],
      ["Última actualización:", I.fechaCorta(fRes.ultima_actualizacion)]);
    } else {
      filas.push(["Último dato:", `residentes, ${fechaReferencia(r.fecha, "dia_1")}${estadoTexto(r.estado)}; afiliados, media de ${I.mesLargo(a.fecha)}`],
        ["Publicación:", `INE ${I.fechaCorta(fRes.fecha_publicacion)}; Seguridad Social ${I.fechaCorta(D.afiliadosCcaa.fecha_publicacion)}`],
        ["Última actualización:", I.fechaCorta(I.masReciente([fRes.ultima_actualizacion, D.afiliadosCcaa.ultima_actualizacion]))]);
    }
    I.pintarFuente(document.getElementById("fuente-evolucion"), filas);
    document.getElementById("nota-evolucion-comparacion").hidden = !comparando();
    document.getElementById("nota-evolucion-sola").hidden = comparando();
  }

  // Segunda gráfica: peso de los extranjeros en residentes y afiliados (solo A) o % entre afiliados (A y B).
  function graficaPeso() {
    return crearGraficaLineas({
      lienzo: document.getElementById("grafica-peso"),
      rangosId: "rangos-peso",
      titulo: document.getElementById("titulo-peso"),
      alDibujar: pintarFuentePeso,
      construir(fechas) {
        if (comparando()) {
          const datasets = lineasComparadas(fechas, "afiliados");
          return { titulo: "% de extranjeros entre los afiliados a la Seguridad Social", datasets,
            opciones: opcionesComparacion(fechas, datasets),
            descripcion: "Gráfica de líneas: porcentaje de afiliaciones de extranjeros sobre el total de afiliaciones en " +
              `${datasets.map((d) => d.label).join(", ")}.` };
        }
        // Sin comparación: residentes y afiliados del mismo territorio, siempre por nacionalidad.
        const conEtiquetas = !anchoEstrecho();
        const res = I.datasetLinea({ etiqueta: "% en residentes", puntos: I.seriePorFechas(cuotas(D.residentes.datos[estado.a]), fechas),
          colorVar: "--serie-1", formato: (v) => I.porcentaje(v) });
        marcarPuntos(res, "--serie-1");
        const afi = I.datasetLinea({ etiqueta: "% en afiliados", puntos: I.seriePorFechas(cuotas(serieAfiliados(estado.a)), fechas),
          colorVar: "--serie-2", formato: (v) => I.porcentaje(v) });
        const datasets = [res, afi];
        if (!conEtiquetas) datasets.forEach((d) => { d.etiquetaFinal = null; });
        const opciones = I.opcionesLinea(fechas, { margenDerecho: conEtiquetas ? 110 : 0 });
        opciones.scales.y.beginAtZero = true;
        etiquetaConPartes(opciones);
        return { titulo: `Peso de los extranjeros en residentes y en afiliados · ${nombre(estado.a)}`, datasets, opciones,
          descripcion: `Gráfica de líneas con el porcentaje de extranjeros entre los residentes y entre los afiliados de ${nombre(estado.a)}.` };
      },
    });
  }

  function pintarFuentePeso() {
    const comp = comparando();
    document.getElementById("nota-peso-sola").hidden = comp;
    document.getElementById("nota-peso-comparacion").hidden = !comp;
    const a = ultimo(serieAfiliados(estado.a));
    const filas = [];
    if (comp) {
      const fuente = document.createDocumentFragment();
      fuente.append(fuenteAfiliados(), " (afiliados extranjeros ÷ total de afiliados de cada territorio). División: cálculo propio.");
      filas.push(["Fuente:", fuente],
        ["Último dato:", `media de ${I.mesLargo(a.fecha)}: ` + territoriosComparados().map((t) => {
          const p = ultimo(serieAfiliados(t.id));
          return `${nombre(t.id)} ${I.entero(p.valor)} ÷ ${I.entero(p.total)} = ${I.porcentaje(pct(p.valor, p.total))}`;
        }).join("; ")]);
    } else {
      const r = ultimo(D.residentes.datos[estado.a]);
      const fuente = document.createDocumentFragment();
      fuente.append("residentes: INE, ECP, ", I.enlace(D.residentes.fuente.url, `tabla ${D.residentes.fuente.tabla}`),
        " (extranjeros ÷ población total). Afiliados: ", fuenteAfiliados(),
        " (afiliados extranjeros ÷ total de afiliados). División: cálculo propio.");
      filas.push(["Fuente:", fuente],
        ["Último dato:", `residentes, ${fechaReferencia(r.fecha, "dia_1")}${estadoTexto(r.estado)}: ` +
          `${I.entero(r.valor)} ÷ ${I.entero(r.total)} = ${I.porcentaje(pct(r.valor, r.total))}; ` +
          `afiliados, media de ${I.mesLargo(a.fecha)}: ${I.entero(a.valor)} ÷ ${I.entero(a.total)} = ${I.porcentaje(pct(a.valor, a.total))}`]);
    }
    filas.push(["Publicación:", `${comp ? "" : `INE ${I.fechaCorta(D.residentes.fecha_publicacion)}; `}Seguridad Social ` +
      `${I.fechaCorta(D.afiliadosCcaa.fecha_publicacion)} (totales: ${I.fechaCorta(D.afiliadosCcaa.fecha_publicacion_totales)})`],
    ["Última actualización:", I.fechaCorta(I.masReciente([D.residentes.ultima_actualizacion, D.afiliadosCcaa.ultima_actualizacion]))]);
    I.pintarFuente(document.getElementById("fuente-peso"), filas);
  }

  // =====================================================================
  //  4. Relaciones y porcentajes (cálculo propio)
  // =====================================================================

  // Un cociente con una fila por territorio: resultado, numerador y denominador.
  function bloqueCociente({ titulo, etiqueta, filas, pie, notas }) {
    const bloque = crear("div", "cociente");
    bloque.append(crear("h3", null, titulo), crear("span", "etiqueta", etiqueta));
    for (const f of filas) {
      const caja = crear("div", `cociente-fila papel-${f.papel}`);
      if (filas.length > 1) caja.append(crear("div", "cociente-territorio", f.papel === "ref" ? `${f.nombre} (referencia)` : f.nombre));
      caja.append(crear("div", "cociente-cifra", I.porcentaje(pct(f.numerador, f.denominador))));
      const dl = crear("dl", "cociente-partes");
      dl.append(crear("dt", null, "Numerador"), crear("dd", null, `${I.entero(f.numerador)} ${f.queNumerador}`),
        crear("dt", null, "Denominador"), crear("dd", null, `${I.entero(f.denominador)} ${f.queDenominador}`));
      caja.append(dl);
      bloque.append(caja);
    }
    for (const p of pie) bloque.append(p);
    for (const texto of notas) {
      const p = crear("p", "nota");
      p.append(...[].concat(texto));
      bloque.append(p);
    }
    return bloque;
  }
  function detalle(...partes) {
    const d = crear("div", "cociente-detalle");
    d.append(...partes);
    return d;
  }

  function pintarCocientes() {
    const caja = document.getElementById("cocientes");
    caja.innerHTML = "";
    const ts = territoriosComparados();

    // 4.1 Afiliados ÷ residentes extranjeros: mismo territorio en los dos lados, misma fecha
    //     (día 1 del mes M y media del mes M). Siempre por nacionalidad, sin nacionalizados.
    const meses = new Set(D.afiliadosCcaa.meses);
    const comun = D.residentes.datos[ESPANA].filter((p) => meses.has(p.fecha)).pop();
    if (comun) {
      const i = D.afiliadosCcaa.meses.indexOf(comun.fecha);
      const filas = ts.map((t) => {
        const r = D.residentes.datos[t.id].find((p) => p.fecha === comun.fecha);
        return { nombre: nombre(t.id), papel: t.papel, numerador: D.afiliadosCcaa.datos[t.id].extranjeros[i],
          queNumerador: "afiliaciones de extranjeros", denominador: r.valor, queDenominador: "residentes de nacionalidad extranjera" };
      });
      const fuenteRes = document.createDocumentFragment();
      fuenteRes.append(`Denominador: a ${fechaReferencia(comun.fecha, "dia_1")} `, ...etiquetaSiProvisional(comun.estado),
        ". INE, ECP, ", I.enlace(D.residentes.fuente.url, `tabla ${D.residentes.fuente.tabla}`), ".");
      caja.append(bloqueCociente({
        titulo: "Relación entre afiliados extranjeros y residentes extranjeros",
        etiqueta: "Relación · cálculo propio",
        filas,
        pie: [detalle(`Numerador: media de ${I.mesLargo(comun.fecha)}. `, fuenteAfiliados(), "."), detalle(fuenteRes)],
        notas: [[negrita("Afiliados ≠ personas."),
          " Es una relación entre dos fuentes distintas, no una tasa: no dice qué parte de los extranjeros trabaja. " +
          "El numerador cuenta afiliaciones (quien tiene dos empleos cuenta dos veces); el denominador, personas de " +
          "todas las edades, trabajen o no. Numerador y denominador son siempre del mismo territorio, pero la " +
          "afiliación se cuenta donde se cotiza y el padrón donde se vive. El filtro «Incluir nacionalizados» no se " +
          "aplica: la afiliación solo existe por nacionalidad."]],
      }));
    }

    // 4.2 Españoles nacidos en el extranjero ÷ nacidos en el extranjero.
    const n0 = ultimo(D.nacidos.datos[ESPANA]);
    const pieNacidos = document.createDocumentFragment();
    pieNacidos.append(`A ${fechaReferencia(n0.fecha, "dia_1")} `, ...etiquetaSiProvisional(n0.estado),
      ". INE, ECP, ", I.enlace(D.nacidos.fuente.url, `tabla ${D.nacidos.fuente.tabla}`), ".");
    caja.append(bloqueCociente({
      titulo: "Con nacionalidad española entre los nacidos en el extranjero",
      etiqueta: "Porcentaje · cálculo propio",
      filas: ts.map((t) => {
        const n = ultimo(D.nacidos.datos[t.id]);
        return { nombre: nombre(t.id), papel: t.papel, numerador: n.espanoles_nacidos_extranjero,
          queNumerador: "españoles nacidos en el extranjero (incluye nacionalizados)",
          denominador: n.nacidos_extranjero, queDenominador: "residentes nacidos en el extranjero" };
      }),
      pie: [detalle(pieNacidos)],
      notas: ["El numerador es una cifra oficial del INE, pero no son solo personas nacionalizadas: incluye también a " +
        "españoles de nacimiento que nacieron fuera (por ejemplo, hijos de emigrantes españoles)."],
    }));

    // 4.3 Pendiente.
    const pendiente = crear("div", "cociente pendiente");
    pendiente.innerHTML = "<h3>Tasa de afiliación (16 a 64 años)</h3>" +
      '<span class="etiqueta">Pendiente</span>' +
      '<p class="nota">Sería afiliados extranjeros ÷ residentes extranjeros de 16 a 64 años. El INE sí publica ' +
      "la población por edad, pero la Seguridad Social solo publica la edad de los afiliados extranjeros en tres " +
      "tramos (menos de 34 años, de 35 a 54 y 55 o más), que no permiten separar a los mayores de 64. " +
      "Por eso no se calcula, ni en España ni por comunidades.</p>";
    caja.append(pendiente);
  }

  // =====================================================================
  //  5. Nacionalidades
  // =====================================================================

  // Ranking: los TOP países con más personas y el resto agrupado en «Otras».
  function ranking(paises, total) {
    const ordenados = paises.filter((p) => p.valor > 0).sort((a, b) => b.valor - a.valor);
    const top = ordenados.slice(0, TOP);
    const resto = total - top.reduce((s, p) => s + p.valor, 0);
    return top.map((p) => ({ ...p, otras: false })).concat([{ nombre: "Otras nacionalidades", valor: resto, otras: true }]);
  }

  // Escribe el valor al final de cada barra.
  function valoresBarras(texto) {
    return {
      id: "valoresBarras",
      afterDatasetsDraw(chart) {
        const ctx = chart.ctx;
        ctx.save();
        ctx.font = "12px system-ui, sans-serif";
        ctx.fillStyle = I.color("--texto");
        ctx.textBaseline = "middle";
        chart.data.datasets.forEach((_ds, d) => {
          chart.getDatasetMeta(d).data.forEach((barra, i) => ctx.fillText(texto(d, i), barra.x + 6, barra.y));
        });
        ctx.restore();
      },
    };
  }
  // En móvil, el nombre va encima de cada grupo de barras.
  function nombresEncima(nombres) {
    return {
      id: "nombresEncima",
      afterDatasetsDraw(chart) {
        if (!anchoEstrecho()) return;
        const ctx = chart.ctx;
        const metas = chart.data.datasets.map((_d, i) => chart.getDatasetMeta(i));
        ctx.save();
        ctx.font = "12px system-ui, sans-serif";
        ctx.fillStyle = I.color("--texto");
        ctx.textBaseline = "bottom";
        nombres.forEach((n, i) => {
          const primera = metas[0].data[i];
          ctx.fillText(n, chart.chartArea.left, primera.y - primera.height / 2 - 3);
        });
        ctx.restore();
      },
    };
  }

  function graficaBarras({ lienzo, contenedor, etiquetas, series, texto, tooltip, ejeX, descripcion, resumen }) {
    const estrecho = anchoEstrecho();
    const porFila = series.length;
    contenedor.style.height = `${etiquetas.length * (estrecho ? 34 + 17 * porFila : 14 + 18 * porFila) + (porFila > 1 ? 90 : 50)}px`;
    const anterior = Chart.getChart(lienzo);
    if (anterior) anterior.destroy();
    new Chart(lienzo, {
      type: "bar",
      data: {
        labels: etiquetas,
        datasets: series.map((s) => ({
          label: s.etiqueta,
          data: s.valores,
          backgroundColor: s.colores,
          maxBarThickness: estrecho ? 14 : 18,
          borderRadius: 3,
          borderSkipped: "start",
          categoryPercentage: porFila > 1 ? 0.86 : 0.8,
          barPercentage: 0.92,
        })),
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        layout: { padding: { right: estrecho ? 96 : 140, top: estrecho ? 20 : 0 } },
        plugins: {
          legend: { display: porFila > 1, align: "start",
            labels: { color: I.color("--texto"), boxWidth: 12, boxHeight: 12, padding: 14 } },
          tooltip: { callbacks: { label: tooltip } },
        },
        scales: {
          x: {
            beginAtZero: true,
            border: { display: false },
            grid: { color: I.color("--rejilla") },
            ticks: { color: I.color("--texto-2"), callback: ejeX, maxTicksLimit: estrecho ? 4 : 8 },
          },
          y: {
            grid: { display: false },
            border: { display: false },
            ticks: { display: !estrecho, autoSkip: false, color: I.color("--texto"), font: { size: 12 } },
          },
        },
      },
      plugins: [valoresBarras(texto), nombresEncima(etiquetas)],
    });
    lienzo.setAttribute("aria-label", `${descripcion} ${resumen}`);
  }

  function noDisponible(contenedorAviso, ids, motivo) {
    contenedorAviso.innerHTML = "";
    for (const id of ids) {
      const p = crear("p", "aviso-no-disponible");
      p.append(negrita(`No disponible para ${nombre(id)}.`), " ", motivo);
      contenedorAviso.append(p);
    }
  }

  // Residentes por nacionalidad: Censo anual (tabla 68527), para A (y B).
  function barrasResidentes() {
    const nac = D.nacionalidades;
    const i = nac.fechas.length - 1;
    const fecha = nac.fechas[i];
    const lienzo = document.getElementById("grafica-nac-residentes");
    const contenedor = document.getElementById("contenedor-nac-residentes");
    const paisesDe = (id) => nac.datos[id].paises.filter((p) => p.es_pais).map((p) => ({ nombre: p.pais, valor: p.valores[i] }));
    const totalDe = (id) => nac.datos[id].extranjeros[i];
    const filasA = ranking(paisesDe(estado.a), totalDe(estado.a));
    const titulo = document.getElementById("titulo-nac-residentes");
    const notaSola = document.getElementById("nota-nac-residentes-sola");
    const notaComp = document.getElementById("nota-nac-residentes-comparacion");
    notaSola.hidden = comparando();
    notaComp.hidden = !comparando();

    if (!comparando()) {
      const total = totalDe(estado.a);
      titulo.textContent = `Residentes extranjeros por nacionalidad · ${nombre(estado.a)}, a ${fechaReferencia(fecha, "dia_1")}`;
      const gris = I.color("--neutro");
      const azul = I.color("--serie-1");
      graficaBarras({
        lienzo, contenedor,
        etiquetas: filasA.map((f) => f.nombre),
        series: [{ etiqueta: nombre(estado.a), valores: filasA.map((f) => f.valor), colores: filasA.map((f) => (f.otras ? gris : azul)) }],
        texto: (_d, j) => {
          const f = filasA[j];
          const cantidad = anchoEstrecho() && f.valor >= 1e6 ? I.millones(f.valor).replace(" millones", " M") : I.entero(f.valor);
          return `${cantidad} (${I.porcentaje(pct(f.valor, total))})`;
        },
        tooltip: (item) => `${I.entero(filasA[item.dataIndex].valor)} (${I.porcentaje(pct(filasA[item.dataIndex].valor, total))} de los extranjeros)`,
        ejeX: (v) => (total >= 2e6 ? I.tickMillones(v) : I.entero(v)),
        descripcion: `Gráfica de barras: las ${TOP} nacionalidades con más residentes extranjeros en ${nombre(estado.a)} y el resto agrupado.`,
        resumen: filasA.map((f) => `${f.nombre}: ${I.entero(f.valor)}`).join(". ") + ".",
      });
      pintarFuenteNacionalidades(`sobre ${I.entero(total)} residentes extranjeros en ${nombre(estado.a)} (misma tabla); cálculo propio`);
      return;
    }

    // Comparación: las TOP nacionalidades de A, en % de los extranjeros de cada territorio.
    const ts = territoriosComparados();
    titulo.textContent = `Residentes extranjeros por nacionalidad, en % de los extranjeros de cada territorio, a ${fechaReferencia(fecha, "dia_1")}`;
    notaComp.textContent = `Las ${TOP} nacionalidades con más residentes en ${nombre(estado.a)} (territorio A), ordenadas de mayor a menor, ` +
      "y el resto agrupado en «Otras nacionalidades». Cada barra es el porcentaje sobre el total de extranjeros de su territorio.";
    const series = ts.map((t) => {
      const paises = new Map(paisesDe(t.id).map((p) => [p.nombre, p.valor]));
      const total = totalDe(t.id);
      const valores = filasA.filter((f) => !f.otras).map((f) => pct(paises.get(f.nombre) || 0, total));
      valores.push(100 - valores.reduce((s, v) => s + v, 0));
      return { etiqueta: t.papel === "ref" ? `${nombre(t.id)} (referencia)` : nombre(t.id), valores, colores: I.color(t.color), total };
    });
    graficaBarras({
      lienzo, contenedor,
      etiquetas: filasA.map((f) => f.nombre),
      series,
      texto: (d, j) => I.porcentaje(series[d].valores[j]),
      tooltip: (item) => `${item.dataset.label}: ${I.porcentaje(item.raw)} de sus ${I.entero(series[item.datasetIndex].total)} extranjeros`,
      ejeX: (v) => I.tickPorcentaje(v),
      descripcion: `Gráfica de barras agrupadas: peso de las ${TOP} principales nacionalidades de ${nombre(estado.a)} ` +
        `entre los extranjeros de ${series.map((s) => s.etiqueta).join(", ")}.`,
      resumen: filasA.map((f, j) => `${f.nombre}: ` + series.map((s) => `${s.etiqueta} ${I.porcentaje(s.valores[j])}`).join(", ")).join(". ") + ".",
    });
    pintarFuenteNacionalidades("sobre el total de extranjeros de cada territorio: " +
      series.map((s) => `${s.etiqueta} ${I.entero(s.total)}`).join("; ") + " (misma tabla); cálculo propio");
  }

  function pintarFuenteNacionalidades(porcentajes) {
    const nac = D.nacionalidades;
    const f = document.createDocumentFragment();
    f.append("INE, Censo anual de población, ", I.enlace(nac.fuente.url, `tabla ${nac.fuente.tabla}`), ".");
    I.pintarFuente(document.getElementById("fuente-nac-residentes"), [
      ["Fuente:", f],
      ["Fecha del dato:", `${fechaReferencia(nac.fecha_ultimo_dato, "dia_1")} (definitivo)`],
      ["Porcentajes:", porcentajes],
      ["Publicación:", nac.fecha_publicacion ? I.fechaCorta(nac.fecha_publicacion) : "no disponible"],
      ["Última actualización:", I.fechaCorta(nac.ultima_actualizacion)],
    ]);
  }

  // Afiliados por nacionalidad: la Seguridad Social solo lo publica para el total de España.
  function barrasAfiliados() {
    const afiliados = D.afiliados;
    const contenedor = document.getElementById("contenedor-nac-afiliados");
    const aviso = document.getElementById("aviso-nac-afiliados");
    const fuente = document.getElementById("fuente-nac-afiliados");
    const nota = document.getElementById("nota-nac-afiliados");
    const lienzo = document.getElementById("grafica-nac-afiliados");
    const pedidos = comparando() ? [estado.a, estado.b] : [estado.a];
    noDisponible(aviso, pedidos.filter((id) => id !== ESPANA),
      "La Seguridad Social publica los afiliados extranjeros por país de nacionalidad solo para el total de España; " +
      "por provincia solo distingue Unión Europea y resto del mundo.");
    const hayEspana = pedidos.includes(ESPANA);
    contenedor.hidden = !hayEspana;
    fuente.hidden = !hayEspana;
    nota.hidden = !hayEspana;
    const i = afiliados.meses.length - 1;
    const fecha = afiliados.meses[i];
    document.getElementById("titulo-nac-afiliados").textContent =
      `Afiliados extranjeros por nacionalidad${hayEspana ? ` · España, media de ${I.mesLargo(fecha)}` : ""}`;
    if (!hayEspana) {
      const previo = Chart.getChart(lienzo);
      if (previo) previo.destroy();
      return;
    }
    const total = afiliados.datos[afiliados.datos.length - 1].valor;
    const filas = ranking(afiliados.paises.filter((p) => p.es_pais).map((p) => ({ nombre: p.pais, valor: p.valores[i] })), total);
    const gris = I.color("--neutro");
    const color = I.color(comparando() ? (estado.a === ESPANA ? COLOR_A : COLOR_B) : "--serie-2");
    graficaBarras({
      lienzo, contenedor,
      etiquetas: filas.map((f) => f.nombre),
      series: [{ etiqueta: "España", valores: filas.map((f) => f.valor), colores: filas.map((f) => (f.otras ? gris : color)) }],
      texto: (_d, j) => {
        const f = filas[j];
        const cantidad = anchoEstrecho() && f.valor >= 1e6 ? I.millones(f.valor).replace(" millones", " M") : I.entero(f.valor);
        return `${cantidad} (${I.porcentaje(pct(f.valor, total))})`;
      },
      tooltip: (item) => `${I.entero(filas[item.dataIndex].valor)} (${I.porcentaje(pct(filas[item.dataIndex].valor, total))} de los afiliados extranjeros)`,
      ejeX: I.tickMillones,
      descripcion: `Gráfica de barras: las ${TOP} nacionalidades con más afiliados extranjeros en España y el resto agrupado.`,
      resumen: filas.map((f) => `${f.nombre}: ${I.entero(f.valor)}`).join(". ") + ".",
    });
    I.pintarFuente(fuente, [
      ["Fuente:", I.enlace(afiliados.fuente.url, "Seguridad Social, afiliados medios extranjeros")],
      ["Fecha del dato:", `media de ${I.mesLargo(fecha)}`],
      ["Porcentajes:", `sobre ${I.entero(total)} afiliados extranjeros en España (mismo fichero); cálculo propio`],
      ["Publicación:", I.fechaCorta(afiliados.fecha_publicacion)],
      ["Última actualización:", I.fechaCorta(afiliados.ultima_actualizacion)],
    ]);
  }

  // =====================================================================
  //  6. Tablas
  // =====================================================================
  const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const NOMBRES_CORTOS = { espana: "España", valenciana: "C. Valenc.", "castilla-la-mancha": "C.-La Mancha",
    "castilla-leon": "C. y León", madrid: "Madrid", murcia: "Murcia", baleares: "Baleares", "pais-vasco": "P. Vasco" };

  // Texto en versión larga (pantallas anchas) y corta (móvil); el CSS muestra una u otra.
  function doble(largo, corto) {
    const frag = document.createDocumentFragment();
    frag.append(crear("span", "solo-ancho", largo), crear("span", "solo-estrecho", corto));
    return frag;
  }
  function fechaDoble(largo, fecha, conDia) {
    const [a, m] = fecha.split("-");
    return doble(largo, `${conDia ? "1 " : ""}${MESES_CORTOS[Number(m) - 1]} ${a}`);
  }
  function celda(contenido, numerica, etiqueta = "td") {
    const td = document.createElement(etiqueta);
    if (numerica) td.className = "num";
    if (etiqueta === "th") td.scope = "col";
    td.append(contenido);
    return td;
  }
  function pintarCabecera(tabla, columnas) {
    const tr = document.createElement("tr");
    columnas.forEach((c, i) => tr.append(celda(Array.isArray(c) ? doble(c[0], c[1]) : c, i > 0, "th")));
    const thead = tabla.querySelector("thead");
    thead.innerHTML = "";
    thead.append(tr);
  }
  function columnaTerritorio(t) {
    const largo = t.papel === "ref" ? `% ${nombre(t.id)} (ref.)` : `% ${nombre(t.id)}`;
    return [largo, NOMBRES_CORTOS[t.id] || nombre(t.id)];
  }

  function tablaAfiliados() {
    const tabla = document.getElementById("tabla-afiliados");
    const cuerpo = tabla.querySelector("tbody");
    cuerpo.innerHTML = "";
    document.getElementById("titulo-tabla-afiliados").textContent = comparando()
      ? "Afiliados: % de extranjeros, últimos 24 meses"
      : `Afiliados · ${nombre(estado.a)}: últimos 24 meses`;
    const meses = D.afiliadosCcaa.meses.slice(-24).reverse();
    if (!comparando()) {
      pintarCabecera(tabla, ["Mes (media)", ["Afiliados extranjeros", "Extranjeros"], ["Total de afiliados", "Total"], ["% extranjeros", "%"]]);
      const serie = new Map(serieAfiliados(estado.a).map((p) => [p.fecha, p]));
      for (const m of meses) {
        const p = serie.get(m);
        const tr = document.createElement("tr");
        tr.append(celda(fechaDoble(I.conMayuscula(I.mesLargo(m)), m, false)), celda(I.entero(p.valor), true),
          celda(I.entero(p.total), true), celda(I.porcentaje(pct(p.valor, p.total)), true));
        cuerpo.append(tr);
      }
      return;
    }
    const ts = territoriosComparados();
    pintarCabecera(tabla, ["Mes (media)", ...ts.map(columnaTerritorio)]);
    const series = ts.map((t) => new Map(serieAfiliados(t.id).map((p) => [p.fecha, p])));
    for (const m of meses) {
      const tr = document.createElement("tr");
      tr.append(celda(fechaDoble(I.conMayuscula(I.mesLargo(m)), m, false)));
      series.forEach((s) => { const p = s.get(m); tr.append(celda(I.porcentaje(pct(p.valor, p.total)), true)); });
      cuerpo.append(tr);
    }
  }

  function tablaResidentes() {
    const tx = textosResidentes();
    const tabla = document.getElementById("tabla-residentes");
    const cuerpo = tabla.querySelector("tbody");
    cuerpo.innerHTML = "";
    document.getElementById("titulo-tabla-residentes").textContent = comparando()
      ? `Residentes: ${tx.cuota}, últimos 8 trimestres`
      : `Residentes · ${nombre(estado.a)}: últimos 8 trimestres`;
    const fechas = serieResidentes(ESPANA).slice(-8).map((p) => p.fecha).reverse();
    if (!comparando()) {
      pintarCabecera(tabla, ["Fecha", tx.columna, ["Población total", "Total"], ["% sobre la población", "%"]]);
      const serie = new Map(serieResidentes(estado.a).map((p) => [p.fecha, p]));
      for (const f of fechas) {
        const p = serie.get(f);
        const tr = document.createElement("tr");
        const cifra = document.createDocumentFragment();
        cifra.append(I.entero(p.valor));
        if (I.esNoDefinitivo(p.estado)) cifra.append(" ", I.etiquetaEstado(p.estado));
        tr.append(celda(fechaDoble(I.conMayuscula(fechaReferencia(f, "dia_1")), f, true)), celda(cifra, true),
          celda(I.entero(p.total), true), celda(I.porcentaje(pct(p.valor, p.total)), true));
        cuerpo.append(tr);
      }
      return;
    }
    const ts = territoriosComparados();
    pintarCabecera(tabla, ["Fecha", ...ts.map(columnaTerritorio)]);
    const series = ts.map((t) => new Map(serieResidentes(t.id).map((p) => [p.fecha, p])));
    for (const f of fechas) {
      const tr = document.createElement("tr");
      const primera = series[0].get(f);
      const contenido = document.createDocumentFragment();
      contenido.append(fechaDoble(I.conMayuscula(fechaReferencia(f, "dia_1")), f, true));
      if (I.esNoDefinitivo(primera.estado)) contenido.append(" ", I.etiquetaEstado(primera.estado));
      tr.append(celda(contenido));
      series.forEach((s) => { const p = s.get(f); tr.append(celda(I.porcentaje(pct(p.valor, p.total)), true)); });
      cuerpo.append(tr);
    }
  }

  // =====================================================================
  //  Arranque
  // =====================================================================
  async function iniciar() {
    try {
      const [residentes, nacidos, nacionalidades, afiliados, afiliadosCcaa] = await Promise.all([
        I.cargarJSON("data/inmigracion_residentes_ccaa.json"),
        I.cargarJSON("data/inmigracion_nacidos_extranjero_ccaa.json"),
        I.cargarJSON("data/inmigracion_residentes_nacionalidades.json"),
        I.cargarJSON("data/inmigracion_afiliados.json"),
        I.cargarJSON("data/inmigracion_afiliados_ccaa.json"),
      ]);
      Object.assign(D, { residentes, nacidos, nacionalidades, afiliados, afiliadosCcaa });
      D.nombres = new Map(residentes.territorios.map((t) => [t.id, t.nombre]));

      leerTerritoriosIniciales();
      const filtro = document.getElementById("filtro-residentes");
      estado.nacionalizados = filtro.checked;

      const redibujarEvolucion = graficaEvolucion();
      const redibujarPeso = graficaPeso();
      function pintarTodo() {
        document.getElementById("filtro-residentes-estado").textContent =
          estado.nacionalizados ? "Ahora: nacidos en el extranjero" : "Ahora: nacionalidad extranjera";
        pintarDefinicionNacidos();
        pintarTarjetas();
        redibujarEvolucion();
        redibujarPeso();
        pintarCocientes();
        barrasResidentes();
        barrasAfiliados();
        tablaAfiliados();
        tablaResidentes();
      }
      pintarSelectores(() => { guardarTerritorios(); pintarTodo(); });
      filtro.addEventListener("change", () => { estado.nacionalizados = filtro.checked; pintarTodo(); });
      guardarTerritorios();
      pintarTodo();

      I.alCambiarTema(pintarTodo);
      let estrechoAntes = anchoEstrecho();
      window.addEventListener("resize", () => {
        if (anchoEstrecho() !== estrechoAntes) {
          estrechoAntes = anchoEstrecho();
          pintarTodo();
        }
      });
    } catch (error) {
      I.mostrarError(error);
    }
  }

  document.addEventListener("DOMContentLoaded", iniciar);
})();
