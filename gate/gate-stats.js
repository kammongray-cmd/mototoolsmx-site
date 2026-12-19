// Gate drop practice (Kam, Dec 16): the rider holds a thumb on the screen like the clutch and lets go when the gate
// drops. Reaction is time from the first frame the gate moves to the lift, kept apart from GPS starts (bike + rider).
// Public holiday copy for mototoolsmx.com/gate (Dec 18): nothing is sent anywhere, history stays on the phone.
// Faster than HIT_MS is a guess, not a reaction: it shows as "Hit the gate" and never counts as a best or in the average.
//   start:   { ms: number | null, early: bool, late: bool }  early: let go before the gate moved; late: no lift in time
//   session: { id, atMs, device: 'phone' | 'tablet' | 'computer', done: bool, starts: [start] }  done: all five were run
// A computer (mouse, no touch screen) is its own kind: a click isn't a thumb, so it never mixes with phone or iPad records.
export const SESSION_STARTS = 5, HIT_MS = 100, LATE_MS = 2000, MOST_STARTS = 30;

export const isHit = one => !!one && !one.early && !one.late && Number.isFinite(one.ms) && one.ms < HIT_MS;
export const validStart = one => !!one && !one.early && !one.late && Number.isFinite(one.ms) && one.ms >= HIT_MS;

// One session, checked: anything that doesn't fit is turned away whole.
export function cleanSession(input) {
  if (!input || typeof input !== 'object') return null;
  const id = String(input.id || ''), atMs = Number(input.atMs), device = ['phone', 'tablet', 'computer'].includes(input.device) ? input.device : null;
  if (!/^[\w-]{6,40}$/.test(id) || !Number.isFinite(atMs) || !device || !Array.isArray(input.starts) || !input.starts.length || input.starts.length > MOST_STARTS) return null;
  const starts = [];
  for (const one of input.starts) {
    if (!one || typeof one !== 'object') return null;
    if (one.early === true) { starts.push({ ms: null, early: true, late: false }); continue; }
    if (one.late === true) { starts.push({ ms: null, early: false, late: true }); continue; }
    const ms = Math.round(Number(one.ms));
    if (!Number.isFinite(ms) || ms < 0 || ms > LATE_MS) return null;
    starts.push({ ms, early: false, late: false });
  }
  return { id, atMs: Math.round(atMs), device, done: input.done === true && starts.length >= SESSION_STARTS, starts };
}

// One session's numbers: best and average of the good starts, and the early starts counted on their own.
export function sessionNumbers(session) {
  const good = session.starts.filter(validStart).map(one => one.ms);
  return { best: good.length ? Math.min(...good) : null, average: good.length ? Math.round(good.reduce((a, b) => a + b, 0) / good.length) : null,
    early: session.starts.filter(one => one.early).length, late: session.starts.filter(one => one.late).length, hits: session.starts.filter(isHit).length, count: session.starts.length };
}

// Records, per kind of screen (a phone and an iPad answer a touch a little differently): only finished sessions count.
export function gateRecords(sessions, device) {
  const counted = sessions.filter(one => one.done && (!device || one.device === device));
  const all = counted.flatMap(one => one.starts), good = all.filter(validStart).map(one => one.ms);
  return { sessions: counted.length, starts: all.length, best: good.length ? Math.min(...good) : null,
    average: good.length ? Math.round(good.reduce((a, b) => a + b, 0) / good.length) : null,
    early: all.filter(one => one.early).length, hits: all.filter(isHit).length };
}

// 0.318 s is more than a phone screen can honestly say (it draws every 8 to 17 ms): hundredths.
// What kind of screen this is: a touch screen 600 px or more across is an iPad; no touch at all is a computer.
export const deviceKind = (env = globalThis) => !(env.navigator?.maxTouchPoints > 0) && !('ontouchstart' in env) ? 'computer' : Math.min(env.screen?.width || 0, env.screen?.height || 0) >= 600 ? 'tablet' : 'phone';
export const deviceWords = kind => kind === 'computer' ? 'this computer' : kind === 'tablet' ? 'this iPad' : 'this phone';
export const secs = ms => Number.isFinite(ms) ? `${(ms / 1000).toFixed(2)} s` : '–';
