from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).parent / 'public' / 'assets'
colors = [
    ('#d8e8dc', '#749480', '#edc87b'),
    ('#e5dfca', '#9a8669', '#d69572'),
    ('#e1e4ee', '#7988a4', '#e2ad87'),
    ('#d4e7e9', '#678e90', '#eee1ac'),
    ('#e7dfec', '#92849d', '#f0bd96'),
]
for index, (sky, hill, sun) in enumerate(colors, start=1):
    image = Image.new('RGB', (1200, 800), sky)
    draw = ImageDraw.Draw(image)
    draw.ellipse((745 - index * 50, 102, 935 - index * 50, 292), fill=sun)
    draw.polygon([(0, 530), (210, 350), (425, 510), (710, 365), (1200, 550), (1200, 800), (0, 800)], fill=hill)
    draw.polygon([(0, 650), (350, 505), (740, 680), (1200, 545), (1200, 800), (0, 800)], fill='#435c54')
    for offset in range(0, 240, 23):
        draw.line((780 + offset, 665, 805 + offset, 635), fill='#dbe2ca', width=3)
    image.save(root / f'sample-{index}.jpg', quality=91, optimize=True)
for size in (192, 512):
    icon = Image.new('RGB', (size, size), '#245a46')
    draw = ImageDraw.Draw(icon)
    for x, y in ((.37,.37),(.52,.34),(.62,.46),(.54,.60),(.39,.57)):
        r = size * .108
        cx, cy = x * size, y * size
        draw.ellipse((cx-r,cy-r,cx+r,cy+r),fill='#f4e1ac')
    draw.ellipse((size*.455,size*.435,size*.535,size*.515),fill='#b88349')
    icon.save(root / f'icon-{size}.png')
