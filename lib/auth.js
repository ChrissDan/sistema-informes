const jwt = require('jsonwebtoken');
const pool = require('./db');
const { msgErr } = require('./constantes');
const { PERFILES_BASE, limpiarPermisos, nombrePerfilPorGrupo, nivelDe, soloPropios } = require('./permisos');

// JWT_SECRET es obligatorio: sin él, el token se podría falsificar. Genera uno con:
// node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
    console.error('❌ Falta JWT_SECRET en .env (mínimo 32 caracteres). El servidor no se iniciará sin un secreto seguro.');
    process.exit(1);
}
// El permiso "con PIN" usa otra clave: un token de PIN nunca sirve para iniciar sesión
const PIN_SECRET = JWT_SECRET + ':pin';
const MINUTOS_PIN = 5;

const firmarPin = (usuarioId) => jwt.sign({ id: usuarioId }, PIN_SECRET, { expiresIn: `${MINUTOS_PIN}m` });
function pinVigente(req) {
    const token = req.headers['x-pin-token'];
    if (!token) return false;
    try { return jwt.verify(String(token), PIN_SECRET).id === req.user.id; }
    catch (e) { return false; }
}

// Comprueba un permisos. Si no se cumple, responde 403 y devuelve false.
function exigir(req, res, ...claves) {
    const niveles = claves.map(c => nivelDe(req.user, c));
    if (niveles.includes('D')) return true;
    if (niveles.includes('P')) {
        if (pinVigente(req)) return true;
        res.status(403).json({ ok: false, pin: 'requerido', msg: 'Esta acción necesita tu PIN.' });
        return false;
    }
    res.status(403).json({ ok: false, msg: 'No tienes permiso para esta acción.' });
    return false;
}

// Solo el perfil Super Admin (configuración de grupos y perfiles)
const soloAdmin = (req, res, next) => req.user.esSuper ? next() : res.status(403).json({ ok: false, msg: 'Acceso denegado.' });

// Perfil, alcance y permisos se leen de la BD (caché de 30 s): al eliminar o cambiar a un usuario, el token
// deja de dar el acceso anterior
const authCache = new Map();
const invalidarAuth = (id) => { if (id === undefined) authCache.clear(); else authCache.delete(Number(id)); };

async function leerUsuario(id) {
    let fila;
    try {
        [[fila]] = await pool.query(`SELECT u.grupo, u.perfil_id, u.debe_cambiar_clave, p.nombre AS perfil, p.alcance, p.es_super, p.permisos
            FROM usuarios u LEFT JOIN perfiles p ON p.id = u.perfil_id WHERE u.id = ?`, [id]);
    } catch (e) {
        // Si la tabla de perfiles aún no existe, se sigue con los perfiles de fábrica
        console.error('Perfiles no disponibles:', e.message);
        [[fila]] = await pool.query('SELECT grupo FROM usuarios WHERE id = ?', [id]);
    }
    if (!fila) return null;
    let perfil = fila.perfil ? fila : null;
    if (!perfil) {
        const base = PERFILES_BASE.find(p => p.nombre === nombrePerfilPorGrupo(fila.grupo));
        perfil = { perfil: base.nombre, alcance: base.alcance, es_super: base.es_super, permisos: base.permisos };
    }
    let permisos = perfil.permisos;
    if (typeof permisos === 'string') { try { permisos = JSON.parse(permisos); } catch (e) { permisos = {}; } }
    const propio = !perfil.es_super && perfil.alcance === 'PROPIO';
    return {
        propio, debeCambiarClave: Boolean(fila.debe_cambiar_clave), grupo: fila.grupo, perfilId: fila.perfil_id || null, perfil: perfil.perfil,
        esSuper: Boolean(perfil.es_super), global: Boolean(perfil.es_super) || perfil.alcance === 'TODOS',
        permisos: propio ? soloPropios(permisos) : limpiarPermisos(permisos)
    };
}

// Todo /api (excepto login) requiere token válido
async function autenticar(req, res, next) {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) return res.status(401).json({ ok: false, msg: 'No autenticado' });
    let payload;
    try { payload = jwt.verify(token, JWT_SECRET); }
    catch (e) { return res.status(401).json({ ok: false, msg: 'Sesión inválida o expirada' }); }
    try {
        let c = authCache.get(payload.id);
        // Con la contraseña pendiente no se usa la copia: al cambiarla debe notarse de inmediato
        if (!c || c.u.debeCambiarClave || Date.now() - c.t > 30000) {
            const u = await leerUsuario(payload.id);
            if (!u) { authCache.delete(payload.id); return res.status(401).json({ ok: false, msg: 'Sesión inválida o expirada' }); }
            c = { u, t: Date.now() }; authCache.set(payload.id, c);
        }
        req.user = { id: payload.id, ...c.u }; next();
    } catch (e) { res.status(500).json({ ok: false, msg: msgErr(e) }); }
}

// Perfiles de un solo grupo: el grupo se fuerza desde el servidor, ignorando lo que envíe el cliente
function filtroGrupo(req, res, next) {
    if (!req.user.global) {
        const g = String(req.user.grupo === 0 || req.user.grupo === 9 ? -1 : req.user.grupo);
        Object.defineProperty(req, 'query', { value: { ...req.query, grupo: g }, writable: true, configurable: true });
        if (req.method === 'POST' && req.body && /^\/(informes|reportes\/advanced|publicadores)$/.test(req.path)) req.body.grupo = g;
    }
    next();
}

module.exports = { JWT_SECRET, MINUTOS_PIN, firmarPin, pinVigente, exigir, soloAdmin, autenticar, filtroGrupo, invalidarAuth, leerUsuario };
