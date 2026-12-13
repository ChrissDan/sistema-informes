const express = require('express');
const pool = require('../lib/db');
const { msgErr } = require('../lib/constantes');
const { soloAdmin } = require('../lib/auth');
const { siguienteNumeroGrupo, validarNombreGrupo } = require('../lib/grupos');

const router = express.Router();
const falla = (res, error) => res.status(500).json({ ok: false, msg: msgErr(error) });
const rechaza = (res, msg) => res.status(400).json({ ok: false, msg });

async function contar(sql, numero) {
    const [r] = await pool.query(sql, [numero]);
    return Number(r[0].n);
}

// --- GRUPOS (todos los usuarios los leen; solo el super administrador los cambia) ---
// Tabla `grupos` (ya existente): id = número de grupo, estado ACTIVO/INACTIVO, y publicadores.grupo apunta a ella
router.get('/api/grupos', async (req, res) => {
    try {
        const [rows] = await pool.query(`SELECT g.id AS numero, g.nombre, (g.estado = 'ACTIVO') AS activo,
            (SELECT COUNT(*) FROM publicadores p WHERE p.grupo = g.id AND p.activo = 1) AS publicadores,
            (SELECT COUNT(*) FROM usuarios u WHERE u.grupo = g.id) AS usuarios
            FROM grupos g ORDER BY g.id ASC`);
        res.json(rows);
    } catch (error) { falla(res, error); }
});

router.post('/api/grupos', soloAdmin, async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT id AS numero, nombre FROM grupos');
        const numero = siguienteNumeroGrupo(rows.map(r => r.numero));
        const v = validarNombreGrupo(req.body.nombre || `Grupo ${numero}`, rows);
        if (v.error) return rechaza(res, v.error);
        await pool.query("INSERT INTO grupos (id, nombre, estado) VALUES (?, ?, 'ACTIVO')", [numero, v.nombre]);
        res.json({ ok: true, numero });
    } catch (error) { falla(res, error); }
});

router.put('/api/grupos/:numero', soloAdmin, async (req, res) => {
    const numero = parseInt(req.params.numero, 10);
    try {
        const [rows] = await pool.query("SELECT id AS numero, nombre, (estado = 'ACTIVO') AS activo FROM grupos");
        const actual = rows.find(r => r.numero === numero);
        if (!actual) return res.status(404).json({ ok: false, msg: 'El grupo no existe.' });
        const v = validarNombreGrupo(req.body.nombre === undefined ? actual.nombre : req.body.nombre, rows.filter(r => r.numero !== numero));
        if (v.error) return rechaza(res, v.error);
        const activo = req.body.activo === undefined ? actual.activo : (req.body.activo ? 1 : 0);
        if (!activo && actual.activo) {
            const pubs = await contar('SELECT COUNT(*) AS n FROM publicadores WHERE grupo = ? AND activo = 1', numero);
            const usus = await contar('SELECT COUNT(*) AS n FROM usuarios WHERE grupo = ?', numero);
            if (pubs || usus) return rechaza(res, `No se puede desactivar: tiene ${pubs} publicadores activos y ${usus} usuarios. Muévelos primero a otro grupo.`);
        }
        await pool.query('UPDATE grupos SET nombre = ?, estado = ? WHERE id = ?', [v.nombre, activo ? 'ACTIVO' : 'INACTIVO', numero]);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

// Solo se borra un grupo que nunca se usó; si tiene historial, se desactiva
router.delete('/api/grupos/:numero', soloAdmin, async (req, res) => {
    const numero = parseInt(req.params.numero, 10);
    try {
        const usos = await contar('SELECT COUNT(*) AS n FROM publicadores WHERE grupo = ?', numero)
            + await contar('SELECT COUNT(*) AS n FROM informes WHERE grupo = ?', numero)
            + await contar('SELECT COUNT(*) AS n FROM usuarios WHERE grupo = ?', numero);
        if (usos) return rechaza(res, 'Este grupo tiene publicadores, informes o usuarios. No se puede eliminar; puedes desactivarlo.');
        await pool.query('DELETE FROM grupos WHERE id = ?', [numero]);
        res.json({ ok: true });
    } catch (error) { falla(res, error); }
});

module.exports = router;
