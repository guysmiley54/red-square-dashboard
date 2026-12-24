/* =====================================================================
 * ROSTER REFRESH BUTTON   (new file in the Sales Feed project)
 * NOT INSTALLED. This project already has a doGet (the POS risk page), and one web app
 * serves both. Check who that page is open to before deploying this.
 *
 * Lets Roster Check pull the latest roster from Deputy straight away, instead of
 * waiting for the 30-minute timer. It returns "ok" and nothing else.
 *
 * The page sends the person's own sign-in. This asks Supabase who that is and only
 * carries on for the owner or someone in team_access. No password lives in the page.
 *
 * INSTALL (after deputy-rosters.gs is running)
 *   Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone
 *   Put the /exec address in CFG.refresh in roster-check.html.
 * ===================================================================== */

var RR = {
  URL: "https://avnxhtuopruolpwzmgdl.supabase.co",
  KEY: "sb_publishable_dW2KhuWWDywkwq05c191IA_3H6AePfc",  // the public key, not the service one
  GAP: 45   // seconds between pulls, so tapping twice doesn't hammer Deputy
};

function doPost(e) {
  function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
  try {
    var token = JSON.parse(e.postData.contents).token;
    if (!rrAllowed_(token)) return reply({ ok: false, error: "not allowed" });
    var cache = CacheService.getScriptCache();
    if (cache.get("rr_recent")) return reply({ ok: true, recent: true });
    var before = sbProps_().getProperty("SB_ROSTER_LAST_RUN");
    pushRosters();
    // pushRosters steps aside quietly when another job is running, so check it really ran
    if (sbProps_().getProperty("SB_ROSTER_LAST_RUN") === before) return reply({ ok: false, error: "busy" });
    cache.put("rr_recent", "1", RR.GAP);
    return reply({ ok: true });
  } catch (err) {
    Logger.log("Roster refresh failed: " + err);
    return reply({ ok: false, error: "failed" });
  }
}

function rrAllowed_(token) {
  if (typeof token !== "string" || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return false;
  var r = UrlFetchApp.fetch(RR.URL + "/auth/v1/user", {
    headers: { apikey: RR.KEY, Authorization: "Bearer " + token }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return false;
  var id = JSON.parse(r.getContentText()).id;
  if (!/^[0-9a-f-]{36}$/.test(id || "")) return false;
  var u = sbFetch_("get", "app_users?select=role&user_id=eq." + id) || [];
  if (!u.length) return false;
  if (u[0].role === "owner") return true;
  return (sbFetch_("get", "team_access?select=area&user_id=eq." + id) || []).length > 0;
}
