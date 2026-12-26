// Reparto de territorios: a quién se le entregó qué y hasta cuándo
// (script clásico: comparte el ámbito global con el resto de archivos; el orden de carga está en dashboard.html)
// ==========================================================================

let cacheRepartos = [];
let borradorReparto = null;      // propuesta en pantalla, todavía sin guardar

const repFecha = (ymd) => {
    if (!ymd) return '—';
    const [a, m, d] = String(ymd).slice(0, 10).split('-');
    return `${d}/${m}/${a}`;
};
const repHoyYMD = () => (typeof vcalFormatYMD === 'function' ? vcalFormatYMD(new Date()) : new Date().toISOString().slice(0, 10));
const repSumarDias = (ymd, dias) => {
    const [a, m, d] = String(ymd).split('-').map(Number);
    return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
};

async function iniciarVistaReparto() {
    // El tablero primero: es lo que se viene a ver. Conductores y territorios solo hacen
    // falta para armar el reparto siguiente, así que se piden después, sin hacer esperar.
    await cargarRepartos();
    if (!cacheConductores.length) await cargarConductoresData();
    if (!cacheTerritorios.length) await cargarTerritoriosData();
}

async function cargarRepartos() {
    try {
        const res = await fetch('/api/repartos');
        cacheRepartos = await res.json();
        if (!Array.isArray(cacheRepartos)) cacheRepartos = [];
    } catch (e) { cacheRepartos = []; }
    pintarRepartos();
}

// ---------------------------------------------------------------- el tablero

function repBarra(porcentaje, terminado) {
    const p = Math.max(0, Math.min(100, Number(porcentaje) || 0));
    return `<span class="rep-barra" title="${p}% de las manzanas"><span class="rep-barra-llena ${terminado ? 'esta-lista' : ''}" style="width:${p}%"></span></span>`;
}

function repChipTerritorio(t) {
    const clase = t.terminado ? 'rep-chip lista' : (t.porcentaje > 0 ? 'rep-chip empezada' : 'rep-chip');
    const detalle = t.terminado ? 'Terminado' : `${t.completadas} de ${t.total} manzanas`;
    return `<span class="${clase}" title="Territorio ${esc(t.numero)} · ${detalle}">
        <i class="fa-solid fa-map-pin"></i> ${esc(t.numero)}
        ${t.terminado ? '<i class="fa-solid fa-check"></i>' : `<small>${t.porcentaje}%</small>`}
    </span>`;
}

function repFilaConductor(c) {
    const terminados = c.territorios.filter(t => t.terminado).length;
    const porcentaje = c.territorios.length ? Math.round((terminados / c.territorios.length) * 100) : 0;
    return `<div class="rep-fila">
        <div class="rep-fila-nombre">${esc(c.conductor_nombre || '—')}</div>
        <div class="rep-fila-chips">${c.territorios.map(repChipTerritorio).join('')}</div>
        <div class="rep-fila-avance">${repBarra(porcentaje, terminados === c.territorios.length)}<small>${terminados}/${c.territorios.length}</small></div>
    </div>`;
}

function pintarRepartos() {
    const tablero = document.getElementById('repTablero');
    const sub = document.getElementById('repSubtitulo');
    const hist = document.getElementById('repHistorial');
    if (!tablero) return;

    const vigente = cacheRepartos[0];
    if (!vigente) {
        tablero.innerHTML = `<div class="rep-vacio">
            <i class="fa-solid fa-hand-holding-hand"></i>
            <div>Todavía no has repartido territorios.</div>
            <small>Con "Nuevo reparto" eliges qué conductores entran y cuántos territorios lleva cada uno; el sistema propone cuáles, sin repetir los del reparto anterior.</small>
        </div>`;
        if (sub) sub.textContent = 'Aquí se anota qué territorios tiene cada conductor y hasta cuándo.';
        if (hist) hist.innerHTML = '<div class="rep-vacio-chico">Aún no hay repartos anteriores.</div>';
        return;
    }

    const dias = vigente.dias_restantes;
    const plazo = vigente.vencido
        ? `<span class="badge badge-no">Se pasó el plazo hace ${Math.abs(dias)} día${Math.abs(dias) === 1 ? '' : 's'}</span>`
        : (vigente.terminados === vigente.total_territorios
            ? '<span class="badge badge-si">Todos terminados</span>'
            : `<span class="badge ${dias <= 7 ? 'badge-aviso' : 'badge-gray'}">Quedan ${dias} día${dias === 1 ? '' : 's'}</span>`);

    if (sub) sub.innerHTML = `Reparto n.º <strong>${vigente.numero}</strong> · entregado el <strong>${repFecha(vigente.fecha_entrega)}</strong> · vence el <strong>${repFecha(vigente.fecha_limite)}</strong>${vigente.nota ? ' · ' + esc(vigente.nota) : ''}`;

    tablero.innerHTML = `
        <div class="rep-resumen">
            ${plazo}
            <span class="rep-resumen-dato"><strong>${vigente.terminados}</strong> de ${vigente.total_territorios} territorios terminados</span>
            <span class="rep-resumen-dato"><strong>${vigente.conductores.length}</strong> conductores</span>
            ${conPermiso('territorios.eliminar', `<button type="button" class="btn-cancel rep-mini" onclick="borrarReparto(${vigente.id})"><i class="fa-solid fa-trash-can"></i> Borrar este reparto</button>`)}
        </div>
        <div class="rep-tabla">
            <div class="rep-cab"><span>Conductor</span><span>Territorios entregados</span><span>Avance</span></div>
            ${vigente.conductores.map(repFilaConductor).join('')}
        </div>`;

    const anteriores = cacheRepartos.slice(1);
    if (hist) hist.innerHTML = anteriores.length
        ? anteriores.map(r => `<div class="rep-hist">
            <div class="rep-hist-cab">
                <strong>Reparto n.º ${r.numero}</strong>
                <span>${repFecha(r.fecha_entrega)} → ${repFecha(r.fecha_limite)}</span>
                <span class="badge ${r.terminados === r.total_territorios ? 'badge-si' : 'badge-gray'}">${r.terminados}/${r.total_territorios} terminados</span>
                ${r.nota ? `<span class="rep-hist-nota">${esc(r.nota)}</span>` : ''}
            </div>
            <div class="rep-hist-chips">${r.conductores.map(c => `<span class="rep-hist-cond"><strong>${esc(c.conductor_nombre)}:</strong> ${c.territorios.map(t => esc(t.numero) + (t.terminado ? '✔' : '')).join(', ')}</span>`).join('')}</div>
        </div>`).join('')
        : '<div class="rep-vacio-chico">Este es el primer reparto; los siguientes irán quedando aquí.</div>';
}

// ------------------------------------------------- el formulario del reparto

function prepararFormReparto() {
    const f = document.getElementById('formReparto');
    if (!f) return;
    const hoy = repHoyYMD();
    f.fecha_entrega.value = hoy;
    f.nota.value = '';
    const caja = document.getElementById('repListaConductores');
    const activos = (cacheConductores || []).filter(c => c.activo !== 0);
    caja.innerHTML = activos.length
        ? activos.map(c => `<label class="rep-cond-fila">
            <input type="checkbox" class="rep-cond-check" value="${c.id}" checked>
            <span class="rep-cond-nombre">${esc(c.nombre)}</span>
            <input type="number" class="rep-cond-cant" min="1" max="20" value="3" aria-label="Territorios para ${esc(c.nombre)}">
        </label>`).join('')
        : '<div class="rep-vacio-chico">No hay conductores activos. Regístralos primero en "Conductores".</div>';
}

function marcarTodosConductoresReparto(marcar) {
    document.querySelectorAll('#repListaConductores .rep-cond-check').forEach(c => { c.checked = !!marcar; });
}

function leerConductoresReparto() {
    return [...document.querySelectorAll('#repListaConductores .rep-cond-fila')]
        .filter(f => f.querySelector('.rep-cond-check').checked)
        .map(f => ({ id: Number(f.querySelector('.rep-cond-check').value), cantidad: Number(f.querySelector('.rep-cond-cant').value) || 0 }))
        .filter(c => c.cantidad > 0);
}

document.addEventListener('DOMContentLoaded', () => {
    const f = document.getElementById('formReparto');
    if (!f) return;
    f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const conductores = leerConductoresReparto();
        if (!conductores.length) return Swal.fire('Falta elegir', 'Marca al menos un conductor y dile cuántos territorios lleva.', 'info');
        const datos = { fecha_entrega: f.fecha_entrega.value, conductores };
        try {
            const res = await fetch('/api/repartos/propuesta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) });
            const j = await res.json();
            if (!res.ok) return Swal.fire('No se pudo', j.message || 'No se pudo armar la propuesta.', 'error');
            borradorReparto = {
                numero: j.numero,
                fecha_entrega: f.fecha_entrega.value,
                plazo_dias: Number(f.plazo_dias.value) || 30,
                nota: f.nota.value.trim(),
                conductores: j.propuesta,
                avisos: j.avisos || []
            };
            cerrarModal();
            pintarBorradorReparto();
        } catch (err) { Swal.fire('No se pudo', 'No se pudo armar la propuesta.', 'error'); }
    });
});

// ------------------------------------------------- la propuesta, antes de guardar

// Los territorios que no están en el borrador y se pueden poner a mano
function territoriosLibresBorrador() {
    const puestos = new Set(borradorReparto.conductores.flatMap(c => c.territorios.map(t => t.id)));
    return (cacheTerritorios || [])
        .filter(t => t.activo !== 0 && !puestos.has(t.id))
        .sort((a, b) => (parseInt(a.numero, 10) || 0) - (parseInt(b.numero, 10) || 0));
}

function pintarBorradorReparto() {
    const caja = document.getElementById('repBorrador');
    if (!caja) return;
    if (!borradorReparto) { caja.innerHTML = ''; return; }

    const libres = territoriosLibresBorrador();
    const opciones = libres.map(t => `<option value="${t.id}">Territorio ${esc(t.numero)}</option>`).join('');
    const vence = repSumarDias(borradorReparto.fecha_entrega, borradorReparto.plazo_dias);

    caja.innerHTML = `<div class="rep-borrador">
        <div class="rep-borrador-cab">
            <div>
                <strong><i class="fa-solid fa-wand-magic-sparkles"></i> Propuesta del reparto n.º ${borradorReparto.numero}</strong>
                <div class="rep-sub">Entrega el ${repFecha(borradorReparto.fecha_entrega)} · vence el ${repFecha(vence)} · revísala y corrígela antes de guardar</div>
            </div>
            <div class="rep-borrador-botones">
                <button type="button" class="btn-cancel" onclick="descartarBorradorReparto()"><i class="fa-solid fa-xmark"></i> Descartar</button>
                <button type="button" class="btn-primary" onclick="guardarBorradorReparto()"><i class="fa-solid fa-floppy-disk"></i> Guardar reparto</button>
            </div>
        </div>
        ${borradorReparto.avisos.map(a => `<div class="rep-aviso"><i class="fa-solid fa-circle-info"></i> ${esc(a)}</div>`).join('')}
        <div class="rep-tabla">
            <div class="rep-cab"><span>Conductor</span><span>Territorios propuestos</span><span>Añadir</span></div>
            ${borradorReparto.conductores.map((c, i) => `<div class="rep-fila">
                <div class="rep-fila-nombre">${esc(c.conductor_nombre)}</div>
                <div class="rep-fila-chips">
                    ${c.territorios.length ? c.territorios.map((t, j) => `<span class="rep-chip editable" title="${esc(t.motivo || '')}">
                        <i class="fa-solid fa-map-pin"></i> ${esc(t.numero)}
                        <button type="button" class="rep-chip-quitar" onclick="quitarDelBorrador(${i}, ${j})" aria-label="Quitar el territorio ${esc(t.numero)}">&times;</button>
                    </span>`).join('') : '<span class="rep-sin">Sin territorios</span>'}
                </div>
                <div class="rep-fila-add">
                    <select class="rep-add-select" ${libres.length ? '' : 'disabled'}>${libres.length ? opciones : '<option>No quedan libres</option>'}</select>
                    <button type="button" class="btn-cancel rep-mini" onclick="anadirAlBorrador(${i}, this)" ${libres.length ? '' : 'disabled'}><i class="fa-solid fa-plus"></i></button>
                </div>
            </div>`).join('')}
        </div>
    </div>`;
}

function quitarDelBorrador(iConductor, iTerritorio) {
    borradorReparto.conductores[iConductor].territorios.splice(iTerritorio, 1);
    pintarBorradorReparto();
}

function anadirAlBorrador(iConductor, boton) {
    const sel = boton.parentElement.querySelector('.rep-add-select');
    const id = Number(sel.value);
    const t = (cacheTerritorios || []).find(x => x.id === id);
    if (!t) return;
    borradorReparto.conductores[iConductor].territorios.push({ id: t.id, numero: t.numero, motivo: 'Puesto a mano' });
    pintarBorradorReparto();
}

function descartarBorradorReparto() {
    borradorReparto = null;
    pintarBorradorReparto();
}

async function guardarBorradorReparto() {
    if (!borradorReparto) return;
    const conductores = borradorReparto.conductores.filter(c => c.territorios.length);
    if (!conductores.length) return Swal.fire('Falta algo', 'El reparto no tiene ningún territorio.', 'info');
    try {
        const res = await fetch('/api/repartos', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                fecha_entrega: borradorReparto.fecha_entrega,
                plazo_dias: borradorReparto.plazo_dias,
                nota: borradorReparto.nota,
                numero: borradorReparto.numero,
                conductores: conductores.map(c => ({ conductor_id: c.conductor_id, conductor_nombre: c.conductor_nombre, territorios: c.territorios.map(t => t.id) }))
            })
        });
        const j = await res.json();
        if (!res.ok) return Swal.fire('No se pudo', j.message || 'No se pudo guardar el reparto.', 'error');
        borradorReparto = null;
        pintarBorradorReparto();
        await cargarRepartos();
        Swal.fire({ icon: 'success', title: 'Reparto guardado', text: `Quedaron ${j.territorios} territorios repartidos.`, timer: 2200, showConfirmButton: false });
    } catch (e) { Swal.fire('No se pudo', 'No se pudo guardar el reparto.', 'error'); }
}

async function borrarReparto(id) {
    const r = await Swal.fire({ icon: 'warning', title: '¿Borrar este reparto?', text: 'Se quita el registro de quién llevaba qué. La bitácora no se toca.', showCancelButton: true, confirmButtonText: 'Sí, borrar', cancelButtonText: 'No' });
    if (!r.isConfirmed) return;
    try {
        const res = await fetch('/api/repartos/' + id, { method: 'DELETE' });
        if (!res.ok) { const j = await res.json().catch(() => ({})); return Swal.fire('No se pudo', j.message || 'No se pudo borrar.', 'error'); }
        await cargarRepartos();
    } catch (e) { Swal.fire('No se pudo', 'No se pudo borrar.', 'error'); }
}

// Los territorios que lleva un conductor en el reparto vigente, para sugerirlos en el programa
function territoriosDelConductor(nombre) {
    const vigente = cacheRepartos[0];
    if (!vigente || !nombre) return [];
    const c = vigente.conductores.find(x => x.conductor_nombre === nombre);
    return c ? c.territorios.filter(t => !t.terminado).map(t => String(t.numero)) : [];
}
