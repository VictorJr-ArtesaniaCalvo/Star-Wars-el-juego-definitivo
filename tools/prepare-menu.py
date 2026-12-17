"""Imágenes de la sala de mando (menú principal).

- assets/menu/portada.png (fondo de Víctor, 2720 × 1530) → public/menu/portada.webp
- assets/menu/geonosis.webp (si está: imagen del planeta) → public/menu/holo-geonosis.webp, en blanco y negro y pequeña:
  solo da el relieve (zonas claras más brillantes) al holograma del planeta. Si no está, el holograma lleva una rejilla de líneas.
Uso: python3 tools/prepare-menu.py
"""
import os
from PIL import Image, ImageOps

os.makedirs('public/menu', exist_ok=True)
Image.open('assets/menu/portada.png').convert('RGB').save('public/menu/portada.webp', 'WEBP', quality=85, method=6)
print('portada.webp', os.path.getsize('public/menu/portada.webp') // 1024, 'KB')

src = 'assets/menu/geonosis.webp'
if os.path.exists(src):
    im = ImageOps.grayscale(Image.open(src).convert('RGB'))
    im = ImageOps.autocontrast(im, cutoff=1)
    w = 512
    im = im.resize((w, max(1, round(im.height * w / im.width))), Image.LANCZOS)
    im.save('public/menu/holo-geonosis.webp', 'WEBP', quality=80)
    print('holo-geonosis.webp', im.size)
else:
    print('(sin assets/menu/geonosis.webp: el holograma usa la rejilla)')
