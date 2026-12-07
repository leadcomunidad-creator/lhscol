// Botón «La casa»: solo aparece si se entró desde La casa (/admin). El equipo no lo ve.
(function(){
  try { if (!sessionStorage.getItem('casaClave')) return; } catch(e){ return; }
  var p = location.pathname, cuarto = p.indexOf('/vision') === 0 ? 'salon' : p.indexOf('/mesa') === 0 ? 'comedor' : p.indexOf('/generosidad') === 0 ? 'generosidad' : '';
  function poner(){
    if (document.getElementById('volverCasa')) return;
    var a = document.createElement('a');
    a.id = 'volverCasa'; a.href = '/admin/' + (cuarto ? '#' + cuarto : '');
    a.setAttribute('aria-label', 'Volver a La casa');
    a.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg><span>La casa</span>';
    a.style.cssText = 'position:fixed;left:max(14px,env(safe-area-inset-left));bottom:max(14px,env(safe-area-inset-bottom));z-index:2147483000;display:inline-flex;align-items:center;gap:6px;height:40px;padding:0 16px 0 11px;border-radius:999px;background:rgba(16,16,16,.88);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);border:1px solid rgba(200,178,115,.45);color:#E8D9A8;font:600 13.5px/1 "DM Sans",system-ui,sans-serif;text-decoration:none;box-shadow:0 6px 20px rgba(0,0,0,.35)';
    document.body.appendChild(a);
    // Si la página tiene su propia barra abajo (Visión), el botón se pone encima de ella.
    function subir(){ var n = document.querySelector('.vnav'); if (n) a.style.bottom = (n.offsetHeight + 12) + 'px'; }
    subir(); setTimeout(subir, 400); window.addEventListener('resize', subir);
  }
  if (document.body) poner(); else document.addEventListener('DOMContentLoaded', poner);
})();
