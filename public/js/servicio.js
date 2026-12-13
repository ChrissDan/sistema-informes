// Mi Servicio: mi informe del mes y mis "no en casa" (solo los ve quien los anota)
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

// --- NO EN CASA ---
let cacheNoCasa = [];
const seleccionNoCasa = new Set();

async function cargarNoCasa() {
    try {
        const [registros, territorios] = await Promise.all([pedirJson('/api/servicio/no-en-casa'), pedirJson('/api/servicio/territorios')]);
        cacheNoCasa = registros;
        const numeros = [...new Set([...territorios.map(t => String(t.numero)), ...registros.map(r => r.territorio).filter(Boolean)])];
        const opciones = numeros.map(n => `<option value="${esc(n)}">Territorio ${esc(n)}</option>`).join('');
        for (const [id, primera] of [['noCasaTerritorio', '(Todos)'], ['noCasaFormTerritorio', '(Sin territorio)']]) {
            const select = document.getElementById(id), actual = select.value;
            select.innerHTML = `<option value="">${primera}</option>${opciones}`;
            select.value = actual;
        }
    } catch (e) { avisarError(e); return; }
    [...seleccionNoCasa].forEach(id => { if (!cacheNoCasa.some(r => r.id === id)) seleccionNoCasa.delete(id); });
    pintarNoCasa();
}

function noCasaFiltrados() {
    const valor = (id) => document.getElementById(id).value;
    const desde = valor('noCasaDesde'), hasta = valor('noCasaHasta'), territorio = valor('noCasaTerritorio');
    const calle = normalizarTexto(valor('noCasaCalle'));
    return cacheNoCasa.filter(r => (!desde || r.fecha >= desde) && (!hasta || r.fecha <= hasta) &&
        (!territorio || r.territorio === territorio) && (!calle || normalizarTexto(r.calle).includes(calle)));
}

const direccionNoCasa = (r) => [r.calle, r.numero_casa && `N° ${r.numero_casa}`].filter(Boolean).join(' ') || 'Sin dirección';
const lugarNoCasa = (r) => [r.territorio && `Territorio ${r.territorio}`, r.manzana && `Manzana ${r.manzana}`].filter(Boolean).join(' · ');

function pintarNoCasa() {
    const lista = noCasaFiltrados();
    document.getElementById('noCasaLista').innerHTML = lista.length ? lista.map(r => `
        <article class="nocasa-item">
            <input type="checkbox" class="nocasa-check" aria-label="Seleccionar" ${seleccionNoCasa.has(r.id) ? 'checked' : ''} onchange="marcarNoCasa(${r.id}, this.checked)">
            <div class="nocasa-cuerpo">
                <div class="nocasa-lugar">${esc(fechaCorta(r.fecha))}${lugarNoCasa(r) ? ' · ' + esc(lugarNoCasa(r)) : ''}</div>
                <div class="nocasa-direccion">${esc(direccionNoCasa(r))}</div>
                ${r.numero_medidor ? `<div>Medidor: ${esc(r.numero_medidor)}</div>` : ''}
                ${r.descripcion ? `<div class="nocasa-nota">${esc(r.descripcion)}</div>` : ''}
                ${r.ubicacion ? `<a href="${esc(r.ubicacion)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-location-dot"></i> Ver en Maps</a>` : ''}
                <div class="nocasa-visitas">${[1, 2, 3].map(n => conPermiso('servicio.no_en_casa',
                    `<button type="button" class="nocasa-visita ${r['visita' + n] ? 'hecha' : ''}" onclick="alternarVisita(${r.id}, ${n})">${n}ª visita${r['visita' + n] ? ` <b>${fechaCorta(r['visita' + n]).slice(0, 5)}</b>` : ''}</button>`)).join('')}</div>
            </div>
            <div class="nocasa-acciones">
                ${conPermiso('servicio.no_en_casa', `<button type="button" class="btn-action btn-edit" onclick="editarNoCasa(${r.id})" title="Editar"><i class="fa-solid fa-pen-to-square"></i></button>`)}
                ${conPermiso('servicio.no_en_casa', `<button type="button" class="btn-action btn-del" onclick="eliminarNoCasa(${r.id})" title="Eliminar"><i class="fa-solid fa-trash-can"></i></button>`)}
            </div>
        </article>`).join('')
        : `<p class="nocasa-vacio">${cacheNoCasa.length ? 'Ningún registro con esos filtros.' : 'Todavía no has anotado direcciones.'}</p>`;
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
function limpiarFiltrosNoCasa() { ['noCasaDesde', 'noCasaHasta', 'noCasaTerritorio', 'noCasaCalle'].forEach(id => { document.getElementById(id).value = ''; }); pintarNoCasa(); }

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

function nuevoNoCasa() {
    const f = document.getElementById('formNoCasa');
    f.reset();
    document.getElementById('noCasaId').value = '';
    f.fecha.value = hoyLocal();
    f.territorio.value = document.getElementById('noCasaTerritorio').value;
    abrirModal('nocasa');
}

function editarNoCasa(id) {
    const r = cacheNoCasa.find(x => x.id === id);
    if (!r) return;
    const f = document.getElementById('formNoCasa');
    f.reset();
    document.getElementById('noCasaId').value = id;
    Object.keys(r).forEach(campo => { if (campo !== 'id' && f.elements[campo]) f.elements[campo].value = r[campo] || ''; });
    abrirModal('nocasa', id);
}

async function guardarNoCasa(id, datos) {
    await enviarJson(id ? `/api/servicio/no-en-casa/${id}` : '/api/servicio/no-en-casa', id ? 'PUT' : 'POST', datos);
}

document.getElementById('formNoCasa').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('noCasaId').value;
    try {
        await guardarNoCasa(id, Object.fromEntries(new FormData(e.target)));
        Toast.fire({ icon: 'success', title: 'Guardado' });
        cerrarModal();
        cargarNoCasa();
    } catch (error) { avisarError(error); }
});

// Un toque marca la visita con la fecha de hoy; otro la quita
async function alternarVisita(id, n) {
    const r = cacheNoCasa.find(x => x.id === id);
    if (!r) return;
    const campo = 'visita' + n;
    if (r[campo]) {
        const ok = await Swal.fire({ title: `¿Quitar la ${n}ª visita?`, icon: 'question', showCancelButton: true, confirmButtonText: 'Quitar', cancelButtonText: 'Cancelar' });
        if (!ok.isConfirmed) return;
    }
    try { await guardarNoCasa(id, { ...r, [campo]: r[campo] ? '' : hoyLocal() }); cargarNoCasa(); }
    catch (error) { avisarError(error); }
}

async function eliminarNoCasa(id) {
    const ok = await Swal.fire({ title: '¿Eliminar este registro?', icon: 'warning', showCancelButton: true, confirmButtonText: 'Eliminar', cancelButtonText: 'Cancelar', confirmButtonColor: '#ef4444' });
    if (!ok.isConfirmed) return;
    try { await pedirJson(`/api/servicio/no-en-casa/${id}`, { method: 'DELETE' }); cargarNoCasa(); }
    catch (error) { avisarError(error); }
}

// La ubicación actual del celular, como enlace de Maps
function usarMiUbicacion() {
    const boton = document.getElementById('btnMiUbicacion');
    if (!navigator.geolocation) { Swal.fire('No disponible', 'Este equipo no puede dar la ubicación. Pega el enlace de Maps.', 'info'); return; }
    boton.disabled = true;
    navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
            boton.disabled = false;
            document.getElementById('formNoCasa').ubicacion.value = `https://maps.google.com/?q=${coords.latitude.toFixed(6)},${coords.longitude.toFixed(6)}`;
            Toast.fire({ icon: 'success', title: 'Ubicación agregada' });
        },
        () => { boton.disabled = false; Swal.fire('No se obtuvo la ubicación', 'Activa el GPS y permite el acceso, o pega el enlace de Maps.', 'info'); },
        { enableHighAccuracy: true, timeout: 15000 }
    );
}
