// Mensajes del Offsite: Juan los prepara en el panel y los envía él mismo por WhatsApp. Nada sale solo.
// Textos de arranque; Juan los cambia, quita o agrega (quedan en Blobs). Sirven igual a una pareja y a una persona.
// para: confirmado = quienes van · invitado = no han respondido · cuota = quienes van y tienen una cuota por pagar.
const cuota = (id, fecha, titulo, texto) => ({ id, fecha, titulo, texto, para: 'cuota', link: true });
export const MENSAJES = [
  { id: 'm1', fecha: '2026-12-28', titulo: 'Últimos días para confirmar', para: 'invitado', link: true, texto: 'El 31 de diciembre cerramos la lista del Offsite. Con Lili nos encantaría compartir esos días. Aquí está la invitación.' },
  cuota('m2', '2027-01-12', 'Primera cuota', 'Empezamos a juntar lo del Offsite. Esta semana va la primera cuota.'),
  cuota('m3', '2027-02-12', 'Segunda cuota', 'Esta semana va la segunda cuota del Offsite.'),
  { id: 'm4', fecha: '2027-02-17', titulo: 'Faltan 100 días', para: 'confirmado', link: true, texto: 'Faltan 100 días para el Offsite. Con Lili ya estamos contando.' },
  cuota('m5', '2027-03-12', 'Tercera cuota', 'Esta semana va la tercera cuota del Offsite. Con esta pasamos de la mitad.'),
  cuota('m6', '2027-04-12', 'Cuarta cuota', 'Esta semana va la cuarta cuota del Offsite. Ya casi.'),
  { id: 'm7', fecha: '2027-04-28', titulo: 'Falta un mes: las comidas', para: 'confirmado', link: true, texto: 'Falta un mes para el Offsite. Es buen momento para ir pensando la receta de la comida que toca preparar. El menú es sorpresa: solo nos lo cuentan a Lili y a mí.' },
  cuota('m8', '2027-05-12', 'Última cuota', 'Esta semana va la última cuota del Offsite. Gracias por ayudarnos a llegar hasta aquí.'),
  { id: 'm9', fecha: '2027-05-21', titulo: 'Qué empacar', para: 'confirmado', link: true, texto: 'En una semana nos vemos. Para empacar: vestido de baño, ropa abrigada para la noche, la Biblia y lo de la comida que toca preparar.' },
  { id: 'm10', fecha: '2027-05-27', titulo: 'Mañana nos vemos', para: 'confirmado', link: true, texto: 'Mañana nos vemos en Filandia. La llegada es desde las 3:00 p. m. Buen viaje.' },
  { id: 'm11', fecha: '2027-06-01', titulo: 'Gracias', para: 'confirmado', link: false, texto: 'Con Lili estamos muy agradecidos por estos días. Gracias por compartir la mesa con nosotros.' },
];
export const PARA = ['confirmado', 'invitado', 'cuota'];
const mas = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// A quién le toca cada mensaje. En los de cuota: lo que le falta de las cuotas que vencen hasta 10 días después de la fecha.
export function destinos(m, invitados, cuenta) {
  const l = [];
  for (const i of invitados) {
    if (i.estado !== (m.para === 'invitado' ? 'invitado' : 'confirmado')) continue;
    const d = { id: i.id, at: m.enviados?.[i.id] || '' };
    if (m.para === 'cuota') {
      const c = cuenta(i).cuotas.filter((x) => x.fecha <= mas(m.fecha, 10) && x.falta > 0);
      if (c.length) { d.valor = c.reduce((s, x) => s + x.falta, 0); d.vence = c.at(-1).fecha; } else if (!d.at) continue;
    }
    l.push(d);
  }
  return l;
}
// Se avisa desde su fecha y durante una semana; después ya pasó.
export const toca = (m, hoy) => m.fecha <= hoy && hoy <= mas(m.fecha, 6);
