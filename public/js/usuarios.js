// Usuarios y borrado genérico
// (script clásico: comparte el ámbito global con el resto de archivos; el orden de carga está en dashboard.html)
// --- USUARIOS ---
async function editarUser(id) { const obj = cacheUsuarios.find(u => u.id == id); if (!obj) return; const f = document.getElementById('formUsuario'); document.getElementById('userId').value = obj.id; f.nombre.value = obj.nombre; f.correo.value = obj.correo; f.password.value = ''; await cargarPerfilesUsuario(); f.perfil_id.value = obj.perfil_id || ''; f.grupo.value = obj.alcance === 'GRUPO' ? obj.grupo : f.grupo.options[0]?.value; fijarGrupoVinculado(obj.publicador_grupo); f.telefono.value = soloDigitosTel(obj.telefono); document.getElementById('userPubId').value = obj.publicador_id || ''; buscadorUsuarioPub.fijar(obj.publicador_id ? { id: obj.publicador_id, nombre: obj.publicador_nombre || '' } : null); abrirModal('usuario', id); }
// Perfiles que puedo asignar; el grupo solo se pide a los perfiles que trabajan con un grupo
let perfilesAsignables = [];
async function cargarPerfilesUsuario() {
    const res = await fetch('/api/usuarios/perfiles');
    perfilesAsignables = res.ok ? await res.json() : [];
    document.getElementById('userPerfil').innerHTML = '<option value="">-- Seleccione --</option>' + perfilesAsignables.map(p => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('');
}
// Grupo del publicador vinculado: si lo tiene, manda sobre la elección manual
let grupoVinculado = null;
function alCambiarPerfilUsuario() {
    const p = perfilesAsignables.find(x => String(x.id) === document.getElementById('userPerfil').value);
    document.getElementById('userGrupoWrap').style.display = p && p.alcance === 'GRUPO' ? '' : 'none';
    const select = document.getElementById('formUsuario').grupo;
    const fijo = Number(grupoVinculado) > 0 && Number(grupoVinculado) !== 9;
    if (fijo) select.value = grupoVinculado;
    select.disabled = fijo;
    document.getElementById('userGrupoNota').style.display = fijo ? '' : 'none';
}
function fijarGrupoVinculado(grupo) { grupoVinculado = grupo || null; alCambiarPerfilUsuario(); }
async function restablecerPin(id) {
    const r = await Swal.fire({ title: '¿Borrar el PIN de este usuario?', text: 'La próxima vez que lo necesite, creará uno nuevo.', icon: 'question', showCancelButton: true, confirmButtonText: 'Borrar PIN', cancelButtonText: 'Cancelar' });
    if (!r.isConfirmed) return;
    const res = await fetch(`/api/usuarios/${id}/restablecer-pin`, { method: 'POST' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) { Swal.fire('No se pudo', json.msg || 'Error del servidor', 'error'); return; }
    Toast.fire({ icon: 'success', title: 'PIN borrado' });
    cargarTablaUsuarios();
}
// Publicador vinculado al usuario (una misma persona puede ser publicador, usuario y conductor)
const buscadorUsuarioPub = crearBuscadorPublicador(document.getElementById('userPubBuscar'), {
    onSeleccion: (p) => {
        document.getElementById('userPubId').value = p.id;
        const f = document.getElementById('formUsuario');
        if (!f.nombre.value.trim()) f.nombre.value = p.nombre;
        if (p.telefono) f.telefono.value = soloDigitosTel(p.telefono);
        fijarGrupoVinculado(p.grupo);
    },
    onLimpiar: () => { document.getElementById('userPubId').value = ''; fijarGrupoVinculado(null); },
    onInvalidar: () => { document.getElementById('userPubId').value = ''; fijarGrupoVinculado(null); }
});
function resetFormUser() { document.getElementById('formUsuario').reset(); document.getElementById('userId').value = ""; document.getElementById('userPubId').value = ""; buscadorUsuarioPub.limpiar(); grupoVinculado = null; cargarPerfilesUsuario().then(alCambiarPerfilUsuario); }
document.getElementById('formUsuario').addEventListener('submit', async (e) => { e.preventDefault(); const data = Object.fromEntries(new FormData(e.target)); const id = document.getElementById('userId').value; const method = id ? 'PUT' : 'POST'; const url = id ? `/api/usuarios/${id}` : '/api/usuarios'; const res = await fetch(url, { method: method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); const json = await res.json().catch(() => ({})); if (!res.ok || json.ok === false) { Swal.fire('Error', json.msg || 'No se pudo guardar el usuario', 'error'); return; } Toast.fire({ icon: 'success', title: id ? 'Actualizado' : 'Creado' }); cerrarModal(); resetFormUser(); cargarTablaUsuarios(); });
async function cargarTablaUsuarios() {
    if (!veModulo('usuarios')) return;
    const res = await fetch('/api/usuarios'); if (!res.ok) return;
    cacheUsuarios = await res.json();
    const tbody = document.getElementById('tablaUsuarios');
    tbody.innerHTML = cacheUsuarios.map(d => {
        const vinculo = d.publicador_nombre ? `<div style="font-size:0.74rem; color:var(--text-muted);"><i class="fa-solid fa-link" style="font-size:0.65rem;"></i> ${esc(d.publicador_nombre)}</div>` : '';
        const pin = d.tiene_pin
            ? `<span class="badge badge-si">Creado</span> ` + conPermiso('usuarios.editar', `<button class="btn-action" onclick="restablecerPin(${d.id})" title="Borrar PIN"><i class="fa-solid fa-rotate-left"></i></button>`)
            : '<span class="badge badge-gray">Sin PIN</span>';
        return `<tr><td>${esc(d.nombre)}${vinculo}</td><td>${esc(d.correo)}</td><td>${esc(d.telefono || '-')}</td><td>${esc(d.perfil || '-')}</td><td>${d.alcance === 'GRUPO' ? esc(nombreGrupo(d.grupo)) : (d.alcance === 'PROPIO' ? (d.publicador_grupo ? esc(nombreGrupo(d.publicador_grupo)) : '-') : 'Todos')}</td><td style="white-space:nowrap;">${pin}</td><td style="white-space:nowrap;">${conPermiso('usuarios.editar', `<button class="btn-action btn-edit" onclick="editarUser(${d.id})" title="Editar"><i class="fa-solid fa-pen-to-square"></i></button>`)} ${conPermiso('usuarios.eliminar', `<button class="btn-action btn-del" onclick="eliminar('usuarios', ${d.id})" title="Eliminar"><i class="fa-solid fa-trash-can"></i></button>`)}</td></tr>`;
    }).join('');
}
async function eliminar(entidad, id) { const result = await Swal.fire({ title: '¿Eliminar?', icon: 'warning', showCancelButton: true, confirmButtonColor: '#ef4444' }); if (result.isConfirmed) { const params = new URLSearchParams(); params.append('requester_group', session.grupo); params.append('anio_servicio', getAnio()); if (entidad === 'informes') { const inf = cacheInformes.find(i => i.id == id); if (inf) params.append('mes', inf.mes); } const res = await fetch(`/api/${entidad}/${id}?${params.toString()}`, { method: 'DELETE' }); const json = await res.json(); if (json.ok) { Toast.fire({ icon: 'success', title: 'Listo' }); if (entidad === 'informes') cargarTablaInformes(); if (entidad === 'publicadores') { invalidarBuscadorPublicadores(); cargarTablaPublicadores(); } if (entidad === 'usuarios') cargarTablaUsuarios(); if (entidad === 'reuniones') cargarTablaReuniones(); if (entidad === 'territorios') cargarVistaTerritorios(); if (entidad === 'conductores') cargarConductoresData(); if (entidad === 'turnos') cargarTurnosData(); if (entidad === 'territorios/bitacora') cargarVistaTerritorios(); } else { Swal.fire('Error', json.msg, 'error'); } } }

