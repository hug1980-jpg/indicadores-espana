"""
Añade un número de versión a los ficheros CSS y JS que cargan las páginas HTML.

Ejemplo: <script src="js/ipc.js"> pasa a <script src="js/ipc.js?v=3f9a1c2e">

El número sale del contenido del fichero, así que solo cambia cuando el
fichero cambia. Eso obliga al navegador de los visitantes a descargar la
versión nueva en vez de usar una copia antigua guardada.

Hay que ejecutarlo cada vez que se modifique un fichero de /css, /js o /vendor:
    python3 scripts/versionar_recursos.py
"""

import hashlib
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent

# Atributos src="..." o href="..." que apuntan a css/, js/ o vendor/ (con o sin ?v=).
PATRON = re.compile(r'(?P<attr>(?:src|href)=")(?P<ruta>(?:css|js|vendor)/[^"?#]+)(?:\?v=[0-9a-f]*)?"')


def huella(ruta):
    return hashlib.sha256((RAIZ / ruta).read_bytes()).hexdigest()[:8]


def versionar(html):
    texto = html.read_text(encoding="utf-8")

    def sustituir(m):
        ruta = m.group("ruta")
        if not (RAIZ / ruta).is_file():
            raise FileNotFoundError(f"{html.name} enlaza a {ruta}, que no existe")
        return f'{m.group("attr")}{ruta}?v={huella(ruta)}"'

    nuevo = PATRON.sub(sustituir, texto)
    if nuevo != texto:
        html.write_text(nuevo, encoding="utf-8")
        print(f"Actualizado {html.name}")
    else:
        print(f"Sin cambios en {html.name}")


def main():
    for html in sorted(RAIZ.glob("*.html")):
        versionar(html)


if __name__ == "__main__":
    main()
