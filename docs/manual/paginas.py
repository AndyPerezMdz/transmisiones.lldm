# En qué página del PDF empieza cada sección (h2 y h3 del manual). Lo usa armar-pdf.mjs → public/manual/paginas.json.
import sys, re, json, html
from pypdf import PdfReader
pdf, fuente = sys.argv[1], sys.argv[2]
titulos = [html.unescape(re.sub(r'<[^>]+>', '', t)).strip() for t in re.findall(r'<h[23][^>]*>(.*?)</h[23]>', open(fuente, encoding='utf8').read(), re.S)]
norm = lambda s: re.sub(r'\s+', ' ', s).strip().lower()
paginas = [norm(p.extract_text() or '') for p in PdfReader(pdf).pages]
# Las secciones van en orden: cada una se busca desde la página de la anterior (así "Nombre" no se confunde
# con la palabra suelta en una página de antes). En la página del índice solo cuenta lo que va después de él.
out, desde = {}, 1  # se salta la portada
for t in titulos:
    if not t or t == 'Contenido': continue
    for i in range(desde, len(paginas)):
        texto = paginas[i]
        if i == 1 and 'teclas rápidas' in texto: texto = texto[texto.rfind('novedades') + 9:]  # después del índice
        if norm(t) in texto:
            out[t] = i + 1
            desde = i
            break
print(json.dumps(out, ensure_ascii=False, indent=1))
