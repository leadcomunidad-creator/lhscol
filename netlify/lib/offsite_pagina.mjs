// Textos y página del Offsite. La página se arma en el servidor y solo se entrega a quien ya confirmó.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = (n) => '$' + Math.round(n).toLocaleString('es-CO').replace(/,/g, '.');
const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const largo = (f) => { const [, m, d] = f.split('-').map(Number); return `${d} de ${MES[m - 1]}`; };
const NUM = ['', 'una cuota', 'dos cuotas', 'tres cuotas', 'cuatro cuotas', 'cinco cuotas', 'seis cuotas', 'siete cuotas', 'ocho cuotas', 'nueve cuotas', 'diez cuotas', 'once cuotas', 'doce cuotas'];

// «Samuel (6) y Luna (3)»
export const conHijos = (l) => l.map((h) => `${h.nombre} (${h.edad})`).join(', ').replace(/, ([^,]*)$/, ' y $1');

export function textos(i, a) {
  const p = i.tipo === 'pareja', hasta = largo(a.confirmarHasta);
  return {
    nombre: i.nombre,
    tocar: p ? 'Toquen el sobre para abrirlo' : 'Toca el sobre para abrirlo',
    quiero: p ? 'Queremos que estén con nosotros en el Offsite.' : 'Queremos que estés con nosotros en el Offsite.',
    valor: `Valor estimado: ${peso(a.valorPersona)} por persona. Puede cambiar más cerca de la fecha.`,
    oir: p ? 'Escuchen lo que les queremos decir' : 'Escucha lo que te queremos decir',
    si: p ? 'Confirmamos, vamos' : 'Confirmo, voy',
    no: p ? 'Esta vez no podemos' : 'Esta vez no puedo',
    ninosT: p ? '¿Van con niños?' : '¿Vas con niños?',
    ninosP: 'Los niños van y no pagan. Solo necesitamos saber quiénes son para acomodarlos a todos.',
    solos: p ? 'No, vamos los dos' : 'No, voy sin niños',
    conNinos: 'Sí, con niños',
    gracias: 'Gracias por confirmar, ' + i.nombre,
    cuento: p ? 'Ya contamos con ustedes del 28 al 31 de mayo. Su lugar en la mesa queda guardado.' : 'Ya contamos contigo del 28 al 31 de mayo. Tu lugar en la mesa queda guardado.',
    entrar: 'Ver lo que nos espera',
    cambia: p ? 'Si algo llega a cambiar, hablen directamente con Juan o con Lili.' : 'Si algo llega a cambiar, habla directamente con Juan o con Lili.',
    falta: p ? 'Nos van a hacer falta' : 'Nos vas a hacer falta',
    noNota: `Gracias por contarnos. Si algo cambia, este link sigue abierto hasta el ${hasta}.`,
  };
}

const GAL = [['noche', 'La piscina, de noche'], ['fogata', 'La fogata'], ['mesa', 'La mesa larga'], ['cuarto1', 'Las habitaciones'], ['sala', 'La sala'], ['cocina', 'Los asados'], ['entrada', 'El corredor'], ['atardecer', 'El atardecer'], ['cuarto2', 'La vista al despertar']];
const TIENE = ['Piscina', 'Jacuzzi', 'Turco', 'Fogata', 'Zona de asados', 'Billar', 'Ping pong', 'Sapo'];
const DIAS = [['28', 'Viernes', 'lav', ['Llegada desde las 3:00 p. m.', 'Piscina y descanso', 'Cena de bienvenida']], ['29', 'Sábado', 'ver', ['Café y STARS', 'Desayuno y mensaje', 'Tarde libre', 'Asado, música y oración en la fogata']], ['30', 'Domingo', 'mos', ['Café y STARS', 'Desayuno y mensaje', 'Tarde libre', 'Cena, Santa Cena y oración por cada uno']], ['31', 'Lunes', 'cor', ['Café y STARS', 'Desayuno y mensaje', 'Foto de todos', 'Salida a las 12:00 m.']]];
const COL = ['lav', 'tur', 'ver', 'mos', 'cor'];
const EST = { recibida: 'Recibida', revision: 'En revisión', atrasada: 'Atrasada', sigue: 'Sigue esta', pendiente: 'Pendiente' };
const VIV = [
  ['Primer offsite', 'Mayo de 2023', ['El grupo celebrando un cumpleaños', 'Todos junto a la piscina', 'La mesa servida', 'Varios amigos en la piscina', 'En el carro, camino a la finca', 'La bicicleta en el parque del pueblo', 'La finca vista desde arriba', 'Un paseo en bicicleta por el pueblo', 'Descansando al sol']],
  ['Segundo offsite', 'Noviembre de 2023', ['El grupo en la calle', 'Todos en una mesa larga', 'Orando abrazados', 'Juntos en el auditorio', 'Una noche en las escaleras', 'Algunos dormidos en el sofá', 'El auditorio con velas encendidas', 'El grupo frente al árbol de Navidad', 'Una vela encendida frente al nombre de Jesús']],
  ['Tercer offsite', 'Noviembre de 2024', ['El grupo completo en la sala', 'Un abrazo entre amigos', 'Orando abrazados', 'Todos escuchando el mensaje en la sala', 'Bailando junto a la piscina', 'Una niña baila con los demás', 'Un café al amanecer, frente a las montañas', 'Descansando en la hamaca', 'Los dos perros junto a la piscina']],
];

// Preguntas de arranque. Desde el panel, Juan las cambia, ordena, quita o agrega (quedan en Blobs).
// q y r: como las lee una pareja (y Juan en el panel). q1 y r1: para una persona sola; se van cuando Juan cambia la pregunta.
export const PREGUNTAS = [
  { id: 'p1', q: '¿Podemos llevar a los niños?', r: 'Sí. Los niños van y no pagan. Si falta alguno en la lista, escríbanle a Juan o a Lili con el nombre y la edad.', q1: '¿Puedo llevar niños?', r1: 'Sí. Los niños van y no pagan. Si falta alguno en la lista, escríbele a Juan o a Lili con el nombre y la edad.' },
  { id: 'p2', q: '¿Qué cubre el valor?', r: 'El hospedaje. El transporte va por cuenta de cada quien, y cada comida la pone la pareja o el grupo al que le toca.' },
  { id: 'p3', q: '¿El valor puede cambiar?', r: 'Sí. {valor} por persona es un estimado. Si hay que ajustarlo, les avisamos con tiempo.', r1: 'Sí. {valor} por persona es un estimado. Si hay que ajustarlo, te avisamos con tiempo.' },
  { id: 'p4', q: '¿Cómo pagamos?', r: 'Directamente a Juan o a Carlos, por transferencia o en efectivo. Después reporten el pago en esta página, en «La cuenta de ustedes». Cuando lo revisemos, aparece ahí.', q1: '¿Cómo pago?', r1: 'Directamente a Juan o a Carlos, por transferencia o en efectivo. Después reporta el pago en esta página, en «Tu cuenta». Cuando lo revisemos, aparece ahí.' },
  { id: 'p5', q: '¿La finca ya está separada?', r: 'Todavía no. Es la que tenemos vista, y para apartarla necesitamos que todos estemos al día con las cuotas. Si ya no está disponible, buscamos otra.' },
  { id: 'p6', q: '¿Dónde vamos a dormir?', r: 'Cada pareja tiene su propia habitación. Quienes van solos comparten de a dos: hombres con hombres y mujeres con mujeres.', q1: '¿Dónde voy a dormir?' },
  { id: 'p7', q: '¿A qué hora llegamos y salimos?', r: 'El viernes 28 de mayo, desde las 3:00 p. m. El lunes 31, que es festivo, salimos a las 12:00 m.' },
  { id: 'p8', q: '¿Cómo llegamos?', r: 'La finca queda a diez minutos de Filandia, Quindío. Cada quien va por su cuenta, y podemos compartir carros.', q1: '¿Cómo llego?' },
  { id: 'p9', q: '¿Cómo funcionan las comidas?', r: 'Cada una la prepara una pareja o un grupo: escoge la receta, lleva los alimentos y cocina. Más adelante les contamos cuál les toca.', r1: 'Cada una la prepara una pareja o un grupo: escoge la receta, lleva los alimentos y cocina. Más adelante te contamos cuál te toca.' },
  { id: 'p10', q: '¿Y si al final no podemos ir?', r: 'Hablen directamente con Juan o con Lili lo antes posible.', q1: '¿Y si al final no puedo ir?', r1: 'Habla directamente con Juan o con Lili lo antes posible.' },
];
export const leerPreguntas = (l, a, solo) => l.map((x) => ({ id: x.id, q: (solo && x.q1) || x.q, r: ((solo && x.r1) || x.r).replaceAll('{valor}', peso(a.valorPersona)) }));

export function pagina(i, a, c, { habitacion, comidas, preguntas, token }) {
  const p = i.tipo === 'pareja', f = `/api/offsite/i/${encodeURIComponent(token)}/archivo/`;
  const iguales = c.cuotas.every((x) => x.valor === c.cuotas[0].valor);
  const enCuotas = `en ${NUM[c.cuotas.length]}${iguales ? ' de ' + peso(c.cuotas[0].valor) : ''}`;
  const toca = comidas && comidas.length ? `<p><strong>${p ? 'A ustedes les toca' : 'A ti te toca'}:</strong> ${esc(comidas.map((x) => `${x.nombre.charAt(0).toLowerCase() + x.nombre.slice(1)} del ${x.dia.toLowerCase()}`).join(' y '))}.</p>`
    : `<p>${p ? 'Más adelante les contamos qué comida les toca.' : 'Más adelante te contamos qué comida te toca.'}</p>`;
  const cuentaTxt = a.cuenta ? `<p class="cu">${esc(a.cuenta).replace(/\n/g, '<br>')}</p>` : '';
  return `<header class="hero"><img src="/assets/offsite/piscina.jpg" alt="La finca y la piscina al atardecer"><div><div class="in"><h1>¡Qué alegría que ${p ? 'vengan' : 'vengas'}!</h1><div class="d"><p>Esto es lo que ${p ? 'van' : 'vas'} a encontrar en el Offsite 2027, el retiro de la mesa de Juan y Lili.</p><p><b>28 al 31 de mayo</b>Viernes a lunes festivo</p><p><b>Filandia, Quindío</b>Llegada desde las 3:00 p. m.</p></div><p class="van"><b>${p ? 'Quiénes van' : 'Quién va'}:</b> ${esc(i.nombre)}${i.hijos.length ? ', con ' + esc(conHijos(i.hijos)) : ''}. ${p ? 'Si falta alguien o algo cambia, escríbanle a Juan o a Lili.' : 'Si falta alguien o algo cambia, escríbele a Juan o a Lili.'}</p></div></div></header>
<section class="falta" id="falta" hidden><div class="in"><p class="fd"><span id="fl">Faltan</span><b id="fn"></b><span id="ft">días para encontrarnos</span></p><p class="fh" id="fh" aria-hidden="true"></p></div></section>
<section class="b"><div class="in"><div class="cab"><h2>La finca</h2><p>Queda a diez minutos de Filandia, con vista abierta a las montañas. Toda la casa es para nosotros.</p>${habitacion ? `<p><strong>${p ? 'Su habitación' : 'Tu habitación'}:</strong> ${esc(habitacion.nombre)}.</p>` : ''}</div><div class="estim apar"><h3>Es la finca que tenemos vista</h3><p>Todavía no está separada. Para apartarla a tiempo necesitamos que todos estemos al día con las cuotas. Si cuando la vayamos a reservar ya no está disponible, buscamos otra y ${p ? 'les' : 'te'} avisamos.</p></div><div class="gal">${GAL.map(([x, t], k) => `<figure${k ? '' : ' class="g"'}><img src="/assets/offsite/${x}.jpg" alt="${t}" loading="lazy"><figcaption>${t}</figcaption></figure>`).join('')}</div><ul class="tiene">${TIENE.map((x) => `<li>${x}</li>`).join('')}</ul></div></section>
<section class="b vivido"><div class="in"><div class="cab"><h2>Así lo hemos vivido</h2><p>Estos son algunos momentos de los offsites anteriores.</p></div><div class="tabs" id="tabs">${VIV.map(([n], k) => `<button type="button" aria-pressed="${!k}"><span>${n}</span></button>`).join('')}</div><div class="car" id="car" tabindex="0" role="region" aria-label="Fotos de los offsites anteriores">${VIV.map(([n, f0, l], s) => `<div class="pan"><p class="cu0"><b>${n}</b> ${f0}</p><div class="vg">${l.map((x, k) => `<img src="${f}o${s + 1}_${k + 1}" alt="${x}"${s ? ' loading="lazy"' : ''}>`).join('')}</div></div>`).join('')}</div></div></section>
<section><div class="b dcab"><div class="in cab"><h2>Cuatro días</h2><p>Cada día empieza temprano, con café y STARS. Después del desayuno hay un mensaje, y el resto es para caminar, reírse, compartir y conocerse.</p></div></div><div class="dias">${DIAS.map(([n, d, k, l]) => `<div class="dia" style="background:var(--${k})"><h3>${d}</h3><strong>${n}</strong><ul>${l.map((x) => `<li>${x}</li>`).join('')}</ul></div>`).join('')}</div></section>
<section class="b com"><div class="in"><div class="cf"><img src="${f}comida" alt="El desayuno servido, con un mensaje escrito a mano en cada plato"><img src="${f}comida2" alt="Una carta en cada puesto: comer es rico, pero sabe mejor con amigos como tú"></div><div class="x"><h2>Nos servimos los unos a los otros</h2><p>Cada comida la prepara una pareja o un grupo: escoge la receta, lleva los alimentos y cocina. Los demás solo se sientan a la mesa.</p><div class="sor"><h3>Y siempre hay una sorpresa</h3><p>Quien da la comida trae algo más: una carta, un dulce, una canción, unas palabras. Lo que quiera.</p></div>${toca}</div></div></section>
<section class="b val"><div class="in"><div class="cab"><h2>Valor estimado</h2></div><p class="monto">${peso(c.total)}</p><p class="por">${p ? 'por los dos' : 'por persona'}, ${enCuotas}</p><div class="estim"><h3>Este valor puede cambiar</h3><p>${peso(a.valorPersona)} por persona es un estimado. Más cerca de la fecha, con las cuentas claras, ${p ? 'les' : 'te'} contamos si queda igual o si hay que ajustar las cuotas o recoger algo adicional entre todos.</p></div><ul class="cuo">${c.cuotas.map((x, k) => `<li style="background:var(--${COL[k % 5]})"><span>${largo(x.fecha)}</span><b>${peso(x.valor)}</b></li>`).join('')}</ul><p class="nota"><strong>Con las cuotas a tiempo podemos separar la finca.</strong> El valor cubre el hospedaje. El transporte va por cuenta de cada quien, y podemos compartir carros. Los niños van y no pagan.</p></div></section>
<section class="b cta" id="cuenta"><div class="in"><div class="res"><h2>${p ? 'La cuenta de ustedes' : 'Tu cuenta'}</h2><dl><div><dt>${p ? 'Llevan' : 'Llevas'}</dt><dd>${peso(c.pagado)}</dd></div><div><dt>Falta</dt><dd>${peso(c.falta)}</dd></div></dl><p class="sobre-est">Sobre un valor estimado de ${peso(c.total)}, que puede cambiar.</p><div class="bar" style="grid-template-columns:repeat(${c.cuotas.length},1fr)">${c.cuotas.map((x, k) => `<i${x.estado === 'recibida' ? ` style="background:var(--${COL[k % 5]})"` : ''}></i>`).join('')}</div><ul class="est">${c.cuotas.map((x) => `<li><span>${largo(x.fecha)}</span><b>${EST[x.estado]}</b></li>`).join('')}</ul>${c.revision ? `<p class="rev">${peso(c.revision)} en revisión. Apenas lo veamos, aparece aquí.</p>` : ''}${i.pagos.some((x) => x.estado === 'rechazado') && !c.revision ? '<p class="rev">Hay un pago que no pudimos comprobar. Escríbele a Juan o a Carlos.</p>' : ''}</div>
${c.falta <= 0 ? `<div class="listo"><h3>Las cuotas están completas</h3><p>Gracias. Si al final hay que ajustar algo, ${p ? 'les' : 'te'} avisamos con tiempo.</p></div>` : `<form id="pago"><h3>Reportar un pago</h3><p>Se paga directamente a Juan o a Carlos.</p>${cuentaTxt}<label for="recibio">¿A quién se le pagó?<select id="recibio"><option>Juan</option><option>Carlos</option></select></label><label for="metodo">¿Cómo se pagó?<select id="metodo"><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option></select></label><label for="valor">Valor<input id="valor" inputmode="numeric" autocomplete="off" value="${peso(c.proxima ? c.proxima.falta : c.falta)}"></label><label for="comp" id="lcomp">Foto del comprobante<span class="arch" id="arch">Escoger la foto</span><input id="comp" type="file" accept="image/*,application/pdf"></label><button class="btn">Enviar</button><p class="err" id="perr" role="alert"></p></form>`}</div></section>
${preguntas.length ? `<section class="b preg" id="preguntas"><div class="in"><h2>Preguntas</h2><div class="pr">${preguntas.map((x) => `<details><summary>${esc(x.q)}</summary><p>${esc(x.r).replace(/\n/g, '<br>')}</p></details>`).join('')}<p class="otra">${p ? '¿Tienen otra pregunta? Escríbannos por WhatsApp.' : '¿Tienes otra pregunta? Escríbenos por WhatsApp.'}</p></div></div></section>` : ''}
<footer><div class="in">Offsite 2027. La mesa de Juan y Lili.</div></footer>`;
}
