// Perfiles y permisos (Configuración, solo Super Admin)
// (script clásico: comparte el ámbito global con el resto de archivos; el orden de carga está en dashboard.html)
let cachePerfiles = { perfiles: [], modulos: [], niveles: {} };

async function cargarPerfiles() {
    if (!yo.esSuper) return;
    const res = await fetch('/api/perfiles');
    if (!res.ok) return;
    cachePerfiles = await res.json();
    document.getElementById('tablaPerfiles').innerHTML = cachePerfiles.perfiles.map(p => `
        <tr>
            <td><strong>${esc(p.nombre)}</strong></td>
            <td>${({ GRUPO: 'Solo el grupo del usuario', PROPIO: 'Solo lo suyo' })[p.alcance] || 'Todos los grupos'}</td>
            <td>${p.usuarios}</td>
            <td style="white-space:nowrap;">${p.es_super ? '<span class="badge badge-gray">Control total</span>' : `
                <button class="btn-action btn-edit" onclick="editarPerfil(${p.id})" title="Editar permisos"><i class="fa-solid fa-pen-to-square"></i></button>
                <button class="btn-action" onclick="editarPerfil(${p.id}, true)" title="Crear una copia"><i class="fa-solid fa-copy"></i></button>
                <button class="btn-action btn-del" onclick="eliminarPerfil(${p.id})" title="Eliminar"><i class="fa-solid fa-trash-can"></i></button>`}</td>
        </tr>`).join('');
}

// Lista de niveles; "ver" no tiene "Solo ve" (verlo ya es solo ver)
function selectorNivel(clave, actual) {
    const opciones = Object.entries(cachePerfiles.niveles).filter(([n]) => !(clave.endsWith('.ver') && n === 'V'));
    return `<select data-permiso="${clave}" class="perm-select">${opciones.map(([n, nombre]) =>
        `<option value="${n}" ${n === actual ? 'selected' : ''}>${nombre}</option>`).join('')}</select>`;
}

function editarPerfil(id, copiar) {
    const base = cachePerfiles.perfiles.find(p => p.id === id);
    const perfil = base ? { ...base } : { nombre: '', alcance: 'TODOS', permisos: {} };
    if (copiar) { perfil.nombre = `${perfil.nombre} (copia)`; }
    const idGuardar = base && !copiar ? base.id : '';
    const editor = document.getElementById('editorPerfil');
    editor.innerHTML = `
        <h3><i class="fa-solid fa-sliders"></i> ${idGuardar ? 'Editar perfil' : 'Nuevo perfil'}</h3>
        <div class="form-grid">
            <div><label>Nombre del perfil</label><input id="perfilNombre" maxlength="60" value="${esc(perfil.nombre)}"></div>
            <div><label>Datos que alcanza</label>
                <select id="perfilAlcance">
                    <option value="TODOS">Todos los grupos</option>
                    <option value="GRUPO" ${perfil.alcance === 'GRUPO' ? 'selected' : ''}>Solo el grupo del usuario</option>
                    <option value="PROPIO" ${perfil.alcance === 'PROPIO' ? 'selected' : ''}>Solo lo suyo (Mi Servicio)</option>
                </select>
            </div>
        </div>
        <p class="perm-ayuda"><b>Directo</b>: lo hace sin PIN · <b>Con PIN</b>: pide el PIN · <b>Solo ve</b>: el botón aparece desactivado · <b>Oculto</b>: no aparece.</p>
        <div class="perm-lista">
            ${cachePerfiles.modulos.map(m => `
            <div class="perm-modulo" data-modulo="${m.clave}">
                <div class="perm-fila perm-cabecera"><span>${esc(m.nombre)}</span>${selectorNivel(`${m.clave}.ver`, perfil.permisos[`${m.clave}.ver`] || 'O')}</div>
                ${m.acciones.map(a => `<div class="perm-fila"><span>${esc(a.nombre)}</span>${selectorNivel(`${m.clave}.${a.clave}`, perfil.permisos[`${m.clave}.${a.clave}`] || 'O')}</div>`).join('')}
            </div>`).join('')}
        </div>
        <div style="display:flex; gap:10px; margin-top:16px;">
            <button type="button" class="btn-primary" onclick="guardarPerfil('${idGuardar}')"><i class="fa-solid fa-floppy-disk"></i> Guardar perfil</button>
            <button type="button" class="btn-cancel" onclick="cerrarEditorPerfil()">Cancelar</button>
        </div>`;
    // Con el módulo oculto, sus acciones no se pueden elegir
    editor.querySelectorAll('select[data-permiso$=".ver"]').forEach(sel => {
        const ajustar = () => sel.closest('.perm-modulo').querySelectorAll('select[data-permiso]:not([data-permiso$=".ver"])').forEach(s => { s.disabled = sel.value === 'O'; });
        sel.addEventListener('change', ajustar);
        ajustar();
    });
    // "Solo lo suyo" no puede abrir otros módulos: se esconden
    const alcance = editor.querySelector('#perfilAlcance');
    const porAlcance = () => editor.querySelectorAll('.perm-modulo').forEach(c => { c.style.display = alcance.value === 'PROPIO' && c.dataset.modulo !== 'servicio' ? 'none' : ''; });
    alcance.addEventListener('change', porAlcance);
    porAlcance();
    editor.style.display = '';
    editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function cerrarEditorPerfil() {
    const editor = document.getElementById('editorPerfil');
    editor.style.display = 'none';
    editor.innerHTML = '';
}

async function enviarPerfil(url, method, body, exito) {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) { Swal.fire('No se pudo', json.msg || 'Error del servidor', 'error'); return false; }
    Toast.fire({ icon: 'success', title: exito });
    await cargarPerfiles();
    return true;
}

async function guardarPerfil(id) {
    const permisos = {};
    document.querySelectorAll('#editorPerfil select[data-permiso]').forEach(s => { permisos[s.dataset.permiso] = s.value; });
    const body = { nombre: document.getElementById('perfilNombre').value, alcance: document.getElementById('perfilAlcance').value, permisos };
    if (await enviarPerfil(id ? `/api/perfiles/${id}` : '/api/perfiles', id ? 'PUT' : 'POST', body, 'Perfil guardado')) cerrarEditorPerfil();
}

async function eliminarPerfil(id) {
    const p = cachePerfiles.perfiles.find(x => x.id === id);
    const r = await Swal.fire({ title: `¿Eliminar el perfil ${p.nombre}?`, icon: 'warning', showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar' });
    if (r.isConfirmed) await enviarPerfil(`/api/perfiles/${id}`, 'DELETE', null, 'Perfil eliminado');
}
