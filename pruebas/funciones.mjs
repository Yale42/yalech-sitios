// Pruebas de funcionamiento: usa formularios y botones como un visitante y revisa el resultado.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import path from 'node:path';

import { fileURLToPath } from 'node:url';
import os from 'node:os';
// Uso: node pruebas/funciones.mjs   (abre las páginas directo del disco; necesita google-chrome)
// Usa los formularios y botones como un visitante y revisa el resultado. Termina con «N de M pruebas pasaron».
const root = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[3] || os.tmpdir();
const port = 9339;
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, '--user-data-dir=' + path.join(base, 'yalech-pruebas-sitios'), 'about:blank'], { stdio: 'ignore' });
let ws, id = 0; const pending = new Map();
const send = (method, params = {}, sessionId) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });

// Próximas fechas por día de la semana (0=dom), en formato yyyy-mm-dd
const plus = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
// Se brinca el 25 de diciembre y el 1 de enero: esos días los negocios cierran
const next = (dow, plusWeeks = 1) => { const d = new Date(); d.setDate(d.getDate() + ((dow - d.getDay() + 7) % 7) + 7 * plusWeeks); const f = () => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; if (['12-25', '01-01'].includes(f().slice(5))) d.setDate(d.getDate() + 7); return f(); };

// Una prueba puede llevar una fecha y hora (4º dato): la página la toma como «ahora»
const relojFalso = f => `(() => { const R = Date, dif = new R('${f}') - R.now();
  class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + dif); } static now() { return R.now() + dif; } }
  window.Date = D; })();`;

// Helpers que se inyectan en la página
const HELP = `
  window.__opened = [];
  window.open = (u) => { window.__opened.push(decodeURIComponent(u)); return null; };
  window.set = (sel, v) => { const el = document.querySelector(sel); el.value = v; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); };
  window.check = (sel) => { const el = document.querySelector(sel); el.checked = true; el.dispatchEvent(new Event('change', {bubbles:true})); };
  window.submit = (sel) => document.querySelector(sel).requestSubmit();
  window.txt = (sel) => document.querySelector(sel)?.textContent.trim();
  window.vis = (sel) => { const el = document.querySelector(sel); return !!el && el.checkVisibility(); };
`;

const tests = [
  // ---------- Restaurante ----------
  ['restaurante/visitanos.html', 'Reserva normal (jueves 20:00, 4 personas) abre WhatsApp con los datos', `
    set('#nombre','Ana'); set('#fecha','${next(4)}'); set('#hora','20:00'); set('#personas','4'); submit('#reservar-form');
    const m = __opened[0] || ''; ({ ok: m.includes('wa.me/') && m.includes('Nombre: Ana') && m.includes('Hora: 20:00') && m.includes('Personas: 4'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['restaurante/visitanos.html', 'Reserva en lunes: muestra error y NO abre WhatsApp', `
    set('#nombre','Ana'); set('#fecha','${next(1)}'); set('#hora','14:00'); submit('#reservar-form');
    ({ ok: __opened.length === 0 && vis('#form-error'), info: txt('#form-error') })`],
  ['restaurante/visitanos.html', 'Reserva domingo 18:30 (cierra 19:00): muestra error', `
    set('#nombre','Ana'); set('#fecha','${next(0)}'); set('#hora','18:30'); submit('#reservar-form');
    ({ ok: __opened.length === 0 && vis('#form-error'), info: txt('#form-error') })`],
  ['restaurante/visitanos.html', 'Tabla de horarios marca el día de hoy', `
    const r = document.querySelector('.hours tr.is-today'); const f = ['12-25', '01-01'].some(x => hoyISO().endsWith(x));
    ({ ok: !!r && (f ? r.dataset.day === 'festivo' : +r.dataset.day === new Date().getDay()), info: r?.textContent.trim() })`],
  ['restaurante/visitanos.html', 'Reservar el 25 de diciembre: avisa que es día festivo y no abre WhatsApp', `
    set('#nombre','Ana'); set('#fecha','2026-12-25'); set('#hora','14:00'); submit('#reservar-form');
    ({ ok: __opened.length === 0 && txt('#form-error') === 'El 25 de diciembre cerramos por día festivo. Elige otro, por favor.', info: txt('#form-error') })`, '2026-12-20T12:00'],
  ['restaurante/visitanos.html', 'El 1 de enero (viernes) dice «Día festivo · abre mañana» y marca la fila de festivos', `
    ({ ok: txt('[data-status]') === 'Día festivo · abre mañana a las 13:00' && document.querySelector('.hours tr.is-today')?.dataset.day === 'festivo', info: txt('[data-status]') })`, '2027-01-01T15:00'],
  ['restaurante/index.html', 'Aviso abierto/cerrado tiene texto real', `
    const t = txt('[data-status]'); ({ ok: /^(Abierto|Cerrado) · /.test(t), info: t })`],
  ['restaurante/index.html', 'Menú de celular abre y cierra', `
    document.querySelector('.header [data-drawer]').click(); const a = document.querySelector('.drawer').classList.contains('open');
    document.querySelector('.drawer [data-drawer]').click(); const b = document.querySelector('.drawer').classList.contains('open');
    ({ ok: a && !b, info: 'abre=' + a + ' cierra=' + !b })`],

  // ---------- Dental ----------
  ['dental/agenda.html?t=ortodoncia', 'Viniendo de "Agendar ortodoncia", el motivo ya está elegido', `
    ({ ok: document.querySelector('#motivo').value === 'ortodoncia', info: document.querySelector('#motivo').selectedOptions[0].textContent })`],
  ['dental/agenda.html', 'Cita normal (martes, tarde) abre WhatsApp con los datos', `
    set('#nombre','Luis Pérez'); set('#tel','3312345678'); set('#fecha','${next(2)}'); check('[name=turno][value=Tarde]'); submit('#cita-form');
    const m = __opened[0] || ''; ({ ok: m.includes('Luis Pérez') && m.includes('3312345678') && m.includes('en la tarde'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['dental/agenda.html', 'Cita en domingo: error y no abre WhatsApp', `
    set('#nombre','Luis'); set('#tel','33'); set('#fecha','${next(0)}'); submit('#cita-form');
    ({ ok: __opened.length === 0 && vis('.form-error'), info: txt('.form-error') })`],
  ['dental/agenda.html', 'Cita el 1 de enero: avisa que es día festivo', `
    set('#nombre','Luis'); set('#tel','33'); set('#fecha','2027-01-01'); submit('#cita-form');
    ({ ok: __opened.length === 0 && txt('.form-error').startsWith('El 1 de enero cerramos por día festivo'), info: txt('.form-error') })`, '2026-12-28T10:00'],
  ['dental/agenda.html', 'Sábado en la tarde: error', `
    set('#nombre','Luis'); set('#tel','33'); set('#fecha','${next(6)}'); check('[name=turno][value=Tarde]'); submit('#cita-form');
    ({ ok: __opened.length === 0 && vis('.form-error'), info: txt('.form-error') })`],

  // ---------- Cabañas ----------
  ['cabanas/reservar.html', 'Ocote, viernes→domingo (2 noches finde) = $6,400', `
    set('#llegada','${next(5)}'); set('#salida','${plus(next(5), 2)}'); check('[name=cabana][value=ocote]');
    ({ ok: txt('[data-sum=total]') === '$6,400', info: txt('[data-sum=noches]') + ' → ' + txt('[data-sum=total]') })`],
  ['cabanas/reservar.html', 'Neblina, lunes→jueves (3 noches semana) = $5,700', `
    set('#llegada','${next(1)}'); const d = new Date('${next(1)}T12:00'); d.setDate(d.getDate()+3); set('#salida', d.toISOString().slice(0,10)); check('[name=cabana][value=neblina]');
    ({ ok: txt('[data-sum=total]') === '$5,700', info: txt('[data-sum=noches]') + ' → ' + txt('[data-sum=total]') })`],
  ['cabanas/reservar.html', 'Con mascota suma $300 y aparece la línea', `
    set('#llegada','${next(1)}'); const d = new Date('${next(1)}T12:00'); d.setDate(d.getDate()+1); set('#salida', d.toISOString().slice(0,10)); check('[name=cabana][value=neblina]');
    const sin = txt('[data-sum=total]'); const linea0 = vis('[data-sum=mascota]');
    check('[name=mascota]'); ({ ok: sin === '$1,900' && txt('[data-sum=total]') === '$2,200' && !linea0 && vis('[data-sum=mascota]'), info: sin + ' → ' + txt('[data-sum=total]') })`],
  ['cabanas/reservar.html', '5 huéspedes en Ocote (máx. 4): avisa y no abre WhatsApp', `
    set('#llegada','${next(1)}'); const d = new Date('${next(1)}T12:00'); d.setDate(d.getDate()+1); set('#salida', d.toISOString().slice(0,10));
    set('#huespedes','5'); check('[name=cabana][value=ocote]'); set('#nombre','Eva'); submit('#reserva-form');
    ({ ok: __opened.length === 0 && vis('.form-error'), info: txt('.form-error') })`],
  ['cabanas/reservar.html', 'Cambiar a 3 huéspedes pasa de Neblina a Ocote; volver a Neblina avisa y esconde el total', `
    set('#llegada','${next(1)}'); set('#salida','${plus(next(1), 2)}'); check('[name=cabana][value=neblina]'); set('#huespedes','3');
    const auto = document.querySelector('[name=cabana]:checked')?.value; check('[name=cabana][value=neblina]');
    const atenuada = document.querySelector('[name=cabana][value=neblina]').closest('label').classList.contains('no-cabe');
    ({ ok: auto === 'ocote' && atenuada && vis('.form-error') && !vis('.summary .total') && txt('.form-error').includes('Ocote o Roble'), info: 'auto=' + auto + ' · ' + txt('.form-error') })`],
  [`cabanas/reservar.html?llegada=${next(5)}&salida=${plus(next(5), 2)}&huespedes=5`, 'Desde el buscador: llena fechas y elige la cabaña que cabe (Roble para 5)', `
    ({ ok: document.querySelector('#llegada').value === '${next(5)}' && document.querySelector('[name=cabana]:checked')?.value === 'roble', info: 'cabaña=' + document.querySelector('[name=cabana]:checked')?.value + ' total=' + txt('[data-sum=total]') })`],
  ['cabanas/reservar.html', 'Reserva completa abre WhatsApp con total', `
    set('#llegada','${next(5)}'); set('#salida','${plus(next(5), 2)}'); check('[name=cabana][value=roble]'); set('#huespedes','6'); set('#nombre','Grupo Eva'); submit('#reserva-form');
    const m = __opened[0] || ''; ({ ok: m.includes('Cabaña: Roble') && m.includes('Total: $8,400'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['cabanas/index.html', 'Buscador: elegir llegada pone salida un día después', `
    set('.search [name=llegada]','${next(3)}'); const s = document.querySelector('.search [name=salida]').value; const e = new Date('${next(3)}T12:00'); e.setDate(e.getDate()+1);
    ({ ok: s === e.toISOString().slice(0,10), info: 'salida=' + s })`],

  // ---------- Vivero (tienda) ----------
  ['vivero/tienda.html', 'Filtro "Poca luz" deja solo esas plantas', `
    document.querySelector('.chip[data-filter=poca-luz]').click();
    const n = document.querySelectorAll('[data-shop] .product').length; ({ ok: n === 3 && txt('[data-count]') === '3 plantas', info: txt('[data-count]') })`],
  ['vivero/tienda.html?c=cactus', 'Viniendo de la categoría Cactus, ya está filtrado', `
    ({ ok: document.querySelectorAll('[data-shop] .product').length === 2 && document.querySelector('.chip[data-filter=cactus]').getAttribute('aria-pressed') === 'true', info: txt('[data-count]') })`],
  ['vivero/tienda.html', 'Ordenar por menor precio pone primero el pothos ($149)', `
    set('[data-sort]','menor'); ({ ok: txt('[data-shop] .product .product-name') === 'Esqueje de pothos', info: txt('[data-shop] .product .product-name') })`],
  ['vivero/tienda.html', 'Pothos solo: $149 + $99 de envío y avisa cuánto falta para envío gratis', `
    carrito = {}; pintarCarrito(); document.querySelector('[data-add=pothos]').click();
    ({ ok: txt('[data-sum=total]') === '$248' && txt('[data-free]').includes('$650') && txt('[data-cart-count]') === '1', info: 'total ' + txt('[data-sum=total]') + ' · ' + txt('[data-free]') })`],
  ['vivero/index.html', 'Monstera + pothos ($839) tiene envío gratis', `
    carrito = {}; pintarCarrito(); document.querySelector('[data-add=monstera]').click();
    carrito.pothos = 1; pintarCarrito();
    ({ ok: txt('[data-sum=envio]') === 'Gratis' && txt('[data-sum=total]') === '$839' && txt('[data-cart-count]') === '2', info: 'envío ' + txt('[data-sum=envio]') + ' · total ' + txt('[data-sum=total]') })`],
  ['vivero/index.html', 'Botón "−" quita la planta y el carrito queda vacío', `
    carrito = { pothos: 1 }; pintarCarrito(); document.querySelector('[data-qty=pothos][data-d="-1"]').click();
    ({ ok: vis('.cart-empty') && !document.querySelector('.cart-item') && document.querySelector('[data-cart-count]').hidden, info: 'vacío=' + vis('.cart-empty') })`],
  ['vivero/index.html', 'El carrito se queda guardado al cambiar de página', `
    carrito = { ficus: 2 }; guardar(); ({ ok: JSON.parse(localStorage.getItem('verdor-carrito')).ficus === 2, info: localStorage.getItem('verdor-carrito') })`],
  ['vivero/cuidados.html', '… y al abrir otra página sigue ahí (2 ficus = $1,960)', `
    ({ ok: txt('[data-sum=total]') === '$1,960' && txt('[data-cart-count]') === '2', info: 'total ' + txt('[data-sum=total]') })`],
  ['vivero/index.html', 'Pedido abre WhatsApp con plantas, total, colonia y día', `
    carrito = { aglaonema: 1 }; pintarCarrito();
    set('#pedido-form [name=nombre]','Ana'); set('#pedido-form [name=colonia]','Narvarte'); set('#pedido-form [name=dia]','${next(3)}'); submit('#pedido-form');
    const m = __opened[0] || ''; ({ ok: m.includes('1 × Aglaonema plateada') && m.includes('Total: $549') && m.includes('Colonia: Narvarte'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],

  // ---------- Barbería (agenda) ----------
  ['barberia/agenda.html?s=fade&b=santi', 'Viniendo de "Fade" con Santi, ya están elegidos', `
    ({ ok: document.querySelector('[name=servicio]:checked').value === 'fade' && document.querySelector('[name=barbero]:checked').value === 'santi' && txt('[data-sum=servicio]').startsWith('Fade'), info: txt('[data-sum=servicio]') + ' · ' + txt('[data-sum=barbero]') })`],
  ['barberia/agenda.html', 'Los domingos no aparecen en los días', `
    const ds = [...document.querySelectorAll('[name=dia]')].map(i => new Date(i.value + 'T12:00').getDay());
    ({ ok: ds.length >= 8 && !ds.includes(0), info: ds.length + ' días, ninguno domingo' })`],
  ['barberia/agenda.html', 'Hay horarios ocupados (tachados) y libres', `
    check('[name=dia]:nth-of-type(1)'); const lab = [...document.querySelectorAll('[data-days] .day input')]; lab[2].checked = true; lab[2].dispatchEvent(new Event('change',{bubbles:true}));
    const off = document.querySelectorAll('.slot.is-off').length, on = document.querySelectorAll('.slot:not(.is-off)').length; ({ ok: off > 0 && on > 0, info: on + ' libres, ' + off + ' ocupados' })`],
  ['barberia/agenda.html', 'Sin elegir hora: error y no abre WhatsApp', `
    set('[name=nombre]','Luis'); submit('#cita-form'); ({ ok: __opened.length === 0 && vis('.form-error'), info: txt('.form-error') })`],
  ['barberia/agenda.html', 'Cita completa abre WhatsApp con servicio, barbero, día y hora', `
    check('[name=servicio][value=combo]'); check('[name=barbero][value=rodrigo]');
    const lab = [...document.querySelectorAll('[data-days] .day input')]; lab[1].checked = true; lab[1].dispatchEvent(new Event('change',{bubbles:true}));
    const slot = document.querySelector('.slot:not(.is-off) input'); slot.checked = true; slot.dispatchEvent(new Event('change',{bubbles:true}));
    set('[name=nombre]','Luis'); submit('#cita-form');
    const m = __opened[0] || ''; ({ ok: m.includes('Corte + barba ($390)') && m.includes('Barbero: Rodrigo') && m.includes('Hora: ' + slot.value) && m.includes('Nombre: Luis'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
  ['barberia/agenda.html', 'El 24 en la noche: los días saltan el 25 (y el domingo) y el 1 de enero', `
    const v = [...document.querySelectorAll('[name=dia]')].map(i => i.value);
    ({ ok: v[0] === '2026-12-26' && !v.includes('2026-12-25') && !v.includes('2027-01-01') && !v.includes('2026-12-27') && v.length === 10, info: v.map(x => x.slice(5)).join(' ') })`, '2026-12-24T19:30'],
  ['barberia/index.html', 'El 25 de diciembre dice «Día festivo · abrimos mañana a las 9:00»', `
    ({ ok: txt('[data-status]') === 'Día festivo · abrimos mañana a las 9:00' && document.querySelector('.hours tr.is-today')?.dataset.day === 'festivo', info: txt('[data-status]') })`, '2026-12-25T12:00'],
  ['barberia/index.html', 'Aviso abierto/cerrado y día de hoy en la tabla', `
    const r = document.querySelector('.hours tr.is-today'); ({ ok: /^(Abierto|Cerrado) · /.test(txt('[data-status]')) && !!r, info: txt('[data-status]') })`],
  // ---------- Veterinaria ----------
  ['veterinaria/vacunas.html', 'Veterinaria: cachorro de 75 días ya pasó Puppy y Múltiple 1ª; le toca la 2ª dosis', `
    const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const n = new Date(); n.setDate(n.getDate() - 75); const c = __calendario('perro', iso(n));
    ({ ok: c.map(v => v.estado).join() === 'pasada,pasada,siguiente,falta,falta' && c[2].nombre === 'Múltiple · 2ª dosis', info: c.map(v => v.nombre + ':' + v.estado).join(' | ') })`],
  ['veterinaria/vacunas.html', 'Veterinaria: gato de 3 años, le toca el refuerzo anual en su próximo cumpleaños', `
    const hoy = new Date(); const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const n = new Date(hoy.getFullYear() - 3, hoy.getMonth(), hoy.getDate() + 10); const c = __calendario('gato', iso(n)); const anual = c.at(-1);
    const dias = (new Date(anual.fecha + 'T12:00') - new Date(iso(hoy) + 'T12:00')) / 864e5;
    ({ ok: anual.estado === 'siguiente' && dias >= 0 && dias < 366 && c.slice(0, 3).every(v => v.estado === 'pasada'), info: anual.nombre + ' el ' + anual.fecha + ' (en ' + Math.round(dias) + ' días)' })`],
  ['veterinaria/vacunas.html', 'Veterinaria: fecha futura avisa; con fecha buena sale el calendario y el WhatsApp dice qué le toca', `
    const f = document.querySelector('[data-vacunas]'); const d = new Date(); d.setDate(d.getDate() + 5);
    set('[data-vacunas] [name=nacio]', d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')); submit('[data-vacunas]'); const aviso = txt('[data-vac-error]');
    const n = new Date(); n.setDate(n.getDate() - 40); set('[data-vacunas] [name=nacio]', n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0'));
    set('[data-vacunas] [name=nombre]', '<img src=x onerror=alert(1)>Max'); submit('[data-vacunas]');
    const items = document.querySelectorAll('.timeline li').length; const sinImg = !document.querySelector('[data-resultado] img');
    document.querySelector('[data-agendar-vacuna]').click(); const m = __opened[0] || '';
    ({ ok: aviso.includes('futuro') && items === 5 && sinImg && m.includes('perro') && m.includes('Le toca:'), info: m.split('text=')[1]?.replace(/\\n/g, ' | ') })`],
  ['veterinaria/citas.html?m=vacuna', 'Veterinaria: viniendo de vacunas ya elige el motivo; domingo en la tarde avisa; la cita llega completa', `
    const pre = document.querySelector('#cita-form [name=motivo]').value;
    set('#cita-form [name=dueno]', 'Laura'); set('#cita-form [name=mascota]', 'Misha'); check('#cita-form [name=especie][value=Gato]');
    const dom = new Date(); dom.setDate(dom.getDate() + ((7 - dom.getDay()) % 7 || 7)); set('#cita-form [name=fecha]', dom.getFullYear() + '-' + String(dom.getMonth() + 1).padStart(2, '0') + '-' + String(dom.getDate()).padStart(2, '0'));
    check('#cita-form [name=turno][value=Tarde]'); submit('#cita-form'); const aviso = txt('#cita-form .form-error');
    check('#cita-form [name=turno][value=Mañana]'); submit('#cita-form'); const m = __opened[0] || '';
    ({ ok: pre === 'vacuna' && aviso.includes('domingos') && m.includes('Mascota: Misha (Gato)') && m.includes('Motivo: Vacuna o desparasitación') && m.includes('domingo'), info: m.split('text=')[1]?.replace(/\\n/g, ' | ') })`],
  ['veterinaria/citas.html', 'Veterinaria: el 24 en la noche sugiere el 26 (se brinca el 25); pedir el 25 avisa que es festivo', `
    const sug = document.querySelector('#cita-form [name=fecha]').value;
    set('#cita-form [name=dueno]', 'Laura'); set('#cita-form [name=mascota]', 'Misha'); set('#cita-form [name=fecha]', '2026-12-25'); submit('#cita-form');
    const err = txt('#cita-form .form-error'); const foco = document.activeElement?.name;
    ({ ok: sug === '2026-12-26' && err.includes('día festivo') && err.includes('urgencia') && foco === 'fecha' && __opened.length === 0, info: sug + ' · ' + err + ' · foco en ' + foco })`, '2026-12-24T21:00'],
  ['veterinaria/index.html', 'Veterinaria: el 25 de diciembre el consultorio cierra pero urgencias sigue', `
    const t = [...document.querySelectorAll('[data-abierto]')].map(e => e.textContent);
    ({ ok: t.length > 0 && t.every(x => x === 'Día festivo: consultorio cerrado · urgencias 24 h') && document.querySelector('.hours tr.is-today')?.dataset.day === 'festivo', info: t[0] })`, '2026-12-25T11:00'],
  // ---------- Escuela de inglés ----------
  ['academia/examen.html', 'Inglés: el examen avanza al tocar y con 1 de 10 da A1', `
    for (let k = 0; k < 10; k++) { document.querySelector('[data-op="0"]').click(); await new Promise(r => setTimeout(r, 420)); }
    ({ ok: txt('.result .lvl') === 'A1' && txt('.result .score') === '1 de 10 correctas', info: txt('.result h2') + ' · ' + txt('.result .score') })`],
  ['academia/examen.html', 'Inglés: 10 de 10 da C1, enlaza a sus grupos y pide la clase muestra con su nivel', `
    __examen.responder([1, 2, 1, 2, 1, 1, 2, 0, 1, 2]); const href = document.querySelector('.result a').getAttribute('href');
    document.querySelector('[data-wa-nivel]').click(); const m = __opened[0] || '';
    ({ ok: txt('.result .lvl') === 'C1' && href === 'grupos.html?nivel=C1' && m.includes('C1 · Avanzado (10 de 10)'), info: m.split('text=')[1]?.replace(/\\n/g, ' | ') })`],
  ['academia/grupos.html?nivel=B1', 'Inglés: grupos filtrados por nivel desde el examen; filtros y grupo lleno a lista de espera', `
    const b1 = document.querySelectorAll('.group').length; document.querySelector('[data-f=edad][data-v=Adultos]').click(); document.querySelector('[data-f=modo][data-v="En línea"]').click();
    const uno = document.querySelectorAll('.group').length; document.querySelector('[data-f=modo][data-v=""]').click();
    const lleno = document.querySelector('[data-grupo=a3] [data-apartar]'); const t = lleno.textContent; lleno.click(); const m = __opened[0] || '';
    ({ ok: b1 === 3 && uno === 1 && t === 'Anotarme en lista de espera' && m.includes('lista de espera') && m.includes('B1 · Adultos · Presencial'), info: b1 + ' grupos B1 · ' + m.split('text=')[1]?.replace(/\\n/g, ' | ') })`],
  ['academia/grupos.html', 'Inglés: las fechas de inicio se calculan solas y ninguna cae en Navidad ni Año Nuevo', `
    const r = ['2026-12-22', '2026-12-28', '2027-06-01'].map(f => GRUPOS.filter(g => g.empieza !== undefined).map(g => inicioTxt(g, new Date(f + 'T10:00'))));
    const todas = r.flat(); const hoy = [...document.querySelectorAll('.fa-flag')].map(i => i.parentElement.textContent.trim());
    ({ ok: todas.every(t => /^Empieza el \\S+ \\d+ de \\S+$/.test(t)) && !todas.some(t => / (24|25|31) de diciembre| 1 de enero/.test(t)) && r[2][0] === 'Empieza el lunes 7 de junio' && hoy.every(t => !t.includes('undefined')), info: r[0].join(' | ') })`],
  ['academia/grupos.html?nivel=<script>', 'Inglés: un enlace alterado no rompe la página (muestra todos)', `
    ({ ok: document.querySelectorAll('.group').length === 10 && document.querySelector('[data-nivel]').value === '', info: document.querySelectorAll('.group').length + ' grupos' })`],
  // ---------- Estudio de yoga ----------
  ['yoga/horario.html', 'Yoga: un lunes a las 10 am hay 5 clases, 2 ya pasaron y Vinyasa 6:30 está llena', `
    const c = __clasesDel(new Date('2026-11-23T12:00'), new Date('2026-11-23T10:00'));
    const llena = c.find(x => x.hora === '18:30');
    ({ ok: c.length === 5 && c.filter(x => x.pasada).length === 2 && llena.libres === 0 && c[0].hora === '07:00', info: c.map(x => x.hora + ' ' + x.tipo + (x.pasada ? ' (pasó)' : '') + ' ' + x.libres).join(' | ') })`],
  ['yoga/horario.html?primera=1', 'Yoga: domingo cerrado; filtro por tipo; apartar lleva día, hora y «primera clase»', `
    const dom = [...document.querySelectorAll('[data-dia]')].find(b => b.disabled); const domTxt = dom?.textContent || '';
    // data-dia es la posición en la lista (0 = hoy), no el día de la semana: se busca el primer día abierto con Pilates por venir
    document.querySelector('[data-tipo="Pilates mat"]').click();
    const visibles = () => [...document.querySelectorAll('.cls')].filter(c => c.checkVisibility());
    // Los botones se vuelven a dibujar con cada clic: se buscan de nuevo cada vez (el sábado no hay Pilates y hay que seguir)
    for (let i = 0; i < document.querySelectorAll('[data-dia]').length; i++) { const b = document.querySelectorAll('[data-dia]')[i]; if (b.disabled) continue; b.click(); if (visibles().some(c => !c.classList.contains('is-past'))) break; }
    const tipos = visibles().map(c => c.querySelector('h3').firstChild.textContent);
    const btn = visibles().find(c => !c.classList.contains('is-past'))?.querySelector('[data-apartar]'); btn?.click(); const m = __opened[0] || '';
    ({ ok: domTxt.includes('Cerrado') && document.querySelector('[data-primera]').checked && tipos.length > 0 && tipos.every(t => t === 'Pilates mat') && m.includes('Pilates mat con Mariel') && m.includes('primera clase'), info: m.split('text=')[1]?.replace(/\\n/g, ' | ') })`],
  // ---------- Portada ----------
  ['index.html', 'Portada: 8 sitios en 2 carruseles (4 y 4)', `
    const c = [...document.querySelectorAll('.rail-count')].map(x => x.textContent.trim());
    ({ ok: document.querySelectorAll('.item').length === 8 && c.join() === '1 de 4,1 de 4', info: c.join(' | ') })`],
  ['index.html', 'Portada: «Lo quiero» en Veterinaria abre el cotizador con el ejemplo', `
    document.querySelector('[data-ejemplo="Veterinaria"]').click(); document.querySelector('[data-cz-next]').click(); set('.cz [name=nombre]', 'Laura'); submit('.cz form'); const m = __opened[0] || '';
    ({ ok: m.includes('Sitio web') && m.includes('Veterinaria') && m.includes('Laura'), info: m.split('text=')[1]?.replace(/\\n/g,' | ') })`],
];

try {
  let info;
  for (let t = 0; t < 40; t++) { try { info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(250); } }
  ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result ?? m); pending.delete(m.id); } });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId); await send('Runtime.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);

  let pass = 0;
  const lista = process.env.ONLY ? tests.filter(t => t[0].includes(process.env.ONLY)) : tests;
  for (const [page, name, code, ahora] of lista) {
    const [file, q] = page.split('?');
    const falso = ahora ? await send('Page.addScriptToEvaluateOnNewDocument', { source: relojFalso(ahora) }, sessionId) : null;
    await send('Page.navigate', { url: 'file://' + path.join(root, file) + (q ? '?' + q : '') }, sessionId);
    await sleep(1500);
    await send('Runtime.evaluate', { expression: HELP }, sessionId);
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${code.trim().replace(/;?\s*\(\{/, ';return ({')} })()`, returnByValue: true, awaitPromise: true }, sessionId);
    if (falso) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: falso.identifier }, sessionId);
    const v = r.result?.value || { ok: false, info: r.exceptionDetails?.exception?.description || JSON.stringify(r).slice(0, 200) };
    if (v.ok) pass++;
    console.log(`${v.ok ? '✓' : '✗'} ${name}\n    ${v.info}`);
  }
  console.log(`\n${pass} de ${lista.length} pruebas pasaron`);
} finally { ws?.close(); chrome.kill(); }
