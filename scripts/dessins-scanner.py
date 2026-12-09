# Fabrique les dessins des coins du scanner (dist/img/scanner/*.svg).
# Usage : python3 scripts/dessins-scanner.py dist/img/scanner
import math, random
random.seed(7)
G_DARK='#1f5a2c'; G1='#2f7d3a'; G2='#3f9a45'; G3='#5cb85c'; G4='#8fd16e'
BARK='#6b4a2f'; BARK_D='#4a321f'; BARK_L='#8a6440'
def leaf(x,y,ang,L,W,fill,vein='#d8f5c4',vop=.6):
    p=f"M0 0C{L*.28:.1f} {-W:.1f} {L*.72:.1f} {-W:.1f} {L:.1f} 0C{L*.72:.1f} {W*.9:.1f} {L*.28:.1f} {W*.9:.1f} 0 0Z"
    return (f'<g transform="translate({x:.1f} {y:.1f}) rotate({ang:.1f})"><path d="{p}" fill="{fill}"/>'
            f'<path d="M{L*.08:.1f} 0Q{L*.5:.1f} {-W*.12:.1f} {L*.9:.1f} 0" fill="none" stroke="{vein}" stroke-width="1.6" stroke-linecap="round" opacity="{vop}"/></g>')
def blob(cx,cy,r,dark,mid,light):
    # touffe de feuillage : cercles superposés + reflet
    s=''
    pts=[(0,0,1)]+[(math.cos(a)*r*.62,math.sin(a)*r*.5,.62) for a in [i*math.pi/3+.3 for i in range(6)]]
    for dx,dy,k in pts: s+=f'<circle cx="{cx+dx:.1f}" cy="{cy+dy+r*.08:.1f}" r="{r*k*.72:.1f}" fill="{dark}"/>'
    for dx,dy,k in pts: s+=f'<circle cx="{cx+dx-r*.05:.1f}" cy="{cy+dy-r*.02:.1f}" r="{r*k*.62:.1f}" fill="{mid}"/>'
    for dx,dy,k in pts[:4]: s+=f'<circle cx="{cx+dx-r*.15:.1f}" cy="{cy+dy-r*.18:.1f}" r="{r*k*.3:.1f}" fill="{light}" opacity=".8"/>'
    # petites feuilles qui dépassent
    for i in range(7):
        a=random.uniform(0,360); d=r*random.uniform(.75,.95)
        s+=leaf(cx+math.cos(math.radians(a))*d,cy+math.sin(math.radians(a))*d*.8,a+random.uniform(-25,25),r*.45,r*.14,random.choice([mid,light,dark]))
    return s
def flower(x,y,r,petal,center='#ffcf4a',n=5):
    s=f'<g transform="translate({x:.1f} {y:.1f})">'
    for i in range(n): s+=f'<ellipse cx="0" cy="{-r*.6:.1f}" rx="{r*.4:.1f}" ry="{r*.62:.1f}" fill="{petal}" transform="rotate({i*360/n:.0f})"/>'
    return s+f'<circle r="{r*.32:.1f}" fill="{center}"/></g>'
def berry(x,y,r,c='#d51821'):
    return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r}" fill="{c}"/><circle cx="{x-r*.35:.1f}" cy="{y-r*.35:.1f}" r="{r*.32:.1f}" fill="#fff" opacity=".6"/>'
def sparkle(x,y,r,c='#fff3b0'):
    return f'<path d="M{x} {y-r}Q{x+r*.18} {y-r*.18} {x+r} {y}Q{x+r*.18} {y+r*.18} {x} {y+r}Q{x-r*.18} {y+r*.18} {x-r} {y}Q{x-r*.18} {y-r*.18} {x} {y-r}Z" fill="{c}"/>'
def vine(pts, w=2.2, c='#3f8f3a'):
    d='M'+' '.join(f'{x:.1f} {y:.1f}' for x,y in pts[:1])
    for i in range(1,len(pts)):
        (x0,y0),(x1,y1)=pts[i-1],pts[i]
        d+=f' Q{(x0+x1)/2+8*(-1)**i:.1f} {(y0+y1)/2:.1f} {x1:.1f} {y1:.1f}'
    s=f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round"/>'
    for i,(x,y) in enumerate(pts[1:]):
        s+=leaf(x,y,(30 if i%2 else 150),16,6,G3)
    return s
def bird(x,y,s=1):
    # petit oiseau rond original, posé sur la branche
    return (f'<g transform="translate({x} {y}) scale({s})">'
      '<ellipse cx="0" cy="0" rx="17" ry="15" fill="#f4e3c3"/>'
      '<path d="M-17 0C-17 -14 17 -14 17 0C12 -6 -12 -6 -17 0Z" fill="#c98a4b"/>'
      '<path d="M8 2C16 4 20 10 18 16C12 14 8 10 8 2Z" fill="#c98a4b"/>'
      '<circle cx="-6" cy="-3" r="3.2" fill="#1d1d2b"/><circle cx="5" cy="-3" r="3.2" fill="#1d1d2b"/>'
      '<circle cx="-7" cy="-4.2" r="1" fill="#fff"/><circle cx="4" cy="-4.2" r="1" fill="#fff"/>'
      '<path d="M-2 1L2 1L0 5Z" fill="#f0a33b"/>'
      '<circle cx="-11" cy="3" r="2.6" fill="#f7a8b8" opacity=".8"/><circle cx="10" cy="3" r="2.6" fill="#f7a8b8" opacity=".8"/>'
      '<path d="M-5 14L-5 19M4 14L4 19" stroke="#f0a33b" stroke-width="2" stroke-linecap="round"/></g>')
def butterfly(x,y,s=1,c='#ffd166',c2='#ff9f6e'):
    return (f'<g transform="translate({x} {y}) scale({s}) rotate(-15)">'
      f'<ellipse cx="-7" cy="-5" rx="8" ry="10" fill="{c}" transform="rotate(-25 -7 -5)"/>'
      f'<ellipse cx="7" cy="-5" rx="8" ry="10" fill="{c}" transform="rotate(25 7 -5)"/>'
      f'<ellipse cx="-5" cy="7" rx="5" ry="6" fill="{c2}"/><ellipse cx="5" cy="7" rx="5" ry="6" fill="{c2}"/>'
      '<rect x="-1.4" y="-9" width="2.8" height="20" rx="1.4" fill="#4a321f"/>'
      '<path d="M0 -9Q-4 -16 -7 -17M0 -9Q4 -16 7 -17" stroke="#4a321f" stroke-width="1.2" fill="none"/></g>')
def mushroom(x,y,s=1):
    return (f'<g transform="translate({x} {y}) scale({s})">'
      '<path d="M-6 0L-5 -16L5 -16L6 0Z" fill="#f3ead8"/>'
      '<path d="M-18 -14C-18 -32 18 -32 18 -14Z" fill="#e0453c"/>'
      '<circle cx="-8" cy="-22" r="3" fill="#fff"/><circle cx="4" cy="-25" r="2.4" fill="#fff"/><circle cx="10" cy="-18" r="2" fill="#fff"/></g>')
def fern(x,y,ang,L,c=G2):
    s=f'<g transform="translate({x} {y}) rotate({ang})">'
    s+=f'<path d="M0 0Q{L*.15} {-L*.5} {L*.05} {-L}" stroke="{c}" stroke-width="2.4" fill="none" stroke-linecap="round"/>'
    n=9
    for i in range(1,n):
        t=i/n; px=L*.15*2*t*(1-t)+L*.05*t*t; py=-L*t
        ln=L*.22*(1-t*.8)
        s+=leaf(px,py,-160+t*20,ln,ln*.28,c,vop=0)+leaf(px,py,-20-t*20,ln,ln*.28,c,vop=0)
    return s+'</g>'
def grass(x,y,h,c):
    return f'<path d="M{x-3} {y}Q{x-2} {y-h*.6} {x+4} {y-h}Q{x+2} {y-h*.5} {x+3} {y}Z" fill="{c}"/>'
def svg(vb,body): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">{body}</svg>\n'

# --- Coin du haut (gauche) : tronc, branche, feuillage, liane, oiseau ---
def haut(variant):
    s=''
    # tronc le long du bord
    s+=f'<path d="M-10 -10L46 -10C40 80 34 160 30 240C28 290 24 330 20 380L-10 380Z" fill="{BARK}"/>'
    s+=f'<path d="M30 -10C26 80 22 170 18 250C16 300 12 340 8 380L-10 380L-10 -10Z" fill="{BARK_D}" opacity=".55"/>'
    for yy in range(20,360,46): s+=f'<path d="M{8+yy*.02:.0f} {yy}q8 14 2 28" stroke="{BARK_D}" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".7"/>'
    # branche
    s+=f'<path d="M28 150C80 120 140 112 250 92L252 100C150 124 90 140 30 172Z" fill="{BARK}"/>'
    s+=f'<path d="M30 165C90 136 150 122 252 100" stroke="{BARK_D}" stroke-width="3" fill="none" opacity=".5"/>'
    s+=f'<path d="M150 116C170 100 190 96 214 92" stroke="{BARK}" stroke-width="7" fill="none" stroke-linecap="round"/>'
    # liane qui pend
    s+=vine([(120,124),(112,150),(120,176)],2)
    s+=vine([(230,98),(236,128),(228,156)],1.8)
    # feuillage
    for cx,cy,r in [(20,10,62),(90,0,52),(160,8,46),(230,-4,44),(60,70,40),(130,60,34),(200,52,30),(-6,120,40),(8,210,30),(270,40,26)]:
        s+=blob(cx,cy,r,G_DARK,G1 if random.random()<.5 else G2,G4)
    # feuilles sur la branche
    for x,y,a in [(170,108,-60),(200,100,-120),(236,96,-40),(100,128,-110),(74,140,-70)]:
        s+=leaf(x,y,a,30,10,G3)
    s+=flower(40,64,10,'#ffc1d4')+flower(168,48,8,'#ffffff')+flower(250,30,7,'#ffc1d4')+flower(18,180,8,'#ffffff')
    s+=berry(212,64,5)+berry(222,70,4.5)+berry(214,76,4)
    if variant=='a': s+=bird(150,96,1.15)
    else: s+=butterfly(178,170,1.2)
    s+=sparkle(270,150,8)+sparkle(84,200,6)+sparkle(250,210,5)
    return svg('0 0 300 380',s)

# --- Coin du bas (gauche) : buissons, fougères, fleurs, champignon ---
def bas(variant):
    s=''
    s+=fern(40,270,-12,170,G1)+fern(96,270,18,120,G2)
    for i in range(26):
        x=random.uniform(0,300); s+=grass(x,272,random.uniform(18,40),random.choice([G1,G2,G3]))
    for cx,cy,r in [(10,240,70),(110,262,56),(200,280,50),(60,200,40),(-10,170,40)]:
        s+=blob(cx,cy,r,G_DARK,G2,G4)
    s+=flower(56,196,11,'#ffc1d4')+flower(130,226,9,'#ffffff')+flower(20,150,9,'#fff0a8','#f08a3b')+flower(176,248,8,'#ffc1d4')+flower(92,168,7,'#ffffff')
    s+=berry(150,206,6)+berry(160,214,5.5)+berry(146,216,5)
    s+=mushroom(240,268,1.1) if variant=='a' else mushroom(232,266,.9)+mushroom(256,272,.7)
    if variant=='b': s+=butterfly(170,120,1)
    s+=sparkle(210,170,8)+sparkle(260,210,5)+sparkle(30,90,6)
    return svg('0 0 300 300',s)

import sys
out=sys.argv[1]
for v in 'ab':
    open(f'{out}/haut-{v}.svg','w').write(haut(v))
    open(f'{out}/bas-{v}.svg','w').write(bas(v))
