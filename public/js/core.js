// Base: escape HTML, token, tema, año de servicio, sesión/roles, navegación y modales
// (script clásico: comparte el ámbito global con el resto de archivos; el orden de carga está en dashboard.html)
// --- POR QUÉ FALLÓ UNA DESCARGA DE PDF ---
// Armar un PDF depende de tres cosas que fallan por separado: las librerías que vienen de
// internet (pdf-lib y JSZip), la plantilla oficial que sirve el servidor y los datos de la API.
// Antes todas terminaban en el mismo "no se pudo", así que no había forma de saber qué revisar.

// Marca un error con texto ya escrito para la persona, para no volver a traducirlo
const falloClaro = (texto) => Object.assign(new Error(texto), { propio: true });

// Las librerías se cargan desde internet: si la red las bloquea, no hay PDF posible
function libreriasPDFQueFaltan(necesitaZip) {
    const faltan = [];
    if (typeof PDFLib === 'undefined') faltan.push('pdf-lib');
    if (necesitaZip && typeof JSZip === 'undefined') faltan.push('JSZip');
    return faltan;
}

// Devuelve true (y avisa) si falta alguna; así el botón no arranca un proceso condenado a fallar
function faltanLibreriasPDF(necesitaZip) {
    const faltan = libreriasPDFQueFaltan(necesitaZip);
    if (!faltan.length) return false;
    Swal.fire('No se puede armar el archivo',
        `No se cargaron las herramientas que crean el PDF (${faltan.join(' y ')}). Vienen de internet, así que casi siempre es la conexión o un bloqueador de la red. Recarga la página y vuelve a intentarlo.`,
        'error');
    return true;
}

// Traduce el fallo a algo que se pueda leer y actuar en consecuencia
function explicarFalloDescarga(error) {
    if (error && error.propio) return error.message;
    const msg = String((error && error.message) || error || '');
    if (/plantilla/i.test(msg)) {
        const cod = (msg.match(/\((\d+)\)/) || [])[1];
        return `El servidor no entregó la plantilla oficial${cod ? ' (error ' + cod + ')' : ''}. Si llevas mucho rato con esta página abierta, recarga y vuelve a intentarlo; si sigue igual, avisa a quien administra el sistema.`;
    }
    if (navigator.onLine === false) return 'No hay conexión a internet. Vuelve a intentarlo cuando se recupere.';
    if (/Failed to fetch|NetworkError|Load failed|ERR_/i.test(msg)) return 'Se cortó la conexión mientras se armaba el archivo. Comprueba internet y vuelve a intentarlo.';
    if (/PDFLib|JSZip|is not defined/i.test(msg)) return 'No se cargaron las herramientas que crean el PDF (vienen de internet). Recarga la página y vuelve a intentarlo.';
    if (/JSON|Unexpected token/i.test(msg)) return 'El servidor respondió algo que no se entiende. Vuelve a entrar al sistema y prueba otra vez.';
    return `Fallo inesperado: ${msg || 'sin más detalle'}. Pasa este texto a quien administra el sistema.`;
}

// Avisa del fallo sin molestar cuando la persona simplemente canceló
function avisarFalloDescarga(error, titulo) {
    console.error(error);
    if (error && error.name === 'AbortError') return;
    Swal.fire(titulo || 'No se pudo generar el archivo', explicarFalloDescarga(error), 'error');
}

// --- Escape de HTML para todo dato de usuario que se inserte con innerHTML ---
// Selector de archivo PDF compatible con Android/iOS (showOpenFilePicker solo existe en Chrome de escritorio).
// Debe llamarse directamente desde un clic del usuario. Si el usuario cancela, rechaza con AbortError.
function elegirArchivoPDF() {
    return new Promise((resolve, reject) => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = 'application/pdf,.pdf';
        inp.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;'; document.body.appendChild(inp); // sin display:none: Safari de iPhone no siempre abre el selector
        const limpiar = () => setTimeout(() => inp.remove(), 0);
        inp.addEventListener('change', () => { limpiar(); inp.files[0] ? resolve(inp.files[0]) : reject(new DOMException('Cancelado', 'AbortError')); });
        inp.addEventListener('cancel', () => { limpiar(); reject(new DOMException('Cancelado', 'AbortError')); });
        inp.click();
    });
}

// ¿Teléfono o tablet? (iPadOS se identifica como Mac, por eso se mira también el táctil)
function esMovil() {
    const ua = navigator.userAgent || '';
    return /Android|iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Mac/i.test(navigator.platform || ''));
}
function descargarBlob(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}
// Entrega un archivo generado en el navegador (PDF, ZIP).
// - Computador: descarga directa.
// - Teléfono: tras generar pasan varios segundos y Safari/Chrome ya no permiten descargar "solos"; se muestra un
//   botón y el NUEVO toque del usuario abre el menú Compartir/Guardar (Archivos, WhatsApp, Drive...) o descarga.
async function entregarArchivo(blob, nombre, titulo) {
    if (!esMovil()) { descargarBlob(blob, nombre); return; }
    const file = new File([blob], nombre, { type: blob.type || 'application/octet-stream' });
    const puedeCompartir = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    const r = await Swal.fire({ icon: 'success', title: titulo || 'Archivo listo', text: nombre, showCancelButton: true, allowOutsideClick: false,
        confirmButtonText: puedeCompartir ? 'Guardar / Compartir' : 'Descargar', cancelButtonText: 'Cerrar' });
    if (!r.isConfirmed) return;
    if (puedeCompartir) {
        try { await navigator.share({ files: [file], title: nombre }); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
    }
    descargarBlob(blob, nombre);
}

// Teléfono peruano: solo 9 dígitos (si llega con +51 se quita el prefijo). Se aplica solo en los campos con data-telefono.
function soloDigitosTel(v) {
    let d = String(v ?? '').replace(/\D/g, '');
    if (d.length === 11 && d.startsWith('51')) d = d.slice(2);
    return d.slice(0, 9);
}
document.addEventListener('input', (e) => {
    const el = e.target;
    if (el && el.matches && el.matches('input[data-telefono]')) { const limpio = soloDigitosTel(el.value); if (el.value !== limpio) el.value = limpio; }
});

function esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
// --- AUTH: adjunta el token a cada llamada /api y cierra sesión si expira ---
(function () {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (url, opts = {}) => {
        const token = localStorage.getItem('auth_token');
        if (typeof url === 'string' && url.startsWith('/api/') && token) {
            opts = { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } };
        }
        const res = await originalFetch(url, opts);
        if (res.status === 401 && typeof url === 'string' && url.startsWith('/api/') && !url.startsWith('/api/login')) {
            localStorage.removeItem('user_session'); localStorage.removeItem('auth_token');
            window.location.href = '/index.html';
        }
        return res;
    };
})();
// --- TEMA CLARO / OSCURO ---
function isDarkTheme() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
function aplicarColoresChart() {
    if (typeof Chart === 'undefined') return;
    const dark = isDarkTheme();
    Chart.defaults.color = dark ? '#a1a1a1' : '#666666';
    Chart.defaults.borderColor = dark ? '#242424' : '#e2e8f0';
}
function toggleTheme() {
    const next = isDarkTheme() ? 'light' : 'dark';
    if (next === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    localStorage.setItem('theme', next);
    const icon = document.getElementById('themeIcon');
    if (icon) icon.className = next === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
    aplicarColoresChart();
    if (typeof cargarGraficaCursos === 'function') { cargarGraficaCursos(); cargarGraficaComparativa(); cargarGraficaAsistencia(); }
}
window.addEventListener('DOMContentLoaded', () => {
    const icon = document.getElementById('themeIcon');
    if (icon) icon.className = isDarkTheme() ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
    aplicarColoresChart();
    pintarSidebarPlegado(localStorage.getItem('sidebar_plegado') === '1');
});

// --- NUEVO: OBTENER EL AÑO GLOBAL SELECCIONADO ---
function getAnio() {
    const anioSelect = document.getElementById('globalAnioSelect');
    return anioSelect ? anioSelect.value : '2026';
}

// --- ACTUALIZADO: Función para cuando cambias el selector de año ---
function cambiarAnioGlobal() {
    // 1. Mostrar el toast correcto con el año actual seleccionado
    Toast.fire({ 
        icon: 'info', 
        title: 'Cargando datos del ' + getAnio() 
    });
    
    // 2. Refrescar la vista activa para que dispare los nuevos fetch
    const viewActualElement = document.querySelector('.section-view.active');
    if (viewActualElement) {
        const viewActual = viewActualElement.id.replace('view-', '');
        showView(document.querySelector('.nav-links a.active').id.replace('nav-', ''));   // el menú sabe qué pantalla es
        
        // >>> NUEVO: Si estamos en el Dashboard, forzar la recarga de los 3 gráficos <<<
        if (viewActual === 'dashboard') {
            cargarGraficaCursos();
            cargarGraficaComparativa();
            cargarGraficaAsistencia();
        }
    }
}

function toggleSidebar(force) { const sb = document.getElementById('sidebar'); const ov = document.getElementById('sidebarOverlay'); if (force === false) { sb.classList.remove('active'); ov.classList.remove('active'); } else { sb.classList.toggle('active'); ov.classList.toggle('active'); } }

// --- MENÚ LATERAL REPLEGADO: solo los iconos, y se recuerda para la próxima vez ---
function pintarSidebarPlegado(plegado) {
    document.body.classList.toggle('sidebar-plegado', plegado);
    const boton = document.getElementById('btnPlegarSidebar');
    if (boton) {
        boton.setAttribute('aria-expanded', plegado ? 'false' : 'true');
        boton.title = plegado ? 'Desplegar el menú' : 'Replegar el menú';
    }
    // Replegado solo se ve el icono: el rótulo pasa a globo para saber qué es cada uno
    document.querySelectorAll('.nav-links a, .nav-seccion, .user-panel .btn-logout').forEach(el => {
        const etiqueta = (el.querySelector('span') || {}).textContent;
        if (etiqueta) el.title = plegado ? etiqueta.trim() : '';
    });
}
function plegarSidebar(plegar) {
    const nuevo = plegar === undefined ? !document.body.classList.contains('sidebar-plegado') : !!plegar;
    localStorage.setItem('sidebar_plegado', nuevo ? '1' : '0');
    pintarSidebarPlegado(nuevo);
}
const session = JSON.parse(localStorage.getItem('user_session')); if (!session) window.location.href = '/index.html';
function logout() { localStorage.removeItem('user_session'); localStorage.removeItem('auth_token'); localStorage.removeItem('user_perms'); sessionStorage.removeItem('pin_token'); window.location.href = '/index.html'; } document.getElementById('btnLogoutSide').addEventListener('click', logout);
const isAdmin = yo.esSuper; const isGlobal = yo.global;   // Super Admin · trabaja con todos los grupos
const sidebarTitle = document.getElementById('sidebarTitle');
sidebarTitle.textContent = isAdmin ? 'ADMINISTRADOR' : (yo.propio ? 'MI SERVICIO' : (isGlobal ? yo.perfil.toUpperCase() : 'GRUPO ' + session.grupo));
document.getElementById('userRole').textContent = isAdmin ? 'Acceso Total' : yo.perfil;
document.getElementById('userName').textContent = session.nombre; document.getElementById('userAvatar').textContent = session.nombre.charAt(0).toUpperCase();

aplicarPermisos();

const Toast = Swal.mixin({ toast: true, position: 'top-end', showConfirmButton: false, timer: 3000, timerProgressBar: true });
const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
let mesActual = new Date().getMonth(); let mesIndexActual = (mesActual === 0) ? 11 : mesActual - 1; let mesIndexInformes = mesIndexActual;

// >>> NUEVO: CÁLCULO AUTOMÁTICO DE AÑO DE SERVICIO (HISTORIAL COMPLETO) <<<
const añoCalendario = new Date().getFullYear();
let añoServicioCalculado = añoCalendario;

// Si el mes actual es Octubre (9) o posterior, saltamos al siguiente año de servicio
if (mesActual >= 9) { 
    añoServicioCalculado = añoCalendario + 1;
}

const globalAnioSelect = document.getElementById('globalAnioSelect');
if (globalAnioSelect) {
    globalAnioSelect.innerHTML = ''; 
    
    // Definimos el año en que nació tu sistema para que siempre empiece desde aquí
    const añoInicio = 2025; 
    
    // Generamos la lista desde el 2025 hasta un año en el futuro
    for (let y = añoInicio; y <= añoServicioCalculado + 1; y++) {
        const opt = document.createElement('option');
        opt.value = y;
        opt.textContent = `Año ${y}`;
        // Seleccionamos automáticamente el año de servicio actual
        if (y === añoServicioCalculado) opt.selected = true; 
        globalAnioSelect.appendChild(opt);
    }
}
// >>> FIN CÁLCULO AUTOMÁTICO <<<

const formMesSelect = document.getElementById('formMesSelect'); const dashMesSelect = document.getElementById('dashMesSelect'); const repMesSelect = document.getElementById('repMesSelect'); const reuMesSelect = document.getElementById('reuMesSelect'); const reuFilterMes = document.getElementById('reuFilterMes'); const infFiltroMes = document.getElementById('infFiltroMes');
formMesSelect.innerHTML = '<option value="">-- Seleccione --</option>';
MESES.forEach(m => { const opt = document.createElement('option'); opt.value = m; opt.textContent = m; formMesSelect.appendChild(opt); dashMesSelect.appendChild(opt.cloneNode(true)); repMesSelect.appendChild(opt.cloneNode(true)); reuMesSelect.appendChild(opt.cloneNode(true)); reuFilterMes.appendChild(opt.cloneNode(true)); infFiltroMes.appendChild(opt.cloneNode(true)); });
let mesActivo = null;
function getMesAutomatico() { const m = new Date().getMonth(); return MESES[(m === 0) ? 11 : m - 1]; }
function aplicarBloqueoMesForm(el) {
    if (!el) return;
    if (!permitido('informes.meses_pasados')) {
        el.value = (mesActivo && mesActivo.mes) ? mesActivo.mes : getMesAutomatico();
        el.disabled = true;
        el.style.backgroundColor = 'var(--bg-subtle, #f1f5f9)';
        el.style.cursor = 'not-allowed';
        el.style.fontWeight = 'bold';
        el.style.color = 'var(--text-secondary, #475569)';
    } else {
        el.disabled = false;
        el.style.backgroundColor = '';
        el.style.cursor = '';
        el.style.fontWeight = '';
        el.style.color = '';
    }
}
dashMesSelect.value = MESES[mesIndexActual];
formMesSelect.value = getMesAutomatico();
aplicarBloqueoMesForm(formMesSelect);

window.onload = function () { if (veModulo('publicadores')) verificarInactivos(); };
function cambiarMesInformes(direccion) { mesIndexInformes += direccion; if (mesIndexInformes > 11) mesIndexInformes = 0; if (mesIndexInformes < 0) mesIndexInformes = 11; document.getElementById('infMesLabel').textContent = MESES[mesIndexInformes]; cargarTablaInformes(); }

async function verificarInactivos() { try { const grp = isGlobal ? 0 : session.grupo; const res = await fetch(`/api/check-inactivos?grupo=${grp}`); const data = await res.json(); if (data.candidatos && data.candidatos.length > 0) { let listaHtml = `<ul style="text-align:left; font-size:0.9rem; max-height:200px; overflow-y:auto;">`; data.candidatos.forEach(c => { listaHtml += `<li><b>G${c.grupo}</b> - ${esc(c.nombre)} <span style="color:#ef4444; font-weight:bold;">(Hace ${c.meses_sin_informar} meses)</span></li>`; }); listaHtml += `</ul>`; Swal.fire({ title: '⚠️ Irregulares Detectados', html: `Los siguientes publicadores llevan varios <b>meses cerrados</b> sin informar:<br><br>${listaHtml}`, icon: 'warning', confirmButtonText: 'Entendido' }); } } catch (e) { console.error(e); } }

// Secciones plegables del menú
function alternarSeccion(boton, abrir) {
    // Pulsado a mano con el menú replegado: se despliega y se abre esa sección.
    // Abrir, no alternar: replegada no se veía, así que cerrarla dejaría el menú en blanco.
    if (abrir === undefined && document.body.classList.contains('sidebar-plegado')) { plegarSidebar(false); abrir = true; }
    const grupo = boton.closest('.nav-grupo');
    const abierta = grupo.classList.toggle('abierta', abrir);
    boton.setAttribute('aria-expanded', abierta);
    // Solo una sección abierta a la vez, para que el menú no se alargue
    if (abierta) document.querySelectorAll('.nav-grupo.abierta').forEach(g => { if (g !== grupo) { g.classList.remove('abierta'); g.querySelector('.nav-seccion').setAttribute('aria-expanded', false); } });
}

function showView(viewName) {
    if (!veModulo(viewName)) return;
    document.querySelectorAll('.section-view').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.nav-links a').forEach(el => el.classList.remove('active'));
    // Las cinco opciones de Predicación comparten la vista de territorios
    const esTerritorio = viewName.startsWith('terr-');
    document.getElementById(`view-${esTerritorio ? 'territorios' : viewName}`).classList.add('active');
    const enlace = document.getElementById(`nav-${viewName}`);
    enlace.classList.add('active');
    const grupo = enlace.closest('.nav-grupo');
    if (grupo) alternarSeccion(grupo.querySelector('.nav-seccion'), true);
    else document.querySelectorAll('.nav-grupo.abierta .nav-seccion').forEach(b => alternarSeccion(b, false));
    const titles = { 'dashboard': 'Dashboard General', 'informes': 'Gestión de Informes', 'publicadores': 'Directorio Publicadores', 'terr-resumen': 'Avance y bitácora', 'terr-catalogo': 'Territorios', 'terr-conductores': 'Conductores', 'terr-turnos': 'Turnos', 'terr-asignacion': 'Asignación de territorios', 'terr-programa': 'Programa de predicación', 'usuarios': 'Administración Usuarios', 'reportes': 'Centro de Reportes', 'reuniones': 'Asistencia Reuniones', 'cierres': 'Cierre de mes', 'perfiles': 'Perfiles y permisos', 'grupos': 'Grupos', 'miinforme': 'Mi informe', 'horas': 'Mis horas', 'revisitas': 'Mis revisitas y cursos', 'noencasa': 'Mis no en casa' };
    const icons = { 'dashboard': 'gauge-high', 'informes': 'file-lines', 'publicadores': 'users', 'terr-resumen': 'map-location-dot', 'terr-catalogo': 'layer-group', 'terr-conductores': 'user-tie', 'terr-turnos': 'clock', 'terr-asignacion': 'hand-holding-hand', 'terr-programa': 'calendar-check', 'usuarios': 'user-shield', 'reportes': 'print', 'reuniones': 'users-rectangle', 'cierres': 'lock-open', 'perfiles': 'id-badge', 'grupos': 'people-group', 'miinforme': 'file-pen', 'horas': 'stopwatch', 'revisitas': 'comments', 'noencasa': 'door-closed' };
    document.getElementById('pageTitle').innerHTML = `<i class="fa-solid fa-${icons[viewName]}" style="color:var(--primary)"></i> ${titles[viewName]}`;

    if (viewName === 'informes') { document.getElementById('infMesLabel').textContent = MESES[mesIndexInformes]; cargarTablaInformes(); cargarPublicadoresSelect(isGlobal ? 1 : session.grupo, 'pending'); verificarCierres(); }
    if (viewName === 'publicadores') cargarTablaPublicadores();
    if (viewName === 'usuarios') cargarTablaUsuarios();
    if (viewName === 'dashboard') cargarDashboard();
    if (viewName === 'reuniones') cargarTablaReuniones();
    if (viewName === 'cierres') cargarTablaCierres();
    if (viewName === 'grupos') cargarGrupos();
    if (viewName === 'perfiles') cargarPerfiles();
    if (esTerritorio) { mostrarSubTabTerritorio(viewName.slice(5)); cargarVistaTerritorios(); }
    if (viewName === 'miinforme') cargarMiInforme();
    if (viewName === 'noencasa') cargarNoCasa();
    if (viewName === 'horas') cargarHoras();
    if (viewName === 'revisitas') mostrarPestanaPersonas();
}

function abrirModal(tipo, id = null) {
    document.getElementById('mainModal')?.querySelector('.modal-box')?.classList.remove('modal-xl');
    const modulo = { informe: 'informes', publicador: 'publicadores', reunion: 'reuniones', usuario: 'usuarios', territorio: 'territorios', conductor: 'territorios', turno: 'territorios', bitacora: 'territorios', importarWA: 'territorios', asignacion: 'territorios' }[tipo];
    if (modulo && !permitido(`${modulo}.${id ? 'editar' : 'crear'}`)) return;
    const modalWrapper = document.getElementById('mainModal'); const modalBody = document.getElementById('modalBody'); const modalTitle = document.getElementById('modalTitle'); modalBody.innerHTML = ''; let formId = '';
    if (tipo === 'informe') { formId = 'formInforme'; modalTitle.innerHTML = id ? '<i class="fa-solid fa-pen"></i> Editar Informe' : '<i class="fa-solid fa-circle-plus"></i> Nuevo Informe'; if (!id) resetFormInforme(true); } else if (tipo === 'publicador') { formId = 'formPublicador'; modalTitle.innerHTML = id ? '<i class="fa-solid fa-pen"></i> Editar Publicador' : '<i class="fa-solid fa-user-plus"></i> Nuevo Publicador'; if (!id) resetFormPub(); } else if (tipo === 'reunion') { formId = 'formReunion'; modalTitle.innerHTML = id ? '<i class="fa-solid fa-pen"></i> Editar Asistencia' : '<i class="fa-solid fa-calendar-plus"></i> Registrar Asistencia'; if (!id) resetFormReu(); } else if (tipo === 'usuario') { formId = 'formUsuario'; modalTitle.innerHTML = id ? '<i class="fa-solid fa-pen"></i> Editar Usuario' : '<i class="fa-solid fa-user-shield"></i> Crear Usuario'; if (!id) resetFormUser(); } else if (tipo === 'territorio') { formId = 'formTerritorio'; modalTitle.innerHTML = id ? '<i class="fa-solid fa-pen"></i> Editar Territorio' : '<i class="fa-solid fa-map"></i> Nuevo Territorio'; if (!id) resetFormTerritorio(); } else if (tipo === 'conductor') { formId = 'formConductor'; modalTitle.innerHTML = id ? '<i class="fa-solid fa-pen"></i> Editar Conductor' : '<i class="fa-solid fa-user-tie"></i> Registrar Conductor'; if (!id) resetFormConductor(); } else if (tipo === 'turno') { formId = 'formTurno'; modalTitle.innerHTML = id ? '<i class="fa-solid fa-pen"></i> Editar Turno' : '<i class="fa-solid fa-clock"></i> Crear Turno de Predicación'; if (!id) resetFormTurno(); } else if (tipo === 'bitacora') { formId = 'formBitacora'; modalTitle.innerHTML = id ? '<i class="fa-solid fa-pen"></i> Editar Registro de Bitácora' : '<i class="fa-solid fa-pen-to-square"></i> Registrar Avance en Bitácora'; if (!id) resetFormBitacora(); } else if (tipo === 'importarWA') { formId = 'formImportarWA'; modalTitle.innerHTML = '<i class="fa-brands fa-whatsapp"></i> Importar avances de WhatsApp'; } else if (tipo === 'asignacion') { formId = 'formReparto'; modalTitle.innerHTML = `<i class="fa-solid fa-${id ? 'pen' : 'hand-holding-hand'}"></i> ${id ? 'Cambiar la asignación' : 'Asignar territorios'}`; prepararFormAsignacion(id); }
    // Formularios de "Mi Servicio": [formulario, nombre, icono]
    const mio = { nocasa: ['formNoCasa', 'No en casa', 'door-closed'], horas: ['formHoras', 'tiempo', 'stopwatch'], revisita: ['formRevisita', 'revisita', 'comments'],
        estudio: ['formEstudio', 'curso', 'book-open'], sesiones: ['formSesion', 'Sesiones', 'clock-rotate-left'] }[tipo];
    if (mio) { formId = mio[0]; modalTitle.innerHTML = `<i class="fa-solid fa-${id ? 'pen' : mio[2]}"></i> ${['sesiones', 'nocasa'].includes(tipo) ? mio[1] : (id ? 'Editar ' : 'Anotar ') + mio[1]}`; }
    const form = document.getElementById(formId); if (form) { form.style.display = 'grid'; modalBody.appendChild(form); } modalWrapper.classList.add('active');
}
function cerrarModal() {
    const modalWrapper = document.getElementById('mainModal');
    const modalBox = modalWrapper?.querySelector('.modal-box');
    if (modalBox) modalBox.classList.remove('modal-wide', 'modal-xl');
    const modalBody = document.getElementById('modalBody');
    const formsContainer = document.getElementById('formsContainer');
    modalWrapper.classList.remove('active');
    if (typeof cerrarVCal === 'function') cerrarVCal();
    while (modalBody.firstChild) {
        formsContainer.appendChild(modalBody.firstChild);
    }
}

