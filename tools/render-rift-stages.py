"""Render the two rift dungeons from original pixel primitives. Run from repository root."""
from PIL import Image, ImageDraw
from pathlib import Path
from math import sin,cos,pi
from random import Random
from functools import lru_cache

@lru_cache(None)
def shade(c, n=0):
    return tuple(max(0,min(255, int(c[i:i+2],16)+n)) for i in (0,2,4))

def rect(x,y,w,h,c):
    d.rectangle((x,y,x+w-1,y+h-1),c)
def oval(x,y,rx,ry,c):
    d.ellipse((x-rx,y-ry,x+rx,y+ry),c)
def poly(c,*p):
    d.polygon(p,c)
def line(c,w,*p):
    d.line(p,c,w)
def gradient(w,h,a,b):
    for y in range(h):
        rect(0,y,w,1,tuple(round(i+(j-i)*y/h) for i,j in zip(a,b)))
def glow(x,y,r,c):
    for i in range(r,0,-2):
        oval(x,y,i,i,c+(int(2+18*(1-i/r)**3),))
def gem(x,y,r,c):
    poly(ink,x-r-2,y,x,y-r*2-3,x+r+2,y,x,y+r*2+2)
    poly(c,x-r,y,x,y-r*2,x+r,y,x,y+r*2)
    poly((255,255,244,165),x-r,y,x,y-r*2,x,y+2)
    poly((30,13,60,120),x,y+2,x+r,y,x,y+r*2)
def block(x,y,w,h,k=0):
    rect(x,y,w,h,ink)
    rect(x+1,y+1,w-2,h-2,shade(stone,k))
    rect(x+1,y+1,w-2,1,shade(stone,k+29))
    rect(x+1,y+2,1,h-3,shade(stone,k+13))
    rect(x+1,y+h-3,w-2,2,shade(stone,k-14))
    for _ in range(w//7):
        rect(x+R(2,w-3),y+R(2,h-3),R(1,3),1,shade(stone,k+R(-15,13)))
def lamp(x,y):
    glow(x,y,33,light)
    rect(x-6,y-9,13,20,ink)
    rect(x-4,y-7,9,15,light)
    rect(x-2,y-5,4,11,(255,250,198))
    for j in (-10,-6,6,10): rect(x-7,y+j,15,2,brass)
    poly(ink,x-9,y-10,x,y-18,x+9,y-10)
    glow(x,y,17,light)
def chain(x,y,u,v,bend):
    for i in range(101):
        t=i/100
        a=x+(u-x)*t
        b=y+(v-y)*t+bend*t*(1-t)*4
        oval(a,b,3,2,ink)
        if i%2: rect(a-2,b-2,4,1,brass)
def tower(x,y,w,k):
    rect(x-w,y,2*w,215-y,k)
    poly(k,x-w-4,y,x,y-w*3,x+w+4,y)
    for a in range(y+6,196,14):
        for b in range(x-w+3,x+w-2,5):
            if R(0,4)==0: rect(b,a,2,5,light+(128,))
def pillar(x,w):
    for y in range(-4,204,20):
        block(x-w,y,w*2,20,R(-8,8))
        rect(x-w+4,y+1,3,18,shade(stone,24))
        rect(x+w-7,y+1,5,18,shade(stone,-15))
    for y in (12,28,158,185,195): block(x-w-5,y,2*w+10,10,11)
    gem(x,73,7,light)
    glow(x,73,25,light)
def wheel(x,y,r,n):
    for j in range(n):
        a=j*2*pi/n
        line(brass,5,x,y,x+cos(a)*r,y+sin(a)*r)
    for j in (r,r-8,r//2,12):
        d.ellipse((x-j,y-j,x+j,y+j),outline=ink,width=7)
        d.ellipse((x-j,y-j,x+j,y+j),outline=brass,width=2)
    gem(x,y,9,light)
def tree(x,y,w,k):
    line(k,w,x,212,x+w,y+60,x-w,y)
    for s in (-1,1):
        line(k,w//3,x+w,y+65,x+s*62,y+36,x+s*85,y+5)
    for _ in range(46):
        a=x+R(-99,99)
        b=y+R(-27,29)
        r=R(8,32)
        oval(a,b,r,r*.65,k)
        oval(a,b-4,r*.9,r*.52,tuple(i+9 for i in k))
def tent(x,y,w):
    rect(x-w,y,w*2,205-y,shade(stone,-9))
    for i in range(x-w,x+w,9): rect(i,y,2,205-y,ink)
    for i in range(3):
        a=y+i*11
        poly(ink,x-w-13,a,x-w*.55,a-14,x,a-61,x+w*.6,a-14,x+w+13,a,x,a+6)
        poly(shade('873b29',-i*9),x-w-9,a-2,x,a-57,x+w+9,a-2,x,a+2)
        line(brass,2,x-w-8,a-2,x,a+2,x+w+8,a-2)
    for i in (-1,1): lamp(x+i*(w-7),y+34)
    oval(x,y+53,17,28,ink)
    rect(x-17,y+53,35,46,ink)
def leaves(x,y):
    for _ in range(23):
        u=x+R(-25,25)
        v=y-R(6,35)
        poly(shade('355442',R(-20,20)),x,y,u,v,u+6,v+12)
def flower(x,y,s):
    line(ink,15,x,210,x+27,y+42,x,y)
    line(shade('4c6c42'),9,x,210,x+27,y+42,x,y)
    for i in range(12):
        a=pi*i/6
        oval(x+cos(a)*s,y+sin(a)*s,s*.48,s*.48,shade('a04749',R(-25,28)))
    oval(x,y,s,s,ink)
    for j in range(-3,4):
        a=x+j*s/4
        for p in [-1,1]:
            b=y+p*(s-abs(j)*3)
            poly(shade('cfb58b'),a-4,b,a+4,b,a,b-p*s*.44)
    glow(x,y,28,light)
    gem(x,y,6,light)

def render(city,i,key):
    global img,d,ink,stone,light,brass,R
    rng=Random(i+100*city)
    R=rng.randint
    folder=Path('public/assets/stages')/key
    folder.mkdir(exist_ok=True)
    img=Image.new('RGB',(900,215))
    d=ImageDraw.Draw(img,'RGBA')
    ink=shade('141426' if city else '20161d')
    stone=(['414466','523946','314f62','4d4657','305456','422d56'] if city else
        ['63412e','454636','404031','394433','68372b','54332e'])[i]
    light=shade((['80edff','ff8775','a1fff9','ffcc67','57ffc1','d999ff'] if city else
        ['ffbc59','ff9162','bbff82','ffca68','ff7730','ffe084'])[i])
    brass=shade('bb8b53')
    gradient(900,215,shade(stone,-34),shade(stone,90))
    for x in range(900):
        if R(0,3)==0: rect(x,R(0,140),1,1,light)
    if i in (0,2,4):
        glow(460,74,95,light)
        oval(460,74,29,29,light)
        if i: oval(470,68,26,26,shade(stone,12))
    for k in range(3):
        tone=shade(stone,36-k*23)
        for x in range(-80,990,38):
            y=R(72,119)+k*27
            poly(tone,x-105,215,x,y,x+114,215)
            if city: tower(x,y,R(6,16),tone)
            else: tree(x,y,R(10,23),tone)
    if city:
        for x in range(0,900,30):
            block(x,186,30,18)
        if i==0:
            for x in (195,705):
                pillar(x,17)
                for s in (-1,1):
                    line(ink,6,x,35,x+s*172,171)
                    for j in range(1,9): line(ink,2,x+s*j*18,35+j*14,x+s*j*18,187)
            for x in range(45,900,90): lamp(x,165)
        elif i==1:
            for x in range(50,900,100):
                pillar(x,12)
                for u in (x+24,x+51,x+79):
                    v=R(52,127)
                    line(brass,1,u,0,u,v)
                    gem(u,v,6,light)
                    line(ink,3,u,v+9,u,v+26)
                    line(ink,2,u-9,v+13,u+9,v+13)
        elif i==2:
            for x in range(0,900,150):
                oval(x,106,55,85,ink)
                oval(x,106,51,81,brass)
                oval(x,106,48,78,shade(stone,-14))
                oval(x,106,44,74,shade(stone,29))
                poly((185,244,255,80),x-40,118,x+24,47,x+40,78,x-29,159)
                gem(x,106,10,light)
                glow(x,106,50,light)
            for y in range(174,205): rect(0,y,900,1,shade(stone,12))
            for j in range(340): rect(R(0,899),R(176,205),R(3,18),1,light+(80,))
        elif i==3:
            for x,c in zip([270,450,630],['93959e','4585ba','c8953f']):
                pillar(x-90,19)
                poly(shade(c,-30),x-43,0,x+43,0,x+43,132,x,167,x-43,132)
                line(brass,3,x-40,0,x-40,131,x,162,x+40,131,x+40,0)
                wheel(x,80,32,8)
                for a in (-1,1): lamp(x+a*64,153)
            pillar(720,19)
        elif i==4:
            for a in range(-4,5):
                x=450+a*94
                y=90+sin(a*2)*35
                gem(x,y,23,light)
                glow(x,y,48,light)
                for j in range(4): block(x-20-j*6,156+j*10,40+j*12,12)
        else:
            for x in (165,280,620,735): pillar(x,21)
            wheel(450,84,99,16)
            for j in range(7): block(394-j*16,120+j*11,112+j*32,12)
            for x in (390,510): gem(x,87,14,light)
            for x in (160,740): chain(x,12,450,8,91)
    else:
        for x in range(0,910,13):
            y=R(132,162)
            poly(ink,x,y,x+6,y-17,x+12,y,x+12,206,x,206)
            rect(x+2,y,8,204-y,shade(stone,R(-16,22)))
        if i==0:
            for x in (155,336,570,748): tent(x,R(88,120),72)
            chain(140,32,754,32,51)
            for x in range(220,740,50):
                y=83-((x-447)/307)**2*51
                poly(shade('ae4b28'),x,y,x+22,y,x+11,y+31)
        elif i==1:
            for x in (164,730): tree(x,5,61,shade(stone,-17))
            flower(450,96,55)
            for x in (244,635): flower(x,145,28)
        elif i==2:
            for x in (130,290,610,770): tree(x,-6,49,shade(stone,-12))
            for x in (220,340,560,680):
                for j in range(4):
                    block(x-21,165-j*36,42,36)
                    for a in (-1,1): oval(x+a*9,180-j*36,5,3,light)
                lamp(x,41)
            wheel(450,121,61,6)
        elif i==3:
            for x in range(0,910,100):
                line(ink,6,x,206,x,45,x+50,4,x+100,45)
                line(brass,2,x,47,x+100,47)
                flower(x+49,R(90,152),R(17,29))
        elif i==4:
            for x in (150,375,598,815):
                for j in range(13): block(x-42,j*16,84,16,R(-10,14))
                oval(x,167,33,42,ink)
                oval(x,172,28,38,light)
                for u in range(-24,25,8): rect(x+u,131,4,72,ink)
                glow(x,158,60,light)
                wheel(x,68,37,8)
            for x in (251,483,707): chain(x-106,5,x+119,5,75)
        else:
            tent(450,89,152)
            for x in (280,620):
                oval(x,102,65,65,ink)
                oval(x,102,59,59,brass)
                oval(x,102,53,53,shade('88392c'))
                wheel(x,102,44,8)
            for x in (151,742): tree(x,-19,45,ink)
            for j in range(6): block(401-j*16,143+j*10,98+j*32,11)
        for x in range(0,900,28):
            if i!=4: leaves(x,212)
    for x in range(0,900,45): block(x,203,45,12,6)
    img.resize((1800,430),Image.Resampling.NEAREST).save(folder/'backdrop.png')
    img=Image.new('RGB',(825,106),ink)
    d=ImageDraw.Draw(img,'RGBA')
    y=0
    for row in range(8):
        h=10+row
        w=(60+row*6) if city else (96+row*9)
        for x in range(-w+R(0,45),825,w):
            block(x,y,w,h,R(-8,8))
            if not city:
                for _ in range(4): rect(x+R(4,60),y+R(2,h-3),R(8,32),1,shade(stone,-15))
            if row in (0,6):
                rect(x,y+3,w,2,brass)
                if city: gem(x+8,y+5,2,light)
        y+=h
    img.resize((1650,212),Image.Resampling.NEAREST).save(folder/'floor.png')

for city,id,rooms in [(True,'creeping-city',['','strings','mirror','oath','spire','throne']),
    (False,'goblin-kingdom',['','maw','grove','bloom','forge','drum'])]:
    for i,room in enumerate(rooms): render(city,i,id+('-'+room if room else ''))
