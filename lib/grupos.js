// Grupos de predicación configurables (tabla `grupos`: id, nombre, estado, encargados).
const pool = require('./db');

// 0 y 9 no son grupos: identifican al super administrador y al supervisor
const RESERVADOS = new Set([0, 9]);

function siguienteNumeroGrupo(usados) {
    const ocupados = new Set(usados.map(Number));
    let n = 1;
    while (ocupados.has(n) || RESERVADOS.has(n)) n++;
    return n;
}

function validarNombreGrupo(valor, otros) {
    const nombre = String(valor || '').trim().replace(/\s+/g, ' ');
    if (!nombre) return { error: 'El nombre del grupo es obligatorio.' };
    if (nombre.length > 40) return { error: 'El nombre es demasiado largo (máximo 40 letras).' };
    if (otros.some(o => String(o.nombre).toLowerCase() === nombre.toLowerCase())) return { error: 'Ya existe un grupo con ese nombre.' };
    return { nombre };
}

async function existeGrupo(numero) {
    const [r] = await pool.query("SELECT id AS numero, (estado = 'ACTIVO') AS activo FROM grupos WHERE id = ?", [Number(numero) || 0]);
    return r[0] || null;
}

// Grupo de la ficha del publicador vinculado a un usuario (null si no hay vínculo o no tiene grupo)
async function grupoDelPublicador(publicadorId) {
    if (!publicadorId) return null;
    const [[p]] = await pool.query('SELECT grupo FROM publicadores WHERE id = ?', [publicadorId]);
    const grupo = Number(p && p.grupo);
    return Number.isInteger(grupo) && grupo > 0 && !RESERVADOS.has(grupo) ? grupo : null;
}

// En los perfiles de un solo grupo, el usuario sigue al grupo de su publicador. Devuelve cuántos cambiaron.
async function sincronizarGrupoUsuarios(publicadorId) {
    const [r] = await pool.query(`UPDATE usuarios u
        JOIN publicadores p ON p.id = u.publicador_id
        JOIN perfiles f ON f.id = u.perfil_id
        SET u.grupo = p.grupo
        WHERE f.es_super = 0 AND f.alcance = 'GRUPO' AND p.grupo > 0 AND p.grupo <> 9 AND u.grupo <> p.grupo
        ${publicadorId ? 'AND p.id = ?' : ''}`, publicadorId ? [publicadorId] : []);
    return r.affectedRows;
}

module.exports = { RESERVADOS, siguienteNumeroGrupo, validarNombreGrupo, existeGrupo, grupoDelPublicador, sincronizarGrupoUsuarios };
