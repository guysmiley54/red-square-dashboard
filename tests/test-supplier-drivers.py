"""The supplier page's "break it down" (v50): every product behind the over/under-usual line, in four piles
that add up to it. Uses test-why-gap.py's fixture (read its header for the numbers), clock Sun 6 Dec 2026:

  usual (the same days of the last 4 weeks = four whole November weeks): bacon 40 / $1,000, milk 100 / $300,
  eggs 10 / $500, chicken 1900 / $19,000 = $20,800.  This week: bacon 60 / $1,650, milk 70 / $210, chicken the
  same, truffle oil $300 (new), no eggs = $21,160.

  more +650 (bacon) | not in the usual weeks +300 (truffle) | less -90 (milk) | not bought -500 (eggs) = +360
  and $150 of it is bacon's price rise (60 x $2.50).
"""
import sys, os, datetime as dt, json
from playwright.sync_api import sync_playwright
FILE=sys.argv[1]; SHOT=sys.argv[2] if len(sys.argv)>2 else None
ns={}; exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"test-why-gap.py"),encoding="utf-8").read().split("PASS=FAIL=0")[0],ns)   # the fixture and its fake gviz server
serve=ns["serve"]; SUP=ns["SUP"]
PASS=FAIL=0
def ok(name,cond,extra=None):
    global PASS,FAIL
    if cond: PASS+=1; print("  ok   "+name)
    else: FAIL+=1; print("  FAIL "+name+("  ["+json.dumps(extra,default=str)+"]" if extra is not None else ""))
near=lambda a,b,tol=0.01:abs(a-b)<=tol
J="""n=>{const r=reportRange(), D=driversBreakdown(n,r), pr=rangeProducts(r).filter(p=>p.supplier===n), u=usualLineSpend(n,r);
  const L=a=>a.map(p=>[p.desc,p.qty,Math.round(p.uQty*100)/100,Math.round(p.diff*100)/100,!!p.seen]);
  return {gap:D.gap,check:D.check,tot:D.tot,spend:D.spend,usual:D.usual,note:pr.reduce((a,p)=>a+p.spend,0)-u.scaled,noteUsual:u.scaled,
          more:L(D.more),extra:L(D.extra),less:L(D.less),missing:L(D.missing),price:D.price,priceN:D.priceN,live:D.U.sc.live};}"""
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
        page.evaluate("n=>go('rsup::'+encodeURIComponent(n))",SUP); page.wait_for_selector("#drvlink")
        D=page.evaluate(J,SUP)
        if width==1100:
            print(json.dumps({k:D[k] for k in ("gap","check","tot","spend","usual","price")}))
            ok("the week: $21,160 against usual $20,800 = $360 over",near(D["spend"],21160) and near(D["usual"],20800) and near(D["gap"],360),D)
            ok("...the same figure, and the same usual, as the note on the page",near(D["gap"],D["note"],1e-6) and near(D["usual"],D["noteUsual"],1e-6),[D["note"],D["noteUsual"]])
            ok("more than usual: bacon 60 against 40, +$650 (chicken, level, is not listed)",D["more"]==[["Bacon Rindless 2.5kg",60,40,650,True]] and near(D["tot"]["more"],650),D["more"])
            ok("not in the usual weeks: truffle oil, never bought before, +$300",D["extra"]==[["Truffle Oil 250ml",3,0,300,False]] and near(D["tot"]["extra"],300),D["extra"])
            ok("less than usual: milk 70 against 100, −$90",D["less"]==[["Milk Full Cream 2L",70,100,-90,True]] and near(D["tot"]["less"],-90),D["less"])
            ok("usually bought, not this time: eggs, usual 10, −$500",D["missing"]==[["Eggs Cage Free 15doz",0,10,-500,True]] and near(D["tot"]["missing"],-500),D["missing"])
            ok("the four add up to the headline, to the cent",abs(D["check"])<1e-9 and near(sum(D["tot"].values()),360,1e-9),D["check"])
            ok("price: bacon's rise is $150 of it (60 x $2.50)",near(D["price"],150) and D["priceN"]==1,D["price"])
            # the same identity on other ranges: last week (level by definition), December so far (live), a custom fortnight
            for label,js in (("last week","RANGE={kind:'week',off:-1,from:null,to:null}"),("December so far","RANGE={kind:'month',off:0,from:null,to:null}"),
                             ("a custom fortnight","RANGE={kind:'custom',off:0,from:'2026-11-23',to:'2026-12-06'}")):
                page.evaluate(js+"; renderFilters(); route()"); X=page.evaluate(J,SUP)
                ok(f"{label}: the piles add up, and to the note's own figure",abs(X["check"])<1e-6 and near(X["gap"],X["note"],1e-6),[X["gap"],X["note"],X["check"],X["tot"]])
                if label=="last week": ok("last week is level with its usual: nothing in any pile",near(X["gap"],0) and not (X["more"] or X["extra"] or X["less"] or X["missing"]),X)
                if label=="December so far": ok("December so far is live and measured against the scaled weekly rate",X["live"] and X["usual"]>0,X)
            page.evaluate("RANGE={kind:'week',off:0,from:null,to:null}; renderFilters(); route()"); page.wait_for_selector("#drvlink")
        note=page.locator("#drvlink").locator("xpath=..").inner_text()
        ok(f"[{width}] within 10% the note reads About usual, and still offers the breakdown","About usual" in note and "break it down" in note,note)
        page.locator("#drvlink").click(); page.wait_for_selector("#obmodal")
        box=page.locator("#obmodal .box"); txt=" ".join(box.inner_text().split())
        ok(f"[{width}] the modal: $360 over usual, $21,160 against $20,800, $150 of it price","$360 OVER USUAL — SOUTHERN FOODSERVICE PTY LTD" in txt.upper() and "$21,160" in txt and "usual $20,800" in txt and "Price rises on 1 product account for +$150 of it" in txt,txt[:300])
        walk=[" ".join(r.inner_text().split()) for r in box.locator("table.why tr").all()]
        ok(f"[{width}] four rows and a total: +$650, +$300, −$90, −$500 = +$360",len(walk)==5 and "+$650" in walk[0] and "+$300" in walk[1] and "1 never bought from them before" in walk[1] and "−$90" in walk[2] and "−$500" in walk[3] and "Over usual" in walk[4] and page.locator("#drvtot").inner_text()=="+$360",walk)
        lst=lambda:" ".join(page.locator("#drvlist").inner_text().split())
        ok(f"[{width}] opens on More than usual: bacon 60 against 40, ▲, price ▲ 10%, total +$650","Bacon" in lst() and "▲ more than usual" in lst() and "price ▲ 10%" in lst() and lst().count("+$650")==2 and "1 product — total" in lst(),lst())
        box.locator(".chip",has_text="Not usual").click()
        ok(f"[{width}] Not in the usual weeks: truffle oil, new, +$300","Truffle" in lst() and "NEW" in lst().upper() and "+$300" in lst(),lst())
        box.locator("table.why tr",has_text="Bought less than usual").click()
        ok(f"[{width}] tapping the Less row: milk 70 against 100, −$90","Milk" in lst() and "100" in lst() and "−$90" in lst() and "on" in (box.locator(".chip",has_text="Less").get_attribute("class") or ""),lst())
        box.locator(".chip",has_text="Not bought").click()
        ok(f"[{width}] Not bought this time: eggs, usual 10 CTN, −$500","Eggs" in lst() and "10 CTN" in lst() and lst().endswith("−$500"),lst())
        over=page.evaluate("(()=>{const b=document.querySelector('#obmodal .box');return b.scrollWidth-b.clientWidth})()")
        ok(f"[{width}] the modal does not scroll sideways",over<=0,over)
        if SHOT:
            box.locator(".chip",has_text="More").click(); page.screenshot(path=f"{SHOT}-drivers-{width}.png")
        box.locator(".chip",has_text="Not bought").click()
        page.locator("#drvlist tbody tr.click").first.click(); page.wait_for_selector(".wkc-plot")
        ok(f"[{width}] tapping eggs closes the modal and opens its weeks",page.locator("#obmodal").count()==0 and "Eggs" in page.inner_text("#app"))
        # without the chicken the supplier is 20% over usual: the sentence names bacon, and the link is still there
        page.evaluate("n=>{LINES=LINES.filter(l=>!/Chicken/.test(l.desc)); clearCatalogueCache(); go('rsup::'+encodeURIComponent(n));}",SUP); page.wait_for_selector("#drivers #drvlink")
        note=" ".join(page.locator("#drivers").inner_text().split())
        ok(f"[{width}] 20% over: '$360 over usual … Driving it: Bacon +$650' with the link","$360 over usual" in note and "Driving it: Bacon Rindless 2.5kg +$650." in note and note.endswith("break it down ›"),note)
        page.locator("#drvlink").focus(); page.keyboard.press("Enter"); page.wait_for_selector("#obmodal")
        ok(f"[{width}] Enter on the link opens the same $360",page.locator("#drvtot").inner_text()=="+$360")
        if SHOT and width==390: page.screenshot(path=f"{SHOT}-drivers-over-{width}.png")
        page.evaluate("closeModal()")
        ok(f"[{width}] no page errors",not errs,errs)
        ctx.close()
    b.close()
print(f"\n{PASS} passed, {FAIL} failed"); sys.exit(1 if FAIL else 0)
