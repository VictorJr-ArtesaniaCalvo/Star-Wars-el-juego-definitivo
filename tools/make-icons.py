"""Iconos del juego a partir de assets/icono/icono.png (imagen de Víctor).

La imagen trae las esquinas redondeadas en negro. Se rellenan con los colores
de alrededor (para el iPhone y el icono «maskable», que recortan ellos mismos)
y, para el resto, se dejan transparentes con la curva original.
Uso: python3 tools/make-icons.py
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = 'assets/icono/icono.png'
OUT = 'public/'

im = Image.open(SRC).convert('RGB')
N = im.size[0]
R = round(N * 0.168)  # radio de las esquinas de la imagen (medido)

# Zona de dentro de la curva (un poco hacia dentro para quitar el borde suavizado)
inner = Image.new('L', (N, N), 0)
ImageDraw.Draw(inner).rounded_rectangle([3, 3, N - 4, N - 4], radius=R, fill=255)
keep = np.array(inner) > 128

# Rellenar las esquinas extendiendo los colores vecinos (difusión simple)
a = np.array(im).astype(np.float32)
known = keep.copy()
acc = np.where(known[..., None], a, 0)
w = known.astype(np.float32)
for _ in range(400):
    if known.all():
        break
    s = np.zeros_like(acc); c = np.zeros_like(w)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
        s += np.roll(np.roll(acc, dy, 0), dx, 1)
        c += np.roll(np.roll(w, dy, 0), dx, 1)
    new = (~known) & (c > 0)
    acc[new] = s[new] / c[new][:, None]
    w[new] = 1
    known |= new
full = Image.fromarray(acc.clip(0, 255).astype(np.uint8))
# suavizar solo lo rellenado para que no se vean rayas
blur = full.filter(ImageFilter.GaussianBlur(6))
full = Image.composite(full, blur, inner.filter(ImageFilter.GaussianBlur(2)))

def save(img, size, name):
    img.resize((size, size), Image.LANCZOS).save(OUT + name, optimize=True)

# Opacos (el sistema recorta las esquinas): iPhone y maskable
save(full, 180, 'apple-touch-icon.png')
save(full, 512, 'icon-maskable-512.png')

# Con esquinas transparentes (como la imagen): ordenador, Android normal, pestaña
alpha = Image.new('L', (N * 4, N * 4), 0)
ImageDraw.Draw(alpha).rounded_rectangle([8, 8, N * 4 - 9, N * 4 - 9], radius=R * 4, fill=255)
alpha = alpha.resize((N, N), Image.LANCZOS)
rgba = full.copy(); rgba.putalpha(alpha)
save(rgba, 192, 'icon-192.png')
save(rgba, 512, 'icon-512.png')
save(rgba, 64, 'favicon.png')
print('iconos hechos')
