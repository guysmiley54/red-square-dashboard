"""The "why" behind the Left to spend / Headroom / Tally tile (v49).

Runs the real page in Chromium against a fake gviz server with a fixture small enough to check by hand,
clock pinned to Sun 6 Dec 2026 09:01 Hobart. Income is a flat $10,000 a day, so a week is $70,000 and 30% of
it is $21,000.

  Every week 5 Oct - 23 Nov (one invoice, Wednesday):          This week (Wed 2 Dec):
    Bacon     40 @ $25    = 1,000                               60 @ $27.50 = 1,650   20 over, and a price rise
    Milk     100 @ $3     =   300                               70 @ $3     =   210   30 under
    Eggs      10 @ $50    =   500                               none                  not bought at all
    Chicken 1900 @ $10    = 19,000                              1900 @ $10  = 19,000  in line
    Delivery fee              20                                Truffle oil 3 @ $100 = 300   new: no baseline
    invoice total         20,820  (29.74% of income)            Delivery fee 20; a $130 supermarket run (no lines)
                                                                spent 21,310 -> $310 over

  Over +550 (20 x 27.50) | under -90 (30 x 3) | not ordered -500 (10 x 50) | prices +100 (40 x 2.50)
  | no baseline +300 | not itemised +130 (150 less the 20 November's rate allows)
  | November itself vs 30% -180 (20,820 - 21,000)  = +310

  Laid out (v55) with the lines bought most weeks as ONE net row (+550 -90 -500 = -40), rows running the
  tile's way first and biggest first (+300, +130, +100), then "Going the other way" (-180, -40), and no total
  on the screen but the tile's own +310 — v53's side totals put $7,611 on a screen about a $3,333 overspend.
"""
import sys, datetime as dt, json
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
FILE=sys.argv[1]; SHOT=sys.argv[2] if len(sys.argv)>2 else None
C="Red Square Cambridge"; L="Luma Kitchen"; G="Red Square Glenorchy"; SUP="Southern Foodservice Pty Ltd"
q=lambda v:'"'+str(v).replace('"','""')+'"'
csv=lambda head,rows:"\n".join(",".join(q(c) for c in r) for r in [head]+rows)
iso=lambda d:d.isoformat()
inv=[]; lines=[]
def invoice(num,d,items,venue=C):
    tot=sum(n*p for _,_,n,_,p in items)
    inv.append([num,iso(d),f"{tot:.2f}",f"{tot:.2f}","0",SUP,venue,"Food","invoice","email",iso(d)+" 09:00:00",""])
    for desc,code,n,unit,p in items: lines.append([num,desc,f"{n*p:.2f}",SUP,venue,code,n,unit,f"{p:.2f}"])
FEE=("Delivery Fee","",1,"ea",20)
for i in range(8):
    d=dt.date(2026,10,7)+dt.timedelta(days=7*i)
    invoice(f"A{i}",d,[("Bacon Rindless 2.5kg","BAC",40,"EACH",25),("Milk Full Cream 2L","MILK",100,"EACH",3),
                      ("Eggs Cage Free 15doz","EGG",10,"CTN",50),("Chicken Thigh Fillet","CHK",1900,"KG",10),FEE])
invoice("NOW",dt.date(2026,12,2),[("Bacon Rindless 2.5kg","BAC",60,"EACH",27.5),("Milk Full Cream 2L","MILK",70,"EACH",3),
                                  ("Chicken Thigh Fillet","CHK",1900,"KG",10),("Truffle Oil 250ml","TRUF",3,"EACH",100),FEE])
invoice("GX",dt.date(2026,12,2),[("Bacon Rindless 2.5kg","BAC",500,"EACH",27.5)],venue=G)   # Glenorchy must never count
TABS={
 "Invoices":csv(["invoice_number","invoice_date","total","subtotal","gst","supplier","venue","category","type","source","scanned","pdf_url"],inv),
 "InvoiceLines":csv(["invoice_number","description","line_total","supplier","venue","item_code","qty","unit","unit_price"],lines),
 "SupplierConfig":csv(["supplier","merge_into","group","active"],[[SUP,"","Food","yes"]]),
 "ProductMerge":csv(["supplier","match","into"],[]),
 "ManualPurchases":csv(["date","shop","venue","amount"],[["03/12/2026","Woolworths",C,"130.00"]]),
 "Sales":csv(["Date","Venue","Sales","Wages"],[[(dt.date(2026,7,20)+dt.timedelta(days=6+7*i)).strftime("%d/%m/%Y"),C,"70000.00","0"] for i in range(2)]),
}
feed=[]
day=dt.date(2026,8,3)
while day<=dt.date(2026,12,5):      # up to Saturday; Sunday 6 Dec is today and still to come
    feed.append([iso(day),C,"8000.00"]); feed.append([iso(day),L,"2000.00"]); feed.append([iso(day),G,"5000"])
    day+=dt.timedelta(days=1)
FEED=csv(["date","venue","sales"],feed)
def serve(url):
    sheet=parse_qs(urlparse(url).query).get("sheet",[""])[0]
    if sheet=="SalesFeed": return FEED
    return TABS.get(sheet,TABS["Invoices"])
PASS=FAIL=0
def ok(name,cond,extra=None):
    global PASS,FAIL
    if cond: PASS+=1; print("  ok   "+name)
    else: FAIL+=1; print("  FAIL "+name+("  ["+json.dumps(extra,default=str)+"]" if extra is not None else ""))
near=lambda a,b,tol=0.01:abs(a-b)<=tol
# what whyGap says for whichever model the page is showing
J="""()=>{const m=WHY_M, G=whyGap(m); const r=x=>({d:x.p.desc,q:x.p.qty,e:x.expect,o:x.over,$:x.dollars,hot:!!x.hot,then:x.then,now:x.now||x.price});
  return {gap:G.gap,spend:G.spend,budget:G.budget,I:G.I,check:G.check,rows:G.rows,over:G.over.map(r),under:G.under.map(r),missing:G.missing.map(r),price:G.price.map(r),
    nobase:G.nobase.map(x=>[x.p.desc,x.dollars]),lumpy:G.lumpy.map(x=>[x.p.desc,x.p.qty,x.dollars,!!x.hot]),lumpNow:G.lumpNow,lumpAllowed:G.lumpAllowed,novPct:G.novPct,basePct:G.basePct,noAllowed:G.noAllowed,nonNow:G.nonNow,nonAllowed:G.nonAllowed,overlap:G.overlap,
    remaining:m.remaining,tally:m.tally,countdown:m.countdown,weeks:G.baseWeeks};}"""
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
        page.wait_for_selector(".summary .tile")
        tile=page.locator(".summary .tile").nth(1)
        t=tile.inner_text()
        ok(f"[{width}] the tile reads Left to spend, −$310, in red, with a 'why' hint","LEFT TO SPEND" in t.upper() and "−$310" in t and "why" in t and "over" in (tile.get_attribute("class") or ""),t)
        W=page.evaluate(J)
        if width==1100:
            print(json.dumps({k:W[k] for k in ("gap","spend","budget","I","check","rows","basePct")},default=str))
            R=W["rows"]
            ok("the week: $21,310 spent against $21,000 — 30% of $70,000 forecast — is $310 over",near(W["spend"],21310) and near(W["budget"],21000) and near(W["I"],70000) and near(W["gap"],310),W)
            ok("...which is what the tile says",near(W["gap"],-W["remaining"]) and W["countdown"])
            ok("bought more: bacon 60 against 40 supported, 20 x $27.50 = +$550, and red",len(W["over"])==1 and "Bacon" in W["over"][0]["d"] and near(W["over"][0]["e"],40) and near(W["over"][0]["$"],550) and W["over"][0]["hot"] and near(R["over"],550),W["over"])
            ok("bought, but less: milk 30 under = −$90",[x["d"][:4] for x in W["under"]]==["Milk"] and near(W["under"][0]["$"],-90) and near(R["under"],-90),W["under"])
            ok("usually bought, not ordered: eggs, 10 supported, −$500 — its own row, not lumped in with 'bought less'",[x["d"][:4] for x in W["missing"]]==["Eggs"] and W["missing"][0]["q"]==0 and near(W["missing"][0]["e"],10) and near(R["missing"],-500),W["missing"])
            ok("chicken, bought exactly to its rate, is in neither list",not any("Chicken" in x["d"] for x in W["over"]+W["under"]+W["missing"]))
            ok("prices: bacon $25 then, $27.50 now, on the 40 supported = +$100",len(W["price"])==1 and near(W["price"][0]["then"],25) and near(W["price"][0]["now"],27.5) and near(R["price"],100),W["price"])
            ok("no baseline: the truffle oil's $300, with nothing like it in November to allow for",W["nobase"]==[["Truffle Oil 250ml",300]] and near(R["nobase"],300) and near(W["noAllowed"],0),W["nobase"])
            ok("not itemised: $150 (delivery fee + supermarket run) less the $20 November's rate allows = +$130",near(W["nonNow"],150) and near(W["nonAllowed"],20) and near(R["other"],130),[W["nonNow"],W["nonAllowed"]])
            ok("November itself against 30%: 29.74% of income, $20,820 against $21,000 = −$180",near(W["basePct"],29.742857,1e-4) and near(R["base"],-180),W["basePct"])
            ok("...and that 29.74% is November's own invoices ÷ income (4 x $20,820 ÷ $280,000), not a sum of rates",near(W["basePct"],W["novPct"],1e-9) and near(W["novPct"],83280/280000*100,1e-9),[W["basePct"],W["novPct"]])
            ok("nothing committed, drafted, expected or caught up",R["committed"]==0 and R["drafted"]==0 and R["expected"]==0 and R["catchup"]==0,R)
            ok("the rows add up to the tile, to the cent",abs(W["check"])<1e-6 and near(sum(R.values()),310,1e-6),W["check"])
            ok("all four baseline weeks used",W["weeks"]==4,W["weeks"])
            ok("Glenorchy's 500 packs never counted",near(W["spend"],21310))
            # the Over list is the Reports list's figures for the same week
            rep=page.evaluate("""()=>{const r=reportRange(), O=overBaseline(r,rangeProducts(r)); return O.rows.map(x=>[x.p.desc,x.expect,x.over,x.dollars,x.hot]);}""")
            ok("the Over list matches Reports' Top 10 over baseline for the week",len(rep)==1 and "Bacon" in rep[0][0] and near(rep[0][1],W["over"][0]["e"]) and near(rep[0][3],W["over"][0]["$"]) and rep[0][4]==W["over"][0]["hot"],rep)
            # an order awaiting its invoice is counted, as dollars, and the rows still add up
            c=page.evaluate("""()=>{LOCAL_ORDERS.push({id:'t1',action:'place',supplier:'Southern Foodservice Pty Ltd',venue:'Red Square Cambridge',date:new Date(2026,11,4),total:500,lines:[]});
               const m=weekModel(), G=whyGap(m); LOCAL_ORDERS.pop(); return [m.committed,G.rows.committed,G.gap,G.check,m.remaining];}""")
            ok("an order awaiting its invoice: +$500 committed, $810 over, rows still add up",near(c[0],500) and near(c[1],500) and near(c[2],810) and abs(c[3])<1e-6 and near(c[2],-c[4]),c)
            # catch-up on: 1-29 Nov ran $3,720 under (290,000 x 30% less four invoices), folded into the envelope
            c=page.evaluate("""()=>{CATCHUP=true; const m=weekModel(), G=whyGap(m); CATCHUP=false; return [m.catchup.tally,G.rows.catchup,G.budget,G.gap,G.check,m.remaining];}""")
            ok("catch-up on: November's $3,720 under widens the envelope, −$3,410, rows still add up",near(c[0],3720) and near(c[1],-3720) and near(c[2],24720) and near(c[3],-3410) and abs(c[4])<1e-6 and near(c[3],-c[5]),c)
            # budget view: the usual orders still to come are part of the projection
            c=page.evaluate("""()=>{BV=true; const m=weekModel(), G=whyGap(m); BV=false; return [!!m.proj,m.expected,G.rows.expected,G.gap,G.check,m.remaining,G.spend,m.projected];}""")
            ok("budget view: explains the projection, and the rows still add up",c[0] and near(c[1],c[2]) and near(c[3],-c[5]) and near(c[6],c[7]) and abs(c[4])<1e-6,c)
        ok(f"[{width}] no page errors on load",not errs,errs)
        if SHOT: page.locator(".summary").screenshot(path=f"{SHOT}-tiles-{width}.png")
        # ---- the modal
        tile.click(); page.wait_for_selector("#obmodal")
        box=page.locator("#obmodal .box"); txt=box.inner_text()
        ok(f"[{width}] tap the tile: 'Why we are $310 over — this week'","WHY WE ARE $310 OVER — THIS WEEK" in txt.upper(),txt[:120])
        flat=" ".join(txt.split())
        ok(f"[{width}] the lead names the biggest piece and the red product, and no figure bigger than the tile's","Biggest piece: products with no baseline, +$300." in flat and "1 product is over by more than its normal swing: $550." in flat and "pushed" not in flat and "$1,080" not in flat,flat[:420])
        ok(f"[{width}] the walk's total is the tile",page.locator("#whytot").inner_text()=="+$310" and "Over for the week" in txt)
        walk=[" ".join(r.inner_text().split()) for r in box.locator("table.why tr").all()]
        ok(f"[{width}] rows running the tile's way first, biggest first: no baseline +$300, not itemised +$130, prices +$100",
           len(walk)==7 and "no baseline" in walk[0] and "+$300" in walk[0] and "+$130" in walk[1] and "Prices" in walk[2] and "+$100" in walk[2],walk[:3])
        ok(f"[{width}] then 'Going the other way': November vs 30% −$180, and the lines bought most weeks as ONE net row, −$40",
           walk[3].upper()=="GOING THE OTHER WAY" and "−$180" in walk[4] and "29.7%" in walk[4] and walk[5].startswith("Lines bought most weeks") and walk[5].endswith("−$40")
           and "net of +$550 over on 1 line, −$90 under on 1, −$500 on 1 not ordered this week so far · 1 beyond its normal swing" in walk[5] and "Over for the week" in walk[6],walk[3:])
        ok(f"[{width}] the only total on the screen is the tile's: no side totals",page.locator("#whypush").count()==0 and page.locator("#whypull").count()==0 and not any("— total" in w for w in walk),walk)
        lst=lambda:page.locator("#whylist").inner_text()
        ok(f"[{width}] being over, it opens on the Over list: bacon +$550, total +$550","Bacon" in lst() and lst().count("+$550")==2 and "1 product over — total" in lst(),lst())
        box.locator(".chip",has_text="Under").click()
        ok(f"[{width}] Under chip: milk 70 bought, 30 under, −$90","Milk" in lst() and "Eggs" not in lst() and "1 product under — total" in lst() and lst().rstrip().endswith("−$90"),lst())
        box.locator(".chip",has_text="Not ordered").click()
        ok(f"[{width}] Not ordered chip: eggs, usually 10 CTN, −$500","Eggs" in lst() and "10 CTN" in " ".join(lst().split()) and "1 line not ordered — total" in lst() and lst().rstrip().endswith("−$500") and "on" in (box.locator(".chip",has_text="Not ordered").get_attribute("class") or ""),lst())
        box.locator("table.why tr",has_text="Lines bought most weeks").click()
        ok(f"[{width}] tapping the net row opens its Over list (the week is over)","on" in (box.locator(".chip",has_text="Over").get_attribute("class") or "") and "Bacon" in lst(),lst())
        box.locator("table.why tr",has_text="Prices against").click()
        ok(f"[{width}] tapping the Prices row lists bacon $25.00 to $27.50, +$100","$25.00" in lst() and "$27.50" in lst() and "+$100" in lst() and "on" in (box.locator(".chip",has_text="Prices").get_attribute("class") or ""),lst())
        box.locator(".chip",has_text="No baseline").click()
        ok(f"[{width}] No baseline chip: truffle oil, $300 spent","Truffle" in lst() and "$300" in lst() and "total spent" in lst(),lst())
        over=page.evaluate("(()=>{const b=document.querySelector('#obmodal .box');return b.scrollWidth-b.clientWidth})()")
        ok(f"[{width}] the modal does not scroll sideways",over<=0,over)
        if SHOT:
            box.locator(".chip",has_text="Over").click(); page.screenshot(path=f"{SHOT}-why-{width}.png")
            box.locator(".chip",has_text="Under").click(); page.screenshot(path=f"{SHOT}-why-under-{width}.png")
        box.locator(".chip",has_text="Over").click()
        page.locator("#whylist tbody tr.click").first.click(); page.wait_for_selector(".wkc-plot")
        ok(f"[{width}] tapping bacon closes the modal and opens its weeks",page.locator("#obmodal").count()==0 and "Bacon" in page.inner_text("#app"))
        # keyboard, and the Order tab's tile (weekModel) opens the same thing
        page.evaluate("go('order')"); page.wait_for_selector(".summary .tile.tap")
        page.locator(".summary .tile.tap").focus(); page.keyboard.press("Enter"); page.wait_for_selector("#obmodal")
        ok(f"[{width}] Enter on the Order tab's tile opens it too","$310 OVER" in page.inner_text("#obmodal .box").upper())
        page.keyboard.press("Escape"); page.evaluate("closeModal()")
        # ---- an under week reads the other way round: catch-up on makes this one $3,410 under
        page.evaluate("go(''); CATCHUP=true; renderFilters(); route()"); page.wait_for_selector(".summary .tile.tap")
        page.locator(".summary .tile.tap").click(); page.wait_for_selector("#obmodal"); u=" ".join(page.inner_text("#obmodal .box").split()); U=u.upper()
        uw=[" ".join(r.inner_text().split()) for r in page.locator("#obmodal table.why tr").all()]
        ok(f"[{width}] an under week reads the same way round: catch-up −$3,720 first, the three adds under 'Going the other way', total −$3,410",
           "WHY THERE IS $3,410 LEFT TO SPEND" in U and "Biggest piece: catch-up, −$3,720." in u and uw[0].startswith("Catch-up") and "−$3,720" in uw[0]
           and uw[3].upper()=="GOING THE OTHER WAY" and "+$300" in uw[4] and page.locator("#whytot").inner_text()=="−$3,410" and "$4,490" not in u,uw)
        ok(f"[{width}] ...and it opens on a saving list (Not ordered or Under), not Over","on" in (page.locator("#obmodal .chip",has_text="Under").get_attribute("class") or ""))
        page.evaluate("closeModal(); CATCHUP=false; renderFilters(); route()")
        # ---- last week IS a baseline week: everything in line, only "November vs 30%" is left
        page.evaluate("go(''); RANGE={kind:'week',off:-1,from:null,to:null}; renderFilters(); route()"); page.wait_for_selector(".summary .tile.tap")
        P=page.evaluate(J); t=page.locator(".summary .tile").nth(1).inner_text()
        ok(f"[{width}] last week (a baseline week): tally +$180 under, nothing over or under, the whole gap is November vs 30%","+$180" in t and near(P["gap"],-180) and not P["over"] and not P["under"] and not P["price"] and near(P["rows"]["base"],-180) and near(P["rows"]["other"],0) and abs(P["check"])<1e-6 and P["overlap"] and not P["countdown"],P)
        page.locator(".summary .tile.tap").click(); page.wait_for_selector("#obmodal"); txt=page.inner_text("#obmodal .box")
        ok(f"[{width}] ...and the modal says so: one thing kept it under, nothing went the other way","WHY THE TALLY IS $180 UNDER — LAST WEEK" in txt.upper() and "Biggest piece: the baseline weeks against 30%, −$180." in " ".join(txt.split()) and "OTHER WAY" not in txt.upper() and "baseline period itself" in txt and page.locator("#whytot").inner_text()=="−$180" and page.locator("#whylist").count()==0,txt[:260])
        page.evaluate("closeModal()")
        # ---- December so far: books, income to date (1-5 Dec = $50,000), everything bought on the 2nd and 3rd
        page.evaluate("setRangeKind('month')"); page.wait_for_function("document.querySelector('.summary').textContent.includes('December')")
        M=page.evaluate(J)
        ok(f"[{width}] December to date: $21,310 against 30% of $50,000 = $6,310 over, rows add up",near(M["I"],50000) and near(M["budget"],15000) and near(M["gap"],6310) and near(M["gap"],-M["tally"]) and abs(M["check"])<1e-6,M)
        bac=[x for x in M["over"] if "Bacon" in x["d"]][0]; chk=[x for x in M["over"] if "Chicken" in x["d"]][0]
        ok(f"[{width}] ...bacon supported 160/280,000 x 50,000 = 28.6, so 31.4 over, and red",near(bac["e"],50000*160/280000) and near(bac["o"],60-50000*160/280000) and bac["hot"],bac)
        ok(f"[{width}] ...chicken's normal week reads $5,429 over five days' income, but is NOT red (Reports' rule)",near(chk["$"],(1900-50000*7600/280000)*10) and not chk["hot"],chk)
        page.locator(".summary .tile.tap").click(); page.wait_for_selector("#obmodal"); txt=page.inner_text("#obmodal .box")
        ok(f"[{width}] ...the modal warns it is measured against income to date","WHY THE TALLY IS $6,310 OVER — DECEMBER 2026" in txt.upper() and "income to date" in txt and "still running" in txt,txt[:160])
        page.evaluate("closeModal()")
        # ---- a line bought only now and then, and tapering: a case of sparkling weekly for three weeks in October,
        #      once in November, once this week. Its long-run rate (6 a week) is twice what November bought (3 a week).
        #      v49-v53 counted it at the long-run rate, which is how a 30.2% November read as "32%".
        page.evaluate("""()=>{ const S='Southern Foodservice Pty Ltd', V='Red Square Cambridge';
          [[2026,9,5],[2026,9,12],[2026,9,19],[2026,10,16],[2026,11,2]].forEach((d,i)=>{ const date=new Date(d[0],d[1],d[2]), num='SP'+i;
            INV.push({venue:V,supplier:S,number:num,date,subtotal:840,gst:0,total:840,freight:0,category:'Food',type:'invoice',src:'',scannedAt:date});
            const l={number:num,supplier:S,venue:V,code:'SPARK',desc:'Sparkling NV 750ml',qty:12,unit:'EACH',price:70,total:840,date,invCategory:'Food',pdf:''};
            l.key=prodKey(l.supplier,l.code,l.desc,l.unit); l.cat='Beverage'; LINES.push(l); });
          clearCatalogueCache(); RANGE={kind:'week',off:0,from:null,to:null}; go(''); renderFilters(); route(); }""")
        page.wait_for_selector(".summary .tile.tap"); S=page.evaluate(J)
        ok(f"[{width}] with the case: November is still November — (4 x 20,820 + 840) ÷ 280,000 = 30.04%, +$30 on this income",near(S["novPct"],84120/280000*100,1e-9) and near(S["basePct"],S["novPct"],1e-9) and near(S["rows"]["base"],30),[S["basePct"],S["novPct"],S["rows"]["base"]])
        ok(f"[{width}] ...the case is one row: $840 spent against November's $210 a week for it = +$630",S["lumpy"]==[["Sparkling NV 750ml",12,840,False]] and near(S["lumpNow"],840) and near(S["lumpAllowed"],210) and near(S["rows"]["lumpy"],630),[S["lumpy"],S["lumpAllowed"]])
        ok(f"[{width}] ...it is in neither Over nor Not ordered, the rest is unchanged, and it all adds up to $1,150 over",not any("Sparkling" in r["d"] for r in S["over"]+S["under"]+S["missing"]) and near(S["rows"]["over"],550) and near(S["rows"]["missing"],-500) and near(S["gap"],1150) and abs(S["check"])<1e-6,S["rows"])
        page.locator(".summary .tile.tap").click(); page.wait_for_selector("#obmodal"); box=page.locator("#obmodal .box"); u=" ".join(box.inner_text().split())
        ok(f"[{width}] the modal: 'Lines bought only now and then +$630', and November 'ran at 30% of income'","Lines bought only now and then" in u and "+$630" in u and "02/11/2026 to 29/11/2026 ran at 30.0% of income" in u and "The baseline weeks against 30%" in u and page.locator("#whytot").inner_text()=="+$1,150",u[:400])
        box.locator(".chip",has_text="Now and then").click(); l=" ".join(page.locator("#whylist").inner_text().split())
        ok(f"[{width}] Now and then chip: sparkling 12 EACH, $840, and what November's share allows","Sparkling NV 750ml" in l and "12 EACH" in l and "$840" in l and "November 2026's share allows $210" in l,l)
        if SHOT: page.screenshot(path=f"{SHOT}-why-lumpy-{width}.png")
        # a week WITHOUT the case is not 241 lines of "not ordered": it is the same one row, the other way
        S2=page.evaluate("""()=>{ closeModal(); const k=LINES.find(l=>/Sparkling/.test(l.desc)).key, cut=new Date(2026,11,1);
          const L0=LINES, I0=INV; LINES=LINES.filter(l=>!(l.key===k&&l.date>=cut)); INV=INV.filter(r=>!(r.number==='SP4'));
          const m=weekModel(), G=whyGap(m); LINES=L0; INV=I0; return {lumpy:G.rows.lumpy,n:G.lumpy.length,missing:G.missing.map(r=>r.p.desc),gap:G.gap,check:G.check,base:G.basePct,nov:G.novPct}; }""")
        ok(f"[{width}] a week without the case: −$210 in the same row, and it is not listed under Not ordered",near(S2["lumpy"],-210) and S2["n"]==0 and S2["missing"]==["Eggs Cage Free 15doz"] and near(S2["gap"],310) and abs(S2["check"])<1e-6 and near(S2["base"],S2["nov"],1e-9),S2)
        # ---- a range with no income has nothing to explain: the tile is not tappable
        page.evaluate("RANGE={kind:'custom',off:0,from:'2026-03-02',to:'2026-03-08'}; renderFilters(); route()")
        page.wait_for_function("document.querySelector('.summary').textContent.includes('02/03/2026')")
        ok(f"[{width}] no income in the range: the tile is not tappable",page.locator(".summary .tile.tap").count()==0)
        ok(f"[{width}] still no page errors",not errs,errs)
        ctx.close()
    b.close()
print(f"\n{PASS} passed, {FAIL} failed"); sys.exit(1 if FAIL else 0)
