/* =====================================================================
 * DEPUTY ROSTERS -> SUPABASE   (new file in the Sales Feed project)
 * NOT INSTALLED YET. Tested on made-up shifts only.
 *
 * Pulls ROSTERED shifts and their forecast cost, so wage % is live all day
 * instead of waiting for timesheets to be approved and exported.
 *
 * Writes only to the owner-only table roster_shifts in Supabase. Nothing
 * goes in the Sheet, because the Sheet is readable by the dashboards.
 *
 * Doesn't touch Code.gs. Uses its helpers (dpPost_, dpLocations_, dpVenue_,
 * dpKind_, dpTime_, dpResolveSalary_, dpSalaryOverrides_, dpAllocateSalary_)
 * and those in supabase-backfill (sbFetch_, sbProps_).
 *
 * RUN ORDER
 *   1. inspectRosters         read-only. Totals to the log, writes nothing
 *   2. pushRosters            the real thing
 *   3. installRosterTrigger   runs it every 30 minutes
 * ===================================================================== */

var RO = {
  TABLE: "roster_shifts",
  WEEKS_BACK: 1,        // whole Mon-Sun weeks before this one
  WEEKS_AHEAD: 4,       // and after it. Rosters are sometimes written well ahead
  PAGE: 500,            // Deputy's own ceiling per request
  SALARY_LOOKBACK: 42,  // days of timesheets used to learn who is salaried
  FN: "pushRosters"
};

/** Every matching record, a page at a time. */
function roQueryAll_(resource, search, join) {
  var out = [], seen = {}, start = 0;
  for (var page = 0; page < 40; page++) {
    var body = { search: search, sort: { Id: "asc" }, start: start, max: RO.PAGE };
    if (join) body.join = join;
    var got = dpPost_("/resource/" + resource + "/QUERY", body) || [];
    var fresh = 0;
    got.forEach(function (r) { if (!seen[r.Id]) { seen[r.Id] = 1; out.push(r); fresh++; } });
    if (got.length < RO.PAGE) return out;
    if (!fresh) throw new Error(resource + ": Deputy repeated the same page, so the pull would be incomplete. Stopped.");
    start += got.length;
  }
  throw new Error(resource + ": more than 40 pages. Stopped rather than send a partial roster.");
}

/** Employee id -> annual salary. Rosters don't reliably carry the agreement, so it is
 *  learned from each person's most recent timesheet, using the same rules as processDeputy. */
function roSalaries_(today) {
  var ts = roQueryAll_("Timesheet", {
    s1: { field: "Date", data: dpAddDays_(today, -RO.SALARY_LOOKBACK), type: "ge" },
    s2: { field: "Date", data: today, type: "le" } });
  var latest = {};
  ts.forEach(function (s) {
    if (!s.Employee || !s.EmployeeAgreement) return;
    var p = latest[s.Employee];
    if (!p || String(s.Date) > String(p.Date)) latest[s.Employee] = s;
  });
  // dpResolveSalary_ skips anything already costed, so hand it the ids alone.
  var probe = Object.keys(latest).map(function (e) { return { EmployeeAgreement: latest[e].EmployeeAgreement }; });
  var by = dpResolveSalary_(probe).byAgreement, out = {};
  Object.keys(latest).forEach(function (e) {
    var a = by[latest[e].EmployeeAgreement];
    if (a) out[e] = a.annual;
  });
  return out;
}

function roBuild_() {
  var tz = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  var mon = dpWeekStart_(today);
  var from = dpAddDays_(mon, -7 * RO.WEEKS_BACK), to = dpAddDays_(mon, 7 * RO.WEEKS_AHEAD + 6);

  var raw = roQueryAll_("Roster", {
    s1: { field: "Date", data: from, type: "ge" },
    s2: { field: "Date", data: to, type: "le" }
  }, ["OperationalUnitObject", "EmployeeObject"]);

  var salaries = roSalaries_(today), overrides = dpSalaryOverrides_(), locs = dpLocations_();
  function annualFor(emp, name, day) {
    for (var k = 0; k < overrides.length; k++) {
      var o = overrides[k];
      if (o.id != null ? o.id !== Number(emp) : o.key !== dpNameKey_(name)) continue;
      if ((o.from && day < o.from) || (o.to && day > o.to)) continue;
      return o.annual;
    }
    return salaries[emp] || 0;
  }

  var venueIds = {};
  sbFetch_("get", "venue_aliases?source=eq.deputy&select=alias,venue_id")
    .forEach(function (r) { venueIds[r.alias] = r.venue_id; });

  var meta = [], rows = [], ann = [], who = [], dpw = [], dropped = {};
  function drop(why) { dropped[why] = (dropped[why] || 0) + 1; }
  raw.forEach(function (s) {
    var ou = s.OperationalUnitObject || {}, loc = locs[ou.Company] || "";
    var vid = venueIds[dpVenue_(loc)];
    if (!vid) return drop("no venue: " + (dpLocName_(loc) || "blank"));
    var a = dpTime_(s.StartTime), b = dpTime_(s.EndTime);
    if (!a || !b || b <= a) return drop("bad times");
    var day = Utilities.formatDate(a, tz, "yyyy-MM-dd");
    if (day < from || day > to) return drop("outside window");
    var open = !!s.Open || !Number(s.Employee);
    var name = open ? "" : (s.EmployeeObject && s.EmployeeObject.DisplayName) || String(s.Employee);
    var hours = Number(s.TotalTime) || Math.max(0, (b - a) / 36e5 - dpBreakHours_(s.Mealbreak));
    var annual = open ? 0 : annualFor(s.Employee, name, day);
    // Same column order as DeputyShifts, which is what dpAllocateSalary_ works on.
    rows.push([day, "", dpKind_(loc), ou.OperationalUnitName || "", name, "", "", hours,
               Number(s.Cost) || 0, "", ""]);
    ann.push(annual); who.push(open ? "open" + s.Id : s.Employee); dpw.push(DP.SALARY_DAYS);
    meta.push({ id: s.Id, vid: vid, a: a, b: b, open: open,
                pub: s.Published == null ? null : !!s.Published });
  });

  /* A roster shows the whole week up front, so salary is split over the days ROSTERED and
     the week totals annual/52. The far-future date tells the allocator to treat every week
     as complete. */
  dpAllocateSalary_(rows, ann, who, dpw, from, to, "9999-12-31");

  var stamp = new Date().toISOString();
  var out = rows.map(function (r, i) {
    var m = meta[i];
    return { deputy_id: m.id, shift_date: r[0], venue_id: m.vid, kind: r[2], area: r[3] || null,
             employee: r[4] || null,
             starts: Utilities.formatDate(m.a, tz, "yyyy-MM-dd HH:mm:ss"),
             ends: Utilities.formatDate(m.b, tz, "yyyy-MM-dd HH:mm:ss"),
             hours: Math.round(r[7] * 100) / 100, cost: Math.round(r[8] * 100) / 100,
             cost_source: ann[i] > 0 ? "salary" : r[8] > 0 ? "deputy" : "none",
             published: m.pub, is_open: m.open, synced_at: stamp };
  });
  return { from: from, to: to, today: today, stamp: stamp, raw: raw.length, rows: out, dropped: dropped };
}

/** Totals only. No names or individual pay in the log. */
function roReport_(b) {
  var src = {}, day = {}, state = { published: 0, draft: 0, draftCosted: 0, unknown: 0 };
  b.rows.forEach(function (r) {
    src[r.cost_source] = (src[r.cost_source] || 0) + 1;
    // The question Roster Check hangs on: do DRAFT shifts come through, and with a cost?
    if (!r.is_open && r.shift_date > b.today) {
      if (r.published === null) state.unknown++;
      else if (r.published) state.published++;
      else { state.draft++; if (r.cost > 0) state.draftCosted++; }
    }
    if (r.shift_date !== b.today) return;
    var d = day[r.venue_id] || (day[r.venue_id] = { n: 0, h: 0, c: 0 });
    d.n++; d.h += r.hours; d.c += r.cost;
  });
  Logger.log("Rosters " + b.from + " to " + b.to + ": " + b.raw + " from Deputy, " + b.rows.length + " usable. " +
             "Cost from: " + JSON.stringify(src) + ". Dropped: " + JSON.stringify(b.dropped));
  Logger.log("Future shifts: " + JSON.stringify(state));
  Object.keys(day).sort().forEach(function (v) {
    Logger.log("  today, venue " + v + ": " + day[v].n + " shifts, " + day[v].h.toFixed(1) + "h, $" + day[v].c.toFixed(2));
  });
}

function inspectRosters() { roReport_(roBuild_()); Logger.log("Read-only. Nothing written."); }

function pushRosters() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) { Logger.log("Busy. The next run will catch up."); return; }
  try {
    var b = roBuild_();
    // An empty pull is far more likely a Deputy hiccup than six weeks with nobody on.
    if (!b.rows.length) throw new Error("Deputy returned no usable rosters. Kept what was there.");
    for (var i = 0; i < b.rows.length; i += 500) {
      sbFetch_("post", RO.TABLE + "?on_conflict=deputy_id", b.rows.slice(i, i + 500),
               { Prefer: "resolution=merge-duplicates,return=minimal" });
    }
    // Shifts deleted or moved out of the window in Deputy were not re-stamped above.
    sbFetch_("delete", RO.TABLE + "?shift_date=gte." + b.from + "&shift_date=lte." + b.to +
             "&synced_at=lt." + encodeURIComponent(b.stamp), undefined, { Prefer: "return=minimal" });
    sbProps_().setProperty("SB_ROSTER_LAST_RUN", b.stamp);
    roReport_(b);
  } finally { lock.releaseLock(); }
}

function installRosterTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === RO.FN) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger(RO.FN).timeBased().everyMinutes(30).create();
  Logger.log("Rosters will refresh every 30 minutes.");
}
