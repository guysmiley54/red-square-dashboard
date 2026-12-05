"""Runs the real page in Chromium against a fake gviz server carrying the bacon deliveries and the
weekly income read off the live page on 6 Dec 2026, with the clock pinned to that morning."""
import sys, datetime as dt, json, re
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
FILE=sys.argv[1]; SHOT=sys.argv[2] if len(sys.argv)>2 else None
C="Red Square Cambridge"; L="Luma Kitchen"; G="Red Square Glenorchy"; SUP="Southern Foodservice Pty Ltd"
deliv="""04/12/2026 30|02/12/2026 24|30/11/2026 8|27/11/2026 12|25/11/2026 16|23/11/2026 12|20/11/2026 10|18/11/2026 24|16/11/2026 12|13/11/2026 12|11/11/2026 24|09/11/2026 6|06/11/2026 18|04/11/2026 18|30/10/2026 16|28/10/2026 24|23/10/2026 20|21/10/2026 18|16/10/2026 28|13/10/2026 16|09/10/2026 24|07/10/2026 24|02/10/2026 20|30/09/2026 16|24/09/2026 24|18/09/2026 18|16/09/2026 20|14/09/2026 12|10/09/2026 20|08/09/2026 20|03/09/2026 16|01/09/2026 30|30/08/2026 8|27/08/2026 18|26/08/2026 30|21/08/2026 18|19/08/2026 24|14/08/2026 20|12/08/2026 18|07/08/2026 32|04/08/2026 12|31/07/2026 12|29/07/2026 24|28/07/2026 12|24/07/2026 12|22/07/2026 24|17/07/2026 8|15/07/2026 36|10/07/2026 20|08/07/2026 24|03/07/2026 16|01/07/2026 20|29/06/2026 8|26/06/2026 12|24/06/2026 18|17/06/2026 24|12/06/2026 20|10/06/2026 24|05/06/2026 16|03/06/2026 18"""
deliv=[(dt.datetime.strptime(a,"%d/%m/%Y").date(),int(b)) for a,b in (x.split() for x in deliv.split("|"))]
weekly={"2026-04-13":79343,"2026-04-20":91243,"2026-04-27":82787,"2026-05-04":85122,"2026-05-11":75549,"2026-05-18":79474,"2026-05-25":79524,"2026-06-01":81674,"2026-06-08":82431,"2026-06-15":77007,"2026-06-22":77748,"2026-06-29":79129,"2026-07-06":82682,"2026-07-13":82429,"2026-07-20":83487,"2026-07-27":81636,"2026-08-03":77808,"2026-08-10":77790,"2026-08-17":78903,"2026-08-24":81771,"2026-08-31":90532,"2026-09-07":71593,"2026-09-14":76843,"2026-09-21":75999,"2026-09-28":77727,"2026-10-05":87070,"2026-10-12":86680,"2026-10-19":76579,"2026-10-26":77392,"2026-11-02":77620,"2026-11-09":82535,"2026-11-16":84866,"2026-11-23":88099}
q=lambda v:'"'+str(v).replace('"','""')+'"'
csv=lambda head,rows:"\n".join(",".join(q(c) for c in r) for r in [head]+rows)
iso=lambda d:d.isoformat()
inv=[]; lines=[]
for i,(d,n) in enumerate(deliv):
    num=f"56{i:05d}"
    inv.append([num,iso(d),f"{n*27+50:.2f}",f"{n*27+50:.2f}","0",SUP,C,"Food","invoice","email",iso(d)+" 09:00:00","https://drive.google.com/file/d/x"+num])
    pr=15 if d==dt.date(2026,10,16) else 27
    lines.append([num,"Bacon Rindless Middle 2.5kg",f"{n*pr:.2f}",SUP,C,"BACONRIND",n,"EACH",f"{pr:.2f}"])
    lines.append([num,"Delivery Fee","50.00",SUP,C,"",1,"ea","50.00"])
# a product bought three times only: no usual rate yet
for i,d in enumerate([dt.date(2026,11,25),dt.date(2026,12,1),dt.date(2026,12,3)]):
    inv.append([f"N{i}",iso(d),"100","100","0",SUP,C,"Food","invoice","email",iso(d)+" 09:00:00",""])
    lines.append([f"N{i}","New Hash Brown 1kg","100",SUP,C,"HB1",5,"ctn","20.00"])
# a product bought monthly: once in November, so November can't set its rate
for i,d in enumerate([dt.date(2026,6,10),dt.date(2026,7,8),dt.date(2026,8,5),dt.date(2026,9,2),dt.date(2026,9,30),dt.date(2026,10,28),dt.date(2026,11,25)]):
    inv.append([f"O{i}",iso(d),"180","180","0",SUP,C,"Food","invoice","email",iso(d)+" 09:00:00",""])
    lines.append([f"O{i}","Olive Oil Drum 20L","180",SUP,C,"OIL20",2,"EACH","90.00"])
# a lumpy line: a case of 12 every couple of months, one of them in November, one this week
for i,d in enumerate([dt.date(2026,6,15),dt.date(2026,8,10),dt.date(2026,10,5),dt.date(2026,11,16),dt.date(2026,12,2)]):
    inv.append([f"W{i}",iso(d),"840","840","0",SUP,C,"Food","invoice","email",iso(d)+" 09:00:00",""])
    lines.append([f"W{i}","Sparkling NV 750ml","840",SUP,C,"SPARK",12,"EACH","70.00"])
# the same pattern but NONE in November: no baseline, so never on the list
for i,d in enumerate([dt.date(2026,6,15),dt.date(2026,8,17),dt.date(2026,10,19),dt.date(2026,12,2)]):
    inv.append([f"R{i}",iso(d),"600","600","0",SUP,C,"Food","invoice","email",iso(d)+" 09:00:00",""])
    lines.append([f"R{i}","Rose 750ml","600",SUP,C,"ROSE",12,"EACH","50.00"])
# the line Adrian pointed at: bought once in October, nothing in November, again this week
for i,(d,n) in enumerate([(dt.date(2026,10,19),6.04),(dt.date(2026,12,2),9.68)]):
    inv.append([f"K{i}",iso(d),f"{n*13.95:.2f}",f"{n*13.95:.2f}","0",SUP,C,"Food","invoice","email",iso(d)+" 09:00:00",""])
    lines.append([f"K{i}","Chicken Breast S/Off",f"{n*13.95:.2f}",SUP,C,"CBSFL",n,"KG","13.95"])
# Glenorchy must never count
inv.append(["GX",iso(dt.date(2026,12,2)),"2700","2700","0",SUP,G,"Food","invoice","email","2026-12-02 09:00:00",""])
lines.append(["GX","Bacon Rindless Middle 2.5kg","2700",SUP,G,"BACONRIND",100,"EACH","27.00"])
TABS={
 "Invoices":csv(["invoice_number","invoice_date","total","subtotal","gst","supplier","venue","category","type","source","scanned","pdf_url"],inv),
 "InvoiceLines":csv(["invoice_number","description","line_total","supplier","venue","item_code","qty","unit","unit_price"],lines),
 "SupplierConfig":csv(["supplier","merge_into","group","active"],[[SUP,"","Food","yes"]]),
 "ProductMerge":csv(["supplier","match","into"],[]),
 "ManualPurchases":csv(["date","shop","venue","amount"],[]),
 "Sales":csv(["Date","Venue","Sales","Wages"],[[(dt.date.fromisoformat(k)+dt.timedelta(days=6)).strftime("%d/%m/%Y"),C,f"{v:.2f}","0"] for k,v in weekly.items() if k<"2026-08-03"]),
}
feed=[]
for k,v in weekly.items():
    if k<"2026-08-03": continue
    for d in range(7):
        day=dt.date.fromisoformat(k)+dt.timedelta(days=d)
        feed.append([iso(day),C,f"{v*0.8/7:.2f}"]); feed.append([iso(day),L,f"{v*0.2/7:.2f}"]); feed.append([iso(day),G,"5000"])
for d in range(6):   # this week, Mon-Sat: 70,193 so far, Sunday still to come
    day=dt.date(2026,11,30)+dt.timedelta(days=d); feed.append([iso(day),C,f"{70193/6:.2f}"])
FEED=csv(["date","venue","sales"],feed)
def serve(url):
    u=urlparse(url); qs=parse_qs(u.query); sheet=qs.get("sheet",[""])[0]
    if sheet=="SalesFeed": return FEED
    return TABS.get(sheet,TABS["Invoices"])   # the gviz trap: unknown tab answers with the first sheet
PASS=FAIL=0
def ok(name,cond,extra=None):
    global PASS,FAIL
    if cond: PASS+=1; print("  ok   "+name)
    else: FAIL+=1; print("  FAIL "+name+("  ["+json.dumps(extra,default=str)+"]" if extra is not None else ""))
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
        page.evaluate("k=>go('rprod::'+encodeURIComponent(k))",key); page.wait_for_selector(".wkc-plot")
        W=page.evaluate("""k=>{const W=weeklyUsage(k);return {n:W.weeks.length,rate:W.rate*1e4,sd:W.sd,base:[fmtISO(W.base.from),fmtISO(W.base.to),W.base.n],mode:W.base.mode,
           live:{qty:W.live.qty,income:W.live.income,soFar:W.live.soFar,expect:W.live.expect,hot:W.live.hot,diff:W.live.diff},
           rec:{qty:W.rec.qty,n:W.rec.n,diff:W.rec.diff,status:W.rec.status,rate:W.rec.rate*1e4,inBase:W.rec.inBase},
           wk:W.weeks.map(o=>[o.key,o.qty,Math.round(o.income),o.hot,o.buys.length]), hot:W.weeks.filter(o=>o.hot).map(o=>o.key)}}""",key)
        if width==1100:
            print(json.dumps({k:v for k,v in W.items() if k!="wk"},default=str))
            want={"2026-11-30":62,"2026-11-23":40,"2026-11-16":46,"2026-11-09":42,"2026-11-02":36,"2026-08-24":56,"2026-06-01":34,"2026-09-21":24}
            got={r[0]:r[1] for r in W["wk"]}
            ok("weekly totals match the hand count from the live page",all(got.get(k)==v for k,v in want.items()),{k:got.get(k) for k in want})
            ok("27 weeks, first purchase to this week",W["n"]==27,W["n"])
            ok("Glenorchy's 100 packs never counted",got["2026-11-30"]==62)
            ok("delivery fee lines never counted",all(r[4]<=3 for r in W["wk"]))
            ok("baseline rate is November's 164 packs / $333,120 = 4.92 per $10k",abs(W["rate"]-4.923)<0.005,W["rate"])
            ok("baseline is the four weeks 2-29 Nov",W["base"]==["2026-11-02","2026-11-29",4] and W["mode"]=="period",[W["base"],W["mode"]])
            ok("swing still comes from the long history (about 6.6 packs, not November's 4 weeks)",6<W["sd"]<7.2,W["sd"])
            ok("today the last 4 weeks ARE the baseline, and say so",W["rec"]["inBase"]==4 and abs(W["rec"]["diff"])<1e-9,W["rec"])
            ok("last 4 full weeks are 2-29 Nov: 164 packs",W["rec"]["qty"]==164 and W["rec"]["n"]==4,W["rec"])
            ok("last 4 weeks read as in line",W["rec"]["status"]=="ok",W["rec"])
            ok("this week: 62 so far, income so far 70,193",W["live"]["qty"]==62 and abs(W["live"]["soFar"]-70193)<1,W["live"])
            ok("this week's income is a forecast above what is banked",W["live"]["income"]>W["live"]["soFar"]+5000,W["live"])
            ok("only the 56-pack week in August and this week are marked well over",W["hot"]==["2026-08-24","2026-11-30"],W["hot"])
            # the baseline must not move however long the overbuying goes on: a week later, with every
            # delivery since 30 Nov doubled, the rate is still November's and the last 4 weeks read hot
            r2=page.evaluate("""k=>{const later=new Date(2026,11,13,9,0);
               const add=LINES.filter(l=>l.key===k&&+l.date>=+new Date(2026,10,30)).map(l=>Object.assign({},l));
               const A=weeklyUsage(k,later); LINES.push(...add); const W=weeklyUsage(k,later); LINES.length-=add.length;
               return [A.rate,W.rate,W.rec.status,W.rec.qty,W.rec.inBase,fmtISO(W.base.from),fmtISO(W.base.to),A.rec.qty];}""",key)
            ok("a week on, doubling everything since 30 Nov leaves the baseline rate unchanged",abs(r2[0]-r2[1])<1e-12 and abs(r2[0]*1e4-4.923)<0.005,r2)
            ok("...the baseline is still 2-29 Nov",r2[5:7]==["2026-11-02","2026-11-29"],r2)
            ok("...the last 4 weeks (9 Nov-6 Dec) read well ahead of income, 3 of them baseline weeks",r2[2]=="hot" and r2[3]==r2[7]+62 and r2[4]==3,r2)
            # a year of overbuying later it has still not moved (v44's rule would have absorbed it)
            r3=page.evaluate("""k=>{const src=LINES.filter(l=>l.key===k&&+l.date>=+new Date(2026,10,2)&&+l.date<+new Date(2026,10,30));
               const add=[]; for(let w=4;w<56;w+=4) src.forEach(l=>{ for(let x=0;x<3;x++) add.push(Object.assign({},l,{date:addD(l.date,w*7)})); });
               LINES.push(...add); const W=weeklyUsage(k,new Date(2027,11,5,9,0)); LINES.length-=add.length; return [W.rate*1e4,W.base.mode,W.weeks.length];}""",key)
            ok("a year of tripled buying later the baseline rate is still 4.92",abs(r3[0]-4.923)<0.005 and r3[1]=="period" and r3[2]>70,r3)
        ok(f"[{width}] no page errors",not errs,errs)
        ok(f"[{width}] one bar per week shown",page.locator(".wkc-plot .c").count()==min(26,W["n"]))
        ok(f"[{width}] weekly table has a row for every week",page.locator("table tbody tr.click").count()==W["n"])
        txt=page.inner_text("#app")
        ok(f"[{width}] this week reads in packs and dollars over","EACH over" in txt and "about $5" in txt,txt[txt.upper().find("THIS WEEK SO FAR"):][:200])
        ok(f"[{width}] last 4 weeks says it is the baseline, not a pass","These 4 weeks are the baseline, so they match it by definition" in txt and "within its normal swing" not in txt)
        ok(f"[{width}] progress bar and verdict bar drawn",page.locator(".pbar").count()==1 and page.locator(".ubar").count()==1)
        pm=page.evaluate("k=>weeklyUsage(k).weeks.filter(o=>o.pMove!=null).map(o=>[o.key,o.pIn,o.pOut])",key)
        ok(f"[{width}] the $15 delivery marks a fall in w/c 12 Oct and a rise in w/c 19 Oct",pm==[["2026-10-12",27,15],["2026-10-19",15,27]],pm)
        ok(f"[{width}] one ▼ and one ▲ under the chart",page.locator(".wkc-p b.down").count()==1 and page.locator(".wkc-p b.up").count()==1)
        ok(f"[{width}] the rise is marked in the table's Avg price column",page.locator("table tbody td .up",has_text="▲").count()==1)
        ok(f"[{width}] tiles: this week, last 4, baseline","THIS WEEK SO FAR" in txt.upper() and "LAST 4 FULL WEEKS" in txt.upper() and "BASELINE — NOVEMBER 2026" in txt.upper() and "USUAL" not in txt.upper())
        ok(f"[{width}] nothing on the page says locked","LOCK" not in txt.upper())
        ok(f"[{width}] readout names the latest week","Week of 30/11/2026" in page.inner_text("#wkread"),page.inner_text("#wkread"))
        over=page.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")
        ok(f"[{width}] no sideways scroll",over<=0,over)
        if SHOT: page.screenshot(path=f"{SHOT}-{width}.png",full_page=True)
        # open a week
        page.locator("table tbody tr.click").nth(0).click(); page.wait_for_selector("tr.wkopen")
        o=page.inner_text("tr.wkopen")
        ok(f"[{width}] opening this week lists its 3 deliveries with invoice links","04/12/2026" in o and "30/11/2026" in o and page.locator("tr.wkopen a").count()==3,o)
        # by delivery is the old page, untouched
        page.get_by_text("By delivery",exact=True).click(); page.wait_for_selector("svg.spark")
        t2=page.inner_text("#app")
        ok(f"[{width}] By delivery shows the old tiles and table","BOUGHT — LAST 90 DAYS" in t2.upper() and page.locator(".wkc-plot").count()==0)
        ok(f"[{width}] the choice is remembered",page.evaluate("localStorage.getItem('cc_ph_view')")=="delivery")
        if SHOT and width==1100: page.screenshot(path=f"{SHOT}-delivery.png",full_page=True)
        page.get_by_text("By week",exact=True).click(); page.wait_for_selector(".wkc-plot")
        # a monthly product: one delivery in November, so its rate is its whole history up to the end of November
        k3=page.evaluate("LINES.find(l=>/Olive/.test(l.desc)).key")
        page.evaluate("k=>go('rprod::'+encodeURIComponent(k))",k3); page.wait_for_selector(".wkc-plot")
        O=page.evaluate("k=>{const W=weeklyUsage(k);return [W.base.mode,fmtISO(W.base.from),fmtISO(W.base.to),W.base.n,W.rate*1e4,W.rec.inBase]}",k3)
        ok(f"[{width}] monthly product falls back to its history up to 29 Nov (25 weeks)",O[:4]==["before","2026-06-08","2026-11-29",25] and O[5]==0,O)
        t3=page.inner_text("#app")
        ok(f"[{width}] ...and the tile says why","BASELINE RATE" in t3.upper() and "Bought too rarely in November 2026" in t3 and "by definition" not in t3,t3[t3.upper().find("BASELINE RATE"):][:200])
        if SHOT and width==1100: page.screenshot(path=f"{SHOT}-monthly.png",full_page=True)
        # not bought in November: the page says there is no baseline and why
        page.evaluate("k=>go('rprod::'+encodeURIComponent(k))",page.evaluate("LINES.find(l=>/Rose/.test(l.desc)).key")); page.wait_for_selector(".wkc-plot")
        t4=page.inner_text("#app")
        ok(f"[{width}] rose's page says nothing was bought in November and falls back to Usual rate","Nothing was bought in November 2026, so it has no baseline" in t4 and "USUAL RATE" in t4.upper() and "BASELINE RATE" not in t4.upper() and page.locator(".wkc-plot .c.hot").count()==0)
        page.evaluate("k=>go('rprod::'+encodeURIComponent(k))",page.evaluate("LINES.find(l=>/Chicken/.test(l.desc)).key")); page.wait_for_selector(".wkc-plot")
        t5=page.inner_text("#app")
        ok(f"[{width}] chicken's page: no baseline, no line, nothing red","Nothing was bought in November 2026, so it has no baseline" in t5 and page.locator(".wkc-plot polyline").count()==0 and page.locator(".wkc-plot .c.hot").count()==0 and page.locator(".up",has_text="over").count()==0)
        if SHOT and width==1100: page.screenshot(path=f"{SHOT}-chicken.png",full_page=True)
        # a product with three purchases: no usual rate, no line, no flags, no crash
        k2=page.evaluate("LINES.find(l=>/Hash/.test(l.desc)).key")
        page.evaluate("k=>go('rprod::'+encodeURIComponent(k))",k2); page.wait_for_selector(".wkc-plot")
        ok(f"[{width}] new product: says it needs more history, draws no line, flags nothing",
           "Needs 6 full weeks" in page.inner_text("#app") and "USUAL RATE" in page.inner_text("#app").upper() and page.locator(".wkc-plot polyline").count()==0 and page.locator(".wkc-plot .c.hot").count()==0)
        if SHOT and width==1100: page.screenshot(path=f"{SHOT}-new.png",full_page=True)
        # ---- Reports: Top 10 over baseline (v46)
        page.evaluate("go('reports')"); page.wait_for_function("document.getElementById('app').innerText.toUpperCase().includes('TOP 10 OVER BASELINE')")
        J="""()=>{const r=reportRange(), O=overBaseline(r,rangeProducts(r));
           return {income:O.I.income,live:O.I.live,days:O.I.days,missing:O.I.missing,noBase:O.noBase,hot:O.hot.length,
             rows:O.rows.map(x=>[x.p.desc,x.p.qty,x.expect,x.over,x.dollars,x.hot,x.mode])}}"""
        R=page.evaluate(J)
        Wb=page.evaluate("k=>{const W=weeklyUsage(k);return [W.live.qty,W.live.expect,W.live.income,W.live.hot]}",key)
        ok(f"[{width}] this week: bacon is the one red product, and it is listed first",len(R["rows"])==2 and "Bacon" in R["rows"][0][0] and R["rows"][0][5] and R["hot"]==1,R)
        ok(f"[{width}] a case of wine is over (12 against about 2) and worth more dollars than bacon, but not red and listed after",
           "Sparkling" in R["rows"][1][0] and R["rows"][1][3]>9 and R["rows"][1][4]>R["rows"][0][4] and not R["rows"][1][5] and R["rows"][1][6]=="before",R["rows"])
        kw=page.evaluate("LINES.find(l=>/Sparkling/.test(l.desc)).key")
        ok(f"[{width}] ...and its weeks are not red on the product page either",page.evaluate("k=>weeklyUsage(k).weeks.filter(o=>o.hot).length",kw)==0)
        two=page.evaluate("""k=>{const l=LINES.find(l=>l.key===k&&+l.date>=+new Date(2026,10,30)); LINES.push(Object.assign({},l));
           const r=reportRange(), O=overBaseline(r,rangeProducts(r)), x=O.rows.find(x=>x.p.key===k), live=weeklyUsage(k).live.hot; LINES.length-=1; WK_BL={sig:"",m:{}};
           return [x.p.qty,x.hot,live,O.rows[0].p.key===k]}""",kw)
        ok(f"[{width}] two cases in one week is more than it has ever been bought: red, on both pages, and top of the list",two==[24,True,True,True],two)
        ok(f"[{width}] ...with the product page's own figures (62 bought, 40.3 supported, 21.7 over, $587)",
           R["rows"][0][1]==Wb[0] and abs(R["rows"][0][2]-Wb[1])<1e-6 and abs(R["income"]-Wb[2])<1e-6 and abs(R["rows"][0][4]-21.733*27)<1,[R,Wb])
        ok(f"[{width}] the new product and the two not bought in November have no baseline: left out, and counted",R["noBase"]==3 and not any(re.search("Hash|Rose|Chicken",x[0]) for x in R["rows"]),R)
        kc=page.evaluate("LINES.find(l=>/Chicken/.test(l.desc)).key"); kr=page.evaluate("LINES.find(l=>/Rose/.test(l.desc)).key")
        C2=page.evaluate("k=>{const W=weeklyUsage(k);return [W.rate,W.skipped,W.weeks.filter(o=>o.hot).length,W.base&&W.base.mode]}",kc)
        ok(f"[{width}] chicken (Oct and Dec only): no rate at all, nothing red, marked as skipped",C2[0] is None and C2[1] is True and C2[2]==0,C2)
        R2=page.evaluate("k=>{const W=weeklyUsage(k);return [W.rate>0,W.skipped,W.weeks.filter(o=>o.hot).length,W.base.mode,fmtISO(W.base.to)]}",kr)
        ok(f"[{width}] rose (cases, none in November): back on the running usual, and a case is still not red",R2==[True,True,0,"rolling","2026-11-01"],R2)
        tr=page.inner_text("#app")
        card=tr[tr.upper().find("TOP 10 OVER BASELINE"):]
        ok(f"[{width}] card says 1 product beyond its swing, worth $587, 2 over in all","1 product is over by more than its normal swing" in card and "$587" in card and "2 over in all" in card,card[:300])
        ok(f"[{width}] card says what was left out and that this week is a forecast","3 products bought in the range have no baseline (new, or not bought in November 2026) and are left out" in card and "this week at its forecast" in card,card[-700:])
        # sortable headings (v48): default is red first; "$ over" is the money view; "red first" puts it back
        oc=page.locator(".card",has_text="Top 10 over baseline")
        first=lambda: oc.locator("tbody tr.click td").first.inner_text()
        ok(f"[{width}] default order: bacon (red) above the wine case","Bacon" in first(),first())
        oc.locator("th",has_text="$ over").click()
        ok(f"[{width}] tap $ over: biggest dollars first, so the wine case leads, and the heading shows ▼","Sparkling" in first() and "▼" in oc.locator("th.act").inner_text(),first())
        oc.locator("th",has_text="$ over").click()
        ok(f"[{width}] tap again: smallest first","Bacon" in first() and "▲" in oc.locator("th.act").inner_text(),first())
        oc.locator("th",has_text="Product").click()
        ok(f"[{width}] tap Product: alphabetical","Bacon" in first() and "PRODUCT" in oc.locator("th.act").inner_text().upper(),first())
        oc.locator("th",has_text="$ over").click(); oc.get_by_text("red first",exact=True).click()
        ok(f"[{width}] red first chip restores the default","Bacon" in first() and oc.locator("th.act").count()==0,first())
        many=page.evaluate("""()=>{const r=reportRange(), pr=rangeProducts(r), b=pr.find(p=>/Bacon/.test(p.desc)), real=overBaseline;
           overBaseline=(R,P,n)=>{const O=real(R,P,n), x=O.rows.find(q=>q.p.key===b.key); O.rows=Array.from({length:14},(_,i)=>Object.assign({},x,{dollars:x.dollars-i})); return O;};
           route(); const c=[...document.querySelectorAll('.card')].find(e=>/Top 10 over baseline/i.test(e.innerText)); const n10=c.querySelectorAll('tbody tr.click').length, chip=/all 14/i.test(c.innerText);
           toggleOverAll(); const c2=[...document.querySelectorAll('.card')].find(e=>/Top 10 over baseline/i.test(e.innerText)); const n14=c2.querySelectorAll('tbody tr.click').length;
           toggleOverAll(); overBaseline=real; route(); return [n10,chip,n14];}""")
        ok(f"[{width}] with 14 over: ten shown, an 'all 14' chip, and all 14 when tapped",many==[10,True,14],many)
        over=page.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")
        ok(f"[{width}] Reports: no sideways scroll",over<=0,over)
        if SHOT: page.screenshot(path=f"{SHOT}-reports-{width}.png",full_page=True)
        # December so far: 1-6 Dec only, so Monday 30 Nov's 8 packs are not in it
        page.evaluate("setRangeKind('month')"); page.wait_for_function("document.getElementById('app').innerText.toUpperCase().includes('TOP 10 OVER BASELINE')")
        M=page.evaluate(J)
        ok(f"[{width}] December so far: bacon 54 bought over 6 days, income stops at this Sunday","Bacon" in M["rows"][0][0] and M["rows"][0][1]==54 and M["days"]==6 and M["live"] and 60000<M["income"]<80000,M)
        ok(f"[{width}] ...over by 54 less what that income supports",abs(M["rows"][0][3]-(54-M["income"]*4.923152e-4))<0.01 and 12<M["rows"][0][3]<26,M)
        # the baseline month itself: bacon matches by definition, so it must not be listed; the note says why
        page.evaluate("RANGE={kind:'custom',off:0,from:'2026-11-02',to:'2026-11-29'}; renderFilters(); route()")
        page.wait_for_function("document.getElementById('app').innerText.includes('baseline period itself')")
        N=page.evaluate(J)
        ok(f"[{width}] November itself: bacon is not over its own baseline, nothing is red",not any("Bacon" in x[0] for x in N["rows"]) and N["hot"]==0 and not N["live"] and abs(N["income"]-333120)<1,N)
        # a past week: w/c 24 Aug was the 56-pack week the product page marks red
        page.evaluate("RANGE={kind:'custom',off:0,from:'2026-08-24',to:'2026-08-30'}; renderFilters(); route()")
        page.wait_for_function("document.getElementById('app').innerText.includes('24/08/2026')")
        A=page.evaluate(J)
        ok(f"[{width}] w/c 24 Aug: bacon 56 against 40.3, red — same as the product page",len(A["rows"])>=1 and "Bacon" in A["rows"][0][0] and A["rows"][0][1]==56 and A["rows"][0][5] and abs(A["rows"][0][3]-(56-81771*4.923152e-4))<0.01,A)
        # a range with no income at all cannot be judged
        page.evaluate("RANGE={kind:'custom',off:0,from:'2026-03-02',to:'2026-03-08'}; renderFilters(); route()")
        page.wait_for_function("document.getElementById('app').innerText.includes('nothing to measure buying against')")
        ok(f"[{width}] a range with no income says so instead of listing",True)
        # tapping a row opens the product
        page.evaluate("setRangeKind('week')"); page.wait_for_selector("text=Top 10 over baseline")
        page.locator(".card",has_text="Top 10 over baseline").locator("tbody tr.click").first.click(); page.wait_for_selector(".wkc-plot")
        ok(f"[{width}] tapping the row opens bacon's weeks","Bacon" in page.inner_text("#app") and "THIS WEEK SO FAR" in page.inner_text("#app").upper())
        ok(f"[{width}] still no page errors",not errs,errs)
        ctx.close()
    b.close()
print(f"\n{PASS} passed, {FAIL} failed"); sys.exit(1 if FAIL else 0)
