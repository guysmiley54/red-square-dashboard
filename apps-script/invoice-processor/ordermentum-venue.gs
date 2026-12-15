/**
 * ordermentum-venue.gs - which café an Ordermentum order is for.
 *
 * Doppio orders placed through Ordermentum (notifications@ordermentum.com, OMO refs, no PDF)
 * all come from one Ordermentum account. Every venue's confirmation carries the same
 * "RED SQUARE CAFE / Must Have Site Reference, Hobart TAS 7170" address, phone and retailer
 * ID, so nothing in the email says which café ordered. Address matching found no venue
 * name and fell through to DEFAULT_VENUE, so every order landed on Glenorchy until the
 * Doppio tax invoice (which prints the real delivery address) superseded it a few days
 * later. On 15 Dec 2026 that put $2,353 of Cambridge and Luma orders on Glenorchy HQ.
 *
 * Instead, the venue comes from what is on the order. For each line, each venue that has
 * bought that product from Doppio in the last 12 weeks scores by how close the ordered qty
 * is to that venue's usual qty (Glenorchy takes ~38kg of Woolloomooloo at a time,
 * Cambridge ~18kg) times the square root of its share of those orders, weighted by the
 * line's $ value. Highest score wins.
 * Backtest 16 Dec 2026 on 231 Doppio tax invoices: right site (Glenorchy vs Cambridge/Luma)
 * 225 times, exact venue 214. When the winner has under 60% of the score the row is still
 * written to that venue but flagged CHECK. It is only a stopgap either way: the tax
 * invoice supersedes the order row and carries the real venue.
 */

var OM_VENUE = {
  SENDER: /ordermentum\.com/i,
  SUPPLIERS: /doppio/i,
  WINDOW_DAYS: 84,
  MIN_CONFIDENCE: 0.6
};

/** True for an Ordermentum order from a supplier this file handles. */
function isOrdermentumOrder_(j, fromEmail) {
  return OM_VENUE.SENDER.test(String(fromEmail || "")) && OM_VENUE.SUPPLIERS.test(String(j.supplier || ""));
}

/** Product key that ignores Ordermentum's pack suffixes ("...-1KG(6)") and spacing/case. */
function omKey_(desc) {
  return String(desc || "").toLowerCase().replace(/\(\s*\d+\s*\)/g, "").replace(/[^a-z0-9]+/g, "");
}

function omMedian_(a) {
  var s = a.slice().sort(function (x, y) { return x - y; });
  return s[Math.floor(s.length / 2)];
}

/**
 * Per product, per venue: the quantities each venue bought on real tax invoices from this
 * supplier in the WINDOW_DAYS before asOf. Ordermentum rows and superseded rows are left out.
 */
function omHistory_(sheets, supplierRe, asOf) {
  var invVals = sheets.inv.getDataRange().getValues();
  var from = new Date(asOf.getTime() - OM_VENUE.WINDOW_DAYS * 864e5);
  var keep = {};
  for (var i = 1; i < invVals.length; i++) {
    var r = invVals[i];
    if (String(r[10]) !== "invoice" || !supplierRe.test(String(r[2]))) continue;
    var no = String(r[3]).replace(/^'/, "").trim();
    if (!no || /^OMO/i.test(no)) continue;
    var d = r[4] instanceof Date ? r[4] : new Date(String(r[4]));
    if (isNaN(d) || d < from || d > asOf) continue;
    keep[no] = true;
  }
  var linVals = sheets.lin.getDataRange().getValues();
  var st = {};
  for (var k = 1; k < linVals.length; k++) {
    var L = linVals[k];
    var n = String(L[0]).replace(/^'/, "").trim();
    if (!keep[n] || !supplierRe.test(String(L[1]))) continue;
    var q = Number(L[5]) || 0;
    if (q <= 0) continue;
    var key = omKey_(L[4]), v = String(L[2]);
    st[key] = st[key] || {};
    (st[key][v] = st[key][v] || []).push(q);
  }
  return st;
}

/**
 * Score an order's items against the history. items: [{d, q, t}]. Returns
 * { venue, confidence, scores } or null when no line has history.
 */
function omScore_(items, st) {
  var sc = {}, any = false;
  items.forEach(function (l) {
    var q = Number(l.q) || 0, s = st[omKey_(l.d)];
    if (q <= 0 || !s) return;
    var n = 0, v;
    for (v in s) n += s[v].length;
    var w = Math.max(Number(l.t) || 0, 1);
    for (v in s) {
      var close = Math.exp(-Math.abs(Math.log(q / omMedian_(s[v]))));
      sc[v] = (sc[v] || 0) + w * close * Math.sqrt(s[v].length / n);
      any = true;
    }
  });
  if (!any) return null;
  var best = null, sum = 0;
  for (var v2 in sc) { sum += sc[v2]; if (!best || sc[v2] > sc[best]) best = v2; }
  return { venue: best, confidence: sc[best] / sum, scores: sc };
}

/**
 * Venue for an Ordermentum order, or null to leave the normal rules in charge. Sets
 * j.force_check when the call is a close one or there was no history to go on.
 */
function venueFromOrderHistory_(sheets, j, items) {
  var asOf = new Date();
  var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(j.invoice_date || ""));
  if (dm) asOf = new Date(+dm[1], +dm[2] - 1, +dm[3]);
  var res = omScore_(items, omHistory_(sheets, OM_VENUE.SUPPLIERS, asOf));
  if (!res) { j.force_check = true; return null; }
  if (res.confidence < OM_VENUE.MIN_CONFIDENCE) j.force_check = true;
  return res.venue;
}

/**
 * READ-ONLY: what venue the rule gives each Ordermentum row in the Invoices tab from
 * fromDate on, against the venue it currently has. Changes nothing.
 */
function testOrdermentumVenue(fromDate) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheets = { inv: ss.getSheetByName("Invoices"), lin: ss.getSheetByName("InvoiceLines") };
  var since = new Date(fromDate || Date.now() - 28 * 864e5);
  var inv = sheets.inv.getDataRange().getValues();
  var lin = sheets.lin.getDataRange().getValues();
  for (var i = 1; i < inv.length; i++) {
    var no = String(inv[i][3]).replace(/^'/, "").trim();
    if (!/^OMO/i.test(no) || !(inv[i][0] >= since)) continue;
    var items = lin.filter(function (L) { return String(L[0]).replace(/^'/, "").trim() === no; })
      .map(function (L) { return { d: L[4], q: L[5], t: L[8] }; });
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(inv[i][4]));
    var asOf = dm ? new Date(+dm[1], +dm[2] - 1, +dm[3]) : new Date();
    var res = omScore_(items, omHistory_(sheets, OM_VENUE.SUPPLIERS, asOf));
    Logger.log(no + "  now=" + inv[i][1] + "  rule=" + (res ? res.venue + " (" +
      Math.round(res.confidence * 100) + "%)" : "no history") + "  type=" + inv[i][10]);
  }
}
