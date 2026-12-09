"""The product page's carry-over and month-so-far (v57, preview first — Adrian 9 Dec 2026).
Both show whatever Crystal Ball is set to (v58 put them behind it; v59 took that back out the same morning).

Uses test-why-gap.py's fixture (bacon 40 a week at $25, income a flat $10,000 a day, so every week supports 40)
and runs it on past the week of 30 Nov, which bought 60.

The panel leads with the week's own Should be, as it always has; the carry-over figure sits under it as
"Allowing for last week" (v61 — v57 led with it, and on real data that was wrong for lumpy lines).

  Clock Wed 9 Dec — week of 7/12 in progress, 16 bought on the Tuesday at $27.50
    order     40, about $1,100; 16 bought so far, 24 to go.  Allowing for last week (20 over): 20, 4 to go
    December  weeks 30/11 and 7/12 of five (30/11 to 3/1): 76 bought of the 80 supported; about 200 for the month

  Clock Wed 23 Dec — 30/11 bought 60, 7/12 bought 20 (as asked), 14/12 bought 40, 21/12 has 10 so far
    orders    40, 20, 40, 40: buying the 20 is not "20 under", so nothing echoes into the week after
    then, changing one week at a time:
      14/12 = 50   this week 30                         14/12 = 30   this week 50 (plus 10 it came in under)
      7/12  = 40   ignored: 14/12 is back to 40         7/12  = 30   half corrected: the rest is dropped, 40
      7/12  = 10   over-corrected by 10: 14/12 is 50
      14/12 = 60   this week 20, and December is 170 against 160 with a week left: average 30, not 40
"""
import sys, os, datetime as dt, json
from playwright.sync_api import sync_playwright
FILE=sys.argv[1]; SHOT=sys.argv[2] if len(sys.argv)>2 else None
HERE=os.path.dirname(os.path.abspath(__file__))
SRC=open(os.path.join(HERE,"test-why-gap.py"),encoding="utf-8").read().split("PASS=FAIL=0")[0]
BAC=("Bacon Rindless 2.5kg","BAC")
def fixture(upto,extra):
    """The shared fixture, with the sales feed run on to `upto` and the extra bacon invoices added."""
    ns={}; exec(SRC,ns)
    day=dt.date(2026,12,6)
    while day<=upto:
        for v,amt in ((ns["C"],"8000.00"),(ns["L"],"2000.00"),(ns["G"],"5000")): ns["feed"].append([day.isoformat(),v,amt])
        day+=dt.timedelta(days=1)
    ns["FEED"]=ns["csv"](["date","venue","sales"],ns["feed"])
    for num,d,n in extra: ns["invoice"](num,d,[(BAC[0],BAC[1],n,"EACH",27.5)])
    ns["TABS"]["Invoices"]=ns["csv"](["invoice_number","invoice_date","total","subtotal","gst","supplier","venue","category","type","source","scanned","pdf_url"],ns["inv"])
    ns["TABS"]["InvoiceLines"]=ns["csv"](["invoice_number","description","line_total","supplier","venue","item_code","qty","unit","unit_price"],ns["lines"])
    return ns["serve"]
PASS=FAIL=0
def ok(name,cond,extra=None):
    global PASS,FAIL
    if cond: PASS+=1; print("  ok   "+name)
    else: FAIL+=1; print("  FAIL "+name+("  ["+json.dumps(extra,default=str)+"]" if extra is not None else ""))
flat=lambda s:" ".join(s.split())
near=lambda a,b:all(abs(x-y)<0.01 for x,y in zip(a,b)) and len(a)==len(b)
# set the bacon bought in one week (Cambridge only), then read back each week's order from 30 Nov on
SETQ="""([wk,q])=>{ const k=LINES.find(l=>/Bacon/.test(l.desc)&&/Cambridge/.test(l.venue)).key;
  LINES.forEach(l=>{ if(l.key===k&&/Cambridge/.test(l.venue)&&fmtISO(weekStart(l.date))===wk){ l.qty=q; l.total=q*l.price; } }); route();
  const W=weeklyUsage(k); return {t:W.weeks.filter(o=>o.key>='2026-11-30').map(o=>o.target), c:W.live.carryIn, m:W.month}; }"""
def load(b,width,clock,serve):
    ctx=b.new_context(viewport={"width":width,"height":900},timezone_id="Australia/Hobart",locale="en-AU")
    page=ctx.new_page(); errs=[]; page.on("pageerror",lambda e:errs.append(str(e)))
    page.clock.install(time=clock)
    page.route("**/docs.google.com/**",lambda r:r.fulfill(status=200,content_type="text/csv",body=serve(r.request.url)))
    page.route("**/script.google.com/**",lambda r:r.fulfill(status=200,body="{}"))
    page.goto("file://"+FILE); page.wait_for_function("typeof LINES!=='undefined'&&LINES.length>0")
    key=page.evaluate("LINES.find(l=>/Bacon/.test(l.desc)&&/Cambridge/.test(l.venue)).key")
    page.evaluate("k=>go('rprod::'+encodeURIComponent(k))",key); page.wait_for_selector("#wkshould")
    return ctx,page,errs
with sync_playwright() as pw:
    b=pw.chromium.launch()
    for width in (1100,390):
        # ---------------- Wed 9 Dec 10:00 Hobart: last week 20 over, 16 bought so far this week
        serve=fixture(dt.date(2026,12,8),[("W2",dt.date(2026,12,8),16)])
        ctx,page,errs=load(b,width,dt.datetime(2026,12,8,23,0,0,tzinfo=dt.timezone.utc),serve)
        cb=[]
        for on in (False,True):
            if page.evaluate("BV")!=on: page.evaluate("toggleBV()"); page.wait_for_timeout(300)
            cb.append(flat(page.locator("#wkshould").inner_text())+" | "+flat(page.locator("#wkmonth").inner_text()))
        ok(f"[{width}] Crystal Ball on or off, the order panel and the month tile read the same",cb[0]==cb[1] and "20 EACH" in cb[0] and "DECEMBER SO FAR" in cb[0].upper(),cb)
        page.evaluate("toggleBV()"); page.wait_for_timeout(300)
        should=flat(page.locator("#wkshould").inner_text())
        ok(f"[{width}] the panel leads with the week's own 40, as before: 16 bought, 24 to go",
           should.upper().startswith("THIS WEEK'S ORDER SHOULD BE 40 EACH ABOUT $1,100 16 BOUGHT SO FAR — 24 EACH TO GO, ABOUT $660."),should)
        carry=flat(page.locator("#wkcarry").inner_text())
        ok(f"[{width}] ...with the second figure under it: 20 allowing for last week, 4 to go, and why — in numbers only",carry=="Allowing for last week: 20 EACH — 4 to go. Last week came in 20 over (60 bought against 40).",carry)
        sz=page.evaluate("(()=>{const f=q=>parseFloat(getComputedStyle(document.querySelector(q)).fontSize); return [f('#wkshould .v'),f('#wkcarry')];})()")
        ok(f"[{width}] ...and the baseline figure is the loud one",sz[0]>2*sz[1],sz)
        ok(f"[{width}] ...with the forecast line still under it","$70,000 forecast, about a normal week." in should,should)
        mt=flat(page.locator("#wkmonth").inner_text())
        ok(f"[{width}] December so far is week 2 of 5: 76 of the 80 supported to the end of this week",
           mt.upper().startswith("DECEMBER SO FAR — WEEK 2 OF 5 76 EACH OF THE 80 THAT INCOME SUPPORTS TO THE END OF THIS WEEK"),mt)
        ok(f"[{width}] ...whole weeks 30/11 to 3/1, about 200 for the month; not over, so no catch-up line",
           "Whole weeks, 30/11 to 3/1 · about 200 for the month." in mt and "would need to average" not in mt,mt)
        ok(f"[{width}] ...and it is not flagged",page.locator("#wkmonth.over, #wkmonth.amber").count()==0)
        M=page.evaluate("k=>{const m=weeklyUsage(k).month; return [m.qty,m.expect,m.weekNo,m.total,m.left,fmtISO(m.from),fmtISO(m.to)];}",
                        page.evaluate("LINES.find(l=>/Bacon/.test(l.desc)&&/Cambridge/.test(l.venue)).key"))
        ok(f"[{width}] Glenorchy's 500 is not in the month; the weeks are Mon 30 Nov to Sun 3 Jan",near(M[:5],[76,80,2,5,3]) and M[5:]==["2026-11-30","2027-01-03"],M)
        txt=page.inner_text("#app")
        ok(f"[{width}] three tiles still: December, last 4 full weeks, baseline",page.locator(".grid3 .tile").count()==3 and "LAST 4 FULL WEEKS" in txt.upper() and "BASELINE — NOVEMBER 2026" in txt.upper())
        ok(f"[{width}] the Should be column still shows what the week itself calls for (40)"," 16 40 " in flat(page.locator("table tbody tr.click").nth(0).inner_text()),flat(page.locator("table tbody tr.click").nth(0).inner_text()))
        ok(f"[{width}] the note under the table explains both","one week back only" in txt and "December so far is whole weeks" in flat(txt),None)
        over=page.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")
        ok(f"[{width}] no sideways scroll",over<=0,over)
        if SHOT: page.screenshot(path=f"{SHOT}-carry-{width}.png",full_page=True)
        # ---- Reports: 10 to watch (v60). October made uneven without touching November's rate:
        #      bacon 30 and 50 (swing 5 a week, $137.50), milk 80 and 120 (swing 10, $30); chicken and eggs never move
        page.evaluate("""()=>{ const set=(re,wk,q)=>LINES.forEach(l=>{ if(re.test(l.desc)&&/Cambridge/.test(l.venue)&&fmtISO(weekStart(l.date))===wk){ l.qty=q; l.total=q*l.price; } });
          set(/Bacon/,'2026-10-05',30); set(/Bacon/,'2026-10-12',50); set(/Milk/,'2026-10-05',80); set(/Milk/,'2026-10-12',120); WK_BL={sig:"",m:{}}; go('reports'); }""")
        page.wait_for_selector("#watch table")
        page.wait_for_timeout(400)   # Reports paints again as the week's sales land; read the rows in one go, from the page as it stands
        wr=[flat(t) for t in page.evaluate("[...document.querySelectorAll('#watch tbody tr')].map(r=>r.innerText)")]
        ok(f"[{width}] 10 to watch lists bacon then milk — the two that swing, biggest dollars first — and not chicken, eggs or truffle oil",len(wr)==2 and wr[0].startswith("Bacon") and wr[1].startswith("Milk"),wr)
        wl=page.evaluate("watchList().rows.map(r=>[r.sd,r.swingD,r.carry,r.qty,r.expect,r.target,r.prevQty])")
        ok(f"[{width}] bacon: swing 5 a week ($137.50), last week +20 (60 against 40), 16 bought, baseline 40, with last week 20",near(wl[0],[5,137.5,20,16,40,20,60]),wl)
        ok(f"[{width}] milk: swing 10 ($30), last week 30 under (70 against 100), nothing bought, baseline 100, with last week 130",near(wl[1],[10,30,-30,0,100,130,70]),wl)
        if width==1100: ok("the bacon row reads: ±5, +20 (60 against 40), 16, 40 with 24 to go, 20 with 4 to go",
                           "±5 EACH ±13% · $138" in wr[0] and "+20 60 against 40" in wr[0] and wr[0].endswith("16 40 24 to go 20 4 to go"),wr[0])
        else: ok("[390] on a phone the row is name, bought, baseline, with last week",wr[0]=="Bacon Rindless 2.5kg 16 40 24 to go 20 4 to go",wr[0])
        wt=flat(page.locator("#watch").inner_text())
        ok(f"[{width}] nothing is past either order yet, and it says so","None of these 2 is past the order that allows for last week." in wt,wt[:200])
        page.evaluate("""()=>{ LINES.forEach(l=>{ if(/Bacon/.test(l.desc)&&/Cambridge/.test(l.venue)&&fmtISO(weekStart(l.date))==='2026-12-07'){ l.qty=30; l.total=30*l.price; } }); WK_BL={sig:"",m:{}}; route(); }""")
        wt=flat(page.locator("#watch").inner_text())
        ok(f"[{width}] 30 bought: past the 20 that allows for last week (10 over), not past the baseline 40 (10 to go)",
           "1 of these 2 is already past the order that allows for last week; none is past the baseline order." in wt and "30 40 10 to go 20 10 over" in wt,wt[:400])
        over=page.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")
        ok(f"[{width}] no sideways scroll on Reports",over<=0,over)
        page.evaluate("setRangeKind('month')"); page.wait_for_selector("#watch table")
        ok(f"[{width}] the card is this week whatever the date chips say","30 40 10 to go 20 10 over" in flat(page.locator("#watch").inner_text()))
        wide=page.evaluate("(()=>{const c=document.getElementById('watch'); return [c.scrollWidth-c.clientWidth, Math.round(c.getBoundingClientRect().right)-document.documentElement.clientWidth];})()")
        ok(f"[{width}] ...and stays inside the screen there too",wide[0]<=0 and wide[1]<=0,wide)
        if SHOT: page.locator("#watch").screenshot(path=f"{SHOT}-watch-{width}.png")
        page.locator("#watch tbody tr").first.click(); page.wait_for_selector("#wkshould")
        ok(f"[{width}] tapping a row opens that product's weeks","Bacon" in page.inner_text("#app"))
        ok(f"[{width}] no page errors",not errs,errs); ctx.close()
        # ---------------- Wed 23 Dec: the chain
        serve=fixture(dt.date(2026,12,22),[("W2",dt.date(2026,12,9),20),("W3",dt.date(2026,12,16),40),("W4",dt.date(2026,12,22),10)])
        ctx,page,errs=load(b,width,dt.datetime(2026,12,22,23,0,0,tzinfo=dt.timezone.utc),serve)
        r=page.evaluate(SETQ,["2026-12-14",40])
        ok(f"[{width}] 60, then the 20 asked for, then 40: orders 40, 20, 40, 40 — buying the 20 does not echo",near(r["t"],[40,20,40,40]) and r["c"]==0,r)
        ok(f"[{width}] ...and with nothing carried there is no carry line",page.locator("#wkcarry").count()==0)
        r=page.evaluate(SETQ,["2026-12-14",50]); ok(f"[{width}] last week 50: this week 30",near(r["t"],[40,20,40,30]),r)
        r=page.evaluate(SETQ,["2026-12-14",30]); ok(f"[{width}] last week 30: this week 50",near(r["t"],[40,20,40,50]),r)
        carry=flat(page.locator("#wkcarry").inner_text())
        ok(f"[{width}] ...said with the numbers, under a headline that is still 40",carry=="Allowing for last week: 50 EACH — 40 to go. Last week came in 10 under (30 bought against 40)."
           and "SHOULD BE 40 EACH" in flat(page.locator("#wkshould").inner_text()).upper(),carry)
        page.evaluate(SETQ,["2026-12-14",40])
        r=page.evaluate(SETQ,["2026-12-07",40]); ok(f"[{width}] the 20 over ignored (40 bought): dropped after a week, not rolled on",near(r["t"],[40,20,40,40]),r)
        r=page.evaluate(SETQ,["2026-12-07",30]); ok(f"[{width}] half corrected (30): the other half is dropped too",near(r["t"],[40,20,40,40]),r)
        r=page.evaluate(SETQ,["2026-12-07",10]); ok(f"[{width}] over-corrected (10 against 20): the week after gets the 10 back",near(r["t"],[40,20,50,40]),r)
        page.evaluate(SETQ,["2026-12-07",40])
        r=page.evaluate(SETQ,["2026-12-14",60])
        ok(f"[{width}] 60, 40, 60 and 10 so far: this week 20; December is 170 against 160, week 4 of 5",near(r["t"],[40,20,40,20]) and near([r["m"]["qty"],r["m"]["expect"],r["m"]["weekNo"],r["m"]["left"]],[170,160,4,1]),r)
        mt=flat(page.locator("#wkmonth").inner_text())
        ok(f"[{width}] the month tile says 10 over and what the week left needs",
           mt.upper().startswith("DECEMBER SO FAR — WEEK 4 OF 5 170 EACH 10 EACH OVER THE 160 THAT INCOME SUPPORTS TO THE END OF THIS WEEK · ABOUT $") and "The week left would need to average 30, not 40, to finish December on the baseline." in mt,mt)
        # within 2% is not "over": 60, 40, 60 and 1.5 so far is 161.5 against 160, and this week's 20.3 against 20 is bang on
        page.evaluate(SETQ,["2026-12-21",1.5]); page.evaluate(SETQ,["2026-12-14",61.2])
        mt=flat(page.locator("#wkmonth").inner_text())
        ok(f"[{width}] a hair over reads level, with no catch-up line","LEVEL WITH THE 160 THAT INCOME SUPPORTS" in mt.upper() and "would need to average" not in mt and page.locator("#wkmonth.over, #wkmonth.amber").count()==0,mt)
        page.evaluate(SETQ,["2026-12-21",19]); should=flat(page.locator("#wkshould").inner_text())
        ok(f"[{width}] 19 bought against 18.8 allowing for last week is bang on, not 0.2 over","Allowing for last week: 18.8 EACH — bang on." in should and "19 bought so far — 21 EACH to go" in should,should)
        page.evaluate(SETQ,["2026-12-21",10]); page.evaluate(SETQ,["2026-12-14",60])
        r=page.evaluate(SETQ,["2026-11-30",90])
        ok(f"[{width}] 25% over the month so far (200 against 160) turns the tile amber",page.locator("#wkmonth.amber").count()==1,r["m"])
        r=page.evaluate(SETQ,["2026-12-14",100])
        should=flat(page.locator("#wkshould").inner_text())
        ok(f"[{width}] last week 60 over, more than this week needs: never negative — nothing more needed, under a headline still 40",near(r["t"][-1:],[0]) and "SHOULD BE 40 EACH" in should.upper()
           and "Allowing for last week: nothing more needed. Last week came in 60 over (100 bought against 40)." in should,should)
        mt=flat(page.locator("#wkmonth").inner_text())
        ok(f"[{width}] ...and the month is red, and does not ask the last week to average 0",page.locator("#wkmonth.over").count()==1 and "More than the week left can win back, so December will finish over the baseline." in mt and "average" not in mt,mt)
        if SHOT: page.screenshot(path=f"{SHOT}-month-over-{width}.png",full_page=True)
        ok(f"[{width}] no page errors",not errs,errs); ctx.close()
    b.close()
print(f"\n{PASS} passed, {FAIL} failed"); sys.exit(1 if FAIL else 0)
