// Descarga de la Bitácora de Predicación en Excel (.xlsx). Exporta lo que se está viendo (respeta los filtros).
const BX_LIBRERIA = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
const BX_COLUMNAS = [
    { titulo: 'Fecha registro', ancho: 15, tipo: 'fecha' },
    { titulo: 'Fecha inicio', ancho: 14, tipo: 'fecha' },
    { titulo: 'Fecha cierre', ancho: 14, tipo: 'fecha' },
    { titulo: 'Territorio', ancho: 11, tipo: 'numero' },
    { titulo: 'Vuelta', ancho: 8, tipo: 'numero' },
    { titulo: 'Manzanas predicadas', ancho: 26 },
    { titulo: 'Manzanas completas', ancho: 26 },
    { titulo: 'Manzanas incompletas', ancho: 24 },
    { titulo: 'Turno', ancho: 16 },
    { titulo: 'Conductor', ancho: 34 },
    { titulo: 'Estado territorio', ancho: 18 }
];

// 'AAAA-MM-DD...' -> fecha real de Excel (en UTC para que no se corra un día)
function bxFecha(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
}

function bxFila(b, detalle) {
    const cierra = b.estado_territorio === 'CIERRE' || b.estado_territorio === 'INICIO - CIERRE';
    const cierre = b.fecha_cierre || (cierra ? b.fecha : null);
    return [
        bxFecha(b.fecha_registro || cierre || b.fecha),
        bxFecha(b.fecha),
        bxFecha(cierre),
        Number(b.territorio_numero) || String(b.territorio_numero || ''),
        Number(b.ciclo) || 1,
        String(b.manzanas || ''),
        detalle.completas.join(', '),
        detalle.incompletas.join(', '),
        String(b.turno_nombre || ''),
        String(b.conductor_nombre || ''),
        String(b.estado_territorio || '')
    ];
}

function bxLibro(ExcelJS, filas) {
    const libro = new ExcelJS.Workbook();
    const hoja = libro.addWorksheet('Bitácora', {
        views: [{ state: 'frozen', ySplit: 1 }],
        pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1', margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } }
    });
    hoja.columns = BX_COLUMNAS.map(c => ({ header: c.titulo, width: c.ancho }));
    filas.forEach(f => hoja.addRow(f));

    const borde = { style: 'thin', color: { argb: 'FFBFBFBF' } };
    hoja.eachRow((fila, n) => {
        BX_COLUMNAS.forEach((col, i) => {
            const celda = fila.getCell(i + 1);
            celda.border = { top: borde, left: borde, bottom: borde, right: borde };
            celda.alignment = { vertical: 'middle', wrapText: true, horizontal: n === 1 || col.tipo ? 'center' : 'left' };
            if (n === 1) {
                celda.font = { bold: true, color: { argb: 'FFFFFFFF' } };
                celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
            } else if (col.tipo === 'fecha') {
                celda.numFmt = 'dd/mm/yyyy';
            }
        });
    });
    hoja.autoFilter = { from: { row: 1, column: 1 }, to: { row: filas.length + 1, column: BX_COLUMNAS.length } };
    return libro;
}

// La librería de Excel solo se descarga la primera vez que se usa el botón
function bxCargarLibreria() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = BX_LIBRERIA;
        s.onload = () => resolve(window.ExcelJS);
        s.onerror = () => { s.remove(); reject(new Error('No se pudo cargar la librería de Excel. Revisa tu conexión.')); };
        document.head.appendChild(s);
    });
}

async function descargarBitacoraExcel() {
    const registros = filtrarBitacora();
    if (registros.length === 0) { Swal.fire('Nada que descargar', 'No hay registros con los filtros seleccionados.', 'info'); return; }
    const btn = document.getElementById('btnBitacoraExcel');
    try {
        if (btn) btn.disabled = true;
        const ExcelJS = await bxCargarLibreria();
        const libro = bxLibro(ExcelJS, registros.map(b => bxFila(b, parseDetalleManzanasRowCliente(b))));
        const blob = new Blob([await libro.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const hoy = new Date();
        const nombre = `Bitacora_predicacion_${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}.xlsx`;
        await entregarArchivo(blob, nombre, 'Excel listo');
        if (!esMovil()) Toast.fire({ icon: 'success', title: `Excel descargado (${registros.length} registros)` });
    } catch (e) {
        console.error(e);
        Swal.fire('Error', e.message || 'No se pudo generar el Excel.', 'error');
    } finally { if (btn) btn.disabled = false; }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { bxLibro, bxFila, bxFecha };
