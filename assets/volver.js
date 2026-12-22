// Botón «Un solo link»: siempre abajo a la izquierda, en todas las páginas del sitio (Juan, 22-12-2026).
// La gente instala solo Un solo link y desde ahí visita todo; con este botón siempre puede volver.
(function () {
  if (window.top !== window || document.getElementById('volver-unlink')) return; // dentro de un panel de Staff no sale
  var alto = document.currentScript && document.currentScript.getAttribute('data-alto') || 14; // más arriba si la página ya tiene un botón abajo
  var s = document.createElement('style');
  s.textContent = '#volver-unlink{position:fixed;left:calc(14px + env(safe-area-inset-left));bottom:calc(' + alto + 'px + env(safe-area-inset-bottom));z-index:60;display:inline-flex;align-items:center;gap:6px;height:44px;padding:0 16px 0 10px;border-radius:999px;background:#F2EDE4;color:#1B2145;border:2px solid #1B2145;font:600 15px/1 Outfit,system-ui,sans-serif;letter-spacing:0;text-transform:none;text-decoration:none;box-sizing:border-box}' +
    '#volver-unlink:hover{background:#97A4E6;color:#1B2145}#volver-unlink:focus-visible{outline:3px solid #FF7F57;outline-offset:2px}' +
    'body{padding-bottom:calc(72px + env(safe-area-inset-bottom))!important}@media print{#volver-unlink{display:none}}';
  document.head.appendChild(s);
  var a = document.createElement('a');
  a.id = 'volver-unlink'; a.href = '/'; a.setAttribute('aria-label', 'Volver a Un solo link');
  a.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>Un solo link';
  document.body.appendChild(a);
})();
