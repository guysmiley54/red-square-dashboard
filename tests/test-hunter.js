// Hunter pill (ghq-v33): 🕵️ on track, 🚨 + .hot when the LIVE week is projected over, whatever the view or range.
// node test-hunter.js out.html
const fs=require("fs"), {JSDOM}=require("jsdom");
const file=process.argv[2]; let pass=0, fail=0;
const ok=(c,m)=>{ if(c) pass++; else { fail++; console.log("FAIL: "+m); } };
function boot(today,q){
  return new JSDOM(fs.readFileSync(file,"utf8"),{runScripts:"dangerously",url:"https://x.test/p.html"+(q===undefined?"?budget=1":q),
    beforeParse(w){ w.__OB_NO_AUTOLOAD=true; w.fetch=()=>Promise.reject(new Error("off")); w.alert=()=>{};
      const R=w.Date, F=new R(...today).getTime();
      class D extends R{constructor(...a){ if(a.length) super(...a); else super(F);} static now(){return F;}}
      w.Date=D; }}).window;
}
function setup(w,hist,cur,opts){ opts=opts||{}; const inv=[]; let n=0;
  const add=(sup,d,t)=>{ n++; inv.push(`{venue:"Red Square Glenorchy",supplier:"${sup}",number:"${sup}${n}",date:new Date(${d.getFullYear()},${d.getMonth()},${d.getDate()}),subtotal:${t},gst:0,total:${t},category:"Food",type:"invoice",src:""}`); };
  hist.forEach(([sup,dow,amts])=>amts.forEach((a,i)=>{ if(a!==null) add(sup,new Date(2026,9,5+7*i+dow),a); }));
  (cur||[]).forEach(([sup,dow,a])=>add(sup,new Date(2026,10,2+dow),a));
  const sales=[]; for(let i=-60;i<7;i++){ const d=new Date(2026,10,2+i); sales.push(`{date:new Date(${d.getFullYear()},${d.getMonth()},${d.getDate()}),venue:"Red Square Glenorchy",sales:4700}`); }
  w.eval(`INV=[${inv.join(",")}]; INV_ALL=INV.slice(); LINES=[]; ORDERS=[]; LOCAL_ORDERS=[]; DRAFTS={}; CFG={}; SSET={};
    SALES=[${sales.join(",")}]; SALES_OK=true; CATCHUP=${opts.catchup?"true":"false"};`);
  return w;
}
const TUE=[2026,10,3,16,0,0];
const HIST=[["SFS",2,[2300,2200,2400,2300]],["SFS",4,[2600,2700,2600,2600]],["SFS",0,[700,700,700,700]],
  ["BDD",0,[600,600,600,600]],["BDD",4,[600,600,600,600]],["Manna",5,[450,450,450,450]],["Cellar",1,[900,900,900,900]]];
const OVER=[["SFS",0,1600],["SFS",3,2100],["BDD",0,600],["Fresh",1,1400]];
const pill=w=>w.document.getElementById("bvtoggle");
const go=(w,h)=>w.eval(`location.hash=${JSON.stringify(h||"")}; route()`);

let w=boot(TUE); ok(w.eval("BUILD_ID")===(process.argv[3]||"ghq-v33-1850-preview"),"build stamp");
ok(pill(w).textContent==="Hunter 🕵️"&&!pill(w).classList.contains("hot"),"before data loads: quiet Hunter, no error");
ok(w.eval("hunterHot()")===null,"no data → null");

// over, view ON
setup(w,HIST,OVER); go(w);
const h=w.eval("hunterHot()"), m=w.eval("rangeModel()");
ok(h&&h.over,"fixture over: "+JSON.stringify(h));
ok(Math.abs(h.by+m.remaining)<0.01,`pill matches the headroom tile: ${h.by} vs ${-m.remaining}`);
ok(pill(w).textContent==="Hunter 🚨","over → 🚨");
ok(pill(w).classList.contains("hot")&&pill(w).classList.contains("on"),"over + view on → hot and on");
ok(/projected \$[\d,]+ over 30%/.test(pill(w).title),"tooltip says how much over: "+pill(w).title);
let plain=w.document.getElementById("app").innerHTML.replace(/<[^>]+>/g,"");
ok(/Hunter — why, and what to do/.test(plain),"panel titled Hunter");
ok(!/Crystal Ball/.test(w.document.documentElement.outerHTML.replace(/<!--[\s\S]*?-->/g,"").replace(/\/\*[\s\S]*?\*\//g,"")),"no Crystal Ball left on screen or in strings");

// over, view OFF → still 🚨, not on, panel off, page unchanged
let w2=boot(TUE,"?budget=0"); setup(w2,HIST,OVER); go(w2);
ok(pill(w2).textContent==="Hunter 🚨"&&pill(w2).classList.contains("hot")&&!pill(w2).classList.contains("on"),"view off: siren still shows");
ok(w2.eval("weekCheck(rangeModel())")===null,"view off: no week check panel");
ok(w2.eval("rangeModel().proj")===null,"view off: page's own model untouched (no projection)");

// range on last week → pill still reads the live week
w2.eval("RANGE.off=-1"); go(w2); ok(pill(w2).textContent==="Hunter 🚨","range on last week: pill still reads this week");

// toggling repaints straight away
w2.eval("toggleBV()"); ok(pill(w2).classList.contains("on")&&pill(w2).textContent==="Hunter 🚨","toggle on: stays red, fills");

// under → 🕵️
let w3=boot(TUE); setup(w3,[["BDD",0,[600,600,600,600]],["BDD",4,[600,600,600,600]]],[["BDD",0,600]]); go(w3);
ok(pill(w3).textContent==="Hunter 🕵️"&&!pill(w3).classList.contains("hot"),"under → 🕵️, not red");
ok(/on track for 30% — \$[\d,]+ of headroom/.test(pill(w3).title),"under tooltip: "+pill(w3).title);

// a draft that tips it over turns it red on the next view
w3.eval(`LOCAL_ORDERS=[{supplier:"Big",total:20000,date:new Date(2026,10,3),status:"sent",tag:"glenorchy",lines:[]}]`); go(w3,"help");
ok(pill(w3).textContent==="Hunter 🚨","big order placed → red on the next view ("+w3.eval("JSON.stringify(hunterHot())")+")");
let hp=w3.document.getElementById("app").innerHTML.replace(/<[^>]+>/g,"");
ok(/Hunter 🚨, in red, means the week is projected over/.test(hp),"help page explains both tones");

// new supplier with no history: budget view itself renders (was a crash before v33)
let w6=boot(TUE); setup(w6,[["BDD",0,[600,600,600,600]]],[["BDD",0,600]]);
w6.eval(`DRAFTS={x:{supplier:"Brand New Co",tag:"glenorchy",qty:{},note:""}}; LOCAL_ORDERS=[{supplier:"Brand New Co",total:300,date:new Date(2026,10,3),status:"sent",tag:"glenorchy",lines:[]}]`);
let err=null; try{ go(w6); }catch(e){ err=e; }
ok(!err&&/id="weekcheck"/.test(w6.document.getElementById("app").innerHTML),"order to a brand-new supplier: page and panel render "+(err||""));

// a throw inside the model → quiet, page keeps working
let w4=boot(TUE); setup(w4,HIST,OVER); w4.eval("const _p=periodModel; periodModel=()=>{throw new Error('x')}");
ok(w4.eval("hunterHot()")===null&&(w4.eval("paintBV()"),pill(w4).textContent==="Hunter 🕵️"),"model error → quiet Hunter");

// speed: a route with the extra model on ~13 weeks of data
let w5=boot(TUE); setup(w5,HIST,OVER); const t0=Date.now(); for(let i=0;i<20;i++) w5.eval("paintBV()"); console.log("paintBV avg ms:",(Date.now()-t0)/20);
console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
