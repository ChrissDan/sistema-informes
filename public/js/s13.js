// S-13 "Registro de asignación de territorio" con el mismo diseño del formato original (A4, 20 territorios por hoja,
// 4 asignaciones por territorio). Las medidas (en puntos) salen del formato que se usaba hasta ahora.
const S13 = {
    ancho: 595.28, filasPorHoja: 20, ciclosPorHoja: 4,
    xIzq: 34, xNum: 69.5, xUlt: 133, anchoGrupo: 106.7,
    yTabla: 108.5, ySub: 125, yFilas: 145.8, altoFila: 31.6
};

function s13Fecha(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
    return m ? `${+m[3]}/${+m[2]}/${m[1].slice(2)}` : '';
}
function s13Iso(v) { return /^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : ''; }
function s13Nombre(n) { return String(n || '').replace(/^\s*(hnos?|hnas?)\.?\s+/i, '').trim(); }

// Convierte la respuesta de /api/territorios/s13 en las filas del año de servicio (sept. del año anterior a agosto)
function s13Filas(data, anio) {
    const desde = `${anio - 1}-09-01`, hasta = `${anio}-08-31`;
    return data.filter(it => it.territorio && it.territorio.activo !== 0).map(it => {
        const ciclos = [...(it.ciclos || [])].sort((a, b) => a.ciclo - b.ciclo);
        const delAnio = ciclos.filter(c => s13Iso(c.fecha_inicio) <= hasta && (!s13Iso(c.fecha_cierre) || s13Iso(c.fecha_cierre) >= desde));
        // última vez que se completó ANTES de lo que se lista
        const previos = ciclos.filter(c => s13Iso(c.fecha_cierre) && s13Iso(c.fecha_cierre) < desde).map(c => s13Iso(c.fecha_cierre)).sort();
        return { numero: String(it.territorio.numero), ultima: previos.pop() || '', ciclos: delAnio };
    });
}

// Páginas: cada bloque de 20 territorios; si alguno tiene más de 4 asignaciones se agrega otra hoja del mismo bloque
function s13Paginas(filas) {
    const paginas = [];
    for (let i = 0; i < filas.length; i += S13.filasPorHoja) {
        const bloque = filas.slice(i, i + S13.filasPorHoja);
        const hojas = Math.max(1, ...bloque.map(f => Math.ceil(f.ciclos.length / S13.ciclosPorHoja)));
        for (let h = 0; h < hojas; h++) {
            paginas.push(bloque.map(f => {
                const ini = h * S13.ciclosPorHoja;
                const anterior = h === 0 ? f.ultima : s13Iso((f.ciclos.slice(0, ini).filter(c => s13Iso(c.fecha_cierre)).pop() || {}).fecha_cierre) || f.ultima;
                return { numero: f.numero, ultima: anterior, ciclos: f.ciclos.slice(ini, ini + S13.ciclosPorHoja) };
            }));
        }
    }
    return paginas.length ? paginas : [[]];
}

function s13Dibujar(doc, filas, anio) {
    const g = S13, xDer = g.xUlt + g.anchoGrupo * 4;
    const yFin = g.yFilas + g.altoFila * g.filasPorHoja;
    const texto = (t, x, y, tam, negrita, anchoMax) => {
        doc.setFont('helvetica', negrita ? 'bold' : 'normal');
        let s = tam; doc.setFontSize(s);
        while (anchoMax && doc.getTextWidth(String(t)) > anchoMax && s > 5) { s -= 0.5; doc.setFontSize(s); }
        doc.text(String(t), x, y, { align: 'center' });
    };
    const linea = (x1, y1, x2, y2, w) => { doc.setLineWidth(w); doc.line(x1, y1, x2, y2); };
    doc.setDrawColor(0); doc.setTextColor(0);

    texto('REGISTRO DE ASIGNACIÓN DE TERRITORIO', g.ancho / 2, 66, 14, true);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Año de servicio:', 36, 95);
    texto(anio, 162, 95, 12, true);
    linea(135, 97.5, 190, 97.5, 0.8);

    // encabezado
    doc.setFillColor(217, 217, 217);
    doc.rect(g.xIzq, g.yTabla, xDer - g.xIzq, g.yFilas - g.yTabla, 'F');
    const cNum = (g.xIzq + g.xNum) / 2, cUlt = (g.xNum + g.xUlt) / 2;
    texto('Núm.', cNum, 123, 9, true); texto('de terr.', cNum, 133, 9, true);
    texto('Última fecha', cUlt, 120, 9, true); texto('en que se', cUlt, 130, 9, true); texto('completó*', cUlt, 140, 9, true);
    for (let k = 0; k < g.ciclosPorHoja; k++) {
        const x = g.xUlt + k * g.anchoGrupo, mitad = g.anchoGrupo / 2;
        texto('Asignado a', x + mitad, 120, 9, true);
        texto('Fecha en que', x + mitad / 2, 133, 7.5, true); texto('se asignó', x + mitad / 2, 142, 7.5, true);
        texto('Fecha en que', x + mitad * 1.5, 133, 7.5, true); texto('se completó', x + mitad * 1.5, 142, 7.5, true);
    }

    // contenido
    for (let i = 0; i < g.filasPorHoja; i++) {
        const f = filas[i];
        if (!f) continue;
        const y = g.yFilas + i * g.altoFila;
        texto(f.numero, cNum, y + 19.5, 11, false);
        texto(s13Fecha(f.ultima), cUlt, y + 19.5, 11, false, g.xUlt - g.xNum - 6);
        f.ciclos.forEach((c, k) => {
            const x = g.xUlt + k * g.anchoGrupo, mitad = g.anchoGrupo / 2;
            texto(s13Nombre(c.conductor_inicio), x + mitad, y + 12, 11, false, g.anchoGrupo - 6);
            texto(s13Fecha(c.fecha_inicio), x + mitad / 2, y + 27.5, 11, false, mitad - 4);
            texto(s13Fecha(c.fecha_cierre), x + mitad * 1.5, y + 27.5, 11, false, mitad - 4);
        });
    }

    // líneas finas: mitad de cada fila y división de las dos fechas
    for (let i = 0; i < g.filasPorHoja; i++) {
        const y = g.yFilas + i * g.altoFila, ym = y + g.altoFila / 2;
        linea(g.xUlt, ym, xDer, ym, 0.9);
        for (let k = 0; k < g.ciclosPorHoja; k++) { const x = g.xUlt + k * g.anchoGrupo + g.anchoGrupo / 2; linea(x, ym, x, y + g.altoFila, 0.9); }
    }
    linea(g.xUlt, g.ySub, xDer, g.ySub, 0.9);
    for (let k = 0; k < g.ciclosPorHoja; k++) { const x = g.xUlt + k * g.anchoGrupo + g.anchoGrupo / 2; linea(x, g.ySub, x, g.yFilas, 0.9); }
    linea(g.xNum, g.yTabla, g.xNum, yFin, 0.9);
    // líneas gruesas: borde, entre territorios y entre asignaciones
    for (let i = 0; i <= g.filasPorHoja; i++) linea(g.xIzq, g.yFilas + i * g.altoFila, xDer, g.yFilas + i * g.altoFila, 2.2);
    linea(g.xIzq, g.yTabla, xDer, g.yTabla, 2.2);
    linea(g.xIzq, g.yTabla, g.xIzq, yFin, 2.2);
    for (let k = 0; k <= g.ciclosPorHoja; k++) linea(g.xUlt + k * g.anchoGrupo, g.yTabla, g.xUlt + k * g.anchoGrupo, yFin, 2.2);

    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5);
    doc.text('*Cuando comience una nueva página, anote en esta columna la última fecha en que los territorios se completaron.', 36, 791);
    doc.setFontSize(10); doc.text('S-13-S  1/22', 36, 806);
}

function s13Documento(jsPDF, data, anio) {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    s13Paginas(s13Filas(data, anio)).forEach((filas, i) => { if (i > 0) doc.addPage(); s13Dibujar(doc, filas, anio); });
    return doc;
}

async function descargarS13PDF() {
    try {
        const res = await fetch('/api/territorios/s13');
        const data = await res.json();
        if (!res.ok || !Array.isArray(data)) throw new Error(data.error || 'Respuesta inválida');
        const anio = parseInt(getAnio(), 10);
        const doc = s13Documento(window.jspdf.jsPDF, data, anio);
        const nombre = `S-13_Registro_de_territorio_${anio}.pdf`;
        if (esMovil()) await entregarArchivo(doc.output('blob'), nombre, `S-13 ${anio} listo`);
        else { doc.save(nombre); Toast.fire({ icon: 'success', title: `S-13 del año de servicio ${anio} descargado` }); }
    } catch (e) {
        console.error(e);
        Swal.fire('Error', 'No se pudo generar el PDF S-13.', 'error');
    }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { s13Documento, s13Filas, s13Paginas, s13Fecha };
