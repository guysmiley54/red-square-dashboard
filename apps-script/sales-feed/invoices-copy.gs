/* =====================================================================
 * INVOICES AND LISTS -> SUPABASE   (new file in the Sales Feed project)
 *
 * Copies these across every hour, and only what has changed:
 *   BG Ops Data    Invoices, InvoiceLines, and the small lists in IC.TABS
 *   BG Sales Data  Overrides and ItemMap
 *   The two weekly sales and wages form sheets (IC.WEEKLY)
 * The Sheets stay the originals. This never writes to a Sheet and never
 * touches the invoice processor.
 *
 * It lives in this project because the Supabase key is already here, so
 * the key isn't copied to a second place. Uses SF, and sbFetch_ and
 * sbProps_ from supabase-backfill.
 *
 * It doesn't take the script lock, so it can't hold up the sales feed.
 * The database makes two copies at once wait for each other.
 *
 * RUN ORDER
 *   1. inspectInvoices       read-only. Totals to the log, writes nothing
 *   2. pushSheets            the real thing
 *   3. installSheetsTrigger  runs it every hour
 * ===================================================================== */

var IC = {
  OPS: "1bICxitr-CyU7VF8TLKIZgw7gV2WTKur9AptfmskQNK4",   // BG Ops Data
  FN: "pushSheets", KEY: "SB_COPY_",
  INV: ["scanned", "venue", "supplier", "invoice_number", "invoice_date", "subtotal", "gst", "freight", "total",
        "category", "type", "status", "source", "pdf_url", "cdl", "order_ref"],
  LIN: ["invoice_number", "supplier", "venue", "item_code", "description", "qty", "unit", "unit_price", "line_total"],
  // Columns each list must have. Without them it isn't that list, or an import hasn't loaded.
  TABS: { SupplierConfig: ["supplier", "merge_into"], ProductMerge: ["supplier", "match", "into"],
          ManualPurchases: ["date", "shop", "venue", "amount"], Sales: ["date", "venue", "sales"],
          StaffInvoices: ["date", "venue", "supplier", "amount"], FixedCosts: ["name", "basis", "amount"] },
  // The weekly sales and wages forms, one response sheet per site. The pages read them by position
  // (week ending, then sales and wages per venue), so only those first columns go across.
  WEEKLY: [{ name: "WeeklyCambridge", id: "10e898xL_QX9THVnxE3UJPdIe5uY7qBvC6PJfdn4k6qQ", gid: 345653728, cols: 6 },
           { name: "WeeklyGlenorchy", id: "1WQF6KzCH8JqV3q2ssr0RE8Qsn1fwF6lI6g0NAoMLWUo", gid: 369747867, cols: 4 }]
};

/** A tab as shown and as stored, with the place of each named column. Stops if one is missing. */
function icTab_(ss, name, need) {
  var tab = ss.getSheetByName(name);
  if (!tab) throw new Error("No " + name + " tab. Nothing sent.");
  var range = tab.getDataRange(), shown = range.getDisplayValues(), at = {};
  var head = shown[0].map(function (h) { return String(h).trim().toLowerCase(); });
  need.forEach(function (h) {
    at[h] = head.indexOf(h);
    if (at[h] < 0) throw new Error(name + " has no " + h + " column. Nothing sent.");
  });
  return { shown: shown, raw: range.getValues(), at: at };
}

function icBlank_(row) { return row.every(function (c) { return String(c).trim() === ""; }); }

/** Money and quantities come from the stored value: the shown one may be rounded. */
function icNum_(v, where, optional) {
  if (typeof v === "number" && isFinite(v)) return v;
  var s = String(v === null || v === undefined ? "" : v).replace(/[$,\s]/g, "");
  if (/^-?\d*\.?\d+$/.test(s)) return Number(s);
  if (optional) return null;
  if (s === "") return 0;
  throw new Error(where + ": number not understood. Nothing sent.");
}

/** yyyy-mm-dd or d/m/yy(yy), with or without a time. "" when it can't be read. */
function icDate_(v) {
  var s = String(v).trim(), m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]|$)/), y, mo, d;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else {
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?:\s|$)/);
    if (!m) return "";
    y = +m[3]; if (y < 100) y += 2000; mo = +m[2]; d = +m[1];
  }
  var t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : "";
}

function icStamp_(v, where) {
  var day = icDate_(v), t = String(v).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/);
  if (!day) throw new Error(where + ": scanned time not understood. Nothing sent.");
  return day + " " + (t ? ("0" + t[1]).slice(-2) + ":" + t[2] + ":" + (t[3] || "00") : "00:00:00");
}

function icInvoices_() {
  var ss = SpreadsheetApp.openById(IC.OPS), out = { inv: [], lin: [], noDate: 0, noPrice: 0, lost: 0 };
  // Lines first: an invoice written in between then shows without lines until the next copy,
  // and never lines without an invoice.
  var L = icTab_(ss, "InvoiceLines", IC.LIN), V = icTab_(ss, "Invoices", IC.INV), i, t, n, at, w;
  for (i = 1, at = V.at; i < V.shown.length; i++) {
    t = V.shown[i]; n = V.raw[i]; w = "Invoices row " + (i + 1);
    if (icBlank_(t)) continue;
    var day = icDate_(t[at.invoice_date]);
    if (!day) out.noDate++;
    out.inv.push([i + 1, icStamp_(t[at.scanned], w), t[at.venue].trim(), t[at.supplier], t[at.invoice_number], day,
      icNum_(n[at.subtotal], w), icNum_(n[at.gst], w), icNum_(n[at.freight], w), icNum_(n[at.total], w),
      t[at.category], t[at.type].trim() || "invoice", t[at.status], t[at.source], t[at.pdf_url].trim(), icNum_(n[at.cdl], w, true), t[at.order_ref]]);
  }
  for (i = 1, at = L.at; i < L.shown.length; i++) {
    t = L.shown[i]; n = L.raw[i]; w = "InvoiceLines row " + (i + 1);
    if (icBlank_(t)) continue;
    var price = icNum_(n[at.unit_price], w, true);
    if (price === null) out.noPrice++;
    out.lin.push([i + 1, t[at.invoice_number], t[at.supplier], t[at.venue].trim(), t[at.item_code], t[at.description],
      icNum_(n[at.qty], w), t[at.unit], price, icNum_(n[at.line_total], w)]);
  }
  return out;
}

function icSum_(rows, col) { return rows.reduce(function (a, r) { return a + r[col]; }, 0).toFixed(2); }

function icReport_(b) {
  Logger.log(b.inv.length + " invoices, $" + icSum_(b.inv, 9) + ". " + b.lin.length + " lines, $" + icSum_(b.lin, 9) +
    ". No readable date: " + b.noDate + ". No unit price: " + b.noPrice + ".");
}

function inspectInvoices() { icReport_(icInvoices_()); Logger.log("Read-only. Nothing written."); }

/** Sends only when something changed since the last copy that worked. */
function icSend_(name, path, body) {
  var hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(body), Utilities.Charset.UTF_8));
  if (sbProps_().getProperty(IC.KEY + name) === hash) return false;
  var r = sbFetch_("post", "rpc/" + path, body);
  sbProps_().setProperty(IC.KEY + name, hash);
  Logger.log(name + " copied: " + JSON.stringify(r));
  return true;
}

function pushInvoices() {
  var b = icInvoices_();
  if (icSend_("Invoices", "sync_invoices", { p_invoices: b.inv, p_lines: b.lin })) icReport_(b);
}

function pushSalesLists() {
  var ss = SpreadsheetApp.openById(SF.SPREADSHEET_ID);
  var pick = function (name, cols, extra) {
    var T = icTab_(ss, name, cols), head = T.shown[0].map(function (h) { return h.trim().toLowerCase(); });
    var at = cols.concat(extra || []).map(function (c) { return head.indexOf(c); });
    return T.shown.slice(1).filter(function (r) { return !icBlank_(r); })
      .map(function (r) { return at.map(function (c) { return c < 0 ? "" : r[c].trim(); }); });
  };
  var o = pick("Overrides", ["kind", "from", "group", "type", "service"], ["confidence"]);
  o.forEach(function (r) { r[0] = r[0].toLowerCase(); });
  icSend_("SalesLists", "sync_sales_lists", { p_overrides: o, p_items: pick("ItemMap", ["item_from", "maps_to"]) });
}

function pushOpsTabs() {
  var ss = SpreadsheetApp.openById(IC.OPS);
  icAll_(Object.keys(IC.TABS).map(function (name) {
    return function () {
      var T = icTab_(ss, name, IC.TABS[name]);
      icSend_(name, "sync_tab", { p_name: name, p_rows: T.shown.filter(function (r) { return !icBlank_(r); }) });
    };
  }));
}

/** Runs each job. One failing doesn't stop the others, but it does end in an error so Google emails the owner. */
function icAll_(jobs) {
  var bad = [];
  jobs.forEach(function (f) { try { f(); } catch (e) { bad.push(String(e && e.message || e)); } });
  if (bad.length) throw new Error(bad.join(" | "));
}

function pushWeeklyTabs() {
  icAll_(IC.WEEKLY.map(function (w) {
    return function () {
      var tab = SpreadsheetApp.openById(w.id).getSheets().filter(function (s) { return s.getSheetId() === w.gid; })[0];
      if (!tab) throw new Error(w.name + ": form sheet not found. Nothing sent.");
      var shown = tab.getDataRange().getDisplayValues();
      if (shown.length < 2 || shown[0].length < w.cols || !/week ending/i.test(shown[0][1])) {
        throw new Error(w.name + " doesn't look like the weekly form. Nothing sent.");
      }
      // The heading, then every week with a date the pages can place.
      var rows = shown.filter(function (r, i) { return i === 0 || icDate_(r[1]); })
        .map(function (r) { return r.slice(0, w.cols); });
      icSend_(w.name, "sync_tab", { p_name: w.name, p_rows: rows });
    };
  }));
}

function pushSheets() { icAll_([pushInvoices, pushSalesLists, pushOpsTabs, pushWeeklyTabs]); }

function installSheetsTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === IC.FN) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger(IC.FN).timeBased().everyHours(1).create();
  Logger.log("Invoices and lists will copy across every hour.");
}
