"""Assembles the Touch P4 review package: guide.html, its data, the docs as HTML and the source files.

build.py <repo> <work dir with sch/, pcb/, positions.json, waves.json> <out dir>
Run with a Python that has `markdown`; build.sh runs the whole chain."""
import csv
import json
import os
import re
import shutil
import sys

import markdown

REPO, BUILD, OUT = sys.argv[1:4]
HERE = os.path.dirname(os.path.abspath(__file__))
HW = os.path.join(REPO, 'apps/attractap/hardware/touch-p4')
DOCS = os.path.join(REPO, 'docs/en/hardware/touch-p4')
MEDIA = os.path.join(REPO, 'docs/_media/hardware/touch-p4')

def guide_html(src):
    """guide/shell.html with style.css, steps/*.html and js/*.js (one script, in file-name order) put in."""
    part = lambda sub: ''.join(open(os.path.join(src, sub, f)).read() for f in sorted(os.listdir(os.path.join(src, sub))))
    shell = open(os.path.join(src, 'shell.html')).read()
    return (shell.replace('<!--CSS-->\n', open(os.path.join(src, 'style.css')).read())
            .replace('<!--STEPS-->\n', part('steps')).replace('<!--JS-->\n', part('js')))


if os.path.exists(OUT):
    shutil.rmtree(OUT)
os.makedirs(OUT)


def copytree(src, dst, ignore=('__pycache__', '*.pyc', '.DS_Store')):
    shutil.copytree(src, dst, ignore=shutil.ignore_patterns(*ignore))


# 1. Source files, as committed
for sub in ('kicad', 'case', 'sim', 'scripts', 'tools'):
    copytree(os.path.join(HW, sub), os.path.join(OUT, 'source', sub))
copytree(os.path.join(HW, 'fab/jlcpcb'), os.path.join(OUT, 'source/fab/jlcpcb'))
for f in ('README.md', 'project.json', 'generated-outputs.json'):
    shutil.copy(os.path.join(HW, f), os.path.join(OUT, 'source', f))
shutil.copy(os.path.join(REPO, 'apps/attractap/hardware/LICENSE.md'), os.path.join(OUT, 'LICENSE.md'))
os.makedirs(os.path.join(OUT, 'source/fab/reports'))
shutil.copy(os.path.join(HW, 'fab/reports/simulation.txt'), os.path.join(OUT, 'source/fab/reports/simulation.txt'))

# 2. Guide assets
A = os.path.join(OUT, 'guide')
os.makedirs(A)
copytree(os.path.join(BUILD, 'sch'), os.path.join(A, 'sch'))
copytree(os.path.join(BUILD, 'pcb'), os.path.join(A, 'pcb'))
copytree(MEDIA, os.path.join(A, 'media'))

# 3. Docs as HTML
DOC_ORDER = ['overview', 'spec', 'design-notes', 'parts', 'simulations', 'limitations', 'review', 'case',
             'bring-up', 'compliance', 'firmware-port', 'installation-manual', 'development']
os.makedirs(os.path.join(OUT, 'docs'))
DOC_CSS = """
:root{--bg:#fff;--fg:#1d1d1f;--mut:#5b5b66;--line:#e3e3e8;--acc:#1b64be;--code:#f4f4f7}
@media (prefers-color-scheme:dark){:root{--bg:#16171a;--fg:#ececf1;--mut:#a0a0ab;--line:#2c2d33;--acc:#6aabf1;--code:#202127}}
body{background:var(--bg);color:var(--fg);font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;margin:0}
main{max-width:1000px;margin:0 auto;padding:24px 16px 80px}
nav{border-bottom:1px solid var(--line);padding:10px 16px;font-size:13px;position:sticky;top:0;background:var(--bg)}
nav a{margin-right:12px}
a{color:var(--acc)}table{border-collapse:collapse;display:block;overflow-x:auto;font-size:13.5px;margin:12px 0}
th,td{border:1px solid var(--line);padding:5px 8px;vertical-align:top;text-align:left}th{background:var(--code)}
code,pre{background:var(--code);border-radius:4px;font-size:13px}code{padding:1px 4px}pre{padding:10px;overflow-x:auto}
img{max-width:100%}h1,h2,h3{line-height:1.25}blockquote{border-left:3px solid var(--line);margin:0;padding:2px 14px;color:var(--mut)}
"""
for name in DOC_ORDER:
    text = open(os.path.join(DOCS, name + '.md')).read()
    text = re.sub(r'<!-- llms-description:.*?-->', '', text)
    text = re.sub(r"\s*':ignore'", '', text)
    text = re.sub(r'\]\(hardware/touch-p4/([\w-]+)\.md', r'](\1.html', text)
    text = text.replace('](../../../_media/hardware/touch-p4/', '](../guide/media/')
    text = text.replace('](_media/hardware/touch-p4/', '](../guide/media/')
    text = re.sub(r'\]\(https://github\.com/Attraccess/Attraccess/(?:blob|tree)/main/apps/attractap/hardware/touch-p4/',
                  '](../source/', text)
    body = markdown.markdown(text, extensions=['tables', 'fenced_code', 'toc'])
    title = re.search(r'^# (.+)$', text, re.M).group(1)
    nav = ' '.join('<a href="%s.html">%s</a>' % (n, n) for n in DOC_ORDER)
    open(os.path.join(OUT, 'docs', name + '.html'), 'w').write(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        '<title>%s - Touch P4</title><style>%s</style></head><body><nav><a href="../guide.html"><b>&larr; Review guide</b></a> %s</nav>'
        '<main>%s</main></body></html>' % (title, DOC_CSS, nav, body))

# 4. Data for the guide
pos = json.load(open(os.path.join(BUILD, 'positions.json')))
waves = json.load(open(os.path.join(BUILD, 'waves.json')))


def bom(variant):
    rows = []
    with open(os.path.join(HW, 'fab/jlcpcb/parts-list-%s.csv' % variant)) as f:
        for r in csv.DictReader(f):
            rows.append(r)
    return rows


lan = bom('lan')
wifi_refs = set()
for r in bom('wifi'):
    wifi_refs.update(x.strip() for x in r['Designator'].split(','))
parts = []
for r in lan:
    refs = [x.strip() for x in r['Designator'].split(',')]
    parts.append({'refs': refs, 'qty': int(r['Quantity']), 'value': r['Comment'], 'fp': r['Footprint'],
                  'lcsc': r['LCSC Part #'], 'mfr': r['Manufacturer'], 'mpn': r['Manufacturer Part'],
                  'desc': r['Description'], 'alt': r['Alternate'], 'life': r['Lifecycle'],
                  'by': r['Assembled by'], 'lanOnly': not any(x in wifi_refs for x in refs)})

# sheet sizes from the SVGs (mm)
sheets = {}
for f in sorted(os.listdir(os.path.join(BUILD, 'sch'))):
    head = open(os.path.join(BUILD, 'sch', f)).read(2000)
    m = re.search(r'viewBox="0\.0000 0\.0000 ([\d.]+) ([\d.]+)"', head)
    key = f[len('attractap-touch-p4-'):-4] if f.startswith('attractap-touch-p4-') else 'Root'
    sheets[key] = {'file': 'guide/sch/' + f, 'w': float(m.group(1)), 'h': float(m.group(2))}

sim_text = open(os.path.join(HW, 'fab/reports/simulation.txt')).read()
data = {'sch': pos['sch'], 'pcb': pos['pcb'], 'board': pos['size'], 'sheets': sheets, 'parts': parts,
        'waves': waves, 'simReport': sim_text}
open(os.path.join(A, 'data.js'), 'w').write('window.P4 = ' + json.dumps(data, separators=(',', ':')) + ';\n')

# 5. The guide and the readme
open(os.path.join(OUT, 'guide.html'), 'w').write(guide_html(os.path.join(HERE, 'guide')))
shutil.copy(os.path.join(HERE, 'package-readme.txt'), os.path.join(OUT, 'README.txt'))
print('built', OUT)
