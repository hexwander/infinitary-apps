"""Real drags in Safari's own window, read through the screen's accessibility frames."""
from lab import *
bad=0
log=lambda m: print(m,flush=True)
def ok(c,m):
    global bad
    bad+=not c; log(("PASS " if c else "FAIL ")+m)
def see(*labels,tree=False):
    put("labels.txt","\n".join(labels)); order("see tree" if tree else "see",240); out={}
    for line in got("frames.txt").split("\n"):
        p=line.split("\t")
        if len(p)>1: out[p[0]]=None if p[1]=="none" else [*map(float,p[1].split())]; out[p[0]+"#"]=p[2] if len(p)>2 else ""
    return out
def keep(n): subprocess.run(["cp",IO+"/shot.png",f"{OUT}/safari-{n}.png"])
W="text|What changed"; CLOSE="button|Put aside"; REPLY="field|Reply to this card"; CARD="other|fix(merge): read risk limits"; TIP="button|Close"; MERGE="button|Merge in the next batch"; DISC="button|Discard"; REV="button|Review carefully"; END="text|This is the last line"; KB="keyboard"; TOP="web"
tip=see(TIP)[TIP]
if tip: order(f"tap {(tip[0]+tip[2])/2:.0f} {(tip[1]+tip[3])/2:.0f}"); log("closed Safari's own tip")
s=see(CARD,W,CLOSE,REPLY,MERGE,DISC,REV,END,TOP,tree=True); keep("open"); log(json.dumps(s))
if not s[W]: raise SystemExit("the card is not on screen; see tree.txt")
web=s[TOP]; mid=(web[0]+web[2])/2
def up(x,y,d=200,v=500): order(f"{x:.0f} {y:.0f} {y-d:.0f} {v}")
def moved(name,x,y,d,mark):
    a=see(mark)[mark]; up(x,y,d); b=see(mark)[mark]; ok(bool(a and b) and abs(b[1]-a[1])>60,f"drag from {name}: {mark.split('|')[1]} moved {b and a and round(b[1]-a[1])} px")
moved("the top line",mid,s[CLOSE][1]+10,150,W); keep("after-top-line")
for _ in range(2): up(mid,480,-250,900)
moved("the words",mid,450,200,W)
n=0; last=None
while n<40:
    up(mid,560,330,900); n+=1; b=see(MERGE)[MERGE]
    if b and last and abs(b[1]-last[1])<1: break
    last=b
e=see(CARD,MERGE,DISC,REV,REPLY,CLOSE,END,TOP); keep("end"); log(json.dumps(e))
ok(all(e[k] and e[k][1]>=e[CLOSE][3] and e[k][3]<=e[CARD][3] for k in(MERGE,DISC,REV,REPLY)),f"{n} drags reach the end: every button and the reply box whole in view")
for name,k in(("the main button",MERGE),("Discard",DISC),("Review carefully",REV),("the reply box",REPLY)):
    f=see(k)[k]; moved(name,(f[0]+f[2])/2,(f[1]+f[3])/2,-160,END); up(mid,500,250,900); up(mid,500,250,900)
f=see(MERGE,REPLY); g=f[MERGE]; r=f[REPLY]
moved("the checks",mid,r[1]-34,-160,END); up(mid,500,250,900); up(mid,500,250,900)
moved("beside the buttons",web[0]+22,(g[1]+g[3])/2,-160,END)
ok(bool(see(MERGE)[MERGE]),"no drag pressed a button: the card is still open")
up(mid,500,300,900); up(mid,500,300,900)
# typing over the real keyboard
c=see(REPLY,CLOSE,MERGE); f=c[REPLY]; order(f"tap {(f[0]+f[2])/2:.0f} {(f[1]+f[3])/2:.0f}"); time.sleep(1.5)
order("type Please keep both rules and say which one it used, then tell me whether one rule still passes a change on its own, and what happens when neither of them fits",240); t=see(REPLY,CLOSE,KB,TOP); keep("typing"); log(json.dumps(t))
ok(bool(t[REPLY] and t[KB]) and t[REPLY][3]<=t[KB][1] and t[REPLY][1]>=t[CLOSE][3]-2,f"typing four lines: field {t[REPLY]} under the close button {t[CLOSE]} and over the keyboard {t[KB]}")
order("type  and more",240); keep("typing-more")
up(mid,(t[CLOSE][3]+t[REPLY][1])/2 if t[REPLY][1]-t[CLOSE][3]>60 else t[CLOSE][1]+10,-150); keep("typing-dragged"); up(mid,300,-250,900); 
# leave the field, then the phone on its side
for _ in range(8): up(mid,320,-250,1500)
x=see(W,CLOSE,KB,TOP,tree=True); keep("back-at-top"); log(json.dumps(x))
put("phase","side"); order("turn side",240); time.sleep(1.5); a=see(CARD,CLOSE,W,TOP,tree=True); keep("side-open"); log(json.dumps(a)); m2=(a[CARD][0]+a[CARD][2])/2; y=a[CARD][3]-25
up(m2,y,150,700); up(m2,y,150,700); b=see(CLOSE,W,TOP); keep("side-reading"); log(json.dumps(b))
ok(bool(a[CLOSE]) and (not b[CLOSE] or b[CLOSE][3]<=b[TOP][1]+2 or b[CLOSE][1]<a[CLOSE][1]-60),f"on its side the top line left with the words: {a[CLOSE]} to {b[CLOSE]}")
order("turn upright",240); time.sleep(1.5); c=see(CLOSE,W,TOP); keep("upright"); up(mid,480,200); d=see(CLOSE,TOP); keep("upright-reading"); ok(bool(c[CLOSE] and d[CLOSE]) and abs(c[CLOSE][1]-d[CLOSE][1])<3,f"upright the top line stays: {c[CLOSE]} to {d[CLOSE]}")
# sideways
T1="text|fix(merge): read risk limits"
for _ in range(10): up(mid,320,-280,1500)
z=see(T1,CLOSE); y0=(z[T1][3]+260) if z[T1] else 420
order(f"way {mid+130:.0f} {y0:.0f} {mid-140:.0f} {y0:.0f} 900"); q=see(T1,"text|A plain note, long enough"); keep("sideways-words"); ok(bool(q["text|A plain note, long enough"]),f"a sideways drag on the words turns to the next card")
l=see(CLOSE)[CLOSE]; order(f"way {mid-130:.0f} {(l[1]+l[3])/2:.0f} {mid+90:.0f} {(l[1]+l[3])/2:.0f} 900"); q=see(T1,"text|A plain note, long enough"); keep("sideways-top-line"); ok(bool(q[T1]),"a sideways drag back on the top line turns back")
log(f"{bad} failed")
