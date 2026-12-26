// Catálogo de módulos y acciones, niveles de permiso y perfiles de fábrica.
//   D = Directo · P = Con PIN · V = Solo ve (el botón aparece desactivado) · O = Oculto
const NIVELES = { D: 'Directo', P: 'Con PIN', V: 'Solo ve', O: 'Oculto' };

const accion = (clave, nombre) => ({ clave, nombre });
const CRUD = [accion('crear', 'Crear'), accion('editar', 'Editar'), accion('eliminar', 'Eliminar')];

const MODULOS = [
    { clave: 'servicio', nombre: 'Mi Servicio', acciones: [accion('informe', 'Registrar mi informe'), accion('horas', 'Horas'),
        accion('revisitas', 'Revisitas'), accion('estudios', 'Cursos'), accion('no_en_casa', 'No en casa')] },
    { clave: 'dashboard', nombre: 'Dashboard', acciones: [] },
    { clave: 'informes', nombre: 'Informes', acciones: [...CRUD,
        accion('meses_pasados', 'Registrar o editar meses pasados'),
        accion('privilegio', 'Cambiar el privilegio de un informe'),
        accion('menos_horas', 'Aprobar menos horas que la meta')] },
    { clave: 'publicadores', nombre: 'Publicadores', acciones: [...CRUD, accion('contacto', 'Ver y descargar los datos de contacto')] },
    { clave: 'reuniones', nombre: 'Reuniones', acciones: CRUD },
    { clave: 'reportes', nombre: 'Reportes', acciones: [accion('descargar', 'Descargar')] },
    { clave: 'cierres', nombre: 'Gestión de Cierres', acciones: [accion('cerrar', 'Cerrar mes'), accion('reabrir', 'Reabrir mes')] },
    { clave: 'territorios', nombre: 'Territorios', acciones: [...CRUD, accion('descargar', 'Descargar (S-13, Excel, programa)')] },
    { clave: 'usuarios', nombre: 'Usuarios', acciones: CRUD }
];

const CLAVES = MODULOS.flatMap(m => [`${m.clave}.ver`, ...m.acciones.map(a => `${m.clave}.${a.clave}`)]);

// Deja solo claves conocidas con un nivel válido; lo que falte queda Oculto
function limpiarPermisos(entrada) {
    const salida = {};
    CLAVES.forEach(clave => {
        let n = entrada && entrada[clave];
        if (!NIVELES[n]) n = 'O';
        if (clave.endsWith('.ver') && n === 'V') n = 'D';   // "ver" en solo lectura es lo mismo que verlo
        salida[clave] = n;
    });
    return salida;
}

// Nivel efectivo: si el módulo está oculto, todas sus acciones lo están
function nivelDe(usuario, clave) {
    if (usuario.esSuper) return 'D';
    const permisos = usuario.permisos || {};
    const modulo = clave.split('.')[0];
    if ((permisos[`${modulo}.ver`] || 'O') === 'O') return 'O';
    return permisos[clave] || 'O';
}

// Arma permisos a partir de { modulo: { ver: 'D', acciones: 'V', crear: 'D', ... } }
function armar(definicion) {
    const p = {};
    MODULOS.forEach(m => {
        const d = definicion[m.clave];
        if (!d) return;
        p[`${m.clave}.ver`] = d.ver || 'D';
        m.acciones.forEach(a => { p[`${m.clave}.${a.clave}`] = d[a.clave] || d.acciones || 'O'; });
    });
    return limpiarPermisos(p);
}

// Todos son publicadores: cada perfil incluye "Mi Servicio"
const MI_SERVICIO = { acciones: 'D' };
// Un perfil "PROPIO" (solo lo suyo) nunca puede abrir otros módulos, tenga lo que tenga guardado
const soloPropios = (permisos) => limpiarPermisos(Object.fromEntries(Object.entries(permisos || {}).filter(([c]) => c.startsWith('servicio.'))));

const soloVe = { acciones: 'V' };
const conDescarga = { acciones: 'V', descargar: 'D' };

const GRUPO_ENCARGADO = {
    servicio: MI_SERVICIO,
    dashboard: {},
    publicadores: {},
    informes: { crear: 'D', editar: 'D' }
};

// Perfiles que se crean la primera vez. "alcance": TODOS los grupos o solo el GRUPO del usuario
const PERFILES_BASE = [
    { nombre: 'Super Admin', alcance: 'TODOS', es_super: 1, permisos: armar(Object.fromEntries(MODULOS.map(m => [m.clave, { acciones: 'D' }]))) },
    // El Coordinador conserva lo que ya hacía el antiguo supervisor: registrar y corregir informes
    { nombre: 'Coordinador', alcance: 'TODOS', es_super: 0, permisos: armar({
        servicio: MI_SERVICIO, dashboard: {}, informes: { acciones: 'V', crear: 'D', editar: 'D', menos_horas: 'D' },
        publicadores: { ...soloVe, contacto: 'O' }, reuniones: soloVe, reportes: conDescarga,
        cierres: soloVe, territorios: conDescarga, usuarios: soloVe }) },
    { nombre: 'Secretario', alcance: 'TODOS', es_super: 0, permisos: armar({
        servicio: MI_SERVICIO, dashboard: {}, informes: soloVe, publicadores: { ...soloVe, contacto: 'O' }, reuniones: soloVe, reportes: conDescarga, cierres: soloVe }) },
    { nombre: 'Superintendente de Servicio', alcance: 'TODOS', es_super: 0, permisos: armar({ servicio: MI_SERVICIO, territorios: conDescarga }) },
    { nombre: 'Superintendente de Grupo', alcance: 'GRUPO', es_super: 0, permisos: armar(GRUPO_ENCARGADO) },
    { nombre: 'Auxiliar de Grupo', alcance: 'GRUPO', es_super: 0, permisos: armar({ ...GRUPO_ENCARGADO, informes: { crear: 'D', editar: 'P' } }) },
    { nombre: 'Publicador', alcance: 'PROPIO', es_super: 0, permisos: armar({ servicio: MI_SERVICIO }) }
];

// Nadie puede entregar un perfil que tenga más permisos que los suyos (el Super Admin sí)
const RANGO = { O: 0, V: 1, P: 2, D: 3 };
function puedeOtorgar(usuario, perfil) {
    if (usuario.esSuper) return true;
    if (perfil.es_super || (perfil.alcance === 'TODOS' && !usuario.global)) return false;
    let permisos = perfil.permisos;
    if (typeof permisos === 'string') { try { permisos = JSON.parse(permisos); } catch (e) { permisos = {}; } }
    const destino = { esSuper: false, permisos: limpiarPermisos(permisos) };
    return CLAVES.every(c => RANGO[nivelDe(destino, c)] <= RANGO[nivelDe(usuario, c)]);
}

// Perfil que corresponde a un usuario que todavía no tiene uno asignado (según su antiguo "grupo")
// (-1 es el valor que guardan los usuarios de "solo lo suyo": no pertenecen a ningún grupo como encargados)
const nombrePerfilPorGrupo = (grupo) => Number(grupo) === 0 ? 'Super Admin' : (Number(grupo) === 9 ? 'Coordinador' : (Number(grupo) < 0 ? 'Publicador' : 'Superintendente de Grupo'));

module.exports = { NIVELES, MODULOS, CLAVES, PERFILES_BASE, limpiarPermisos, nivelDe, puedeOtorgar, nombrePerfilPorGrupo, soloPropios };
