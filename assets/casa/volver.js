// Botón «La casa»: pequeño y discreto, abajo a la izquierda. Aparece si se entró desde La casa (/admin),
// con la clave de Juan o la del equipo, y lleva de vuelta a la sección de donde se vino.
(function(){
  try { if (!sessionStorage.getItem('casaClave') && !localStorage.getItem('equipoClave')) return; } catch(e){ return; }
  var p = location.pathname;
  var destino = (p.indexOf('/vision') === 0 || p.indexOf('/equipo/vision') === 0) ? 'eventos/vision' : p.indexOf('/mesa') === 0 ? 'eventos/mesa'
    : p.indexOf('/equipo/noche-blanca') === 0 ? 'eventos/noche-blanca' : p.indexOf('/generosidad') === 0 ? 'paneles' : '';
  function poner(){
    if (document.getElementById('volverCasa')) return;
    var a = document.createElement('a');
    a.id = 'volverCasa'; a.href = '/admin/' + (destino ? '#' + destino : '');
    a.setAttribute('aria-label', 'Volver a La casa');
    a.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg><span>La casa</span>';
    a.style.cssText = 'position:fixed;left:max(12px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));z-index:2147483000;display:inline-flex;align-items:center;gap:4px;height:32px;padding:0 12px 0 8px;border-radius:999px;background:rgba(10,10,10,.72);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,.12);color:rgba(237,233,222,.85);font:600 12px/1 "DM Sans",system-ui,sans-serif;text-decoration:none;opacity:.9';
    document.body.appendChild(a);
    // Si la página tiene su propia barra abajo (Visión), el botón se pone encima de ella.
    function subir(){ var n = document.querySelector('.vnav'); if (n) a.style.bottom = (n.offsetHeight + 10) + 'px'; }
    subir(); setTimeout(subir, 400); window.addEventListener('resize', subir);
  }
  if (document.body) poner(); else document.addEventListener('DOMContentLoaded', poner);
})();
