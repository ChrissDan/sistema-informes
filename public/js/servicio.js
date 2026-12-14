// Mi Servicio: mi informe del mes y mis horas, revisitas, estudios y "no en casa" (privados: solo los ve quien los anota)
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
    // Lo anotado en Horas y en Estudios se propone; la persona lo revisa antes de enviar
    const horasSugeridas = Math.floor(miInforme.sugerido.minutos / 60), { cursos } = miInforme.sugerido;
    if (!informe && !cerrado) {
        if (cursos) f.cursos.value = cursos;
        if (horasSugeridas) { f.horas.value = horasSugeridas; f.predico.value = 'SI'; }
    }
    const partes = [conHoras && horasSugeridas && `${horasSugeridas} horas en Horas`, cursos && `${cursos} estudios activos`].filter(Boolean);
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
const FORMULARIO = { nocasa: 'formNoCasa', horas: 'formHoras', revisita: 'formRevisita', estudio: 'formEstudio' };
const RECARGAR = { nocasa: () => cargarNoCasa(), horas: () => cargarHoras(), revisita: () => cargarRevisitas(), estudio: () => cargarEstudios() };
const cache = { nocasa: [], horas: [], revisita: [], estudio: [] };
const rutaDe = (tipo, id) => `/api/servicio/${RUTA[tipo]}${id ? '/' + id : ''}`;
const guardarRegistro = (tipo, id, datos) => enviarJson(rutaDe(tipo, id), id ? 'PUT' : 'POST', datos);
const valorDe = (id) => document.getElementById(id).value;
const limpiarCampos = (...ids) => ids.forEach(id => { document.getElementById(id).value = ''; });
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
    abrirModal(tipo);
}

function editarRegistro(tipo, id) {
    const r = cache[tipo].find(x => x.id === id);
    if (!r) return;
    const f = document.getElementById(FORMULARIO[tipo]);
    f.reset();
    f.dataset.id = id;
    Object.keys(r).forEach(campo => { if (f.elements[campo]) f.elements[campo].value = r[campo] || ''; });
    if (tipo === 'horas') { f.elements.horas.value = Math.floor(r.minutos / 60); f.elements.mins.value = r.minutos % 60; }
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
    if (tipo === 'horas') datos.minutos = Number(datos.horas || 0) * 60 + Number(datos.mins || 0);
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
    try { metaHoras = (await pedirJson('/api/servicio/meta')).meta; } catch (e) { metaHoras = 0; }
    pintarHoras();
}

function pintarHoras() {
    const mes = valorDe('horasMes');
    const lista = cache.horas.filter(r => !mes || r.fecha.startsWith(mes));
    const total = lista.reduce((suma, r) => suma + r.minutos, 0);
    const falta = metaHoras * 60 - total;
    document.getElementById('horasTotal').innerHTML = `<strong>${duracion(total)}</strong> en el mes` +
        (metaHoras ? ` · meta ${metaHoras} h · ${falta > 0 ? 'faltan ' + duracion(falta) : 'cumplida'}` : '');
    document.getElementById('horasLista').innerHTML = lista.length ? lista.map(r => `
        <article class="srv-item">
            <div class="srv-cuerpo"><div class="srv-lugar">${esc(fechaCorta(r.fecha))}</div>
                <div class="srv-titulo">${duracion(r.minutos)}</div>
                ${r.nota ? `<div class="srv-nota">${esc(r.nota)}</div>` : ''}</div>
            ${botonesDe('horas', r.id)}
        </article>`).join('') : vacio(false, 'No has anotado tiempo en este mes.');
}

// --- REVISITAS Y ESTUDIOS (una pantalla con dos pestañas) ---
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
                <div class="srv-botones">${conPermiso('servicio.estudios', `<button type="button" class="srv-chip" onclick="convertirEnEstudio(${r.id})"><i class="fa-solid fa-book-open"></i> Convertir en estudio</button>`)}</div>
            </div>
            ${botonesDe('revisita', r.id)}
        </article>`).join('') : vacio(cache.revisita.length, 'Todavía no has anotado revisitas.');
}
const limpiarFiltrosRevisitas = () => { limpiarCampos('revNombre', 'revCalle', 'revDesde', 'revHasta'); pintarRevisitas(); };

async function convertirEnEstudio(id) {
    const ok = await Swal.fire({ title: '¿Pasar a Estudios?', text: 'Deja de estar en Revisitas; lo conversado queda como primera sesión.', icon: 'question', showCancelButton: true, confirmButtonText: 'Convertir', cancelButtonText: 'Cancelar' });
    if (!ok.isConfirmed) return;
    try { await pedirJson(`${rutaDe('revisita', id)}/estudio`, { method: 'POST' }); Toast.fire({ icon: 'success', title: 'Ahora está en Estudios' }); mostrarPestanaPersonas('estudio'); }
    catch (error) { avisarError(error); }
}

// --- ESTUDIOS ---
async function cargarEstudios() { if (await cargarLista('estudio')) pintarEstudios(); }

function pintarEstudios() {
    const nombre = valorDe('estNombre'), estado = valorDe('estEstado');
    const lista = cache.estudio.filter(r => contiene(r.nombre, nombre) && (!estado || r.estado === estado));
    const activos = cache.estudio.filter(r => r.estado === 'ACTIVO').length;
    document.getElementById('estudiosTotal').textContent = `${activos} ${activos === 1 ? 'estudio activo' : 'estudios activos'}`;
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
        </article>`).join('') : vacio(cache.estudio.length, 'Todavía no has anotado estudios.');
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
const seleccionNoCasa = new Set();

async function cargarNoCasa() {
    if (!await cargarLista('nocasa')) return;
    let territorios = [];
    try { territorios = await pedirJson('/api/servicio/territorios'); } catch (e) { avisarError(e); }
    const numeros = [...new Set([...territorios.map(t => String(t.numero)), ...cache.nocasa.map(r => r.territorio).filter(Boolean)])];
    const opciones = numeros.map(n => `<option value="${esc(n)}">Territorio ${esc(n)}</option>`).join('');
    for (const [id, primera] of [['noCasaTerritorio', '(Todos)'], ['noCasaFormTerritorio', '(Sin territorio)']]) {
        const select = document.getElementById(id), actual = select.value;
        select.innerHTML = `<option value="">${primera}</option>${opciones}`;
        select.value = actual;
    }
    [...seleccionNoCasa].forEach(id => { if (!cache.nocasa.some(r => r.id === id)) seleccionNoCasa.delete(id); });
    pintarNoCasa();
}

function noCasaFiltrados() {
    const desde = valorDe('noCasaDesde'), hasta = valorDe('noCasaHasta'), territorio = valorDe('noCasaTerritorio'), calle = valorDe('noCasaCalle');
    return cache.nocasa.filter(r => (!desde || r.fecha >= desde) && (!hasta || r.fecha <= hasta) &&
        (!territorio || r.territorio === territorio) && contiene(r.calle, calle));
}

const direccionNoCasa = (r) => [r.calle, r.numero_casa && `N° ${r.numero_casa}`].filter(Boolean).join(' ') || 'Sin dirección';
const lugarNoCasa = (r) => [r.territorio && `Territorio ${r.territorio}`, r.manzana && `Manzana ${r.manzana}`].filter(Boolean).join(' · ');

function pintarNoCasa() {
    const lista = noCasaFiltrados();
    document.getElementById('noCasaLista').innerHTML = lista.length ? lista.map(r => `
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
        </article>`).join('')
        : vacio(cache.nocasa.length, 'Todavía no has anotado direcciones.');
    pintarSeleccion(lista);
}

// Solo cuenta lo seleccionado que se ve: nunca se comparte algo que el filtro está ocultando
const seleccionVisible = () => noCasaFiltrados().filter(r => seleccionNoCasa.has(r.id));

function pintarSeleccion(lista = noCasaFiltrados()) {
    const n = seleccionVisible().length;
    document.getElementById('noCasaCuenta').textContent = n ? `${n} de ${lista.length} seleccionados` : `${lista.length} registros`;
    document.getElementById('noCasaTodos').checked = lista.length > 0 && n === lista.length;
    document.getElementById('noCasaCopiar').disabled = !n;
    document.getElementById('noCasaWhatsapp').disabled = !n;
}

function marcarNoCasa(id, marcado) { if (marcado) seleccionNoCasa.add(id); else seleccionNoCasa.delete(id); pintarSeleccion(); }
function marcarTodosNoCasa(marcado) { noCasaFiltrados().forEach(r => { if (marcado) seleccionNoCasa.add(r.id); else seleccionNoCasa.delete(r.id); }); pintarNoCasa(); }
function limpiarFiltrosNoCasa() { limpiarCampos('noCasaDesde', 'noCasaHasta', 'noCasaTerritorio', 'noCasaCalle'); pintarNoCasa(); }

function textoNoCasa(registros) {
    return '*No en casa*\n\n' + registros.map((r, i) => [
        `*${i + 1}.* ${direccionNoCasa(r)}`,
        [fechaCorta(r.fecha), lugarNoCasa(r)].filter(Boolean).join(' · '),
        r.numero_medidor && `Medidor: ${r.numero_medidor}`,
        r.descripcion,
        [1, 2, 3].filter(n => r['visita' + n]).map(n => `${n}ª visita: ${fechaCorta(r['visita' + n])}`).join(' · '),
        r.ubicacion && `📍 ${r.ubicacion}`
    ].filter(Boolean).join('\n')).join('\n\n');
}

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
