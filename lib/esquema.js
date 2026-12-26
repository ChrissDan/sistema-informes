// Esquema que necesitan las funciones nuevas (teléfono, vínculos y programas guardados).
// Se aplica SOLO UNA VEZ por instancia del servidor, de forma idempotente (si ya existe, no hace nada):
//  - publicadores.telefono   -> el teléfono de la persona (fuente única)
//  - publicadores.direccion    -> donde vive (uno por publicador)
//  - contactos_publicador      -> sus familiares de contacto, uno por fila (nombre, parentesco, telefono)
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

// Las primeras versiones guardaban los familiares en tres columnas de "publicadores", separados
// por "/" o por comas. Aqui se pasan a filas de contactos_publicador y se retiran esas columnas.
async function migrarContactosAntiguos() {
    const [cols] = await pool.query("SHOW COLUMNS FROM publicadores LIKE 'contacto_nombre'");
    if (cols.length === 0) return;
    const [filas] = await pool.query(`SELECT id, contacto_nombre, contacto_parentesco, contacto_telefono
        FROM publicadores WHERE contacto_nombre IS NOT NULL AND contacto_nombre <> ''`);
    const partir = (t) => String(t || '').split(/[/,]/).map(x => x.trim()).filter(Boolean);
    let movidos = 0;
    for (const f of filas) {
        const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM contactos_publicador WHERE publicador_id = ?', [f.id]);
        if (n > 0) continue;   // ya migrado
        const nombres = partir(f.contacto_nombre), pars = partir(f.contacto_parentesco), tels = partir(f.contacto_telefono);
        for (let i = 0; i < nombres.length; i++) {
            await pool.query('INSERT INTO contactos_publicador (publicador_id, nombre, parentesco, telefono, orden) VALUES (?, ?, ?, ?, ?)',
                [f.id, nombres[i].slice(0, 150), (pars.length === nombres.length ? pars[i] : (pars[0] || '')).slice(0, 40), (tels.length === nombres.length ? tels[i] : (tels[0] || '')).slice(0, 30), i]);
            movidos++;
        }
    }
    if (movidos) console.log(`🛠 Esquema: ${movidos} familiares pasaron a contactos_publicador`);
    for (const c of ['contacto_nombre', 'contacto_parentesco', 'contacto_telefono']) {
        await pool.query(`ALTER TABLE publicadores DROP COLUMN \`${c}\``);
        console.log(`🛠 Esquema: se retiró publicadores.${c}`);
    }
}

// El reparto se guardaba por rondas (un reparto con varios conductores dentro). Ahora la
// unidad es la asignacion: un conductor, el dia que predicara y sus territorios. Cada
// conductor de un reparto viejo pasa a ser una asignacion con la fecha de entrega.
async function migrarRepartosAntiguos() {
    const [existe] = await pool.query("SHOW TABLES LIKE 'repartos_territorio'");
    if (!existe.length) return;
    const [filas] = await pool.query(`SELECT r.fecha_entrega, r.fecha_limite, r.nota, r.creado_por,
            d.conductor_id, d.conductor_nombre, d.territorio_id, d.orden
        FROM repartos_territorio r JOIN reparto_territorios d ON d.reparto_id = r.id
        ORDER BY r.fecha_entrega, d.conductor_nombre, d.orden, d.id`).catch(() => [[]]);
    const grupos = new Map();
    for (const f of filas) {
        const clave = `${f.fecha_entrega}|${f.conductor_id}`;
        if (!grupos.has(clave)) grupos.set(clave, { cab: f, territorios: [] });
        grupos.get(clave).territorios.push(f.territorio_id);
    }
    let pasadas = 0;
    for (const g of grupos.values()) {
        const [r] = await pool.query('INSERT INTO asignaciones_territorio (conductor_id, conductor_nombre, fecha, fecha_limite, nota, creado_por) VALUES (?, ?, ?, ?, ?, ?)',
            [g.cab.conductor_id, g.cab.conductor_nombre, g.cab.fecha_entrega, g.cab.fecha_limite, g.cab.nota || '', g.cab.creado_por]);
        await pool.query('INSERT INTO asignacion_territorios (asignacion_id, territorio_id, orden) VALUES ?',
            [g.territorios.map((t, i) => [r.insertId, t, i])]);
        pasadas++;
    }
    if (pasadas) console.log(`\u{1F6E0} Esquema: ${pasadas} asignaciones salieron de los repartos antiguos`);
    await pool.query('DROP TABLE IF EXISTS reparto_territorios');
    await pool.query('DROP TABLE IF EXISTS repartos_territorio');
    console.log('\u{1F6E0} Esquema: se retiraron las tablas de repartos por rondas');
}

async function aplicarEsquema() {
    await asegurarColumna('publicadores', 'telefono', 'VARCHAR(30) DEFAULT NULL');
    // Datos de contacto: en la ficha salen ocultos hasta pulsar "Ver informacion de contacto"
    await asegurarColumna('publicadores', 'direccion', 'VARCHAR(200) DEFAULT NULL');
    // Los familiares van en su propia tabla: cada uno es una fila con nombre, parentesco y telefono
    await pool.query(`CREATE TABLE IF NOT EXISTS contactos_publicador (
        id INT AUTO_INCREMENT PRIMARY KEY,
        publicador_id INT NOT NULL,
        nombre VARCHAR(150) NOT NULL DEFAULT '',
        parentesco VARCHAR(40) NOT NULL DEFAULT '',
        telefono VARCHAR(30) NOT NULL DEFAULT '',
        orden INT NOT NULL DEFAULT 0,
        KEY idx_contactos_publicador (publicador_id)
    )`);
    await migrarContactosAntiguos();
    await asegurarColumna('usuarios', 'telefono', 'VARCHAR(30) DEFAULT NULL');
    await asegurarColumna('usuarios', 'publicador_id', 'INT DEFAULT NULL');
    await asegurarColumna('conductores', 'telefono', 'VARCHAR(30) DEFAULT NULL');
    await asegurarColumna('conductores', 'nombre_corto', 'VARCHAR(60) DEFAULT NULL');
    await asegurarColumna('bitacora_territorios', 'origen', 'VARCHAR(80) DEFAULT NULL');
    // Asignacion de territorios: a que conductor, que dia predicara y que territorios lleva.
    // Hace falta guardarlo aparte de la bitacora: la bitacora dice lo que ya se predico,
    // no lo que esta en manos de alguien, que es justo lo que no se puede volver a asignar.
    await pool.query(`CREATE TABLE IF NOT EXISTS asignaciones_territorio (
        id INT AUTO_INCREMENT PRIMARY KEY,
        conductor_id INT NOT NULL DEFAULT 0,
        conductor_nombre VARCHAR(150) NOT NULL DEFAULT '',
        fecha DATE NOT NULL,
        fecha_limite DATE DEFAULT NULL,
        nota VARCHAR(200) NOT NULL DEFAULT '',
        creado_por INT DEFAULT NULL,
        creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        KEY idx_asignacion_fecha (fecha)
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS asignacion_territorios (
        id INT AUTO_INCREMENT PRIMARY KEY,
        asignacion_id INT NOT NULL,
        territorio_id INT NOT NULL,
        orden INT NOT NULL DEFAULT 0,
        KEY idx_asignacion (asignacion_id),
        KEY idx_asignacion_territorio (territorio_id)
    )`);
    await migrarRepartosAntiguos();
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
    await asegurarColumna('no_en_casa', 'terminado', 'TINYINT NOT NULL DEFAULT 0');   // el registro (fecha + territorio + manzana) ya está completo
    await pool.query(`CREATE TABLE IF NOT EXISTS horas_servicio (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id INT NOT NULL,
        fecha DATE NOT NULL,
        minutos INT NOT NULL,
        nota VARCHAR(300) NOT NULL DEFAULT '',
        KEY idx_horas_usuario (usuario_id)
    )`);
    await asegurarColumna('horas_servicio', 'cursos', 'TEXT DEFAULT NULL');   // cursos trabajados: [{ estudio_id, nombre, avance }]
    await pool.query(`CREATE TABLE IF NOT EXISTS revisitas (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id INT NOT NULL,
        nombre VARCHAR(100) NOT NULL DEFAULT '',
        direccion VARCHAR(150) NOT NULL DEFAULT '',
        ubicacion VARCHAR(300) NOT NULL DEFAULT '',
        telefono VARCHAR(20) NOT NULL DEFAULT '',
        fecha DATE DEFAULT NULL,
        tema VARCHAR(500) NOT NULL DEFAULT '',
        pregunta VARCHAR(300) NOT NULL DEFAULT '',
        proxima DATETIME DEFAULT NULL,
        KEY idx_revisitas_usuario (usuario_id)
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS estudios (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id INT NOT NULL,
        nombre VARCHAR(100) NOT NULL DEFAULT '',
        direccion VARCHAR(150) NOT NULL DEFAULT '',
        ubicacion VARCHAR(300) NOT NULL DEFAULT '',
        telefono VARCHAR(20) NOT NULL DEFAULT '',
        publicacion VARCHAR(100) NOT NULL DEFAULT '',
        leccion VARCHAR(50) NOT NULL DEFAULT '',
        dia VARCHAR(10) NOT NULL DEFAULT '',
        hora VARCHAR(5) NOT NULL DEFAULT '',
        estado VARCHAR(10) NOT NULL DEFAULT 'ACTIVO',
        KEY idx_estudios_usuario (usuario_id)
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS estudio_sesiones (
        id INT AUTO_INCREMENT PRIMARY KEY,
        estudio_id INT NOT NULL,
        usuario_id INT NOT NULL,
        fecha DATE NOT NULL,
        nota VARCHAR(500) NOT NULL DEFAULT '',
        KEY idx_sesiones_estudio (estudio_id)
    )`);
    await aplicarPerfiles();
}

// Perfiles de permisos: crea la tabla y, la primera vez, los perfiles de fábrica
async function aplicarPerfiles() {
    await asegurarColumna('usuarios', 'perfil_id', 'INT DEFAULT NULL');
    await asegurarColumna('usuarios', 'debe_cambiar_clave', 'TINYINT NOT NULL DEFAULT 0');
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

// Perfiles creados antes de "Mi Servicio" (o de alguna de sus opciones): se les añade lo que falte.
// El perfil Publicador se crea una sola vez.
async function agregarMiServicio() {
    const [perfiles] = await pool.query('SELECT id, permisos FROM perfiles');
    const leidos = perfiles.map(p => { try { return { id: p.id, permisos: JSON.parse(p.permisos) }; } catch (e) { return { id: p.id, permisos: {} }; } });
    const primeraVez = !leidos.some(p => 'servicio.ver' in p.permisos);
    const publicador = PERFILES_BASE.find(p => p.alcance === 'PROPIO');
    const servicio = Object.entries(publicador.permisos).filter(([c]) => c.startsWith('servicio.'));
    for (const p of leidos) {
        const faltan = servicio.filter(([c]) => !(c in p.permisos));
        if (faltan.length) await pool.query('UPDATE perfiles SET permisos = ? WHERE id = ?', [JSON.stringify({ ...p.permisos, ...Object.fromEntries(faltan) }), p.id]);
    }
    if (primeraVez) await pool.query('INSERT IGNORE INTO perfiles (nombre, alcance, es_super, permisos) VALUES (?, ?, 0, ?)', [publicador.nombre, publicador.alcance, JSON.stringify(publicador.permisos)]);
}

let promesa = null;
// Middleware: espera a que el esquema esté listo (la primera vez lo crea). Si falla, registra el error y reintenta en la siguiente petición.
async function esquemaListo(req, res, next) {
    if (!promesa) promesa = aplicarEsquema().catch((e) => { console.error('❌ No se pudo preparar el esquema:', e.message); promesa = null; });
    await promesa;
    next();
}

module.exports = { esquemaListo, aplicarEsquema };
