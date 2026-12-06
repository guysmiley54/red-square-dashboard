"""The product page's "should be" (v51): what each week's income called for, against a normal week.
Uses test-why-gap.py's fixture, clock Sun 6 Dec 2026. Bacon's baseline rate is 160 packs / $280,000, income a
flat $10,000 a day, so a normal week is $70,000 and calls for 40 packs.

  as it stands   forecast $70,000        40 EACH, about $1,100 at $27.50      about a normal week
  busy week      Mon-Sat x 1.2 = 72,000 + a normal Sunday 10,000 = $82,000    46.9 EACH, about $1,289, 17% busier, 6.9 more
  soft week      Mon-Sat x 0.8 = 48,000 + 10,000 = $58,000                    33.1 EACH, about $911,  17% softer, 6.9 less
"""
import sys, os, datetime as dt, json
from playwright.sync_api import sync_playwright
FILE=sys.argv[1]; SHOT=sys.argv[2] if len(sys.argv)>2 else None
ns={}; exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"test-why-gap.py"),encoding="utf-8").read().split("PASS=FAIL=0")[0],ns)   # the fixture and its fake gviz server
serve=ns["serve"]
PASS=FAIL=0
def ok(name,cond,extra=None):
    global PASS,FAIL
    if cond: PASS+=1; print("  ok   "+name)
    else: FAIL+=1; print("  FAIL "+name+("  ["+json.dumps(extra,default=str)+"]" if extra is not None else ""))
flat=lambda s:" ".join(s.split())
SCALE="f=>{SALES.forEach(r=>{ if(+r.date>=+new Date(2026,10,30)) r.sales*=f; }); route();}"
with sync_playwright() as pw:
    b=pw.chromium.launch()
    for width in (1100,390):
        ctx=b.new_context(viewport={"width":width,"height":900},timezone_id="Australia/Hobart",locale="en-AU")
        page=ctx.new_page()
        errs=[]; page.on("pageerror",lambda e:errs.append(str(e)))
        page.clock.install(time=dt.datetime(2026,12,5,22,1,0,tzinfo=dt.timezone.utc))   # Sun 6 Dec 09:01 Hobart
        page.route("**/docs.google.com/**",lambda r:r.fulfill(status=200,content_type="text/csv",body=serve(r.request.url)))
        page.route("**/script.google.com/**",lambda r:r.fulfill(status=200,body="{}"))
        page.goto("file://"+FILE); page.wait_for_function("typeof LINES!=='undefined'&&LINES.length>0")
        key=page.evaluate("LINES.find(l=>/Bacon/.test(l.desc)).key")
        page.evaluate("k=>go('rprod::'+encodeURIComponent(k))",key); page.wait_for_selector("#wkshould")
        should=lambda:flat(page.locator("#wkshould").inner_text())
        cap=lambda:flat(page.locator("#wkread").inner_text())
        rowtxt=lambda i:flat(page.locator("table tbody tr.click").nth(i).inner_text())
        ok(f"[{width}] a normal week: the panel leads with 40 EACH about $1,100, then 60 bought so far, 20 over, and says the week is normal",should().upper()=="THIS WEEK'S ORDER SHOULD BE 40 EACH ABOUT $1,100 60 BOUGHT SO FAR — 20 EACH OVER, ABOUT $550. $70,000 FORECAST, ABOUT A NORMAL WEEK.",should())
        big=page.evaluate("(()=>{const f=e=>parseFloat(getComputedStyle(e).fontSize); const v=f(document.querySelector('#wkshould .v')); return [v,Math.max(...[...document.querySelectorAll('.grid3 .tile .v')].map(f)),document.querySelector('#wkshould').getBoundingClientRect().top<document.querySelector('.grid3').getBoundingClientRect().top];})()")
        ok(f"[{width}] LOUD: the order is the biggest type on the card and sits above the three tiles",big[0]>big[1] and big[2],big)
        page.wait_for_function("document.getElementById('wkread').innerText.length>0")
        ok(f"[{width}] the caption carries it too","income $70,000 forecast, about a normal week, supports 40 (about $1,100)" in cap(),cap())
        head=flat(page.locator("table thead").last.inner_text()).upper()
        ok(f"[{width}] the weeks table has a Should be column","SHOULD BE" in head,head)
        r0,r1=rowtxt(0),rowtxt(1)
        if width==1100: ok("this week's row: bought 60, should be 40 · $1,100; last week's: 40, should be 40 · $1,000 at the old price",r0.split()[3:6]==["60","40","·"] and "$1,100" in r0 and "40 40 · $1,000" in r1,[r0,r1])
        else: ok("[390] on a phone the row is short date, bought, should be, price, over/under","30/11" in r0 and "2026" not in r0 and " 60 40 " in r0 and "$1,100" not in r0,r0)
        over=page.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")
        ok(f"[{width}] no sideways scroll with the extra column",over<=0,over)
        # ---- a busy week: the same six days at 1.2x
        page.evaluate(SCALE,1.2); page.wait_for_function("document.getElementById('wkshould').innerText.includes('busier')")
        ok(f"[{width}] busy week: 46.9 EACH (about $1,289) at $82,000; a normal week is 40; 17% busier, 6.9 EACH more",
           should().upper()=="THIS WEEK'S ORDER SHOULD BE 46.9 EACH ABOUT $1,289 60 BOUGHT SO FAR — 13.1 EACH OVER, ABOUT $361. $82,000 FORECAST IS 17% BUSIER THAN A NORMAL WEEK ($70,000), WHICH WOULD BE 40 — SO 6.9 EACH MORE THAN NORMAL.",should())
        page.wait_for_function("document.getElementById('wkread').innerText.includes('busier')")
        ok(f"[{width}] ...and the 60 bought is now 13.1 over, not 20","17% busier than a normal week, supports 46.9 (about $1,289)" in cap() and "13.1 EACH over" in cap(),cap())
        if SHOT: page.screenshot(path=f"{SHOT}-should-busy-{width}.png",full_page=True)
        if width==1100: ok("the Income column marks the week +17%","+17%" in rowtxt(0),rowtxt(0))
        # ---- a soft week: back to normal, then 0.8x
        page.evaluate(SCALE,1/1.2); page.evaluate(SCALE,0.8); page.wait_for_function("document.getElementById('wkshould').innerText.includes('softer')")
        ok(f"[{width}] soft week: 33.1 EACH (about $911) at $58,000; 17% softer, 6.9 EACH less",
           should().upper()=="THIS WEEK'S ORDER SHOULD BE 33.1 EACH ABOUT $911 60 BOUGHT SO FAR — 26.9 EACH OVER, ABOUT $739. $58,000 FORECAST IS 17% SOFTER THAN A NORMAL WEEK ($70,000), WHICH WOULD BE 40 — SO 6.9 EACH LESS THAN NORMAL.",should())
        page.wait_for_function("document.getElementById('wkread').innerText.includes('softer')")
        ok(f"[{width}] ...and the 60 bought reads 26.9 over","26.9 EACH over" in cap(),cap())
        page.evaluate(SCALE,1/0.8)
        # ---- something not bought this week still says what the week called for, at the last price paid
        ek=page.evaluate("LINES.find(l=>/Eggs/.test(l.desc)).key")
        page.evaluate("k=>go('rprod::'+encodeURIComponent(k))",ek); page.wait_for_function("document.getElementById('app').innerText.includes('Eggs')")
        ok(f"[{width}] eggs, not bought this week: should be 10 CTN about $500, 10 to go","SHOULD BE 10 CTN ABOUT $500 NOTHING BOUGHT YET THIS WEEK — 10 CTN TO GO." in should().upper(),should())
        mk=page.evaluate("LINES.find(l=>/Milk/.test(l.desc)).key")
        page.evaluate("k=>go('rprod::'+encodeURIComponent(k))",mk); page.wait_for_function("document.getElementById('app').innerText.includes('Milk')")
        ok(f"[{width}] milk, 70 of 100 bought: 30 EACH to go, about $90","SHOULD BE 100 EACH ABOUT $300 70 BOUGHT SO FAR — 30 EACH TO GO, ABOUT $90." in should().upper(),should())
        # ---- a new product with no rate yet has nothing to say
        tk=page.evaluate("LINES.find(l=>/Truffle/.test(l.desc)).key")
        page.evaluate("k=>go('rprod::'+encodeURIComponent(k))",tk); page.wait_for_function("document.getElementById('app').innerText.includes('Truffle')")
        ok(f"[{width}] a new product with no rate: no panel, a dash in the column",page.locator("#wkshould").count()==0 and "—" in rowtxt(0),rowtxt(0))
        ok(f"[{width}] no page errors",not errs,errs)
        ctx.close()
    b.close()
print(f"\n{PASS} passed, {FAIL} failed"); sys.exit(1 if FAIL else 0)
