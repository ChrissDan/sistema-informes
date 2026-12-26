// Publicadores: directorio, alta/edición y estado
// (script clásico: comparte el ámbito global con el resto de archivos; el orden de carga está en dashboard.html)
// --- PUBLICADORES ---
// Marcas junto al nombre: conductor, usuario del sistema y teléfono
function vinculosPub(d) {
    let h = '';
    if (Number(d.es_conductor)) h += ' <i class="fa-solid fa-user-tie" style="color:#0f766e;" title="Puede ser conductor del programa"></i>';
    if (Number(d.es_usuario)) h += ' <i class="fa-solid fa-user-shield" style="color:#2563eb;" title="Tiene usuario en el sistema"></i>';
    if (d.telefono) h += `<div style="font-size:0.74rem; color:var(--text-muted); font-weight:400;"><i class="fa-solid fa-phone" style="font-size:0.65rem;"></i> ${esc(d.telefono)}</div>`;
    return h;
}
async function cargarTablaPublicadores() {
    let grp = isGlobal ? 0 : session.grupo; const fGrupo = document.getElementById('pubFiltroGrupo') ? document.getElementById('pubFiltroGrupo').value : null; const idsNombre = await buscadorPublicadores.idsParaBuscar(); const fPriv3 = document.getElementById('pubFiltroPriv3').value;
    if (isGlobal && fGrupo) grp = fGrupo;
    const params = new URLSearchParams({ grupo: grp }); if (idsNombre) params.append('publicador_ids', idsNombre.join(',') || '0'); if (fPriv3) params.append('priv3', fPriv3);
    const res = await fetch(`/api/publicadores?${params.toString()}`); cachePublicadores = await res.json(); const tbody = document.getElementById('tablaPublicadores'); tbody.innerHTML = '';
    let stats = { total: 0, reg: 0, esp: 0, aux: 0, pub: 0, groups: {} }; for (let i = 1; i <= 8; i++) stats.groups[i] = 0;
    if (cachePublicadores.length === 0) { tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:20px; color:#94a3b8;">No se encontraron resultados.</td></tr>`; return; }
    cachePublicadores.forEach(d => {
        if (d.activo) { stats.total++; const p = (d.priv3 || '').toUpperCase(); if (p === 'REG' || p === 'MISIONERO') stats.reg++; else if (p.includes('ESP')) stats.esp++; else if (p.includes('AUX')) stats.aux++; else if (p.includes('PUB') || p.includes('PNB')) stats.pub++; if (stats.groups[d.grupo] !== undefined) stats.groups[d.grupo]++; }
        const rowClass = d.activo ? '' : 'row-inactivo';
        const switchHtml = permitido('publicadores.editar') ? conPermiso('publicadores.editar', `<div class="switch-container"><label class="switch"><input type="checkbox" ${d.activo ? 'checked' : ''} onchange="toggleEstado(${d.id}, this.checked, this)"><span class="slider round"></span></label></div>`) : `<span class="${d.activo ? 'badge badge-si' : 'badge badge-no'}">${d.activo ? 'ACTIVO' : 'INACTIVO'}</span>`;
        const deleteBtn = conPermiso('publicadores.eliminar', `<button class="btn-action btn-del" onclick="eliminar('publicadores', ${d.id})" title="Eliminar"><i class="fa-solid fa-trash-can"></i></button>`); const editBtn = conPermiso('publicadores.editar', `<button class="btn-action btn-edit" onclick="editarPub(${d.id})" title="Editar"><i class="fa-solid fa-pen-to-square"></i></button>`);
        const infoBadge = d.informo_mes === 'SI' ? '<span class="badge badge-si"><i class="fa-solid fa-check"></i> SÍ</span>' : '<span class="badge badge-no"><i class="fa-solid fa-xmark"></i> NO</span>';
        let fechaTxt = '-'; if (d.fecha_ingreso) { const dateObj = new Date(d.fecha_ingreso); const userTimezoneOffset = dateObj.getTimezoneOffset() * 60000; fechaTxt = new Date(dateObj.getTime() + userTimezoneOffset).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' }); }
        tbody.innerHTML += `<tr class="${rowClass}"><td><b>${d.grupo}</b></td><td style="font-weight:500">${esc(d.nombre)}${vinculosPub(d)}</td><td>${esc(d.priv1 || '-')}</td><td>${esc(d.priv2 || '-')}</td><td><span class="badge badge-gray">${esc(d.priv3)}</span></td><td>${infoBadge}</td><td style="font-size:0.85rem; max-width:150px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(d.comentario || '')}</td><td class="global-view" style="font-size:0.85em;">${fechaTxt}</td><td class="col-estado-pub">${switchHtml}</td><td>${editBtn} ${deleteBtn}</td></tr>`;
    });
    document.getElementById('pub-stat-total').textContent = stats.total; document.getElementById('pub-stat-reg').textContent = stats.reg; document.getElementById('pub-stat-esp').textContent = stats.esp; document.getElementById('pub-stat-aux').textContent = stats.aux; document.getElementById('pub-stat-pub').textContent = stats.pub;
    const groupContainer = document.getElementById('pub-groups-container'); groupContainer.innerHTML = '';
    Object.keys(stats.groups).forEach(gId => { groupContainer.innerHTML += `<div class="group-stat-card"><div class="g-label">G ${gId}</div><div class="g-value">${stats.groups[gId]}</div></div>`; });
    aplicarPermisos();
    if (isGlobal) { document.querySelectorAll('.global-view').forEach(e => e.style.display = 'table-cell'); }
}
async function toggleEstado(id, nuevoEstado, checkbox) { const accionTexto = nuevoEstado ? 'activar' : 'desactivar'; const result = await Swal.fire({ title: `¿${accionTexto} publicador?`, icon: 'warning', showCancelButton: true, confirmButtonText: 'Sí' }); if (result.isConfirmed) { try { const res = await fetch(`/api/publicadores/${id}/estado`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ activo: nuevoEstado, requester_group: session.grupo }) }); const json = await res.json(); if (json.ok) { Toast.fire({ icon: 'success', title: `Listo` }); invalidarBuscadorPublicadores(); cargarTablaPublicadores(); } else { Swal.fire('Error', json.msg, 'error'); checkbox.checked = !nuevoEstado; } } catch (e) { checkbox.checked = !nuevoEstado; } } else { checkbox.checked = !nuevoEstado; } }

// --- DATOS DE CONTACTO: OCULTOS HASTA QUE SE PIDEN ---
// Los campos están en el formulario pero apagados por CSS; el botón enciende la clase del formulario.
// Los familiares van en filas: cada una tiene nombre, parentesco y celular
// Al escribir un familiar se sugieren los publicadores, por si es uno de ellos:
// asi su nombre queda escrito igual que en el sistema. Se puede escribir otro.
let nombresParaFamiliar = null;
async function cargarNombresFamiliar() {
    if (!nombresParaFamiliar) {
        try {
            const res = await fetch(`/api/publicadores?grupo=${isGlobal ? 0 : session.grupo}`);
            const datos = await res.json();
            nombresParaFamiliar = (Array.isArray(datos) ? datos : []).filter(p => p && p.nombre).map(p => ({ id: p.id, nombre: p.nombre }));
            nombresParaFamiliar.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
        } catch (e) { nombresParaFamiliar = []; }
    }
    pintarSugerenciasFamiliar();
    return nombresParaFamiliar;
}
// Se deja fuera al propio publicador: nadie es familiar de contacto de si mismo
function pintarSugerenciasFamiliar() {
    const lista = document.getElementById('listaFamiliares');
    if (!lista || !nombresParaFamiliar) return;
    const propio = (document.getElementById('pubId') || {}).value;
    lista.innerHTML = nombresParaFamiliar.filter(p => String(p.id) !== String(propio))
        .map(p => `<option value="${esc(p.nombre)}"></option>`).join('');
}

function filaContactoHTML(c) {
    const v = (t) => esc(t || '');
    return `<div class="pub-contacto-fila">
        <input class="c-nombre" maxlength="150" autocomplete="off" list="listaFamiliares" placeholder="Escribe o elige un publicador" value="${v(c && c.nombre)}">
        <input class="c-parentesco" maxlength="40" autocomplete="off" list="listaParentescos" placeholder="Parentesco" value="${v(c && c.parentesco)}">
        <input class="c-telefono" maxlength="30" autocomplete="off" placeholder="Celular" value="${v(c && c.telefono)}">
        <button type="button" class="btn-action btn-del pub-contacto-quitar" onclick="quitarFilaContacto(this)" title="Quitar este familiar"><i class="fa-solid fa-trash-can"></i></button>
    </div>`;
}
function pintarContactos(lista) {
    const caja = document.getElementById('pubContactosLista');
    if (!caja) return;
    caja.innerHTML = (lista && lista.length) ? lista.map(filaContactoHTML).join('')
        : '<div class="pub-contacto-vacia">Todavía no hay ningún familiar anotado.</div>';
    contactoSoloLectura();
    cargarNombresFamiliar();
}
function agregarFilaContacto() {
    const caja = document.getElementById('pubContactosLista');
    if (!caja) return;
    const vacia = caja.querySelector('.pub-contacto-vacia');
    if (vacia) vacia.remove();
    caja.insertAdjacentHTML('beforeend', filaContactoHTML(null));
    contactoSoloLectura();
    const ultima = caja.lastElementChild.querySelector('.c-nombre');
    if (ultima) ultima.focus();
}
function quitarFilaContacto(boton) {
    const caja = document.getElementById('pubContactosLista');
    boton.closest('.pub-contacto-fila').remove();
    if (caja && !caja.querySelector('.pub-contacto-fila')) pintarContactos([]);
    avisarContactoPub(leerFormularioPub());
}
// Lo que hay escrito ahora mismo en las filas (se descartan las que no tienen nombre ni celular)
function leerContactos() {
    return [...document.querySelectorAll('#pubContactosLista .pub-contacto-fila')].map(f => ({
        nombre: f.querySelector('.c-nombre').value.trim(),
        parentesco: f.querySelector('.c-parentesco').value.trim(),
        telefono: f.querySelector('.c-telefono').value.trim()
    })).filter(c => c.nombre || c.telefono);
}
const leerFormularioPub = () => ({ direccion: (document.querySelector('#formPublicador [name="direccion"]') || {}).value || '', contactos: leerContactos() });

// "Solo ve" muestra los datos pero no deja cambiarlos; el servidor tampoco los acepta
function contactoSoloLectura() {
    const soloVe = nivel('publicadores.contacto') === 'V';
    const dir = document.querySelector('#formPublicador [name="direccion"]');
    if (dir) { dir.readOnly = soloVe; dir.title = soloVe ? 'Tu perfil solo permite ver estos datos' : ''; }
    document.querySelectorAll('#pubContactosLista input').forEach(el => { el.readOnly = soloVe; });
    document.querySelectorAll('#pubContactosLista .pub-contacto-quitar, .pub-contacto-add').forEach(b => { b.disabled = soloVe; });
}

function alternarContactoPub(abrir) {
    const f = document.getElementById('formPublicador');
    const boton = document.getElementById('btnContactoPub');
    if (!f || !boton) return;
    const abierto = abrir === undefined ? !f.classList.contains('contacto-abierto') : !!abrir;
    f.classList.toggle('contacto-abierto', abierto);
    boton.classList.toggle('abierto', abierto);
    boton.setAttribute('aria-expanded', abierto ? 'true' : 'false');
    boton.querySelector('span').innerHTML = abierto
        ? '<i class="fa-solid fa-eye-slash"></i> Ocultar información de contacto'
        : '<i class="fa-solid fa-eye"></i> Ver información de contacto';
    // Al abrirla desde el botón, se acerca la vista a los campos recién mostrados
    if (abierto && abrir === undefined) {
        const primero = f.querySelector('.pub-contacto input');
        if (primero && primero.scrollIntoView) primero.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
}

// Aviso junto al título: así se sabe que hay datos guardados sin tener que abrir la sección
function avisarContactoPub(pub) {
    const aviso = document.getElementById('pubContactoAviso');
    if (!aviso) return;
    const n = (pub && pub.contactos ? pub.contactos.length : 0);
    const hay = String((pub && pub.direccion) || '').trim() || n;
    aviso.textContent = !hay ? '' : (n ? `${n} familiar${n === 1 ? '' : 'es'}` : 'con dirección');
}

function editarPub(id) { 
    if (!permitido('publicadores.editar')) return; 
    const obj = cachePublicadores.find(p => p.id == id); 
    if (!obj) return; 
    
    const f = document.getElementById('formPublicador'); 
    document.getElementById('pubId').value = obj.id; 
    document.getElementById('pubGrupoSelect').value = obj.grupo; 
    f.nombre.value = obj.nombre; 
    
    // --- NUEVOS CAMPOS S-21 ---
    if (obj.fecha_nacimiento) {
        f.fecha_nacimiento.value = obj.fecha_nacimiento.split('T')[0];
    } else {
        f.fecha_nacimiento.value = "";
    }
    
    if (obj.fecha_bautismo) {
        f.fecha_bautismo.value = obj.fecha_bautismo.split('T')[0];
    } else {
        f.fecha_bautismo.value = "";
    }
    
    f.sexo.value = obj.sexo || 'Hombre';
    f.esperanza.value = obj.esperanza || 'Otras ovejas';
    f.telefono.value = soloDigitosTel(obj.telefono);
    document.getElementById('pubEsConductor').checked = Boolean(Number(obj.es_conductor));

    // --- LÓGICA PARA CHECKBOXES MÚLTIPLES S-21 ---
    // 1. Limpiamos todas las casillas primero
    document.querySelectorAll('input[name="privilegio_s21"]').forEach(cb => cb.checked = false);
    
    // 2. Marcamos las que correspondan según la base de datos
    if (obj.privilegio_s21) {
        const privs = obj.privilegio_s21.split(','); // Convertimos el texto en un arreglo
        privs.forEach(p => {
            const checkbox = document.querySelector(`input[name="privilegio_s21"][value="${p}"]`);
            if (checkbox) checkbox.checked = true;
        });
    }
    // ---------------------------------------------
    // --------------------------

    if (f.direccion) f.direccion.value = obj.direccion || '';
    pintarContactos(obj.contactos || []);
    avisarContactoPub(obj);
    alternarContactoPub(false);

    f.priv1.value = obj.priv1 || ''; 
    f.priv2.value = obj.priv2 || ''; 
    f.priv3.value = obj.priv3 || ''; 
    f.comentario.value = obj.comentario || ''; 
    
    if (obj.fecha_ingreso) { 
        const dateObj = new Date(obj.fecha_ingreso); 
        f.fecha_ingreso.value = dateObj.toISOString().split('T')[0]; 
    } else { 
        f.fecha_ingreso.value = ""; 
    } 
    
    abrirModal('publicador', id); 
}

function resetFormPub() {
    document.getElementById('formPublicador').reset();
    document.getElementById('pubId').value = "";
    pintarContactos([]);
    avisarContactoPub(null);
    alternarContactoPub(false);
}

document.getElementById('formPublicador').addEventListener('submit', async (e) => { 
    e.preventDefault(); 
    const data = Object.fromEntries(new FormData(e.target)); 
    
    // >>> NUEVO: Atrapar múltiples checkboxes y unirlos por comas <<<
    const checkboxes = e.target.querySelectorAll('input[name="privilegio_s21"]:checked');
    data.privilegio_s21 = Array.from(checkboxes).map(cb => cb.value).join(',');
    // >>> FIN NUEVO <<<

    const id = document.getElementById('pubId').value; 
    const method = id ? 'PUT' : 'POST'; 
    const url = id ? `/api/publicadores/${id}` : '/api/publicadores'; 
    data.grupo = isGlobal ? document.getElementById('pubGrupoSelect').value : session.grupo; 
    data.requester_group = session.grupo; 
    data.es_conductor = document.getElementById('pubEsConductor').checked; 
    data.contactos = leerContactos(); 
    
    const res = await fetch(url, { 
        method: method, 
        headers: { 'Content-Type': 'application/json' }, 
        body: JSON.stringify(data) 
    }); 
    const json = await res.json(); 
    
    if (json.ok) { 
        Toast.fire({ icon: 'success', title: 'Listo' }); 
        cerrarModal(); 
        resetFormPub(); 
        invalidarBuscadorPublicadores(); 
        cargarTablaPublicadores(); 
    } else { 
        Swal.fire('Error', json.msg, 'error'); 
    } 
});

