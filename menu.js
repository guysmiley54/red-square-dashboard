/* Red Square Dashboard: the one menu every page wears, and the owner's "view as" switch.

   Pages load this file without waiting for it. They call RS.show(page, uid, sb) when someone is signed in and
   RS.show(page) when nobody is. The menu draws what the database says about the login (the me() function in
   supabase/view-as.sql): its name, the sections it gets, and whether it is the owner looking as somebody else.
   This file never decides what anyone may see. A section missing from the menu is also refused by the database.

   View as. The owner picks a role and venues. The choice is kept for this tab only (sessionStorage "rs-view-as",
   for example "chef:1,2") and the page reloads. Each page sends it with every question it asks the database,
   and the database then answers as it would answer that person. Anyone else's login sending it changes nothing. */
(function () {
  "use strict";
  var KEY = "rs-view-as", BUILD = "menu-021651";
  var SECTIONS = { home: ["Home", "./"], sales: ["Sales", "sales.html"], roster: ["Roster", "roster-check.html"],
    central: ["Central", "order-builder.html"], hq: ["HQ", "glenorchy-hq.html"],     // the old pages, until Buying replaces them
    money: ["Money", "suppliers.html"] };
  var ROLES = { chef: "Head chef", foh: "FOH manager" };
  var cur = { page: "", uid: null, sb: null }, turn = 0, last = null, panelOpen = false;

  function view() { try { return sessionStorage.getItem(KEY) || ""; } catch (e) { return ""; } }
  function setView(v) { try { if (v) sessionStorage.setItem(KEY, v); else sessionStorage.removeItem(KEY); } catch (e) { /* storage off: nothing to switch */ } }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function cacheKey(uid) { return "rs-me:" + uid + ":" + view(); }
  function read(uid) { try { return JSON.parse(localStorage.getItem(cacheKey(uid)) || "null"); } catch (e) { return null; } }
  function keep(uid, me) { try { localStorage.setItem(cacheKey(uid), JSON.stringify(me)); } catch (e) { /* storage off: the menu just arrives a moment later */ } }
  function forget() { try { for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k && k.indexOf("rs-me:") === 0) localStorage.removeItem(k); } } catch (e) { /* nothing kept */ } }
  function names(me, ids) { var all = me.everywhere || me.venues || []; return ids.map(function (id) { for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i].name; return "venue " + id; }); }
  function list(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }

  function css() {
    if (document.getElementById("rsm-css")) return;
    var s = document.createElement("style"); s.id = "rsm-css";
    s.textContent =
      "#rs-menu{background:#0b0b0b;color:#fff;display:flex;align-items:center;gap:2px;padding:0 12px;min-height:42px;overflow-x:auto;white-space:nowrap;font:600 13px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}" +
      "#rs-menu a{color:#bdbab4;text-decoration:none;padding:13px 10px 11px;border-bottom:2px solid transparent}#rs-menu a:hover{color:#fff}" +
      "#rs-menu a.on{color:#fff;border-bottom-color:#c8102e}" +
      "#rs-menu a.rsm-brand{color:#fff;display:flex;align-items:center;gap:8px;padding-left:8px;margin-right:8px;font-weight:700}" +
      "#rs-menu a.rsm-brand i{width:12px;height:12px;background:#c8102e;border-radius:3px;display:block;flex:none}" +
      "#rs-menu .rsm-right{margin-left:auto;display:flex;align-items:center;gap:10px;padding-left:12px;color:#8d8b86;font-weight:500}" +
      "#rs-menu button,#rs-view button,#rs-panel button{font:600 12px/1 inherit;font-family:inherit;border:none;border-radius:8px;padding:7px 11px;cursor:pointer;background:#2a2927;color:#fff}" +
      "#rs-view{background:#ffd34d;color:#141414;padding:9px 20px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;font:500 13px/1.35 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif}" +
      "#rs-view.bad{background:#c8102e;color:#fff}#rs-view button{background:#141414}#rs-view.bad button{background:#fff;color:#141414}#rs-view span{flex:1 1 240px}" +
      "#rs-panel{background:#fff;color:#141414;border-bottom:1px solid #e4e2dc;padding:14px 20px;font:500 13px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif}" +
      "#rs-panel b{display:block;margin:0 0 8px;font-size:14px}#rs-panel label{display:inline-flex;align-items:center;gap:6px;margin:0 14px 8px 0;cursor:pointer;font-weight:600}" +
      "#rs-panel .rsm-row{margin-bottom:4px}#rs-panel .rsm-dim{color:#6b6862;margin:6px 0 0;max-width:640px}#rs-panel button{background:#141414;margin-right:8px}#rs-panel button.rsm-quiet{background:#eceae5;color:#141414}#rs-panel button:disabled{opacity:.4;cursor:default}" +
      "@media(max-width:560px){#rs-menu a.rsm-brand span,#rs-menu .rsm-name{display:none}#rs-menu a.rsm-brand{margin-right:0}#rs-view,#rs-panel{padding-left:14px;padding-right:14px}}" +
      "@media print{#rs-menu,#rs-view,#rs-panel{display:none!important}}";
    document.head.appendChild(s);
  }
  function box(id) {
    var el = document.getElementById(id);
    if (!el) { el = document.createElement(id === "rs-menu" ? "nav" : "div"); el.id = id; }
    return el;
  }
  function remove() { ["rs-menu", "rs-view", "rs-panel"].forEach(function (id) { var el = document.getElementById(id); if (el) el.remove(); }); last = null; panelOpen = false; }

  /* me is what the database said, or null while the first answer is on its way. */
  function draw(me) {
    if (!document.body) return;
    css(); last = me;
    var nav = box("rs-menu"), want = ["home"].concat(me ? me.sections || [] : cur.page !== "home" && SECTIONS[cur.page] ? [cur.page] : []);
    nav.innerHTML = '<a class="rsm-brand" href="./"><i></i><span>Red Square Dashboard</span></a>' +
      want.filter(function (k) { return SECTIONS[k]; }).map(function (k) { return '<a href="' + SECTIONS[k][1] + '"' + (k === cur.page ? ' class="on"' : "") + ">" + SECTIONS[k][0] + "</a>"; }).join("") +
      '<div class="rsm-right">' + (me && me.name ? '<span class="rsm-name">' + esc(me.name) + "</span>" : "") +
      (me && me.switch && !me.viewing ? '<button type="button" id="rsm-as">View as</button>' : "") + "</div>";
    if (nav.parentNode !== document.body || document.body.firstChild !== nav) document.body.insertBefore(nav, document.body.firstChild);
    var as = document.getElementById("rsm-as"); if (as) as.onclick = function () { panelOpen = !panelOpen; panel(me); };

    var bar = box("rs-view"), local = view(), html = "", bad = false;
    if (me && me.viewing) {
      if (me.viewing.role && me.viewing.venues.length) html = "<span>Viewing as <b>" + esc(ROLES[me.viewing.role] || me.viewing.role) + "</b> at " + esc(list(names(me, me.viewing.venues))) + ". This is what that login gets from the database.</span>";
      else { bad = true; html = "<span>That view couldn't be read, so nothing is showing.</span>"; }
      html += '<button type="button" id="rsm-change">Change</button><button type="button" id="rsm-back">Back to me</button>';
    } else if (me && local && me.switch) { bad = true; html = "<span>View as didn't reach the database. This is your own view, not theirs.</span>" + '<button type="button" id="rsm-back">Clear it</button>'; }
    else if (me && local) setView("");                       // not the owner's login: the choice means nothing here
    if (html) { bar.className = bad ? "bad" : ""; bar.innerHTML = html; nav.insertAdjacentElement("afterend", bar); } else if (bar.parentNode) bar.remove();
    var back = document.getElementById("rsm-back"); if (back) back.onclick = function () { go(""); };
    var ch = document.getElementById("rsm-change"); if (ch) ch.onclick = function () { panelOpen = !panelOpen; panel(me); };
    panel(me);
  }

  function panel(me) {
    var p = box("rs-panel");
    if (!panelOpen || !me || !me.switch || !me.everywhere) { if (p.parentNode) p.remove(); return; }
    var now = me.viewing || {}, vs = now.venues || [];
    p.innerHTML = "<b>View the dashboard as</b>" +
      '<div class="rsm-row">' + Object.keys(ROLES).map(function (r) { return '<label><input type="radio" name="rsm-role" value="' + r + '"' + (now.role === r ? " checked" : "") + "> " + ROLES[r] + "</label>"; }).join("") + "</div>" +
      '<div class="rsm-row">' + me.everywhere.map(function (v) { return '<label><input type="checkbox" name="rsm-venue" value="' + v.id + '"' + (vs.indexOf(v.id) >= 0 ? " checked" : "") + "> " + esc(v.name) + "</label>"; }).join("") + "</div>" +
      '<button type="button" id="rsm-go" disabled>View</button><button type="button" class="rsm-quiet" id="rsm-no">Cancel</button>' +
      '<p class="rsm-dim">Only your login can do this. Until you switch back, the database treats this tab as that person: same venues, same sections, nothing of yours. Your other tabs and your phone stay as you.</p>';
    var after = document.getElementById("rs-view") || document.getElementById("rs-menu"); after.insertAdjacentElement("afterend", p);
    function picked() {
      var r = p.querySelector('input[name="rsm-role"]:checked'), v = [].slice.call(p.querySelectorAll('input[name="rsm-venue"]:checked')).map(function (x) { return x.value; });
      return r && v.length ? r.value + ":" + v.join(",") : "";
    }
    p.onchange = function () { document.getElementById("rsm-go").disabled = !picked(); };
    document.getElementById("rsm-go").disabled = !picked();
    document.getElementById("rsm-go").onclick = function () { var v = picked(); if (v) go(v); };
    document.getElementById("rsm-no").onclick = function () { panelOpen = false; panel(me); };
  }

  /* Switch and start the page again, so nothing loaded as one person is left on screen for the other. */
  function go(v) { setView(v); panelOpen = false; try { location.reload(); } catch (e) { /* the next load picks it up */ } }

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
})();
