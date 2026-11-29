"""Reads a reviewer's exported feedback file (the .md that guide.html's "Save progress / export" writes) and
prints its answers and comments as JSON, or as text with --text.

Usage: python3 -I parse_feedback.py <feedback.md> [--guide <guide.html or guide/ folder>] [--text]

The Markdown is for people. The full state sits in an HTML comment at its end (`<!-- p4review-state ...`,
base64 of JSON); this script reads that, and the question texts and step titles from guide.html (by default the
guide/ source next to this script), so ids resolve to the words the reviewer saw. State format:
  q: {"<step>/<question id>": "ok" | "q" | "bad" | "na"}   answers (Looks good, Question, Issue, Skip)
  n: {"<step>/<question id>": "<note>"}                     notes under a question
  f: {"reviewer" | "scope" | "top3" | "other": "<text>"}    free-text fields
  c: {"<element key>": [comment, ...]}                      comments on elements of the guide
     comment: {sec, label, text, quote?, pin?: {kind: "sch"|"brd", page: <sheet or layer>, x, y, n, label}, at}
     element key: "part:<first ref>" for a parts-list line, else "<step>|<tag>|<hash of the element's text>"
  saved: ISO time of the last change"""
import argparse
import base64
import html
import json
import os
import re
import sys

ANSWER = {'ok': 'Looks good', 'q': 'Question', 'bad': 'Issue', 'na': 'Skip'}


def state(text):
    m = re.search(r'<!-- p4review-state[^\n]*\n([\s\S]*?)-->', text)
    if not m:
        sys.exit('no p4review-state block: was this file exported by guide.html?')
    return json.loads(base64.b64decode(re.sub(r'\s+', '', m.group(1))).decode('utf-8'))


def guide_texts(path):
    """{step id: title}, {"step/question": question text}, from a built guide.html or the guide/ source folder"""
    if os.path.isdir(path):
        d = os.path.join(path, 'steps')
        src = ''.join(open(os.path.join(d, f), encoding='utf-8').read() for f in sorted(os.listdir(d)))
    else:
        src = open(path, encoding='utf-8').read()
    steps = {m.group(1): html.unescape(m.group(2)) for m in re.finditer(r'<section class="step" id="([^"]+)" data-title="([^"]+)"', src)}
    questions, sec = {}, None
    for m in re.finditer(r'data-sec="([^"]+)"|<div class="q" data-q="([^"]+)"><div class="qt">([\s\S]*?)</div>', src):
        if m.group(1):
            sec = m.group(1)
        else:
            questions['%s/%s' % (sec, m.group(2))] = ' '.join(html.unescape(re.sub(r'<[^>]+>', '', m.group(3))).split())
    return steps, questions


def parse(md_path, guide_path):
    s = state(open(md_path, encoding='utf-8').read())
    steps, questions = guide_texts(guide_path)
    order = list(steps)
    answers = []
    for key in sorted(set(s.get('q', {})) | set(s.get('n', {})), key=lambda k: (order.index(k.split('/')[0]) if k.split('/')[0] in order else 99, k)):
        a, note = s.get('q', {}).get(key), (s.get('n', {}).get(key) or '').strip()
        if not a and not note:
            continue
        step = key.split('/')[0]
        answers.append({'id': key, 'step': step, 'step_title': steps.get(step, step), 'question': questions.get(key, '(question no longer in the guide)'),
                        'answer': ANSWER.get(a) if a else None, 'note': note})
    comments = []
    for key, items in s.get('c', {}).items():
        for c in items:
            if not (c.get('text') or '').strip() and not c.get('pin'):
                continue
            comments.append({'step': c.get('sec'), 'step_title': steps.get(c.get('sec'), c.get('sec')), 'element_key': key,
                             'on': c.get('label'), 'quote': c.get('quote'), 'pin': c.get('pin'), 'text': (c.get('text') or '').strip(),
                             'at': c.get('at')})
    comments.sort(key=lambda c: (order.index(c['step']) if c['step'] in order else 99, c['at'] or ''))
    free = {k: v.strip() for k, v in s.get('f', {}).items() if (v or '').strip()}
    return {'reviewer': free.pop('reviewer', None), 'saved': s.get('saved'), 'free_text': free,
            'answers': answers, 'comments': comments}


def as_text(r):
    out = ['Reviewer: %s (last change %s)' % (r['reviewer'] or '?', r['saved'] or '?'), '']
    for a in r['answers']:
        out.append('[%s] %s: %s' % (a['answer'] or 'no answer', a['step_title'], a['question']))
        if a['note']:
            out.append('    ' + a['note'].replace('\n', '\n    '))
    out.append('')
    for c in r['comments']:
        where = 'pin %d, %s at (%s, %s) mm' % (c['pin']['n'], c['pin']['label'], c['pin']['x'], c['pin']['y']) if c['pin'] else ''
        out.append('%s | on: %s%s%s' % (c['step_title'], c['on'], ' | quote: "%s"' % c['quote'] if c['quote'] else '', ' | ' + where if where else ''))
        out.append('    ' + c['text'].replace('\n', '\n    '))
    for k, v in r['free_text'].items():
        out += ['', k + ':', v]
    return '\n'.join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('feedback')
    ap.add_argument('--guide', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'guide'))
    ap.add_argument('--text', action='store_true')
    a = ap.parse_args()
    r = parse(a.feedback, a.guide)
    print(as_text(r) if a.text else json.dumps(r, indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()
