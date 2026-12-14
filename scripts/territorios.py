"""
Territorios de la web: España y sus 17 comunidades autónomas y 2 ciudades autónomas.

Para cada territorio:
  id         identificador corto que usa la web (también en la dirección de la página)
  nombre     nombre que se muestra
  ine        nombre exacto que usa el INE en sus tablas
  provincias códigos INE de provincia (los mismos que usa la Seguridad Social)
"""

ESPANA = "espana"

TERRITORIOS = [
    {"id": "espana", "nombre": "España", "ine": "Total Nacional", "provincias": list(range(1, 53))},
    {"id": "andalucia", "nombre": "Andalucía", "ine": "Andalucía", "provincias": [4, 11, 14, 18, 21, 23, 29, 41]},
    {"id": "aragon", "nombre": "Aragón", "ine": "Aragón", "provincias": [22, 44, 50]},
    {"id": "asturias", "nombre": "Asturias", "ine": "Asturias, Principado de", "provincias": [33]},
    {"id": "baleares", "nombre": "Illes Balears", "ine": "Balears, Illes", "provincias": [7]},
    {"id": "canarias", "nombre": "Canarias", "ine": "Canarias", "provincias": [35, 38]},
    {"id": "cantabria", "nombre": "Cantabria", "ine": "Cantabria", "provincias": [39]},
    {"id": "castilla-leon", "nombre": "Castilla y León", "ine": "Castilla y León",
     "provincias": [5, 9, 24, 34, 37, 40, 42, 47, 49]},
    {"id": "castilla-la-mancha", "nombre": "Castilla-La Mancha", "ine": "Castilla - La Mancha",
     "provincias": [2, 13, 16, 19, 45]},
    {"id": "cataluna", "nombre": "Cataluña", "ine": "Cataluña", "provincias": [8, 17, 25, 43]},
    {"id": "valenciana", "nombre": "Comunitat Valenciana", "ine": "Comunitat Valenciana", "provincias": [3, 12, 46]},
    {"id": "extremadura", "nombre": "Extremadura", "ine": "Extremadura", "provincias": [6, 10]},
    {"id": "galicia", "nombre": "Galicia", "ine": "Galicia", "provincias": [15, 27, 32, 36]},
    {"id": "madrid", "nombre": "Comunidad de Madrid", "ine": "Madrid, Comunidad de", "provincias": [28]},
    {"id": "murcia", "nombre": "Región de Murcia", "ine": "Murcia, Región de", "provincias": [30]},
    {"id": "navarra", "nombre": "Navarra", "ine": "Navarra, Comunidad Foral de", "provincias": [31]},
    {"id": "pais-vasco", "nombre": "País Vasco", "ine": "País Vasco", "provincias": [1, 20, 48]},
    {"id": "rioja", "nombre": "La Rioja", "ine": "Rioja, La", "provincias": [26]},
    {"id": "ceuta", "nombre": "Ceuta", "ine": "Ceuta", "provincias": [51]},
    {"id": "melilla", "nombre": "Melilla", "ine": "Melilla", "provincias": [52]},
]

COMUNIDADES = [t for t in TERRITORIOS if t["id"] != ESPANA]
POR_NOMBRE_INE = {t["ine"]: t for t in TERRITORIOS}

# Provincia -> comunidad (cada provincia está en una sola comunidad)
PROVINCIA_A_COMUNIDAD = {p: t["id"] for t in COMUNIDADES for p in t["provincias"]}
assert sorted(PROVINCIA_A_COMUNIDAD) == list(range(1, 53)), "faltan o sobran provincias"


def lista_publica():
    """Lista [{id, nombre}] que se guarda en los JSON para que la web pinte los selectores."""
    return [{"id": t["id"], "nombre": t["nombre"]} for t in TERRITORIOS]
