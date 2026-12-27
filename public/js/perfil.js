// Mi perfil: nombre, foto, contraseña, sesiones y preferencias que siguen a la persona.
import { olvidarDatosGuardados } from './sin-red.js';
import { demo, supa, requireSession } from './db.js';
import { $, el, toast, mountNav, modal, pintarAvatar } from './ui.js';
import { ESTILOS, estiloActual, ponerEstilo } from './estilos.js';
import { ponerModo } from './modo.js';
import { miPerfil, guardarPerfil, subirFoto, borrarFoto, prefsSoloAqui, setPrefsSoloAqui } from './perfil-datos.js';

let perfil = null;

function pintar() {
  $('correo').textContent = perfil.demo ? 'Modo de prueba (no se guarda en la nube)' : perfil.email || '';
  if (document.activeElement !== $('nombre')) $('nombre').value = perfil.nombre || '';
  const f = $('foto');
  if (perfil.fotoUrl) { f.textContent = ''; f.style.backgroundImage = `url("${perfil.fotoUrl}")`; }
  else { f.style.backgroundImage = ''; f.textContent = ((perfil.nombre || perfil.email || '?').trim().charAt(0) || '?').toUpperCase(); }
  $('fotoQuitar').hidden = !perfil.fotoUrl;
  const sinFotos = perfil.sinTabla;
  $('foto').disabled = $('fotoCambiar').disabled = sinFotos;
  $('avisoSql').hidden = !perfil.sinTabla;
  const nav = document.querySelector('.nav-avatar'); if (nav) pintarAvatar(nav, perfil);
}
function pintarPrefs() {
  let t = 'oscuro'; try { t = localStorage.getItem('tema') || 'oscuro'; } catch {}
  for (const b of $('temaSel').children) { const on = b.dataset.tema === t; b.classList.toggle('activo', on); b.setAttribute('aria-checked', String(on)); }
  let e = {}; try { e = JSON.parse(localStorage.getItem('cabina-experto') || '{}') || {}; } catch {}
  $('experto').checked = !!e.on;
  $('sinc').checked = !prefsSoloAqui();
  $('sinc').disabled = demo || perfil?.sinTabla;
}

// ---------- Nombre ----------
$('datosForm').addEventListener('submit', async e => {
  e.preventDefault();
  const nombre = $('nombre').value.trim().replace(/\s+/g, ' ');
  if (!nombre) return $('nombre').focus();
  $('guardarDatos').disabled = true;
  try { await guardarPerfil({ nombre }); toast('Listo, así te verá tu equipo.', 'ok'); }
  catch (err) { toast(err.message); }
  finally { $('guardarDatos').disabled = false; perfil = await miPerfil(true); pintar(); }
});

// ---------- Foto: se recorta a cuadro y se achica antes de subirla ----------
function cuadrito(file, lado = 320) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const m = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas'); c.width = c.height = lado;
      c.getContext('2d').drawImage(img, (img.naturalWidth - m) / 2, (img.naturalHeight - m) / 2, m, m, 0, 0, lado, lado);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? resolve({ blob: b, dataUrl: c.toDataURL('image/webp', .85) }) : reject(new Error('No se pudo leer la imagen.')), 'image/webp', .85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Esa imagen no se pudo abrir. Prueba con un JPG o PNG.')); };
    img.src = url;
  });
}
const elegirFoto = () => $('fotoArchivo').click();
$('foto').onclick = elegirFoto; $('fotoCambiar').onclick = elegirFoto;
$('fotoArchivo').onchange = async e => {
  const file = e.target.files?.[0]; e.target.value = '';
  if (!file) return;
  if (file.size > 15 * 1024 * 1024) return toast('Esa imagen pesa demasiado (más de 15 MB).');
  try {
    const { blob, dataUrl } = await cuadrito(file);
    if (demo) { await guardarPerfil({ foto: dataUrl }); }
    else {
      const anterior = perfil.foto;
      const ruta = await subirFoto(blob);
      await guardarPerfil({ foto: ruta });
      if (anterior) borrarFoto(anterior).catch(() => {});
    }
    perfil = await miPerfil(true); pintar(); toast('Foto actualizada.', 'ok');
  } catch (err) { toast(err.message || 'No se pudo subir la foto.'); }
};
$('fotoQuitar').onclick = async () => {
  if (!(await modal({ title: 'Quitar tu foto', text: 'Tu equipo verá tu inicial en lugar de la foto.', ok: 'Quitar', danger: true }))) return;
  try {
    const anterior = perfil.foto;
    await guardarPerfil({ foto: null });
    if (anterior) borrarFoto(anterior).catch(() => {});
    perfil = await miPerfil(true); pintar();
  } catch (err) { toast(err.message); }
};

// ---------- Contraseña ----------
$('claveForm').addEventListener('submit', async e => {
  e.preventDefault();
  const a = $('clave1').value, b = $('clave2').value;
  if (a.length < 8) return toast('La contraseña necesita al menos 8 letras o números.', 'info');
  if (a !== b) return toast('Las dos contraseñas no son iguales.', 'info');
  if (demo) return toast('En el modo de prueba no hay contraseña que cambiar.', 'info');
  const sb = await supa();
  const { error } = await sb.auth.updateUser({ password: a });
  if (error) return toast(/reauth|recent|nonce/i.test(error.message) ? 'Por seguridad, sal y vuelve a entrar, y luego cambia la contraseña.' : /same|different/i.test(error.message) ? 'Esa ya es tu contraseña; escribe una distinta.' : error.message);
  $('clave1').value = $('clave2').value = '';
  toast('Contraseña cambiada.', 'ok');
});

// ---------- Sesiones ----------
$('salirOtras').onclick = async () => {
  if (demo) return toast('En el modo de prueba no hay sesiones.', 'info');
  if (!(await modal({ title: 'Cerrar sesión en las demás computadoras', text: 'Se sale de tu cuenta en todas las demás computadoras y celulares. Aquí sigues dentro. Si hay una cabina abierta con tu cuenta en el templo, tendrán que volver a entrar.', ok: 'Cerrar las demás', danger: true }))) return;
  const sb = await supa();
  const { error } = await sb.auth.signOut({ scope: 'others' });
  toast(error ? error.message : 'Listo: solo sigues dentro en esta computadora.', error ? 'error' : 'ok');
};
$('salirAqui').onclick = async () => {
  const sb = await supa(); await sb?.auth.signOut(); olvidarDatosGuardados(); location.href = '/';
};

// ---------- Estilo del sistema ----------
function pintarEstilos() {
  const act = estiloActual();
  $('estiloSel').replaceChildren(...Object.entries(ESTILOS).map(([id, e]) => {
    const m = e.muestra, r = m.redondo + 'px';
    const panel = el('i', { style: `background:${m.panel};border-radius:${Math.max(3, m.redondo - 4)}px` },
      el('span', { style: `background:${m.texto}` }), el('span', { style: `background:${m.texto}` }), el('span', { style: `background:${m.texto};width:50%` }));
    const muestra = el('span', { class: 'estilo-muestra', style: `background:${m.fondo};border-radius:${r}` }, panel,
      el('em', { style: `background:${m.acento};border-radius:${m.redondo >= 18 ? '999px' : Math.max(3, m.redondo - 4) + 'px'}` }));
    const b = el('button', { type: 'button', role: 'radio', class: 'estilo-op', 'aria-checked': String(id === act), 'data-estilo': id },
      muestra, el('b', { text: e.name, style: m.serif ? 'font-family:var(--display)' : '' }), el('small', { text: e.hint }));
    b.onclick = () => {
      ponerEstilo(id);
      pintarEstilos(); pintarPrefs();
      toast(`Estilo “${e.name}”.${e.modo ? ` Se puso en ${e.modo}; lo cambias arriba con Tema.` : ''}`, 'ok');
    };
    return b;
  }));
}
addEventListener('estilo', pintarEstilos);
addEventListener('preferencias', e => { if (e.detail?.cambiadas?.includes('cabina-estilo')) pintarEstilos(); });
pintarEstilos();

// ---------- Preferencias ----------
for (const b of $('temaSel').children) b.onclick = () => {
  try { localStorage.setItem('tema', b.dataset.tema); } catch {}
  document.documentElement.classList.toggle('dark', b.dataset.tema === 'oscuro');
  window.dispatchEvent(new CustomEvent('preferencias', { detail: { cambiadas: ['tema'] } }));
  pintarPrefs();
};
$('experto').onchange = e => {
  ponerModo(e.target.checked);
  toast(e.target.checked ? 'Modo Completo: ya ves todas las herramientas.' : 'Modo Sencillo: lo necesario, con todo explicado.', 'ok');
};
addEventListener('modo', e => { $('experto').checked = e.detail.completo; });
$('sinc').onchange = e => {
  setPrefsSoloAqui(!e.target.checked);
  toast(e.target.checked ? 'Tus preferencias te siguen a todas tus computadoras.' : 'Tus preferencias se quedan solo en esta computadora.', 'ok');
};
addEventListener('preferencias', pintarPrefs);

(async () => {
  await requireSession();
  mountNav('perfil');
  perfil = (await miPerfil()) || { email: '', nombre: '' };
  pintar(); pintarPrefs();
})();
