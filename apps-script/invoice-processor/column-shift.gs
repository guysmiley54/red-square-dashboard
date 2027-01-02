/**
 * COLUMN-SHIFT.GS — lines read one column out
 * Paste as a NEW file in the Invoice Processor Apps Script project, alongside Code.gs.
 * Code.gs calls normalizeShiftedLines_() once, straight after extraction and before
 * normalizeAlm_ and normalizeCatchWeight_, so they see the corrected line.
 *
 * WHAT WENT WRONG (Freshline Tasmania, five invoices 12 Jun - 23 Dec 2026, Cambridge)
 * A Freshline line prints:
 *   Code  | Product Description | Pick | Ord | Type | Qty Del  | Price | Total
 *   BB150 | BEEF BURGER 150G    |  70  | 70  | EACH | 70.00 EA | $2.75 | $192.50
 * The model sometimes slipped one of the extra count columns in after the quantity and left
 * the code off, so every later value landed one place along:
 *   unit "1" | unit_price "EA" | line_total 2.75 | item_code 192.5
 * 16 rows, $722.65 of product showing as $45.40 in every item view. The invoice totals were
 * right, so spend and COGS were not affected.
 *
 * WHAT THIS DOES, on every line of every invoice
 * A unit price that is a word (EA, KG, CTN) beside a unit that is a number is never a real
 * line, whoever the supplier is. Where that is seen, the values move back one place:
 *   unit <- the word, unit_price <- the "line total", line_total <- the "item code".
 * It is only done when qty x price then comes to the line total (within 2%). If it doesn't,
 * the line is left as read and the invoice marked CHECK.
 * The item code was never read, so it is taken from the last time this supplier sent the
 * same description - but only if that description has only ever had one code. Freshline's
 * two "Carton" lines share a description, so theirs stays blank.
 */

var CS = { WORD: /^[A-Za-z][A-Za-z .\/]{0,11}$/, TOL: 0.02 };

function csNum_(v) {
  if (typeof v === "number") return isFinite(v) ? v : null;
  var s = String(v === null || v === undefined ? "" : v).replace(/[$,\s]/g, "");
  return /^-?\d*\.?\d+$/.test(s) ? Number(s) : null;
}

function csGet_(li) {
  return Array.isArray(li) ? { d: li[0], q: li[1], u: li[2], p: li[3], t: li[4], c: li[5] }
                           : { d: li.description, q: li.qty, u: li.unit, p: li.unit_price, t: li.line_total, c: li.item_code };
}

function csSet_(li, u, p, t, c) {
  if (Array.isArray(li)) { li[2] = u; li[3] = p; li[4] = t; li[5] = c; }
  else { li.unit = u; li.unit_price = p; li.line_total = t; li.item_code = c; }
}

function csKey_(supplier, desc) {
  return String(supplier || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 12) + "|" +
         String(desc || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// supplier + description -> the one item code it has always had ("" when it has had several).
// Built once per run, and only from rows that are themselves sound.
var CS_CODE_CACHE = null;
function csCodes_() {
  if (CS_CODE_CACHE) return CS_CODE_CACHE;
  CS_CODE_CACHE = {};
  try {
    var data = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("InvoiceLines").getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      var r = data[i], code = String(r[3] === null || r[3] === undefined ? "" : r[3]).replace(/^'/, "").trim();
      if (!code || csNum_(r[7]) === null || csNum_(r[6]) !== null) continue;
      var k = csKey_(r[1], r[4]);
      if (!(k in CS_CODE_CACHE)) CS_CODE_CACHE[k] = code;
      else if (CS_CODE_CACHE[k] !== code) CS_CODE_CACHE[k] = "";
    }
  } catch (e) { /* no history - the code stays blank */ }
  return CS_CODE_CACHE;
}

// Returns null for a normal line, else { ok, u, p, t } with ok false when it can't be settled.
function csJudge_(it) {
  if (typeof it.p !== "string" || !CS.WORD.test(it.p.trim()) || csNum_(it.u) === null) return null;
  var q = csNum_(it.q), p = csNum_(it.t), t = csNum_(it.c);
  if (q === null || p === null) return { ok: false };
  var blank = it.c === null || it.c === undefined || String(it.c).trim() === "";
  if (t === null) {
    // No total was read at all. Only a free line (price 0) can be settled without one.
    if (!blank || p !== 0) return { ok: false };
    t = 0;
  }
  if (Math.abs(q * p - t) > Math.max(0.06, Math.abs(t) * CS.TOL)) return { ok: false };
  return { ok: true, u: it.p.trim(), p: p, t: t };
}

function normalizeShiftedLines_(j, notes) {
  if (!j || !j.items || !j.items.length) return;
  var fixed = 0, stuck = 0, codes = null;
  j.items.forEach(function (li) {
    if (!li) return;
    var it = csGet_(li), v = csJudge_(it);
    if (!v) return;
    if (!v.ok) { stuck++; return; }
    if (!codes) codes = csCodes_();
    csSet_(li, v.u, v.p, v.t, codes[csKey_(j.supplier, it.d)] || "");
    fixed++;
  });
  if (fixed && notes) notes.push(fixed + " line(s) read one column out, put back");
  if (stuck) {
    j.force_check = true;
    if (notes) notes.push(stuck + " line(s) look one column out and could not be settled");
  }
}
