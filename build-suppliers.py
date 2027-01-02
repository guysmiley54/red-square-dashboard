#!/usr/bin/env python3
"""suppliers.html = supplier-explorer.html with its data source swapped from the public Sheets to
Supabase behind the owner's sign-in. Run from the repo root after any change to supplier-explorer.html,
while both pages exist:   python3 build-suppliers.py db-DDHHMM
Every swap must match exactly once, so a change to the original that moves one fails here, loudly."""
import re, sys
build = sys.argv[1] if len(sys.argv) > 1 else sys.exit("give a build id, e.g. db-021530")
s = open("supplier-explorer.html", encoding="utf-8").read()
sales = open("sales.html", encoding="utf-8").read()
pick = lambda pat: re.search(pat, sales).group(1)          # one copy of the connection details, from sales.html
DB = pick(r'(const DB = \{[^;]+\};[^\n]*)'); LIB = pick(r'(const LIB = "[^"]+";)'); HASH = pick(r'(const LIB_HASH = "[^"]+";)')
IDLE = pick(r'(const SHARED_IDLE_MIN *= *\d+;)')
VIEW = pick(r'(/\* View as: [\s\S]*?:undefined; \})')   # the owner's "view as", same code as sales.html

def swap(old, new, count=1):
    global s
    n = s.count(old)
    if n != count: sys.exit("expected %d, found %d: %s" % (count, n, old[:70]))
    s = s.replace(old, new)

BAD = '''if(!res.ok||/^\\s*</.test(txt)||/"status"\\s*:\\s*"error"/.test(txt)) throw new Error('''
swap('''  @media print {''', '''  .signin{max-width:340px;margin:40px auto}
  .signin label{display:block;margin-bottom:12px;font-size:13px;color:var(--dim)}
  .signin input:not([type=checkbox]){display:block;width:100%;margin-top:4px;padding:10px;font:16px inherit;border:1px solid var(--line);border-radius:8px}
  .signin button{width:100%;padding:11px;font:600 15px inherit;border:0;border-radius:8px;background:var(--ink);color:#fff}
  body.out header button, body.out header .hbtn, body.out #filters, body.out #crumb{display:none}
  @media print {''')
swap('''<h1>Supplier Explorer</h1>''', '''<h1>Supplier Explorer <span style="font-size:11px;font-weight:600;background:#1a7f37;color:#fff;border-radius:4px;padding:2px 6px;vertical-align:middle">NEW</span></h1>''')
swap('''<a class="hbtn" id="aibtn" onclick="analyseScreen()" style="cursor:pointer">✨ Analyse</a>''',
     '''<a class="hbtn" id="aibtn" onclick="analyseScreen()" style="cursor:pointer">✨ Analyse</a>
  <button onclick="signOut()">sign out</button>''')
swap(re.search(r'const BUILD_ID = "[^"]+";', s).group(0), 'const BUILD_ID = "%s";' % build)
swap('<title>Supplier Explorer</title>', '<title>Supplier Explorer</title>\n<script async src="menu.js"></script>')
swap('''    venues:[{name:"Red Square Cambridge", sales:2, wages:3},''', '''    tab:"WeeklyCambridge",
    venues:[{name:"Red Square Cambridge", sales:2, wages:3},''')
swap('''    venues:[{name:"Red Square Glenorchy", sales:2, wages:3}] }''', '''    tab:"WeeklyGlenorchy",
    venues:[{name:"Red Square Glenorchy", sales:2, wages:3}] }''')
# The four places that fetched a Sheet
swap('''  const url=`https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(name)}`;
  const res=await fetch(url);
  const txt=await res.text();
  ''' + BAD + '''"tab '"+name+"' not found or not shared");
''', '''  const txt=await dbTab(name);
''')
swap('''  const url=`https://docs.google.com/spreadsheets/d/${SALES_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=SalesFeed&tq=${encodeURIComponent(q)}`;
  const res=await fetch(url);
  const txt=await res.text();
  ''' + BAD + '''"sales feed not readable");
''', '''  const txt=(await dbStart()).daily;
''')
swap('''      const url=`https://docs.google.com/spreadsheets/d/${src.id}/gviz/tq?tqx=out:csv&gid=${src.gid}`;
      const res=await fetch(url);
      const txt=await res.text();
      ''' + BAD + '''"weekly sheet not readable");
''', '''      const txt=(await dbStart()).tabs[src.tab];
      if(!txt) throw new Error("weekly sheet not copied");
''')
swap('''  const url=`https://docs.google.com/spreadsheets/d/${SALES_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(DEPUTY_TAB)}`;
  const res=await fetch(url);
  const txt=await res.text();
  ''' + BAD + '''"no DeputyShifts tab");
''', '''  const txt=await dbRpc("sales_wages",{p_from:"2020-01-01"});
''')
swap('''  app.innerHTML='<div id="status">Loading data…</div>';
  try{
''', '''  app.innerHTML='<div id="status">Loading data…</div>';
  DB_START=null;
  try{
    if(!(await dbStart()).owner){ app.innerHTML='<div class="card"><b>This page is for the owner\\'s login only.</b><div style="margin-top:8px"><a class="btn" onclick="signOut()" style="cursor:pointer">Sign out</a></div></div>'; document.getElementById("filters").innerHTML=""; return; }
''')
swap('''    app.innerHTML=`<div class="err">Couldn't load the sheet: ${e.message}<br><br>Check: SHEET_ID is set, and the spreadsheet is shared as "Anyone with the link – Viewer".</div>`;''',
     '''    if(!UID) return;   // signed out while it was loading
    app.innerHTML=`<div class="err">Couldn't load the data: ${esc(e.message)}<br><br>Check your connection, then press refresh.</div>`;''')
swap('''
loadAll();
</script>''', '''
/* ================= SIGN-IN AND DATA ================= */
/* Everything comes from Supabase and needs the owner's sign-in. The Sheets are still where the
   invoices are written and the lists are edited; an hourly job copies them across. */
''' + DB + '''
''' + LIB + '''
''' + HASH + '''
''' + IDLE + '''
''' + VIEW + '''
function menu(){ if(window.RS) window.RS.show("money",UID,UID&&SB?SB:null); }
window.rsReady=menu;
let SB=null, UID=null, DB_START=null, signedIn, SIGNED_IN=new Promise(function(ok){ signedIn=ok; });
const store={ get:function(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } },
              set:function(k,v){ try{ localStorage.setItem(k,v); }catch(e){ /* storage off */ } },
              del:function(k){ try{ localStorage.removeItem(k); }catch(e){ /* storage off */ } } };
function isShared(){ return store.get("bg-shared")==="1"; }
function idleTooLong(){ return isShared()&&Date.now()-(+store.get("bg-seen")||0)>SHARED_IDLE_MIN*60000; }
async function dbRpc(name,args){
  const sb=await SIGNED_IN, a=await sb.rpc(name,args||{});
  if(a.error) throw new Error(a.error.message||"the database didn't answer");
  return a.data;
}
function dbStart(){ return DB_START||(DB_START=dbRpc("supplier_start")); }
async function dbTab(name){
  if(name==="Invoices") return dbRpc("supplier_invoices");
  if(name==="InvoiceLines") return dbRpc("supplier_lines");
  const t=(await dbStart()).tabs[name];
  if(t==null) throw new Error("no "+name+" list");
  return t;
}
/* Everything on screen or in memory goes, so nothing is left behind for the next person. */
function clearScreen(){
  UID=null; DB_START=null; SIGNED_IN=new Promise(function(ok){ signedIn=ok; });
  INV=[]; LINES=[]; byNumber={}; SALES=[]; STAFF=[]; SHIFTS=[]; SHIFTS_OK=false; FIXED=[];
  document.body.classList.add("out"); document.getElementById("filters").innerHTML=""; crumb(""); menu();
}
function signInForm(why,email){
  clearScreen();
  document.getElementById("app").innerHTML='<form class="card signin" id="signin"><label>Email<input name="email" type="email" autocomplete="username" required value="'+esc(email||"")+'"></label>'+
    '<label>Password<input name="pw" type="password" autocomplete="current-password" required></label>'+
    '<label><input name="shared" type="checkbox"'+(isShared()?" checked":"")+'> This is a shared device. Sign out after '+SHARED_IDLE_MIN+' minutes</label>'+
    (why?'<p style="color:var(--red)">'+esc(why)+'</p>':'')+'<button>Sign in</button></form>';
  document.getElementById("signin").onsubmit=async function(e){
    e.preventDefault(); const f=e.target, el=f.elements; f.querySelector("button").disabled=true;
    if(el.shared.checked){ store.set("bg-shared","1"); store.set("bg-seen",Date.now()); } else store.del("bg-shared");
    let bad=null;
    try{ bad=(await SB.auth.signInWithPassword({email:el.email.value.trim(),password:el.pw.value})).error; }catch(x){ bad=x; }
    if(bad) signInForm(bad.status===400?"That email and password don't match. Try again.":"Couldn't sign in. Check your connection and try again.",el.email.value);
  };
}
/* This device only: signing out the shared one must not sign out your phone. */
async function signOut(){ const k="sb-"+DB.ref+"-auth-token"; try{ await SB.auth.signOut({scope:"local"}); }catch(e){ /* cleared below anyway */ } store.del(k); signInForm(); }
function begin(id){ UID=id; document.body.classList.remove("out"); menu(); loadAll(); }
["pointerdown","keydown"].forEach(function(n){ document.addEventListener(n,function(){
  if(!isShared()||!UID) return; if(idleTooLong()) signOut(); else store.set("bg-seen",Date.now()); },true); });
function checkIdle(){ if(UID&&idleTooLong()) signOut(); }
setInterval(checkIdle,30000);
document.addEventListener("visibilitychange",checkIdle);

(function(){
  document.body.classList.add("out");
  document.getElementById("app").innerHTML='<div id="status">Signing in…</div>';
  const el=document.createElement("script"); el.src=LIB; el.integrity=LIB_HASH; el.crossOrigin="anonymous";
  el.onerror=function(){ document.getElementById("app").innerHTML='<div class="card">Couldn\\'t load the sign-in. Check your connection and reload.</div>'; };
  el.onload=function(){
    SB=supabase.createClient(DB.url,DB.key,viewOpts()); let who=null;
    SB.auth.onAuthStateChange(function(ev,ses){
      const id=ses?ses.user.id:""; if(id===who) return; who=id;      // a renewed session isn't a new sign-in
      setTimeout(function(){
        if(!id&&store.get("sb-"+DB.ref+"-auth-token")){            // still signed in, just no reception
          if(!INV.length) document.getElementById("app").innerHTML='<div class="card"><b>Can\\'t reach the data right now.</b><div style="margin-top:8px">Check your connection, then <a class="btn" onclick="location.reload()" style="cursor:pointer">try again</a></div></div>';
          return;
        }
        if(!id){ signInForm(); return; }
        if(idleTooLong()){ signOut(); return; }
        if(UID&&UID!==id) clearScreen();
        signedIn(SB); if(!UID) begin(id); menu();
        SB.rpc("log_view",{p_page:"supplier-explorer"}).then(function(){},function(){});
      },0);
    });
  };
  document.head.append(el);
})();
</script>''')
if "docs.google.com/spreadsheets/d/${SHEET_ID}/edit" not in s or s.count("gviz/tq") != 0: sys.exit("a Sheet fetch is left, or the edit link went")
open("suppliers.html", "w", encoding="utf-8").write(s)
print("suppliers.html", build, len(s))
