"""
Descarga la variación anual del IPC (índice general, nacional) del INE
y la guarda en data/ipc.json.

Fuente: API pública del INE (Tempus3).
  - Tabla 76134: "Tasa de variación del índice general nacional.
    Series desde enero de 1961" (base 2025).
  - Serie IPC290750: "Nacional. Índice general. Variación anual."

Uso:
    python3 scripts/descargar_ipc.py

Si la descarga o la validación fallan, data/ipc.json no se toca, el error
se apunta en data/errores.log y el script termina con código 1.
"""

import re
import sys

from comun import (
    CARPETA_DATOS,
    ErrorDeDatos,
    descargar_json,
    guardar_indicador,
    leer_json,
    registrar_error,
    validar_serie_mensual,
)

INDICADOR = "ipc"
SERIE = "IPC290750"
TABLA = "76134"
# nult = número de últimos datos que pedimos; 10000 equivale a "toda la serie".
# tip=A hace que el INE devuelva textos legibles (p. ej. "Definitivo", "Avance").
URL_API = f"https://servicios.ine.es/wstempus/js/ES/DATOS_SERIE/{SERIE}?nult=10000&tip=A"
URL_TABLA = f"https://www.ine.es/jaxiT3/Tabla.htm?t={TABLA}"
RUTA_JSON = CARPETA_DATOS / "ipc.json"

# La inflación anual en España ha estado entre -1,5 % y algo más del 26 %
# desde 1962. Un valor fuera de este margen indicaría un error en los datos.
RANGO_VALIDO = (-20.0, 60.0)


def transformar(respuesta):
    """Convierte la respuesta del INE al formato común de nuestros JSON."""
    if not isinstance(respuesta, dict) or "Data" not in respuesta:
        raise ErrorDeDatos("la respuesta del INE no tiene el formato esperado")
    if respuesta.get("COD") != SERIE:
        raise ErrorDeDatos(f"el INE devolvió la serie {respuesta.get('COD')!r} en vez de {SERIE}")

    datos = []
    for punto in respuesta["Data"]:
        periodo = re.fullmatch(r"M(\d{2})", str(punto.get("T3_Periodo", "")))
        if not periodo:
            raise ErrorDeDatos(f"periodo no mensual: {punto.get('T3_Periodo')!r}")
        if punto.get("Secreto"):
            raise ErrorDeDatos(f"dato marcado como secreto en {punto.get('Anyo')}-{periodo.group(1)}")
        datos.append({
            "fecha": f"{punto['Anyo']}-{periodo.group(1)}",
            "valor": punto.get("Valor"),
            # "Definitivo", "Provisional" o "Avance", tal como lo publica el INE.
            "estado": punto.get("T3_TipoDato") or "Sin especificar",
        })
    datos.sort(key=lambda p: p["fecha"])
    return datos, str(respuesta.get("Nombre", "")).strip()


def main():
    anterior = leer_json(RUTA_JSON)
    try:
        print(f"Descargando {SERIE} del INE...")
        datos, nombre_serie = transformar(descargar_json(URL_API))
        validar_serie_mensual(datos, anterior, minimo_puntos=600, rango=RANGO_VALIDO)

        ultimo = datos[-1]
        nuevo = {
            "indicador": "IPC: variación anual del índice general",
            "descripcion": (
                "Tasa de variación anual del Índice de Precios de Consumo (IPC), "
                "índice general, conjunto nacional. Base 2025."
            ),
            "unidad": "%",
            "frecuencia": "mensual",
            "fuente": {
                "organismo": "INE (Instituto Nacional de Estadística)",
                "serie": SERIE,
                "nombre_serie": nombre_serie,
                "tabla": TABLA,
                "url": URL_TABLA,
                "url_api": URL_API,
            },
            "fecha_ultimo_dato": ultimo["fecha"],
            "estado_ultimo_dato": ultimo["estado"],
            "ultima_actualizacion": None,  # se rellena al guardar
            "datos": datos,
        }

        if guardar_indicador(RUTA_JSON, nuevo, anterior):
            print(f"Guardado {RUTA_JSON.name}: {len(datos)} meses, último {ultimo['fecha']} "
                  f"= {ultimo['valor']} % ({ultimo['estado']}).")
        else:
            print(f"Sin cambios: el último dato sigue siendo {ultimo['fecha']} ({ultimo['estado']}).")
        return 0
    except Exception as error:  # noqa: BLE001 - cualquier fallo debe registrarse
        registrar_error(INDICADOR, str(error))
        print(f"Se conserva la versión anterior de {RUTA_JSON.name}.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
