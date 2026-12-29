/* =====================================================================
 * WORKED SHIFTS -> SUPABASE   (new file in the Sales Feed project)
 *
 * Copies the DeputyShifts tab into the owner-only table shifts, so
 * sales.html can show wages without reading the Sheet.
 * processDeputy still does all the work of pulling and costing shifts.
 * This only copies its result, and only when the tab has changed.
 *
 * Doesn't touch Code.gs. Uses its SF and DP settings, and sbFetch_ and
 * sbProps_ from supabase-backfill.
 *
 * RUN ORDER
 *   1. inspectShifts         read-only. Totals to the log, writes nothing
 *   2. pushShifts            the real thing
 *   3. installShiftsTrigger  runs it every hour
 *   4. installDailyShiftsTrigger  pulls from Deputy every morning, then copies
 * ===================================================================== */

var WS = { FN: "pushShifts", KEY: "SB_SHIFTS_HASH",
  HEAD: ["date", "venue", "kind", "area", "employee", "start", "end", "hours", "cost", "costed", "rate"] };

function wsRows_() {
  var tab = SpreadsheetApp.openById(SF.SPREADSHEET_ID).getSheetByName(DP.TAB);
  if (!tab) throw new Error("No " + DP.TAB + " tab.");
  var range = tab.getDataRange(), shown = range.getDisplayValues(), raw = range.getValues();
  var head = shown[0].map(function (h) { return String(h).trim().toLowerCase(); }), at = {};
  WS.HEAD.forEach(function (h) {
    at[h] = head.indexOf(h);
    if (at[h] < 0) throw new Error(DP.TAB + " has no " + h + " column. Nothing sent.");
  });
  var ids = {};
  sbFetch_("get", "venue_aliases?source=eq.deputy&select=alias,venue_id")
    .forEach(function (r) { ids[r.alias] = r.venue_id; });
  var out = [];
  for (var i = 1; i < shown.length; i++) {
    var t = shown[i], n = raw[i], day = t[at.date].trim();
    if (!day) continue;
    var venue = t[at.venue].trim();
    // Stop rather than skip: a dropped row would quietly understate wages.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Row " + (i + 1) + ": date not understood. Nothing sent.");
    if (!ids[venue]) throw new Error("Row " + (i + 1) + ": unknown venue " + venue + ". Nothing sent.");
    out.push({ d: day, v: ids[venue], k: t[at.kind].trim() || "shift", a: t[at.area].trim(), n: t[at.employee].trim(),
               s: wsTime_(t[at.start], i), e: wsTime_(t[at.end], i),
               h: Number(n[at.hours]) || 0, c: Number(n[at.cost]) || 0, b: t[at.costed].trim() || "pending",
               r: Number(n[at.rate]) ? String(n[at.rate]) : "" });
  }
  return out;
}

function wsTime_(v, i) {
  var m = String(v).trim();
  if (!m) return "";
  m = m.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) throw new Error("Row " + (i + 1) + ": time not understood. Nothing sent.");
  return ("0" + m[1]).slice(-2) + ":" + m[2];
}

/** Totals only. No names or pay per person in the log. */
function wsReport_(rows) {
  var by = {}, last = "";
  rows.forEach(function (r) { var b = by[r.b] || (by[r.b] = { n: 0, c: 0 }); b.n++; b.c += r.c; if (r.d > last) last = r.d; });
  Logger.log(rows.length + " shifts, newest " + last + ". " + Object.keys(by).sort().map(function (k) {
    return k + ": " + by[k].n + ", $" + by[k].c.toFixed(2); }).join(". "));
}

function inspectShifts() { wsReport_(wsRows_()); Logger.log("Read-only. Nothing written."); }

function pushShifts() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) { Logger.log("Busy. The next run will catch up."); return; }
  try {
    var rows = wsRows_();
    var hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(rows), Utilities.Charset.UTF_8));
    if (sbProps_().getProperty(WS.KEY) === hash) { Logger.log("No change since the last copy."); return; }
    sbFetch_("post", "rpc/replace_shifts", { p_rows: rows });
    sbProps_().setProperty(WS.KEY, hash);
    wsReport_(rows);
  } finally { lock.releaseLock(); }
}

function installShiftsTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === WS.FN) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger(WS.FN).timeBased().everyHours(1).create();
  Logger.log("Shifts will copy across every hour.");
}

/* Every morning around 5: pull from Deputy, then copy straight across. processDeputy gives up at
   once if another job holds the lock, which would lose the day without a word. This waits its
   turn, and fails loudly (Google emails the owner) if it never comes. */
function dailyShifts() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(180000)) throw new Error("Another job was running for 3 minutes. Deputy was not pulled today.");
  try { processDeputy_(); } finally { lock.releaseLock(); }
  pushShifts();
}

function installDailyShiftsTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "dailyShifts") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("dailyShifts").timeBased().everyDays(1).atHour(5).inTimezone("Australia/Hobart").create();
  Logger.log("Deputy will be pulled every morning between 5 and 6.");
}
