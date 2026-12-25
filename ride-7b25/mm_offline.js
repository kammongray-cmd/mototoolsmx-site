(() => {
const staging = 'mesquite-mini-first-load';
const writes = [];
// A self-signed LAN connection may bypass the normal HTTP cache completely.
// Tee just Godot's two large GETs to temporary storage, never await disk or
// change the response used for WASM streaming. Controlled reloads need no tee.
let canStage = false;
try {
  canStage = !!(window.isSecureContext && navigator.serviceWorker && !navigator.serviceWorker.controller && window.caches);
} catch (_) {
  // Restricted storage can throw synchronously, even reading the API property.
}
if (canStage) {
  const fetchOriginal = window.fetch;
  const pending = new Set(['index.wasm', 'index.pck']);
  function capture(file, options) {
    const transfer = fetchOriginal.call(window, file, options);
    if (!options && pending.delete(file)) {
      writes.push(transfer.then(response => {
        if (!response.ok || response.redirected) return;
        const copy = response.clone();
        return caches.open(staging).then(cache => cache.put(file, copy));
      }).catch(() => {}));
      if (!pending.size && window.fetch === capture) window.fetch = fetchOriginal;
    }
    return transfer;
  }
  window.fetch = capture;
  window.addEventListener('load', () => {
    if (window.fetch === capture) window.fetch = fetchOriginal;
  }, {once: true});
}

// Never hold up the title screen or require service workers to ride.
window.addEventListener('load', async () => {
  let shown = false;
  // Gear toggles the existing sound button's hidden attribute while it owns input.
  const gearOpen = () => !!document.getElementById('mm-sound')?.hidden;
  const style = document.createElement('style');
  style.textContent = 'body:has(#mm-sound[hidden]) .mm-offline-notice { display:none !important; }';
  document.head.appendChild(style);
  function placeNotice(node) {
    node.classList.add('mm-offline-notice');
    const position = () => {
      const portrait = innerHeight > innerWidth;
      node.style.top = portrait ? '29vh' : 'auto';
      node.style.bottom = portrait ? 'auto' : 'calc(env(safe-area-inset-bottom,0px) + 14px)';
      node.style.left = portrait ? '50%' : 'auto';
      node.style.right = portrait ? 'auto' : 'calc(env(safe-area-inset-right,0px) + 14px)';
      node.style.transform = portrait ? 'translateX(-50%)' : 'none';
    };
    position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }
  let clearNotice = () => {};
  const status = (ready, message) => {
    if ((!message && shown) || window.__mmEngine?.isRiding?.()) return;
    clearNotice();
    shown = true;
    const note = document.createElement('div');
    note.setAttribute('role', 'status');
    note.textContent = message || (ready ? 'Ready for offline play' : 'Wi-Fi required to reopen');
    note.style.cssText = 'position:fixed;z-index:9999;pointer-events:none;white-space:nowrap;background:#09131fe6;color:white;font:600 13px system-ui;padding:7px 12px;border-radius:8px';
    document.body.appendChild(note);
    const detach = placeNotice(note);
    const remove = () => {
      detach();
      note.remove();
      window.removeEventListener('mm-ride-change', remove);
    };
    clearNotice = remove;
    window.addEventListener('mm-ride-change', remove);
    setTimeout(remove, message ? 4000 : 3500);
  };
  // Desktop has no sound button. Give the same Gear visibility signal an
  // inert target after the touch button's DOMContentLoaded setup has finished.
  if (!document.getElementById('mm-sound')) {
    const marker = document.createElement('span');
    marker.id = 'mm-sound';
    marker.style.display = 'none';
    document.body.appendChild(marker);
  }

  const current = document.querySelector('meta[name="mm-build"]')?.content;
  const valid = value => typeof value === 'string' && /^[a-f0-9]{20}$/.test(value);
  const menu = () => !document.hidden && !gearOpen() && window.__mmEngine?.isRiding?.() === false;
  const idle = () => menu() && !document.getElementById('status') && !pressed.size &&
    performance.now() - touched >= 6000;
  const pressed = new Set();
  let touched = performance.now();
  let controllerChanged = false, warnedVersion = null;
  let reg, sw, timer, busy = false, reloading = false, confirmed = false;
  const schedule = (delay = 6100) => {
    clearTimeout(timer);
    if (menu()) timer = setTimeout(check, delay);
  };
  const activity = () => {
    touched = performance.now();
    schedule();
  };
  function ask(worker, message) {
    return new Promise(resolve => {
      const channel = new MessageChannel();
      const done = value => {
        clearTimeout(timeout);
        channel.port1.close();
        resolve(value);
      };
      const timeout = setTimeout(() => done(null), 3000);
      channel.port1.onmessage = event => done(event.data);
      try { worker.postMessage(message, [channel.port2]); } catch (_) { done(null); }
    });
  }

  // Prevent stale responses or a misconfigured server from cycling the page.
  // This marker belongs to the current browser history entry, never a game save.
  function reload(target) {
    if (reloading || !idle() || !valid(target) || target === current) return;
    try {
      const prior = history.state?.mmReload;
      if (prior?.target === target || Date.now() - prior?.time < 30000) return;
      history.replaceState({...history.state, mmReload: {target, time: Date.now()}}, '');
    } catch (_) { return; }
    reloading = true;
    location.reload();
  }

  async function networkVersion() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch('./index.html?mm-check', {
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal
      });
      if (!response.ok) return;
      const html = await response.text();
      // Do not parse the page as a live document or start any asset requests.
      return html.match(/<meta name="mm-build" content="([a-f0-9]{20})"/)?.[1];
    } finally { clearTimeout(timeout); }
  }

  async function check() {
    if (busy || reloading || !menu() || !valid(current)) return;
    if (!idle()) return schedule(1200);
    busy = true;
    controllerChanged = false;
    let retry = 60000;
    try {
      const active = sw?.controller;
      if (!active) {
        if (navigator.onLine && !reg?.installing && !reg?.waiting && !reg?.active) {
          const target = await networkVersion();
          if (!sw?.controller) reload(target);
        }
        return;
      }
      const version = await ask(active, 'mm-version');
      if (sw.controller !== active || !idle()) return;
      if (valid(version) && version !== current) return reload(version);
      if (!confirmed && version === current && await ask(active, 'mm-offline-check')) {
        if (sw.controller !== active) return;
        active.postMessage({type: 'mm-booted', version});
        confirmed = true;
      }
      if (!reg) return;
      if (!reg.waiting && !reg.installing && navigator.onLine) await reg.update();
      if (reg.installing) retry = 2500;
      const next = reg.waiting;
      if (!next || !idle()) return;
      const target = await ask(next, 'mm-version');
      if (!valid(target) || target === current || next !== reg.waiting || !idle()) return;
      retry = 12000;
      const activated = await ask(next, 'mm-activate');
      if (activated === false && idle() && target !== warnedVersion && next === reg.waiting) {
        warnedVersion = target;
        status(false, 'Close other game tabs to update');
      }
      // Controller changes can race a tap. Always go through the idle check again.
      if (sw.controller !== active) retry = 100;
    } catch (_) {
      // Offline, certificate failure, or insufficient space: keep the running build.
    } finally {
      busy = false;
      if (controllerChanged) retry = 100;
      if (!reloading && menu()) schedule(idle() ? retry : 6100);
    }
  }

  window.addEventListener('pointerdown', e => { pressed.add(e.pointerId); activity(); }, true);
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, e => { pressed.delete(e.pointerId); activity(); }, true);
  }
  for (const type of ['keyup', 'keydown', 'click', 'mm-ride-change', 'pageshow', 'online']) {
    window.addEventListener(type, activity, true);
  }
  document.addEventListener('visibilitychange', () => { pressed.clear(); activity(); });
  new MutationObserver(activity).observe(document.getElementById('mm-sound'), {
    attributes: true, attributeFilter: ['hidden']
  });
  schedule();

  try {
    if (!window.isSecureContext || !navigator.serviceWorker) return status(false);
    sw = navigator.serviceWorker;
    sw.addEventListener('controllerchange', () => {
      // A controller can change during any awaited check. Do not let its
      // short retry be overwritten by an older check's periodic timer.
      controllerChanged = true;
      if (!busy) schedule(100);
    });
    reg = await sw.getRegistration();
    if (!reg?.active || reg.active.scriptURL !== new URL('mm_sw.js', location.href).href) {
      await Promise.all(writes);
      reg = await sw.register('./mm_sw.js', {updateViaCache: 'none'});
    } else if (navigator.onLine && !reg.waiting && !reg.installing && menu()) {
      reg.update().catch(() => {});
    }
    const worker = reg.active || reg.installing || reg.waiting;
    if (!worker) return status(false);
    const ready = async () => {
      if (worker.state === 'redundant') return status(false);
      if (worker.state !== 'activated') return;
      worker.removeEventListener('statechange', ready);
      status(await ask(worker, 'mm-offline-check') === true);
    };
    worker.addEventListener('statechange', ready);
    ready();
  } catch (_) {
    if (writes.length) Promise.resolve().then(() => caches.delete(staging)).catch(() => {});
    status(false);
  }
}, {once: true});
})();
