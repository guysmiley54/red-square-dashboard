/* alm-quantities.gs with Apps Script stubbed: ALM cases.units lines, the CASE COST misread, and the one-off fix for old rows. */
const fs=require("fs"),vm=require("vm");
const dir=process.argv[2]||__dirname+"/../apps-script/invoice-processor";
let PASS=0,FAIL=0; const ok=(n,c,x)=>{ if(c){PASS++;console.log("  ok   "+n);} else {FAIL++;console.log("  FAIL "+n+(x!==undefined?"  ["+JSON.stringify(x)+"]":""));} };
// in-memory InvoiceLines
const rows=[["invoice_number","supplier","venue","item_code","description","qty","unit","unit_price","line_total"],
 ["56142","Australian Liquor Marketers Pty Ltd","Red Square Cambridge","586666","COYOTE TEQUILA 700ML",0.1,"btl",537.24,49.26],
 ["56142","Australian Liquor Marketers Pty Ltd","Red Square Cambridge","584622","ANGOSTURA BITTERS 200ML",0.3,"btl",497.52,68.4],
 ["56628","Australian Liquor Marketers Pty Ltd","Red Square Cambridge","586666","Coyote Tequila 700ml",0.1,"ea",5911.2,591.12],
 ["52174","Australian Liquor Marketers Pty Ltd","Red Square Cambridge","586666","Coyote Tequila 700ml",0.2,"ea",268.62,53.72],
 ["56142","Australian Liquor Marketers Pty Ltd","Red Square Cambridge","799887","CASCADE LAGER CAN 375ML",1,"ea",65.98,72.67],
 ["48168","Australian Liquor Marketers Pty Ltd","Red Square Cambridge","584622","Angostura Bitters 200ml",0.2,"ea",480,528],
 ["56628","Australian Liquor Marketers Pty Ltd","Red Square Cambridge","19486","Smirnoff Vodka Red 37% 700ml",0.2,"ea",2671.2,587.76],
 ["X1","Doppio Foods","Red Square Cambridge","","Milk",0.5,"ea",10,5]];
const sh={getDataRange:()=>({getValues:()=>rows.map(r=>r.slice())}),getRange:(r,c,nr,nc)=>({setValues:v=>{for(let i=0;i<nc;i++)rows[r-1][c-1+i]=v[0][i];}})};
const LOG=[];
const ctx={SpreadsheetApp:{getActiveSpreadsheet:()=>({getSheetByName:()=>sh})},Logger:{log:s=>LOG.push(s)}};
vm.createContext(ctx); vm.runInContext(fs.readFileSync(dir+"/alm-quantities.gs","utf8"),ctx);
const run=(items,sup)=>{const j={supplier:sup||"Australian Liquor Marketers Pty Ltd",invoice_number:"56628",items},n=[];ctx.normalizeAlm_(j,n);return {j,n};};

// invoice 56628 exactly as printed (what the new prompt asks for)
let r=run([["SMIRNOFF VODKA RED 37% 700ML",".2","case",534.24,97.96,"19486",0,12],
           ["COYOTE TEQUILA 700ML",".1","case",537.24,49.26,"586666",0,12],
           ["BAILEYS ORIG IRISH CREAM 700ML",".1","case",463.20,42.47,"581103",0,12]]);
ok("56628 tequila: 1 ea @ 44.77, line 49.26", r.j.items[1][1]===1&&r.j.items[1][2]==="ea"&&r.j.items[1][3]===44.77&&r.j.items[1][4]===49.26, r.j.items[1]);
ok("56628 vodka: 2 ea @ 44.52", r.j.items[0][1]===2&&r.j.items[0][3]===44.52, r.j.items[0]);
ok("56628 clean read is not flagged", !r.j.force_check&&r.n.length===0, r.n);
const sum=r.j.items.reduce((s,l)=>s+l[4],0); ok("56628 lines add to the printed subtotal 189.69", Math.abs(sum-189.69)<0.005, sum);

// the actual misread: CASE COST in the line total slot
r=run([["COYOTE TEQUILA 700ML",".1","case",537.24,591.12,"586666",0,12],["SMIRNOFF",".2","case",534.24,587.76,"19486",0,12]]);
ok("CASE COST misread: tequila put back to ~49.25", r.j.items[0][1]===1&&Math.abs(r.j.items[0][4]-49.26)<0.03&&r.j.items[0][3]===44.77, r.j.items[0]);
ok("CASE COST misread: vodka put back to ~97.94", Math.abs(r.j.items[1][4]-97.96)<0.05, r.j.items[1]);
ok("CASE COST misread: invoice forced to CHECK with a note", r.j.force_check===true&&/CASE COST/.test(r.n[0]), r.n);

// model gives numbers instead of strings
r=run([["COYOTE",0.1,"ea",537.24,49.26,"586666",0,12]]);
ok("numeric 0.1 still reads as one bottle", r.j.items[0][1]===1&&r.j.items[0][3]===44.77&&!r.j.force_check, r.j.items[0]);
// whole cases stay cases at base cost
r=run([["CASCADE LAGER CAN 375ML","1","case",65.98,72.67,"799887",0,24],["MOUNTAIN CULTURE","2.0","case",59.01,130,"988787",0,16]]);
ok("1 case beer stays 1 case @ 65.98", r.j.items[0][1]===1&&r.j.items[0][2]==="case"&&r.j.items[0][3]===65.98&&!r.j.force_check, r.j.items[0]);
ok("'2.0' is two cases", r.j.items[1][1]===2&&r.j.items[1][3]===59.01, r.j.items[1]);
// wine: WET on top of base
r=run([["TATACHILLA SAUV BLANC 750ML","1","case",61.48,87.29,"471675",0,6],["CALM BEFORE THE STORM",".1","case",290.82,68.87,"902066",0,6]]);
ok("wine case with WET passes", !r.j.force_check, r.n);
ok("wine single: 1 ea @ base/pack", r.j.items[1][1]===1&&r.j.items[1][3]===48.47, r.j.items[1]);
// mixed cases.units
r=run([["PEPSI","1.2","case",24.00,28.60,"1",0,24]]);
ok("1.2 of a 24 pack = 26 ea @ 1.00", r.j.items[0][1]===26&&r.j.items[0][3]===1&&!r.j.force_check, r.j.items[0]);
// ".10" is ten bottles, not one
r=run([["X",".10","case",120,110,"1",0,12]]);
ok("'.10' = 10 bottles", r.j.items[0][1]===10&&!r.j.force_check, r.j.items[0]);
// no pack: singles counted, flagged
r=run([["COYOTE",".1","case",537.24,49.26,"586666",0]]);
ok("no pack: 1 ea, price from line ex GST, CHECK", r.j.items[0][1]===1&&r.j.items[0][3]===44.78&&r.j.force_check===true, r.j.items[0]);
// nonsense total -> left as read, CHECK
r=run([["COYOTE",".1","case",537.24,300,"586666",0,12]]);
ok("unexplained total left as read and flagged", r.j.items[0][4]===300&&r.j.force_check===true, r.j.items[0]);
// object-form items
r=run([{description:"COYOTE",qty:".1",unit:"case",unit_price:537.24,line_total:49.26,item_code:"586666",line_cdl:0,pack:12}]);
ok("object-form item handled", Array.isArray(r.j.items[0])&&r.j.items[0][1]===1&&r.j.items[0][5]==="586666", r.j.items[0]);
// other suppliers untouched
const orig=[["Milk",0.5,"ea",10,5,null,0]]; r=run(orig,"Doppio Foods");
ok("non-ALM supplier untouched", r.j.items===orig&&r.j.items[0][1]===0.5&&!r.j.force_check);
ok("supplier matching", ctx.isAlm_("ALM TAS PTY LTD")&&ctx.isAlm_("Metcash")&&ctx.isAlm_("Australian Liquor Markets Pty Ltd")&&!ctx.isAlm_("Palmers")&&!ctx.isAlm_("Calm Foods"));

// one-off backfill
ctx.almQtyAudit();
ok("audit writes nothing", rows[1][5]===0.1&&rows[1][7]===537.24);
ok("audit lists 2 to change, 4 left alone", /WOULD CHANGE 2 row/.test(LOG[0])&&/LEFT ALONE.* - 4 row/.test(LOG[1]), LOG);
ctx.almQtyFix();
ok("fix: tequila row -> 1 ea @ 44.77, line untouched", rows[1][5]===1&&rows[1][6]==="ea"&&rows[1][7]===44.77&&rows[1][8]===49.26, rows[1]);
ok("fix: bitters 0.3 -> 3 ea @ 20.73 (pack 24)", rows[2][5]===3&&rows[2][7]===20.73, rows[2]);
ok("fix: 56628 misread row left alone", rows[3][5]===0.1&&rows[3][7]===5911.2, rows[3]);
ok("fix: ambiguous 52174 row left alone", rows[4][5]===0.2, rows[4]);
ok("fix: whole-case and non-ALM rows untouched", rows[5][5]===1&&rows[8][5]===0.5);
ok("fix: 56628 vodka (fits a carton of 10) left alone", rows[7][5]===0.2&&rows[7][7]===2671.2, rows[7]);
ok("fix: case-cost bitters row (48168) left alone", rows[6][5]===0.2&&rows[6][7]===480, rows[6]);
console.log(`\n${PASS} passed, ${FAIL} failed`); process.exit(FAIL?1:0);
