"""Build factory.html from factory.md (single source). Mermaid is pre-rendered afterwards."""
import html, re, sys
from pathlib import Path
import markdown

src = Path(sys.argv[1]).read_text(encoding="utf-8")
out = Path(sys.argv[2])

MOCKUPS = {}  # all mockups removed 2026-12-06: the standalone design adds no screens

body = markdown.markdown(src, extensions=["tables", "fenced_code", "sane_lists"])
body = re.sub(r"~~(.+?)~~", r"<del>\1</del>", body)  # GFM strikethrough, not in python-markdown

def mermaid_block(m):
    code = html.unescape(m.group(1))
    return ('<div class="mermaid-wrap"><div class="zoom-controls">'
            '<button onclick="zoomDiagram(this,1.2)" title="Zoom in">+</button>'
            '<button onclick="zoomDiagram(this,0.8)" title="Zoom out">&minus;</button>'
            '<button onclick="resetZoom(this)" title="Reset zoom">&#8634;</button></div>'
            f'<pre class="mermaid">{html.escape(code)}</pre></div>')
body = re.sub(r'<pre><code class="language-mermaid">(.*?)</code></pre>', mermaid_block, body, flags=re.S)
body = body.replace("<li>[ ] ", '<li class="todo">☐ ')
body = body.replace("<table>", '<div class="tw"><table>').replace("</table>", "</table></div>")
for k, v in MOCKUPS.items():
    body = body.replace(f"<!-- MOCKUP:{k} -->", v)
# mockup tables should not be wrapped twice in a way that breaks; harmless.

# split into sections at h2
parts = re.split(r"(?=<h2>)", body)
head, sections = parts[0], parts[1:]
nav, secs = [], []
for i, s in enumerate(sections, 1):
    title = re.search(r"<h2>(.*?)</h2>", s).group(1)
    sid = f"s{i}"
    nav.append(f'<a href="#{sid}">{title}</a>')
    secs.append(f'<section id="{sid}">{s}</section>')

css = Path(sys.argv[3]).read_text(encoding="utf-8")
cfg = Path(sys.argv[4]).read_text(encoding="utf-8")
js = Path(sys.argv[5]).read_text(encoding="utf-8")
page = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AI Software Factory</title>
<style>{css}</style></head>
<body><div class="wrap"><nav aria-label="Sections"><b>AI SOFTWARE FACTORY</b>{''.join(nav)}</nav>
<main><header class="hero">{head}</header>{''.join(secs)}</main></div>
<script type="application/json" id="mermaid-config">{cfg}</script>
<script>{js}</script></body></html>"""
out.write_text(page, encoding="utf-8")
print("sections", len(secs), "mermaid", page.count('class="mermaid"'))
