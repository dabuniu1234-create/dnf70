"""Original left-facing rift battle sprites. 96x80 pixel cells, scaled 4x."""
from PIL import Image, ImageDraw
from pathlib import Path
from functools import lru_cache
from math import pi,cos,sin

@lru_cache(None)
def col(c,k=0):
    return tuple(max(0,min(255,int(c[i:i+2],16)+k)) for i in (0,2,4))
black='110e21'
gold='e4a442'
silver='8296b9'
white='fff1b4'
def p(c,*a,k=0):
    d.polygon(a,fill=col(c,k))
def l(c,w,*a,k=0):
    d.line(a,col(c,k),w)
def o(c,x,y,w,h,k=0):
    d.ellipse((x-w,y-h,x+w,y+h),fill=col(c,k))
def plate(c,x,y,w,h):
    p(black,x-w-1,y,x-w+1,y-h,x,y-h-2,x+w,y-h+2,x+w+1,y+2,x,y+h+1)
    p(c,x-w,y,x-w+2,y-h+1,x,y-h,x+w-1,y-h+3,x+w,y+1,x,y+h-1)
    p(c,x,y-h,x+w-1,y-h+3,x+w,y+1,x,y+h-1,k=-42)
    l(c,1,x-w+1,y-1,x-w+2,y-h+1,x,y-h,x+w-3,y-h+2,k=68)
    l(gold,1,x-w,y,x,y+h-1,x+w,y+1)
    l(white,1,x-w+2,y+1,x-w+5,y+2)
def gem(x,y,r,c):
    p(black,x-r-1,y,x,y-r-3,x+r+1,y,x,y+r+3)
    p(c,x-r,y,x,y-r-1,x+r,y,x,y+r+1)
    p(white,x-r,y,x,y-r-1,x,y)
def fang(x,y,u,v,c):
    p(black,x-4,y,x+3,y,u,v)
    p(c,x-2,y,x+2,y,u,v+1)
    l(white,1,x-2,y,u,v+1)
def limb(x,y,u,v,w,c):
    l(black,w+3,x,y,u,v)
    l(c,w,x,y,u,v)
    l(c,2,x-1,y,u-1,v,k=38)
def wheel(x,y):
    for r,c in [(11,black),(10,gold),(9,'693934'),(7,black),(4,gold),(2,black)]: o(c,x,y,r,r)
    for i in range(6):
        a=pi*i/3+walk*.08
        l(gold,2,x+3*cos(a),y+3*sin(a),x+9*cos(a),y+9*sin(a))
def frame(id,f,city,c):
    global d,walk
    img=Image.new('RGBA',(96,80))
    d=ImageDraw.Draw(img)
    walk=[0,0,-6,0,6,0,0,0,0,0,0,0][f]
    lean=[0,0,-1,0,1,0,3,6,-7,-4,7,0][f]
    lift=[0,1,0,2,0,2,2,4,-1,1,3,0][f]
    x=49+lean
    y=44+lift
    dragon=id in ('blade','magi','lance','soul','jade','wyrm')
    mage=id in ('azure','lava','hex','tide','sage','magi')
    knight=id in ('ash','ice','sun','guard','chief')
    king=id in ('king','cart')
    skin=('8098ac' if dragon else 'b4afca') if city else ('8dae3a' if not king else '79b44c')
    if id=='wyrm': skin='9662bc'
    if id=='wild': skin='cf5232'
    if id=='soul': skin='5bddce'
    if id in ('bud','maw'):
        for a in (-1,1):
            for j in range(4):
                u=47+a*(13+j*5)
                v=74-j*3+lean
                p(black,48,74,u,v-19,u-a*3,v,48,76)
                p('509340',48,73,u,v-17,u-a*4,v-1,48,75)
                l('bfde46',1,49,74,u-a*2,v-10)
        limb(49,72,57,51,9,'39704a')
        limb(57,51,x,39,10,'5c9c46')
        a=x-3+lean
        b=y-12
        for j in range(10):
            t=j*pi/5
            u=a+int(19*cos(t))
            v=b+int(17*sin(t))
            plate(c,u,v,8,8)
        o(black,a,b,21,18)
        o(c,a,b,20,17)
        h=14 if f in (7,8) else 10+lift
        o(black,a-3,b+1,17,h)
        for j in range(-2,3):
            for s in [-1,1]:
                u=a-3+j*6; v=b+s*(h-abs(j)*2)
                p(white,u-2,v,u+2,v,u,v-6*s)
        gem(a-2,b,4,'92ff43')
        for j in range(3): o(white,a+10+j*2,b-10+j*2,1,1)
    else:
        if dragon:
            for i in range(21):
                u=54+i*1.8
                v=54+11*sin(i*.18)+lift
                r=8-i*.27
                if not i%3: fang(u,v-2,u+3,v-r-6,gold)
                o(black,u,v,r+1,r+1)
                o(skin,u,v,r,r)
                l(skin,1,u-1,v-r+1,u+1,v-r+1,k=50)
        if id in ('wyrm','jade','soul'):
            for u,v in [(70,10+lift),(90,5+lift)]:
                p(black,x,y,u-11,v+6,u,v,u-1,v+16,u+3,v+31,u-14,v+26,x+11,y+6)
                p(c,x,y-2,u-10,v+7,u-1,v+2,u-4,v+15,u,v+27,u-14,v+23,k=-21)
                l(gold,2,x,y,u-11,v+6,u,v)
                l(c,1,u-11,v+7,u-2,v+24,k=67)
                l(c,1,u-11,v+7,u-13,v+24,k=67)
        if knight or king or mage:
            p(black,x-6,y-11,x+14,y-8,80+walk,70,69,67,61,74,36,70)
            p(c,x-4,y-10,x+12,y-6,77+walk,68,66,65,60,72,38,69,k=-58)
            l(gold,1,x+12,y-6,76+walk,67,65,64)
        for s in (-1,1):
            a=48+s*10+s*walk
            b=72-(4 if (s<0 and f==3) or (s>0 and f==5) else 0)
            limb(x+s*5,y+5,a,b-3,8,'46344b')
            plate(silver if knight else c,a,b-8,5,5)
            o(black,a-2,b,7,3)
            l('825643',3,a-7,b,a+2,b-2)
            l(gold,1,a-7,b-1,a-2,b-2)
        if id=='sapper' or id=='throw':
            o(black,x+13,y-5,12,19)
            o('a6462a',x+13,y-5,11,17)
            for j in (-15,-4,5): l(silver,3,x+9,y+j,x+24,y+j+2)
            l(gold,2,x+18,y-20,x+19,y-29)
            o('ff8535',x+19,y-29,3,4)
        limb(x-8,y-5,x-15,y+7,6,skin)
        plate(c,x,y,12,12)
        for j in (0,4): l(c,1,x-9,y+j,x-3,y+4+j,x+7,y+j,k=50)
        l(black,5,x-9,y+8,x+10,y+8)
        l(gold,2,x-9,y+8,x+10,y+8)
        gem(x-4,y+8,3,'fc553c')
        a=x-4; b=y-19
        for s in (-1,1):
            u=a+s*11
            p(black,u,b-4,u+s*15,b-11,u+s*7,b+3,u,b+5)
            p(skin,u,b-3,u+s*13,b-9,u+s*6,b+2,u,b+4)
            l('be724b',2,u,b+1,u+s*8,b-5)
        o(black,a,b,14,13)
        o(skin,a,b,13,12)
        o(skin,a-4,b-3,9,8,k=26)
        if dragon:
            for j in range(3): fang(a+6+j*3,b-8+j*5,a+22+j*3,b-20+j*6,gold)
            p(black,a-10,b-2,a-23,b+3,a-20,b+10,a,b+11)
            p(skin,a-10,b-1,a-22,b+3,a-19,b+9,a,b+10)
            l(black,1,a-21,b+6,a-4,b+7)
            for j in range(3): fang(a-16+j*5,b+7,a-15+j*5,b+4,white)
        elif not city:
            p(black,a-6,b-2,a-18,b+4,a-6,b+6)
            p(skin,a-6,b-2,a-16,b+4,a-6,b+5,k=23)
            l(black,2,a-9,b+8,a+4,b+7)
            for j in (-7,1): fang(a+j,b+9,a+j-2,b+3,white)
        if knight or mage or id in ('doll','foot','lance'):
            plate(c,a,b-5,14,10)
            p(black,a-13,b-3,a-5,b-1,a+7,b-4,a+3,b+7,a-9,b+6)
            if mage:
                p(black,a-15,b-7,a+6,b-20,a+21,b-11,a+11,b-10,a+15,b+4,a,b-6)
                p(c,a-13,b-7,a+6,b-18,a+18,b-12,a+10,b-11,a+13,b+1,a,b-7)
                gem(a-4,b-10,3,'8bffff')
            else:
                fang(a+8,b-9,a+20,b-22,gold)
                l(gold,2,a-4,b-9,a-5,b+8)
        if king or id=='wyrm':
            for j in range(-2,3): fang(a+j*5,b-8,a+j*7,b-22+abs(j)*3,gold)
            l(gold,4,a-12,b-8,a+12,b-8)
            gem(a-4,b-9,3,'f63851')
        if id=='wild':
            for j in range(6): fang(a+j*2,b-10+j,a+j*3+6,b-21+j,'ff9b2f')
        for j in (-10,-1):
            l(black,5,a+j,b+1,a+j+4,b-1)
            l('8dfaff' if city else 'ffdb43',2,a+j,b+1,a+j+4,b)
            o(white,a+j,b+1,1,1)
        u=x+[0,1,-4,0,4,0,7,12,-16,-7,5,0][f]-12
        v=y+[6,5,6,4,5,6,-2,-12,0,4,7,6][f]
        if mage: u=max(15,u-9)
        limb(x+10,y-3,x+13,y+7,7,skin)
        limb(x+13,y+7,u,v,6,skin)
        plate(c,x+11,y-6,8,7)
        if knight or dragon: fang(x+15,y-10,x+21,y-21,gold)
        if mage or id in ('throw','sapper','soul'):
            if mage:
                limb(u+1,v+17,u-8,v-24,2,'98663c')
                gem(u-8,v-23,5,'7cffff' if city else 'aaff51')
            else:
                o(black,u-2,v-7,8,8)
                o('34578d' if city else '933a22',u-2,v-7,6,6)
                o(white,u-4,v-10,2,2)
                l(gold,2,u-1,v-14,u+2,v-19)
        else:
            a=u-11 if f!=8 else 4
            b=v-25 if f!=8 else v-5
            if id=='lance': a,b=max(4,u-29),v-12
            l(black,5,u+6,v+9,a,b)
            l(gold,2,u+6,v+9,a,b)
            p(black,a-2,b-4,a+7,b,u+3,v-5,u-5,v)
            p(silver,a-1,b-3,a+6,b,u+2,v-5,u-4,v-1)
            l(white,1,a-1,b-3,u-4,v-1)
            l(gold,3,u-8,v-2,u+3,v-8)
        plate('85513b',u,v,4,4)
        if id=='cart':
            p(black,12,42,81,46,76,68,24,68)
            p('ac532c',14,44,78,48,75,65,26,65)
            l(gold,3,14,45,78,49)
            for j in (25,37,49): fang(j,49,j-7,36,white)
            for j in (32,66): wheel(j,64)
            gem(49,54,5,'ffb535')
    if f==11:
        fallen=Image.new('RGBA',img.size)
        fallen.alpha_composite(img.transpose(Image.Transpose.ROTATE_90).resize((74,32),Image.Resampling.NEAREST),(11,44))
        return fallen
    return img

for city,folder,ids,colors in [
(True,'creeping-city','blade magi lance doll azure lava hex tide soul ash ice sun jade wyrm',
'4e6996 7859a1 aec9dc b47756 379dd5 d75434 a552c4 ae345c 47b7bf 7a7585 338add e9ac3b 22b585 9543cf'),
(False,'goblin-kingdom','foot throw wild sapper maw sage bud chief guard king cart',
'97603c 98602b b23621 5b768e d04354 5e893a 9945b5 a94a31 56858c bc302c bc302c')]:
    root=Path('public/assets/monsters')/folder
    root.mkdir(exist_ok=True)
    for id,c in zip(ids.split(),colors.split(),strict=True):
        atlas=Image.new('RGBA',(384,240))
        for i in range(12):
            atlas.alpha_composite(frame(id,i,city,c),(i%4*96,i//4*80))
        atlas.resize((1536,960),Image.Resampling.NEAREST).save(root/(id+'.png'))
