"""
Descarga del INE los datos del apartado de IPC y los guarda en /data:

  data/ipc.json             IPC general, variación anual (tabla 76134, serie IPC290750)
  data/ipc_subyacente.json  IPC subyacente, variación anual (tabla 76130, serie IPC292510)
  data/ipc_grupos.json      13 grupos ECOICOP, variación anual (tabla 76135)

Fuente: API pública del INE (Tempus3). Todas las series son nacionales,
mensuales y en base 2025.

Uso:
    python3 scripts/descargar_ipc.py

Cada fichero se valida y se guarda por separado: si uno falla, los demás se
actualizan igualmente. El fichero que falla no se toca, el error se apunta en
data/errores.log y el script termina con código 1 al final.
"""

import re
import sys
import time

from comun import (
    CARPETA_DATOS,
    ErrorDeDatos,
    descargar_json,
    guardar_indicador,
    leer_json,
    registrar_error,
    validar_serie_mensual,
)

ORGANISMO = "INE (Instituto Nacional de Estadística)"
NOTA_BASE = "Conjunto nacional. Base 2025."


def url_api(serie):
    # nult = número de últimos datos que pedimos; 10000 equivale a "toda la serie".
    # tip=A hace que el INE devuelva textos legibles (p. ej. "Definitivo", "Avance").
    return f"https://servicios.ine.es/wstempus/js/ES/DATOS_SERIE/{serie}?nult=10000&tip=A"


def url_tabla(tabla):
    return f"https://www.ine.es/jaxiT3/Tabla.htm?t={tabla}"


# ---- Qué se descarga ----

GENERAL = {
    "id": "ipc",
    "fichero": "ipc.json",
    "serie": "IPC290750",
    "tabla": "76134",
    "indicador": "IPC: variación anual del índice general",
    "descripcion": "Tasa de variación anual del Índice de Precios de Consumo (IPC), índice general. " + NOTA_BASE,
    # Desde 1962 la inflación anual ha estado entre -1,5 % y 28,4 %.
    "rango": (-20.0, 60.0),
    "minimo_puntos": 600,
}

SUBYACENTE = {
    "id": "ipc_subyacente",
    "fichero": "ipc_subyacente.json",
    "serie": "IPC292510",
    "tabla": "76130",
    "indicador": "IPC subyacente: variación anual",
    "descripcion": (
        "Tasa de variación anual del IPC subyacente: índice general sin alimentos no "
        "elaborados ni productos energéticos, que son los precios más volátiles. " + NOTA_BASE
    ),
    "rango": (-20.0, 60.0),
    "minimo_puntos": 250,
}

GRUPOS = {
    "id": "ipc_grupos",
    "fichero": "ipc_grupos.json",
    "tabla": "76135",
    "indicador": "IPC por grupos: variación anual",
    "descripcion": (
        "Tasa de variación anual del IPC de cada uno de los 13 grupos de gasto "
        "(clasificación ECOICOP versión 2). " + NOTA_BASE
    ),
    # Algunos grupos (energía, vivienda) tuvieron subidas muy fuertes en 2022.
    "rango": (-60.0, 150.0),
    "minimo_puntos": 250,
    "series": [
        "IPC290754",  # Alimentos y bebidas no alcohólicas
        "IPC290778",  # Bebidas alcohólicas y tabaco
        "IPC290758",  # Vestido y calzado
        "IPC290762",  # Vivienda, agua, electricidad, gas y otros combustibles
        "IPC290766",  # Muebles, artículos del hogar y mantenimiento del hogar
        "IPC290770",  # Sanidad
        "IPC290774",  # Transporte
        "IPC290782",  # Información y comunicaciones
        "IPC290786",  # Actividades recreativas, deporte y cultura
        "IPC290790",  # Enseñanza
        "IPC290794",  # Restaurantes y servicios de alojamiento
        "IPC290798",  # Seguros y servicios financieros
        "IPC290802",  # Cuidado personal, protección social, y bienes y servicios diversos
    ],
}


# ---- Descarga y conversión de una serie ----

def nombre_limpio(nombre):
    """'Nacional. Sanidad. Variación anual. ' -> 'Sanidad'"""
    nombre = str(nombre).strip()
    nombre = re.sub(r"^Nacional\.\s*", "", nombre)
    nombre = re.sub(r"\.?\s*Variación anual\.?$", "", nombre)
    return nombre.strip(" .")


def descargar_serie(serie):
    """Descarga una serie del INE. Devuelve (nombre oficial, lista de datos)."""
    print(f"  Descargando {serie}...")
    respuesta = descargar_json(url_api(serie))
    if not isinstance(respuesta, dict) or "Data" not in respuesta:
        raise ErrorDeDatos(f"{serie}: la respuesta del INE no tiene el formato esperado")
    if respuesta.get("COD") != serie:
        raise ErrorDeDatos(f"el INE devolvió la serie {respuesta.get('COD')!r} en vez de {serie}")

    datos = []
    for punto in respuesta["Data"]:
        periodo = re.fullmatch(r"M(\d{2})", str(punto.get("T3_Periodo", "")))
        if not periodo:
            raise ErrorDeDatos(f"{serie}: periodo no mensual: {punto.get('T3_Periodo')!r}")
        if punto.get("Secreto"):
            raise ErrorDeDatos(f"{serie}: dato marcado como secreto en {punto.get('Anyo')}-{periodo.group(1)}")
        datos.append({
            "fecha": f"{punto['Anyo']}-{periodo.group(1)}",
            "valor": punto.get("Valor"),
            # "Definitivo", "Provisional" o "Avance", tal como lo publica el INE.
            "estado": punto.get("T3_TipoDato") or "Sin especificar",
        })
    datos.sort(key=lambda p: p["fecha"])
    return str(respuesta.get("Nombre", "")).strip(), datos


def mensaje_guardado(ruta, cambiado, ultimo):
    if cambiado:
        print(f"  Guardado {ruta.name}: último dato {ultimo['fecha']} ({ultimo['estado']}).")
    else:
        print(f"  Sin cambios en {ruta.name}: el último dato sigue siendo {ultimo['fecha']} ({ultimo['estado']}).")


# ---- Indicadores de una sola serie (general y subyacente) ----

def actualizar_serie_unica(conf):
    ruta = CARPETA_DATOS / conf["fichero"]
    anterior = leer_json(ruta)
    nombre, datos = descargar_serie(conf["serie"])
    validar_serie_mensual(datos, anterior, minimo_puntos=conf["minimo_puntos"], rango=conf["rango"])
    ultimo = datos[-1]
    nuevo = {
        "indicador": conf["indicador"],
        "descripcion": conf["descripcion"],
        "unidad": "%",
        "frecuencia": "mensual",
        "fuente": {
            "organismo": ORGANISMO,
            "serie": conf["serie"],
            "nombre_serie": nombre,
            "tabla": conf["tabla"],
            "url": url_tabla(conf["tabla"]),
            "url_api": url_api(conf["serie"]),
        },
        "fecha_ultimo_dato": ultimo["fecha"],
        "estado_ultimo_dato": ultimo["estado"],
        "ultima_actualizacion": None,  # se rellena al guardar
        "datos": datos,
    }
    mensaje_guardado(ruta, guardar_indicador(ruta, nuevo, anterior), ultimo)


# ---- Indicador de varias series (grupos) ----

def actualizar_grupos(conf):
    ruta = CARPETA_DATOS / conf["fichero"]
    anterior = leer_json(ruta)
    anteriores = {s["serie"]: s for s in (anterior or {}).get("series", [])}

    series = []
    for codigo in conf["series"]:
        nombre, datos = descargar_serie(codigo)
        validar_serie_mensual(datos, anteriores.get(codigo), minimo_puntos=conf["minimo_puntos"],
                              rango=conf["rango"])
        series.append({
            "serie": codigo,
            "nombre": nombre_limpio(nombre),
            "nombre_serie": nombre,
            "url_api": url_api(codigo),
            "datos": datos,
        })
        time.sleep(0.3)  # pequeña pausa para no saturar la API del INE

    # Fecha del último dato: el mes más reciente que tienen TODOS los grupos.
    ultimo_comun = min(s["datos"][-1]["fecha"] for s in series)
    estados = {next(p["estado"] for p in s["datos"] if p["fecha"] == ultimo_comun) for s in series}

    nuevo = {
        "indicador": conf["indicador"],
        "descripcion": conf["descripcion"],
        "unidad": "%",
        "frecuencia": "mensual",
        "fuente": {
            "organismo": ORGANISMO,
            "tabla": conf["tabla"],
            "url": url_tabla(conf["tabla"]),
        },
        "fecha_ultimo_dato": ultimo_comun,
        "estado_ultimo_dato": estados.pop() if len(estados) == 1 else "Mixto",
        "ultima_actualizacion": None,  # se rellena al guardar
        "series": series,
    }
    cambiado = guardar_indicador(ruta, nuevo, anterior)
    mensaje_guardado(ruta, cambiado, {"fecha": ultimo_comun, "estado": nuevo["estado_ultimo_dato"]})


# ---- Programa principal ----

def main():
    tareas = [
        (GENERAL, actualizar_serie_unica),
        (SUBYACENTE, actualizar_serie_unica),
        (GRUPOS, actualizar_grupos),
    ]
    fallos = 0
    for conf, funcion in tareas:
        print(f"{conf['indicador']}:")
        try:
            funcion(conf)
        except Exception as error:  # noqa: BLE001 - cualquier fallo debe registrarse
            fallos += 1
            registrar_error(conf["id"], str(error))
            print(f"  Se conserva la versión anterior de {conf['fichero']}.", file=sys.stderr)

    if fallos:
        print(f"Terminado con {fallos} fallo(s). Revisa data/errores.log.", file=sys.stderr)
        return 1
    print("Terminado sin errores.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
