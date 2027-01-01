"""The three exact page sizes, in a web view."""
from lab import *
SIZES=[(402,690,460),(402,620,390),(375,553,325)]
log=lambda m: print(m,flush=True)
for _ in range(600):
    l=got("link.txt").strip()
    if l.startswith("http"): put("url",l); break
    time.sleep(1)
R=r"""(()=>{const e=document.querySelector('[data-stage-entry="shown"]');if(!e)return '{}';const q=s=>e.querySelector(s);const r=x=>{if(!x)return null;const b=x.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom].map(Math.round)};const b=q('[data-card-body]'),f=q('[data-card-body] iframe'),h=q('[data-card-head]'),ft=q('[data-card-foot]');const sr=b.getBoundingClientRect(),hr=h.getBoundingClientRect(),fr=f&&f.getBoundingClientRect(),follows=ft&&ft.hasAttribute('data-card-foot-follows');const lo=follows||!ft?sr.bottom:ft.getBoundingClientRect().top,hi=Math.max(hr.bottom,sr.top);const t=q('[data-card-comment-row] textarea,textarea');return JSON.stringify({title:q('[data-card-title]')?.textContent,words:fr?Math.round(Math.max(0,Math.min(fr.bottom,lo)-Math.max(fr.top,hi))):0,follows,st:Math.round(b.scrollTop),max:b.scrollHeight-b.clientHeight,sr:r(b),head:r(h),line:r(q('[data-card-head-line]')),marks:r(q('[data-card-marks]')),frame:r(f),foot:r(ft),reply:r(t),facts:r(q('[data-card-facts]')),buttons:[...e.querySelectorAll('[data-card-buttons] button')].map(b=>[b.textContent.trim(),r(b)]),headText:q('[data-card-head-line]')?.innerText,vv:Math.round(visualViewport.height),active:document.activeElement?.tagName})})()"""
def rd(): return json.loads(js(R))
for _ in range(120):
    try:
        s=rd()
        if s.get("frame") and "read risk limits" in (s["title"] or ""): break
    except (SystemExit,ValueError): pass
    time.sleep(1)
else: raise SystemExit("never drew "+js("document.body.innerText.slice(0,400)"))
time.sleep(4)
def at(n): js("(()=>{document.activeElement?.blur?.();document.querySelector('[data-stage-entry=\"shown\"] [data-card-body]').scrollTop=%d;return 1})()"%n); time.sleep(.7)
bad=0
def ok(c,m):
    global bad
    bad+=not c; log(("PASS " if c else "FAIL ")+m)
for w,h,need in SIZES:
    size(w,h); at(0); o=rd(); k=f"{w}x{h}"; shot(f"room-{k}-open")
    log(f"{k} open: words {o['words']}, top line {o['line'][3]-o['line'][1]} px high {o['headText']!r}, marks at {o['marks']}, follows {o['follows']}")
    at(430); m=rd(); shot(f"room-{k}-reading"); ok(m["words"]>=need,f"{k} scrolled past its title: words show {m['words']} px (need {need}); head {m['head']}, marks now {m['marks']}")
    ok(m["marks"][3]<=m["head"][3],f"{k} model and risk marks left with the title")
    # drags from everywhere, in the page's own WebKit
    for name in ["top line","words","reply box","checks",*[b[0] for b in o["buttons"]]]:
        at(99999 if name not in ("top line","words") else 0); a=rd(); mid=(a["sr"][0]+a["sr"][2])//2
        if name=="checks" and a["facts"][1]<a["head"][3]: at(a["st"]-(a["head"][3]-a["facts"][1])-20); a=rd()
        box={"top line":a["head"],"words":[mid,a["head"][3]+100,mid,a["head"][3]+100],"reply box":a["reply"],"checks":a["facts"]}.get(name) or next(b[1] for b in a["buttons"] if b[0]==name)
        x,y=(box[0]+box[2])//2,(box[1]+box[3])//2
        whole=box[1]>=a["head"][3]-1 and box[3]<=a["sr"][3]+1 if name not in("top line","words") else True
        drag(x,y,y-200 if name in("top line","words") else y+180); n=rd(); ok(abs(n["st"]-a["st"])>60 and whole and n["title"]==a["title"],f"{k} drag from {name}: moved {n['st']-a['st']} px, whole in view {whole}")
    at(0); c=0; mid=(o["sr"][0]+o["sr"][2])//2; s=o
    while c<40:
        b=s["st"]; drag(mid,s["sr"][3]-60,s["sr"][3]-330,900); c+=1; s=rd()
        if s["st"]==b or s["st"]>=s["max"]-1: break
    last=max(s["buttons"],key=lambda b:b[1][3]); drag(mid,s["sr"][3]-60,s["sr"][3]-330,900); s=rd(); 
    at_end=[b for b in s["buttons"] if b[1][1]>=s["head"][3] and b[1][3]<=s["sr"][3]]
    ok(len(at_end)==len(s["buttons"]),f"{k} {c} drags down: {len(at_end)} of {len(s['buttons'])} buttons whole in view"); shot(f"room-{k}-buttons")
    # a reply over the keyboard
    a=rd(); r=a["reply"]
    if r[1]<a["head"][3]: at(a["st"]-(a["head"][3]-r[1])-20); a=rd(); r=a["reply"]
    tap((r[0]+r[2])//2,(r[1]+r[3])//2); time.sleep(1.5); n=rd(); log(f"{k} typing begins: field {n['reply']}, visible to {n['vv']}, head to {n['head'][3]}, {n['active']}")
    order("type Please keep both rules and say which one it used, then tell me whether one rule still passes a change on its own, and what happens when neither of them fits"); n=rd(); shot(f"room-{k}-typing")
    ok(n["active"]=="TEXTAREA" and n["reply"][1]>=n["head"][3]-1 and n["reply"][3]<=n["vv"]+1 and n["follows"]==o["follows"],f"{k} four lines typed: field {n['reply']} between head {n['head'][3]} and keyboard {n['vv']}, footer place kept {n['follows']==o['follows']}")
    js("(()=>{const t=document.querySelector('[data-stage-entry=\"shown\"] textarea');const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;set.call(t,'');t.dispatchEvent(new Event('input',{bubbles:true}));t.blur();return 1})()"); time.sleep(1.2)
log(f"{bad} failed")
