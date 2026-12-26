// Asignación de territorios: a qué conductor, qué día sale y qué territorios lleva
// (script clásico: comparte el ámbito global con el resto de archivos; el orden de carga está en dashboard.html)
// ==========================================================================

let cacheAsignaciones = [];
let territoriosParaElegir = [];     // lo que devuelve la API al armar una asignación
let sugeridosAsignacion = [];       // ids de los contiguos que se ofrecen, ya en el orden bueno
let elegidosAsignacion = [];        // ids de los territorios que lleva la asignación en curso

const repFecha = (ymd) => {
    if (!ymd) return '—';
    const [a, m, d] = String(ymd).slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
};
const repDiaSemana = (ymd) => {
    if (!ymd) return '';
    const [a, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
    return ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
};
const repHoyYMD = () => (typeof vcalFormatYMD === 'function' ? vcalFormatYMD(new Date()) : new Date().toISOString().slice(0, 10));

async function iniciarVistaAsignacion() {
    // El tablero primero: es lo que se viene a ver. Conductores y territorios solo hacen
    // falta para armar una asignación, así que se piden después, sin hacer esperar.
    await cargarAsignaciones();
    if (!cacheConductores.length) await cargarConductoresData();
    if (!cacheTerritorios.length) await cargarTerritoriosData();
}

async function cargarAsignaciones() {
    try {
        const res = await fetch('/api/asignaciones');
        cacheAsignaciones = await res.json();
        if (!Array.isArray(cacheAsignaciones)) cacheAsignaciones = [];
    } catch (e) { cacheAsignaciones = []; }
    pintarAsignaciones();
}

// ---------------------------------------------------------------- el tablero

function repBarra(porcentaje, completa) {
    const p = Math.max(0, Math.min(100, Number(porcentaje) || 0));
    return `<span class="rep-barra" title="${p}% de las manzanas"><span class="rep-barra-llena ${completa ? 'esta-lista' : ''}" style="width:${p}%"></span></span>`;
}

function repChipTerritorio(t) {
    const clase = t.terminado ? 'rep-chip lista' : (t.porcentaje > 0 ? 'rep-chip empezada' : 'rep-chip');
    const detalle = t.terminado ? 'Terminado' : `${t.completadas} de ${t.total} manzanas`;
    return `<span class="${clase}" title="Territorio ${esc(t.numero)} · ${detalle}">
        <i class="fa-solid fa-map-pin"></i> ${esc(t.numero)}
        ${t.terminado ? '<i class="fa-solid fa-check"></i>' : `<small>${t.porcentaje}%</small>`}
    </span>`;
}

function repTarjetaAsignacion(a) {
    const plazo = a.completa
        ? '<span class="badge badge-si">Terminada</span>'
        : (a.vencida
            ? `<span class="badge badge-no">Se pasó el plazo hace ${Math.abs(a.dias_restantes)} día${Math.abs(a.dias_restantes) === 1 ? '' : 's'}</span>`
            : `<span class="badge ${a.dias_restantes <= 7 ? 'badge-aviso' : 'badge-gray'}">Quedan ${a.dias_restantes} día${a.dias_restantes === 1 ? '' : 's'}</span>`);
    return `<div class="rep-asig ${a.completa ? 'terminada' : ''} ${a.vencida ? 'vencida' : ''}">
        <div class="rep-asig-cab">
            <div class="rep-asig-quien">
                <strong>${esc(a.conductor_nombre || '—')}</strong>
                <span class="rep-asig-dia"><i class="fa-solid fa-calendar-day"></i> ${repDiaSemana(a.fecha)} ${repFecha(a.fecha)}</span>
                ${a.nota ? `<span class="rep-asig-nota">${esc(a.nota)}</span>` : ''}
            </div>
            <div class="rep-asig-acciones">
                ${plazo}
                ${conPermiso('territorios.editar', `<button type="button" class="btn-action btn-edit" onclick="editarAsignacion(${a.id})" title="Cambiar esta asignación"><i class="fa-solid fa-pen"></i></button>`)}
                ${conPermiso('territorios.eliminar', `<button type="button" class="btn-action btn-del" onclick="borrarAsignacion(${a.id})" title="Quitar esta asignación"><i class="fa-solid fa-trash-can"></i></button>`)}
            </div>
        </div>
        <div class="rep-asig-chips">${a.territorios.map(repChipTerritorio).join('') || '<span class="rep-sin">Sin territorios</span>'}</div>
        <div class="rep-asig-avance">
            ${repBarra(a.porcentaje, a.completa)}
            <small><strong>${a.porcentaje}%</strong> · ${a.manzanas_hechas} de ${a.manzanas_total} manzanas · ${a.terminados} de ${a.total_territorios} territorios terminados</small>
        </div>
    </div>`;
}

function pintarAsignaciones() {
    const tablero = document.getElementById('repTablero');
    const sub = document.getElementById('repSubtitulo');
    const hist = document.getElementById('repHistorial');
    if (!tablero) return;

    const abiertas = cacheAsignaciones.filter(a => !a.completa);
    const cerradas = cacheAsignaciones.filter(a => a.completa);

    if (!cacheAsignaciones.length) {
        tablero.innerHTML = `<div class="rep-vacio">
            <i class="fa-solid fa-hand-holding-hand"></i>
            <div>Todavía no has asignado territorios.</div>
            <small>Con "Nueva asignación" eliges el conductor, el día que sale y sus territorios. Al escribir el primero, el sistema te sugiere los contiguos que faltan por predicar.</small>
        </div>`;
        if (sub) sub.textContent = 'Aquí se anota qué territorios lleva cada conductor y para cuándo.';
        if (hist) hist.innerHTML = '<div class="rep-vacio-chico">Aún no hay asignaciones terminadas.</div>';
        return;
    }

    const vencidas = abiertas.filter(a => a.vencida).length;
    if (sub) sub.innerHTML = abiertas.length
        ? `<strong>${abiertas.length}</strong> ${abiertas.length === 1 ? 'asignación' : 'asignaciones'} en marcha · <strong>${abiertas.reduce((s, a) => s + a.total_territorios, 0)}</strong> territorios repartidos${vencidas ? ` · <span class="rep-rojo">${vencidas} fuera de plazo</span>` : ''}`
        : 'Todas las asignaciones están terminadas.';

    tablero.innerHTML = abiertas.length
        ? `<div class="rep-lista">${abiertas.map(repTarjetaAsignacion).join('')}</div>`
        : '<div class="rep-vacio-chico">No queda ninguna asignación en marcha. Las terminadas están más abajo.</div>';

    if (hist) hist.innerHTML = cerradas.length
        ? `<div class="rep-lista">${cerradas.map(repTarjetaAsignacion).join('')}</div>`
        : '<div class="rep-vacio-chico">Todavía no hay ninguna asignación terminada del todo.</div>';
}

// ----------------------------------------------------- el formulario y las sugerencias

function prepararFormAsignacion(id) {
    const f = document.getElementById('formReparto');
    if (!f) return;
    const asig = id ? cacheAsignaciones.find(a => a.id === id) : null;

    document.getElementById('repAsignacionId').value = asig ? asig.id : '';
    const selCond = document.getElementById('repConductor');
    selCond.innerHTML = '<option value="">-- Elige el conductor --</option>' +
        (cacheConductores || []).filter(c => c.activo !== 0).map(c => `<option value="${c.id}" data-nombre="${esc(c.nombre)}">${esc(c.nombre)}</option>`).join('');
    if (asig) {
        if (![...selCond.options].some(o => Number(o.value) === asig.conductor_id)) {
            selCond.insertAdjacentHTML('beforeend', `<option value="${asig.conductor_id}" data-nombre="${esc(asig.conductor_nombre)}">${esc(asig.conductor_nombre)}</option>`);
        }
        selCond.value = String(asig.conductor_id);
    } else selCond.value = '';

    f.fecha.value = asig ? asig.fecha : repHoyYMD();
    f.nota.value = asig ? (asig.nota || '') : '';
    const plazo = asig ? String(Math.max(1, Math.round((Date.parse(asig.fecha_limite) - Date.parse(asig.fecha)) / 86400000))) : '30';
    const selPlazo = document.getElementById('repPlazo');
    selPlazo.value = [...selPlazo.options].some(o => o.value === plazo) ? plazo : '30';

    elegidosAsignacion = asig ? asig.territorios.map(t => t.id) : [];
    refrescarTerritoriosAsignacion();
}

// Pide la lista cada vez que cambian los elegidos: así los contiguos se recalculan solos
async function refrescarTerritoriosAsignacion() {
    const excluir = document.getElementById('repAsignacionId').value;
    try {
        const res = await fetch(`/api/asignaciones/territorios?elegidos=${elegidosAsignacion.join(',')}${excluir ? '&excluir=' + excluir : ''}`);
        const j = await res.json();
        territoriosParaElegir = j.territorios || [];
        sugeridosAsignacion = j.sugeridos || [];
    } catch (e) { territoriosParaElegir = []; sugeridosAsignacion = []; }
    pintarTerritoriosAsignacion();
}

function textoEstadoTerritorio(t) {
    if (t.ocupado) return `lo lleva ${t.ocupado.conductor}`;
    if (t.nunca) return 'nunca predicado';
    if (t.en_curso) return `faltan manz. ${t.faltantes.join(', ')}`;
    return `cerrado el ${repFecha(t.ultimo_cierre)}`;
}

function pintarTerritoriosAsignacion() {
    const caja = document.getElementById('repElegidos');
    const sug = document.getElementById('repSugeridos');
    const sel = document.getElementById('repTerritorioSelect');
    if (!caja) return;

    const elegidos = elegidosAsignacion.map(id => territoriosParaElegir.find(t => t.id === id)).filter(Boolean);
    caja.innerHTML = elegidos.length
        ? elegidos.map(t => `<span class="rep-chip editable" title="${esc(textoEstadoTerritorio(t))}">
            <i class="fa-solid fa-map-pin"></i> ${esc(t.numero)}
            <button type="button" class="rep-chip-quitar" onclick="quitarTerritorioElegido(${t.id})" aria-label="Quitar el territorio ${esc(t.numero)}">&times;</button>
        </span>`).join('')
        : '<span class="rep-sin">Todavía no has elegido ningún territorio.</span>';

    const libres = territoriosParaElegir.filter(t => !t.elegido);
    sel.innerHTML = libres.length
        ? libres.map(t => `<option value="${t.id}">Territorio ${esc(t.numero)} · ${esc(textoEstadoTerritorio(t))}</option>`).join('')
        : '<option value="">No queda ningún territorio</option>';
    sel.disabled = !libres.length;

    // Los contiguos a los ya elegidos, el de número mayor primero
    const contiguos = sugeridosAsignacion.map(id => territoriosParaElegir.find(t => t.id === id)).filter(Boolean);
    sug.innerHTML = contiguos.length
        ? `<div class="rep-sug-titulo"><i class="fa-solid fa-lightbulb"></i> Contiguos que faltan por predicar — pulsa para añadirlos</div>
           <div class="rep-sug-chips">${contiguos.map(t => `<button type="button" class="rep-chip sugerido" onclick="anadirTerritorioElegido(${t.id})" title="${esc(textoEstadoTerritorio(t))}">
               <i class="fa-solid fa-plus"></i> ${esc(t.numero)} <small>${esc(textoEstadoTerritorio(t))}</small>
           </button>`).join('')}</div>`
        : (elegidosAsignacion.length ? '<div class="rep-sug-titulo apagado">No quedan territorios contiguos libres a los que ya elegiste.</div>' : '');
}

function anadirTerritorioElegido(id) {
    const valor = id || Number(document.getElementById('repTerritorioSelect').value);
    if (!valor || elegidosAsignacion.includes(valor)) return;
    elegidosAsignacion.push(valor);
    refrescarTerritoriosAsignacion();
}

function quitarTerritorioElegido(id) {
    elegidosAsignacion = elegidosAsignacion.filter(x => x !== id);
    refrescarTerritoriosAsignacion();
}

function editarAsignacion(id) {
    if (!permitido('territorios.editar')) return;
    abrirModal('asignacion', id);
}

document.addEventListener('DOMContentLoaded', () => {
    const f = document.getElementById('formReparto');
    if (!f) return;
    f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const selCond = document.getElementById('repConductor');
        if (!selCond.value) return Swal.fire('Falta el conductor', 'Elige quién llevará estos territorios.', 'info');
        if (!elegidosAsignacion.length) return Swal.fire('Faltan territorios', 'Elige al menos un territorio.', 'info');

        const id = document.getElementById('repAsignacionId').value;
        const datos = {
            conductor_id: Number(selCond.value),
            conductor_nombre: selCond.options[selCond.selectedIndex].dataset.nombre || selCond.options[selCond.selectedIndex].textContent.trim(),
            fecha: f.fecha.value,
            plazo_dias: Number(f.plazo_dias.value) || 30,
            nota: f.nota.value.trim(),
            territorios: elegidosAsignacion
        };
        const enviar = async (forzar) => fetch('/api/asignaciones' + (id ? '/' + id : ''), {
            method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...datos, forzar })
        });
        try {
            let res = await enviar(false);
            if (res.status === 409) {
                const j = await res.json();
                const lista = (j.choques || []).map(c => `Territorio ${esc(c.territorio)} lo lleva ${esc(c.conductor)} desde el ${repFecha(c.fecha)}`).join('<br>');
                const r = await Swal.fire({ icon: 'warning', title: 'Ya está asignado', html: `${lista}<br><br>¿Lo asignas igual?`, showCancelButton: true, confirmButtonText: 'Sí, asignar', cancelButtonText: 'No' });
                if (!r.isConfirmed) return;
                res = await enviar(true);
            }
            const j = await res.json();
            if (!res.ok) return Swal.fire('No se pudo', j.message || 'No se pudo guardar la asignación.', 'error');
            cerrarModal();
            await cargarAsignaciones();
            Swal.fire({ icon: 'success', title: id ? 'Asignación cambiada' : 'Asignación guardada', text: `${j.territorios} territorio${j.territorios === 1 ? '' : 's'} para ${datos.conductor_nombre}.`, timer: 2200, showConfirmButton: false });
        } catch (err) { Swal.fire('No se pudo', 'No se pudo guardar la asignación.', 'error'); }
    });
});

async function borrarAsignacion(id) {
    const r = await Swal.fire({ icon: 'warning', title: '¿Quitar esta asignación?', text: 'Se borra el registro de quién llevaba esos territorios. La bitácora no se toca.', showCancelButton: true, confirmButtonText: 'Sí, quitar', cancelButtonText: 'No' });
    if (!r.isConfirmed) return;
    try {
        const res = await fetch('/api/asignaciones/' + id, { method: 'DELETE' });
        if (!res.ok) { const j = await res.json().catch(() => ({})); return Swal.fire('No se pudo', j.message || 'No se pudo quitar.', 'error'); }
        await cargarAsignaciones();
    } catch (e) { Swal.fire('No se pudo', 'No se pudo quitar.', 'error'); }
}

// Los territorios que un conductor tiene sin terminar, para sugerirlos en el programa
// Quién lleva cada territorio ahora mismo (asignaciones sin terminar), por número
function territoriosEnManos() {
    const mapa = new Map();
    for (const a of cacheAsignaciones.filter(x => !x.completa)) {
        for (const t of a.territorios) if (!t.terminado && !mapa.has(String(t.numero))) mapa.set(String(t.numero), a.conductor_nombre);
    }
    return mapa;
}

function territoriosDelConductor(nombre) {
    if (!nombre) return [];
    const suyas = cacheAsignaciones.filter(a => a.conductor_nombre === nombre && !a.completa);
    const numeros = [];
    for (const a of suyas) for (const t of a.territorios) if (!t.terminado && !numeros.includes(String(t.numero))) numeros.push(String(t.numero));
    return numeros;
}
