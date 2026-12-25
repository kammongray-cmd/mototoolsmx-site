(() => {
// Reusable seasonal website wrapper for GATE DROP.
// Swap themes on your site with ?theme=christmas | ?theme=default or window.MM_THEME.
// Add future seasonal themes by appending one entry to THEMES below.
const THEMES = {
  christmas: {
    title: 'GATE DROP',
    subtitle: 'Race Santa',
    bg: 'radial-gradient(circle at 50% 25%, #16335d 0%, #091426 68%, #040911 100%)',
    accent: '#e83845',
    gold: '#ffd166',
    snow: true,
    pageTitle: 'GATE DROP — Race Santa',
  },
  default: {
    title: 'GATE DROP',
    subtitle: 'RED DIRT',
    bg: 'radial-gradient(circle at 50% 25%, #2b241c 0%, #0d151d 70%, #060a0f 100%)',
    accent: '#ff682f',
    gold: '#ffbc5c',
    snow: false,
    pageTitle: 'GATE DROP',
  },
};

function resolveTheme() {
  const q = (new URLSearchParams(location.search).get('theme') || window.MM_THEME || 'christmas').toLowerCase();
  return THEMES[q] ? q : 'christmas';
}

const activeId = resolveTheme();
window.MM_THEME = activeId;
window.__mmSetTheme = (id) => {
  if (!THEMES[id]) return;
  window.MM_THEME = id;
  document.title = THEMES[id].pageTitle;
  try {
    const u = new URL(location.href);
    u.searchParams.set('theme', id);
    history.replaceState(history.state, '', u.toString());
  } catch (_) {}
};

const cfg = THEMES[activeId];
document.title = cfg.pageTitle;

window.addEventListener('DOMContentLoaded', () => {
  const statusEl = document.getElementById('status');
  if (!statusEl) return;
  statusEl.style.background = cfg.bg;

  const badge = document.createElement('div');
  badge.id = 'mm-theme-banner';
  badge.style.cssText = [
    'position:fixed', 'top:16%', 'left:50%', 'transform:translateX(-50%)',
    'text-align:center', 'pointer-events:none', 'z-index:20',
    'font-family:system-ui,-apple-system,sans-serif', 'width:min(92vw,560px)',
  ].join(';');
  badge.innerHTML =
    `<div style="font-weight:900;letter-spacing:0.06em;font-size:clamp(22px,4vw,34px);color:#fafcff;text-shadow:0 4px 20px rgba(0,0,0,.65);">${cfg.title}</div>` +
    `<div style="margin-top:8px;font-weight:700;font-size:clamp(13px,2.2vw,16px);color:${cfg.gold};text-shadow:0 2px 10px rgba(0,0,0,.6);">${cfg.subtitle}</div>` +
    `<div style="margin:14px auto 0;width:86px;height:4px;border-radius:4px;background:${cfg.accent};"></div>`;
  statusEl.appendChild(badge);

  if (cfg.snow) {
    const style = document.createElement('style');
    style.textContent = '@keyframes mmSnowFall{0%{transform:translateY(-10vh) translateX(0)}100%{transform:translateY(110vh) translateX(24px)}}';
    document.head.appendChild(style);
    for (let i = 0; i < 34; i++) {
      const f = document.createElement('span');
      const sz = 3 + (i % 5) * 1.4;
      f.style.cssText = `position:fixed;top:-8vh;left:${(i * 29.3) % 100}vw;width:${sz}px;height:${sz}px;border-radius:50%;background:rgba(245,250,255,${0.38 + (i % 4) * 0.14});pointer-events:none;z-index:15;animation:mmSnowFall ${5 + (i % 6) * 1.3}s linear -${(i * 0.7) % 7}s infinite;`;
      statusEl.appendChild(f);
    }
  }
});
})();
