// Mi Servicio: mi informe del mes y mis horas, revisitas, cursos y "no en casa" (privados: solo los ve quien los anota)
// (script clásico: comparte el ámbito global con el resto de archivos; el orden de carga está en dashboard.html)
const pedirJson = async (url, opts) => {
    const res = await fetch(url, opts);
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || json.ok === false) throw new Error((json && json.msg) || 'No se pudo conectar con el servidor.');
    return json;
};
const enviarJson = (url, method, body) => pedirJson(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const avisarError = (e) => Swal.fire('No se pudo', e.message, 'error');
const fechaCorta = (f) => f ? f.split('-').reverse().join('/') : '';
const hoyLocal = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

// --- MI INFORME ---
let miInforme = null;

async function cargarMiInforme() {
    try { miInforme = await pedirJson(`/api/servicio/informe?anio_servicio=${getAnio()}`); }
    catch (e) { avisarError(e); return; }
    const sinVinculo = !miInforme.publicador;
    document.getElementById('miInformeAviso').textContent = sinVinculo ? miInforme.msg : '';
    document.getElementById('miInformeAviso').style.display = sinVinculo ? '' : 'none';
    document.getElementById('miInformeContenido').style.display = sinVinculo ? 'none' : '';
    if (sinVinculo) return;

    const { mes, anio_servicio, informe, cerrado, conHoras, meta, historial } = miInforme;
    const f = document.getElementById('formMiInforme');
    f.reset();
    document.getElementById('miInformeTitulo').textContent = `${mes} · año de servicio ${anio_servicio}`;
    const estado = document.getElementById('miInformeEstado');
    estado.textContent = cerrado ? 'Mes cerrado' : (informe ? 'Enviado' : 'Pendiente');
    estado.className = `badge ${cerrado ? 'badge-gray' : (informe ? 'badge-si' : 'badge-no')}`;
    if (informe) {
        f.predico.value = informe.predico;
        f.cursos.value = informe.cursos || '';
        f.horas.value = Number(informe.horas) || '';
        f.comentarios.value = informe.comentarios || '';
    }
    document.getElementById('miHorasWrap').dataset.conHoras = conHoras ? '1' : '';
    document.getElementById('miMeta').textContent = meta ? `(meta: ${meta})` : '';
    // Lo anotado en Horas y en Cursos se propone; la persona lo revisa antes de enviar
    const horasSugeridas = Math.floor(miInforme.sugerido.minutos / 60), { cursos } = miInforme.sugerido;
    if (!informe && !cerrado) {
        if (cursos) f.cursos.value = cursos;
        if (horasSugeridas) { f.horas.value = horasSugeridas; f.predico.value = 'SI'; }
    }
    const partes = [conHoras && horasSugeridas && `${horasSugeridas} horas en Horas`, cursos && `${cursos} ${cursos === 1 ? 'curso activo' : 'cursos activos'}`].filter(Boolean);
    document.getElementById('miSugerido').textContent = partes.length && !cerrado ? `Tienes anotado: ${partes.join(' y ')}.` : '';
    alCambiarParticipacion();
    f.querySelectorAll('input, textarea').forEach(el => { el.disabled = cerrado || !permitido('servicio.informe'); });
    const boton = document.getElementById('btnEnviarMiInforme');
    boton.style.display = cerrado || !visible('servicio.informe') ? 'none' : '';
    boton.innerHTML = `<i class="fa-solid fa-paper-plane"></i> ${informe ? 'Corregir mi informe' : 'Enviar mi informe'}`;

    document.getElementById('miHistorial').innerHTML = historial.length ? historial.map(i => `
        <tr><td>${esc(i.mes)}</td><td>${i.predico === 'SI' ? 'Sí' : 'No'}</td><td>${Number(i.horas) || '-'}</td><td>${i.cursos || '-'}</td></tr>`).join('')
        : '<tr><td colspan="4">Todavía no hay informes en este año de servicio.</td></tr>';
}

function alCambiarParticipacion() {
    const participo = document.getElementById('formMiInforme').predico.value !== 'NO';
    document.getElementById('miCursosWrap').style.display = participo ? '' : 'none';
    const horas = document.getElementById('miHorasWrap');
    horas.style.display = participo && horas.dataset.conHoras ? '' : 'none';
}

document.getElementById('formMiInforme').addEventListener('submit', async (e) => {
    e.preventDefault();
    const datos = Object.fromEntries(new FormData(e.target));
    if (!datos.predico) { Swal.fire('Falta un dato', 'Indica si participaste en el ministerio.', 'warning'); return; }
    try {
        await enviarJson('/api/servicio/informe', 'POST', { ...datos, mes: miInforme.mes, anio_servicio: miInforme.anio_servicio });
        Toast.fire({ icon: 'success', title: 'Informe enviado' });
        cargarMiInforme();
    } catch (error) { avisarError(error); }
});

// --- COMÚN A LOS REGISTROS PRIVADOS ---
const RUTA = { nocasa: 'no-en-casa', horas: 'horas', revisita: 'revisitas', estudio: 'estudios' };
const PERMISO = { nocasa: 'servicio.no_en_casa', horas: 'servicio.horas', revisita: 'servicio.revisitas', estudio: 'servicio.estudios' };
const FORMULARIO = { horas: 'formHoras', revisita: 'formRevisita', estudio: 'formEstudio' };   // "No en casa" tiene su propio panel
const RECARGAR = { nocasa: () => cargarNoCasa(), horas: () => cargarHoras(), revisita: () => cargarRevisitas(), estudio: () => cargarEstudios() };
const cache = { nocasa: [], horas: [], revisita: [], estudio: [] };
const rutaDe = (tipo, id) => `/api/servicio/${RUTA[tipo]}${id ? '/' + id : ''}`;
const guardarRegistro = (tipo, id, datos) => enviarJson(rutaDe(tipo, id), id ? 'PUT' : 'POST', datos);
const valorDe = (id) => document.getElementById(id).value;
const limpiarCampos = (...ids) => { ids.forEach(id => { document.getElementById(id).value = ''; }); contarTodosLosFiltros(); };

// --- FILTROS PLEGABLES ---
// En el celular los filtros ocupaban toda la pantalla antes de la lista: ahora se abren con un botón
function alternarFiltros(boton) {
    const caja = boton.nextElementSibling;
    const abierto = !caja.classList.contains('abierto');
    caja.classList.toggle('abierto', abierto);
    boton.classList.toggle('abierto', abierto);
    boton.setAttribute('aria-expanded', abierto ? 'true' : 'false');
}

// El botón avisa cuántos filtros están puestos, para no olvidarlos cuando están cerrados
function contarFiltros(caja) {
    const n = [...caja.querySelectorAll('.srv-filtros input, .srv-filtros select')].filter(c => c.value).length;
    const marca = caja.previousElementSibling && caja.previousElementSibling.querySelector('.srv-filtros-n');
    if (marca) marca.textContent = n || '';
}
const contarTodosLosFiltros = () => document.querySelectorAll('.srv-filtros-caja').forEach(contarFiltros);
const anotarCambioFiltro = (e) => { const caja = e.target.closest && e.target.closest('.srv-filtros-caja'); if (caja) contarFiltros(caja); };
document.addEventListener('input', anotarCambioFiltro);
document.addEventListener('change', anotarCambioFiltro);
const contiene = (texto, buscado) => !buscado || normalizarTexto(texto).includes(normalizarTexto(buscado));
const vacio = (hayDatos, mensaje) => `<p class="srv-vacio">${hayDatos ? 'Ningún registro con esos filtros.' : mensaje}</p>`;
const enlaceMaps = (url) => url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-location-dot"></i> Ver en Maps</a>` : '';
const enlaceTelefono = (t) => t ? `<a href="tel:${esc(t.replace(/ /g, ''))}"><i class="fa-solid fa-phone"></i> ${esc(t)}</a>` : '';
const botonesDe = (tipo, id) => `<div class="srv-acciones">
    ${conPermiso(PERMISO[tipo], `<button type="button" class="btn-action btn-edit" onclick="editarRegistro('${tipo}', ${id})" title="Editar"><i class="fa-solid fa-pen-to-square"></i></button>`)}
    ${conPermiso(PERMISO[tipo], `<button type="button" class="btn-action btn-del" onclick="eliminarRegistro('${tipo}', ${id})" title="Eliminar"><i class="fa-solid fa-trash-can"></i></button>`)}
</div>`;

// Abre el formulario vacío con los valores iniciales que se indiquen
function nuevoRegistro(tipo, iniciales = {}) {
    const f = document.getElementById(FORMULARIO[tipo]);
    f.reset();
    f.dataset.id = '';
    Object.entries(iniciales).forEach(([campo, v]) => { f.elements[campo].value = v; });
    if (tipo === 'horas') pintarFilasCurso([], false);
    abrirModal(tipo);
}

function editarRegistro(tipo, id) {
    if (tipo === 'nocasa') return abrirPanelNoCasa(id);
    const r = cache[tipo].find(x => x.id === id);
    if (!r) return;
    const f = document.getElementById(FORMULARIO[tipo]);
    f.reset();
    f.dataset.id = id;
    Object.keys(r).forEach(campo => { if (f.elements[campo]) f.elements[campo].value = r[campo] || ''; });
    if (tipo === 'horas') { f.elements.horas.value = Math.floor(r.minutos / 60); f.elements.mins.value = r.minutos % 60; pintarFilasCurso(r.cursos || [], true); }
    abrirModal(tipo, id);
}

async function eliminarRegistro(tipo, id) {
    const ok = await Swal.fire({ title: '¿Eliminar este registro?', icon: 'warning', showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar', confirmButtonColor: '#ef4444' });
    if (!ok.isConfirmed) return;
    try { await pedirJson(rutaDe(tipo, id), { method: 'DELETE' }); RECARGAR[tipo](); }
    catch (error) { avisarError(error); }
}

Object.entries(FORMULARIO).forEach(([tipo, formId]) => document.getElementById(formId).addEventListener('submit', async (e) => {
    e.preventDefault();
    const datos = Object.fromEntries(new FormData(e.target));
    if (tipo === 'horas') {
        datos.minutos = Number(datos.horas || 0) * 60 + Number(datos.mins || 0);
        try { datos.cursos = cursosDelFormulario(); } catch (error) { Swal.fire('Falta un dato', error.message, 'warning'); return; }
    }
    try {
        await guardarRegistro(tipo, e.target.dataset.id, datos);
        Toast.fire({ icon: 'success', title: 'Guardado' });
        cerrarModal();
        RECARGAR[tipo]();
    } catch (error) { avisarError(error); }
}));

async function cargarLista(tipo) {
    try { cache[tipo] = await pedirJson(rutaDe(tipo)); return true; }
    catch (e) { avisarError(e); return false; }
}

// --- HORAS ---
const duracion = (min) => `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
let metaHoras = 0;

async function cargarHoras() {
    if (!valorDe('horasMes')) document.getElementById('horasMes').value = hoyLocal().slice(0, 7);
    if (!await cargarLista('horas')) return;
    try { cache.estudio = await pedirJson(rutaDe('estudio')); } catch (e) { /* sin cursos que elegir */ }
    let privilegio = '';
    try { ({ meta: metaHoras, privilegio } = await pedirJson('/api/servicio/meta')); } catch (e) { metaHoras = 0; }
    const caja = document.getElementById('horasPrivilegio');
    caja.style.display = privilegio ? '' : 'none';
    caja.innerHTML = privilegio ? `<span class="srv-priv-etiqueta">${esc(privilegio)}</span><span>${metaHoras ? `Meta de horas: <b>${metaHoras} hrs</b>` : 'Sin meta de horas'}</span>` : '';
    pintarHoras();
}

// Cursos de un registro de tiempo: cada fila lleva el curso (de Mis cursos) y su avance
const iconoFila = () => '<i class="fa-solid fa-pen-to-square"></i>';

function filaCurso(curso, bloqueada) {
    const activos = cache.estudio.filter(e => e.estado === 'ACTIVO' || (curso && e.id === curso.estudio_id));
    const opciones = [...activos.map(e => `<option value="${e.id}">${esc(e.nombre)}</option>`)];
    // un curso que ya no existe se muestra con el nombre con el que se guardó
    if (curso && !cache.estudio.some(e => e.id === curso.estudio_id)) opciones.push(`<option value="${curso.estudio_id}">${esc(curso.nombre)} (eliminado)</option>`);
    const fila = document.createElement('div');
    fila.className = 'srv-curso-fila';
    fila.innerHTML = `<select class="srv-curso-sel" aria-label="Curso"><option value="">Elige un curso</option>${opciones.join('')}</select>
        <input class="srv-curso-avance" maxlength="100" placeholder="Avance (ej. lección 5)" aria-label="Avance">
        <button type="button" class="btn-action btn-del" onclick="quitarFilaCurso(this)" title="Eliminar este curso"><i class="fa-solid fa-trash-can"></i></button>
        <button type="button" class="btn-action btn-edit srv-curso-editar" onclick="editarFilaCurso(this)" title="Editar este curso"></button>`;
    if (curso) { fila.querySelector('select').value = String(curso.estudio_id); fila.querySelector('input').value = curso.avance || ''; }
    fijarBloqueo(fila, bloqueada);
    return fila;
}

function fijarBloqueo(fila, bloqueada) {
    fila.classList.toggle('bloqueada', bloqueada);
    fila.querySelectorAll('select, input').forEach(el => { el.disabled = bloqueada; });
    fila.querySelector('.srv-curso-editar').innerHTML = iconoFila(bloqueada);
}

function pintarFilasCurso(cursos, bloqueadas) {
    const caja = document.getElementById('horasCursosFilas');
    caja.innerHTML = '';
    (cursos.length ? cursos : [null]).forEach(c => caja.appendChild(filaCurso(c, bloqueadas && Boolean(c))));
    document.getElementById('horasCursosBloque').dataset.sinCursos = cache.estudio.length ? '' : '1';
}

const agregarFilaCurso = () => document.getElementById('horasCursosFilas').appendChild(filaCurso(null, false));

function quitarFilaCurso(boton) {
    const caja = document.getElementById('horasCursosFilas'), fila = boton.closest('.srv-curso-fila');
    if (caja.children.length > 1) fila.remove();
    else { fila.querySelector('select').value = ''; fila.querySelector('input').value = ''; fijarBloqueo(fila, false); }
}

function editarFilaCurso(boton) {
    const fila = boton.closest('.srv-curso-fila');
    fijarBloqueo(fila, !fila.classList.contains('bloqueada'));
    if (!fila.classList.contains('bloqueada')) fila.querySelector('select').focus();
}

// Las filas sin curso ni avance se ignoran; con avance pero sin curso, se avisa
function cursosDelFormulario() {
    return [...document.querySelectorAll('#horasCursosFilas .srv-curso-fila')].map(f => ({ estudio_id: f.querySelector('select').value, avance: f.querySelector('input').value.trim() }))
        .filter(c => c.estudio_id || c.avance).map(c => {
            if (!c.estudio_id) throw new Error('Elige el curso en cada fila que tenga avance.');
            return { estudio_id: Number(c.estudio_id), avance: c.avance };
        });
}

function pintarHoras() {
    const mes = valorDe('horasMes');
    const lista = cache.horas.filter(r => !mes || r.fecha.startsWith(mes));
    const total = lista.reduce((suma, r) => suma + r.minutos, 0);
    const falta = metaHoras * 60 - total;
    document.getElementById('horasTotal').innerHTML = `<strong>${duracion(total)}</strong> en el mes` +
        (metaHoras ? ` · ${falta > 0 ? 'faltan ' + duracion(falta) : 'meta cumplida'}` : '');   // la meta ya se ve arriba, en el recuadro del privilegio
    document.getElementById('horasLista').innerHTML = lista.length ? lista.map(r => `
        <article class="srv-item">
            <div class="srv-cuerpo"><div class="srv-lugar">${esc(fechaCorta(r.fecha))}</div>
                <div class="srv-titulo">${duracion(r.minutos)}</div>
                ${(r.cursos || []).map(c => `<div class="srv-nota"><i class="fa-solid fa-book-open"></i> ${esc(c.nombre)}${c.avance ? ' — ' + esc(c.avance) : ''}</div>`).join('')}
                ${r.nota ? `<div class="srv-nota">${esc(r.nota)}</div>` : ''}</div>
            ${botonesDe('horas', r.id)}
        </article>`).join('') : vacio(false, 'No has anotado tiempo en este mes.');
}

// --- REVISITAS Y CURSOS (una pantalla con dos pestañas) ---
const PESTANAS = { revisita: 'servicio.revisitas', estudio: 'servicio.estudios' };
let pestanaPersonas = 'revisita';

function mostrarPestanaPersonas(tipo = pestanaPersonas) {
    const permitidas = Object.keys(PESTANAS).filter(t => visible(PESTANAS[t]));
    pestanaPersonas = permitidas.includes(tipo) ? tipo : permitidas[0];
    Object.keys(PESTANAS).forEach(t => {
        const boton = document.getElementById(`tab-persona-${t}`);
        boton.style.display = permitidas.includes(t) ? '' : 'none';
        boton.classList.toggle('active', t === pestanaPersonas);
        document.getElementById(`panel-persona-${t}`).style.display = t === pestanaPersonas ? '' : 'none';
    });
    if (pestanaPersonas === 'revisita') cargarRevisitas();
    if (pestanaPersonas === 'estudio') cargarEstudios();
}

const fechaHoraCorta = (f) => f ? `${fechaCorta(f.slice(0, 10))} ${f.slice(11, 16)}` : '';

async function cargarRevisitas() { if (await cargarLista('revisita')) pintarRevisitas(); }

function pintarRevisitas() {
    const nombre = valorDe('revNombre'), calle = valorDe('revCalle'), desde = valorDe('revDesde'), hasta = valorDe('revHasta');
    const lista = cache.revisita.filter(r => contiene(r.nombre, nombre) && contiene(r.direccion, calle) &&
        (!desde || (r.proxima && r.proxima.slice(0, 10) >= desde)) && (!hasta || (r.proxima && r.proxima.slice(0, 10) <= hasta)));
    document.getElementById('revisitasLista').innerHTML = lista.length ? lista.map(r => `
        <article class="srv-item">
            <div class="srv-cuerpo">
                ${r.proxima ? `<div class="srv-lugar ${r.proxima.slice(0, 10) <= hoyLocal() ? 'srv-pendiente' : ''}">Volver: ${esc(fechaHoraCorta(r.proxima))}</div>` : ''}
                <div class="srv-titulo">${esc(r.nombre || 'Sin nombre')}</div>
                ${r.direccion ? `<div>${esc(r.direccion)}</div>` : ''}
                ${r.fecha ? `<div class="srv-lugar">Conversación: ${esc(fechaCorta(r.fecha))}</div>` : ''}
                ${r.tema ? `<div class="srv-nota">${esc(r.tema)}</div>` : ''}
                ${r.pregunta ? `<div class="srv-nota"><b>Pregunta:</b> ${esc(r.pregunta)}</div>` : ''}
                <div class="srv-enlaces">${enlaceTelefono(r.telefono)}${enlaceMaps(r.ubicacion)}</div>
                <div class="srv-botones">${conPermiso('servicio.estudios', `<button type="button" class="srv-chip" onclick="convertirEnEstudio(${r.id})"><i class="fa-solid fa-book-open"></i> Convertir en curso</button>`)}</div>
            </div>
            ${botonesDe('revisita', r.id)}
        </article>`).join('') : vacio(cache.revisita.length, 'Todavía no has anotado revisitas.');
}
const limpiarFiltrosRevisitas = () => { limpiarCampos('revNombre', 'revCalle', 'revDesde', 'revHasta'); pintarRevisitas(); };

async function convertirEnEstudio(id) {
    const ok = await Swal.fire({ title: '¿Pasar a Cursos?', text: 'Deja de estar en Revisitas; lo conversado queda como primera sesión.', icon: 'question', showCancelButton: true, confirmButtonText: 'Convertir', cancelButtonText: 'Cancelar' });
    if (!ok.isConfirmed) return;
    try { await pedirJson(`${rutaDe('revisita', id)}/estudio`, { method: 'POST' }); Toast.fire({ icon: 'success', title: 'Ahora está en Cursos' }); mostrarPestanaPersonas('estudio'); }
    catch (error) { avisarError(error); }
}

// --- CURSOS (en el código siguen llamándose estudios) ---
async function cargarEstudios() { if (await cargarLista('estudio')) pintarEstudios(); }

function pintarEstudios() {
    const nombre = valorDe('estNombre'), estado = valorDe('estEstado');
    const lista = cache.estudio.filter(r => contiene(r.nombre, nombre) && (!estado || r.estado === estado));
    const activos = cache.estudio.filter(r => r.estado === 'ACTIVO').length;
    document.getElementById('estudiosTotal').textContent = `${activos} ${activos === 1 ? 'curso activo' : 'cursos activos'}`;
    document.getElementById('estudiosLista').innerHTML = lista.length ? lista.map(r => `
        <article class="srv-item">
            <div class="srv-cuerpo">
                <div class="srv-titulo">${esc(r.nombre)} <span class="badge ${r.estado === 'ACTIVO' ? 'badge-si' : 'badge-gray'}">${r.estado === 'ACTIVO' ? 'Activo' : 'Suspendido'}</span></div>
                ${r.dia || r.hora ? `<div class="srv-lugar">${esc([r.dia, r.hora].filter(Boolean).join(' '))}</div>` : ''}
                ${r.publicacion || r.leccion ? `<div>${esc([r.publicacion, r.leccion && 'Lección ' + r.leccion].filter(Boolean).join(' · '))}</div>` : ''}
                ${r.direccion ? `<div>${esc(r.direccion)}</div>` : ''}
                <div class="srv-enlaces">${enlaceTelefono(r.telefono)}${enlaceMaps(r.ubicacion)}</div>
                <div class="srv-botones"><button type="button" class="srv-chip" onclick="abrirSesiones(${r.id})"><i class="fa-solid fa-clock-rotate-left"></i> Sesiones</button></div>
            </div>
            ${botonesDe('estudio', r.id)}
        </article>`).join('') : vacio(cache.estudio.length, 'Todavía no has anotado cursos.');
}

let estudioAbierto = null;
async function abrirSesiones(id) {
    const estudio = cache.estudio.find(x => x.id === id);
    if (!estudio) return;
    estudioAbierto = id;
    const f = document.getElementById('formSesion');
    f.reset();
    f.elements.fecha.value = hoyLocal();
    f.elements.leccion.value = estudio.leccion || '';
    document.getElementById('sesionNombre').textContent = estudio.nombre;
    document.getElementById('sesionesLista').innerHTML = '';
    abrirModal('sesiones');
    await cargarSesiones();
}

async function cargarSesiones() {
    try {
        const lista = await pedirJson(`${rutaDe('estudio', estudioAbierto)}/sesiones`);
        document.getElementById('sesionesLista').innerHTML = lista.length ? lista.map(x => `
            <article class="srv-item">
                <div class="srv-cuerpo"><div class="srv-lugar">${esc(fechaCorta(x.fecha))}</div><div class="srv-nota">${esc(x.nota || 'Sin nota')}</div></div>
                <div class="srv-acciones">${conPermiso('servicio.estudios', `<button type="button" class="btn-action btn-del" onclick="eliminarSesion(${x.id})" title="Eliminar"><i class="fa-solid fa-trash-can"></i></button>`)}</div>
            </article>`).join('') : '<p class="srv-vacio">Todavía no hay sesiones anotadas.</p>';
    } catch (e) { avisarError(e); }
}

async function eliminarSesion(id) {
    const ok = await Swal.fire({ title: '¿Eliminar esta sesión?', icon: 'warning', showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar', confirmButtonColor: '#ef4444' });
    if (!ok.isConfirmed) return;
    try { await pedirJson(`${rutaDe('estudio', estudioAbierto)}/sesiones/${id}`, { method: 'DELETE' }); cargarSesiones(); }
    catch (error) { avisarError(error); }
}

document.getElementById('formSesion').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        await enviarJson(`${rutaDe('estudio', estudioAbierto)}/sesiones`, 'POST', Object.fromEntries(new FormData(e.target)));
        Toast.fire({ icon: 'success', title: 'Sesión anotada' });
        e.target.elements.nota.value = '';
        cargarSesiones();
        cargarEstudios();
    } catch (error) { avisarError(error); }
});

// --- NO EN CASA ---
// Se anota por lugar: arriba la fecha, el territorio y la manzana; dentro, cada calle con sus casas.
// Cada casa se guarda en el servidor al anotarla, así que se puede cerrar el panel y seguir después.
const seleccionNoCasa = new Set();
let territoriosServicio = [];       // número y cantidad de manzanas de cada territorio
const grupoNoCasa = { fecha: '', territorio: '' };
let manzanasNoCasa = [];            // manzanas y calles abiertas en el panel, aunque todavía no tengan casas
let casaEditando = null;            // { manzana, calle, id } mientras se anota o se corrige una casa (id null = nueva)

async function cargarNoCasa() {
    if (!await cargarLista('nocasa')) return;
    try { territoriosServicio = await pedirJson('/api/servicio/territorios'); } catch (e) { avisarError(e); }
    const numeros = numerosTerritorio();
    const select = document.getElementById('noCasaTerritorio'), actual = select.value;
    select.innerHTML = `<option value="">(Todos)</option>${numeros.map(n => `<option value="${esc(n)}">Territorio ${esc(n)}</option>`).join('')}`;
    select.value = actual;
    [...seleccionNoCasa].forEach(id => { if (!cache.nocasa.some(r => r.id === id)) seleccionNoCasa.delete(id); });
    pintarNoCasa();
}

const numerosTerritorio = () => [...new Set([...territoriosServicio.map(t => String(t.numero)), ...cache.nocasa.map(r => r.territorio).filter(Boolean)])];
const ordenManzana = (a, b) => (Number(a) || 999) - (Number(b) || 999) || String(a).localeCompare(String(b), 'es');

// --- PANEL PARA ANOTAR ---
// Un registro es un día y un territorio. Dentro se van agregando manzanas, y en cada manzana
// sus calles con sus casas. El lugar y lo que aún no tiene casas quedan guardados en este equipo.
const claveBorradorNoCasa = () => `nocasa_borrador_${(typeof session === 'object' && session && session.id) || 0}`;
const guardarBorradorNoCasa = () => { try { localStorage.setItem(claveBorradorNoCasa(), JSON.stringify({ ...grupoNoCasa, manzanas: manzanasNoCasa })); } catch (e) { /* sin espacio: se sigue igual */ } };
const leerBorradorNoCasa = () => { try { return JSON.parse(localStorage.getItem(claveBorradorNoCasa())) || {}; } catch (e) { return {}; } };

// Con un id se abre en el territorio de esa dirección y la deja lista para corregir; con un lugar, en ese registro
function abrirPanelNoCasa(id = null, lugar = null) {
    const r = id ? cache.nocasa.find(x => x.id === id) : null;
    const b = r || lugar || leerBorradorNoCasa();
    grupoNoCasa.fecha = b.fecha || hoyLocal();
    grupoNoCasa.territorio = b.territorio || '';
    manzanasNoCasa = (r || lugar) ? [] : (Array.isArray(b.manzanas) ? b.manzanas : []);
    casaEditando = r ? { manzana: r.manzana || '', calle: r.calle || '', id: r.id } : null;
    document.getElementById('ncGrupoFecha').value = grupoNoCasa.fecha;
    llenarTerritoriosNoCasa();
    pintarPanelNoCasa();
    abrirModal('nocasa');
}

function llenarTerritoriosNoCasa() {
    const numeros = [...new Set([...numerosTerritorio(), grupoNoCasa.territorio].filter(Boolean))];
    const sel = document.getElementById('ncGrupoTerritorio');
    sel.innerHTML = `<option value="">—</option>${numeros.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}`;
    sel.value = grupoNoCasa.territorio;
}

// Las manzanas que se pueden elegir son solo las del territorio: de la 1 hasta las que tenga registradas
function manzanasDelTerritorio() {
    const t = territoriosServicio.find(x => String(x.numero) === String(grupoNoCasa.territorio));
    const total = Math.max(0, Math.min(Number(t && t.cantidad_manzanas) || 0, 200));
    return Array.from({ length: total }, (_, i) => String(i + 1));
}

// Al cambiar de día o de territorio se muestra lo anotado allí (lo anterior ya está guardado)
function cambiarLugarNoCasa() {
    grupoNoCasa.fecha = valorDe('ncGrupoFecha');
    grupoNoCasa.territorio = valorDe('ncGrupoTerritorio');
    manzanasNoCasa = [];
    casaEditando = null;
    guardarBorradorNoCasa();
    pintarPanelNoCasa();
}

const esteLugar = (r) => r.fecha === grupoNoCasa.fecha && (r.territorio || '') === grupoNoCasa.territorio;

// Deja en el borrador las calles de una manzana (las que todavía no tienen casas guardadas)
function ponerCallesBorrador(manzana, calles) {
    manzanasNoCasa = [...manzanasNoCasa.filter(x => x.manzana !== manzana), { manzana, calles: [...new Set(calles)] }];
}

// Lo que se ve en el panel: las manzanas de este día y territorio, con sus calles y sus casas
function manzanasDelPanel() {
    const guardadas = cache.nocasa.filter(esteLugar).slice().sort((a, b) => a.id - b.id);
    const numeros = [...new Set([...guardadas.map(r => r.manzana || ''), ...manzanasNoCasa.map(m => m.manzana)])];
    if (!numeros.length) numeros.push('');
    return numeros.map(manzana => {
        const casas = guardadas.filter(r => (r.manzana || '') === manzana);
        const borrador = manzanasNoCasa.find(m => m.manzana === manzana);
        const nombres = [...new Set([...casas.map(r => r.calle || ''), ...((borrador && borrador.calles) || [])])];
        if (!nombres.length) nombres.push('');
        return { manzana, casas, calles: nombres.map(nombre => ({ nombre, casas: casas.filter(r => (r.calle || '') === nombre) })) };
    });
}

function selectManzanaNoCasa(mi, valor) {
    const numeros = [...new Set([...manzanasDelTerritorio(), valor].filter(Boolean))].sort(ordenManzana);
    const sinTerritorio = !grupoNoCasa.territorio;
    return `<select class="nc-manzana-sel" ${sinTerritorio ? 'disabled' : ''} onchange="cambiarManzanaNoCasa(${mi}, this.value)">
        <option value="">${sinTerritorio ? 'Elige el territorio' : '—'}</option>
        ${numeros.map(n => `<option value="${esc(n)}"${n === valor ? ' selected' : ''}>${esc(n)}</option>`).join('')}
    </select>`;
}

function pintarPanelNoCasa() {
    const manzanas = manzanasDelPanel();
    const total = manzanas.reduce((n, m) => n + m.casas.length, 0);
    document.getElementById('ncResumen').textContent = total
        ? `${total} ${total === 1 ? 'dirección anotada' : 'direcciones anotadas'} en este territorio`
        : 'Todavía no has anotado direcciones en este territorio.';
    pintarTerminarNoCasa(total);
    document.getElementById('ncCalles').innerHTML = manzanas.map((m, mi) => {
        const calles = m.calles.map((c, ci) => {
            const aqui = casaEditando && casaEditando.manzana === m.manzana && casaEditando.calle === c.nombre;
            const casas = c.casas.map(r => (aqui && casaEditando.id === r.id) ? formularioCasaNoCasa(mi, ci, r) : filaCasaNoCasa(mi, ci, r)).join('');
            const nueva = aqui && casaEditando.id === null ? formularioCasaNoCasa(mi, ci, null) : '';
            const mas = nueva ? '' : conPermiso('servicio.no_en_casa', `<button type="button" class="nc-mas" onclick="nuevaCasaNoCasa(${mi}, ${ci})"><i class="fa-solid fa-plus"></i> Agregar casa</button>`);
            return `<section class="nc-calle" data-ci="${ci}">
                <div class="nc-calle-cab">
                    <i class="fa-solid fa-road"></i>
                    ${conPermiso('servicio.no_en_casa', `<input class="nc-calle-nombre" value="${esc(c.nombre)}" maxlength="120" placeholder="Nombre de la calle" onchange="renombrarCalleNoCasa(${mi}, ${ci}, this.value)">`)}
                    ${conPermiso('servicio.no_en_casa', `<button type="button" class="btn-action btn-del" onclick="quitarCalleNoCasa(${mi}, ${ci})" title="Quitar esta calle"><i class="fa-solid fa-trash-can"></i></button>`)}
                </div>
                <div class="nc-casas">${casas}${nueva}</div>
                ${mas}
            </section>`;
        }).join('');
        return `<section class="nc-manzana" data-mi="${mi}">
            <div class="nc-manzana-cab">
                <i class="fa-solid fa-table-cells-large"></i>
                <span class="nc-manzana-eti">Manzana</span>
                ${conPermiso('servicio.no_en_casa', selectManzanaNoCasa(mi, m.manzana))}
                <span class="nc-manzana-cuenta">${m.casas.length} ${m.casas.length === 1 ? 'dirección' : 'direcciones'}</span>
                ${conPermiso('servicio.no_en_casa', `<button type="button" class="btn-action btn-del" onclick="quitarManzanaNoCasa(${mi})" title="Quitar esta manzana"><i class="fa-solid fa-trash-can"></i></button>`)}
            </div>
            ${calles}
            ${conPermiso('servicio.no_en_casa', `<button type="button" class="nc-mas nc-mas-calle" onclick="agregarCalleNoCasa(${mi})"><i class="fa-solid fa-plus"></i> Agregar calle</button>`)}
        </section>`;
    }).join('');
}

// Mientras el registro no esté terminado se puede seguir agregando; al terminarlo se cierra el panel
function pintarTerminarNoCasa(total) {
    const casas = cache.nocasa.filter(esteLugar);
    const terminado = total > 0 && casas.every(r => Number(r.terminado) === 1);
    document.getElementById('ncTerminar').innerHTML = !total ? '' : conPermiso('servicio.no_en_casa',
        `<button type="button" class="${terminado ? 'btn-cancel' : 'btn-primary'} nc-terminar" onclick="terminarLugarNoCasa(${terminado ? 0 : 1})">
            <i class="fa-solid fa-${terminado ? 'rotate-left' : 'flag-checkered'}"></i> ${terminado ? 'Reabrir este registro' : 'Terminado'}
        </button>`);
}

async function terminarLugarNoCasa(terminado) {
    try {
        await enviarJson('/api/servicio/no-en-casa/terminar', 'POST', { ...grupoNoCasa, terminado });
        await cargarNoCasa();
        if (terminado) { cerrarModal(); Toast.fire({ icon: 'success', title: 'Registro terminado' }); }
        else pintarPanelNoCasa();
    } catch (error) { avisarError(error); }
}

const visitasDe = (r) => [1, 2, 3].filter(n => r['visita' + n]).map(n => `${n}ª ${fechaCorta(r['visita' + n])}`).join(' · ');

const filaCasaNoCasa = (mi, ci, r) => `
    <article class="nc-casa">
        <div class="nc-casa-datos">
            <div class="nc-casa-titulo">${r.numero_casa ? 'N° ' + esc(r.numero_casa) : 'Sin número'}</div>
            ${r.numero_medidor ? `<div>Medidor: ${esc(r.numero_medidor)}</div>` : ''}
            ${r.descripcion ? `<div class="srv-nota">${esc(r.descripcion)}</div>` : ''}
            ${visitasDe(r) ? `<div class="srv-lugar">${esc(visitasDe(r))}</div>` : ''}
            <div class="srv-enlaces">${enlaceMaps(r.ubicacion)}</div>
        </div>
        <div class="srv-acciones">
            ${conPermiso('servicio.no_en_casa', `<button type="button" class="btn-action btn-edit" onclick="editarCasaNoCasa(${mi}, ${ci}, ${r.id})" title="Editar"><i class="fa-solid fa-pen-to-square"></i></button>`)}
            ${conPermiso('servicio.no_en_casa', `<button type="button" class="btn-action btn-del" onclick="eliminarCasaNoCasa(${r.id})" title="Eliminar"><i class="fa-solid fa-trash-can"></i></button>`)}
        </div>
    </article>`;

const formularioCasaNoCasa = (mi, ci, r) => `
    <form class="nc-casa-form" onsubmit="guardarCasaNoCasa(event, ${mi}, ${ci}, ${r ? r.id : 'null'})">
        <div><label>Número</label><input name="numero_casa" maxlength="20" value="${r ? esc(r.numero_casa) : ''}"></div>
        <div><label>Medidor</label><input name="numero_medidor" maxlength="30" value="${r ? esc(r.numero_medidor) : ''}"></div>
        <div class="nc-f2"><label>Ubicación</label>
            <div class="nc-ubi-fila">
                <input name="ubicacion" type="url" maxlength="300" placeholder="Enlace de Maps" value="${r ? esc(r.ubicacion) : ''}">
                <button type="button" class="nc-gps" onclick="usarMiUbicacion(this)" title="Usar mi ubicación" aria-label="Usar mi ubicación"><i class="fa-solid fa-location-crosshairs"></i></button>
            </div>
        </div>
        <div class="nc-f2"><label>Descripción</label><textarea name="descripcion" rows="2" maxlength="500">${r ? esc(r.descripcion) : ''}</textarea></div>
        <div class="nc-f2 nc-visitas">${[1, 2, 3].map(n => `
            <div class="nc-visita">
                <label class="nc-check"><input type="checkbox" data-visita="${n}" ${r && r['visita' + n] ? 'checked' : ''} onchange="marcarVisitaForm(this, ${n})"> ${n}ª visita</label>
                <input type="hidden" name="visita${n}" value="${r ? (r['visita' + n] || '') : ''}">
                <span class="nc-fecha">${r && r['visita' + n] ? esc(fechaCorta(r['visita' + n])) : ''}</span>
            </div>`).join('')}
        </div>
        <div class="nc-f2 nc-form-botones">
            <button type="button" class="btn-cancel" onclick="cancelarCasaNoCasa()">Cancelar</button>
            <button type="submit" class="btn-primary"><i class="fa-solid fa-check"></i> ${r ? 'Guardar' : 'Agregar'}</button>
        </div>
    </form>`;

// Al marcar una visita se anota la fecha de hoy debajo; al quitarla se borra
function marcarVisitaForm(casilla, n) {
    const caja = casilla.closest('.nc-visita');
    casilla.form.elements['visita' + n].value = casilla.checked ? hoyLocal() : '';
    caja.querySelector('.nc-fecha').textContent = casilla.checked ? fechaCorta(hoyLocal()) : '';
}

const enfocarPanel = (sel) => { const el = document.querySelector(sel); if (el) el.focus(); };

function agregarManzanaNoCasa() {
    if (!grupoNoCasa.territorio) {
        Toast.fire({ icon: 'info', title: 'Elige primero el territorio' });
        enfocarPanel('#ncGrupoTerritorio');
        return;
    }
    const manzanas = manzanasDelPanel();
    const sinNumero = manzanas.findIndex(m => !m.manzana);
    if (sinNumero >= 0) {
        Toast.fire({ icon: 'info', title: 'Primero elige el número de la manzana' });
        enfocarPanel(`.nc-manzana[data-mi="${sinNumero}"] .nc-manzana-sel`);
        return;
    }
    manzanasNoCasa = [...manzanasNoCasa, { manzana: '', calles: [''] }];
    casaEditando = null;
    guardarBorradorNoCasa();
    pintarPanelNoCasa();
    enfocarPanel(`.nc-manzana[data-mi="${manzanas.length}"] .nc-manzana-sel`);
}

// Cambiar el número de una manzana cambia también el de las direcciones que ya tiene
async function cambiarManzanaNoCasa(mi, valor) {
    const m = manzanasDelPanel()[mi];
    if (!m) return;
    const numero = String(valor || '').trim().slice(0, 20);
    if (numero === m.manzana) return;
    if (numero && manzanasDelPanel().some((x, j) => j !== mi && x.manzana === numero)) {
        Swal.fire('Ya está abierta', 'En este territorio ya tienes esa manzana en la lista.', 'info');
        pintarPanelNoCasa();
        return;
    }
    manzanasNoCasa = manzanasNoCasa.filter(x => x.manzana !== m.manzana);
    manzanasNoCasa.push({ manzana: numero, calles: m.calles.map(c => c.nombre) });
    if (casaEditando && casaEditando.manzana === m.manzana) casaEditando = { ...casaEditando, manzana: numero };
    guardarBorradorNoCasa();
    try {
        for (const r of m.casas) await guardarRegistro('nocasa', r.id, { ...r, manzana: numero });
        if (m.casas.length) await cargarNoCasa();
    } catch (error) { avisarError(error); }
    pintarPanelNoCasa();
}

async function quitarManzanaNoCasa(mi) {
    const m = manzanasDelPanel()[mi];
    if (!m) return;
    if (m.casas.length) {
        const ok = await Swal.fire({ title: `¿Eliminar la manzana y sus ${m.casas.length} ${m.casas.length === 1 ? 'dirección' : 'direcciones'}?`, icon: 'warning', showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar', confirmButtonColor: '#ef4444' });
        if (!ok.isConfirmed) return;
        try {
            for (const r of m.casas) await pedirJson(rutaDe('nocasa', r.id), { method: 'DELETE' });
            await cargarNoCasa();
        } catch (error) { avisarError(error); }
    }
    manzanasNoCasa = manzanasNoCasa.filter(x => x.manzana !== m.manzana);
    casaEditando = null;
    guardarBorradorNoCasa();
    pintarPanelNoCasa();
}

function agregarCalleNoCasa(mi) {
    const m = manzanasDelPanel()[mi];
    if (!m) return;
    const sinNombre = m.calles.findIndex(c => !c.nombre.trim());
    if (sinNombre >= 0) {
        Toast.fire({ icon: 'info', title: 'Primero ponle nombre a la calle' });
        enfocarPanel(`.nc-manzana[data-mi="${mi}"] .nc-calle[data-ci="${sinNombre}"] .nc-calle-nombre`);
        return;
    }
    ponerCallesBorrador(m.manzana, [...m.calles.map(c => c.nombre), '']);
    casaEditando = null;
    guardarBorradorNoCasa();
    pintarPanelNoCasa();
    enfocarPanel(`.nc-manzana[data-mi="${mi}"] .nc-calle[data-ci="${m.calles.length}"] .nc-calle-nombre`);
}

// Cambiar el nombre de una calle cambia también el de las direcciones que ya tiene
async function renombrarCalleNoCasa(mi, ci, valor) {
    const m = manzanasDelPanel()[mi];
    const c = m && m.calles[ci];
    if (!c) return;
    const nombre = valor.trim().slice(0, 120);
    if (nombre === c.nombre) return;
    if (nombre && m.calles.some((x, j) => j !== ci && x.nombre === nombre)) {
        Swal.fire('Ya existe', 'En esta manzana ya hay una calle con ese nombre.', 'info');
        pintarPanelNoCasa();
        return;
    }
    ponerCallesBorrador(m.manzana, m.calles.map((x, j) => (j === ci ? nombre : x.nombre)));
    if (casaEditando && casaEditando.manzana === m.manzana && casaEditando.calle === c.nombre) casaEditando = { ...casaEditando, calle: nombre };
    guardarBorradorNoCasa();
    try {
        for (const r of c.casas) await guardarRegistro('nocasa', r.id, { ...r, calle: nombre });
        if (c.casas.length) await cargarNoCasa();
    } catch (error) { avisarError(error); }
    pintarPanelNoCasa();
}

async function quitarCalleNoCasa(mi, ci) {
    const m = manzanasDelPanel()[mi];
    const c = m && m.calles[ci];
    if (!c) return;
    if (c.casas.length) {
        const ok = await Swal.fire({ title: `¿Eliminar la calle y sus ${c.casas.length} ${c.casas.length === 1 ? 'dirección' : 'direcciones'}?`, icon: 'warning', showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar', confirmButtonColor: '#ef4444' });
        if (!ok.isConfirmed) return;
        try {
            for (const r of c.casas) await pedirJson(rutaDe('nocasa', r.id), { method: 'DELETE' });
            await cargarNoCasa();
        } catch (error) { avisarError(error); }
    }
    ponerCallesBorrador(m.manzana, m.calles.filter((x, j) => j !== ci).map(x => x.nombre));
    casaEditando = null;
    guardarBorradorNoCasa();
    pintarPanelNoCasa();
}

function nuevaCasaNoCasa(mi, ci) {
    const m = manzanasDelPanel()[mi];
    const c = m && m.calles[ci];
    if (!c) return;
    // Con un territorio elegido la manzana es obligatoria (su lista está ahí mismo);
    // sin territorio se puede anotar igual, como una dirección suelta.
    if (grupoNoCasa.territorio && !m.manzana) {
        Toast.fire({ icon: 'info', title: 'Elige primero la manzana' });
        enfocarPanel(`.nc-manzana[data-mi="${mi}"] .nc-manzana-sel`);
        return;
    }
    if (!c.nombre.trim()) {
        Toast.fire({ icon: 'info', title: 'Escribe primero el nombre de la calle' });
        enfocarPanel(`.nc-manzana[data-mi="${mi}"] .nc-calle[data-ci="${ci}"] .nc-calle-nombre`);
        return;
    }
    casaEditando = { manzana: m.manzana, calle: c.nombre, id: null };
    pintarPanelNoCasa();
    enfocarPanel('.nc-casa-form [name="numero_casa"]');
}

function editarCasaNoCasa(mi, ci, id) {
    const m = manzanasDelPanel()[mi];
    const c = m && m.calles[ci];
    if (!c) return;
    casaEditando = { manzana: m.manzana, calle: c.nombre, id };
    pintarPanelNoCasa();
}

function cancelarCasaNoCasa() { casaEditando = null; pintarPanelNoCasa(); }

async function guardarCasaNoCasa(e, mi, ci, id) {
    e.preventDefault();
    const m = manzanasDelPanel()[mi];
    const c = m && m.calles[ci];
    if (!c) return;
    if (!grupoNoCasa.fecha) { Swal.fire('Falta un dato', 'Elige la fecha.', 'warning'); return; }
    const datos = Object.fromEntries(new FormData(e.target));
    try {
        await guardarRegistro('nocasa', id, { ...grupoNoCasa, manzana: m.manzana, calle: c.nombre, ...datos });
        casaEditando = null;
        ponerCallesBorrador(m.manzana, m.calles.map(x => x.nombre));
        guardarBorradorNoCasa();
        await cargarNoCasa();
        pintarPanelNoCasa();
        Toast.fire({ icon: 'success', title: id ? 'Guardado' : 'Dirección agregada' });
    } catch (error) { avisarError(error); }
}

async function eliminarCasaNoCasa(id) {
    const ok = await Swal.fire({ title: '¿Eliminar esta dirección?', icon: 'warning', showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar', confirmButtonColor: '#ef4444' });
    if (!ok.isConfirmed) return;
    try {
        await pedirJson(rutaDe('nocasa', id), { method: 'DELETE' });
        if (casaEditando && casaEditando.id === id) casaEditando = null;
        await cargarNoCasa();
        pintarPanelNoCasa();
    } catch (error) { avisarError(error); }
}

function noCasaFiltrados() {
    const desde = valorDe('noCasaDesde'), hasta = valorDe('noCasaHasta'), territorio = valorDe('noCasaTerritorio'), calle = valorDe('noCasaCalle');
    return cache.nocasa.filter(r => (!desde || r.fecha >= desde) && (!hasta || r.fecha <= hasta) &&
        (!territorio || r.territorio === territorio) && contiene(r.calle, calle));
}

const direccionNoCasa = (r) => [r.calle, r.numero_casa && `N° ${r.numero_casa}`].filter(Boolean).join(' ') || 'Sin dirección';
const lugarNoCasa = (r) => [r.territorio && `Territorio ${r.territorio}`, r.manzana && `Manzana ${r.manzana}`].filter(Boolean).join(' · ');

// Sin filtros se ven los registros y se despliegan; al filtrar se ven las direcciones sueltas
const registrosAbiertos = new Set();
const claveLugar = (r) => `${r.fecha}|${r.territorio || ''}`;
const hayFiltrosNoCasa = () => Boolean(valorDe('noCasaDesde') || valorDe('noCasaHasta') || valorDe('noCasaTerritorio') || valorDe('noCasaCalle'));

// Un registro es un día y un territorio; dentro van sus manzanas, y en cada una sus calles
function registrosNoCasa(lista = cache.nocasa) {
    const mapa = new Map();
    lista.forEach(r => {
        const clave = claveLugar(r);
        if (!mapa.has(clave)) mapa.set(clave, { clave, fecha: r.fecha, territorio: r.territorio || '', casas: [] });
        mapa.get(clave).casas.push(r);
    });
    // los registros, del más nuevo al más antiguo; dentro, las manzanas en orden y las casas como se anotaron
    return [...mapa.values()].map(g => {
        const casas = g.casas.slice().sort((a, b) => a.id - b.id);
        const numeros = [...new Set(casas.map(r => r.manzana || ''))].sort(ordenManzana);
        const manzanas = numeros.map(manzana => {
            const suyas = casas.filter(r => (r.manzana || '') === manzana);
            const nombres = [...new Set(suyas.map(r => r.calle || ''))];
            return { manzana, casas: suyas, calles: nombres.map(nombre => ({ nombre, casas: suyas.filter(r => (r.calle || '') === nombre) })) };
        });
        return { ...g, casas, manzanas };
    });
}

const lugarRegistro = (g) => (g.territorio ? `Territorio ${g.territorio}` : 'Sin territorio');
const textoManzana = (m) => (m ? `Manzana ${m}` : 'Sin manzana');
const todasMarcadas = (casas) => casas.length > 0 && casas.every(r => seleccionNoCasa.has(r.id));
// Cuenta de calles de todo el registro: la misma calle en dos manzanas son dos
const callesDelRegistro = (g) => g.manzanas.reduce((n, m) => n + m.calles.length, 0);
const cuentaRegistroNoCasa = (g) => {
    const c = callesDelRegistro(g);
    return `${g.casas.length} ${g.casas.length === 1 ? 'dirección' : 'direcciones'} · ${g.manzanas.length} ${g.manzanas.length === 1 ? 'manzana' : 'manzanas'} · ${c} ${c === 1 ? 'calle' : 'calles'}`;
};

function pintarNoCasa() {
    const lista = noCasaFiltrados();
    const caja = document.getElementById('noCasaLista');
    if (hayFiltrosNoCasa()) {
        caja.innerHTML = lista.length ? lista.map(filaNoCasa).join('') : vacio(cache.nocasa.length, 'Todavía no has anotado direcciones.');
    } else {
        const grupos = registrosNoCasa();
        caja.innerHTML = grupos.length ? grupos.map(tarjetaRegistroNoCasa).join('') : vacio(false, 'Todavía no has anotado direcciones.');
    }
    pintarSeleccion(lista);
}

function tarjetaRegistroNoCasa(g, i) {
    const abierto = registrosAbiertos.has(g.clave);
    const terminado = g.casas.every(r => Number(r.terminado) === 1);
    return `<article class="nc-registro${abierto ? ' abierto' : ''}">
        <div class="nc-reg-cab">
            <input type="checkbox" class="srv-check" aria-label="Seleccionar todo el territorio" ${todasMarcadas(g.casas) ? 'checked' : ''} onchange="marcarRegistroNoCasa(${i}, this.checked)">
            <button type="button" class="nc-reg-abrir" aria-expanded="${abierto}" onclick="alternarRegistroNoCasa(${i})">
                <span class="nc-reg-datos">
                    <span class="srv-lugar">${esc(fechaCorta(g.fecha))}</span>
                    <span class="nc-reg-titulo">${esc(lugarRegistro(g))}</span>
                    <span class="srv-lugar">${cuentaRegistroNoCasa(g)}</span>
                </span>
                <span class="badge ${terminado ? 'badge-si' : 'badge-gray'}">${terminado ? 'Terminado' : 'En curso'}</span>
                <i class="fa-solid fa-chevron-${abierto ? 'up' : 'down'} nc-reg-flecha"></i>
            </button>
        </div>
        <div class="nc-reg-botones">
            ${conPermiso('servicio.no_en_casa', `<button type="button" class="btn-primary" onclick="continuarRegistroNoCasa(${i})"><i class="fa-solid fa-plus"></i> Seguir</button>`)}
            ${conPermiso('servicio.no_en_casa', `<button type="button" class="btn-cancel" onclick="terminarRegistroNoCasa(${i}, ${terminado ? 0 : 1})"><i class="fa-solid fa-${terminado ? 'rotate-left' : 'flag-checkered'}"></i> ${terminado ? 'Reabrir' : 'Terminado'}</button>`)}
        </div>
        ${abierto ? `<div class="nc-reg-casas">${g.manzanas.map((m, mi) => `
            <div class="nc-reg-manzana">
                <input type="checkbox" class="srv-check" aria-label="Seleccionar la manzana" ${todasMarcadas(m.casas) ? 'checked' : ''} onchange="marcarManzanaNoCasa(${i}, ${mi}, this.checked)">
                <span><i class="fa-solid fa-table-cells-large"></i> ${esc(textoManzana(m.manzana))}</span>
                <span class="nc-reg-cuenta">${m.casas.length}</span>
            </div>
            ${m.calles.map((c, ci) => `
                <div class="nc-reg-calle">
                    <input type="checkbox" class="srv-check" aria-label="Seleccionar la calle" ${todasMarcadas(c.casas) ? 'checked' : ''} onchange="marcarCalleNoCasa(${i}, ${mi}, ${ci}, this.checked)">
                    <span><i class="fa-solid fa-road"></i> ${esc(c.nombre || 'Sin calle')}</span>
                </div>
                ${c.casas.map(filaNoCasa).join('')}`).join('')}`).join('')}</div>` : ''}
    </article>`;
}

function alternarRegistroNoCasa(i) {
    const g = registrosNoCasa()[i];
    if (!g) return;
    if (registrosAbiertos.has(g.clave)) registrosAbiertos.delete(g.clave); else registrosAbiertos.add(g.clave);
    pintarNoCasa();
}

function continuarRegistroNoCasa(i) {
    const g = registrosNoCasa()[i];
    if (g) abrirPanelNoCasa(null, { fecha: g.fecha, territorio: g.territorio });
}

async function terminarRegistroNoCasa(i, terminado) {
    const g = registrosNoCasa()[i];
    if (!g) return;
    try {
        await enviarJson('/api/servicio/no-en-casa/terminar', 'POST', { fecha: g.fecha, territorio: g.territorio, terminado });
        await cargarNoCasa();
        Toast.fire({ icon: 'success', title: terminado ? 'Registro terminado' : 'Registro reabierto' });
    } catch (error) { avisarError(error); }
}

// Se puede marcar de golpe todo el territorio, una manzana entera o una calle
const marcarCasas = (casas, marcado) => { casas.forEach(r => { if (marcado) seleccionNoCasa.add(r.id); else seleccionNoCasa.delete(r.id); }); pintarNoCasa(); };

function marcarRegistroNoCasa(i, marcado) {
    const g = registrosNoCasa()[i];
    if (g) marcarCasas(g.casas, marcado);
}

function marcarManzanaNoCasa(i, mi, marcado) {
    const g = registrosNoCasa()[i];
    const m = g && g.manzanas[mi];
    if (m) marcarCasas(m.casas, marcado);
}

function marcarCalleNoCasa(i, mi, ci, marcado) {
    const g = registrosNoCasa()[i];
    const c = g && g.manzanas[mi] && g.manzanas[mi].calles[ci];
    if (c) marcarCasas(c.casas, marcado);
}

const filaNoCasa = (r) => `
        <article class="srv-item">
            <input type="checkbox" class="srv-check" aria-label="Seleccionar" ${seleccionNoCasa.has(r.id) ? 'checked' : ''} onchange="marcarNoCasa(${r.id}, this.checked)">
            <div class="srv-cuerpo">
                <div class="srv-lugar">${esc(fechaCorta(r.fecha))}${lugarNoCasa(r) ? ' · ' + esc(lugarNoCasa(r)) : ''}</div>
                <div class="srv-titulo">${esc(direccionNoCasa(r))}</div>
                ${r.numero_medidor ? `<div>Medidor: ${esc(r.numero_medidor)}</div>` : ''}
                ${r.descripcion ? `<div class="srv-nota">${esc(r.descripcion)}</div>` : ''}
                <div class="srv-enlaces">${enlaceMaps(r.ubicacion)}</div>
                <div class="srv-botones">${[1, 2, 3].map(n => conPermiso('servicio.no_en_casa',
                    `<button type="button" class="srv-chip ${r['visita' + n] ? 'hecha' : ''}" onclick="alternarVisita(${r.id}, ${n})">${n}ª visita${r['visita' + n] ? ` <b>${fechaCorta(r['visita' + n]).slice(0, 5)}</b>` : ''}</button>`)).join('')}</div>
            </div>
            ${botonesDe('nocasa', r.id)}
        </article>`;

// Solo cuenta lo seleccionado que se ve: nunca se comparte algo que el filtro está ocultando
const seleccionVisible = () => noCasaFiltrados().filter(r => seleccionNoCasa.has(r.id));

function pintarSeleccion(lista = noCasaFiltrados()) {
    const n = seleccionVisible().length;
    const direcciones = `${lista.length} ${lista.length === 1 ? 'dirección' : 'direcciones'}`;
    const grupos = hayFiltrosNoCasa() ? 0 : registrosNoCasa().length;
    document.getElementById('noCasaCuenta').textContent = n ? `${n} de ${lista.length} seleccionadas`
        : (grupos ? `${grupos} ${grupos === 1 ? 'registro' : 'registros'} · ${direcciones}` : direcciones);
    document.getElementById('noCasaTodos').checked = lista.length > 0 && n === lista.length;
    document.getElementById('noCasaCopiar').disabled = !n;
    document.getElementById('noCasaWhatsapp').disabled = !n;
}

function marcarNoCasa(id, marcado) { if (marcado) seleccionNoCasa.add(id); else seleccionNoCasa.delete(id); pintarNoCasa(); }
function marcarTodosNoCasa(marcado) { noCasaFiltrados().forEach(r => { if (marcado) seleccionNoCasa.add(r.id); else seleccionNoCasa.delete(r.id); }); pintarNoCasa(); }
function limpiarFiltrosNoCasa() { limpiarCampos('noCasaDesde', 'noCasaHasta', 'noCasaTerritorio', 'noCasaCalle'); pintarNoCasa(); }

// Lo que se dice de cada dirección, debajo de su nombre (igual que en la tarjeta)
const detallesNoCasa = (r) => [
    r.numero_medidor && `Medidor: ${r.numero_medidor}`,
    r.descripcion,
    [1, 2, 3].filter(n => r['visita' + n]).map(n => `${n}ª visita: ${fechaCorta(r['visita' + n])}`).join(' · '),
    r.ubicacion && `📍 ${r.ubicacion}`
].filter(Boolean);

// El mensaje copia lo que se está viendo: por registros, manzanas y calles, o la lista suelta cuando hay filtros
function textoNoCasa(registros) {
    const cuerpo = hayFiltrosNoCasa() ? listaSueltaNoCasa(registros) : porRegistrosNoCasa(registros);
    return '*No en casa*\n\n' + cuerpo;
}

const listaSueltaNoCasa = (registros) => registros.map((r, i) => [
    `*${i + 1}.* ${direccionNoCasa(r)}`,
    [fechaCorta(r.fecha), lugarNoCasa(r)].filter(Boolean).join(' · '),
    ...detallesNoCasa(r)
].filter(Boolean).join('\n')).join('\n\n');

// La cuenta y el estado son de lo que lleva el mensaje, no del registro entero: no se promete lo que no va.
// Aunque se elija una sola casa, el mensaje sale con su calle, su manzana y su territorio.
const porRegistrosNoCasa = (registros) => registrosNoCasa(registros).map(g => {
    const terminado = g.casas.every(r => Number(r.terminado) === 1);
    const cuerpo = g.manzanas.map(m => `🔳 *${textoManzana(m.manzana)}*\n` + m.calles.map(c =>
        `🛣️ *${c.nombre || 'Sin calle'}*\n` + c.casas.map(r => [`• ${direccionNoCasa(r)}`, ...detallesNoCasa(r).map(d => `   ${d}`)].join('\n')).join('\n')
    ).join('\n\n')).join('\n\n');
    return `*${fechaCorta(g.fecha)} · ${lugarRegistro(g)}*\n${cuentaRegistroNoCasa(g)} · ${terminado ? 'Terminado' : 'En curso'}\n\n${cuerpo}`;
}).join('\n\n');

async function copiarNoCasa() {
    const texto = textoNoCasa(seleccionVisible());
    try { await navigator.clipboard.writeText(texto); Toast.fire({ icon: 'success', title: 'Copiado' }); }
    catch (e) { Swal.fire({ title: 'Copia el texto', input: 'textarea', inputValue: texto }); }
}

function compartirNoCasa() {
    window.open('https://wa.me/?text=' + encodeURIComponent(textoNoCasa(seleccionVisible())), '_blank', 'noopener');
}

// Un toque marca la visita con la fecha de hoy; otro la quita
async function alternarVisita(id, n) {
    const r = cache.nocasa.find(x => x.id === id);
    if (!r) return;
    const campo = 'visita' + n;
    if (r[campo]) {
        const ok = await Swal.fire({ title: `¿Quitar la ${n}ª visita?`, icon: 'question', showCancelButton: true, confirmButtonText: 'Quitar', cancelButtonText: 'Cancelar' });
        if (!ok.isConfirmed) return;
    }
    try { await guardarRegistro('nocasa', id, { ...r, [campo]: r[campo] ? '' : hoyLocal() }); cargarNoCasa(); }
    catch (error) { avisarError(error); }
}

// La ubicación actual del celular, como enlace de Maps
function usarMiUbicacion(boton) {
    if (!navigator.geolocation) { Swal.fire('No disponible', 'Este equipo no puede dar la ubicación. Pega el enlace de Maps.', 'info'); return; }
    boton.disabled = true;
    navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
            boton.disabled = false;
            boton.form.elements.ubicacion.value = `https://maps.google.com/?q=${coords.latitude.toFixed(6)},${coords.longitude.toFixed(6)}`;
            Toast.fire({ icon: 'success', title: 'Ubicación agregada' });
        },
        () => { boton.disabled = false; Swal.fire('No se obtuvo la ubicación', 'Activa el GPS y permite el acceso, o pega el enlace de Maps.', 'info'); },
        { enableHighAccuracy: true, timeout: 15000 }
    );
}
