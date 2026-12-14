"""
Lector mínimo de ficheros Excel (.xlsx) usando solo la biblioteca estándar.

Un .xlsx es en realidad un fichero ZIP con varios XML dentro: uno con la
lista de hojas, otro con los textos repetidos y uno por cada hoja. Aquí solo
leemos los valores de las celdas (no formatos ni gráficos), que es lo que
necesitamos para extraer datos.
"""

import io
import re
import xml.etree.ElementTree as ET
import zipfile

NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
}
M = "{%s}" % NS["m"]


def _columna(ref):
    """'C12' -> 'C'"""
    return re.match(r"[A-Z]+", ref).group(0)


class LibroExcel:
    def __init__(self, contenido):
        """`contenido` son los bytes del fichero .xlsx."""
        self.zip = zipfile.ZipFile(io.BytesIO(contenido))
        self.textos = self._leer_textos()
        self.hojas = self._leer_hojas()  # nombre -> ruta dentro del ZIP

    def _leer_textos(self):
        if "xl/sharedStrings.xml" not in self.zip.namelist():
            return []
        raiz = ET.fromstring(self.zip.read("xl/sharedStrings.xml"))
        return ["".join(t.text or "" for t in si.iter(M + "t")) for si in raiz.findall("m:si", NS)]

    def _leer_hojas(self):
        libro = ET.fromstring(self.zip.read("xl/workbook.xml"))
        relaciones = ET.fromstring(self.zip.read("xl/_rels/workbook.xml.rels"))
        destino = {r.get("Id"): r.get("Target") for r in relaciones.findall("rel:Relationship", NS)}
        hojas = {}
        for hoja in libro.find("m:sheets", NS):
            objetivo = destino[hoja.get("{%s}id" % NS["r"])].lstrip("/")
            if not objetivo.startswith("xl/"):
                objetivo = "xl/" + objetivo
            hojas[hoja.get("name")] = objetivo
        return hojas

    def filas(self, nombre_hoja):
        """Recorre la hoja fila a fila. Cada fila es un diccionario {columna: valor}.

        Los valores son texto (str) o None. Se lee por partes para no cargar
        en memoria hojas muy grandes de golpe.
        """
        with self.zip.open(self.hojas[nombre_hoja]) as f:
            for _evento, elemento in ET.iterparse(f):
                if elemento.tag != M + "row":
                    continue
                fila = {}
                for celda in elemento.findall("m:c", NS):
                    tipo = celda.get("t")
                    v = celda.find("m:v", NS)
                    if tipo == "s" and v is not None:
                        valor = self.textos[int(v.text)]
                    elif tipo == "inlineStr":
                        valor = "".join(t.text or "" for t in celda.iter(M + "t"))
                    else:
                        valor = v.text if v is not None else None
                    fila[_columna(celda.get("r"))] = valor
                yield fila
                elemento.clear()

    def primera_fila(self, nombre_hoja):
        for fila in self.filas(nombre_hoja):
            return fila
        return {}
