// VISIÓN · una sola entrada para el equipo: se escribe la clave una vez y el menú
// muestra lo que cada quien puede usar. La clave vive solo mientras la pestaña está abierta.
(function(){
  var get = function(k){ try { return sessionStorage.getItem(k) || ''; } catch(e){ return ''; } };
  var set = function(k, v){ try { v ? sessionStorage.setItem(k, v) : sessionStorage.removeItem(k); } catch(e){} };
  var role = function(){ return get('vision.admin') ? 'admin' : get('vision.staff') ? 'staff' : ''; };
  var path = location.pathname;
  var here = path.indexOf('/vision/admin') === 0 ? 'admin' : path.indexOf('/vision/entregas') === 0 ? 'scan' : 'night';

  var css = document.createElement('style');
  css.textContent = '#out,#logout{display:none !important}body{padding-bottom:calc(76px + env(safe-area-inset-bottom,0px)) !important}.toast{bottom:calc(88px + env(safe-area-inset-bottom,0px)) !important}' +
    '.vnav{position:fixed;left:0;right:0;bottom:0;z-index:20;display:flex;justify-content:center;gap:2px;padding:8px 6px calc(8px + env(safe-area-inset-bottom,0px));background:rgba(27,33,69,.96);border-top:1px solid #363E72}' +
    '.vnav a,.vnav button{flex:1 1 auto;max-width:170px;text-align:center;white-space:nowrap;font:700 12.5px "DM Sans",system-ui,sans-serif;color:#C9C7D6;background:none;border:0;border-radius:12px;padding:13px 6px;text-decoration:none;cursor:pointer}' +
    '.vnav a[aria-current=page]{background:#E6B24C;color:#1B2145}.vnav .in{color:#E6B24C;border:1px solid rgba(230,178,76,.5)}' +
    // Dentro de La Casita el menú de abajo es el de La Casita: este va arriba, sin «Inicio» ni «Salir»
    '.vnav.arriba{position:static;justify-content:flex-start;gap:6px;padding:8px clamp(12px,4vw,40px);background:none;border:0;border-bottom:1px solid #363E72;margin-bottom:12px}.vnav.arriba a{flex:none;padding:9px 16px;border-radius:999px}.vnav.arriba a:first-child,.vnav.arriba button{display:none}' +
    '.vlog{position:fixed;inset:0;z-index:50;background:#1B2145;display:flex;align-items:center;justify-content:center;padding:18px}' +
    '.vlog form{position:relative;width:100%;max-width:380px;background:#232A57;border:1px solid #424A80;border-radius:18px;padding:22px;display:flex;flex-direction:column;gap:12px;color:#F2EDE4;font:400 15px/1.45 "DM Sans",system-ui,sans-serif}' +
    '.vlog h2{font:800 28px/1.05 "Bricolage Grotesque",sans-serif;color:#E6B24C;margin:0}.vlog p{margin:0;color:#C9C7D6}' +
    '.vlog label{display:flex;flex-direction:column;gap:6px;font-size:13px;color:#C9C7D6}.vlog input{background:#1B2145;color:#fff;border:1px solid #424A80;border-radius:10px;padding:13px;font-size:17px}' +
    '.vlog button{font:700 15px "DM Sans",system-ui,sans-serif;border-radius:10px;padding:14px;cursor:pointer;border:1px solid #424A80;background:none;color:#E6B24C}.vlog button[type=submit]{background:#E6B24C;border-color:#E6B24C;color:#1B2145}.vlog .err{color:#ff9d93;min-height:1.2em;text-align:center}.vlog .x{position:absolute;top:10px;right:10px;width:38px;height:38px;padding:0;border:0;color:#C9C7D6;font-size:24px;font-weight:400}';
  document.head.appendChild(css);

  var nav = document.createElement('nav');
  nav.className = 'vnav'; nav.setAttribute('aria-label', 'Secciones del equipo');
  var dentro = window.self !== window.top;
  if (dentro) { nav.className += ' arriba'; document.body.insertBefore(nav, document.body.firstChild); } else document.body.appendChild(nav);
  function link(href, label, id){ return '<a href="' + href + '"' + (here === id ? ' aria-current="page"' : '') + '>' + label + '</a>'; }
  var drawn = null;
  function draw(){
    var r = role(); if (r === drawn) return; drawn = r;
    nav.innerHTML = link('/vision/', 'Inicio', 'home') + link('/vision/equipo/', 'La noche', 'night') + (r ? link('/vision/entregas/', 'Escanear', 'scan') : '') +
      (r === 'admin' ? link('/vision/admin/', 'Panel', 'admin') : '') +
      '<button type="button" class="' + (r ? '' : 'in') + '">' + (r ? 'Salir' : 'Entrar') + '</button>';
    document.querySelectorAll('[data-team]').forEach(function(el){ el.style.display = r ? '' : 'none'; });
  }

  function ask(){
    var box = document.createElement('div'); box.className = 'vlog';
    box.innerHTML = '<form><h2>Equipo Visión</h2><p>Escribe tu clave. La aplicación muestra lo que te corresponde.</p>' +
      '<label>Clave<input type="password" name="key" required maxlength="100" autocomplete="current-password"></label>' +
      '<label>Tu nombre<input name="who" required maxlength="40" autocomplete="given-name"></label>' +
      '<div class="err" role="alert"></div><button type="submit">Entrar</button><button type="button" class="x" aria-label="Volver a Visión">×</button></form>';
    document.body.appendChild(box);
    var f = box.querySelector('form'), err = box.querySelector('.err');
    try { f.who.value = localStorage.getItem('vision.who') || ''; } catch(e){}
    box.querySelector('.x').addEventListener('click', function(){ location.href = '/vision/'; });
    f.addEventListener('submit', function(e){
      e.preventDefault(); err.textContent = '';
      var key = f.key.value.trim(), who = f.who.value.trim();
      var done = function(admin){
        set('vision.admin', admin ? key : ''); set('vision.staff', key);
        try { localStorage.setItem('vision.who', who); } catch(x){}
        box.remove(); draw();
        if (here === 'admin' || here === 'scan') location.reload(); else location.href = admin ? '/vision/admin/' : '/vision/entregas/';
      };
      var check = function(path, header, value){ var h = {}; h[header] = value; return fetch('/api/vision' + path, {headers: h, cache: 'no-store'}); };
      // La clave del panel solo admite caracteres simples en la cabecera.
      var asAdmin = /^[\x20-\x7e]+$/.test(key) ? check('/admin/overview', 'x-admin-key', key) : Promise.resolve({ok: false});
      asAdmin.then(function(r){
        if (r.ok) return done(true);
        return check('/staff/check', 'x-staff-key', encodeURIComponent(key)).then(function(s){
          if (s.ok) return done(false);
          return s.json().then(function(j){ err.textContent = j.message || 'Clave incorrecta.'; });
        });
      }).catch(function(){ err.textContent = 'Sin conexión. Intenta de nuevo.'; });
    });
    f.key.focus();
  }

  nav.addEventListener('click', function(e){
    if (!e.target.closest('button')) return;
    if (!role()) return ask();
    set('vision.admin', ''); set('vision.staff', ''); location.href = '/vision/';
  });
  draw();
  // Toda la zona del equipo tiene una sola entrada. Con la sesión abierta, "Equipo" lleva directo a su pantalla.
  var wanted = location.hash === '#entrar';
  if (wanted) history.replaceState(null, '', path);
  if (!role()) ask(); else if (wanted) location.href = role() === 'admin' ? '/vision/admin/' : '/vision/entregas/';
  setInterval(draw, 1000); // las pantallas con su propio ingreso actualizan el menú
})();
