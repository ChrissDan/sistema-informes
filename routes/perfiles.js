const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../lib/db');
const { msgErr } = require('../lib/constantes');
const { soloAdmin, firmarPin, invalidarAuth, MINUTOS_PIN } = require('../lib/auth');
const { NIVELES, MODULOS, limpiarPermisos, nivelDe, CLAVES, soloPropios } = require('../lib/permisos');

const router = express.Router();
const falla = (res, error) => res.status(500).json({ ok: false, msg: msgErr(error) });
const rechaza = (res, msg, extra) => res.status(400).json({ ok: false, msg, ...extra });

// --- QUIÉN SOY: perfil, alcance y nivel de cada permiso ---
router.get('/api/yo', async (req, res) => {
    try {
        const [[u]] = await pool.query('SELECT nombre, correo, pin_hash FROM usuarios WHERE id = ?', [req.user.id]);
        res.json({
            id: req.user.id, nombre: u.nombre, correo: u.correo, grupo: req.user.grupo,
            perfil: req.user.perfil, propio: req.user.propio, debeCambiarClave: req.user.debeCambiarClave, esSuper: req.user.esSuper, global: req.user.global, tienePin: Boolean(u.pin_hash),
            permisos: Object.fromEntries(CLAVES.map(c => [c, nivelDe(req.user, c)]))
        });
    } catch (error) { falla(res, error); }
});

// --- PIN DE AUTORIZACIÓN (cada usuario el suyo) ---
const MAX_FALLOS = 5, BLOQUEO_MS = 5 * 60 * 1000;

// Crear o cambiar el PIN: se confirma con la contraseña de inicio de sesión
router.post('/api/pin', async (req, res) => {
    const pin = String(req.body.pin || '');
    if (!/^\d{4,6}$/.test(pin)) return rechaza(res, 'El PIN debe tener de 4 a 6 números.');
    try {
        const [[u]] = await pool.query('SELECT password, pin_fallos, pin_bloqueado FROM usuarios WHERE id = ?', [req.user.id]);
        if (Number(u.pin_bloqueado) > Date.now()) return rechaza(res, 'Demasiados intentos. Espera unos minutos.');
        if (!await bcrypt.compare(String(req.body.password || ''), u.password)) {
            await contarFallo(req.user.id, u.pin_fallos);
            return rechaza(res, 'La contraseña no es correcta.');
        }
        await pool.query('UPDATE usuarios SET pin_hash = ?, pin_fallos = 0, pin_bloqueado = 0 WHERE id = ?', [await bcrypt.hash(pin, 10), req.user.id]);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

async function contarFallo(id, previos) {
    const fallos = Number(previos || 0) + 1;
    const bloquear = fallos >= MAX_FALLOS;
    await pool.query('UPDATE usuarios SET pin_fallos = ?, pin_bloqueado = ? WHERE id = ?', [bloquear ? 0 : fallos, bloquear ? Date.now() + BLOQUEO_MS : 0, id]);
    return bloquear;
}

// Activar: devuelve un permiso temporal para las acciones "con PIN"
router.post('/api/pin/activar', async (req, res) => {
    try {
        const [[u]] = await pool.query('SELECT pin_hash, pin_fallos, pin_bloqueado FROM usuarios WHERE id = ?', [req.user.id]);
        if (!u.pin_hash) return rechaza(res, 'Todavía no has creado tu PIN.', { pin: 'crear' });
        if (Number(u.pin_bloqueado) > Date.now()) return rechaza(res, 'PIN bloqueado por varios intentos fallidos. Espera unos minutos.');
        if (!await bcrypt.compare(String(req.body.pin || ''), u.pin_hash)) {
            const bloqueado = await contarFallo(req.user.id, u.pin_fallos);
            return rechaza(res, bloqueado ? 'PIN bloqueado 5 minutos por varios intentos fallidos.' : 'PIN incorrecto.');
        }
        await pool.query('UPDATE usuarios SET pin_fallos = 0, pin_bloqueado = 0 WHERE id = ?', [req.user.id]);
        res.json({ ok: true, token: firmarPin(req.user.id), minutos: MINUTOS_PIN });
    } catch (error) { falla(res, error); }
});

// --- MI CONTRASEÑA ---
router.post('/api/mi-clave', async (req, res) => {
    const actual = String(req.body.actual || ''), nueva = String(req.body.nueva || '');
    if (nueva.length < 6) return rechaza(res, 'La contraseña nueva debe tener al menos 6 caracteres.');
    if (nueva.trim() === actual.trim()) return rechaza(res, 'La contraseña nueva debe ser distinta de la actual.');
    try {
        const [[u]] = await pool.query('SELECT password, pin_fallos, pin_bloqueado FROM usuarios WHERE id = ?', [req.user.id]);
        if (Number(u.pin_bloqueado) > Date.now()) return rechaza(res, 'Demasiados intentos. Espera unos minutos.');
        if (!await bcrypt.compare(actual, u.password) && !await bcrypt.compare(actual.trim(), u.password)) {
            await contarFallo(req.user.id, u.pin_fallos);
            return rechaza(res, 'La contraseña actual no es correcta.');
        }
        await pool.query('UPDATE usuarios SET password = ?, debe_cambiar_clave = 0, pin_fallos = 0, pin_bloqueado = 0 WHERE id = ?', [await bcrypt.hash(nueva, 10), req.user.id]);
        invalidarAuth(req.user.id);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

// --- PERFILES ---
router.get('/api/perfiles', async (req, res) => {
    try {
        const [rows] = await pool.query(`SELECT p.id, p.nombre, p.alcance, p.es_super, p.permisos,
            (SELECT COUNT(*) FROM usuarios u WHERE u.perfil_id = p.id) AS usuarios
            FROM perfiles p ORDER BY p.id ASC`);
        const perfiles = rows.map(r => {
            let permisos = {};
            try { permisos = JSON.parse(r.permisos); } catch (e) { /* queda todo oculto */ }
            return { id: r.id, nombre: r.nombre, alcance: r.alcance, es_super: Boolean(r.es_super), usuarios: Number(r.usuarios), permisos: limpiarPermisos(permisos) };
        });
        res.json({ perfiles, modulos: MODULOS, niveles: NIVELES });
    } catch (error) { falla(res, error); }
});

async function validarPerfil(body, idActual) {
    const nombre = String(body.nombre || '').trim().replace(/\s+/g, ' ');
    if (!nombre) return { error: 'El nombre del perfil es obligatorio.' };
    if (nombre.length > 60) return { error: 'El nombre es demasiado largo.' };
    const [otros] = await pool.query('SELECT id, nombre FROM perfiles');
    if (otros.some(o => o.id !== idActual && String(o.nombre).toLowerCase() === nombre.toLowerCase())) return { error: 'Ya existe un perfil con ese nombre.' };
    const alcance = ['GRUPO', 'PROPIO'].includes(body.alcance) ? body.alcance : 'TODOS';
    return { nombre, alcance, permisos: JSON.stringify((alcance === 'PROPIO' ? soloPropios : limpiarPermisos)(body.permisos)) };
}

router.post('/api/perfiles', soloAdmin, async (req, res) => {
    try {
        const v = await validarPerfil(req.body, 0); if (v.error) return rechaza(res, v.error);
        await pool.query('INSERT INTO perfiles (nombre, alcance, es_super, permisos) VALUES (?, ?, 0, ?)', [v.nombre, v.alcance, v.permisos]);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

async function perfilEditable(res, id) {
    const [[p]] = await pool.query('SELECT id, es_super, alcance FROM perfiles WHERE id = ?', [id]);
    if (!p) { res.status(404).json({ ok: false, msg: 'El perfil no existe.' }); return null; }
    if (p.es_super) { rechaza(res, 'El perfil Super Admin no se puede modificar ni eliminar.'); return null; }
    return p;
}

router.put('/api/perfiles/:id', soloAdmin, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    try {
        const actual = await perfilEditable(res, id); if (!actual) return;
        const v = await validarPerfil(req.body, id); if (v.error) return rechaza(res, v.error);
        // Cambiar el alcance con usuarios dentro los dejaría sin grupo (o con uno que no corresponde)
        if (v.alcance !== actual.alcance) {
            const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM usuarios WHERE perfil_id = ?', [id]);
            if (Number(n)) return rechaza(res, 'No se puede cambiar el alcance: hay usuarios con este perfil. Cámbiales de perfil primero.');
        }
        await pool.query('UPDATE perfiles SET nombre = ?, alcance = ?, permisos = ? WHERE id = ?', [v.nombre, v.alcance, v.permisos, id]);
        invalidarAuth();
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

router.delete('/api/perfiles/:id', soloAdmin, async (req, res) => {
    const id = parseInt(req.params.id, 10);
    try {
        if (!await perfilEditable(res, id)) return;
        const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM usuarios WHERE perfil_id = ?', [id]);
        if (Number(n)) return rechaza(res, 'Hay usuarios con este perfil. Cámbiales de perfil antes de eliminarlo.');
        await pool.query('DELETE FROM perfiles WHERE id = ?', [id]);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

module.exports = router;
