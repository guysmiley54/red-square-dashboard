/**
 * ALM-QUANTITIES.GS — ALM / Metcash liquor invoices: bottles, cases and the right money column
 * Paste as a NEW file in the Invoice Processor Apps Script project, alongside Code.gs.
 * Code.gs calls normalizeAlm_() once, straight after extraction.
 *
 * WHAT WENT WRONG (invoice 56628, 11 Nov 2026)
 * An ALM line prints, left to right:
 *   PACK | QTY ORDER | QTY DELIVER | BASE COST | CASE COST | TOTAL COST | TOTAL GST | LUC EXCL. GST
 *    12  |    .1     |     .1      |  537.24   |  591.12   |   49.26    |   4.48    |    44.78
 * The quantity is cases.units, so ".1" is ONE BOTTLE, not a tenth of anything. BASE COST and
 * CASE COST are per-case prices printed on every line whatever was delivered. TOTAL COST is
 * the only column that was charged.
 * On 56628 the model took CASE COST as the line total and worked the unit price from it:
 * $591.12 / 0.1 = $5,911.20 for a bottle of tequila that cost $49.26. The invoice total
 * ($211.65) was right, so spend was never affected, but every product view was.
 * Even when the columns were read correctly the sheet held "0.1 at $537.24", which is not a
 * quantity or a price anyone buys at.
 *
 * WHAT THIS DOES
 * The prompt now asks for those columns as printed and nothing worked out. The arithmetic
 * happens here:
 *   singles  ".3"   -> qty 3,  unit ea,   unit_price = BASE COST / PACK
 *   cases    "2"    -> qty 2,  unit case, unit_price = BASE COST
 *   mixed    "1.2"  -> qty PACK + 2, unit ea, unit_price = BASE COST / PACK
 * unit_price is ex GST in every case, the same basis as the case lines already in the sheet
 * and as the invoice's own LUC column.
 * Each line total is then checked against units x BASE COST / PACK, plus GST (and WET on
 * wine). A line that
 * carries CASE COST instead is put back to that figure and the invoice is marked CHECK,
 * because the figure is worked out, not read, and can be a cent or two off the print.
 * Anything else that does not add up is left as read and marked CHECK.
 *
 * ONE-OFF, for the rows already in the sheet:
 *   almQtyAudit   — lists what almQtyFix would change. Writes nothing.
 *   almQtyFix     — rewrites old "0.1 of a case" rows as bottles.
 */

var ALM = {
  GST: 1.1,
  // BASE COST carries excise (spirits, beer) but NOT wine equalisation tax, which is added
  // on the way to TOTAL COST: Tatachilla Sauv Blanc, base 61.48, charged 87.29 = x 1.29 x 1.1.
  WET: 1.29,
  TOL: 0.02,                 // a line total within 2% of the expected figure is the same figure
  // Cartons the one-off fix will believe. Kept to the sizes spirits, wine and mixers really
  // come in: with 10 allowed, 56628's vodka (0.2 @ 2671.20 = 587.76, both figures wrong)
  // "fitted" a carton of 10 and would have become 2 bottles at $267.
  PACKS: [4, 6, 12, 24]
};

function isAlm_(supplier) {
  return /\balm\b|australian liquor mark|metcash/i.test(String(supplier || ""));
}

function almRound2_(n) { return Math.round(n * 100) / 100; }

function almNear_(a, b) {
  return Math.abs(a - b) <= Math.max(0.1, Math.abs(b) * ALM.TOL);
}

/**
 * One line, as [description, qty, unit, unit_price, line_total, item_code, line_cdl, pack].
 * Returns { item, state } where state is "ok", "repaired" (line total was CASE COST) or
 * "check" (could not be made sense of; left as read).
 */
function almLine_(li) {
  var a = Array.isArray(li)
    ? li.slice()
    : [li.description, li.qty, li.unit, li.unit_price, li.line_total, li.item_code, li.line_cdl, li.pack];
  var raw = String(a[1] === null || a[1] === undefined ? "" : a[1]).trim();
  var m = /^(\d*)(?:\.(\d+))?$/.exec(raw);
  if (!m || raw === "" || raw === ".") return { item: a, state: "check" };

  var cases = Number(m[1]) || 0;
  var singles = m[2] ? Number(m[2]) : 0;
  var pack = Number(a[7]) || 0;
  var base = Number(a[3]) || 0;      // BASE COST: per case, ex GST
  var total = Number(a[4]) || 0;
  if (!cases && !singles) { a[1] = 0; return { item: a, state: "ok" }; }   // ordered, none delivered

  var units, expected;     // expected: what was delivered at BASE COST, before WET and GST
  if (singles > 0) {
    if (!(pack > 1) || singles >= pack) {
      // Bottles with no usable pack size: the count is still known for a singles-only line,
      // the per-bottle price is not. Take it from the line and have a person look.
      if (cases) return { item: a, state: "check" };
      a[1] = singles; a[2] = "ea";
      a[3] = total ? almRound2_(total / singles / ALM.GST) : a[3];
      return { item: a, state: "check" };
    }
    units = cases * pack + singles;
    a[1] = units; a[2] = "ea"; a[3] = almRound2_(base / pack);
    expected = units * base / pack;
  } else {
    a[1] = cases;
    if (!String(a[2] || "").trim()) a[2] = "case";
    expected = cases * base;
  }
  if (!(base > 0)) return { item: a, state: "check" };

  // Charged as expected: plus GST, plus WET and GST (wine), or neither (a GST-free line).
  var taxes = [ALM.GST, ALM.GST * ALM.WET, 1], k;
  for (k = 0; k < taxes.length; k++) {
    if (almNear_(total, expected * taxes[k])) return { item: a, state: "ok" };
  }
  // The 56628 misread: CASE COST (one full case, taxes in) sitting where TOTAL COST belongs.
  for (k = 0; k < 2; k++) {
    if (almNear_(total, base * taxes[k])) {
      a[4] = almRound2_(expected * taxes[k]);
      return { item: a, state: "repaired" };
    }
  }
  return { item: a, state: "check" };
}

/**
 * Rewrites j.items in place for an ALM invoice. No-op for every other supplier.
 * Sets j.force_check when any line was repaired or could not be verified, so the row
 * lands as CHECK however the totals happen to add up.
 */
function normalizeAlm_(j, notes) {
  if (!j || !isAlm_(j.supplier) || !j.items || !j.items.length) return;
  var repaired = 0, check = 0;
  j.items = j.items.map(function (li) {
    var r = almLine_(li);
    if (r.state === "repaired") repaired++;
    else if (r.state === "check") check++;
    return r.item;
  });
  if (repaired || check) {
    j.force_check = true;
    if (notes) notes.push("ALM " + (j.invoice_number || "?") + ": " +
      (repaired ? repaired + " line total(s) read from CASE COST, recalculated" : "") +
      (repaired && check ? "; " : "") +
      (check ? check + " line(s) could not be verified" : "") + " - marked CHECK");
  }
}

// ------------------------------------------------------------------ one-off: old rows

/**
 * Old rows hold a single bottle as qty 0.1 at the per-case price. The pack size was never
 * stored, but it falls out of the line itself: price x 1.1 x bottles / line total. A row is
 * only touched when that lands on a real carton size and the line agrees to within 2%, so
 * a row whose line total was misread (56628) is listed, not guessed at.
 */
function almQtyPlan_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("InvoiceLines");
  var data = sh.getDataRange().getValues();
  var fix = [], skip = [];
  for (var i = 1; i < data.length; i++) {
    var r = data[i], qty = Number(r[5]), price = Number(r[7]), total = Number(r[8]);
    if (!isAlm_(r[1]) || !(Math.abs(qty) > 0 && Math.abs(qty) < 1)) continue;
    var sign = qty < 0 ? -1 : 1;                       // credit notes carry negative qty and total
    var bottles = Math.round(Math.abs(qty) * 10);
    var label = "row " + (i + 1) + "  " + r[0] + "  " + r[4] + "  qty " + qty + " @ " + price + " = " + total;
    if (Math.abs(Math.abs(qty) * 10 - bottles) > 0.001 || !(price > 0) || !(Math.abs(total) > 0)) { skip.push(label); continue; }
    // Spirits first (GST only), then wine (WET and GST). Whichever lands on a real carton size.
    var pack = 0, taxes = [ALM.GST, ALM.GST * ALM.WET];
    for (var k = 0; k < taxes.length && !pack; k++) {
      var guess = Math.round(price * taxes[k] * bottles / Math.abs(total));
      // A line total equal to one full case is the CASE COST misread, not bottles x price:
      // 48168 held 2 bitters at 480 = 528, which "fits" a carton of 2 and is nothing of the kind.
      if (almNear_(Math.abs(total), price * taxes[k])) { pack = 0; break; }
      if (guess > bottles && ALM.PACKS.indexOf(guess) !== -1 && almNear_(Math.abs(total), bottles * price / guess * taxes[k])) pack = guess;
    }
    if (!pack) { skip.push(label); continue; }
    fix.push({ row: i + 1, qty: sign * bottles, unit: "ea", price: almRound2_(price / pack),
               label: label + "  ->  " + (sign * bottles) + " ea @ " + almRound2_(price / pack) + " (pack " + pack + ")" });
  }
  return { sheet: sh, fix: fix, skip: skip };
}

function almQtyAudit() {
  var p = almQtyPlan_();
  Logger.log("WOULD CHANGE " + p.fix.length + " row(s):\n" + p.fix.map(function (f) { return f.label; }).join("\n"));
  Logger.log("LEFT ALONE, fix by hand against the PDF - " + p.skip.length + " row(s):\n" + p.skip.join("\n"));
}

function almQtyFix() {
  var p = almQtyPlan_();
  p.fix.forEach(function (f) {
    p.sheet.getRange(f.row, 6, 1, 3).setValues([[f.qty, f.unit, f.price]]);   // qty, unit, unit_price
  });
  Logger.log("Changed " + p.fix.length + " row(s). Left alone: " + p.skip.length + "\n" + p.skip.join("\n"));
}
