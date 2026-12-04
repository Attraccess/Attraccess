"""Shield lid blanks (SHL801) as a JLCPCB stencil: the lid's flat outlines as paste apertures, for hand-bent prototypes.

JLC's sheet-metal service starts at 0.5 mm; a 0.2 mm stainless stencil cuts the 0.2 mm blanks instead. Each blank
keeps four 0.5 mm tabs (the middle of its four longest edges) so it stays in the sheet; break it out and bend it
along the relief notches. Order note: apertures 1:1, no reduction or other adjustment.

Usage: shield_stencil.py <flat.dxf> <out dir> <columns> <rows>
Example: shield_stencil.py fab/shield/attractap-touch-p4-shield-lid-flat.dxf fab/shield 2 5
Needs ezdxf. Writes shield-blanks-<columns>x<rows>.zip (paste layer GTP, outline GKO)."""
import ezdxf, sys, math, os, zipfile
src, out, cols, rows = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
d = ezdxf.readfile(src); ms = d.modelspace()
lines = [((e.dxf.start.x, e.dxf.start.y), (e.dxf.end.x, e.dxf.end.y)) for e in ms if e.dxftype()=='LINE' and e.dxf.layer=='OUTLINE']
holes = [((e.dxf.center.x, e.dxf.center.y), e.dxf.radius) for e in ms if e.dxftype()=='CIRCLE']
xs=[p[0] for l in lines for p in l]; ys=[p[1] for l in lines for p in l]
x0,y0,w,h=min(xs),min(ys),max(xs)-min(xs),max(ys)-min(ys)
GAP, MARGIN, TAB = 2.0, 4.0, 0.5
# tabs: split the 4 longest outline lines in the middle
L=lambda l: math.dist(*l)
longest=sorted(range(len(lines)),key=lambda i:-L(lines[i]))[:4]
segs=[]
for i,(a,b) in enumerate(lines):
    if i in longest:
        n=L((a,b)); f1=(n-TAB)/2/n; f2=(n+TAB)/2/n
        segs.append((a,(a[0]+(b[0]-a[0])*f1,a[1]+(b[1]-a[1])*f1)))
        segs.append(((a[0]+(b[0]-a[0])*f2,a[1]+(b[1]-a[1])*f2),b))
    else: segs.append((a,b))
W=2*MARGIN+cols*w+(cols-1)*GAP; H=2*MARGIN+rows*h+(rows-1)*GAP
fmt=lambda v: str(int(round(v*1e6)))
paste=['%FSLAX46Y46*%','%MOMM*%','%LPD*%','%ADD10C,0.200*%','%ADD11C,{:.3f}*%'.format(2*holes[0][1])]
for cx in range(cols):
  for cy in range(rows):
    ox=MARGIN+cx*(w+GAP)-x0; oy=MARGIN+cy*(h+GAP)-y0
    paste.append('D10*')
    for a,b in segs:
      paste.append('X%sY%sD02*'%(fmt(a[0]+ox),fmt(a[1]+oy))); paste.append('X%sY%sD01*'%(fmt(b[0]+ox),fmt(b[1]+oy)))
    paste.append('D11*')
    for (c,r) in holes: paste.append('X%sY%sD03*'%(fmt(c[0]+ox),fmt(c[1]+oy)))
paste.append('M02*')
edge=['%FSLAX46Y46*%','%MOMM*%','%LPD*%','%ADD10C,0.100*%','D10*','X0Y0D02*','X%sY0D01*'%fmt(W),'X%sY%sD01*'%(fmt(W),fmt(H)),'X0Y%sD01*'%fmt(H),'X0Y0D01*','M02*']
os.makedirs(out,exist_ok=True)
name=os.path.join(out,'shield-blanks-%dx%d'%(cols,rows))
with zipfile.ZipFile(name+'.zip','w') as z:
    z.writestr('shield-blanks.GTP','\n'.join(paste)+'\n'); z.writestr('shield-blanks.GKO','\n'.join(edge)+'\n')
print(name+'.zip', 'blank %.2f x %.2f mm'%(w,h), 'sheet %.1f x %.1f mm'%(W,H), 'holes',len(holes),'segments',len(segs))
