const express = require('express');
const pool = require('../lib/db');
const { msgErr, MESES_ORDER, ordenMesSQL, PRIV_CON_HORAS, metaHorasPriv } = require('../lib/constantes');
const { getMesActivo } = require('../lib/mes');
const { exigir } = require('../lib/auth');

// --- MI SERVICIO ---
// Todo lo de aquí es de quien ha iniciado sesión: el usuario y su publicador salen del token, nunca del navegador.
const router = express.Router();
const falla = (res, error) => res.status(500).json({ ok: false, msg: msgErr(error) });
const rechaza = (res, msg, estado = 400) => res.status(estado).json({ ok: false, msg });

const miPublicador = async (usuarioId) => (await pool.query(
    'SELECT p.id, p.nombre, p.grupo, p.priv1, p.priv2, p.priv3 FROM usuarios u JOIN publicadores p ON p.id = u.publicador_id WHERE u.id = ?', [usuarioId]))[0][0];
const SIN_VINCULO = 'Tu usuario no está vinculado a un publicador. Pide que lo vinculen en Usuarios.';

async function mesCerrado(mes, anio) {
    const [r] = await pool.query('SELECT 1 FROM cierres WHERE mes = ? AND anio_servicio = ?', [mes, anio]);
    return r.length > 0;
}

// El año de servicio 2027 va de septiembre 2026 a agosto 2027: devuelve 'AAAA-MM' del calendario
function mesCalendario(mes, anioServicio) {
    const i = MESES_ORDER.indexOf(mes);
    return `${i >= 8 ? Number(anioServicio) - 1 : Number(anioServicio)}-${String(i + 1).padStart(2, '0')}`;
}

// --- MI INFORME ---
const CAMPOS_INFORME = 'mes, anio_servicio, predico, horas, cursos, comentarios';

router.get('/api/servicio/informe', async (req, res) => {
    try {
        const pub = await miPublicador(req.user.id);
        if (!pub) return res.json({ ok: true, publicador: null, msg: SIN_VINCULO });
        const act = await getMesActivo(pool);
        const [[informe]] = await pool.query(`SELECT ${CAMPOS_INFORME} FROM informes WHERE publicador_id = ? AND mes = ? AND anio_servicio = ?`, [pub.id, act.mes, act.anio_servicio]);
        const anio = /^\d{4}$/.test(req.query.anio_servicio) ? req.query.anio_servicio : act.anio_servicio;
        const [historial] = await pool.query(`SELECT ${CAMPOS_INFORME} FROM informes WHERE publicador_id = ? AND anio_servicio = ? ORDER BY ${ordenMesSQL('mes')} DESC`, [pub.id, anio]);
        const privilegio = String(pub.priv3 || '').trim().toUpperCase();
        const [[h]] = await pool.query("SELECT COALESCE(SUM(minutos), 0) AS minutos FROM horas_servicio WHERE usuario_id = ? AND DATE_FORMAT(fecha, '%Y-%m') = ?", [req.user.id, mesCalendario(act.mes, act.anio_servicio)]);
        const [[e]] = await pool.query("SELECT COUNT(*) AS n FROM estudios WHERE usuario_id = ? AND estado = 'ACTIVO'", [req.user.id]);
        res.json({
            sugerido: { minutos: Number(h.minutos), cursos: Number(e.n) },
            ok: true, publicador: { nombre: pub.nombre, grupo: pub.grupo },
            mes: act.mes, anio_servicio: act.anio_servicio, cerrado: await mesCerrado(act.mes, act.anio_servicio),
            conHoras: PRIV_CON_HORAS.includes(privilegio), meta: metaHorasPriv(privilegio), informe: informe || null, historial
        });
    } catch (error) { falla(res, error); }
});

// Registra o corrige el informe del mes activo, mientras el mes no esté cerrado
router.post('/api/servicio/informe', async (req, res) => {
    const { predico, comentarios } = req.body || {};
    if (predico !== 'SI' && predico !== 'NO') return rechaza(res, 'Indica si participaste en el ministerio.');
    const cursos = predico === 'SI' ? Number(req.body.cursos || 0) : 0;
    if (!Number.isInteger(cursos) || cursos < 0 || cursos > 99) return rechaza(res, 'El número de cursos bíblicos no es válido.');
    const texto = String(comentarios || '').trim().slice(0, 500);
    try {
        const pub = await miPublicador(req.user.id);
        if (!pub) return rechaza(res, SIN_VINCULO);
        const act = await getMesActivo(pool);
        // Si cambió el mes con la pantalla abierta, no se guarda en el mes equivocado
        if (req.body.mes !== act.mes || String(req.body.anio_servicio) !== act.anio_servicio) return rechaza(res, 'El mes del informe cambió. Vuelve a abrir la pantalla.');
        if (await mesCerrado(act.mes, act.anio_servicio)) return rechaza(res, `El informe de ${act.mes} ya está cerrado.`);

        const privilegio = String(pub.priv3 || '').trim().toUpperCase();
        const horas = predico === 'SI' && PRIV_CON_HORAS.includes(privilegio) ? Number(req.body.horas || 0) : 0;
        if (!Number.isFinite(horas) || horas < 0 || horas > 744) return rechaza(res, 'Las horas no son válidas.');
        if (predico === 'SI' && PRIV_CON_HORAS.includes(privilegio) && horas <= 0) return rechaza(res, 'Anota tus horas del mes.');
        const meta = metaHorasPriv(privilegio);
        if (predico === 'SI' && meta && horas < meta) return rechaza(res, `La meta es de ${meta} horas. Habla con tu superintendente de grupo para registrar menos.`);

        const [[previo]] = await pool.query('SELECT id, credito_hrs FROM informes WHERE publicador_id = ? AND mes = ? AND anio_servicio = ?', [pub.id, act.mes, act.anio_servicio]);
        if (previo) {
            // El crédito de horas lo pone quien administra; se conserva y debe seguir dentro del límite
            if (Number(previo.credito_hrs) > Math.max(0, 55 - horas)) return rechaza(res, 'Con esas horas se pasa el límite de tu crédito de horas. Habla con tu superintendente.');
            await pool.query('UPDATE informes SET predico = ?, horas = ?, cursos = ?, comentarios = ? WHERE id = ?', [predico, horas, cursos, texto, previo.id]);
        } else {
            await pool.query(`INSERT INTO informes (mes, grupo, publicador_id, publicador_nombre, priv1, priv2, priv3, horas, cursos, predico, comentarios, credito_hrs, anio_servicio) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
                [act.mes, pub.grupo, pub.id, pub.nombre, pub.priv1, pub.priv2, pub.priv3, horas, cursos, predico, texto, act.anio_servicio]);
        }
        res.json({ ok: true });
    } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') return rechaza(res, 'Ya existe un informe de este mes.');
        falla(res, error);
    }
});

// --- REGISTROS PRIVADOS (no en casa, horas, revisitas y cursos) ---
// Todos funcionan igual: cada consulta filtra por el usuario de la sesión.
const texto = (max) => ({ tipo: 'texto', max });
const FECHA = { tipo: 'fecha' };
const FECHA_HORA = { tipo: 'fechaHora' };
const PERSONA = { nombre: texto(100), direccion: texto(150), ubicacion: texto(300), telefono: texto(20) };
const DIAS = ['', 'LUNES', 'MARTES', 'MIÉRCOLES', 'JUEVES', 'VIERNES', 'SÁBADO', 'DOMINGO'];
const fechaValida = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

const TIPOS = {
    'no-en-casa': {
        tabla: 'no_en_casa', orden: 'fecha DESC, id DESC', extra: 'terminado',
        campos: { fecha: FECHA, territorio: texto(20), manzana: texto(20), calle: texto(120), numero_casa: texto(20), numero_medidor: texto(30), ubicacion: texto(300), descripcion: texto(500), visita1: FECHA, visita2: FECHA, visita3: FECHA },
        revisar: (d) => !d.fecha ? 'La fecha es obligatoria.' : (!d.calle && !d.numero_medidor && !d.ubicacion ? 'Anota la calle, el número de medidor o la ubicación.' : null),
        // Una dirección nueva sigue el estado de su registro: si ya estaba terminado, entra como terminada
        completar: async (d, usuarioId) => { d.terminado = await registroTerminado(usuarioId, d); return null; }
    },
    horas: {
        tabla: 'horas_servicio', orden: 'fecha DESC, id DESC',
        campos: { fecha: FECHA, minutos: { tipo: 'entero', min: 1, max: 1440 }, nota: texto(300), cursos: { tipo: 'lista' } },
        revisar: (d) => !d.fecha ? 'La fecha es obligatoria.' : null,
        // Los cursos se guardan con su nombre, para que el historial no cambie si luego se borra el curso
        completar: async (d, usuarioId) => {
            const ids = d.cursos.map(c => c.estudio_id);
            if (new Set(ids).size !== ids.length) return 'Un curso solo puede estar una vez en el mismo registro.';
            if (!ids.length) { d.cursos = null; return null; }
            const [filas] = await pool.query('SELECT id, nombre FROM estudios WHERE usuario_id = ? AND id IN (?)', [usuarioId, ids]);
            if (filas.length !== ids.length) return 'Uno de los cursos ya no existe.';
            d.cursos = JSON.stringify(d.cursos.map(c => ({ estudio_id: c.estudio_id, nombre: filas.find(f => f.id === c.estudio_id).nombre, avance: c.avance })));
            return null;
        },
        salida: (fila) => { let lista = []; try { lista = JSON.parse(fila.cursos) || []; } catch (e) { /* sin cursos */ } return { ...fila, cursos: lista }; }
    },
    revisitas: {
        tabla: 'revisitas', orden: 'proxima IS NULL, proxima ASC, fecha DESC, id DESC',
        campos: { ...PERSONA, fecha: FECHA, tema: texto(500), pregunta: texto(300), proxima: FECHA_HORA },
        revisar: (d) => !d.nombre && !d.direccion ? 'Anota el nombre o la dirección.' : null
    },
    estudios: {
        tabla: 'estudios', orden: 'estado ASC, nombre ASC',
        campos: { ...PERSONA, publicacion: texto(100), leccion: texto(50), dia: { tipo: 'opcion', opciones: DIAS }, hora: { tipo: 'hora' }, estado: { tipo: 'opcion', opciones: ['ACTIVO', 'SUSPENDIDO'] } },
        revisar: (d) => !d.nombre ? 'Anota el nombre.' : null
    }
};

function validar({ campos, revisar }, body) {
    const d = {};
    for (const [campo, regla] of Object.entries(campos)) {
        if (regla.tipo === 'lista') {
            const crudo = body && Array.isArray(body[campo]) ? body[campo] : [];
            if (crudo.length > 20) return { error: 'Son demasiados cursos en un mismo registro.' };
            d[campo] = [];
            for (const x of crudo) {
                const id = Number(x && x.estudio_id), avance = String((x && x.avance) ?? '').trim();
                if (!Number.isInteger(id) || id <= 0) return { error: 'Elige el curso en cada fila.' };
                if (avance.length > 100) return { error: 'El avance es demasiado largo (máximo 100 letras).' };
                d[campo].push({ estudio_id: id, avance });
            }
            continue;
        }
        const v = String((body && body[campo]) ?? '').trim();
        const etiqueta = campo.replace('_', ' ');
        if (regla.tipo === 'texto') { if (v.length > regla.max) return { error: `El campo ${etiqueta} es demasiado largo.` }; d[campo] = v; }
        else if (regla.tipo === 'fecha') { if (v && !fechaValida(v)) return { error: 'Hay una fecha no válida.' }; d[campo] = v || null; }
        else if (regla.tipo === 'fechaHora') {
            if (v && !(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(v) && fechaValida(v.slice(0, 10)))) return { error: 'La fecha de la próxima visita no es válida.' };
            d[campo] = v ? v.replace('T', ' ') : null;
        } else if (regla.tipo === 'hora') { if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return { error: 'La hora no es válida.' }; d[campo] = v; }
        else if (regla.tipo === 'opcion') { d[campo] = v || regla.opciones[0]; if (!regla.opciones.includes(d[campo])) return { error: `El valor de ${etiqueta} no es válido.` }; }
        else { const n = Number(v); if (!Number.isInteger(n) || n < regla.min || n > regla.max) return { error: campo === 'minutos' ? 'Anota el tiempo (hasta 24 horas).' : `El campo ${etiqueta} no es válido.` }; d[campo] = n; }
    }
    // Se muestra como enlace: solo se aceptan direcciones web
    if (d.ubicacion && !/^https:\/\/\S+$/i.test(d.ubicacion)) return { error: 'La ubicación debe ser un enlace de Maps (empieza con https://).' };
    if (d.telefono && !/^\+?[\d ]{6,20}$/.test(d.telefono)) return { error: 'El teléfono no es válido.' };
    const error = revisar(d);
    return error ? { error } : { datos: d };
}

// Un registro de "no en casa" son todas las direcciones del mismo día y territorio
// (dentro van sus manzanas, y en cada manzana sus calles con sus casas)
const LUGAR = 'usuario_id = ? AND fecha = ? AND territorio = ?';
const datosLugar = (usuarioId, d) => [usuarioId, d.fecha, String(d.territorio ?? '')];
async function registroTerminado(usuarioId, d) {
    const [[g]] = await pool.query(`SELECT MIN(terminado) AS t FROM no_en_casa WHERE ${LUGAR}`, datosLugar(usuarioId, d));
    return Number(g && g.t) === 1 ? 1 : 0;
}

const columnasDe = (campos) => Object.entries(campos).map(([c, r]) =>
    r.tipo === 'fecha' ? `DATE_FORMAT(${c}, '%Y-%m-%d') AS ${c}` : (r.tipo === 'fechaHora' ? `DATE_FORMAT(${c}, '%Y-%m-%dT%H:%i') AS ${c}` : c)).join(', ');

async function insertar(db, tabla, usuarioId, datos) {
    const columnas = Object.keys(datos);
    const [r] = await db.query(`INSERT INTO ${tabla} (usuario_id, ${columnas.join(', ')}) VALUES (?, ${columnas.map(() => '?').join(', ')})`, [usuarioId, ...Object.values(datos)]);
    return r.insertId;
}

const NO_EXISTE = 'El registro no existe.';
for (const [ruta, tipo] of Object.entries(TIPOS)) {
    const base = `/api/servicio/${ruta}`, { tabla, campos, orden } = tipo;

    router.get(base, async (req, res) => {
        try {
            // Se ordena por las columnas de la tabla (no por el texto ya formateado)
            const [rows] = await pool.query(`SELECT id, ${columnasDe(campos)}${tipo.extra ? ', ' + tipo.extra : ''} FROM ${tabla} t WHERE usuario_id = ? ORDER BY ${orden.replace(/\b(fecha|proxima|estado|nombre|id)\b/g, 't.$1')}`, [req.user.id]);
            res.json(tipo.salida ? rows.map(tipo.salida) : rows);
        } catch (error) { falla(res, error); }
    });

    router.post(base, async (req, res) => {
        const v = validar(tipo, req.body); if (v.error) return rechaza(res, v.error);
        try { const aviso = tipo.completar && await tipo.completar(v.datos, req.user.id); if (aviso) return rechaza(res, aviso); await insertar(pool, tabla, req.user.id, v.datos); res.json({ ok: true }); }
        catch (error) { falla(res, error); }
    });

    router.put(`${base}/:id`, async (req, res) => {
        const v = validar(tipo, req.body); if (v.error) return rechaza(res, v.error);
        try {
            const aviso = tipo.completar && await tipo.completar(v.datos, req.user.id); if (aviso) return rechaza(res, aviso);
            const [r] = await pool.query(`UPDATE ${tabla} SET ${Object.keys(v.datos).map(c => `${c} = ?`).join(', ')} WHERE id = ? AND usuario_id = ?`,
                [...Object.values(v.datos), req.params.id, req.user.id]);
            if (!r.affectedRows) return rechaza(res, NO_EXISTE, 404);
            res.json({ ok: true });
        } catch (error) { falla(res, error); }
    });

    router.delete(`${base}/:id`, async (req, res) => {
        try {
            const [r] = await pool.query(`DELETE FROM ${tabla} WHERE id = ? AND usuario_id = ?`, [req.params.id, req.user.id]);
            if (!r.affectedRows) return rechaza(res, NO_EXISTE, 404);
            if (tabla === 'estudios') await pool.query('DELETE FROM estudio_sesiones WHERE estudio_id = ? AND usuario_id = ?', [req.params.id, req.user.id]);
            res.json({ ok: true });
        } catch (error) { falla(res, error); }
    });
}

// Da por terminado un registro completo (o lo reabre para seguir agregando)
router.post('/api/servicio/no-en-casa/terminar', async (req, res) => {
    const d = req.body || {};
    if (!fechaValida(String(d.fecha || ''))) return rechaza(res, 'La fecha no es válida.');
    try {
        const [r] = await pool.query(`UPDATE no_en_casa SET terminado = ? WHERE ${LUGAR}`, [d.terminado ? 1 : 0, ...datosLugar(req.user.id, d)]);
        if (!r.affectedRows) return rechaza(res, 'Ese registro ya no existe.', 404);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

// Número, nombre y cuántas manzanas tiene cada territorio, para elegirlos en "No en casa"
router.get('/api/servicio/territorios', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT numero, nombre, cantidad_manzanas FROM territorios WHERE activo = 1 ORDER BY CAST(numero AS UNSIGNED) ASC, numero ASC');
        res.json(rows);
    } catch (error) { falla(res, error); }
});

// Privilegio y meta mensual que se muestran en Horas (solo orientativos)
const META_EN_HORAS = { 'REG': 50 };   // los auxiliares siguen la meta del informe (metaHorasPriv)
router.get('/api/servicio/meta', async (req, res) => {
    try {
        const pub = await miPublicador(req.user.id);
        const privilegio = String((pub && pub.priv3) || '').trim().toUpperCase();
        res.json({ ok: true, privilegio, meta: META_EN_HORAS[privilegio] ?? metaHorasPriv(privilegio) });
    } catch (error) { falla(res, error); }
});

// --- SESIONES DE UN ESTUDIO ---
const miEstudio = async (req) => (await pool.query('SELECT id FROM estudios WHERE id = ? AND usuario_id = ?', [req.params.id, req.user.id]))[0][0];

router.get('/api/servicio/estudios/:id/sesiones', async (req, res) => {
    try {
        if (!await miEstudio(req)) return rechaza(res, NO_EXISTE, 404);
        const [rows] = await pool.query(`SELECT id, DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha, nota FROM estudio_sesiones s WHERE estudio_id = ? AND usuario_id = ? ORDER BY s.fecha DESC, s.id DESC`, [req.params.id, req.user.id]);
        res.json(rows);
    } catch (error) { falla(res, error); }
});

// Anota una sesión y, si se indica, deja el estudio en la lección nueva
router.post('/api/servicio/estudios/:id/sesiones', async (req, res) => {
    const fecha = String(req.body.fecha || ''), nota = String(req.body.nota || '').trim(), leccion = String(req.body.leccion || '').trim();
    if (!fechaValida(fecha)) return rechaza(res, 'La fecha es obligatoria.');
    if (nota.length > 500 || leccion.length > 50) return rechaza(res, 'El texto es demasiado largo.');
    try {
        if (!await miEstudio(req)) return rechaza(res, NO_EXISTE, 404);
        await insertar(pool, 'estudio_sesiones', req.user.id, { estudio_id: req.params.id, fecha, nota });
        if (leccion) await pool.query('UPDATE estudios SET leccion = ? WHERE id = ? AND usuario_id = ?', [leccion, req.params.id, req.user.id]);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

router.delete('/api/servicio/estudios/:id/sesiones/:sesion', async (req, res) => {
    try {
        const [r] = await pool.query('DELETE FROM estudio_sesiones WHERE id = ? AND estudio_id = ? AND usuario_id = ?', [req.params.sesion, req.params.id, req.user.id]);
        if (!r.affectedRows) return rechaza(res, NO_EXISTE, 404);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

// Una revisita pasa a ser estudio: lo conversado queda como su primera sesión
router.post('/api/servicio/revisitas/:id/estudio', async (req, res) => {
    if (!exigir(req, res, 'servicio.revisitas')) return;
    let conn;
    try {
        conn = await pool.getConnection();
        await conn.beginTransaction();
        const [[v]] = await conn.query(`SELECT nombre, direccion, ubicacion, telefono, tema, pregunta, DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha FROM revisitas WHERE id = ? AND usuario_id = ?`, [req.params.id, req.user.id]);
        if (!v) { await conn.rollback(); return rechaza(res, NO_EXISTE, 404); }
        const estudio = await insertar(conn, 'estudios', req.user.id, { nombre: v.nombre || v.direccion, direccion: v.direccion, ubicacion: v.ubicacion, telefono: v.telefono });
        const nota = [v.tema, v.pregunta && `Pregunta pendiente: ${v.pregunta}`].filter(Boolean).join('\n').slice(0, 500);
        if (nota) await insertar(conn, 'estudio_sesiones', req.user.id, { estudio_id: estudio, fecha: v.fecha || new Date().toISOString().slice(0, 10), nota });
        await conn.query('DELETE FROM revisitas WHERE id = ? AND usuario_id = ?', [req.params.id, req.user.id]);
        await conn.commit();
        res.json({ ok: true });
    } catch (error) { if (conn) await conn.rollback(); falla(res, error); } finally { if (conn) conn.release(); }
});

module.exports = router;
