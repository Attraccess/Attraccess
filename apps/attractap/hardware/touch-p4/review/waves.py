"""Waveforms for the review guide's charts, from the decks in sim/ and the NFC matching model.

Usage: waves.py <sim dir> <board.json> <out.json>     (needs numpy; NGSPICE names ngspice)
Each case keeps the worst run of its corners that reached its end; a case without one is written as null (since
December 2026 every surge run completes)."""
import sys, os, re, json, subprocess, tempfile
import numpy as np
SIM, BOARD, OUT = sys.argv[1:4]
sys.path.insert(0, SIM)
NG = os.environ.get('NGSPICE', 'ngspice')

def deck(name, **params):
    t = open(os.path.join(SIM, name)).read()
    t = re.sub(r'(?ms)^\.control.*?^\.endc\s*', '', t)
    t = re.sub(r'(?m)^\.end\s*$', '', t)
    for k, v in params.items():
        t, n = re.subn(r'(?m)^(\.param %s=)\S+' % re.escape(k), lambda m: m.group(1) + '%g' % v, t)
        assert n == 1, k
    return t

def wave(text, nodes, npts=600):
    with tempfile.TemporaryDirectory() as tmp:
        data = os.path.join(tmp, 'out.txt')
        ctl = ['.control', 'set noaskquit', 'set wr_singlescale', 'run',
               'wrdata %s %s' % (data, ' '.join(nodes)), 'quit', '.endc', '.end']
        open(os.path.join(tmp, 'd.cir'), 'w').write(text + '\n' + '\n'.join(ctl) + '\n')
        subprocess.run([NG, '-b', 'd.cir'], capture_output=True, text=True, cwd=tmp)
        a = np.loadtxt(data)
    t = a[:, 0]
    grid = np.linspace(t[0], t[-1], npts)
    out = {'t': grid.tolist()}
    for k, n in enumerate(nodes):
        # keep peaks: max over each bin of the original samples, interpolate otherwise
        y = np.interp(grid, t, a[:, k + 1])
        idx = np.searchsorted(t, grid)
        for i in range(len(grid) - 1):
            seg = a[idx[i]:idx[i + 1] + 1, k + 1]
            if len(seg):
                y[i] = seg[np.argmax(np.abs(seg - np.median(seg)))] if len(seg) > 2 else y[i]
        out[n] = [round(float(v), 4) for v in y]
    return out

res = {}
res['powerup'] = wave(deck('powerup.cir'), ['v(usb5)', 'v(v5)', 'v(v33)', 'v(v33w)', 'v(chip_pu)', 'v(c5en)'])
res['switchover'] = wave(deck('switchover.cir', tdc_on=0, tdc_off=6e-3, tusb_on=2e-3), ['v(v5)', 'v(v33)', 'v(v33w)', 'v(usb5)', 'v(dc5)'])
def worst(name, nodes, n, combos, end, **kw):
    best = None
    for c in combos:
        try:
            w = wave(deck(name, **kw, **c), nodes, n)
        except Exception as e:
            continue
        if w['t'][-1] < 0.98 * end:
            print('incomplete', name, kw, c, w['t'][-1]); continue
        if best is None or max(w[nodes[0]]) > max(best[nodes[0]]):
            best = w; best['params'] = c
    return best
# C120 (33 uF hybrid) with R120 (0.33 ohm): new at -20 % and +20 %, and at its end of life (sim/run.py, C120_CORNERS)
C120 = [dict(cbulk=26.4e-6, esr=0.02, rdamp=0.3267), dict(cbulk=39.6e-6, esr=0.02, rdamp=0.3267),
        dict(cbulk=23.1e-6, esr=0.08, rdamp=0.3333)]
HP = [dict(lcab=1.1e-6, rcab=0.15, **c) for c in C120]
SG = [dict(lsat=l, **c) for c in C120 for l in (2.2e-6, 0.1e-6)]
res['hotplug24'] = worst('dc_hotplug.cir', ['v(vdc)', 'v(vdcr)'], 800, HP, 400e-6, vsup=24)
res['hotplug264'] = worst('dc_hotplug.cir', ['v(vdc)', 'v(vdcr)'], 800, HP, 400e-6, vsup=26.4)
res['surge12p'] = worst('dc_surge.cir', ['v(vdc)'], 900, SG, 3e-3, vsup=12, vs=1000, pol=1)
res['surge28n'] = worst('dc_surge.cir', ['v(vdc)'], 900, SG, 3e-3, vsup=28, vs=1000, pol=-1)
res['surge28p'] = worst('dc_surge.cir', ['v(vdc)'], 900, SG, 3e-3, vsup=28, vs=1000, pol=1)
res['surge24p'] = worst('dc_surge.cir', ['v(vdc)'], 900, SG, 3e-3, vsup=24, vs=1000, pol=1)

# NFC: transmitter current and receiver voltage against loop inductance
import nfc_loop, nfc_match
from board import Board
b = Board(BOARD) if not hasattr(Board, 'load') else Board.load(BOARD)
p = nfc_match.parts(b)
Ls = np.linspace(0.55e-6, 0.85e-6, 31)
R_LOOP = 0.57          # the loop on the board, wood or stone wall (sim/nfc_loop.py)
nf = {'L': [], 'i': [], 'v': [], 'p99i': []}
for L in Ls:
    z, supply, v_rx, i_loop = nfc_match.operate(p, L, R_LOOP, nfc_loop.C_LOOP)
    many_i, many_v = nfc_match.spread(p, L, R_LOOP, nfc_loop.C_LOOP)
    nf['L'].append(round(L * 1e6, 3)); nf['i'].append(round(supply * 1e3, 1)); nf['v'].append(round(v_rx, 2))
    nf['p99i'].append(round(float(np.percentile(many_i, 99)) * 1e3, 1))
res['nfc'] = nf
json.dump(res, open(OUT, 'w'))
print('ok', {k: (v and len(v.get('t', v.get('L')))) for k, v in res.items()})
