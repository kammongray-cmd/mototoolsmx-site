// Gate drop practice (gate.html; Kam, Dec 16). The rider holds a thumb on the pad like the clutch: the 30
// board goes up, turns on its side still facing the rider, is run off, then the gate drops 1 to 3 s later (no countdown, no sound).
// The arm and the board come out on the first start of a session only (Kam, Dec 17); after that it's hold, then the 1 to 3 s wait. Reaction runs
// from the first screen frame the gate moves to the lift, as the phone stamped it (pointerup timeStamp, same clock
// as the frame times). Five starts, then the session; "One more" adds a start.
// Holiday copy for mototoolsmx.com/gate (Dec 18): no sign-in, and the starts stay in this browser. Only play counts go out (below).
// Free through Dec 31: after that the page says it moved into the app (change FREE_UNTIL to keep it open longer).
import { SESSION_STARTS, HIT_MS, LATE_MS, validStart, isHit, sessionNumbers, gateRecords, secs, deviceKind, deviceWords } from './gate-stats.js';
const FREE_UNTIL = Date.parse('2027-01-01T00:00:00-07:00'), KEEP = 'mt-gate-sessions', SEEN = 'mt-gate-seen';
const over = () => Date.now() >= FREE_UNTIL;

const $ = id => document.getElementById(id);
const BOARD_MS = 1600, SIDE_MS = 1400, POINT_MS = 900, SETTLE_MS = 400, FALL_MS = 260, BOUNCE_MS = 170;
const device = deviceKind();
const randomWait = () => 1000 + (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 2000;
const newId = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

let sessions = [], canSave = false, session = null, goal = SESSION_STARTS, run = null, frame = 1000 / 60;
const frames = [];

// ---- the screen ------------------------------------------------------------------------------------------------
const say = (words, kind = '') => { $('gSay').textContent = words; $('gSay').className = `g-say ${kind}`; };
const phase = name => { $('gStage').dataset.phase = name; };
const gateAt = degrees => { $('gGate').style.transform = degrees ? `rotateX(${-degrees}deg)` : ''; };
// The drop on the screen: down, one small bounce, and a puff of dust where it lands. Only the picture: the reaction is
// timed from the frame it starts (run.dropFrame), and it plays to the end even when the thumb is already up.
let falling = 0;
const restGate = () => { falling++; gateAt(0); $('gDust').classList.remove('on'); };
function fall(from) {
  const mine = ++falling; gateAt(8);
  const step = ts => {
    if (mine !== falling) return;
    const t = ts - from, f = Math.min(1, t / FALL_MS), b = (t - FALL_MS) / BOUNCE_MS;
    if (f >= 1 && !$('gDust').classList.contains('on')) $('gDust').classList.add('on');
    gateAt(f < 1 ? Math.max(8, 90 * f * f) : b < 1 ? 90 - 9 * Math.sin(Math.PI * b) : 90);
    if (b < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const startWords = one => one.early ? 'Early' : one.late ? 'Late' : isHit(one) ? 'Hit' : secs(one.ms);
const startKind = one => one.early || isHit(one) ? 'early' : '';
// A word with a good time, so a kid knows how it went. Slower than 0.30 s gets just the time.
const praise = ms => ms < 200 ? 'Holeshot!' : ms < 300 ? 'Good jump' : '';
// The best on this phone before this start, finished rounds or not, so a new best shows the moment it happens.
const bestBefore = () => { const all = sessions.flatMap(one => one.starts).concat(session ? session.starts : []).filter(validStart).map(one => one.ms); return all.length ? Math.min(...all) : null; };
function drawStrip() {
  const strip = $('gStrip'); strip.replaceChildren();
  const starts = session?.starts || [];
  for (let i = 0; i < Math.max(goal, starts.length); i++) { const li = document.createElement('li'); const one = starts[i]; li.textContent = one ? startWords(one) : `${i + 1}`; li.className = one ? startKind(one) : 'next'; strip.append(li); }
}
function drawNumbers() {
  const mine = gateRecords(sessions, device), box = $('gNumbers');
  if (!mine.sessions) { box.textContent = 'Do five starts to set your best.'; return; }
  box.innerHTML = ''; const part = (label, value) => { const b = document.createElement('b'); b.textContent = value; box.append(`${label} `, b, '  ·  '); };
  part('Best', secs(mine.best)); part('Average', secs(mine.average)); box.append(`Early ${mine.early}`);
}

// ---- one start -------------------------------------------------------------------------------------------------
// run: { t0, dropAt, dropFrame, pointer, done }. Everything moves on screen frames, so the drop has an exact frame time.
function begin(pointer) {
  if (!session) session = { id: newId(), atMs: Date.now(), device, done: false, starts: [] };
  run = { t0: null, dropAt: null, dropFrame: null, pointer, wait: randomWait(), board: !session.starts.length, done: false };
  $('gPad').classList.add('down'); $('gPadWords').textContent = 'Holding'; say('Watch the gate', 'wait'); requestAnimationFrame(tick);
}
function tick(ts) {
  if (!run || run.done) return;
  if (frames.length && ts > frames.at(-1)) { const d = ts - frames.at(-1); if (d > 4 && d < 40) { frame = frame * .9 + d * .1; } }
  frames.push(ts); if (frames.length > 3) frames.shift();
  if (run.t0 === null) run.t0 = ts;
  const t = ts - run.t0, pointAt = BOARD_MS + SIDE_MS, lead = run.board ? pointAt + POINT_MS : 0;
  if (run.dropFrame === null) {
    phase(!run.board ? 'wait' : t < BOARD_MS ? 'board' : t < pointAt ? 'side' : t < lead ? 'point' : 'wait');
    if (t >= lead + run.wait) { run.dropFrame = ts; phase('drop'); fall(ts); }
  } else {
    if (ts - run.dropFrame > LATE_MS) return finish({ ms: null, early: false, late: true });
  }
  requestAnimationFrame(tick);
}
function lift(event) {
  if (!run || run.done || event.pointerId !== run.pointer) return;
  const t = run.t0 === null ? 0 : event.timeStamp - run.t0;
  // Let go while the 30 board is still up (or, with no board, before the thumb has settled): nothing's happening yet, so it doesn't count. Start again.
  if (run.dropFrame === null && t < (run.board ? BOARD_MS : SETTLE_MS)) { stop(); say('Wait for the gate', 'wait'); return; }
  if (run.dropFrame === null || event.timeStamp < run.dropFrame) return finish({ ms: null, early: true, late: false });
  // The gate shows at the earliest one frame after the frame that moved it.
  finish({ ms: Math.max(0, Math.round(event.timeStamp - run.dropFrame - frame)), early: false, late: false });
}
// Something got in the way (a second finger, a call, the app put away): that one isn't counted either way.
function spoil(why) { if (!run || run.done) return; stop(); say(why, 'wait'); }
function stop() { if (run) run.done = true; run = null; $('gPad').classList.remove('down'); $('gPadWords').textContent = 'Hold here'; phase('rest'); restGate(); }
function finish(one) {
  run.done = true; $('gPad').classList.remove('down'); $('gPadWords').textContent = 'Hold here';
  const before = bestBefore();
  session.starts.push(one); drawStrip();
  if (one.early) say('Early start', 'early'); else if (one.late) say('Too late', 'early'); else if (isHit(one)) say('Hit the gate!', 'hit');
  else if (before !== null && one.ms < before) say(`New best! ${secs(one.ms)}`, 'hit'); else { const word = praise(one.ms); say(word ? `${secs(one.ms)} · ${word}` : secs(one.ms), word ? 'hit' : 'good'); }
  if (session.starts.length === SESSION_STARTS) { session.done = true; count('gate-round'); }
  save(); countStart();
  resetTimer = setTimeout(afterStart, 1100);
}
let resetTimer = 0;
function afterStart() {
  clearTimeout(resetTimer); run = null; phase('rest'); restGate(); $('gPadWords').textContent = 'Hold here';
  if (session && session.starts.length >= goal) { showDone(); return true; } return false;
}

// ---- the session -----------------------------------------------------------------------------------------------
async function save() {
  const copy = JSON.parse(JSON.stringify(session)); sessions = [copy, ...sessions.filter(one => one.id !== copy.id)].slice(0, 60);
  try { localStorage.setItem(KEEP, JSON.stringify(sessions)); } catch {}
}
function showDone() {
  const list = $('gDoneList'); list.replaceChildren();
  session.starts.forEach((one, i) => { const li = document.createElement('li'), what = document.createElement('span'); li.append(`Start ${i + 1}`); what.textContent = isHit(one) ? 'Hit the gate' : startWords(one); what.className = startKind(one); li.append(what); list.append(li); });
  const n = sessionNumbers(session); $('gDoneNumbers').replaceChildren(`Best `, Object.assign(document.createElement('b'), { textContent: secs(n.best) }), `  ·  Average `, Object.assign(document.createElement('b'), { textContent: secs(n.average) }), `  ·  Early ${n.early}`);
  // Starts under 0.10 s: what they do to the best waits on Kam's pick (A, B or C, Dec 18).
  $('gSaved').textContent = n.hits ? `Under 0.10 s, you hit the gate. ${n.hits === 1 ? 'That one doesn\'t' : 'Those don\'t'} count toward your best.` : '';
  lastBest = n.best; $('gShare').hidden = !Number.isFinite(lastBest);
  $('gDone').showModal();
}
$('gMore').addEventListener('click', () => { goal += 1; goingOn = true; $('gDone').close(); drawStrip(); say('One more. Hold the pad.'); });
let goingOn = false;
$('gEnd').addEventListener('click', () => $('gDone').close());
$('gDone').addEventListener('close', () => { if (goingOn) { goingOn = false; return; } session = null; goal = SESSION_STARTS; drawStrip(); drawNumbers(); say('Left hand on the pad'); });

// ---- history ---------------------------------------------------------------------------------------------------
function drawPast() {
  const mine = gateRecords(sessions, device), list = $('gPastList'); list.replaceChildren();
  $('gRecords').textContent = mine.sessions ? `On ${deviceWords(device)}: best ${secs(mine.best)}, average ${secs(mine.average)}, ${mine.early} early in ${mine.starts} starts` : 'Nothing finished yet.';
  for (const one of sessions) {
    const n = sessionNumbers(one), li = document.createElement('li'), words = document.createElement('span');
    words.textContent = new Date(one.atMs).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const small = document.createElement('small'); small.textContent = `${one.done ? '' : 'Not finished · '}best ${secs(n.best)} · avg ${secs(n.average)} · ${n.early} early${one.device === 'tablet' ? ' · iPad' : one.device === 'computer' ? ' · computer' : ''}`; words.append(small); li.append(words);
    if (canSave) { const gone = document.createElement('button'); gone.type = 'button'; gone.className = 'g-plain'; gone.textContent = 'Delete';
      gone.addEventListener('click', async () => { if (!confirm('Delete this session? It comes off the history and the records.')) return; const answer = await fetch(`api/gate/${one.id}`, { method: 'DELETE' }).catch(() => null); if (answer?.ok) { sessions = sessions.filter(s => s.id !== one.id); drawPast(); drawNumbers(); } });
      li.append(gone); }
    list.append(li);
  }
}
$('gHistory').addEventListener('click', () => { drawPast(); $('gPast').showModal(); });
$('gPastClose').addEventListener('click', () => $('gPast').close());

// ---- the pad ---------------------------------------------------------------------------------------------------
const pad = $('gPad');
pad.addEventListener('pointerdown', event => {
  event.preventDefault();
  if (run && run.done) { if (afterStart()) return; }
  if (run) { if (event.pointerId !== run.pointer) spoil('One finger only'); return; }
  if ($('gDone').open || $('gPast').open || $('gIntro').open) return;
  if (over()) { showIntro(); return; }
  try { pad.setPointerCapture(event.pointerId); } catch {}
  begin(event.pointerId);
});
pad.addEventListener('pointerup', lift);
pad.addEventListener('pointercancel', () => spoil('Didn\'t count. Go again.'));
pad.addEventListener('contextmenu', event => event.preventDefault());
document.addEventListener('visibilitychange', () => { if (document.hidden) spoil('Didn\'t count. Go again.'); });
addEventListener('blur', () => spoil('Didn\'t count. Go again.'));

// ---- how it works, and the end of the free run ------------------------------------------------------------------
function showIntro() {
  if (over()) {
    $('gIntroTitle').textContent = 'Gate practice moved';
    $('gIntroList').hidden = true; $('gGo').hidden = true; $('gIntroBuy').hidden = false;
    $('gIntroNote').textContent = 'Free gate practice ran through Dec 31. It lives in the Moto Tools app now.';
  }
  $('gIntro').showModal();
}
$('gHow').addEventListener('click', showIntro);
$('gGo').addEventListener('click', () => { try { localStorage.setItem(SEEN, '1'); } catch {} $('gIntro').close(); });
$('gIntro').addEventListener('cancel', event => { if (over()) event.preventDefault(); });

// ---- play counts (Kam, Dec 19: "make me a counter and see how many people play") ----------------------------------
// Numbers only, never who: one word to the app server's /api/count, the same as the home page's visit count. No cookie
// and no id go out; this phone remembers it was counted, so the admin page can say how many people played and how often.
const count = what => { try { if (/^(www\.)?mototoolsmx\.com$/.test(location.hostname)) navigator.sendBeacon('https://app.mototoolsmx.com/api/count', what); } catch {} };
function countStart() {
  try {
    const today = new Date().toLocaleDateString('en-CA');
    if (!localStorage.getItem('mt-gate-counted')) { localStorage.setItem('mt-gate-counted', '1'); count('gate-new'); }
    if (localStorage.getItem('mt-gate-counted-day') !== today) { localStorage.setItem('mt-gate-counted-day', today); count('gate-player'); }
  } catch {}
  count('gate-start');
}

// ---- share my best: a picture of the best start, made on the phone ---------------------------------------------
let lastBest = null;
async function bestCard(ms) {
  await document.fonts.load("900 italic 100px 'Moto Tools'").catch(() => {});
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350; const g = c.getContext('2d');
  g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, 1080, 1350);
  g.fillStyle = '#f26b1d'; g.fillRect(0, 0, 1080, 16); g.fillRect(0, 1334, 1080, 16);
  const mark = new Image(); mark.src = '/img/wordmark.png'; await mark.decode().then(() => g.drawImage(mark, 540 - 200, 70, 400, 400 * mark.naturalHeight / mark.naturalWidth)).catch(() => {});
  g.textAlign = 'center'; g.fillStyle = '#b9b1a2'; g.font = "900 italic 64px 'Moto Tools', Kanit, sans-serif"; g.fillText('MY BEST GATE DROP', 540, 400);
  g.fillStyle = '#f9f7f1'; g.font = "900 italic 300px 'Moto Tools', Kanit, sans-serif"; g.fillText(`${(ms / 1000).toFixed(2)}`, 540, 720);
  g.fillStyle = '#f26b1d'; g.font = "900 italic 90px 'Moto Tools', Kanit, sans-serif"; g.fillText('SECONDS', 540, 840);
  g.fillStyle = '#b9b1a2'; g.font = "600 42px Barlow, sans-serif"; g.fillText('Can you beat it? Free through Dec 31', 540, 1080);
  g.fillStyle = '#f9f7f1'; g.font = "900 italic 64px 'Moto Tools', Kanit, sans-serif"; g.fillText('MOTOTOOLSMX.COM/GATE', 540, 1180);
  return new Promise(done => c.toBlob(done, 'image/png'));
}
$('gShare').addEventListener('click', async () => {
  if (!Number.isFinite(lastBest)) return;
  count('gate-share');
  const text = `My best gate drop: ${secs(lastBest)}. Can you beat it? mototoolsmx.com/gate`;
  try {
    const blob = await bestCard(lastBest), file = new File([blob], 'my-best-gate-drop.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
    if (navigator.share) { await navigator.share({ text, url: 'https://mototoolsmx.com/gate/' }); return; }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'my-best-gate-drop.png' }); a.click();
  } catch (error) { if (error?.name !== 'AbortError') say('Couldn\'t share from here', 'wait'); }
});

(() => {
  try { sessions = JSON.parse(localStorage.getItem(KEEP) || '[]').filter(one => one && Array.isArray(one.starts)); } catch { sessions = []; }
  drawStrip(); drawNumbers(); count('gate');
  let seen = false; try { seen = localStorage.getItem(SEEN) === '1'; } catch {}
  if (over() || !seen) showIntro();
})();
