// Grupos configurables: llena todas las listas de grupos y administra la pantalla de Configuración.
let cacheGrupos = [];

// Listas del panel que muestran grupos. "filtro" = sirve para buscar (incluye los inactivos)
const SELECTS_GRUPO = [
    { sel: '#infFiltroGrupo' }, { sel: '#pubFiltroGrupo' }, { sel: '#formReporte select[name="grupo"]' },
    { sel: '#infGrupoSelect', soloActivos: true }, { sel: '#progGrupo', soloActivos: true },
    { sel: '#pubGrupoSelect' }, { sel: '#formUsuario select[name="grupo"]', soloActivos: true }
];

function nombreGrupo(numero) {
    const g = cacheGrupos.find(x => String(x.numero) === String(numero));
    return g ? g.nombre : `Grupo ${numero}`;
}

function llenarSelectGrupos(select, soloActivos) {
    const elegido = select.value;
    // se conservan las opciones que no son grupos: "Todos", "Super Administrador" (0) y "Supervisor" (9)
    const esGrupo = (o) => /^\d+$/.test(o.value) && o.value !== '0' && o.value !== '9';
    [...select.options].filter(esGrupo).forEach(o => o.remove());
    const referencia = [...select.options].find(o => o.value === '0' || o.value === '9') || null;
    cacheGrupos.filter(g => !soloActivos || g.activo || String(g.numero) === elegido).forEach(g => {
        const op = document.createElement('option');
        op.value = String(g.numero);
        op.textContent = g.activo ? g.nombre : `${g.nombre} (inactivo)`;
        select.insertBefore(op, referencia);
    });
    if ([...select.options].some(o => o.value === elegido)) select.value = elegido;
}

function aplicarGrupos() {
    SELECTS_GRUPO.forEach(({ sel, soloActivos }) => {
        const el = document.querySelector(sel);
        if (el) llenarSelectGrupos(el, soloActivos);
    });
    if (!isGlobal) document.getElementById('sidebarTitle').textContent = nombreGrupo(session.grupo).toUpperCase();
}

async function cargarGrupos() {
    try {
        const res = await fetch('/api/grupos');
        const data = await res.json();
        if (!res.ok || !Array.isArray(data) || data.length === 0) return;   // se quedan las listas por defecto
        cacheGrupos = data;
        aplicarGrupos();
        dibujarTablaGrupos();
    } catch (e) { console.error(e); }
}

function dibujarTablaGrupos() {
    const tbody = document.getElementById('tablaGrupos');
    if (!tbody) return;
    tbody.innerHTML = cacheGrupos.map(g => `
        <tr class="${g.activo ? '' : 'row-inactivo'}">
            <td>${g.numero}</td>
            <td><strong>${esc(g.nombre)}</strong></td>
            <td>${g.publicadores}</td>
            <td>${g.usuarios}</td>
            <td>${g.activo ? '<span class="badge badge-si">ACTIVO</span>' : '<span class="badge badge-gray">INACTIVO</span>'}</td>
            <td style="white-space:nowrap;">
                <button class="btn-action btn-edit" onclick="renombrarGrupo(${g.numero})" title="Cambiar nombre"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="btn-action" onclick="alternarGrupo(${g.numero})" title="${g.activo ? 'Desactivar' : 'Activar'}"><i class="fa-solid fa-${g.activo ? 'ban' : 'circle-check'}"></i></button>
                <button class="btn-action btn-del" onclick="eliminarGrupo(${g.numero})" title="Eliminar"><i class="fa-solid fa-trash-can"></i></button>
            </td>
        </tr>`).join('');
}

async function enviarGrupo(url, method, body, exito) {
    try {
        const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok) { Swal.fire('No se pudo', json.msg || 'Error del servidor', 'error'); return; }
        Toast.fire({ icon: 'success', title: exito });
        await cargarGrupos();
    } catch (e) { Swal.fire('Error', 'No se pudo conectar con el servidor.', 'error'); }
}

async function pedirNombreGrupo(titulo, valor) {
    const r = await Swal.fire({
        title: titulo, input: 'text', inputValue: valor, inputAttributes: { maxlength: 40 },
        showCancelButton: true, confirmButtonText: 'Guardar', cancelButtonText: 'Cancelar',
        inputValidator: (v) => (v.trim() ? undefined : 'Escribe un nombre')
    });
    return r.isConfirmed ? r.value.trim() : null;
}

async function crearGrupo() {
    const nombre = await pedirNombreGrupo('Nuevo grupo', '');
    if (nombre) await enviarGrupo('/api/grupos', 'POST', { nombre }, 'Grupo creado');
}

async function renombrarGrupo(numero) {
    const nombre = await pedirNombreGrupo('Nombre del grupo', nombreGrupo(numero));
    if (nombre) await enviarGrupo(`/api/grupos/${numero}`, 'PUT', { nombre }, 'Grupo actualizado');
}

async function alternarGrupo(numero) {
    const g = cacheGrupos.find(x => x.numero === numero);
    if (g) await enviarGrupo(`/api/grupos/${numero}`, 'PUT', { activo: !g.activo }, g.activo ? 'Grupo desactivado' : 'Grupo activado');
}

async function eliminarGrupo(numero) {
    const r = await Swal.fire({ title: `¿Eliminar ${nombreGrupo(numero)}?`, icon: 'warning', showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar' });
    if (r.isConfirmed) await enviarGrupo(`/api/grupos/${numero}`, 'DELETE', null, 'Grupo eliminado');
}

cargarGrupos();
