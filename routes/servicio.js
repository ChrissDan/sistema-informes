const express = require('express');
const pool = require('../lib/db');
const { msgErr, MESES_ORDER, ordenMesSQL, PRIV_CON_HORAS, metaHorasPriv } = require('../lib/constantes');
const { getMesActivo } = require('../lib/mes');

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
        res.json({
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

// --- NO EN CASA (privado: cada consulta filtra por el usuario de la sesión) ---
// Solo número y nombre, para elegir el territorio en el formulario
router.get('/api/servicio/territorios', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT numero, nombre FROM territorios WHERE activo = 1 ORDER BY CAST(numero AS UNSIGNED) ASC, numero ASC');
        res.json(rows);
    } catch (error) { falla(res, error); }
});

const fechaSql = (col) => `DATE_FORMAT(${col}, '%Y-%m-%d') AS ${col}`;
const FECHAS = ['fecha', 'visita1', 'visita2', 'visita3'];
const TEXTOS = { territorio: 20, manzana: 20, calle: 120, numero_casa: 20, numero_medidor: 30, ubicacion: 300, descripcion: 500 };
const COLUMNAS = [...FECHAS, ...Object.keys(TEXTOS)];

function validarNoEnCasa(body) {
    const d = {};
    for (const [campo, maximo] of Object.entries(TEXTOS)) {
        d[campo] = String((body && body[campo]) || '').trim();
        if (d[campo].length > maximo) return { error: `El campo ${campo.replace('_', ' ')} es demasiado largo.` };
    }
    for (const campo of FECHAS) {
        const valor = String((body && body[campo]) || '');
        if (valor && !(/^\d{4}-\d{2}-\d{2}$/.test(valor) && !Number.isNaN(Date.parse(valor)))) return { error: 'Hay una fecha no válida.' };
        d[campo] = valor || null;
    }
    if (!d.fecha) return { error: 'La fecha es obligatoria.' };
    if (!d.calle && !d.numero_medidor && !d.ubicacion) return { error: 'Anota la calle, el número de medidor o la ubicación.' };
    // Se muestra como enlace: solo se aceptan direcciones web
    if (d.ubicacion && !/^https:\/\/\S+$/i.test(d.ubicacion)) return { error: 'La ubicación debe ser un enlace de Maps (empieza con https://).' };
    return { datos: d };
}

router.get('/api/servicio/no-en-casa', async (req, res) => {
    try {
        const columnas = COLUMNAS.map(c => FECHAS.includes(c) ? fechaSql(c) : c).join(', ');
        const [rows] = await pool.query(`SELECT id, ${columnas} FROM no_en_casa WHERE usuario_id = ? ORDER BY no_en_casa.fecha DESC, id DESC`, [req.user.id]);
        res.json(rows);
    } catch (error) { falla(res, error); }
});

router.post('/api/servicio/no-en-casa', async (req, res) => {
    const v = validarNoEnCasa(req.body); if (v.error) return rechaza(res, v.error);
    try {
        await pool.query(`INSERT INTO no_en_casa (usuario_id, ${COLUMNAS.join(', ')}) VALUES (?, ${COLUMNAS.map(() => '?').join(', ')})`,
            [req.user.id, ...COLUMNAS.map(c => v.datos[c])]);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

router.put('/api/servicio/no-en-casa/:id', async (req, res) => {
    const v = validarNoEnCasa(req.body); if (v.error) return rechaza(res, v.error);
    try {
        const [r] = await pool.query(`UPDATE no_en_casa SET ${COLUMNAS.map(c => `${c} = ?`).join(', ')} WHERE id = ? AND usuario_id = ?`,
            [...COLUMNAS.map(c => v.datos[c]), req.params.id, req.user.id]);
        if (!r.affectedRows) return rechaza(res, 'El registro no existe.', 404);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

router.delete('/api/servicio/no-en-casa/:id', async (req, res) => {
    try {
        const [r] = await pool.query('DELETE FROM no_en_casa WHERE id = ? AND usuario_id = ?', [req.params.id, req.user.id]);
        if (!r.affectedRows) return rechaza(res, 'El registro no existe.', 404);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

module.exports = router;
