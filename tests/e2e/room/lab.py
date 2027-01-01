"""Throwaway lab driver: page readings through the web view app, finger drags through the UI test."""
import json, os, random, subprocess, sys, time
T = os.path.dirname(os.path.abspath(__file__)); IO = T + "/io"; OUT = os.environ.get("LAB_OUT", T + "/out"); os.makedirs(OUT, exist_ok=True)
U = open(T + "/udid").read().strip()
def put(n, s): open(IO + "/" + n + ".tmp", "w").write(s); os.replace(IO + "/" + n + ".tmp", IO + "/" + n)
def got(n):
    try: return open(IO + "/" + n).read()
    except FileNotFoundError: return ""
def js(code, wait=90):
    i = "j%d" % random.randrange(10**9); put("js.in", i + "\n" + code); end = time.time() + wait
    while time.time() < end:
        a = got("js.out")
        if a.startswith(i + "\n"): return a.split("\n", 1)[1]
        time.sleep(0.05)
    raise SystemExit("no answer from the page")
def order(s, wait=180):
    i = "d%d" % random.randrange(10**9); put("drag.in", i + " " + s); end = time.time() + wait
    while time.time() < end:
        if got("drag.out") == i: return
        time.sleep(0.05)
    raise SystemExit("no drag: " + s)
def origin(): x, y, *_ = map(float, got("placed").split()); return x, y
def drag(x, a, b, v=500): ox, oy = origin(); order(f"{x+ox:.0f} {a+oy:.0f} {b+oy:.0f} {v}")
def tap(x, y): ox, oy = origin(); order(f"tap {x+ox:.0f} {y+oy:.0f}")
def size(w, h):
    put("size", f"{w} {h}"); time.sleep(1.8)
    for _ in range(20):
        if js("innerWidth+'x'+innerHeight") == f"{w}x{h}": return
        time.sleep(0.3)
    raise SystemExit("size not taken")
def shot(n):
    order("snap"); p = f"{OUT}/{n}.png"; subprocess.run(["cp", IO + "/shot.png", p]); return p
READ = r"""(()=>{const e=document.querySelector('[data-stage-entry="shown"]');if(!e)return JSON.stringify({none:1});
const q=s=>e.querySelector(s);const r=x=>{if(!x)return null;const b=x.getBoundingClientRect();return {l:Math.round(b.left),t:Math.round(b.top),r:Math.round(b.right),b:Math.round(b.bottom),h:Math.round(b.height)}};
const card=q('[data-response-card]'),body=q('[data-card-body]');const S=[body,q('[data-card-middle]'),card].find(x=>x&&x.scrollHeight>x.clientHeight+1&&/auto|scroll/.test(getComputedStyle(x).overflowY))||body;
const frame=q('[data-card-body] iframe'),head=q('[data-card-head]');const sr=S.getBoundingClientRect();const top=S===card?head.getBoundingClientRect().bottom:sr.top;const bottom=sr.bottom;
const f=frame?.getBoundingClientRect();const words=f?Math.max(0,Math.min(f.bottom,bottom)-Math.max(f.top,top)):0;
const row=x=>x?r(x):null;
return JSON.stringify({page:[innerWidth,innerHeight],top:getComputedStyle(document.documentElement).getPropertyValue('--phone-top'),footVar:getComputedStyle(document.documentElement).getPropertyValue('--phone-foot'),title:q('[data-card-title]')?.textContent,
scroller:S===body?'body':S===card?'card':'middle',st:Math.round(S.scrollTop),max:S.scrollHeight-S.clientHeight,room:Math.round(bottom-top),words:Math.round(words),card:r(card),surface:r(q('[data-card-surface]')),head:r(head),lead:r(q('[data-card-lead]')),titleBox:r(q('[data-card-title]')),frame:r(frame),reply:r(q('[data-card-comment-row]')),facts:r(q('[data-card-facts]')),foot:r(q('[data-card-actions]')),buttons:[...e.querySelectorAll('[data-card-buttons] button')].map(b=>[b.textContent.trim(),r(b)]),promptFoot:r(document.querySelector('.phone-foot')),turn:r(document.querySelector('[data-last-turn-slot]')),attach:r(q('[data-card-attachment-row]'))})})()"""
def read(): return json.loads(js(READ))
RESET = r"""(()=>{const e=document.querySelector('[data-stage-entry="shown"]');for(const s of ['[data-card-body]','[data-card-middle]','[data-response-card]','[data-card-comment-row]']){const x=e.querySelector(s);if(x)x.scrollTop=0}document.activeElement?.blur?.();return 'reset'})()"""
def css(text):
    js("(()=>{const s=window.__lab||(window.__lab=new CSSStyleSheet());s.replaceSync(" + json.dumps(text) + ");if(!document.adoptedStyleSheets.includes(s))document.adoptedStyleSheets=[...document.adoptedStyleSheets,s];return 1})()"); time.sleep(1.2)
def zones(s):
    m = (s["card"]["l"] + s["card"]["r"]) // 2; sc_t = s["head"]["b"]; sc_b = sc_t + s["room"]; z = {"head row": (m, s["head"]["t"] + 22)}
    t = s["titleBox"]
    if t and min(t["b"], sc_b) - max(t["t"], sc_t) > 8: z["title"] = (m, (max(t["t"], sc_t) + min(t["b"], sc_b)) // 2)
    f = s["frame"]
    if f and s["words"] > 4: z["words"] = (m, (max(f["t"], sc_t) + min(f["b"], sc_b)) // 2)
    else: z["words"] = (m, (sc_t + sc_b) // 2)
    z["left edge"] = (s["card"]["l"] + 6, (sc_t + sc_b) // 2)
    vis = lambda b: b and b["t"] >= s["card"]["t"] and b["b"] <= s["card"]["b"] + 1
    if vis(s["reply"]): z["reply box"] = (m, (s["reply"]["t"] + s["reply"]["b"]) // 2)
    if vis(s["facts"]): z["checks and branch"] = (m, (s["facts"]["t"] + s["facts"]["b"]) // 2)
    for name, b in s["buttons"]:
        if vis(b) and name.startswith("Merge"): z["main button"] = ((b["l"] + b["r"]) // 2, (b["t"] + b["b"]) // 2)
    if vis(s["foot"]): z["beside the buttons"] = (s["card"]["l"] + 24, s["foot"]["b"] - 34)
    return z
def pull(x, y): drag(x, y, max(-40, y - 220))
def try_zones(tag, log):
    js(RESET); time.sleep(0.4); s = read(); out = {}
    for name, (x, y) in zones(s).items():
        js(RESET); time.sleep(0.5); pull(x, y); n = read(); out[name] = n["st"]
        log(f"{tag} | drag from {name} ({x},{y}): moved {n['st']} of {n['max']}")
    return out
def to_end(tag, log, most=30):
    js(RESET); time.sleep(0.5); s = read(); x, y = zones(s)["words"]; n = s; k = 0
    while k < most:
        before = n["st"]; pull(x, y); k += 1; n = read()
        if n["st"] >= n["max"] - 1 or n["st"] == before: break
    log(f"{tag} | drags on the words to the end: {k}, at {n['st']} of {n['max']}, {'end reached' if n['st'] >= n['max'] - 1 else 'NOT the end'}")
    return k, n
def brief(s): return f"card {s['card']['h']} head {s['head']['h']} room {s['room']} words {s['words']} lead {s['lead'] and s['lead']['h']} reply {s['reply'] and s['reply']['h']} facts {s['facts'] and s['facts']['h']} foot {s['foot'] and s['foot']['h']} st {s['st']} max {s['max']} scroller {s['scroller']} phone-top {s['top']} phone-foot {s['footVar']}"
