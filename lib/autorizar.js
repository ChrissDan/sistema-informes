// Permiso que exige cada ruta de /api. Lo que no esté en esta tabla queda reservado al Super Admin.
const { exigir } = require('./auth');

const LIBRE = null;   // cualquier usuario con sesión
const todo = (clave) => ({ claves: [clave], global: true });   // además exige alcance "todos los grupos"
const una = (...claves) => ({ claves });

const VER_PUBLICADORES = una('informes.ver', 'publicadores.ver', 'reportes.ver', 'usuarios.ver', 'territorios.ver');

const REGLAS = [
    ['GET', /^\/(yo|mes-activo|cierres|grupos)$/, LIBRE],
    ['POST', /^\/pin(\/activar)?$/, LIBRE],
    ['POST', /^\/mi-clave$/, LIBRE],

    // Mi Servicio: las rutas solo devuelven y cambian lo del propio usuario
    ['GET', /^\/servicio\/(informe|meta|territorios|no-en-casa|horas|revisitas|estudios(\/\d+\/sesiones)?)$/, una('servicio.ver')],
    ['POST', /^\/servicio\/informe$/, una('servicio.informe')],
    ['POST', /^\/servicio\/no-en-casa$/, una('servicio.no_en_casa')],
    ['POST', /^\/servicio\/no-en-casa\/terminar$/, una('servicio.no_en_casa')],
    ['PUT', /^\/servicio\/no-en-casa\/\d+$/, una('servicio.no_en_casa')],
    ['DELETE', /^\/servicio\/no-en-casa\/\d+$/, una('servicio.no_en_casa')],
    ['POST', /^\/servicio\/horas$/, una('servicio.horas')],
    ['PUT', /^\/servicio\/horas\/\d+$/, una('servicio.horas')],
    ['DELETE', /^\/servicio\/horas\/\d+$/, una('servicio.horas')],
    ['POST', /^\/servicio\/revisitas$/, una('servicio.revisitas')],
    ['PUT', /^\/servicio\/revisitas\/\d+$/, una('servicio.revisitas')],
    ['DELETE', /^\/servicio\/revisitas\/\d+$/, una('servicio.revisitas')],
    ['POST', /^\/servicio\/revisitas\/\d+\/estudio$/, una('servicio.estudios')],
    ['POST', /^\/servicio\/estudios(\/\d+\/sesiones)?$/, una('servicio.estudios')],
    ['PUT', /^\/servicio\/estudios\/\d+$/, una('servicio.estudios')],
    ['DELETE', /^\/servicio\/estudios\/\d+(\/sesiones\/\d+)?$/, una('servicio.estudios')],

    ['GET', /^\/(publicadores|check-inactivos)$/, VER_PUBLICADORES],
    ['GET', /^\/publicador\/\d+\/tarjeta$/, una('publicadores.ver', 'reportes.ver')],
    ['POST', /^\/publicadores$/, una('publicadores.crear')],
    ['PUT', /^\/publicadores\/\d+$/, una('publicadores.editar')],
    ['PATCH', /^\/publicadores\/\d+\/estado$/, una('publicadores.editar')],
    ['DELETE', /^\/publicadores\/\d+$/, una('publicadores.eliminar')],

    ['GET', /^\/informes$/, una('informes.ver')],
    ['POST', /^\/informes$/, una('informes.crear')],
    ['PUT', /^\/informes\/\d+$/, una('informes.editar')],
    ['DELETE', /^\/informes\/\d+$/, una('informes.eliminar')],

    ['GET', /^\/dashboard(\/[a-z-]+)?$/, una('dashboard.ver')],
    ['GET', /^\/reuniones$/, una('reuniones.ver', 'reportes.ver', 'dashboard.ver')],
    ['POST', /^\/reuniones$/, todo('reuniones.crear')],
    ['PUT', /^\/reuniones\/\d+$/, todo('reuniones.editar')],
    ['DELETE', /^\/reuniones\/\d+$/, todo('reuniones.eliminar')],

    ['GET', /^\/reportes\/(datos-extra|precursores|detalle-cursos)$/, una('reportes.ver')],
    ['POST', /^\/reportes\/advanced$/, una('reportes.ver')],
    ['GET', /^\/(reportes\/totales-s21|tarjetas|tarjetas\/anios)$/, todo('reportes.descargar')],

    ['POST', /^\/cerrar-mes$/, todo('cierres.cerrar')],
    ['POST', /^\/reabrir-mes$/, todo('cierres.reabrir')],

    ['GET', /^\/territorios\/s13$/, una('territorios.descargar')],
    ['GET', /^\/(territorios(\/bitacora|\/\d+\/manzanas)?|conductores|turnos|programas|repartos)$/, una('territorios.ver')],
    ['POST', /^\/repartos\/propuesta$/, una('territorios.ver')],      // solo calcula, no guarda nada
    ['POST', /^\/(territorios(\/bitacora(\/lote)?)?|conductores|turnos|repartos)$/, una('territorios.crear')],
    ['PUT', /^\/(territorios(\/bitacora)?\/\d+|conductores\/\d+|turnos\/\d+|programas\/[A-Za-z_]+|repartos\/\d+)$/, una('territorios.editar')],
    ['DELETE', /^\/(territorios(\/bitacora)?\/\d+|conductores\/\d+|turnos\/\d+|programas\/[A-Za-z_]+|repartos\/\d+)$/, una('territorios.eliminar')],

    ['GET', /^\/usuarios$/, todo('usuarios.ver')],
    ['GET', /^\/usuarios\/perfiles$/, todo('usuarios.ver')],
    ['POST', /^\/usuarios$/, todo('usuarios.crear')],
    ['PUT', /^\/usuarios\/\d+$/, todo('usuarios.editar')],
    ['POST', /^\/usuarios\/\d+\/restablecer-pin$/, todo('usuarios.editar')],
    ['DELETE', /^\/usuarios\/\d+$/, todo('usuarios.eliminar')],
    ['GET', /^\/perfiles$/, todo('usuarios.ver')]
];

// Lo único que se puede hacer mientras no se cambie la contraseña inicial
const CON_CLAVE_PENDIENTE = /^\/(yo|mes-activo|cierres|grupos|mi-clave)$/;

function autorizar(req, res, next) {
    // Express no distingue mayúsculas ni la barra final en las rutas: se normaliza igual antes de comparar
    const ruta = req.path.toLowerCase().replace(/\/+$/, '') || '/';
    const metodo = req.method === 'HEAD' ? 'GET' : req.method;
    if (req.user.debeCambiarClave && !CON_CLAVE_PENDIENTE.test(ruta)) {
        return res.status(403).json({ ok: false, clave: 'cambiar', msg: 'Primero cambia tu contraseña.' });
    }
    const regla = REGLAS.find(([m, re]) => m === metodo && re.test(ruta));
    if (!regla) {
        if (req.user.esSuper) return next();
        return res.status(403).json({ ok: false, msg: 'No tienes permiso para esta acción.' });
    }
    const permiso = regla[2];
    if (permiso === LIBRE) return next();
    if (permiso.global && !req.user.global) return res.status(403).json({ ok: false, msg: 'Tu perfil solo trabaja con tu grupo.' });
    if (exigir(req, res, ...permiso.claves)) next();
}

module.exports = { autorizar, REGLAS };
