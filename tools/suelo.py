"""Máscara del suelo que rodea la casa → render/salida/suelo.png (blanco = suelo, negro = casa).

La tarjeta la usa de día para pintar ese suelo en tonos crema sin volver a renderizar.
No necesita Blender: proyecta la planta (habitaciones + muros) levantada hasta el corte
de los muros con la cámara que recupera tools/aparatos.py de los iconos de indice.json.

    python tools/suelo.py            # desde la raíz del repo
"""
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from aparatos import CORTE, RAIZ, camara, cargar

PASO = 2         # cm por celda de la planta
MURO = 20        # cm: muros exteriores de casa/modelo.py (EXT 0,18 m) + forjado (0,02 m)
Z0 = -12         # cm: base del forjado
SUPER = 2        # se dibuja al doble y se reduce (bordes suaves)


def planta(layout):
    """Rejilla booleana de la planta: habitaciones + muros, sin huecos interiores."""
    muro = MURO
    polis = [h['poligono'] for h in layout['habitaciones'].values()]
    xs = [p[0] for pol in polis for p in pol]; ys = [p[1] for pol in polis for p in pol]
    x0, y0 = min(xs) - muro - PASO * 4, min(ys) - muro - PASO * 4
    w = int((max(xs) + muro + PASO * 4 - x0) / PASO) + 1
    h = int((max(ys) + muro + PASO * 4 - y0) / PASO) + 1
    img = Image.new('L', (w, h), 0)
    d = ImageDraw.Draw(img)
    for pol in polis:
        d.polygon([((x - x0) / PASO, (y - y0) / PASO) for x, y in pol], fill=255)
    # muros: crecer el grosor del muro exterior (también cierra los tabiques entre habitaciones)
    n = int(round(muro / PASO))
    img = img.filter(ImageFilter.MaxFilter(2 * n + 1))
    # rellenar lo que no se alcanza desde fuera (patinillos, rincones entre muros)
    ImageDraw.floodfill(img, (0, 0), 128)
    a = np.asarray(img)
    return (a != 128), x0, y0


def main():
    indice = cargar('render/salida/indice.json')
    P, mediana, _ = camara(indice, cargar('casa/luces.json'))
    W, H = indice['resolucion']
    casa, x0, y0 = planta(cargar('casa/layout.json'))

    lienzo = Image.new('L', (W * SUPER, H * SUPER), 255)
    d = ImageDraw.Draw(lienzo)

    def pr(x, y, z):
        q = P @ [x, y, z, 1]
        return (q[0] / q[2] * W * SUPER, q[1] / q[2] * H * SUPER)

    def hull(pts):  # envolvente convexa (cadena monótona)
        pts = sorted(set(pts))
        if len(pts) < 3:
            return pts
        def giro(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
        inf, sup = [], []
        for p in pts:
            while len(inf) >= 2 and giro(inf[-2], inf[-1], p) <= 0: inf.pop()
            inf.append(p)
        for p in reversed(pts):
            while len(sup) >= 2 and giro(sup[-2], sup[-1], p) <= 0: sup.pop()
            sup.append(p)
        return inf[:-1] + sup[:-1]

    # cada celda de la planta, levantada desde la base hasta el corte de los muros
    js, is_ = np.nonzero(casa)
    for j, i in zip(js, is_):
        x, y = x0 + i * PASO, y0 + j * PASO
        esq = [(x, y), (x + PASO, y), (x + PASO, y + PASO), (x, y + PASO)]
        pts = [pr(a, b, z) for a, b in esq for z in (Z0, CORTE)]
        d.polygon(hull(pts), fill=0)

    mascara = lienzo.resize((W, H), Image.LANCZOS)
    ruta = os.path.join(RAIZ, 'render/salida/suelo.png')
    mascara.save(ruta, optimize=True)
    suelo = np.asarray(mascara) > 127
    print(f'suelo.png {W}x{H}: {suelo.mean() * 100:.1f} % suelo  (cámara: error mediano {mediana:.1f} px)')


if __name__ == '__main__':
    main()
