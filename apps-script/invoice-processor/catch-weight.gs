/**
 * CATCH-WEIGHT.GS — lines priced by the kilo, delivered by the carton
 * Paste as a NEW file in the Invoice Processor Apps Script project, alongside Code.gs.
 * Code.gs calls normalizeCatchWeight_() once, straight after extraction (after normalizeAlm_).
 *
 * WHAT WENT WRONG (PFD invoice LX299310, 9 Dec 2026, Red Square Glenorchy)
 * A PFD random-weight line prints:
 *   UM | Qty Ordered | Qty Supplied | Price | Net Value
 *   KG |    1.00     |    17.40     | 13.50 |  234.90
 * One carton was ordered; 17.4 kg was delivered and charged at $13.50/kg. The model took
 * Qty Ordered (1) and the line value as the price, so the sheet held "1 kg @ $234.90" and
 * Price Creep showed pork collar up 1,640% — $221.40 of rise that never happened. The
 * invoice total was right, so spend and COGS were not affected; every product view was.
 * The same thing has happened before in a milder form: qty 1 with the right $/kg but the
 * real line total (LV283334 pork collar, three PFD brie lines).
 *
 * WHAT THIS DOES, on every kg line of every invoice
 *   1. qty x price does not come to the line total (more than 2% out) and the price is
 *      positive -> the quantity is the thing that is wrong: qty = line total / price.
 *   2. qty x price DOES come to the line total, qty is a whole number, and the price is more
 *      than 2.5x the last $/kg paid for the same product (same supplier + item code) -> the
 *      price is a line
 *      value: price = that last $/kg, qty = line total / price. Invoice marked CHECK.
 *   3. Neither can be settled (a random-weight line at exactly 1 kg with no history) ->
 *      left as read and marked CHECK so it surfaces in the explorer.
 *   4. COUNT LINES, Manna only (see CW.COUNT_SUPPLIERS): qty 1 with the price equal to the
 *      line total, where the line total is an exact whole number of the last unit price
 *      paid -> qty = that number, price = the unit price, unit "ea". Invoice marked CHECK.
 * A qty of 0 is left alone (re-bills and recharges that were not a delivery).
 * The line total is never changed, so invoice totals and spend are untouched.
 *
 * WHY MANNA (added 12 Dec 2026)
 * A Manna line prints: No. of Units 15 | Cost Per Qty $7.45 | Unit Qty 1 | Total $111.75.
 * The model sometimes took "Unit Qty 1" as the quantity and the total as the price, so 12
 * brioche loaves landed as "1 pack @ $89.40" (20 rows since July). Price Creep then showed
 * brioche and raisin "falling" 92% - $2,433 of savings that never happened.
 * Rule 4 is kept to a named supplier on purpose: run across every supplier it would also
 * "repair" Onepac cartons (1 CTN @ $65.92 really is one carton) and Supagas surcharges.
 *
 * ONE-OFF, for rows already in the sheet:
 *   catchWeightAudit — lists what catchWeightFix would change. Writes nothing.
 *   catchWeightFix   — applies rules 1 and 2 to old InvoiceLines rows.
 */

var CW = {
  TOL: 0.02,          // qty x price within 2% of the line total is the same figure
  JUMP: 2.5,          // a $/kg this many times the last one paid is a line value, not a price
  UNIT: /^\s*(kg|kgs|kilo|kilos|kilogram|kilograms)\s*$/i,
  // Random-weight markers in supplier descriptions: PFD "R/W", "AV12K", "AV 1K(2)"
  RANDOM: /\bR\/W\b|\bAV\s?\d/i,
  // Suppliers whose invoices print a "Unit Qty 1" column beside the real count (rule 4)
  COUNT_SUPPLIERS: /manna/i
};

function cwRound_(n, dp) { var f = Math.pow(10, dp); return Math.round(n * f) / f; }

function cwItem_(li) {
  return Array.isArray(li)
    ? { d: li[0], q: Number(li[1]), u: li[2], p: Number(li[3]), t: Number(li[4]), c: li[5] }
    : { d: li.description, q: Number(li.qty), u: li.unit, p: Number(li.unit_price), t: Number(li.line_total), c: li.item_code };
}

function cwSet_(li, q, p, u) {
  if (Array.isArray(li)) { li[1] = q; li[3] = p; if (u) li[2] = u; }
  else { li.qty = q; li.unit_price = p; if (u) li.unit = u; }
}

function cwKey_(supplier, code) {
  return String(supplier || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 12) + "|" +
         String(code || "").replace(/^'/, "").replace(/^0+/, "").trim();
}

// Last unit price paid per supplier + item code ($/kg for kg lines, $/each for Manna), built
// once per run from InvoiceLines. Only rows that are internally consistent (qty x price =
// total, qty not a bare 1) count as a reference, so a bad row can never become the yardstick.
var CW_REF_CACHE = null;
function cwRefPrices_() {
  if (CW_REF_CACHE) return CW_REF_CACHE;
  CW_REF_CACHE = {};
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("InvoiceLines");
    var data = sh.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      var r = data[i], q = Math.abs(Number(r[5])), p = Number(r[7]), t = Math.abs(Number(r[8]));
      if (!(CW.UNIT.test(String(r[6])) || CW.COUNT_SUPPLIERS.test(String(r[1]))) ||
          !r[3] || !(p > 0) || !(q > 0) || q === 1) continue;
      if (Math.abs(q * p - t) > Math.max(0.06, t * CW.TOL)) continue;
      CW_REF_CACHE[cwKey_(r[1], r[3])] = p;     // later rows overwrite: last price paid wins
    }
  } catch (e) { /* no reference prices - rules 1 and 3 still run */ }
  return CW_REF_CACHE;
}

// Rule 4: a count line read as "1 @ line total" (Manna). Returns null when it doesn't apply.
function cwCount_(supplier, it, ref) {
  if (!CW.COUNT_SUPPLIERS.test(String(supplier || "")) || CW.UNIT.test(String(it.u || ""))) return null;
  var q = it.q, p = it.p, t = it.t, at = Math.abs(t);
  if (Math.abs(q) !== 1 || !(p > 0) || Math.abs(p - at) >= 0.01) return null;
  var last = ref ? ref[cwKey_(supplier, it.c)] : 0;
  // A pair counts: 2 Manna loaves read as "1 @ $8.70" is the same mistake. The exact
  // whole-number test below is what makes this safe, not the size of the jump.
  if (!(last > 0) || p < last * 1.9) return null;
  var k = at / last, n = Math.round(k);
  if (n < 2 || Math.abs(k - n) > 0.005 * k) return null;   // must be a whole number of units
  var sign = t < 0 ? -1 : 1;
  return { state: "repaired", q: sign * n, p: last, u: "ea",
           why: q + " @ $" + p + " -> " + n + " @ $" + last + " (Unit Qty column read as the count)" };
}

// Returns { state: "ok" | "repaired" | "check", q, p, why } (and u when the unit changes)
function cwJudge_(supplier, it, ref) {
  var q = it.q, p = it.p, t = it.t, out = { state: "ok", q: q, p: p, why: "" };
  var count = cwCount_(supplier, it, ref);
  if (count) return count;
  if (!CW.UNIT.test(String(it.u || "")) || !(Math.abs(t) > 0) || !(p > 0)) return out;
  var sign = t < 0 ? -1 : 1, at = Math.abs(t), aq = Math.abs(q) || 0;

  // qty 0 is deliberate: re-bills and price recharges that were not a delivery
  if (!(aq > 0)) return out;

  // Rule 1: the arithmetic doesn't close -> the quantity is wrong
  if (Math.abs(aq * p - at) > Math.max(0.06, at * CW.TOL)) {
    out.q = sign * cwRound_(at / p, 3);
    out.state = "repaired";
    out.why = "qty " + q + " -> " + out.q + " kg (line total / $/kg)";
    return out;
  }

  // Rule 2: the arithmetic closes but the "price" is a line value
  var last = ref ? ref[cwKey_(supplier, it.c)] : 0;
  // Only on a whole-number qty: cartons or pieces counted where kilos belonged. A fractional
  // qty (0.5 kg of ginger at $16) is a weight someone read, so it is left alone.
  if (last > 0 && p > last * CW.JUMP && Math.abs(aq - Math.round(aq)) < 1e-9) {
    out.p = last;
    out.q = sign * cwRound_(at / last, 3);
    out.state = "repaired";
    out.why = q + " @ $" + p + " -> " + out.q + " kg @ $" + last + "/kg (last price paid)";
    return out;
  }

  // Rule 3: a random-weight product at a bare 1 kg with the price equal to the line total
  if (aq === 1 && Math.abs(p - at) < 0.01 && CW.RANDOM.test(String(it.d || ""))) {
    out.state = "check";
    out.why = "random-weight line read as exactly 1 kg - check the delivered weight";
  }
  return out;
}

function normalizeCatchWeight_(j, notes) {
  if (!j || !j.items || !j.items.length) return;
  var hasKg = j.items.some(function (li) { return CW.UNIT.test(String(cwItem_(li).u || "")); });
  if (!hasKg && !CW.COUNT_SUPPLIERS.test(String(j.supplier || ""))) return;
  var ref = cwRefPrices_(), msgs = [], check = false;
  j.items.forEach(function (li) {
    var it = cwItem_(li), r = cwJudge_(j.supplier, it, ref);
    if (r.state === "ok") return;
    if (r.state === "repaired") cwSet_(li, r.q, r.p, r.u);
    // Rule 1 is plain arithmetic on printed figures, so it doesn't need a human. Rule 2 uses
    // a price from history and rule 3 settles nothing, so both put the invoice on CHECK.
    if (r.state === "check" || r.p !== it.p) check = true;
    msgs.push(String(it.d || "").slice(0, 40) + ": " + r.why);
  });
  if (check) j.force_check = true;
  if (msgs.length && notes) notes.push("Catch-weight " + (j.invoice_number || "?") + ": " + msgs.join("; ") + (check ? " - marked CHECK" : ""));
}

// ------------------------------------------------------------------ one-off: old rows

function catchWeightPlan_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("InvoiceLines");
  var data = sh.getDataRange().getValues();
  var ref = cwRefPrices_(), plan = [];
  for (var i = 1; i < data.length; i++) {
    var r = data[i];
    var it = { d: r[4], q: Number(r[5]), u: r[6], p: Number(r[7]), t: Number(r[8]), c: r[3] };
    var res = cwJudge_(r[1], it, ref);
    if (res.state === "ok") continue;
    plan.push({ row: i + 1, state: res.state, q: res.q, p: res.p, u: res.u,
      label: "row " + (i + 1) + "  " + r[0] + "  " + r[1] + "  " + r[4] + "  " + res.why });
  }
  return { sh: sh, plan: plan };
}

function catchWeightAudit() {
  var out = catchWeightPlan_().plan;
  Logger.log(out.length ? out.map(function (x) { return "[" + x.state + "] " + x.label; }).join("\n") : "Nothing to fix.");
}

function catchWeightFix() {
  var res = catchWeightPlan_(), n = 0;
  res.plan.forEach(function (x) {
    if (x.state !== "repaired") return;
    res.sh.getRange(x.row, 6).setValue(x.q);   // qty
    res.sh.getRange(x.row, 8).setValue(x.p);   // unit_price
    if (x.u) res.sh.getRange(x.row, 7).setValue(x.u);   // unit
    n++;
  });
  Logger.log(n + " row(s) fixed.\n" + res.plan.map(function (x) { return "[" + x.state + "] " + x.label; }).join("\n"));
}
