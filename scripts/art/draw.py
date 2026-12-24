# Draws the logo mark and the chat background from the same shapes as the icon. White on transparent, tinted in the app.
import math, struct, zlib, sys
def png(path, w, h, f):
    raw=b''.join(b'\0'+b''.join(bytes(f(x,y)) for x in range(w)) for y in range(h))
    c=lambda t,d: struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d))
    open(path,'wb').write(b'\x89PNG\r\n\x1a\n'+c(b'IHDR',struct.pack('>IIBBBBB',w,h,8,6,0,0,0))+c(b'IDAT',zlib.compress(raw,9))+c(b'IEND',b''))
def arc(px,py,r,a0,a1,hw):   # distance to an arc with round ends; angles in degrees
    a=math.degrees(math.atan2(py,px))%360; lo,hi=a0%360,a1%360
    inside = lo<=a<=hi if lo<=hi else (a>=lo or a<=hi)
    if inside: return abs(math.hypot(px,py)-r)-hw
    return min(math.hypot(px-r*math.cos(math.radians(t)),py-r*math.sin(math.radians(t))) for t in (a0,a1))-hw
def mark(px,py):             # unit: icon is 500 wide, centred on the dot
    return arc(px,py,139,107,253,20.5), arc(px,py,106,-68,68,20.5), math.hypot(px,py)-28
cov=lambda d,s: max(0.,min(1.,.5-d*s))
def logo(n):
    cols=((0xF2,0xB8,0x80),(0x7F,0xD1,0xC1))
    def f(x,y):
        s=n/340; d=mark((x+.5)/s-164,(y+.5)/s-170)
        for i,k in enumerate(d):
            a=cov(k,s)
            if a>0: return (*(cols[i] if i<2 else (255,255,255)),round(a*255)) if part is None or part==i else (0,0,0,0)
        return (0,0,0,0)
    return f
out=sys.argv[1]
part=0; png(out+'/mark-a.png',288,288,logo(288))
part=1; png(out+'/mark-b.png',288,288,logo(288))
part=2; png(out+'/mark-dot.png',288,288,logo(288))
# Seamless tile: small outlined marks, turned different ways, wrapped at the edges.
N=360; items=[(60,64,.17,15),(238,40,.12,-40),(156,150,.2,75),(312,170,.15,190),(48,246,.13,120),(228,268,.18,-15),(338,330,.11,60),(120,336,.14,230)]
def tile(x,y):
    best=0
    for cx,cy,s,rot in items:
        dx=(x+.5-cx+N/2)%N-N/2; dy=(y+.5-cy+N/2)%N-N/2
        if dx*dx+dy*dy>(170*s+4)**2: continue
        c,q=math.cos(math.radians(rot)),math.sin(math.radians(rot)); u,v=(dx*c+dy*q)/s,(-dx*q+dy*c)/s
        for d in mark(u,v): best=max(best,cov(abs(d*s)-.75,1))
    return (255,255,255,round(best*255))
png(out+'/quiet.png',N,N,tile)
