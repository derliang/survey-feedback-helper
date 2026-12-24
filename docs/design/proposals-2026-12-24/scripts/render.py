import pymupdf, glob, os, sys
os.chdir('now')
for f in sorted(glob.glob('*.pdf')):
    d = pymupdf.open(f)
    maxx = 0
    for i,p in enumerate(d):
        p.get_pixmap(dpi=80).save(f"pg-{f[:-4]}-{i+1}.png")
        for w in p.get_text('words'): maxx = max(maxx, w[2])
    print(f, 'pages', len(d), 'size', round(d[0].rect.width), 'x', round(d[0].rect.height), 'maxTextRight', round(maxx,1))
