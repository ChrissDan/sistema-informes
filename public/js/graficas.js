// Gráficas del dashboard y reporte anual de asistencia en PDF
// (script clásico: comparte el ámbito global con el resto de archivos; el orden de carga está en dashboard.html)
let chartCursosInstance = null;
async function cargarGraficaCursos() {
    const ctx = document.getElementById('graficaCursos'); if (!ctx) return; const grp = isGlobal ? 0 : session.grupo;
    try {
        if (chartCursosInstance) chartCursosInstance.destroy();
        const res = await fetch(`/api/dashboard/cursos-por-mes?grupo=${grp}&anio_servicio=${getAnio()}`);
        const data = await res.json();
        const ORDEN_AÑO = ['SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE', 'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO'];
        const datosPorMes = {}; ORDEN_AÑO.forEach(m => datosPorMes[m] = { pub: 0, aux: 0, reg: 0, hasData: false });
        data.forEach(r => { const m = (r.mes || '').toUpperCase().trim(); if (datosPorMes[m]) { datosPorMes[m].hasData = true; datosPorMes[m].pub = parseInt(r.pub) || 0; datosPorMes[m].aux = parseInt(r.aux) || 0; datosPorMes[m].reg = parseInt(r.reg) || 0; } });
        const labelsMeses = []; const dataPub = []; const dataAux = []; const dataReg = [];
        ORDEN_AÑO.forEach(m => { if (datosPorMes[m].hasData) { labelsMeses.push(m.substring(0, 3)); dataPub.push(datosPorMes[m].pub); dataAux.push(datosPorMes[m].aux); dataReg.push(datosPorMes[m].reg); } });
        if (labelsMeses.length === 0) { labelsMeses.push("Sin Datos"); dataPub.push(0); dataAux.push(0); dataReg.push(0); }
        chartCursosInstance = new Chart(ctx, { type: 'bar', data: { labels: labelsMeses, datasets: [{ label: 'PUB+PNB', data: dataPub, backgroundColor: '#3b82f6', borderRadius: 4 }, { label: 'AUX I+M+C', data: dataAux, backgroundColor: '#8b5cf6', borderRadius: 4 }, { label: 'REGULARES', data: dataReg, backgroundColor: '#10b981', borderRadius: 4 }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: true, position: 'bottom' }, tooltip: { mode: 'index', intersect: false, callbacks: { footer: function (ti) { let t = 0; ti.forEach(function (i) { t += i.raw; }); return '\nTotal: ' + t; } } } }, scales: { y: { beginAtZero: true, grid: { borderDash: [5, 5], color: isDarkTheme() ? '#242424' : '#e2e8f0' } }, x: { grid: { display: false } } } } });
    } catch (e) {}
}

let chartComparativaInstance = null;
async function cargarGraficaComparativa() {
    const ctx = document.getElementById('graficaComparativa'); if (!ctx) return; const grp = isGlobal ? 0 : session.grupo;
    try {
        if (chartComparativaInstance) chartComparativaInstance.destroy();
        const res = await fetch(`/api/dashboard/cursos-comparativa?grupo=${grp}&anio_servicio=${getAnio()}`); // AÑO AÑADIDO
        const data = await res.json();
        const ORDEN_AÑO = ['SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE', 'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO'];
        const datosPorMes = {}; ORDEN_AÑO.forEach(m => datosPorMes[m] = { con: 0, sin: 0, hasData: false });
        data.forEach(r => { const m = (r.mes || '').toUpperCase().trim(); if (datosPorMes[m]) { datosPorMes[m].hasData = true; datosPorMes[m].con = parseInt(r.con_cursos) || 0; datosPorMes[m].sin = parseInt(r.sin_cursos) || 0; } });
        const labelsMeses = []; const dataConCursos = []; const dataSinCursos = [];
        ORDEN_AÑO.forEach(m => { if (datosPorMes[m].hasData) { labelsMeses.push(m.substring(0, 3)); dataConCursos.push(datosPorMes[m].con); dataSinCursos.push(datosPorMes[m].sin); } });
        if (labelsMeses.length === 0) { labelsMeses.push("Sin Datos"); dataConCursos.push(0); dataSinCursos.push(0); }
        chartComparativaInstance = new Chart(ctx, { type: 'line', data: { labels: labelsMeses, datasets: [{ label: 'INFORMAN CURSOS', data: dataConCursos, borderColor: '#3b82f6', backgroundColor: '#3b82f6', tension: 0.3, pointRadius: 5, borderWidth: 3 }, { label: 'NO INFORMAN CURSOS', data: dataSinCursos, borderColor: '#f97316', backgroundColor: '#f97316', tension: 0.3, pointRadius: 5, borderWidth: 3 }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: true, position: 'bottom' }, tooltip: { mode: 'index', intersect: false, callbacks: { label: function (context) { let v = context.raw; let t = 0; context.chart.data.datasets.forEach(d => { t += d.data[context.dataIndex]; }); let p = t > 0 ? Math.round((v / t) * 100) : 0; return ` ${context.dataset.label}: ${v} (${p}%)`; } } } }, scales: { y: { beginAtZero: true, grid: { borderDash: [5, 5], color: isDarkTheme() ? '#242424' : '#e2e8f0' } }, x: { grid: { display: false } } } } });
    } catch (e) {}
}

let chartAsistenciaInstance = null;
async function cargarGraficaAsistencia() {
    const ctx = document.getElementById('graficaAsistencia'); if (!ctx) return;
    try {
        if (chartAsistenciaInstance) chartAsistenciaInstance.destroy();
        const res = await fetch(`/api/dashboard/asistencia-comparativa?anio_servicio=${getAnio()}`); // AÑO AÑADIDO
        const data = await res.json();
        const ORDEN_AÑO = ['SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE', 'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO'];
        const labelsMeses = []; const dataPresencial = []; const dataZoom = [];
        ORDEN_AÑO.forEach(m => { let mesAbrev = m.substring(0, 3); if (mesAbrev === 'SEP') mesAbrev = 'SET'; labelsMeses.push([mesAbrev, 'ES']); labelsMeses.push([mesAbrev, 'FS']); });
        for(let i = 0; i < 24; i++) { dataPresencial.push(0); dataZoom.push(0); }
        data.forEach(r => {
            const m = (r.mes || '').toUpperCase().trim(); const mesIndex = ORDEN_AÑO.indexOf(m);
            if (mesIndex !== -1) {
                const finalIndex = (mesIndex * 2) + (r.tipo === 'ENTRE SEMANA' ? 0 : 1);
                if (r.modalidad === 'PRESENCIAL') dataPresencial[finalIndex] = r.promedio; else if (r.modalidad === 'ZOOM') dataZoom[finalIndex] = r.promedio;
            }
        });
        let lastDataIndex = 23; while(lastDataIndex >= 0 && dataPresencial[lastDataIndex] === 0 && dataZoom[lastDataIndex] === 0) { lastDataIndex--; }
        let finalLabels = labelsMeses.slice(0, lastDataIndex + 1); let finalPres = dataPresencial.slice(0, lastDataIndex + 1); let finalZoom = dataZoom.slice(0, lastDataIndex + 1);
        if (finalLabels.length === 0) { finalLabels = [['Sin', 'Datos']]; finalPres = [0]; finalZoom = [0]; }
        chartAsistenciaInstance = new Chart(ctx, { type: 'bar', data: { labels: finalLabels, datasets: [{ label: 'PRESENCIAL', data: finalPres, backgroundColor: '#4472c4' }, { label: 'ZOOM', data: finalZoom, backgroundColor: '#ed7d31' }] }, options: { responsive: true, maintainAspectRatio: false, scales: { x: { stacked: true, grid: { display: false }, ticks: { font: { size: 10, weight: 'bold' }, color: isDarkTheme() ? '#a1a1a1' : '#64748b' } }, y: { stacked: true, beginAtZero: true, grid: { color: isDarkTheme() ? '#242424' : '#e2e8f0' } } }, plugins: { legend: { display: true, position: 'bottom', labels: { usePointStyle: true, boxWidth: 10 } }, tooltip: { mode: 'index', intersect: false, callbacks: { footer: function(ti) { let t = 0; ti.forEach(function(i) { t += i.raw; }); return '\nTotal: ' + t; } } } } } });
    } catch (e) {}
}

// --- REPORTE DE ASISTENCIA EN EL FORMULARIO OFICIAL S-88 ---
// La hoja en blanco está en public/plantillas/S-88.pdf. Para actualizar el formato basta con
// reemplazar ese archivo conservando los nombres de los campos.
// Tiene dos tablas (reunión de entre semana arriba, fin de semana abajo) y cada una guarda DOS años
// de servicio, uno en cada mitad:
//     columna izquierda -> campos "1-..." (entre semana) y "3-..." (fin de semana)
//     columna derecha   -> campos "2-..." (entre semana) y "4-..." (fin de semana)
// Los meses van del 1 al 12 empezando en septiembre, igual que el año de servicio.
const MESES_S88 = ['SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE', 'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO'];

async function obtenerPlantillaS88() {
    const r = await fetch('/plantillas/S-88.pdf', { cache: 'no-cache' });
    if (!r.ok) throw falloClaro(`El servidor no entregó la plantilla oficial de la S-88 (error ${r.status}). Si llevas mucho rato con esta página abierta, recarga y vuelve a intentarlo; si sigue igual, avisa a quien administra el sistema.`);
    return await r.arrayBuffer();
}

// Resume un año: por cada mes y tipo de reunión, cuántas reuniones hubo y la asistencia total.
// Presencial y Zoom son la MISMA reunión: la asistencia se suma y el número de reuniones es el
// mayor de las dos modalidades (si presencial tuvo 4 semanas y Zoom 4, fueron 4 reuniones, no 8).
function resumirAsistenciaS88(reuniones) {
    const vacio = () => MESES_S88.map(() => ({ reuniones: 0, total: 0 }));
    const resumen = { 'ENTRE SEMANA': vacio(), 'FIN DE SEMANA': vacio() };
    (reuniones || []).forEach(r => {
        const tabla = resumen[r.tipo];
        if (!tabla) return;
        const i = MESES_S88.indexOf(String(r.mes || '').toUpperCase().trim());
        if (i === -1) return;
        const semanas = [r.sem1, r.sem2, r.sem3, r.sem4, r.sem5].map(v => parseInt(v) || 0);
        tabla[i].total += semanas.reduce((a, b) => a + b, 0);
        tabla[i].reuniones = Math.max(tabla[i].reuniones, semanas.filter(v => v > 0).length);
    });
    return resumen;
}

// Rellena una de las dos columnas de la hoja con un año de servicio completo.
function escribirAnioEnS88(form, bloqueEntre, bloqueFin, anio, reuniones) {
    const poner = (campo, texto) => {
        try { const f = form.getTextField(campo); if (f) f.setText(texto === null || texto === undefined ? '' : String(texto)); }
        catch (e) {}
    };
    const resumen = resumirAsistenciaS88(reuniones);
    poner(`Service Year_${bloqueEntre}`, anio);
    poner(`Service Year_${bloqueFin}`, anio);
    [['ENTRE SEMANA', bloqueEntre], ['FIN DE SEMANA', bloqueFin]].forEach(([tipo, bloque]) => {
        const promedios = [];
        resumen[tipo].forEach((mes, i) => {
            if (!mes.reuniones) return;
            const promedio = Math.round(mes.total / mes.reuniones);
            promedios.push(promedio);
            poner(`${bloque}-Meeting_${i + 1}`, mes.reuniones);
            poner(`${bloque}-Attendance_${i + 1}`, mes.total);
            poner(`${bloque}-Average_${i + 1}`, promedio);
        });
        // "Promedio de asistencia mensual": la media de los promedios de los meses con datos
        if (promedios.length) poner(`${bloque}-Average_Total`, Math.round(promedios.reduce((a, b) => a + b, 0) / promedios.length));
    });
    return resumen;
}

async function descargarReporteAsistencia() {
    if (faltanLibreriasPDF(false)) return;
    const anio = Number(getAnio());
    Swal.fire({ title: 'Generando el S-88...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });

    try {
        const traerAnio = async (a) => {
            try { const res = await fetch(`/api/reuniones?anio_servicio=${a}`); return res.ok ? await res.json() : []; }
            catch (e) { return []; }
        };
        const delAnio = await traerAnio(anio);
        if (!delAnio.length) {
            Swal.fire('Vacío', `No hay datos de reuniones registrados para el año ${anio}.`, 'info');
            return;
        }

        // La hoja tiene sitio para dos años de servicio. Se acompaña con el año vecino que tenga
        // datos y se colocan en orden, el más antiguo a la izquierda, como en la hoja impresa.
        const anterior = await traerAnio(anio - 1);
        let columnas = [{ anio, reuniones: delAnio }];
        if (anterior.length) {
            columnas = [{ anio: anio - 1, reuniones: anterior }, ...columnas];
        } else {
            const siguiente = await traerAnio(anio + 1);
            if (siguiente.length) columnas = [...columnas, { anio: anio + 1, reuniones: siguiente }];
        }

        const { PDFDocument } = PDFLib;
        const pdfDoc = await PDFDocument.load(await obtenerPlantillaS88());
        const form = pdfDoc.getForm();
        columnas.forEach((col, n) => escribirAnioEnS88(form, n + 1, n + 3, col.anio, col.reuniones));
        form.flatten();

        const bytes = await pdfDoc.save();
        const nombre = columnas.length > 1
            ? `S-88_Asistencia_${columnas[0].anio}-${columnas[1].anio}.pdf`
            : `S-88_Asistencia_${anio}.pdf`;
        Swal.close();
        await entregarArchivo(new Blob([bytes], { type: 'application/pdf' }), nombre, 'Registro de asistencia listo');

    } catch (error) {
        avisarFalloDescarga(error, 'No se pudo generar el registro de asistencia');
    }
}

document.addEventListener("DOMContentLoaded", () => {
    if (!veModulo('dashboard')) return;
    cargarGraficaCursos();
    cargarGraficaComparativa();
    cargarGraficaAsistencia();
});

