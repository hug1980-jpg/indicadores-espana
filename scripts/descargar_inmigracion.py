"""
Descarga los datos del apartado de Inmigración y los guarda en /data:

  data/inmigracion_residentes.json
      Población extranjera residente y población total (INE, Estadística
      Continua de Población, tabla 59585, series ECP701 y ECP4961).
  data/inmigracion_nacidos_extranjero.json
      Población residente por país de nacimiento (España/extranjero) y
      nacionalidad (INE, Estadística Continua de Población, tabla 79273).
  data/inmigracion_residentes_nacionalidades.json
      Población extranjera residente por país de nacionalidad, en España y en cada
      comunidad y ciudad autónoma (INE, Censo anual de población, tabla 68527).
  data/inmigracion_afiliados.json
      Afiliados medios extranjeros a la Seguridad Social, mensual, total y por
      país de nacionalidad (Seguridad Social, Ministerio de Inclusión,
      Seguridad Social y Migraciones: ficheros anuales en Excel).
  data/inmigracion_residentes_ccaa.json
  data/inmigracion_nacidos_extranjero_ccaa.json
  data/inmigracion_afiliados_ccaa.json
      Las mismas series por comunidad y ciudad autónoma (INE, ECP, tablas 59587 y
      79274; Seguridad Social, hojas por provincia de los ficheros anuales).

Uso:
    python3 scripts/descargar_inmigracion.py

Cada fichero se valida y se guarda por separado: si uno falla, los demás se
actualizan igualmente. El que falla no se toca, el error se apunta en
data/errores.log y el script termina con código 1.
"""

import html
import re
import sys
import time
from datetime import datetime, timezone
from urllib.parse import urljoin

from comun import (
    CARPETA_DATOS,
    ErrorDeDatos,
    descargar_bytes,
    descargar_json,
    descargar_texto,
    guardar_indicador,
    leer_json,
    registrar_error,
    validar_serie_fechas,
    validar_serie_mensual,
)
from territorios import COMUNIDADES, ESPANA, POR_NOMBRE_INE, PROVINCIA_A_COMUNIDAD, TERRITORIOS, lista_publica
from xlsx_simple import LibroExcel

INE = "INE (Instituto Nacional de Estadística)"
OPERACION_ECP = "Estadística Continua de Población (ECP)"
PUBLICACION_ECP = 610  # código de la ECP en el calendario de publicaciones del INE
SEG_SOCIAL = "Seguridad Social (Ministerio de Inclusión, Seguridad Social y Migraciones)"
URL_PAGINA_AFILIADOS = ("https://www.seg-social.es/wps/portal/wss/internet/EstadisticasPresupuestosEstudios/"
                        "Estadisticas/EST8/EST10/EST290/EST292")
URL_PAGINA_AFILIADOS_TOTALES = ("https://www.seg-social.es/wps/portal/wss/internet/EstadisticasPresupuestosEstudios/"
                                "Estadisticas/EST8/EST10/EST290/EST291")


def url_serie_ine(serie):
    return f"https://servicios.ine.es/wstempus/js/ES/DATOS_SERIE/{serie}?nult=1000&tip=A"


def url_tabla_ine(tabla):
    return f"https://www.ine.es/jaxiT3/Tabla.htm?t={tabla}"


# =====================================================================
#  INE
# =====================================================================

def descargar_serie_ine(serie):
    """Devuelve (nombre, [{fecha 'AAAA-MM', valor, estado}]) de una serie del INE."""
    respuesta = descargar_json(url_serie_ine(serie))
    if not isinstance(respuesta, dict) or respuesta.get("COD") != serie or "Data" not in respuesta:
        raise ErrorDeDatos(f"{serie}: la respuesta del INE no tiene el formato esperado")
    datos = []
    for punto in respuesta["Data"]:
        fecha = re.match(r"(\d{4})-(\d{2})-01", str(punto.get("Fecha", "")))
        if not fecha:
            raise ErrorDeDatos(f"{serie}: fecha inesperada {punto.get('Fecha')!r}")
        if punto.get("Valor") is None:
            raise ErrorDeDatos(f"{serie}: falta el valor de {punto.get('Fecha')}")
        datos.append({
            "fecha": f"{fecha.group(1)}-{fecha.group(2)}",
            "valor": int(round(punto["Valor"])),
            "estado": punto.get("T3_TipoDato") or "Sin especificar",
        })
    datos.sort(key=lambda p: p["fecha"])
    return str(respuesta.get("Nombre", "")).strip(), datos


def fecha_publicacion_ine(fecha, estado):
    """Busca en el calendario del INE cuándo se publicó el dato de referencia `fecha` (AAAA-MM).

    El calendario nombra cada publicación con su fecha de referencia, p. ej.
    "Estadística Continua de Población 2026-10-01" o "... Datos definitivos 01/01/2026".
    Devuelve la fecha de publicación en formato AAAA-MM-DD, o None si no aparece.
    """
    calendario = descargar_json(f"https://servicios.ine.es/wstempus/js/ES/PUBLICACIONFECHA_PUBLICACION/{PUBLICACION_ECP}")
    anyo, mes = fecha.split("-")
    marcas = (f"{anyo}-{mes}-01", f"01/{mes}/{anyo}")
    ahora = datetime.now(timezone.utc).timestamp() * 1000
    candidatas = [p for p in calendario
                  if any(m in p.get("Nombre", "") for m in marcas) and p.get("Fecha", 0) <= ahora]
    definitivas = [p for p in candidatas if "definitiv" in p["Nombre"].lower()]
    if estado == "Definitivo" and definitivas:
        candidatas = definitivas
    elif estado != "Definitivo":
        candidatas = [p for p in candidatas if p not in definitivas]
    if not candidatas:
        return None
    ultima = max(candidatas, key=lambda p: p["Fecha"])
    return datetime.fromtimestamp(ultima["Fecha"] / 1000, timezone.utc).strftime("%Y-%m-%d")


def actualizar_residentes():
    ruta = CARPETA_DATOS / "inmigracion_residentes.json"
    anterior = leer_json(ruta)
    print("  Descargando ECP701 (extranjeros) y ECP4961 (población total)...")
    _, extranjeros = descargar_serie_ine("ECP701")
    _, total = descargar_serie_ine("ECP4961")
    total_por_fecha = {p["fecha"]: p for p in total}

    datos = []
    for p in extranjeros:
        t = total_por_fecha.get(p["fecha"])
        if t is None:
            raise ErrorDeDatos(f"falta la población total de {p['fecha']}")
        if t["valor"] <= p["valor"]:
            raise ErrorDeDatos(f"en {p['fecha']} los extranjeros superan a la población total")
        datos.append({"fecha": p["fecha"], "valor": p["valor"], "total": t["valor"], "estado": p["estado"]})

    validar_serie_fechas(datos, anterior, minimo_puntos=40, rango=(100_000, 100_000_000), campos=("valor", "total"))
    ultimo = datos[-1]
    nuevo = {
        "indicador": "Población extranjera residente",
        "descripcion": ("Personas de nacionalidad extranjera que residen en España, según la Estadística "
                        "Continua de Población del INE (elaborada a partir del padrón municipal). "
                        "Incluye también la población total residente."),
        "unidad": "personas",
        "frecuencia": "trimestral (semestral hasta 2021)",
        "tipo_fecha": "dia_1",  # cada dato se refiere al día 1 del mes indicado
        "fuente": {
            "organismo": INE,
            "operacion": OPERACION_ECP,
            "tabla": "59585",
            "series": {"extranjeros": "ECP701", "total": "ECP4961"},
            "url": url_tabla_ine("59585"),
            "url_api": [url_serie_ine("ECP701"), url_serie_ine("ECP4961")],
        },
        "fecha_ultimo_dato": ultimo["fecha"],
        "estado_ultimo_dato": ultimo["estado"],
        "fecha_publicacion": fecha_publicacion_ine(ultimo["fecha"], ultimo["estado"]),
        "ultima_actualizacion": None,  # se rellena al guardar
        "datos": datos,
    }
    cambiado = guardar_indicador(ruta, nuevo, anterior)
    informar(ruta, cambiado, ultimo["fecha"], ultimo["estado"])


# Series nacionales de la tabla 79273 (nacionalidad × país de nacimiento).
SERIES_NACIMIENTO = {
    "nacidos_extranjero": ("ECP239561", "Total. Total Nacional. Total. Extranjero."),
    "espanoles_nacidos_extranjero": ("ECP239548", "Total. Total Nacional. Española. Extranjero."),
    "extranjeros_nacidos_espana": ("ECP239403", "Total. Total Nacional. Extranjera. España."),
    "extranjeros": ("ECP239404", "Total. Total Nacional. Extranjera. Total."),
    "total": ("ECP239573", "Total. Total Nacional. Total. Total."),
}


def actualizar_nacidos_extranjero():
    ruta = CARPETA_DATOS / "inmigracion_nacidos_extranjero.json"
    anterior = leer_json(ruta)
    print("  Descargando 5 series de la tabla 79273 (nacionalidad y país de nacimiento)...")
    series = {}
    for campo, (codigo, nombre_esperado) in SERIES_NACIMIENTO.items():
        nombre, datos_serie = descargar_serie_ine(codigo)
        # Comprobamos que el código sigue significando lo mismo (el INE no reutiliza
        # códigos, pero así detectamos cualquier sorpresa).
        if not nombre.startswith(nombre_esperado):
            raise ErrorDeDatos(f"{codigo}: el nombre de la serie ha cambiado ({nombre!r})")
        series[campo] = {p["fecha"]: p for p in datos_serie}

    datos = []
    for fecha in sorted(series["nacidos_extranjero"]):
        fila = {"fecha": fecha}
        for campo in SERIES_NACIMIENTO:
            punto = series[campo].get(fecha)
            if punto is None:
                raise ErrorDeDatos(f"falta {campo} en {fecha}")
            fila[campo] = punto["valor"]
        fila["estado"] = series["nacidos_extranjero"][fecha]["estado"]
        # Coherencia interna: los nacidos fuera son los españoles nacidos fuera más
        # los extranjeros nacidos fuera (= extranjeros − extranjeros nacidos en España).
        reconstruido = (fila["espanoles_nacidos_extranjero"] + fila["extranjeros"]
                        - fila["extranjeros_nacidos_espana"])
        if abs(reconstruido - fila["nacidos_extranjero"]) > 2:
            raise ErrorDeDatos(f"{fecha}: las series de la tabla 79273 no cuadran entre sí")
        if not fila["nacidos_extranjero"] < fila["total"]:
            raise ErrorDeDatos(f"{fecha}: los nacidos en el extranjero superan a la población total")
        datos.append(fila)

    # Debe coincidir con la serie de extranjeros que ya usa la web (tabla 59585).
    residentes = leer_json(CARPETA_DATOS / "inmigracion_residentes.json")
    if residentes:
        por_fecha = {p["fecha"]: p["valor"] for p in residentes["datos"]}
        for fila in datos:
            if fila["fecha"] in por_fecha and por_fecha[fila["fecha"]] != fila["extranjeros"]:
                print(f"  Aviso: en {fila['fecha']} la tabla 79273 da {fila['extranjeros']} extranjeros "
                      f"y la 59585 da {por_fecha[fila['fecha']]}.")

    validar_serie_fechas(datos, anterior, minimo_puntos=40, rango=(50_000, 100_000_000),
                         campos=tuple(SERIES_NACIMIENTO))
    ultimo = datos[-1]
    nuevo = {
        "indicador": "Población residente nacida en el extranjero",
        "descripcion": ("Población residente en España según su país de nacimiento (España/extranjero) "
                        "y su nacionalidad (española/extranjera), según la Estadística Continua de "
                        "Población del INE. 'Españoles nacidos en el extranjero' incluye a las personas "
                        "nacionalizadas y también a españoles de nacimiento nacidos fuera."),
        "unidad": "personas",
        "frecuencia": "trimestral (semestral hasta 2021)",
        "tipo_fecha": "dia_1",
        "fuente": {
            "organismo": INE,
            "operacion": OPERACION_ECP,
            "tabla": "79273",
            "series": {campo: codigo for campo, (codigo, _) in SERIES_NACIMIENTO.items()},
            "url": url_tabla_ine("79273"),
            "url_api": [url_serie_ine(codigo) for codigo, _ in SERIES_NACIMIENTO.values()],
        },
        "fecha_ultimo_dato": ultimo["fecha"],
        "estado_ultimo_dato": ultimo["estado"],
        "fecha_publicacion": fecha_publicacion_ine(ultimo["fecha"], ultimo["estado"]),
        "ultima_actualizacion": None,
        "datos": datos,
    }
    cambiado = guardar_indicador(ruta, nuevo, anterior)
    informar(ruta, cambiado, ultimo["fecha"], ultimo["estado"])


# ---------------------------------------------------------------------
#  Nacionalidades por territorio: Censo anual de población (tabla 68527)
# ---------------------------------------------------------------------

TABLA_CENSO_NACIONALIDAD = "68527"
PUBLICACION_CENSO = 31  # «Censos Anuales de Población» en el calendario del INE

# Categorías de la tabla que no son un país concreto: cuentan en el total de
# extranjeros, pero no entran en el ranking (en la web van dentro de «Otras»).
def es_pais(nombre):
    n = nombre.lower()
    return not (n == "apátridas" or n.startswith(("otros países", "otro país")))


def fecha_publicacion_censo(anyo):
    """Fecha de la publicación más reciente del censo con datos a 1 de enero de `anyo`."""
    calendario = descargar_json(
        f"https://servicios.ine.es/wstempus/js/ES/PUBLICACIONFECHA_PUBLICACION/{PUBLICACION_CENSO}")
    ahora = datetime.now(timezone.utc).timestamp() * 1000
    candidatas = [p for p in calendario
                  if f"01/01/{anyo}" in p.get("Nombre", "") and p.get("Fecha") and p["Fecha"] <= ahora]
    if not candidatas:
        return None
    ultima = max(candidatas, key=lambda p: p["Fecha"])
    return datetime.fromtimestamp(ultima["Fecha"] / 1000, timezone.utc).strftime("%Y-%m-%d")


def actualizar_residentes_nacionalidades():
    ruta = CARPETA_DATOS / "inmigracion_residentes_nacionalidades.json"
    anterior = leer_json(ruta)
    print(f"  Descargando la tabla {TABLA_CENSO_NACIONALIDAD} del censo anual (población por país de nacionalidad)...")
    tabla = descargar_json(
        f"https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/{TABLA_CENSO_NACIONALIDAD}?nult=50&tip=A")
    if not isinstance(tabla, list):
        raise ErrorDeDatos(f"la tabla {TABLA_CENSO_NACIONALIDAD} no tiene el formato esperado: {str(tabla)[:200]}")

    # valores[(territorio, categoría)] = {"AAAA-01": personas}
    valores = {}
    for s in tabla:
        partes = [x.strip() for x in str(s.get("Nombre", "")).split(".")]
        # "Madrid, Comunidad de. Población. Total. Marruecos. Dato base."
        if len(partes) < 4 or partes[1] != "Población" or partes[2] != "Total":
            continue
        territorio = POR_NOMBRE_INE.get(partes[0])
        if territorio is None:
            continue  # provincias
        serie = {}
        for punto in s.get("Data", []):
            fecha = re.match(r"(\d{4})-01-01", str(punto.get("Fecha", "")))
            if not fecha or punto.get("Valor") is None:
                raise ErrorDeDatos(f"{s.get('COD')}: dato inesperado {punto}")
            serie[f"{fecha.group(1)}-01"] = int(round(punto["Valor"]))
        clave = (territorio["id"], partes[3])
        # Algunas comunidades se llaman igual que su provincia (p. ej., Cantabria):
        # si aparecen dos veces, deben tener los mismos datos.
        if clave in valores and valores[clave] != serie:
            raise ErrorDeDatos(f"{partes[0]} / {partes[3]} aparece dos veces con datos distintos")
        valores[clave] = serie

    fechas = sorted({f for serie in valores.values() for f in serie})
    if len(fechas) < 2:
        raise ErrorDeDatos(f"la tabla {TABLA_CENSO_NACIONALIDAD} solo tiene {len(fechas)} años")
    datos = {}
    for t in TERRITORIOS:
        categorias = {cat: serie for (tid, cat), serie in valores.items() if tid == t["id"]}
        if "Total" not in categorias or "Española" not in categorias:
            raise ErrorDeDatos(f"faltan el total o los españoles de {t['nombre']}")
        # La tabla no trae una fila de «extranjeros»: son el total menos los españoles.
        try:
            extranjeros = [categorias["Total"][f] - categorias["Española"][f] for f in fechas]
        except KeyError as falta:
            raise ErrorDeDatos(f"falta el año {falta} en {t['nombre']}")
        otras = {c: serie for c, serie in categorias.items() if c not in ("Total", "Española")}
        # Comprobación: los países y las categorías agrupadas suman el total de extranjeros.
        for i, f in enumerate(fechas):
            suma = sum(serie.get(f, 0) for serie in otras.values())
            if abs(suma - extranjeros[i]) > 2:
                raise ErrorDeDatos(f"{t['nombre']} {f}: los países suman {suma} y el total de extranjeros es {extranjeros[i]}")
        paises = [{"pais": c, "es_pais": es_pais(c), "valores": [serie.get(f, 0) for f in fechas]}
                  for c, serie in sorted(otras.items()) if any(serie.values())]
        datos[t["id"]] = {"extranjeros": extranjeros, "paises": paises}

    if len([p for p in datos[ESPANA]["paises"] if p["es_pais"]]) < 30:
        raise ErrorDeDatos("hay menos de 30 países en el total de España")
    # Comprobación con la ECP: a 1 de enero, el censo y la ECP dan la misma cifra.
    residentes = leer_json(CARPETA_DATOS / "inmigracion_residentes.json")
    if residentes:
        ecp = {p["fecha"]: p["valor"] for p in residentes["datos"]}
        for i, f in enumerate(fechas):
            if f in ecp and ecp[f] != datos[ESPANA]["extranjeros"][i]:
                print(f"  Aviso: en {f} el censo da {datos[ESPANA]['extranjeros'][i]} extranjeros y la ECP {ecp[f]}.")
    if anterior and anterior.get("fechas") and fechas[-1] < anterior["fechas"][-1]:
        raise ErrorDeDatos(f"el último año descargado ({fechas[-1]}) es anterior al que ya teníamos")

    ultima = fechas[-1]
    nuevo = {
        "indicador": "Población extranjera residente por país de nacionalidad y territorio",
        "descripcion": ("Personas de nacionalidad extranjera residentes en España y en cada comunidad y ciudad "
                        "autónoma, por país de nacionalidad, a 1 de enero de cada año, según el Censo anual de "
                        "población del INE. Las categorías agrupadas del INE («Otros países de…») y los apátridas "
                        "cuentan en el total, pero no son un país (es_pais = false)."),
        "unidad": "personas",
        "frecuencia": "anual (a 1 de enero)",
        "tipo_fecha": "dia_1",
        "fuente": {
            "organismo": INE,
            "operacion": "Censo anual de población",
            "tabla": TABLA_CENSO_NACIONALIDAD,
            "url": url_tabla_ine(TABLA_CENSO_NACIONALIDAD),
            "url_api": f"https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/{TABLA_CENSO_NACIONALIDAD}?nult=50&tip=A",
        },
        "fecha_ultimo_dato": ultima,
        "estado_ultimo_dato": "Definitivo",
        "fecha_publicacion": fecha_publicacion_censo(ultima[:4]),
        "ultima_actualizacion": None,
        "territorios": lista_publica(),
        "fechas": fechas,
        "datos": datos,
    }
    cambiado = guardar_indicador(ruta, nuevo, anterior, compacto=True)
    informar(ruta, cambiado, ultima, "Definitivo")


# ---------------------------------------------------------------------
#  Residentes y nacidos en el extranjero por territorio (ECP)
# ---------------------------------------------------------------------

def series_de_tabla(tabla, elegir):
    """Recorre las series de una tabla del INE y devuelve {(id_territorio, campo): código}.

    `elegir(partes)` recibe el nombre de la serie partido por puntos y devuelve
    (nombre_INE_del_territorio, campo) si interesa, o None.
    """
    respuesta = descargar_json(f"https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/{tabla}?nult=1&tip=A")
    if not isinstance(respuesta, list):
        raise ErrorDeDatos(f"la tabla {tabla} no tiene el formato esperado: {str(respuesta)[:200]}")
    codigos = {}
    for s in respuesta:
        partes = [x.strip() for x in str(s.get("Nombre", "")).split(".") if x.strip()]
        elegido = elegir(partes)
        if elegido and elegido[0] in POR_NOMBRE_INE:
            codigos[(POR_NOMBRE_INE[elegido[0]]["id"], elegido[1])] = s["COD"]
    return codigos


def descargar_por_territorio(tabla, codigos, campos):
    """Descarga las series y devuelve {id_territorio: [{fecha, campo1, campo2..., estado}]}."""
    datos = {}
    for t in TERRITORIOS:
        series = {}
        for campo in campos:
            codigo = codigos.get((t["id"], campo))
            if codigo is None:
                raise ErrorDeDatos(f"tabla {tabla}: no se encuentra la serie {campo} de {t['nombre']}")
            _, puntos = descargar_serie_ine(codigo)
            series[campo] = {p["fecha"]: p for p in puntos}
            time.sleep(0.15)  # pequeña pausa para no saturar la API del INE
        filas = []
        referencia = series[campos[0]]
        for fecha in sorted(referencia):
            fila = {"fecha": fecha}
            for campo in campos:
                if fecha not in series[campo]:
                    raise ErrorDeDatos(f"tabla {tabla}: falta {campo} de {t['nombre']} en {fecha}")
                fila[campo] = series[campo][fecha]["valor"]
            fila["estado"] = referencia[fecha]["estado"]
            filas.append(fila)
        datos[t["id"]] = filas
    return datos


def margen_redondeo(valor):
    """Diferencia máxima admitida por redondeos del INE: 2 personas o una cienmilésima del valor."""
    return max(2, abs(valor) * 1e-5)


def comprobar_suma_comunidades(datos, campos):
    """La suma de las comunidades y ciudades autónomas debe dar el total de España
    (salvo diferencias mínimas de redondeo del INE)."""
    espana = {p["fecha"]: p for p in datos[ESPANA]}
    for fecha, punto in espana.items():
        for campo in campos:
            suma = 0
            for t in COMUNIDADES:
                fila = next((p for p in datos[t["id"]] if p["fecha"] == fecha), None)
                if fila is None:
                    raise ErrorDeDatos(f"falta {t['nombre']} en {fecha}")
                suma += fila[campo]
            if abs(suma - punto[campo]) > margen_redondeo(punto[campo]):
                raise ErrorDeDatos(f"{fecha}: las comunidades suman {suma} de {campo} y España {punto[campo]}")


def validar_territorios(datos, anterior, campos):
    for t in TERRITORIOS:
        previo = anterior and {"datos": anterior.get("datos", {}).get(t["id"], [])}
        validar_serie_fechas(datos[t["id"]], previo, minimo_puntos=40, rango=(0, 100_000_000), campos=campos)


def actualizar_residentes_ccaa():
    ruta = CARPETA_DATOS / "inmigracion_residentes_ccaa.json"
    anterior = leer_json(ruta)
    tabla = "59587"

    def elegir(partes):
        # "Ceuta. Todas las edades. Extranjera. Total. Población. Número."
        # "Total Nacional. Extranjera. Todas las edades. Total. Población. Número."
        if "Todas las edades" not in partes or len(partes) < 4:
            return None
        resto = [x for x in partes[1:4] if x != "Todas las edades"]
        nacionalidad, sexo = resto[0], resto[1]
        if sexo != "Total":
            return None
        campo = {"Extranjera": "valor", "Total": "total"}.get(nacionalidad)
        return (partes[0], campo) if campo else None

    print(f"  Buscando las series de la tabla {tabla} (nacionalidad por comunidad)...")
    codigos = series_de_tabla(tabla, elegir)
    print(f"  Descargando {len(TERRITORIOS) * 2} series...")
    datos = descargar_por_territorio(tabla, codigos, ("valor", "total"))
    comprobar_suma_comunidades(datos, ("valor", "total"))
    validar_territorios(datos, anterior, ("valor", "total"))
    nacional = leer_json(CARPETA_DATOS / "inmigracion_residentes.json")
    if nacional and [(p["fecha"], p["valor"], p["total"]) for p in nacional["datos"]] != \
            [(p["fecha"], p["valor"], p["total"]) for p in datos[ESPANA]]:
        print("  Aviso: el total de España de la tabla 59587 no coincide con la tabla 59585.")

    ultimo = datos[ESPANA][-1]
    nuevo = {
        "indicador": "Población extranjera residente por territorio",
        "descripcion": ("Personas de nacionalidad extranjera y población total residente en España y en cada "
                        "comunidad y ciudad autónoma, según la Estadística Continua de Población del INE. "
                        "En cada dato, 'valor' son los extranjeros y 'total' la población total."),
        "unidad": "personas",
        "frecuencia": "trimestral (semestral hasta 2021)",
        "tipo_fecha": "dia_1",
        "fuente": {
            "organismo": INE,
            "operacion": OPERACION_ECP,
            "tabla": tabla,
            "url": url_tabla_ine(tabla),
            "series": {f"{tid}.{campo}": cod for (tid, campo), cod in sorted(codigos.items())
                       if campo in ("valor", "total")},
        },
        "fecha_ultimo_dato": ultimo["fecha"],
        "estado_ultimo_dato": ultimo["estado"],
        "fecha_publicacion": fecha_publicacion_ine(ultimo["fecha"], ultimo["estado"]),
        "ultima_actualizacion": None,
        "territorios": lista_publica(),
        "datos": datos,
    }
    cambiado = guardar_indicador(ruta, nuevo, anterior, compacto=True)
    informar(ruta, cambiado, ultimo["fecha"], ultimo["estado"])


def actualizar_nacidos_extranjero_ccaa():
    ruta = CARPETA_DATOS / "inmigracion_nacidos_extranjero_ccaa.json"
    anterior = leer_json(ruta)
    tabla = "79274"
    combinaciones = {
        ("Total", "Extranjero"): "nacidos_extranjero",
        ("Española", "Extranjero"): "espanoles_nacidos_extranjero",
        ("Extranjera", "España"): "extranjeros_nacidos_espana",
        ("Extranjera", "Total"): "extranjeros",
        ("Total", "Total"): "total",
    }
    campos = tuple(combinaciones.values())

    def elegir(partes):
        # "Total. Ceuta. Total. Extranjero. Población. Número."  (sexo, territorio, nacionalidad, nacimiento)
        if len(partes) < 4 or partes[0] != "Total":
            return None
        campo = combinaciones.get((partes[2], partes[3]))
        return (partes[1], campo) if campo else None

    print(f"  Buscando las series de la tabla {tabla} (nacionalidad y país de nacimiento por comunidad)...")
    codigos = series_de_tabla(tabla, elegir)
    print(f"  Descargando {len(TERRITORIOS) * len(campos)} series...")
    datos = descargar_por_territorio(tabla, codigos, campos)
    for t in TERRITORIOS:
        for p in datos[t["id"]]:
            reconstruido = p["espanoles_nacidos_extranjero"] + p["extranjeros"] - p["extranjeros_nacidos_espana"]
            if abs(reconstruido - p["nacidos_extranjero"]) > margen_redondeo(p["nacidos_extranjero"]):
                raise ErrorDeDatos(f"{t['nombre']} {p['fecha']}: las series de la tabla {tabla} no cuadran entre sí")
    comprobar_suma_comunidades(datos, campos)
    validar_territorios(datos, anterior, campos)
    residentes = leer_json(CARPETA_DATOS / "inmigracion_residentes_ccaa.json")
    if residentes:
        for t in TERRITORIOS:
            a = {p["fecha"]: p["valor"] for p in residentes["datos"].get(t["id"], [])}
            dif = [p["fecha"] for p in datos[t["id"]] if p["fecha"] in a and a[p["fecha"]] != p["extranjeros"]]
            if dif:
                print(f"  Aviso: {t['nombre']}: extranjeros distintos entre las tablas 79274 y 59587 en {dif[:3]}")

    ultimo = datos[ESPANA][-1]
    nuevo = {
        "indicador": "Población residente nacida en el extranjero por territorio",
        "descripcion": ("Población residente según país de nacimiento (España/extranjero) y nacionalidad "
                        "(española/extranjera), en España y en cada comunidad y ciudad autónoma, según la "
                        "Estadística Continua de Población del INE. 'Españoles nacidos en el extranjero' incluye "
                        "a los nacionalizados y a españoles de nacimiento nacidos fuera."),
        "unidad": "personas",
        "frecuencia": "trimestral (semestral hasta 2021)",
        "tipo_fecha": "dia_1",
        "fuente": {
            "organismo": INE,
            "operacion": OPERACION_ECP,
            "tabla": tabla,
            "url": url_tabla_ine(tabla),
            "series": {f"{tid}.{campo}": cod for (tid, campo), cod in sorted(codigos.items())},
        },
        "fecha_ultimo_dato": ultimo["fecha"],
        "estado_ultimo_dato": ultimo["estado"],
        "fecha_publicacion": fecha_publicacion_ine(ultimo["fecha"], ultimo["estado"]),
        "ultima_actualizacion": None,
        "territorios": lista_publica(),
        "datos": datos,
    }
    cambiado = guardar_indicador(ruta, nuevo, anterior, compacto=True)
    informar(ruta, cambiado, ultimo["fecha"], ultimo["estado"])


# =====================================================================
#  Seguridad Social
# =====================================================================

COLUMNAS_NECESARIAS = {"PERIODO", "denominacion_actual", "SALDOS"}


def enlaces_excel_afiliados(pagina_url=URL_PAGINA_AFILIADOS, patron=r"Extranjeros[^\"]*\.xlsx",
                            desde_anyo=2022):
    """Lee una página de la Seguridad Social y devuelve [(url, fecha_publicacion AAAA-MM-DD)]
    de los ficheros anuales en Excel (desde `desde_anyo`)."""
    for intento in range(3):
        enlaces = _buscar_enlaces(descargar_texto(pagina_url), pagina_url, patron, desde_anyo)
        if enlaces:
            return enlaces
        time.sleep(15)  # a veces la página llega incompleta: se vuelve a pedir
    raise ErrorDeDatos(f"no se han encontrado ficheros Excel en la página {pagina_url}")


def _buscar_enlaces(pagina, pagina_url, patron, desde_anyo):
    enlaces = []
    for fila in re.findall(r"<tr\b.*?</tr>", pagina, flags=re.S | re.I):
        enlace = re.search(r'href="([^"]*' + patron + r'[^"]*)"', fila, flags=re.I)
        fecha = re.search(r"(\d{2})/(\d{2})/(\d{4})", re.sub(r"<[^>]+>", " ", fila))
        anyo = enlace and re.search(r"(20\d\d)", html.unescape(enlace.group(1)).split("/")[-1])
        if enlace and fecha and anyo and int(anyo.group(1)) >= desde_anyo:
            url = urljoin(pagina_url, html.unescape(enlace.group(1)))
            enlaces.append((url, f"{fecha.group(3)}-{fecha.group(2)}-{fecha.group(1)}"))
    return enlaces


_LIBROS = {}


def libro_excel(url):
    """Descarga un Excel (una sola vez por ejecución) y lo abre."""
    if url not in _LIBROS:
        print(f"  Descargando {url.split('/')[-1].split('?')[0]}...")
        _LIBROS[url] = LibroExcel(descargar_bytes(url, timeout=300))
    return _LIBROS[url]


def hoja_de_datos(libro):
    """Busca la hoja con los datos en bruto (PERIODO, país, SALDOS), se llame como se llame."""
    preferidas = [n for n in libro.hojas if n.replace(" ", "_").lower() in ("tabla_4", "datosedad")]
    for nombre in preferidas + [n for n in libro.hojas if n not in preferidas]:
        cabecera = libro.primera_fila(nombre)
        if COLUMNAS_NECESARIAS <= set(v for v in cabecera.values() if v):
            return nombre, {v: k for k, v in cabecera.items() if v}
    raise ErrorDeDatos("no se encuentra la hoja de datos en el Excel de afiliados")


def comprobar_total_publicado(libro, meses):
    """Compara nuestro cálculo con la cifra de extranjeros que el propio Excel muestra
    para el mes seleccionado en su hoja de resumen (si es uno de los meses leídos)."""
    seleccionado = None
    for fila in libro.filas("INDICE") if "INDICE" in libro.hojas else []:
        if any(v and "SELECCIONAR PERIODO" in str(v).upper() for v in fila.values()):
            seleccionado = next((v for v in fila.values() if v and re.fullmatch(r"\d{6}", str(v))), None)
            break
    resumen = next((n for n in libro.hojas if "TS PAIS SEXO" in n.upper()), None)
    if not seleccionado or not resumen:
        return
    mes = f"{seleccionado[:4]}-{seleccionado[4:]}"
    if mes not in meses:
        return
    for fila in libro.filas(resumen):
        if (fila.get("B") or "").strip().upper() == "EXTRANJERO":
            publicado = float(fila.get("E") or 0)
            calculado = meses[mes]["total"] - meses[mes]["paises"].get("España", 0)
            if abs(publicado - calculado) > 1:
                raise ErrorDeDatos(f"en {mes} el Excel muestra {publicado:.0f} extranjeros y el cálculo da {calculado:.0f}")
            print(f"  Comprobado {mes}: {round(calculado)} extranjeros, igual que la cifra del propio Excel.")
            return


def actualizar_afiliados():
    ruta = CARPETA_DATOS / "inmigracion_afiliados.json"
    anterior = leer_json(ruta)
    meses = {}           # "AAAA-MM" -> {"total": n, "paises": {pais: n}}
    publicacion = {}     # "AAAA-MM" -> fecha de publicación del fichero que lo contiene
    for url, fecha_pub in enlaces_excel_afiliados():
        libro = libro_excel(url)
        hoja, columnas = hoja_de_datos(libro)
        col_periodo, col_pais, col_valor = columnas["PERIODO"], columnas["denominacion_actual"], columnas["SALDOS"]
        meses_fichero = {}
        for i, fila in enumerate(libro.filas(hoja)):
            if i == 0:
                continue
            periodo, pais, valor = fila.get(col_periodo), fila.get(col_pais), fila.get(col_valor)
            if periodo is None and pais is None:
                continue
            if not periodo or not re.fullmatch(r"\d{6}", str(periodo)):
                raise ErrorDeDatos(f"fila con formato inesperado en {hoja}: {fila}")
            if not pais or not pais.strip():
                # Algunas filas no indican país; la Seguridad Social las cuenta en el total
                # de extranjeros, así que se agrupan aquí (irán dentro de «Otras»).
                pais = "Nacionalidad sin especificar"
            if valor in (None, ""):
                continue  # celdas vacías: sin afiliados en ese cruce
            mes = f"{periodo[:4]}-{periodo[4:]}"
            m = meses_fichero.setdefault(mes, {"total": 0.0, "paises": {}})
            v = float(valor)
            m["total"] += v
            pais = pais.strip()
            m["paises"][pais] = m["paises"].get(pais, 0.0) + v
        comprobar_total_publicado(libro, meses_fichero)
        for mes, m in meses_fichero.items():
            if mes in meses:
                raise ErrorDeDatos(f"el mes {mes} aparece en dos ficheros distintos")
            meses[mes] = m
            publicacion[mes] = fecha_pub

    if not meses:
        raise ErrorDeDatos("los ficheros de afiliados no contienen datos")
    orden = sorted(meses)
    for mes in orden:
        if "España" not in meses[mes]["paises"]:
            raise ErrorDeDatos(f"en {mes} no aparece la fila de nacionalidad española")

    # Serie total: extranjeros = total de afiliados - afiliados de nacionalidad española
    # (es el mismo cálculo que hace la Seguridad Social en sus tablas).
    datos = [{
        "fecha": mes,
        "valor": round(meses[mes]["total"] - meses[mes]["paises"]["España"]),
        "total": round(meses[mes]["total"]),
        # La Seguridad Social no etiqueta sus datos como provisionales o definitivos.
    } for mes in orden]
    validar_serie_mensual(datos, anterior, minimo_puntos=12, rango=(500_000, 15_000_000))
    validar_serie_mensual([{"fecha": d["fecha"], "valor": d["total"]} for d in datos], None,
                          minimo_puntos=12, rango=(10_000_000, 40_000_000))

    # Series por país: valores alineados con la lista de meses (0 si ese mes no hay afiliados).
    todos = sorted({p for m in meses.values() for p in m["paises"]} - {"España"})
    no_son_pais = {"APATRIDAS", "NO CONSTA", "Nacionalidad sin especificar"}
    paises = [{"pais": p,
               # Las categorías que no son un país no entran en el ranking (van a «Otras»).
               "es_pais": p not in no_son_pais,
               "valores": [round(meses[mes]["paises"].get(p, 0)) for mes in orden]} for p in todos]

    ultimo = datos[-1]
    nuevo = {
        "indicador": "Afiliados extranjeros a la Seguridad Social",
        "descripcion": ("Afiliados medios de nacionalidad extranjera a la Seguridad Social en cada mes, "
                        "en total y por país de nacionalidad. Incluye también el total de afiliados. "
                        "Se cuentan afiliaciones: una persona con dos empleos cuenta dos veces."),
        "unidad": "personas",
        "frecuencia": "mensual",
        "tipo_fecha": "media_mensual",
        "fuente": {
            "organismo": SEG_SOCIAL,
            "estadistica": "Afiliados medios extranjeros (ficheros anuales en Excel)",
            "url": URL_PAGINA_AFILIADOS,
        },
        "fecha_ultimo_dato": ultimo["fecha"],
        "estado_ultimo_dato": None,
        "fecha_publicacion": publicacion[ultimo["fecha"]],
        "ultima_actualizacion": None,
        "datos": datos,
        "meses": orden,
        "paises": paises,
    }
    cambiado = guardar_indicador(ruta, nuevo, anterior, compacto=True)
    informar(ruta, cambiado, ultimo["fecha"], f"{ultimo['valor']} extranjeros")


# ---------------------------------------------------------------------
#  Afiliados por territorio
# ---------------------------------------------------------------------

def hoja_por_provincia(libro, columna_extra):
    """Hoja en bruto con PERIODO, PROVINCIA y SALDOS (y `columna_extra`), sin desglose
    por actividad ni contrato."""
    for nombre in libro.hojas:
        cabecera = {v: k for k, v in libro.primera_fila(nombre).items() if v}
        if {"PERIODO", "PROVINCIA", "SALDOS", columna_extra} <= set(cabecera) \
                and not {"Cd_Seccion", "CONTRATO"} & set(cabecera):
            return nombre, cabecera
    raise ErrorDeDatos("no se encuentra la hoja por provincia en el Excel de la Seguridad Social")


def sumar_por_comunidad(enlaces, columna_extra):
    """Suma SALDOS por mes y comunidad. Devuelve ({mes: {comunidad: n}}, {mes: fecha_publicación})."""
    meses, publicacion = {}, {}
    for url, fecha_pub in enlaces:
        libro = libro_excel(url)
        hoja, col = hoja_por_provincia(libro, columna_extra)
        del_fichero = {}
        for i, fila in enumerate(libro.filas(hoja)):
            periodo = fila.get(col["PERIODO"])
            if i == 0 or periodo is None:
                continue
            if not re.fullmatch(r"\d{6}", str(periodo)):
                raise ErrorDeDatos(f"periodo inesperado en {hoja}: {periodo!r}")
            try:
                provincia = int(float(fila.get(col["PROVINCIA"])))
                comunidad = PROVINCIA_A_COMUNIDAD[provincia]
            except (TypeError, ValueError, KeyError):
                raise ErrorDeDatos(f"provincia inesperada en {hoja}: {fila.get(col['PROVINCIA'])!r}")
            valor = fila.get(col["SALDOS"])
            if valor in (None, ""):
                continue
            mes = f"{periodo[:4]}-{periodo[4:]}"
            cuentas = del_fichero.setdefault(mes, {})
            cuentas[comunidad] = cuentas.get(comunidad, 0.0) + float(valor)
        for mes, cuentas in del_fichero.items():
            if mes in meses:
                raise ErrorDeDatos(f"el mes {mes} aparece en dos ficheros distintos")
            meses[mes] = cuentas
            publicacion[mes] = fecha_pub
    return meses, publicacion


def actualizar_afiliados_ccaa():
    ruta = CARPETA_DATOS / "inmigracion_afiliados_ccaa.json"
    anterior = leer_json(ruta)
    print("  Afiliados extranjeros por provincia...")
    extranjeros, pub_ext = sumar_por_comunidad(enlaces_excel_afiliados(), "CONTINENTE")
    print("  Total de afiliados por provincia...")
    totales, pub_tot = sumar_por_comunidad(
        enlaces_excel_afiliados(URL_PAGINA_AFILIADOS_TOTALES, r"Afiliaci[^\"]*20\d\d[^\"]*\.xlsx"), "AUXILIAR")

    meses = sorted(extranjeros)
    faltan = [m for m in meses if m not in totales]
    if faltan:
        raise ErrorDeDatos(f"faltan los totales de afiliados de {faltan}")
    datos = {}
    for t in TERRITORIOS:
        if t["id"] == ESPANA:
            ext = [round(sum(extranjeros[m].values())) for m in meses]
            tot = [round(sum(totales[m].values())) for m in meses]
        else:
            ext = [round(extranjeros[m].get(t["id"], 0)) for m in meses]
            tot = [round(totales[m].get(t["id"], 0)) for m in meses]
        if any(e > s or s <= 0 for e, s in zip(ext, tot)):
            raise ErrorDeDatos(f"{t['nombre']}: hay meses sin total o con más extranjeros que afiliados")
        datos[t["id"]] = {"extranjeros": ext, "total": tot}

    # Comprobación: España por provincias = lo que ya calculamos por países (mismos ficheros).
    nacional = leer_json(CARPETA_DATOS / "inmigracion_afiliados.json")
    if nacional:
        por_mes = {p["fecha"]: p for p in nacional["datos"]}
        for i, m in enumerate(meses):
            if m in por_mes and (abs(por_mes[m]["valor"] - datos[ESPANA]["extranjeros"][i]) > 1
                                 or abs(por_mes[m]["total"] - datos[ESPANA]["total"][i]) > 1):
                raise ErrorDeDatos(f"{m}: la suma por provincias no coincide con el total de España")
    validar_serie_mensual([{"fecha": m, "valor": v} for m, v in zip(meses, datos[ESPANA]["extranjeros"])],
                          anterior and {"datos": [{"fecha": m} for m in anterior.get("meses", [])]},
                          minimo_puntos=12, rango=(500_000, 15_000_000))

    ultimo = meses[-1]
    nuevo = {
        "indicador": "Afiliados extranjeros a la Seguridad Social por territorio",
        "descripcion": ("Afiliados medios de nacionalidad extranjera y total de afiliados medios en España y en "
                        "cada comunidad y ciudad autónoma, por mes. La Seguridad Social asigna cada afiliación "
                        "a la provincia de la cuenta de cotización (donde se trabaja), no a la de residencia. "
                        "Los totales incluyen a los cuidadores no profesionales, igual que el total de España."),
        "unidad": "afiliaciones",
        "frecuencia": "mensual (media del mes)",
        "tipo_fecha": "media_mensual",
        "fuente": {
            "organismo": SEG_SOCIAL,
            "operacion": "Afiliados medios extranjeros y afiliados medios totales, ficheros anuales",
            "url": URL_PAGINA_AFILIADOS,
            "url_totales": URL_PAGINA_AFILIADOS_TOTALES,
        },
        "fecha_ultimo_dato": ultimo,
        "estado_ultimo_dato": None,
        "fecha_publicacion": pub_ext[ultimo],
        "fecha_publicacion_totales": pub_tot[ultimo],
        "ultima_actualizacion": None,
        "territorios": lista_publica(),
        "meses": meses,
        "datos": datos,
    }
    cambiado = guardar_indicador(ruta, nuevo, anterior, compacto=True)
    informar(ruta, cambiado, ultimo, f"{datos[ESPANA]['extranjeros'][-1]} extranjeros en España")


# =====================================================================

def informar(ruta, cambiado, fecha, detalle):
    if cambiado:
        print(f"  Guardado {ruta.name}: último dato {fecha} ({detalle}).")
    else:
        print(f"  Sin cambios en {ruta.name}: el último dato sigue siendo {fecha} ({detalle}).")


def main():
    tareas = [
        ("inmigracion_residentes", "Población extranjera residente (INE)", actualizar_residentes),
        ("inmigracion_nacidos_extranjero", "Población nacida en el extranjero (INE)",
         actualizar_nacidos_extranjero),
        ("inmigracion_residentes_nacionalidades", "Residentes extranjeros por nacionalidad (INE)",
         actualizar_residentes_nacionalidades),
        ("inmigracion_afiliados", "Afiliados extranjeros (Seguridad Social)", actualizar_afiliados),
        ("inmigracion_residentes_ccaa", "Residentes extranjeros por comunidad (INE)", actualizar_residentes_ccaa),
        ("inmigracion_nacidos_extranjero_ccaa", "Nacidos en el extranjero por comunidad (INE)",
         actualizar_nacidos_extranjero_ccaa),
        ("inmigracion_afiliados_ccaa", "Afiliados extranjeros por comunidad (Seguridad Social)",
         actualizar_afiliados_ccaa),
    ]
    fallos = 0
    for identificador, titulo, funcion in tareas:
        print(f"{titulo}:")
        try:
            funcion()
        except Exception as error:  # noqa: BLE001 - cualquier fallo debe registrarse
            fallos += 1
            registrar_error(identificador, str(error))
            print(f"  Se conserva la versión anterior de {identificador}.json.", file=sys.stderr)
    if fallos:
        print(f"Terminado con {fallos} fallo(s). Revisa data/errores.log.", file=sys.stderr)
        return 1
    print("Terminado sin errores.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
