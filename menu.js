/* Red Square Dashboard: the one menu every page wears, and the owner's "view as" switch.

   Pages load this file without waiting for it. They call RS.show(page, uid, sb) when someone is signed in and
   RS.show(page) when nobody is. The menu draws what the database says about the login (the me() function in
   supabase/view-as.sql): its name, the sections it gets, and whether it is the owner looking as somebody else.
   This file never decides what anyone may see. A section missing from the menu is also refused by the database.

   One bar. While the menu is up, each page's own title and sign-out are hidden (the CSS at the top of css()), so
   the page's bar is just its own buttons. The name at the right opens one panel: view as, the old pages not yet
   moved in, and sign out. If this file fails to load, every page still works with its own title and sign-out.

   Cambridge Central and Glenorchy HQ are still the old pages on the public Sheets, with no sign-in of their own.
   They load this file with data-page="central" or "hq" and it puts the same bar on them from the answer kept on
   this device, so moving between sections looks and works the same. Under the bar their own Sales and Order
   buttons are hidden (Sales is the dashboard's, ordering is parked). They are not guarded by the database, and
   the view-as bar says so.

   View as is one pill at the top right, for the owner only. Off, it reads "View as": a click turns on the last
   person viewed (the first time, it opens the chooser behind the name). On, it is yellow and says who: a click
   goes back to the owner. There is no bar under the menu unless something went wrong.

   View as. The owner picks a role and venues. The choice is kept for this tab only (sessionStorage "rs-view-as",
   for example "chef:1,2") and the page reloads. Each page sends it with every question it asks the database,
   and the database then answers as it would answer that person. Anyone else's login sending it changes nothing. */
(function () {
  "use strict";
  var KEY = "rs-view-as", LAST = "rs-view-last", BUILD = "menu-030127";
  var SECTIONS = { sales: ["Sales", "sales.html"], roster: ["Roster", "roster-check.html"],
    central: ["Central", "order-builder.html"], hq: ["HQ", "glenorchy-hq.html"],     // the old pages, until Buying replaces them
    money: ["Money", "suppliers.html"] };
  var MORE = [["Staff & Wastage Explorer", "staff-explorer.html"], ["Invoices to pay", "payables.html"], ["KPI dashboard", "kpi.html"]];   // old pages, owner only
  var ROLES = { chef: "Head chef", foh: "FOH manager" };
  var cur = { page: "", uid: null, sb: null }, turn = 0, last = null, panelOpen = false;

  function view() { try { return sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function setView(v) { try { if (v) sessionStorage.setItem(KEY, v); else sessionStorage.removeItem(KEY); } catch (e) { /* storage off: nothing to switch */ } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function cacheKey(uid) { return "rs-me:" + uid + ":" + view(); }
  function read(uid) { try { return JSON.parse(localStorage.getItem(cacheKey(uid)) || "null"); } catch (e) { return null; } }
  function keep(uid, me) { try { me.at = Date.now(); localStorage.setItem(cacheKey(uid), JSON.stringify(me)); } catch (e) { /* storage off: the menu just arrives a moment later */ } }
  function forget() { try { for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k && (k.indexOf("rs-me:") === 0 || k === LAST)) localStorage.removeItem(k); } } catch (e) { /* nothing kept */ } }
  function lastView() { try { var v = localStorage.getItem(LAST) || ""; return /^(chef|foh):\d+(,\d+)*$/.test(v) ? v : ""; } catch (e) { return ""; } }
  function short(n) { return String(n).replace(/^Red Square /, "").replace(/ Kitchen$/, ""); }
  function names(me, ids) { var all = me.everywhere || me.venues || []; return ids.map(function (id) { for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i].name; return "venue " + id; }); }
  function list(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }

  function css() {
    if (document.getElementById("rsm-css")) return;
    var s = document.createElement("style"); s.id = "rsm-css";
    s.textContent =
      /* one bar: the page's own title and sign-out go while the menu is up */
      "body.rs-on>header h1,body.rs-on>header .dot,body.rs-on>header .sq,body.rs-on>header button[onclick='signOut()'],body.rs-on>header #out{display:none!important}" +
      "body.rs-sales>header .bld{flex:1 1 auto}body.rs-sales>header{min-height:52px}body.rs-roster>header{justify-content:flex-end}" +
      "body.rs-money>header>a:first-child::after{content:'Overview';border:1px solid #555;border-radius:6px;padding:5px 10px;font-size:12px}" +
      /* the old buying pages: their home link becomes Overview, and the two buttons the dashboard replaces go */
      "body.rs-central>header .brand::before,body.rs-hq>header .brand::before{content:'Overview';border:1px solid #555;border-radius:6px;padding:6px 11px;font-size:12px}" +
      "body.rs-central>header a.hbtn[onclick=\"go('sales')\"],body.rs-central>header a.hbtn[onclick=\"go('order')\"],body.rs-hq>header a.hbtn[onclick=\"go('sales')\"],body.rs-hq>header a.hbtn[onclick=\"go('order')\"]{display:none!important}" +
      /* one look for every page's own buttons */
      "body.rs-sales>header button,body.rs-roster>header button{background:none;border:1px solid #555;color:#fff;border-radius:6px;padding:6px 11px;font-size:12px;font-weight:400;min-height:0}" +
      "#rs-menu{background:#0b0b0b;color:#fff;display:flex;align-items:center;gap:2px;padding:0 12px;min-height:42px;overflow-x:auto;white-space:nowrap;font:600 13px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}" +
      "#rs-menu a{color:#bdbab4;text-decoration:none;padding:13px 10px 11px;border-bottom:2px solid transparent}#rs-menu a:hover{color:#fff}" +
      "#rs-menu a.on{color:#fff;border-bottom-color:#c8102e}" +
      "#rs-menu a.rsm-brand{color:#fff;display:flex;align-items:center;gap:8px;padding-left:8px;margin-right:8px;font-weight:700}" +
      "#rs-menu a.rsm-brand i{width:12px;height:12px;background:#c8102e;border-radius:3px;display:block;flex:none}" +
      "#rs-menu{scrollbar-width:none}#rs-menu::-webkit-scrollbar{display:none}" +
      "#rs-menu .rsm-right{margin-left:auto;display:flex;align-items:center;padding:6px 0 6px 12px;position:sticky;right:0;background:linear-gradient(90deg,rgba(11,11,11,0),#0b0b0b 12px)}" +
      "#rs-menu button,#rs-view button,#rs-panel button{font-size:12px;font-weight:600;line-height:1;font-family:inherit;border:none;border-radius:8px;padding:7px 11px;cursor:pointer;background:#2a2927;color:#fff}" +
      "#rs-menu button#rsm-pill{border-radius:99px;background:none;border:1px solid #555;margin-right:8px;white-space:nowrap}#rs-menu button#rsm-pill.on{background:#ffd34d;border-color:#ffd34d;color:#141414}" +
      "#rs-view{background:#ffd34d;color:#141414;padding:9px 20px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;font:500 13px/1.35 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif}" +
      "#rs-view.bad{background:#c8102e;color:#fff}#rs-view button{background:#141414}#rs-view.bad button{background:#fff;color:#141414}#rs-view span{flex:1 1 240px}" +
      "#rs-panel{background:#fff;color:#141414;border-bottom:1px solid #e4e2dc;padding:14px 20px;font:500 13px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif}" +
      "#rs-panel b{display:block;margin:0 0 8px;font-size:14px}#rs-panel .rsm-sec{margin-bottom:16px}#rs-panel .rsm-more a{display:inline-block;margin:0 8px 8px 0;border:1.5px solid #e4e2dc;border-radius:99px;padding:6px 12px;font-weight:600;color:#141414;text-decoration:none}#rs-panel label{display:inline-flex;align-items:center;gap:6px;margin:0 14px 8px 0;cursor:pointer;font-weight:600}" +
      "#rs-panel .rsm-row{margin-bottom:4px}#rs-panel .rsm-dim{color:#6b6862;margin:6px 0 0;max-width:640px}#rs-panel button{background:#141414;margin-right:8px}#rs-panel button.rsm-quiet{background:#eceae5;color:#141414}#rs-panel button:disabled{opacity:.4;cursor:default}" +
      "@media(max-width:560px){#rs-menu a.rsm-brand span,#rs-menu .rsm-where{display:none}#rs-menu a.rsm-brand{margin-right:0}#rs-menu a{padding-left:8px;padding-right:8px}#rs-view,#rs-panel{padding-left:14px;padding-right:14px}}" +
      "@media print{#rs-menu,#rs-view,#rs-panel{display:none!important}}";
    document.head.appendChild(s);
  }
  function box(id) {
    var el = document.getElementById(id);
    if (!el) { el = document.createElement(id === "rs-menu" ? "nav" : "div"); el.id = id; }
    return el;
  }
  function mark(on) { if (!document.body) return; var c = document.body.className.split(/\s+/).filter(function (x) { return x && x.indexOf("rs-") !== 0; });
    if (on) c.push("rs-on", "rs-" + cur.page); document.body.className = c.join(" "); }
  function remove() { ["rs-menu", "rs-view", "rs-panel"].forEach(function (id) { var el = document.getElementById(id); if (el) el.remove(); }); last = null; panelOpen = false; mark(false); }

  /* me is what the database said, or null while the first answer is on its way. */
  function draw(me) {
    if (!document.body) return;
    css(); last = me; mark(true);
    var nav = box("rs-menu"), want = me ? (me.sections || []).slice() : SECTIONS[cur.page] ? [cur.page] : [];
    /* Staff land on their buying page, so it leads their menu. The owner lands on Sales and keeps the usual order. */
    if (me && !me.owner) want = want.filter(function (k) { return k === "central" || k === "hq"; }).concat(want.filter(function (k) { return k !== "central" && k !== "hq"; }));
    nav.innerHTML = '<a class="rsm-brand" href="./"><i></i><span>Red Square Dashboard</span></a>' +
      want.filter(function (k) { return SECTIONS[k]; }).map(function (k) { return '<a href="' + SECTIONS[k][1] + '"' + (k === cur.page ? ' class="on"' : "") + ">" + SECTIONS[k][0] + "</a>"; }).join("") +
      '<div class="rsm-right">' + pill(me) + '<button type="button" id="rsm-me">' + esc(me && me.name || "Account") + " &#9662;</button></div>";
    if (nav.parentNode !== document.body || document.body.firstChild !== nav) document.body.insertBefore(nav, document.body.firstChild);
    document.getElementById("rsm-me").onclick = function () { panelOpen = !panelOpen; panel(me); };
    var pl = document.getElementById("rsm-pill");
    if (pl) pl.onclick = function () {
      if (pl.className === "on") { go(""); return; }
      var v = lastView(); if (v) go(v); else { panelOpen = true; panel(me); }
    };

    /* A bar under the menu only when view as went wrong, so a fault never passes for a normal view. */
    var bar = box("rs-view"), local = view(), html = "";
    if (me && me.viewing && !(me.viewing.role && me.viewing.venues.length)) html = "<span>That view couldn't be read, so nothing is showing.</span>" + '<button type="button" id="rsm-back">Back to me</button>';
    else if (me && local && me.switch && !me.viewing) html = "<span>View as didn't reach the database. This is your own view, not theirs.</span>" + '<button type="button" id="rsm-back">Clear it</button>';
    else if (me && local && !me.switch) setView("");         // not the owner's login: the choice means nothing here
    if (html) { bar.className = "bad"; bar.innerHTML = html; nav.insertAdjacentElement("afterend", bar); } else if (bar.parentNode) bar.remove();
    var back = document.getElementById("rsm-back"); if (back) back.onclick = function () { go(""); };
    panel(me);
  }

  /* The view-as pill. me is the database's answer; with no answer yet, a choice held in this tab still shows, so it can always be turned off. */
  function pill(me) {
    var local = view(), on = me ? me.viewing : null, tip = cur.sb ? "Showing what this login gets from the database." : "This old page isn't behind the sign-in yet, so it shows everyone the same.";
    if (on && on.role && on.venues.length) return '<button type="button" id="rsm-pill" class="on" title="' + tip + ' Click to go back to your own view.">As ' + esc(ROLES[on.role] || on.role) +
      '<span class="rsm-where"> &middot; ' + esc(names(me, on.venues).map(short).join(" + ")) + "</span> &#10005;</button>";
    if (!me && local) return '<button type="button" id="rsm-pill" class="on" title="Click to go back to your own view.">As ' + esc(ROLES[local.split(":")[0]] || "someone else") + " &#10005;</button>";
    if (me && me.switch && !me.viewing && !local) return '<button type="button" id="rsm-pill" title="See the dashboard as a head chef or FOH manager. Only your login can.">View as</button>';
    return "";
  }

  /* The one panel behind the name: view as (owner), the old pages (owner), sign out (everyone). */
  function panel(me) {
    var p = box("rs-panel");
    if (!panelOpen) { if (p.parentNode) p.remove(); return; }
    var canView = me && me.switch && me.everywhere && cur.sb, now = me && me.viewing || {}, vs = now.venues || [], h = "";
    if (canView) h += '<div class="rsm-sec"><b>View the dashboard as</b>' +
      '<div class="rsm-row">' + Object.keys(ROLES).map(function (r) { return '<label><input type="radio" name="rsm-role" value="' + r + '"' + (now.role === r ? " checked" : "") + "> " + ROLES[r] + "</label>"; }).join("") + "</div>" +
      '<div class="rsm-row">' + me.everywhere.map(function (v) { return '<label><input type="checkbox" name="rsm-venue" value="' + v.id + '"' + (vs.indexOf(v.id) >= 0 ? " checked" : "") + "> " + esc(v.name) + "</label>"; }).join("") + "</div>" +
      '<button type="button" id="rsm-go" disabled>View</button>' +
      '<p class="rsm-dim">Only your login can do this. Until you switch back, the database treats this tab as that person: same venues, same sections, nothing of yours. Your other tabs and your phone stay as you.</p></div>';
    if (me && me.owner) h += '<div class="rsm-sec rsm-more"><b>Not moved in yet</b>' + MORE.map(function (m) { return '<a href="' + m[1] + '">' + esc(m[0]) + "</a>"; }).join("") + "</div>";
    h += '<button type="button" id="rsm-out">Sign out</button><button type="button" class="rsm-quiet" id="rsm-no">Close</button>';
    p.innerHTML = h;
    var after = document.getElementById("rs-view") || document.getElementById("rs-menu"); after.insertAdjacentElement("afterend", p);
    function picked() {
      var r = p.querySelector('input[name="rsm-role"]:checked'), v = [].slice.call(p.querySelectorAll('input[name="rsm-venue"]:checked')).map(function (x) { return x.value; });
      return r && v.length ? r.value + ":" + v.join(",") : "";
    }
    if (canView) {
      p.onchange = function () { document.getElementById("rsm-go").disabled = !picked(); };
      document.getElementById("rsm-go").disabled = !picked();
      document.getElementById("rsm-go").onclick = function () { var v = picked(); if (v) go(v); };
    }
    document.getElementById("rsm-no").onclick = function () { panelOpen = false; panel(me); };
    document.getElementById("rsm-out").onclick = signOut;
  }
  /* The page's own sign-out where it has one, so it clears its screen and its kept copy the way it always has. */
  function signOut() {
    var out = document.getElementById("out");
    if (typeof window.signOut === "function") window.signOut();
    else if (out) out.click();
    else if (cur.sb) cur.sb.auth.signOut({ scope: "local" });
    else { tokenKeys().forEach(function (k) { try { localStorage.removeItem(k); } catch (e) { /* storage off */ } }); show(cur.page); try { location.href = "./"; } catch (e) { /* stay put */ } }
  }
  /* Pages with no sign-in of their own: who this device is signed in as, if anyone. A shared device left idle counts as nobody. */
  function tokenKeys() { var out = []; try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^sb-.+-auth-token$/.test(k)) out.push(k); } } catch (e) { /* storage off */ } return out; }
  function deviceUid() {
    try {
      if (localStorage.getItem("bg-shared") === "1" && Date.now() - (+localStorage.getItem("bg-seen") || 0) > 15 * 60000) return null;
      var k = tokenKeys()[0], t = k && JSON.parse(localStorage.getItem(k) || "null"); return t && t.user && t.refresh_token ? t.user.id : null;
    } catch (e) { return null; }
  }

  /* Switch and start the page again, so nothing loaded as one person is left on screen for the other. */
  function go(v) { setView(v); if (v) { try { localStorage.setItem(LAST, v); } catch (e) { /* storage off */ } } panelOpen = false; try { location.reload(); } catch (e) { /* the next load picks it up */ } }

  function ask() {
    var mine = ++turn, c = cur;
    Promise.resolve().then(function () { return c.sb.rpc("me"); }).then(function (a) {
      if (mine !== turn || c.uid !== cur.uid || !a || a.error || !a.data) return;      // no answer: leave what is drawn
      keep(c.uid, a.data); draw(a.data);
    }, function () { /* offline: leave what is drawn */ });
  }

  function show(page, uid, sb) {
    var was = cur.uid; cur = { page: page, uid: uid || null, sb: sb || null };
    if (!cur.uid) { turn++; remove(); if (was) { forget(); setView(""); } return; }
    if (was !== cur.uid || !last) draw(read(cur.uid));
    if (cur.sb) ask();
  }

  window.RS = { BUILD: BUILD, show: show, view: view, roles: ROLES,
    /* For a page's own "view as" buttons: viewAs("chef:1") or viewAs("") to go back. */
    viewAs: go };
  if (typeof window.rsReady === "function") window.rsReady();
  var own = document.querySelector('script[src^="menu.js"][data-page]');
  if (own) { var start = function () { show(own.getAttribute("data-page"), deviceUid(), null); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start(); }
})();
