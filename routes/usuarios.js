const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../lib/db');
const { msgErr, limpiarTelefono, telefonoValido, MSG_TELEFONO } = require('../lib/constantes');
const { invalidarAuth } = require('../lib/auth');
const { existeGrupo, grupoDelPublicador } = require('../lib/grupos');
const { puedeOtorgar } = require('../lib/permisos');

const router = express.Router();

// --- USUARIOS (el permiso de cada acción se exige en lib/autorizar.js) ---
router.get('/api/usuarios', async (req, res) => {
    try {
        // El teléfono sale del publicador vinculado (fuente única); si no hay vínculo, del propio usuario
        const [rows] = await pool.query(`SELECT u.id, u.nombre, u.grupo, u.correo, u.publicador_id, p.nombre AS publicador_nombre, p.grupo AS publicador_grupo,
            COALESCE(NULLIF(p.telefono, ''), u.telefono) AS telefono,
            u.perfil_id, f.nombre AS perfil, f.alcance, (u.pin_hash IS NOT NULL) AS tiene_pin
            FROM usuarios u LEFT JOIN publicadores p ON p.id = u.publicador_id LEFT JOIN perfiles f ON f.id = u.perfil_id
            ORDER BY u.perfil_id ASC, u.grupo ASC, u.nombre ASC`);
        res.json(rows);
    } catch (error) { res.status(500).json({ error: msgErr(error) }); }
});

// Perfiles disponibles para el formulario de usuario (solo los que quien pregunta puede asignar)
router.get('/api/usuarios/perfiles', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT id, nombre, alcance, es_super, permisos FROM perfiles ORDER BY id ASC');
        res.json(rows.filter(p => puedeOtorgar(req.user, p)).map(p => ({ id: p.id, nombre: p.nombre, alcance: p.alcance })));
    } catch (error) { res.status(500).json({ error: msgErr(error) }); }
});

function validarUsuario(b, { passwordObligatoria }) {
    const nombre = String(b.nombre || '').trim();
    const correo = String(b.correo || '').trim().toLowerCase();
    const perfil_id = parseInt(b.perfil_id, 10);
    if (!nombre) return { error: 'El nombre es obligatorio.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return { error: 'Correo electrónico inválido.' };
    if (!Number.isInteger(perfil_id) || perfil_id < 1) return { error: 'Elige un perfil.' };
    const password = b.password ? String(b.password) : '';
    if ((passwordObligatoria || password) && password.length < 6) return { error: 'La contraseña debe tener al menos 6 caracteres.' };
    const pidRaw = b.publicador_id;
    const publicador_id = (pidRaw === undefined || pidRaw === null || pidRaw === '') ? null : parseInt(pidRaw, 10);
    if (publicador_id !== null && (!Number.isInteger(publicador_id) || publicador_id < 1)) return { error: 'Publicador vinculado inválido.' };
    if (b.telefono !== undefined && !telefonoValido(b.telefono)) return { error: MSG_TELEFONO };
    const telefono = b.telefono === undefined ? undefined : limpiarTelefono(b.telefono);
    return { nombre, correo, perfil_id, grupo: parseInt(b.grupo, 10), password, publicador_id, telefono };
}

const leerPerfil = async (id) => (await pool.query('SELECT id, nombre, alcance, es_super, permisos FROM perfiles WHERE id = ?', [id]))[0][0];

// usuarios.grupo es el alcance de los datos: un grupo, o bien 0 (super admin) / 9 (todos los grupos)
async function grupoSegunPerfil(perfil, grupo, publicadorId) {
    if (perfil.es_super) return { grupo: 0 };
    // "Solo lo suyo": necesita su ficha de publicador; se guarda -1 para que no cuente como encargado de ningún grupo
    if (perfil.alcance === 'PROPIO') return publicadorId ? { grupo: -1 } : { error: 'Vincula este usuario a su publicador.' };
    if (perfil.alcance !== 'GRUPO') return { grupo: 9 };
    const delPublicador = await grupoDelPublicador(publicadorId);
    if (delPublicador) return { grupo: delPublicador };
    if (!Number.isInteger(grupo) || grupo === 0 || grupo === 9 || !await existeGrupo(grupo)) return { error: 'Elige el grupo de este usuario.' };
    return { grupo };
}

// Nadie puede tocar a un usuario cuyo perfil tenga más permisos que el propio
async function puedeAdministrar(req, res, id) {
    const [[u]] = await pool.query('SELECT id, perfil_id FROM usuarios WHERE id = ?', [id]);
    if (!u) { res.status(404).json({ ok: false, msg: 'El usuario no existe.' }); return false; }
    if (!req.user.esSuper && u.perfil_id) {
        const perfil = await leerPerfil(u.perfil_id);
        if (perfil && !puedeOtorgar(req.user, perfil)) { res.status(403).json({ ok: false, msg: 'Ese usuario tiene más permisos que tú.' }); return false; }
    }
    return true;
}

// El publicador debe existir y no estar ya vinculado a otro usuario
async function validarVinculo(publicadorId, usuarioId) {
    if (publicadorId === null) return null;
    const [p] = await pool.query('SELECT id FROM publicadores WHERE id = ?', [publicadorId]);
    if (p.length === 0) return 'El publicador vinculado no existe.';
    const [u] = await pool.query('SELECT id FROM usuarios WHERE publicador_id = ? AND id != ?', [publicadorId, usuarioId || 0]);
    if (u.length > 0) return 'Ese publicador ya está vinculado a otro usuario.';
    return null;
}
const errorUsuario = (res, error) => error.code === 'ER_DUP_ENTRY'
    ? res.status(400).json({ ok: false, msg: 'Ya existe un usuario con ese correo.' })
    : res.status(500).json({ ok: false, msg: msgErr(error) });
const rechaza = (res, msg, estado = 400) => res.status(estado).json({ ok: false, msg });

router.post('/api/usuarios', async (req, res) => {
    const v = validarUsuario(req.body, { passwordObligatoria: true }); if (v.error) return rechaza(res, v.error);
    try {
        const perfil = await leerPerfil(v.perfil_id); if (!perfil) return rechaza(res, 'El perfil no existe.');
        if (!puedeOtorgar(req.user, perfil)) return rechaza(res, 'No puedes asignar un perfil con más permisos que el tuyo.', 403);
        const g = await grupoSegunPerfil(perfil, v.grupo, v.publicador_id); if (g.error) return rechaza(res, g.error);
        const err = await validarVinculo(v.publicador_id, 0); if (err) return rechaza(res, err);
        await pool.query('INSERT INTO usuarios (nombre, grupo, perfil_id, correo, password, publicador_id, telefono, debe_cambiar_clave) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
            [v.nombre, g.grupo, perfil.id, v.correo, await bcrypt.hash(v.password, 10), v.publicador_id, v.publicador_id ? null : (v.telefono ?? null)]);
        if (v.publicador_id && v.telefono !== undefined) await pool.query('UPDATE publicadores SET telefono = ? WHERE id = ?', [v.telefono, v.publicador_id]);
        res.json({ ok: true });
    } catch (error) { errorUsuario(res, error); }
});

router.delete('/api/usuarios/:id', async (req, res) => {
    if (req.params.id == req.user.id) return rechaza(res, 'No puedes eliminar tu propio usuario.');
    try {
        if (!await puedeAdministrar(req, res, req.params.id)) return;
        await pool.query('DELETE FROM usuarios WHERE id = ?', [req.params.id]);
        for (const tabla of ['no_en_casa', 'horas_servicio', 'revisitas', 'estudios', 'estudio_sesiones']) {
            await pool.query(`DELETE FROM ${tabla} WHERE usuario_id = ?`, [req.params.id]);
        }
        invalidarAuth(req.params.id); res.json({ ok: true });
    } catch (error) { res.status(500).json({ ok: false, msg: msgErr(error) }); }
});

router.put('/api/usuarios/:id', async (req, res) => {
    const v = validarUsuario(req.body, { passwordObligatoria: false }); if (v.error) return rechaza(res, v.error);
    try {
        if (!await puedeAdministrar(req, res, req.params.id)) return;
        if (req.params.id == req.user.id && v.perfil_id !== req.user.perfilId) return rechaza(res, 'No puedes cambiar tu propio perfil.');
        const perfil = await leerPerfil(v.perfil_id); if (!perfil) return rechaza(res, 'El perfil no existe.');
        if (!puedeOtorgar(req.user, perfil)) return rechaza(res, 'No puedes asignar un perfil con más permisos que el tuyo.', 403);
        const g = await grupoSegunPerfil(perfil, v.grupo, v.publicador_id); if (g.error) return rechaza(res, g.error);
        const err = await validarVinculo(v.publicador_id, req.params.id); if (err) return rechaza(res, err);
        const campos = ['nombre=?', 'grupo=?', 'perfil_id=?', 'correo=?', 'publicador_id=?']; const vals = [v.nombre, g.grupo, perfil.id, v.correo, v.publicador_id];
        if (v.password) {
            campos.push('password=?'); vals.push(await bcrypt.hash(v.password, 10));
            if (req.params.id != req.user.id) campos.push('debe_cambiar_clave=1');   // contraseña puesta por otro: se cambia al entrar
        }
        if (v.telefono !== undefined) { campos.push('telefono=?'); vals.push(v.publicador_id ? null : v.telefono); }
        vals.push(req.params.id);
        await pool.query(`UPDATE usuarios SET ${campos.join(', ')} WHERE id=?`, vals);
        if (v.publicador_id && v.telefono !== undefined) await pool.query('UPDATE publicadores SET telefono = ? WHERE id = ?', [v.telefono, v.publicador_id]);
        invalidarAuth(req.params.id);
        res.json({ ok: true });
    } catch (error) { errorUsuario(res, error); }
});

// El usuario olvidó su PIN: se borra para que cree uno nuevo
router.post('/api/usuarios/:id/restablecer-pin', async (req, res) => {
    try {
        if (!await puedeAdministrar(req, res, req.params.id)) return;
        await pool.query('UPDATE usuarios SET pin_hash = NULL, pin_fallos = 0, pin_bloqueado = 0 WHERE id = ?', [req.params.id]);
        res.json({ ok: true });
    } catch (error) { res.status(500).json({ ok: false, msg: msgErr(error) }); }
});

module.exports = router;
