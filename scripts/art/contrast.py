# Checks the app's colour pairs against WCAG AA (4.5:1). Run: python3 scripts/art/contrast.py
import re,os,sys
s=open(os.path.join(os.path.dirname(__file__),'../../apps/mobile/src/ui/theme.ts')).read(); bad=0
def L(h):
    v=[int(h[i:i+2],16)/255 for i in(1,3,5)];v=[x/12.92 if x<=.03928 else((x+.055)/1.055)**2.4 for x in v];return .2126*v[0]+.7152*v[1]+.0722*v[2]
def C(a,b): a,b=sorted((L(a),L(b)),reverse=True);return (a+.05)/(b+.05)
surf=('bg','chat','raised','high','theirs')
pairs=[(f,b) for f in('text','dim','calm','danger') for b in surf]+[*[(f,b) for f in ('onSun','mineDim','mineLink','mineBad') for b in ('sunA','sunB')],('onAccent','accent'),('text','warnBg'),('dim','warnBg'),('calm','calmBg'),('danger','dangerBg')]+[('accent',b) for b in ('bg','raised','high','warnBg')]
for name,body in re.findall(r'const (dark|light)[^=]*= \{(.*?)\};',s,re.S):
    t=dict(re.findall(r"(\w+): '(#[0-9A-F]{6})'",re.search(r'const sun = .*',s).group(0)+body)); r={f'{f} on {b}':C(t[f],t[b]) for f,b in pairs}; low=min(r,key=r.get); print(f'{name}: lowest {r[low]:.1f} ({low})'); bad+=sum(v<4.5 for v in r.values()); [print('  FAIL',k,round(v,2)) for k,v in r.items() if v<4.5]
sys.exit(bool(bad))
