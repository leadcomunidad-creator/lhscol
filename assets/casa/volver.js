// Páginas que se abren dentro de La Casita (/admin/#ver/…): se vuelve con el menú de La Casita, así que aquí no va ningún botón.
// Solo se cuida que un enlace a La Casita la abra en toda la ventana y no una dentro de otra.
(function(){
  if (window.self === window.top) return;
  document.documentElement.classList.add('dentro');
  // En el celular, el menú de La Casita flota abajo: se deja espacio para que no tape lo último de la página.
  var css = document.createElement('style');
  css.textContent = '.dentro #logout,.dentro #salir{display:none !important}@media (max-width:899px){.dentro body{padding-bottom:calc(112px + env(safe-area-inset-bottom,0px)) !important}.dentro .toast{bottom:calc(112px + env(safe-area-inset-bottom,0px)) !important}}';
  document.head.appendChild(css);
  document.addEventListener('click', function(e){
    var a = e.target.closest && e.target.closest('a[href]');
    if (a && a.origin === location.origin && /^\/(staff|admin)\/?$/.test(a.pathname)) a.target = '_top';
  }, true);
})();
