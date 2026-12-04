// Nombre corto de un conductor (primer nombre + primer apellido), usado en el S-13.
// Los nombres del directorio vienen como "Apellidos Nombres". El campo conductores.nombre_corto permite corregirlo.
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'san', 'santa']);
const RE_TRATO = /^\s*(hnos?|hnas?)\b\.?\s*/i;

// Une las partículas con la palabra que sigue: "De La Cruz" cuenta como un solo apellido
function palabras(texto) {
    const salida = [];
    let pendiente = [];
    String(texto).split(/\s+/).filter(Boolean).forEach(p => {
        if (PARTICULAS.has(p.toLowerCase())) { pendiente.push(p); return; }
        salida.push([...pendiente, p].join(' '));
        pendiente = [];
    });
    if (pendiente.length) salida.push(pendiente.join(' '));
    return salida;
}

function nombreCorto(nombre) {
    const original = String(nombre || '').trim();
    const limpio = original.replace(RE_TRATO, '').trim();
    if (limpio.includes(',')) {                          // "Apellidos, Nombres"
        const [ap, nom] = limpio.split(',');
        return [palabras(nom || '')[0], palabras(ap)[0]].filter(Boolean).join(' ');
    }
    const p = palabras(limpio);
    // "Hno. Juan Pérez" ya está escrito como nombre y apellido
    if (RE_TRATO.test(original) || p.length < 2) return limpio;
    // 2 palabras: Apellido Nombre · 3 o más: Apellido1 Apellido2 Nombre1 ...
    return `${p.length === 2 ? p[1] : p[2]} ${p[0]}`;
}

const clave = (s) => String(s || '').replace(RE_TRATO, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

// Devuelve una función (conductor_id, texto guardado) -> nombre corto. Si no reconoce al conductor, deja el texto.
function resolutorNombreCorto(conductores) {
    const corto = (c) => String(c.nombre_corto || '').trim() || nombreCorto(c.nombre);
    const porId = new Map(conductores.map(c => [Number(c.id), c]));
    const porNombre = new Map(conductores.map(c => [clave(c.nombre), c]));
    return (id, texto) => {
        const c = porId.get(Number(id)) || porNombre.get(clave(texto));
        return c ? corto(c) : String(texto || '').replace(RE_TRATO, '').trim();
    };
}

module.exports = { nombreCorto, resolutorNombreCorto };
