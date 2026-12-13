// Esquema que necesitan las funciones nuevas (teléfono, vínculos y programas guardados).
// Se aplica SOLO UNA VEZ por instancia del servidor, de forma idempotente (si ya existe, no hace nada):
//  - publicadores.telefono   -> el teléfono de la persona (fuente única)
//  - usuarios.publicador_id  -> vincula un usuario del sistema con su ficha de publicador
//  - usuarios.telefono / conductores.telefono -> respaldo para quien NO está vinculado a un publicador
//  - conductores.nombre_corto -> cómo aparece el conductor en el S-13 (vacío = primer nombre y primer apellido)
//  - perfiles, usuarios.perfil_id y el PIN de autorización -> permisos por perfil
//  - programas_predicacion   -> un programa guardado por tipo (VIE_DOM / DOM_JUE / LUN_DOM)
const pool = require('./db');
const { sincronizarGrupoUsuarios } = require('./grupos');
const { PERFILES_BASE, nombrePerfilPorGrupo } = require('./permisos');

async function asegurarColumna(tabla, columna, definicion) {
    const [r] = await pool.query(`SHOW COLUMNS FROM \`${tabla}\` LIKE ?`, [columna]);
    if (r.length === 0) {
        await pool.query(`ALTER TABLE \`${tabla}\` ADD COLUMN \`${columna}\` ${definicion}`);
        console.log(`🛠 Esquema: se agregó ${tabla}.${columna}`);
    }
}

async function aplicarEsquema() {
    await asegurarColumna('publicadores', 'telefono', 'VARCHAR(30) DEFAULT NULL');
    await asegurarColumna('usuarios', 'telefono', 'VARCHAR(30) DEFAULT NULL');
    await asegurarColumna('usuarios', 'publicador_id', 'INT DEFAULT NULL');
    await asegurarColumna('conductores', 'telefono', 'VARCHAR(30) DEFAULT NULL');
    await asegurarColumna('conductores', 'nombre_corto', 'VARCHAR(60) DEFAULT NULL');
    await asegurarColumna('bitacora_territorios', 'origen', 'VARCHAR(80) DEFAULT NULL');
    await pool.query(`CREATE TABLE IF NOT EXISTS programas_predicacion (
        tipo VARCHAR(10) NOT NULL PRIMARY KEY,
        fecha_ini DATE DEFAULT NULL,
        fecha_fin DATE DEFAULT NULL,
        datos MEDIUMTEXT NOT NULL,
        actualizado_por INT DEFAULT NULL,
        actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS no_en_casa (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id INT NOT NULL,
        fecha DATE NOT NULL,
        territorio VARCHAR(20) NOT NULL DEFAULT '',
        manzana VARCHAR(20) NOT NULL DEFAULT '',
        calle VARCHAR(120) NOT NULL DEFAULT '',
        numero_casa VARCHAR(20) NOT NULL DEFAULT '',
        numero_medidor VARCHAR(30) NOT NULL DEFAULT '',
        ubicacion VARCHAR(300) NOT NULL DEFAULT '',
        descripcion VARCHAR(500) NOT NULL DEFAULT '',
        visita1 DATE DEFAULT NULL,
        visita2 DATE DEFAULT NULL,
        visita3 DATE DEFAULT NULL,
        KEY idx_no_en_casa_usuario (usuario_id)
    )`);
    await aplicarPerfiles();
}

// Perfiles de permisos: crea la tabla y, la primera vez, los perfiles de fábrica
async function aplicarPerfiles() {
    await asegurarColumna('usuarios', 'perfil_id', 'INT DEFAULT NULL');
    await asegurarColumna('usuarios', 'pin_hash', 'VARCHAR(100) DEFAULT NULL');
    await asegurarColumna('usuarios', 'pin_fallos', 'INT NOT NULL DEFAULT 0');
    await asegurarColumna('usuarios', 'pin_bloqueado', 'BIGINT NOT NULL DEFAULT 0');
    await pool.query(`CREATE TABLE IF NOT EXISTS perfiles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nombre VARCHAR(60) NOT NULL UNIQUE,
        alcance VARCHAR(10) NOT NULL DEFAULT 'TODOS',
        es_super TINYINT NOT NULL DEFAULT 0,
        permisos TEXT NOT NULL
    )`);
    const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM perfiles');
    if (Number(n) === 0) {
        await pool.query('INSERT IGNORE INTO perfiles (nombre, alcance, es_super, permisos) VALUES ?',
            [PERFILES_BASE.map(p => [p.nombre, p.alcance, p.es_super, JSON.stringify(p.permisos)])]);
    }
    await agregarMiServicio();
    // A quien no tenga perfil se le asigna el equivalente a su acceso anterior
    const [sin] = await pool.query('SELECT id, grupo FROM usuarios WHERE perfil_id IS NULL');
    if (sin.length) {
        const [perfiles] = await pool.query('SELECT id, nombre FROM perfiles');
        for (const u of sin) {
            const p = perfiles.find(x => x.nombre === nombrePerfilPorGrupo(u.grupo));
            if (p) await pool.query('UPDATE usuarios SET perfil_id = ? WHERE id = ?', [p.id, u.id]);
        }
    }
    await sincronizarGrupoUsuarios();
}

// Perfiles creados antes de "Mi Servicio": se les añade y se crea el perfil Publicador (una sola vez)
async function agregarMiServicio() {
    const [perfiles] = await pool.query('SELECT id, permisos FROM perfiles');
    const leidos = perfiles.map(p => { try { return { id: p.id, permisos: JSON.parse(p.permisos) }; } catch (e) { return { id: p.id, permisos: {} }; } });
    if (leidos.some(p => 'servicio.ver' in p.permisos)) return;
    const publicador = PERFILES_BASE.find(p => p.alcance === 'PROPIO');
    const servicio = Object.fromEntries(Object.entries(publicador.permisos).filter(([c]) => c.startsWith('servicio.')));
    for (const p of leidos) await pool.query('UPDATE perfiles SET permisos = ? WHERE id = ?', [JSON.stringify({ ...p.permisos, ...servicio }), p.id]);
    await pool.query('INSERT IGNORE INTO perfiles (nombre, alcance, es_super, permisos) VALUES (?, ?, 0, ?)', [publicador.nombre, publicador.alcance, JSON.stringify(publicador.permisos)]);
}

let promesa = null;
// Middleware: espera a que el esquema esté listo (la primera vez lo crea). Si falla, registra el error y reintenta en la siguiente petición.
async function esquemaListo(req, res, next) {
    if (!promesa) promesa = aplicarEsquema().catch((e) => { console.error('❌ No se pudo preparar el esquema:', e.message); promesa = null; });
    await promesa;
    next();
}

module.exports = { esquemaListo, aplicarEsquema };
