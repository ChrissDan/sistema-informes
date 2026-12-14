// Perfil y permisos del usuario en pantalla, y ventana del PIN. Se carga antes que core.js.
// El servidor vuelve a comprobar todo: aquí solo se muestra, oculta o desactiva.
//   D = Directo · P = Con PIN · V = Solo ve (botón desactivado) · O = Oculto

const nativoFetch = window.fetch.bind(window);

function leerSesion() { try { return JSON.parse(localStorage.getItem('user_session')); } catch (e) { return null; } }
const cabeceraSesion = () => ({ Authorization: 'Bearer ' + localStorage.getItem('auth_token') });
const SIN_ACCESO = { id: 0, perfil: '', esSuper: false, global: false, tienePin: false, permisos: {} };

// Se usa la copia guardada (arranque inmediato) y se revisa en segundo plano; la primera vez se espera al servidor
function cargarYo() {
    const sesion = leerSesion();
    if (!sesion || !localStorage.getItem('auth_token')) return SIN_ACCESO;
    let copia = null;
    try { copia = JSON.parse(localStorage.getItem('user_perms')); } catch (e) { /* se vuelve a pedir */ }
    if (copia && copia.id === sesion.id) { revisarPermisos(copia); return copia; }
    const xhr = new XMLHttpRequest();
    xhr.open('GET', '/api/yo', false);
    xhr.setRequestHeader('Authorization', cabeceraSesion().Authorization);
    try { xhr.send(); } catch (e) { return SIN_ACCESO; }
    if (xhr.status === 401) { localStorage.removeItem('user_session'); localStorage.removeItem('auth_token'); window.location.href = '/index.html'; return SIN_ACCESO; }
    if (xhr.status !== 200) return SIN_ACCESO;
    localStorage.setItem('user_perms', xhr.responseText);
    return JSON.parse(xhr.responseText);
}

// Si el administrador cambió el perfil o sus permisos, se recarga la página con los nuevos
async function revisarPermisos(copia) {
    try {
        const res = await nativoFetch('/api/yo', { headers: cabeceraSesion() });
        if (!res.ok) return;
        const nuevo = await res.json();
        const firma = (y) => JSON.stringify([y.perfil, y.esSuper, y.global, y.grupo, y.permisos, y.debeCambiarClave]);
        const cambio = firma(nuevo) !== firma(copia);
        Object.assign(copia, nuevo);
        localStorage.setItem('user_perms', JSON.stringify(nuevo));
        if (cambio) window.location.reload();
    } catch (e) { /* sin conexión: se sigue con la copia */ }
}

const yo = cargarYo();

// El grupo puede cambiar después de iniciar sesión (sale del publicador vinculado): se actualiza la sesión
{
    const sesion = leerSesion();
    if (sesion && yo.id === sesion.id && sesion.grupo !== yo.grupo) localStorage.setItem('user_session', JSON.stringify({ ...sesion, grupo: yo.grupo }));
}

const nivel = (clave) => yo.esSuper ? 'D' : ((yo.permisos || {})[clave] || 'O');
const visible = (clave) => nivel(clave) !== 'O';
const permitido = (clave) => nivel(clave) === 'D' || nivel(clave) === 'P';
// Cuándo se puede abrir cada pantalla. Las que no figuran son módulos: basta con poder verlos.
const PANTALLAS = {
    miinforme: () => visible('servicio.informe'),
    horas: () => visible('servicio.horas'),
    revisitas: () => visible('servicio.revisitas') || visible('servicio.estudios'),
    noencasa: () => visible('servicio.no_en_casa'),
    perfiles: () => yo.esSuper,
    grupos: () => yo.esSuper
};
// Con la contraseña inicial pendiente no se abre ninguna
function veModulo(vista) {
    if (yo.debeCambiarClave) return false;
    if (vista.startsWith('terr-')) return visible('territorios.ver');
    return PANTALLAS[vista] ? PANTALLAS[vista]() : visible(`${vista}.ver`);
}

// Botón generado desde JavaScript: no aparece si está oculto y sale desactivado si es "solo ve"
function conPermiso(clave, html) {
    const n = nivel(clave);
    if (n === 'O') return '';
    if (n === 'V') return html.replace(/<(button|input)/, '<$1 disabled data-solo-ve="1" title="Tu perfil solo permite ver"');
    return html.replace(/<(button|input)/, `<$1 data-perm="${clave}"`);
}

const veAccionesTerr = () => visible('territorios.editar') || visible('territorios.eliminar');
// Si el Dashboard está oculto para el perfil, se entra por el primer módulo que sí ve
const primeraVista = () => ['dashboard', 'informes', 'reuniones', 'publicadores', 'terr-resumen', 'reportes', 'usuarios', 'cierres', 'miinforme', 'horas', 'revisitas', 'noencasa'].find(veModulo);

// Elementos fijos del HTML marcados con data-perm="modulo.accion" (y data-solo-todos = exige todos los grupos)
function aplicarPermisos() {
    document.querySelectorAll('[data-perm]').forEach(el => {
        const n = (el.hasAttribute('data-solo-todos') && !yo.global) ? 'O' : nivel(el.dataset.perm);
        if (n === 'O') { el.style.display = 'none'; return; }
        if (el.tagName === 'BUTTON') el.style.display = el.classList.contains('btn-close-month') ? 'inline-flex' : '';
        else if (el.tagName !== 'TH') el.style.display = '';
        if (n === 'V' && el.tagName === 'BUTTON') { el.disabled = true; el.title = 'Tu perfil solo permite ver'; }
    });
    document.querySelectorAll('#sidebar [data-mod]').forEach(li => { li.style.display = veModulo(li.dataset.mod) ? '' : 'none'; });
    // Una sección sin nada que abrir no se muestra
    document.querySelectorAll('#sidebar .nav-grupo').forEach(g => { g.style.display = [...g.querySelectorAll('li[data-mod]')].some(li => veModulo(li.dataset.mod)) ? '' : 'none'; });
    document.querySelectorAll('.global-view').forEach(el => {
        el.style.display = !yo.global ? 'none' : (el.tagName === 'TH' || el.tagName === 'TD' ? 'table-cell' : 'block');
    });
    document.querySelectorAll('.col-acc-terr').forEach(el => { el.style.display = veAccionesTerr() ? 'table-cell' : 'none'; });
    document.querySelectorAll('.col-estado-pub').forEach(el => { el.style.display = visible('publicadores.editar') ? 'table-cell' : 'none'; });
    const botonPin = document.getElementById('btnMiPin');
    if (botonPin) botonPin.style.display = Object.values(yo.permisos || {}).includes('P') && !yo.esSuper ? '' : 'none';
}

// --- CONTRASEÑA ---
async function cambiarMiClave(obligatorio = false) {
    const r = await Swal.fire({
        title: obligatorio ? 'Cambia tu contraseña' : 'Mi contraseña',
        html: `${obligatorio ? '<p style="font-size:0.88rem">Es la primera vez que entras con esta contraseña. Elige una que solo tú sepas.</p>' : ''}
            <input id="claveActual" type="password" class="swal2-input" placeholder="Contraseña actual" autocomplete="current-password">
            <input id="claveNueva" type="password" class="swal2-input" placeholder="Contraseña nueva (mínimo 6)" autocomplete="new-password">
            <input id="claveRepite" type="password" class="swal2-input" placeholder="Repite la nueva" autocomplete="new-password">`,
        showCancelButton: true, confirmButtonText: 'Guardar', cancelButtonText: obligatorio ? 'Cerrar sesión' : 'Cancelar',
        allowOutsideClick: !obligatorio, allowEscapeKey: !obligatorio,
        preConfirm: async () => {
            const actual = document.getElementById('claveActual').value, nueva = document.getElementById('claveNueva').value;
            if (nueva.length < 6) return Swal.showValidationMessage('La contraseña nueva debe tener al menos 6 caracteres');
            if (nueva !== document.getElementById('claveRepite').value) return Swal.showValidationMessage('Las contraseñas no coinciden');
            const json = await enviarPin('/api/mi-clave', { actual, nueva });
            if (!json.ok) return Swal.showValidationMessage(json.msg);
            return true;
        }
    });
    if (!r.isConfirmed) { if (obligatorio) logout(); return; }
    if (obligatorio) { localStorage.removeItem('user_perms'); window.location.reload(); return; }
    Toast.fire({ icon: 'success', title: 'Contraseña cambiada' });
}
if (yo.debeCambiarClave) window.addEventListener('load', () => cambiarMiClave(true));

// --- PIN ---
const tokenPin = () => sessionStorage.getItem('pin_token');
let pidiendoPin = null;

async function enviarPin(url, body) {
    const res = await nativoFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...cabeceraSesion() }, body: JSON.stringify(body) });
    return res.json().catch(() => ({ ok: false, msg: 'Error del servidor' }));
}

// Crear o cambiar el propio PIN (se confirma con la contraseña de inicio de sesión)
async function cambiarMiPin() {
    const r = await Swal.fire({
        title: yo.tienePin ? 'Cambiar mi PIN' : 'Crea tu PIN',
        html: `<p style="font-size:0.88rem">De 4 a 6 números. Te lo pedirá en las acciones protegidas.</p>
            <input id="pinClave" type="password" class="swal2-input" placeholder="Tu contraseña" autocomplete="current-password">
            <input id="pinNuevo" type="password" class="swal2-input" placeholder="PIN nuevo" inputmode="numeric" maxlength="6" autocomplete="off">
            <input id="pinRepite" type="password" class="swal2-input" placeholder="Repite el PIN" inputmode="numeric" maxlength="6" autocomplete="off">`,
        showCancelButton: true, confirmButtonText: 'Guardar PIN', cancelButtonText: 'Cancelar',
        preConfirm: async () => {
            const pin = document.getElementById('pinNuevo').value;
            if (!/^\d{4,6}$/.test(pin)) return Swal.showValidationMessage('El PIN debe tener de 4 a 6 números');
            if (pin !== document.getElementById('pinRepite').value) return Swal.showValidationMessage('Los PIN no coinciden');
            const json = await enviarPin('/api/pin', { pin, password: document.getElementById('pinClave').value });
            if (!json.ok) return Swal.showValidationMessage(json.msg);
            return pin;
        }
    });
    if (!r.isConfirmed) return null;
    yo.tienePin = true;
    return r.value;
}

async function activarPin(pin) {
    const json = await enviarPin('/api/pin/activar', { pin });
    if (json.ok) sessionStorage.setItem('pin_token', json.token);
    return json;
}

// Pide el PIN y devuelve true si quedó activado (vale 5 minutos)
function pedirPin() {
    if (!pidiendoPin) pidiendoPin = (async () => {
        if (!yo.tienePin) {
            const nuevo = await cambiarMiPin();
            return Boolean(nuevo) && (await activarPin(nuevo)).ok;
        }
        const r = await Swal.fire({
            title: 'Ingresa tu PIN', input: 'password', inputAttributes: { inputmode: 'numeric', maxlength: 6, autocomplete: 'off' },
            showCancelButton: true, confirmButtonText: 'Continuar', cancelButtonText: 'Cancelar',
            preConfirm: async (pin) => {
                const json = await activarPin(pin);
                if (!json.ok) return Swal.showValidationMessage(json.msg);
                return true;
            }
        });
        return r.isConfirmed;
    })().finally(() => { pidiendoPin = null; });
    return pidiendoPin;
}

function pinActivo() {
    try { return JSON.parse(atob(tokenPin().split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000 > Date.now() + 2000; }
    catch (e) { return false; }
}

// Cada llamada a /api lleva el PIN activado; si el servidor lo pide, se pregunta y se repite la llamada
window.fetch = async (url, opts = {}) => {
    const esApi = typeof url === 'string' && url.startsWith('/api/');
    const conPin = () => (esApi && tokenPin()) ? { ...opts, headers: { ...(opts.headers || {}), 'X-Pin-Token': tokenPin() } } : opts;
    const res = await nativoFetch(url, conPin());
    if (!esApi || res.status !== 403) return res;
    const json = await res.clone().json().catch(() => ({}));
    if (json.pin !== 'requerido') return res;
    sessionStorage.removeItem('pin_token');
    return (await pedirPin()) ? nativoFetch(url, conPin()) : res;
};

// Botones "con PIN" (incluye las descargas, que se generan en el navegador): se pide antes de ejecutar
document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest('[data-perm]');
    if (!el || el.tagName !== 'BUTTON' || nivel(el.dataset.perm) !== 'P' || pinActivo()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    pedirPin().then(ok => { if (ok) el.click(); });
}, true);
