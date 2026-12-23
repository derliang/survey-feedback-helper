# 把多張 PNG 拼成接觸表，方便一次檢視
import pymupdf, sys
out, cols, w = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
files = sys.argv[4:]
pix = [pymupdf.Pixmap(f) for f in files]
hs = [int(w*p.height/p.width) for p in pix]
rows = [list(range(i, min(i+cols, len(pix)))) for i in range(0, len(pix), cols)]
H = sum(max(hs[i] for i in r)+30 for r in rows)
doc = pymupdf.open(); page = doc.new_page(width=cols*(w+12), height=H)
page.draw_rect(page.rect, color=None, fill=(.55,.55,.6))
y = 0
for r in rows:
    for k,i in enumerate(r):
        x = k*(w+12)
        page.insert_text((x+4, y+20), files[i].split('/')[-1][:-4], fontsize=15, color=(1,1,0))
        page.insert_image(pymupdf.Rect(x, y+28, x+w, y+28+hs[i]), filename=files[i])
    y += max(hs[i] for i in r)+30
page.get_pixmap().save(out)
