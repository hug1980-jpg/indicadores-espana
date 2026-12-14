"""
Piezas comunes para todos los scripts de descarga.

Solo usa la biblioteca estándar de Python (no hay que instalar nada).

Idea general de cada descarga:
  1. Descargar los datos de la fuente oficial.
  2. Comprobar que tienen sentido (validar).
  3. Solo si todo está bien, sustituir el JSON de /data.
  4. Si algo falla, dejar el JSON anterior intacto y apuntar el error
     en data/errores.log.
"""

import json
import os
import re
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

# Carpeta raíz del proyecto (la que contiene /scripts y /data).
RAIZ = Path(__file__).resolve().parent.parent
CARPETA_DATOS = RAIZ / "data"
FICHERO_ERRORES = CARPETA_DATOS / "errores.log"

AGENTE = "indicadores-espana/1.0 (descarga de datos oficiales)"


class ErrorDeDatos(Exception):
    """Los datos descargados no superan las comprobaciones."""


def ahora_utc():
    """Fecha y hora actual en UTC, en formato ISO (ej. 2026-12-13T20:45:00Z)."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def descargar_bytes(url, intentos=3, espera=10, timeout=120):
    """Descarga una URL y devuelve su contenido tal cual (bytes).

    Si falla (red caída, servidor ocupado...), lo reintenta varias veces
    esperando un poco entre intentos antes de rendirse.
    """
    ultimo_error = None
    for intento in range(1, intentos + 1):
        try:
            peticion = urllib.request.Request(url, headers={"User-Agent": AGENTE})
            with urllib.request.urlopen(peticion, timeout=timeout) as respuesta:
                contenido = respuesta.read()
            if not contenido.strip():
                raise ErrorDeDatos("la fuente devolvió una respuesta vacía")
            return contenido
        except Exception as error:  # noqa: BLE001 - queremos reintentar cualquier fallo
            ultimo_error = error
            print(f"  Intento {intento}/{intentos} fallido: {error}", file=sys.stderr)
            if intento < intentos:
                time.sleep(espera)
    raise ErrorDeDatos(f"no se pudo descargar {url}: {ultimo_error}")


def descargar_texto(url, **opciones):
    """Descarga una URL y devuelve su contenido como texto."""
    return descargar_bytes(url, **opciones).decode("utf-8", errors="replace")


def descargar_json(url, **opciones):
    """Descarga una URL y devuelve su contenido JSON."""
    try:
        return json.loads(descargar_texto(url, **opciones))
    except json.JSONDecodeError as error:
        raise ErrorDeDatos(f"la respuesta de {url} no es JSON válido: {error}") from error


def leer_json(ruta):
    """Lee un JSON de disco. Devuelve None si no existe o está dañado."""
    try:
        with open(ruta, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return None


def escribir_json_seguro(ruta, contenido, compacto=False):
    """Escribe el JSON primero en un fichero temporal y luego lo cambia de nombre.

    Así, si el proceso se corta a medias, nunca queda un fichero a medio
    escribir: o está el viejo completo, o el nuevo completo.
    Con compacto=True se escribe sin sangrías (para ficheros grandes).
    """
    ruta = Path(ruta)
    ruta.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporal = tempfile.mkstemp(dir=ruta.parent, suffix=".tmp")
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as f:
            if compacto:
                json.dump(contenido, f, ensure_ascii=False, separators=(",", ":"))
            else:
                json.dump(contenido, f, ensure_ascii=False, indent=1)
            f.write("\n")
        os.chmod(temporal, 0o644)  # legible por todos, como cualquier fichero web
        os.replace(temporal, ruta)
    except BaseException:
        if os.path.exists(temporal):
            os.remove(temporal)
        raise


def registrar_error(indicador, mensaje):
    """Añade una línea al registro de errores (data/errores.log)."""
    CARPETA_DATOS.mkdir(parents=True, exist_ok=True)
    linea = f"{ahora_utc()}  [{indicador}]  {mensaje}\n"
    with open(FICHERO_ERRORES, "a", encoding="utf-8") as f:
        f.write(linea)
    print(f"ERROR: {linea.strip()}", file=sys.stderr)


def validar_serie_mensual(datos, anterior=None, minimo_puntos=12, rango=(-1e9, 1e9)):
    """Comprueba que una serie mensual tiene sentido.

    - Hay al menos `minimo_puntos` meses.
    - Cada fecha tiene formato AAAA-MM y cada valor es un número dentro de `rango`.
    - Los meses van en orden y sin huecos.
    - El último mes no es más antiguo que el último que ya teníamos guardado.
    Lanza ErrorDeDatos si algo no cuadra.
    """
    if len(datos) < minimo_puntos:
        raise ErrorDeDatos(f"solo hay {len(datos)} datos (mínimo esperado: {minimo_puntos})")

    previo = None
    for punto in datos:
        fecha, valor = punto.get("fecha"), punto.get("valor")
        if not isinstance(fecha, str) or not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", fecha):
            raise ErrorDeDatos(f"fecha con formato incorrecto: {fecha!r}")
        if isinstance(valor, bool) or not isinstance(valor, (int, float)):
            raise ErrorDeDatos(f"valor no numérico en {fecha}: {valor!r}")
        if not rango[0] <= valor <= rango[1]:
            raise ErrorDeDatos(f"valor fuera de rango en {fecha}: {valor}")
        anyo, mes = int(fecha[:4]), int(fecha[5:])
        if previo is not None:
            esperado = (previo[0] + (previo[1] == 12), previo[1] % 12 + 1)
            if (anyo, mes) != esperado:
                raise ErrorDeDatos(
                    f"la serie no es continua: tras {previo[0]}-{previo[1]:02d} viene {fecha}"
                )
        previo = (anyo, mes)

    if anterior and anterior.get("datos"):
        ultimo_anterior = anterior["datos"][-1]["fecha"]
        if datos[-1]["fecha"] < ultimo_anterior:
            raise ErrorDeDatos(
                f"el último dato descargado ({datos[-1]['fecha']}) es más antiguo "
                f"que el que ya teníamos ({ultimo_anterior})"
            )


def validar_serie_fechas(datos, anterior=None, minimo_puntos=2, rango=(-1e18, 1e18), campos=("valor",)):
    """Comprueba una serie con fechas AAAA-MM que no tienen por qué ser mensuales
    (por ejemplo, semestral y luego trimestral).

    - Hay al menos `minimo_puntos` datos y las fechas van en orden, sin repetirse.
    - Cada campo de `campos` es un número dentro de `rango`.
    - El último dato no es más antiguo que el que ya teníamos guardado.
    """
    if len(datos) < minimo_puntos:
        raise ErrorDeDatos(f"solo hay {len(datos)} datos (mínimo esperado: {minimo_puntos})")
    previa = ""
    for punto in datos:
        fecha = punto.get("fecha")
        if not isinstance(fecha, str) or not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", fecha):
            raise ErrorDeDatos(f"fecha con formato incorrecto: {fecha!r}")
        if fecha <= previa:
            raise ErrorDeDatos(f"fechas desordenadas o repetidas: {previa} y {fecha}")
        previa = fecha
        for campo in campos:
            valor = punto.get(campo)
            if isinstance(valor, bool) or not isinstance(valor, (int, float)):
                raise ErrorDeDatos(f"{campo} no numérico en {fecha}: {valor!r}")
            if not rango[0] <= valor <= rango[1]:
                raise ErrorDeDatos(f"{campo} fuera de rango en {fecha}: {valor}")
    if anterior and anterior.get("datos"):
        ultimo_anterior = anterior["datos"][-1]["fecha"]
        if datos[-1]["fecha"] < ultimo_anterior:
            raise ErrorDeDatos(
                f"el último dato descargado ({datos[-1]['fecha']}) es más antiguo "
                f"que el que ya teníamos ({ultimo_anterior})"
            )


def guardar_indicador(ruta, nuevo, anterior, compacto=False):
    """Guarda el indicador solo si los datos han cambiado.

    Devuelve True si se ha escrito un fichero nuevo y False si no había cambios.
    La fecha de última actualización solo cambia cuando cambian los datos,
    para no generar un cambio cada semana sin motivo.
    """
    def sin_fecha(d):
        return {k: v for k, v in (d or {}).items() if k != "ultima_actualizacion"}

    def solo_datos(d):
        return {k: v for k, v in (d or {}).items() if k in ("datos", "series")}

    if anterior and sin_fecha(anterior) == sin_fecha(nuevo):
        return False
    if anterior and anterior.get("ultima_actualizacion") and solo_datos(anterior) == solo_datos(nuevo):
        # Solo han cambiado textos descriptivos: se guardan, pero la fecha de
        # actualización no se mueve, porque los datos son los mismos.
        nuevo["ultima_actualizacion"] = anterior["ultima_actualizacion"]
    else:
        nuevo["ultima_actualizacion"] = ahora_utc()
    escribir_json_seguro(ruta, nuevo, compacto=compacto)
    return True
