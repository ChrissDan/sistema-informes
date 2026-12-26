const express = require('express');
const pool = require('../lib/db');
const { msgErr } = require('../lib/constantes');

const router = express.Router();

// --- ASIGNACIÓN DE TERRITORIOS ---
// Una asignación es: un conductor, el día que saldrá a predicar y los territorios que lleva.
// La bitácora dice lo que YA se predicó; esto dice lo que está en manos de alguien, que es
// justo lo que no se puede volver a asignar.

const soloFecha = (v) => {
    if (!v) return null;
    if (v instanceof Date) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    return String(v).slice(0, 10);
};
const hoyYMD = () => soloFecha(new Date());
const sumarDias = (ymd, dias) => {
    const [a, m, d] = String(ymd).split('-').map(Number);
    return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
};
const diasEntre = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const numeroTerr = (t) => {
    const n = parseInt(String(t.numero).replace(/\D/g, ''), 10);
    return isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
};

async function leerBitacora() {
    const [filas] = await pool.query('SELECT territorio_id, fecha, fecha_cierre, manzanas, estado_manzanas, manzanas_detalle, conductor_id, conductor_nombre FROM bitacora_territorios ORDER BY fecha ASC, id ASC');
    const porTerritorio = new Map();
    for (const f of filas) {
        if (!porTerritorio.has(f.territorio_id)) porTerritorio.set(f.territorio_id, []);
        porTerritorio.get(f.territorio_id).push(f);
    }
    return porTerritorio;
}

function manzanasDeFila(r) {
    const map = {};
    if (r && r.manzanas_detalle) {
        try {
            const p = typeof r.manzanas_detalle === 'string' ? JSON.parse(r.manzanas_detalle) : r.manzanas_detalle;
            if (p && typeof p === 'object') {
                for (const [k, v] of Object.entries(p)) {
                    const n = parseInt(k, 10);
                    if (!isNaN(n) && n >= 1) map[n] = v === 'COMPLETO' ? 'COMPLETO' : 'INCOMPLETO';
                }
                if (Object.keys(map).length) return map;
            }
        } catch (e) {}
    }
    const est = r?.estado_manzanas === 'INCOMPLETO' ? 'INCOMPLETO' : 'COMPLETO';
    for (const n of String(r?.manzanas || '').split(',').map(x => parseInt(x.trim(), 10)).filter(x => !isNaN(x) && x >= 1)) map[n] = est;
    return map;
}

// Cómo va un territorio contando solo lo hecho desde que se asignó
function avanceDesde(territorio, filas, desde) {
    const dentro = (filas || []).filter(r => !desde || soloFecha(r.fecha) >= desde);
    const completas = new Set();
    let cierre = null;
    for (const r of dentro) {
        for (const [m, est] of Object.entries(manzanasDeFila(r))) {
            if (est === 'COMPLETO' && Number(m) <= territorio.cantidad_manzanas) completas.add(Number(m));
        }
        if (r.fecha_cierre) cierre = soloFecha(r.fecha_cierre);
    }
    const total = territorio.cantidad_manzanas || 0;
    return {
        completadas: completas.size, total,
        porcentaje: total ? Math.round((completas.size / total) * 100) : 0,
        terminado: Boolean(cierre) || (total > 0 && completas.size >= total),
        fecha_cierre: cierre, salidas: dentro.length
    };
}

// Estado general del territorio, mirando toda su historia
function estadoGeneral(territorio, filas) {
    const todas = filas || [];
    if (!todas.length) return { ultimo: null, ultimoCierre: null, enCurso: false, nunca: true, faltantes: [], ultimoConductorId: null };
    let ultimoCierre = null;
    for (const r of todas) if (r.fecha_cierre) { const f = soloFecha(r.fecha_cierre); if (!ultimoCierre || f > ultimoCierre) ultimoCierre = f; }
    const ultima = todas[todas.length - 1];
    const ultimo = soloFecha(ultima.fecha);
    const enCurso = !ultimoCierre || ultimo > ultimoCierre;
    // Manzanas que faltan en la vuelta actual (solo si está en curso; si se cerró, falta todo otra vez)
    const completas = new Set();
    if (enCurso) {
        for (const r of todas) {
            if (ultimoCierre && soloFecha(r.fecha) <= ultimoCierre) continue;
            for (const [m, est] of Object.entries(manzanasDeFila(r))) if (est === 'COMPLETO') completas.add(Number(m));
        }
    }
    const faltantes = [];
    for (let m = 1; m <= (territorio.cantidad_manzanas || 0); m++) if (!completas.has(m)) faltantes.push(m);
    return { ultimo, ultimoCierre, enCurso, nunca: false, faltantes, ultimoConductorId: ultima.conductor_id || null };
}

// Asignaciones con sus territorios y el avance de cada uno
async function asignacionesConDetalle({ id, desde, limite } = {}) {
    let sql = 'SELECT * FROM asignaciones_territorio';
    const args = [];
    const condiciones = [];
    if (id) { condiciones.push('id = ?'); args.push(Number(id)); }
    if (desde) { condiciones.push('fecha >= ?'); args.push(desde); }
    if (condiciones.length) sql += ' WHERE ' + condiciones.join(' AND ');
    sql += ' ORDER BY fecha DESC, id DESC';
    if (limite) sql += ' LIMIT ' + Number(limite);
    const [cabeceras] = await pool.query(sql, args);
    if (!cabeceras.length) return [];

    const ids = cabeceras.map(a => a.id);
    const [detalle] = await pool.query('SELECT * FROM asignacion_territorios WHERE asignacion_id IN (?) ORDER BY asignacion_id, orden, id', [ids]);
    const [territorios] = await pool.query('SELECT id, numero, nombre, cantidad_manzanas FROM territorios');
    const porId = new Map(territorios.map(t => [t.id, t]));
    const bitacora = await leerBitacora();
    const hoy = hoyYMD();

    return cabeceras.map(a => {
        const fecha = soloFecha(a.fecha);
        const limiteF = soloFecha(a.fecha_limite) || sumarDias(fecha, 30);
        const mios = detalle.filter(d => d.asignacion_id === a.id);
        const lista = mios.map(d => {
            const t = porId.get(d.territorio_id);
            if (!t) return null;
            return { id: t.id, numero: t.numero, nombre: t.nombre, cantidad_manzanas: t.cantidad_manzanas, ...avanceDesde(t, bitacora.get(t.id), fecha) };
        }).filter(Boolean);
        const manzanasTotal = lista.reduce((s, t) => s + (t.total || 0), 0);
        const manzanasHechas = lista.reduce((s, t) => s + t.completadas, 0);
        const terminados = lista.filter(t => t.terminado).length;
        return {
            ...a, fecha, fecha_limite: limiteF,
            territorios: lista,
            total_territorios: lista.length,
            terminados,
            manzanas_hechas: manzanasHechas,
            manzanas_total: manzanasTotal,
            porcentaje: manzanasTotal ? Math.round((manzanasHechas / manzanasTotal) * 100) : 0,
            completa: lista.length > 0 && terminados === lista.length,
            dias_restantes: diasEntre(hoy, limiteF),
            vencida: hoy > limiteF && terminados < lista.length
        };
    });
}

// Todas las asignaciones, la más reciente primero
router.get('/api/asignaciones', async (req, res) => {
    try {
        res.json(await asignacionesConDetalle({ desde: soloFecha(req.query.desde), limite: req.query.limite }));
    } catch (e) { console.error(e); res.status(500).json(msgErr('No se pudieron leer las asignaciones.')); }
});

// Territorios para elegir, con lo que hace falta saber para decidir:
// los contiguos a los ya elegidos salen marcados y primero.
router.get('/api/asignaciones/territorios', async (req, res) => {
    try {
        const elegidos = String(req.query.elegidos || '').split(',').map(x => Number(x.trim())).filter(Boolean);
        const excluirId = Number(req.query.excluir) || 0;
        const [territorios] = await pool.query('SELECT id, numero, nombre, cantidad_manzanas FROM territorios WHERE activo = 1');
        const bitacora = await leerBitacora();

        // Lo que sigue en manos de alguien: asignaciones sin terminar
        const abiertas = (await asignacionesConDetalle({})).filter(a => !a.completa && a.id !== excluirId);
        const ocupados = new Map();
        for (const a of abiertas) for (const t of a.territorios) if (!t.terminado && !ocupados.has(t.id)) ocupados.set(t.id, { conductor: a.conductor_nombre, fecha: a.fecha });

        const info = new Map(territorios.map(t => [t.id, estadoGeneral(t, bitacora.get(t.id))]));
        const numeros = new Map(territorios.map(t => [numeroTerr(t), t.id]));
        const elegidosNum = elegidos.map(id => { const t = territorios.find(x => x.id === id); return t ? numeroTerr(t) : null; }).filter(n => n !== null);

        const lista = territorios.map(t => {
            const e = info.get(t.id);
            const n = numeroTerr(t);
            // Contiguo: pegado por numeración a alguno de los ya elegidos
            const contiguo = elegidosNum.some(x => Math.abs(x - n) === 1);
            const ocupado = ocupados.get(t.id) || null;
            return {
                id: t.id, numero: t.numero, nombre: t.nombre, cantidad_manzanas: t.cantidad_manzanas,
                elegido: elegidos.includes(t.id),
                contiguo,
                ocupado,
                nunca: e.nunca,
                en_curso: e.enCurso,
                faltantes: e.faltantes,
                ultimo_cierre: e.ultimoCierre,
                antiguedad: e.nunca ? '0000-00-00' : (e.ultimoCierre || e.ultimo || '0000-00-00')
            };
        });
        // Los que están en manos de alguien van al final; el resto, de menor a mayor
        lista.sort((a, b) => {
            if (a.elegido !== b.elegido) return a.elegido ? 1 : -1;
            if (Boolean(a.ocupado) !== Boolean(b.ocupado)) return a.ocupado ? 1 : -1;
            return numeroTerr(a) - numeroTerr(b);
        });
        // Se sugiere primero el de número mayor: si eliges el 23, lo primero que se ofrece es el 24
        const sugeridos = lista
            .filter(t => t.contiguo && !t.ocupado && !t.elegido)
            .map(t => ({ t, arriba: elegidosNum.some(x => numeroTerr(t) === x + 1) }))
            .sort((a, b) => (a.arriba !== b.arriba ? (a.arriba ? -1 : 1) : numeroTerr(a.t) - numeroTerr(b.t)))
            .map(x => x.t.id);
        res.json({ territorios: lista, sugeridos });
    } catch (e) { console.error(e); res.status(500).json(msgErr('No se pudieron leer los territorios.')); }
});

function leerTerritorios(body) {
    const ids = Array.isArray(body.territorios) ? body.territorios : [];
    const limpios = [...new Set(ids.map(t => Number(t && t.id !== undefined ? t.id : t)).filter(n => n > 0))];
    return limpios.slice(0, 30);
}

async function guardarTerritorios(asignacionId, ids) {
    await pool.query('DELETE FROM asignacion_territorios WHERE asignacion_id = ?', [asignacionId]);
    if (ids.length) await pool.query('INSERT INTO asignacion_territorios (asignacion_id, territorio_id, orden) VALUES ?', [ids.map((t, i) => [asignacionId, t, i])]);
}

// Avisa si alguno de los territorios ya está en manos de otro conductor
async function yaAsignados(ids, excluirId) {
    const abiertas = (await asignacionesConDetalle({})).filter(a => !a.completa && a.id !== Number(excluirId || 0));
    const choques = [];
    for (const a of abiertas) for (const t of a.territorios) {
        if (!t.terminado && ids.includes(t.id)) choques.push({ territorio: t.numero, conductor: a.conductor_nombre, fecha: a.fecha });
    }
    return choques;
}

router.post('/api/asignaciones', async (req, res) => {
    try {
        const fecha = soloFecha(req.body.fecha);
        if (!fecha) return res.status(400).json(msgErr('Falta el día en que predicará.'));
        const ids = leerTerritorios(req.body);
        if (!ids.length) return res.status(400).json(msgErr('Elige al menos un territorio.'));
        const nombre = String(req.body.conductor_nombre || '').trim().slice(0, 150);
        if (!nombre) return res.status(400).json(msgErr('Falta el conductor.'));

        const choques = await yaAsignados(ids, 0);
        if (choques.length && !req.body.forzar) {
            return res.status(409).json({ ...msgErr('Alguno de esos territorios ya está asignado.'), choques });
        }
        const plazo = Math.max(1, Math.min(365, Number(req.body.plazo_dias) || 30));
        const limite = soloFecha(req.body.fecha_limite) || sumarDias(fecha, plazo);
        const [r] = await pool.query('INSERT INTO asignaciones_territorio (conductor_id, conductor_nombre, fecha, fecha_limite, nota, creado_por) VALUES (?, ?, ?, ?, ?, ?)',
            [Number(req.body.conductor_id) || 0, nombre, fecha, limite, String(req.body.nota || '').slice(0, 200), req.user ? req.user.id : null]);
        await guardarTerritorios(r.insertId, ids);
        res.json({ id: r.insertId, fecha, fecha_limite: limite, territorios: ids.length });
    } catch (e) { console.error(e); res.status(500).json(msgErr('No se pudo guardar la asignación.')); }
});

router.put('/api/asignaciones/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const [[existe]] = await pool.query('SELECT * FROM asignaciones_territorio WHERE id = ?', [id]);
        if (!existe) return res.status(404).json(msgErr('Esa asignación ya no está.'));
        const fecha = soloFecha(req.body.fecha) || soloFecha(existe.fecha);
        const ids = leerTerritorios(req.body);
        if (!ids.length) return res.status(400).json(msgErr('Elige al menos un territorio.'));
        const choques = await yaAsignados(ids, id);
        if (choques.length && !req.body.forzar) {
            return res.status(409).json({ ...msgErr('Alguno de esos territorios ya está asignado.'), choques });
        }
        const plazo = Math.max(1, Math.min(365, Number(req.body.plazo_dias) || 30));
        const limite = soloFecha(req.body.fecha_limite) || sumarDias(fecha, plazo);
        await pool.query('UPDATE asignaciones_territorio SET conductor_id = ?, conductor_nombre = ?, fecha = ?, fecha_limite = ?, nota = ? WHERE id = ?',
            [Number(req.body.conductor_id) || existe.conductor_id, String(req.body.conductor_nombre || existe.conductor_nombre).slice(0, 150), fecha, limite, String(req.body.nota ?? existe.nota ?? '').slice(0, 200), id]);
        await guardarTerritorios(id, ids);
        res.json({ id, fecha, fecha_limite: limite, territorios: ids.length });
    } catch (e) { console.error(e); res.status(500).json(msgErr('No se pudo guardar la asignación.')); }
});

router.delete('/api/asignaciones/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        await pool.query('DELETE FROM asignacion_territorios WHERE asignacion_id = ?', [id]);
        await pool.query('DELETE FROM asignaciones_territorio WHERE id = ?', [id]);
        res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json(msgErr('No se pudo borrar la asignación.')); }
});

module.exports = router;
