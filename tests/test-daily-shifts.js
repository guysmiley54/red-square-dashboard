/* node tests/test-daily-shifts.js   The morning Deputy pull: waits its turn, pulls, then copies. */
const fs = require('fs'), vm = require('vm'), assert = require('assert'); const log = []; let free = true, held = 0, boom = false; const made = [];
let trig = ['pushShifts', 'dailyShifts', 'processSalesFeed'].map(f => ({ getHandlerFunction: () => f }));
const tb = f => { const c = [f]; const p = new Proxy({}, { get: (_, k) => (...a) => { c.push(k + '(' + a + ')'); if (k === 'create') made.push(c.join('.')); return p; } }); return p; };
const x = { Logger: { log() {} }, LockService: { getScriptLock: () => ({ tryLock: ms => { log.push('lock ' + ms); if (free) held++; return free; }, releaseLock: () => { held--; log.push('free'); } }) }, ScriptApp: { getProjectTriggers: () => trig, deleteTrigger: t => { trig = trig.filter(y => y !== t); }, newTrigger: tb } };
vm.createContext(x); vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/sales-feed/deputy-shifts.gs', 'utf8'), x);
x.processDeputy_ = () => { log.push('pull'); assert.equal(held, 1); if (boom) throw new Error('Deputy down'); }; x.pushShifts = () => { assert.equal(held, 0, 'pushShifts takes the lock itself'); log.push('copy'); };
x.dailyShifts(); assert.deepEqual(log, ['lock 180000', 'pull', 'free', 'copy']); log.length = 0;
free = false; assert.throws(() => x.dailyShifts(), /not pulled/); assert(!log.includes('pull')); free = true; log.length = 0;
boom = true; assert.throws(() => x.dailyShifts(), /Deputy down/); assert.equal(held, 0); assert(!log.includes('copy'));
x.installDailyShiftsTrigger(); assert.deepEqual(trig.map(t => t.getHandlerFunction()), ['pushShifts', 'processSalesFeed']); assert.deepEqual(made, ['dailyShifts.timeBased().everyDays(1).atHour(5).inTimezone(Australia/Hobart).create()']);
console.log('daily shifts: all checks pass');
