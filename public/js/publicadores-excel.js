// Descarga del directorio de contactos en Excel (.xlsx), con el mismo formato que la lista impresa
// de la congregación: una fila por publicador, numeradas de corrido y ordenadas por grupo.
// (script clásico: comparte el ámbito global con el resto de archivos; el orden de carga está en dashboard.html)
// La librería de Excel se reaprovecha de bitacora-excel.js (bxCargarLibreria), así solo se descarga una vez.
const PE_TITULO = 'INFORMACIÓN DE CONTACTO DE LOS HERMANOS DE LA CONGREGACIÓN UMACHIRI';
const PE_COLUMNAS = [
    { titulo: 'ID', ancho: 6, centrado: true, campo: (p, n) => n },
    { titulo: 'Grupo', ancho: 7, centrado: true, campo: (p) => Number(p.grupo) || '' },
    { titulo: 'Nombres y Apellidos', ancho: 38, campo: (p) => String(p.nombre || '') },
    { titulo: 'Celular', ancho: 12, centrado: true, campo: (p) => String(p.telefono || '') },
    { titulo: 'Dirección', ancho: 30, campo: (p) => String(p.direccion || '') },
    // Los familiares son filas aparte; en la hoja se juntan con " / ", como en la lista impresa
    { titulo: 'Familiar de Contacto', ancho: 46, campo: (p) => unirContactos(p, 'nombre') },
    { titulo: 'Parentesco', ancho: 16, centrado: true, campo: (p) => unirContactos(p, 'parentesco') },
    { titulo: 'Celular Familiar', ancho: 22, centrado: true, campo: (p) => unirContactos(p, 'telefono') }
];
const PE_BORDE = { style: 'thin', color: { argb: 'FFBFBFBF' } };
const unirContactos = (p, campo) => ((p && p.contactos) || []).map(c => String(c[campo] || '')).join(' / ');

// Los publicadores que se exportan: todos los que el usuario puede ver, ordenados por grupo y nombre
async function peTraerPublicadores() {
    const grupo = isGlobal ? 0 : session.grupo;
    const res = await fetch(`/api/publicadores?grupo=${grupo}`);
    if (!res.ok) throw new Error('No se pudo leer la lista de publicadores.');
    const lista = await res.json();
    return lista.slice().sort((a, b) => (Number(a.grupo) - Number(b.grupo)) || String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es'));
}

const peFila = (pub, n) => PE_COLUMNAS.map(c => c.campo(pub, n));

function peLibro(ExcelJS, publicadores) {
    const libro = new ExcelJS.Workbook();
    const hoja = libro.addWorksheet('Contactos', {
        views: [{ state: 'frozen', ySplit: 2 }],
        pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:2', margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } }
    });
    hoja.columns = PE_COLUMNAS.map(c => ({ width: c.ancho }));
    const ultima = PE_COLUMNAS.length;

    // Fila 1: el título de la lista, a lo ancho de toda la tabla
    const titulo = hoja.addRow([PE_TITULO]);
    hoja.mergeCells(1, 1, 1, ultima);
    titulo.getCell(1).font = { bold: true, size: 12 };
    titulo.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    titulo.height = 26;
    for (let i = 1; i <= ultima; i++) titulo.getCell(i).border = { top: PE_BORDE, left: PE_BORDE, bottom: PE_BORDE, right: PE_BORDE };

    // Fila 2: la cabecera de las columnas
    const cabecera = hoja.addRow(PE_COLUMNAS.map(c => c.titulo));
    cabecera.height = 20;
    PE_COLUMNAS.forEach((c, i) => {
        const celda = cabecera.getCell(i + 1);
        celda.font = { bold: true };
        celda.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        celda.border = { top: PE_BORDE, left: PE_BORDE, bottom: PE_BORDE, right: PE_BORDE };
    });

    // Una fila por publicador, numeradas de corrido y ya ordenadas por grupo
    publicadores.forEach((pub, i) => {
        const fila = hoja.addRow(peFila(pub, i + 1));
        const inactivo = !Number(pub.activo);
        PE_COLUMNAS.forEach((c, j) => {
            const celda = fila.getCell(j + 1);
            celda.border = { top: PE_BORDE, left: PE_BORDE, bottom: PE_BORDE, right: PE_BORDE };
            celda.alignment = { vertical: 'middle', horizontal: c.centrado ? 'center' : 'left' };
            // Los inactivos se siguen viendo, pero en gris y cursiva para distinguirlos
            if (inactivo) celda.font = { color: { argb: 'FF9CA3AF' }, italic: true };
        });
    });
    hoja.autoFilter = { from: { row: 2, column: 1 }, to: { row: publicadores.length + 2, column: ultima } };
    return libro;
}

async function descargarPublicadoresExcel() {
    const btn = document.getElementById('btnPublicadoresExcel');
    try {
        if (btn) btn.disabled = true;
        const publicadores = await peTraerPublicadores();
        if (publicadores.length === 0) { Swal.fire('Nada que descargar', 'No hay publicadores para exportar.', 'info'); return; }
        const ExcelJS = await bxCargarLibreria();
        const libro = peLibro(ExcelJS, publicadores);
        const blob = new Blob([await libro.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const hoy = new Date();
        const nombre = `Datos_personales_${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}.xlsx`;
        await entregarArchivo(blob, nombre, 'Excel listo');
        if (!esMovil()) Toast.fire({ icon: 'success', title: `Excel descargado (${publicadores.length} publicadores)` });
    } catch (e) {
        console.error(e);
        Swal.fire('Error', e.message || 'No se pudo generar el Excel.', 'error');
    } finally { if (btn) btn.disabled = false; }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { peLibro, peFila, PE_COLUMNAS, PE_TITULO };
