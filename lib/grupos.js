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

module.exports = { RESERVADOS, siguienteNumeroGrupo, validarNombreGrupo, existeGrupo };
