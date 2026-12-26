const express = require('express');
const pool = require('../lib/db');
const { msgErr } = require('../lib/constantes');

const router = express.Router();

// --- REPARTO DE TERRITORIOS ---
// Cada cierto tiempo se entregan unos cuantos territorios a cada conductor, con un plazo
// para terminarlos. La bitácora dice lo que YA se predicó; esto dice lo que está en manos
// de alguien, que es justo lo que no se puede volver a repartir.

const soloFecha = (v) => {
    if (!v) return null;
    if (v instanceof Date) {
        const d = new Date(v.getTime() - v.getTimezoneOffset() * 60000);
        return d.toISOString().slice(0, 10);
    }
    return String(v).slice(0, 10);
};
const sumarDias = (ymd, dias) => {
    const [a, m, d] = ymd.split('-').map(Number);
    const f = new Date(Date.UTC(a, m - 1, d + dias));
    return f.toISOString().slice(0, 10);
};
const hoyYMD = () => soloFecha(new Date());
const numeroTerr = (t) => {
    const n = parseInt(String(t.numero).replace(/\D/g, ''), 10);
    return isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
};

// Lee la bitácora una sola vez y la deja agrupada por territorio
async function leerBitacora() {
    const [filas] = await pool.query('SELECT territorio_id, fecha, fecha_cierre, manzanas, estado_manzanas, manzanas_detalle, conductor_id, conductor_nombre, ciclo FROM bitacora_territorios ORDER BY fecha ASC, id ASC');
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

// Cómo va un territorio contando solo lo hecho desde que se entregó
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
        completadas: completas.size,
        total,
        porcentaje: total ? Math.round((completas.size / total) * 100) : 0,
        terminado: Boolean(cierre) || (total > 0 && completas.size >= total),
        fecha_cierre: cierre,
        salidas: dentro.length
    };
}

// Estado general de un territorio, mirando toda su historia
function estadoGeneral(territorio, filas) {
    const todas = filas || [];
    if (!todas.length) return { ultimo: null, ultimoCierre: null, enCurso: false, ultimoConductorId: null, nunca: true };
    let ultimoCierre = null;
    for (const r of todas) if (r.fecha_cierre) { const f = soloFecha(r.fecha_cierre); if (!ultimoCierre || f > ultimoCierre) ultimoCierre = f; }
    const ultima = todas[todas.length - 1];
    const ultimo = soloFecha(ultima.fecha);
    // Está en curso si se trabajó después del último cierre (o nunca se cerró)
    const enCurso = !ultimoCierre || ultimo > ultimoCierre;
    return { ultimo, ultimoCierre, enCurso, ultimoConductorId: ultima.conductor_id || null, nunca: false };
}

// Devuelve los repartos con su detalle y el avance de cada territorio
async function repartosConDetalle(limite) {
    const [cabeceras] = await pool.query(`SELECT * FROM repartos_territorio ORDER BY fecha_entrega DESC, id DESC ${limite ? 'LIMIT ' + Number(limite) : ''}`);
    if (!cabeceras.length) return [];
    const ids = cabeceras.map(r => r.id);
    const [detalle] = await pool.query('SELECT * FROM reparto_territorios WHERE reparto_id IN (?) ORDER BY reparto_id, conductor_nombre, orden, id', [ids]);
    const [territorios] = await pool.query('SELECT id, numero, nombre, cantidad_manzanas FROM territorios');
    const porId = new Map(territorios.map(t => [t.id, t]));
    const bitacora = await leerBitacora();
    const hoy = hoyYMD();

    return cabeceras.map(cab => {
        const entrega = soloFecha(cab.fecha_entrega), limite = soloFecha(cab.fecha_limite);
        const mios = detalle.filter(d => d.reparto_id === cab.id);
        const porConductor = new Map();
        for (const d of mios) {
            const t = porId.get(d.territorio_id);
            if (!t) continue;
            if (!porConductor.has(d.conductor_id)) porConductor.set(d.conductor_id, { conductor_id: d.conductor_id, conductor_nombre: d.conductor_nombre, territorios: [] });
            porConductor.get(d.conductor_id).territorios.push({
                id: t.id, numero: t.numero, nombre: t.nombre, cantidad_manzanas: t.cantidad_manzanas,
                ...avanceDesde(t, bitacora.get(t.id), entrega)
            });
        }
        const conductores = [...porConductor.values()];
        const todos = conductores.flatMap(c => c.territorios);
        const terminados = todos.filter(t => t.terminado).length;
        return {
            ...cab,
            fecha_entrega: entrega,
            fecha_limite: limite,
            conductores,
            total_territorios: todos.length,
            terminados,
            porcentaje: todos.length ? Math.round((terminados / todos.length) * 100) : 0,
            dias_restantes: Math.round((Date.parse(limite + 'T00:00:00Z') - Date.parse(hoy + 'T00:00:00Z')) / 86400000),
            vencido: hoy > limite && terminados < todos.length
        };
    });
}

// Lista de repartos, el más reciente primero
router.get('/api/repartos', async (req, res) => {
    try {
        res.json(await repartosConDetalle(req.query.limite));
    } catch (e) { console.error(e); res.status(500).json(msgErr('No se pudo leer el reparto de territorios.')); }
});

// Propuesta de reparto. No guarda nada: se devuelve para revisarla y corregirla.
router.post('/api/repartos/propuesta', async (req, res) => {
    try {
        const entrega = soloFecha(req.body.fecha_entrega) || hoyYMD();
        const pedidos = Array.isArray(req.body.conductores) ? req.body.conductores : [];
        if (!pedidos.length) return res.status(400).json(msgErr('Elige al menos un conductor.'));

        const [conductores] = await pool.query('SELECT id, nombre, nombre_corto, activo FROM conductores');
        const condPorId = new Map(conductores.map(c => [c.id, c]));
        const cupos = pedidos
            .map(p => ({ id: Number(p.id), cantidad: Math.max(0, Math.min(20, Number(p.cantidad) || 0)) }))
            .filter(p => p.cantidad > 0 && condPorId.has(p.id));
        if (!cupos.length) return res.status(400).json(msgErr('Ningún conductor válido con territorios que repartir.'));

        const [territorios] = await pool.query('SELECT id, numero, nombre, cantidad_manzanas FROM territorios WHERE activo = 1');
        const bitacora = await leerBitacora();

        // Lo que sigue en manos de alguien no se vuelve a repartir: el reparto anterior entero,
        // más cualquier territorio sin terminar de repartos todavía dentro de plazo.
        const anteriores = await repartosConDetalle(3);
        const bloqueados = new Set();
        const motivo = new Map();
        anteriores.forEach((r, i) => {
            for (const c of r.conductores) for (const t of c.territorios) {
                const sigueFuera = i === 0 || !t.terminado;
                if (sigueFuera) { bloqueados.add(t.id); if (!motivo.has(t.id)) motivo.set(t.id, `reparto n.º ${r.numero} (${r.fecha_entrega})`); }
            }
        });

        const info = new Map(territorios.map(t => [t.id, estadoGeneral(t, bitacora.get(t.id))]));
        // Antigüedad: lo que nunca se predicó va primero; luego, el cierre más viejo
        const antiguedad = (t) => {
            const e = info.get(t.id);
            if (e.nunca) return '0000-00-00';
            return e.ultimoCierre || e.ultimo || '0000-00-00';
        };

        const usados = new Set();
        const propuesta = [];
        const avisos = [];

        // 1) Continuaciones: lo que un conductor dejó a medias vuelve a sus manos
        for (const cupo of cupos) {
            const c = condPorId.get(cupo.id);
            const suyos = territorios
                .filter(t => !bloqueados.has(t.id) && !usados.has(t.id))
                .filter(t => { const e = info.get(t.id); return e.enCurso && e.ultimoConductorId === c.id; })
                .sort((a, b) => antiguedad(a).localeCompare(antiguedad(b)))
                .slice(0, cupo.cantidad);
            const lista = suyos.map(t => ({ ...t, motivo: 'Lo dejó a medias' }));
            suyos.forEach(t => usados.add(t.id));
            propuesta.push({ conductor_id: c.id, conductor_nombre: c.nombre, territorios: lista });
        }

        // 2) El resto se llena con bloques de números seguidos, empezando por los más antiguos
        const libres = () => territorios
            .filter(t => !bloqueados.has(t.id) && !usados.has(t.id))
            .sort((a, b) => numeroTerr(a) - numeroTerr(b));

        for (const fila of propuesta) {
            const cupo = cupos.find(c => c.id === fila.conductor_id);
            let faltan = cupo.cantidad - fila.territorios.length;
            if (faltan <= 0) continue;
            const disponibles = libres();
            if (!disponibles.length) break;
            // Se mira cada tramo posible de "faltan" territorios seguidos y se queda el más antiguo.
            // Entre los tramos se prefieren los compactos: de poco sirve "juntos" si van del 70 al 85.
            const tramos = [];
            for (let i = 0; i + faltan <= disponibles.length; i++) {
                const tramo = disponibles.slice(i, i + faltan);
                const anchura = numeroTerr(tramo[tramo.length - 1]) - numeroTerr(tramo[0]) + 1;
                tramos.push({ tramo, anchura, clave: tramo.map(antiguedad).sort()[0] });   // manda el más olvidado del tramo
            }
            const compactos = tramos.filter(x => x.anchura <= faltan + 2);
            const candidatos = compactos.length ? compactos : tramos;
            let mejor = null, mejorClave = null;
            for (const x of candidatos) {
                if (mejorClave === null || x.clave < mejorClave) { mejorClave = x.clave; mejor = x.tramo; }
            }
            if (!mejor) mejor = disponibles.slice(0, faltan);
            for (const t of mejor) {
                usados.add(t.id);
                const e = info.get(t.id);
                fila.territorios.push({ ...t, motivo: e.nunca ? 'Nunca predicado' : (e.enCurso ? 'Quedó en curso' : `Último cierre: ${e.ultimoCierre || '—'}`) });
            }
        }

        for (const fila of propuesta) {
            const cupo = cupos.find(c => c.id === fila.conductor_id);
            if (fila.territorios.length < cupo.cantidad) avisos.push(`A ${fila.conductor_nombre} solo le tocan ${fila.territorios.length} de ${cupo.cantidad}: ya no quedan territorios libres.`);
        }

        res.json({
            fecha_entrega: entrega,
            numero: (anteriores[0] ? anteriores[0].numero : 0) + 1,
            propuesta,
            avisos,
            apartados: [...bloqueados].map(id => ({ id, motivo: motivo.get(id) })),
            libres_restantes: libres().length
        });
    } catch (e) { console.error(e); res.status(500).json(msgErr('No se pudo armar la propuesta.')); }
});

function leerDetalle(body) {
    const filas = [];
    for (const c of (Array.isArray(body.conductores) ? body.conductores : [])) {
        const ids = Array.isArray(c.territorios) ? c.territorios : [];
        ids.forEach((t, i) => {
            const terrId = Number(t && t.id !== undefined ? t.id : t);
            if (terrId > 0) filas.push([Number(c.conductor_id) || 0, String(c.conductor_nombre || '').slice(0, 150), terrId, i]);
        });
    }
    return filas;
}

router.post('/api/repartos', async (req, res) => {
    try {
        const entrega = soloFecha(req.body.fecha_entrega) || hoyYMD();
        const plazo = Math.max(1, Math.min(365, Number(req.body.plazo_dias) || 30));
        const limite = soloFecha(req.body.fecha_limite) || sumarDias(entrega, plazo);
        const filas = leerDetalle(req.body);
        if (!filas.length) return res.status(400).json(msgErr('El reparto no tiene ningún territorio.'));
        const repetidos = filas.map(f => f[2]).filter((v, i, a) => a.indexOf(v) !== i);
        if (repetidos.length) return res.status(400).json(msgErr('Un mismo territorio no puede ir a dos conductores.'));

        const [[ult]] = await pool.query('SELECT COALESCE(MAX(numero), 0) n FROM repartos_territorio');
        const numero = Number(req.body.numero) > 0 ? Number(req.body.numero) : ult.n + 1;
        const [r] = await pool.query('INSERT INTO repartos_territorio (numero, fecha_entrega, fecha_limite, nota, creado_por) VALUES (?, ?, ?, ?, ?)',
            [numero, entrega, limite, String(req.body.nota || '').slice(0, 200), req.user ? req.user.id : null]);
        await pool.query('INSERT INTO reparto_territorios (conductor_id, conductor_nombre, territorio_id, orden, reparto_id) VALUES ?',
            [filas.map(f => [...f, r.insertId])]);
        res.json({ id: r.insertId, numero, fecha_entrega: entrega, fecha_limite: limite, territorios: filas.length });
    } catch (e) { console.error(e); res.status(500).json(msgErr('No se pudo guardar el reparto.')); }
});

router.put('/api/repartos/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        const [[existe]] = await pool.query('SELECT * FROM repartos_territorio WHERE id = ?', [id]);
        if (!existe) return res.status(404).json(msgErr('Ese reparto ya no está.'));
        const entrega = soloFecha(req.body.fecha_entrega) || soloFecha(existe.fecha_entrega);
        const limite = soloFecha(req.body.fecha_limite) || soloFecha(existe.fecha_limite);
        const filas = leerDetalle(req.body);
        if (!filas.length) return res.status(400).json(msgErr('El reparto no tiene ningún territorio.'));
        const repetidos = filas.map(f => f[2]).filter((v, i, a) => a.indexOf(v) !== i);
        if (repetidos.length) return res.status(400).json(msgErr('Un mismo territorio no puede ir a dos conductores.'));

        await pool.query('UPDATE repartos_territorio SET fecha_entrega = ?, fecha_limite = ?, nota = ? WHERE id = ?',
            [entrega, limite, String(req.body.nota ?? existe.nota ?? '').slice(0, 200), id]);
        await pool.query('DELETE FROM reparto_territorios WHERE reparto_id = ?', [id]);
        await pool.query('INSERT INTO reparto_territorios (conductor_id, conductor_nombre, territorio_id, orden, reparto_id) VALUES ?',
            [filas.map(f => [...f, id])]);
        res.json({ id, territorios: filas.length });
    } catch (e) { console.error(e); res.status(500).json(msgErr('No se pudo guardar el reparto.')); }
});

router.delete('/api/repartos/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);
        await pool.query('DELETE FROM reparto_territorios WHERE reparto_id = ?', [id]);
        await pool.query('DELETE FROM repartos_territorio WHERE id = ?', [id]);
        res.json({ ok: true });
    } catch (e) { console.error(e); res.status(500).json(msgErr('No se pudo borrar el reparto.')); }
});

module.exports = router;
