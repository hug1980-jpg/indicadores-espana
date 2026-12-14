"""
Descarga los datos del apartado de Inmigración y los guarda en /data:

  data/inmigracion_residentes.json
      Población extranjera residente y población total (INE, Estadística
      Continua de Población, tabla 59585, series ECP701 y ECP4961).
  data/inmigracion_nacidos_extranjero.json
      Población residente por país de nacimiento (España/extranjero) y
      nacionalidad (INE, Estadística Continua de Población, tabla 79273).
  data/inmigracion_residentes_nacionalidades.json
      Población extranjera residente por país de nacionalidad
      (INE, Estadística Continua de Población, tabla 56936).
  data/inmigracion_afiliados.json
      Afiliados medios extranjeros a la Seguridad Social, mensual, total y por
      país de nacionalidad (Seguridad Social, Ministerio de Inclusión,
      Seguridad Social y Migraciones: ficheros anuales en Excel).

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
from xlsx_simple import LibroExcel

INE = "INE (Instituto Nacional de Estadística)"
OPERACION_ECP = "Estadística Continua de Población (ECP)"
PUBLICACION_ECP = 610  # código de la ECP en el calendario de publicaciones del INE
SEG_SOCIAL = "Seguridad Social (Ministerio de Inclusión, Seguridad Social y Migraciones)"
URL_PAGINA_AFILIADOS = ("https://www.seg-social.es/wps/portal/wss/internet/EstadisticasPresupuestosEstudios/"
                        "Estadisticas/EST8/EST10/EST290/EST292")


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


# Categorías de la tabla 56936 que no son un país concreto.
def es_pais(nombre):
    n = nombre.lower()
    return not (n in ("total", "española", "extranjera", "apátridas")
                or n.startswith(("país de", "de ", "otro país", "otros países")))


def es_agregado_continental(nombre):
    """Agregados cuya suma (más los apátridas) debe dar el total de extranjeros."""
    n = nombre.lower()
    return (n.startswith("de ") or n in ("país de la ue27_2020 sin españa", "país de europa menos ue27_2020",
                                         "apátridas"))


def actualizar_residentes_nacionalidades():
    ruta = CARPETA_DATOS / "inmigracion_residentes_nacionalidades.json"
    anterior = leer_json(ruta)
    print("  Descargando la lista de nacionalidades de la tabla 56936...")
    tabla = descargar_json("https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/56936?nult=1&tip=A")
    nacionales = {}
    for s in tabla:
        partes = [x.strip() for x in str(s.get("Nombre", "")).split(".")]
        # "Total Nacional. Marruecos. Todas las edades. Total. Población. Número."
        if len(partes) >= 4 and partes[0] == "Total Nacional" and partes[2] == "Todas las edades" and partes[3] == "Total":
            nacionales[partes[1]] = s
    if "Extranjera" not in nacionales:
        raise ErrorDeDatos("la tabla 56936 no contiene la serie de población extranjera")

    # Comprobación: los agregados por continente + apátridas deben sumar el total de extranjeros.
    def ultimo_valor(s):
        return s["Data"][0]["Valor"] if s.get("Data") else 0
    suma = sum(ultimo_valor(s) for n, s in nacionales.items() if es_agregado_continental(n))
    total_ext = ultimo_valor(nacionales["Extranjera"])
    if abs(suma - total_ext) > 1:
        raise ErrorDeDatos(f"los agregados por continente suman {suma:.0f} y el total de extranjeros es {total_ext:.0f}")

    paises = [n for n in nacionales if es_pais(n) and nacionales[n].get("Data")]
    if len(paises) < 30:
        raise ErrorDeDatos(f"solo se han encontrado {len(paises)} países en la tabla 56936")

    print(f"  Descargando la evolución de {len(paises)} países y del total de extranjeros...")
    _, serie_total = descargar_serie_ine(nacionales["Extranjera"]["COD"])
    validar_serie_fechas(serie_total, anterior and {"datos": anterior.get("total_extranjeros", [])},
                         minimo_puntos=40, rango=(100_000, 100_000_000))
    series = []
    for nombre in paises:
        codigo = nacionales[nombre]["COD"]
        _, datos = descargar_serie_ine(codigo)
        validar_serie_fechas(datos, None, minimo_puntos=1, rango=(0, 50_000_000))
        series.append({"serie": codigo, "pais": nombre, "datos": datos})
        time.sleep(0.2)  # pequeña pausa para no saturar la API del INE

    ultima_fecha = max(s["datos"][-1]["fecha"] for s in series)
    estado = next((p["estado"] for p in serie_total if p["fecha"] == ultima_fecha), None)
    if estado is None:
        raise ErrorDeDatos(f"no hay total de extranjeros para {ultima_fecha}")
    nuevo = {
        "indicador": "Población extranjera residente por nacionalidad",
        "descripcion": ("Personas de nacionalidad extranjera residentes en España, por país de nacionalidad, "
                        "según la Estadística Continua de Población del INE. Solo se incluyen países "
                        "concretos; las categorías agrupadas del INE («Otro país de…», apátridas) quedan "
                        "dentro del total de extranjeros."),
        "unidad": "personas",
        "frecuencia": "trimestral (semestral hasta 2021)",
        "tipo_fecha": "dia_1",
        "fuente": {
            "organismo": INE,
            "operacion": OPERACION_ECP,
            "tabla": "56936",
            "url": url_tabla_ine("56936"),
            "serie_total_extranjeros": nacionales["Extranjera"]["COD"],
        },
        "fecha_ultimo_dato": ultima_fecha,
        "estado_ultimo_dato": estado,
        "fecha_publicacion": fecha_publicacion_ine(ultima_fecha, estado),
        "ultima_actualizacion": None,
        "total_extranjeros": serie_total,
        "series": series,
    }
    cambiado = guardar_indicador(ruta, nuevo, anterior, compacto=True)
    informar(ruta, cambiado, ultima_fecha, estado)


# =====================================================================
#  Seguridad Social
# =====================================================================

COLUMNAS_NECESARIAS = {"PERIODO", "denominacion_actual", "SALDOS"}


def enlaces_excel_afiliados():
    """Lee la página de la Seguridad Social y devuelve [(url, fecha_publicacion AAAA-MM-DD)]."""
    pagina = descargar_texto(URL_PAGINA_AFILIADOS)
    enlaces = []
    for fila in re.findall(r"<tr\b.*?</tr>", pagina, flags=re.S | re.I):
        enlace = re.search(r'href="([^"]*Extranjeros[^"]*\.xlsx[^"]*)"', fila, flags=re.I)
        fecha = re.search(r"(\d{2})/(\d{2})/(\d{4})", re.sub(r"<[^>]+>", " ", fila))
        if enlace and fecha:
            url = urljoin(URL_PAGINA_AFILIADOS, html.unescape(enlace.group(1)))
            enlaces.append((url, f"{fecha.group(3)}-{fecha.group(2)}-{fecha.group(1)}"))
    if not enlaces:
        raise ErrorDeDatos("no se han encontrado los ficheros de afiliados extranjeros en la página de la Seguridad Social")
    return enlaces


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
        print(f"  Descargando {url.split('/')[-1].split('?')[0]} (publicado el {fecha_pub})...")
        libro = LibroExcel(descargar_bytes(url, timeout=300))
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
