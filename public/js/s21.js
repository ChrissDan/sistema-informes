// Tarjetas S-21 (individual, ZIP masivo y totales de congregación)
// (script clásico: comparte el ámbito global con el resto de archivos; el orden de carga está en dashboard.html)
// --- PLANTILLA S-21 EN BLANCO (incluida en el proyecto: public/plantillas/S-21.pdf) ---
// Ya no hay que elegir el archivo cada vez. Para actualizar el formato, reemplaza ese PDF conservando los nombres de campos.
async function obtenerPlantillaS21() {
    const r = await fetch('/plantillas/S-21.pdf', { cache: 'no-cache' });
    if (!r.ok) throw falloClaro(`El servidor no entregó la plantilla oficial de la S-21 (error ${r.status}). Si llevas mucho rato con esta página abierta, recarga y vuelve a intentarlo; si sigue igual, avisa a quien administra el sistema.`);
    return await r.arrayBuffer();
}

// --- LA TARJETA, SIN LA MEDIA HOJA EN BLANCO ---
// La plantilla oficial viene en una hoja A4 y la tarjeta ocupa solo la parte de arriba, así que al
// imprimirla salía media hoja vacía. Aquí se recorta la página al recuadro de la tarjeta: queda de
// 585.5 x 440.2 pt (20.7 x 15.5 cm), parecida a una A5 apaisada.
// Medidas tomadas sobre public/plantillas/S-21.pdf (A4 de 595.2 x 841.9 pt), contadas desde la esquina
// superior izquierda: del título hasta la línea de "Total". Si reemplazas la plantilla, vuelve a medirlas.
const TARJETA_S21 = { izquierda: 16.8, arriba: 41.9, derecha: 578.3, abajo: 458.1, margen: 12 };

function recortarATarjeta(pdfDoc) {
    const { izquierda, arriba, derecha, abajo, margen } = TARJETA_S21;
    const ancho = (derecha - izquierda) + margen * 2, alto = (abajo - arriba) + margen * 2;
    for (const pagina of pdfDoc.getPages()) {
        const caja = pagina.getMediaBox();
        // Si la plantilla cambiara de tamaño, es mejor dejar la hoja entera que recortar a ciegas
        if (caja.width < derecha + margen || caja.height < abajo + margen) continue;
        const x = caja.x + izquierda - margen;
        const y = caja.y + caja.height - abajo - margen;   // el PDF cuenta la altura desde abajo
        pagina.setMediaBox(x, y, ancho, alto);
        pagina.setCropBox(x, y, ancho, alto);
    }
}

// --- ELEGIR EL AÑO ANTES DE DESCARGAR ---
// Antes bajaba siempre el año del selector de arriba. Ahora se pregunta: un año suelto o todos.
async function aniosDeTarjetas() {
    let conInformes = [];
    try { const r = await fetch('/api/tarjetas/anios'); if (r.ok) conInformes = await r.json(); } catch (e) {}
    // Se suman los del selector de arriba por si un año todavía no tiene informes
    const delSelector = [...document.querySelectorAll('#globalAnioSelect option')].map(o => Number(o.value));
    return [...new Set([...conInformes.map(Number), ...delSelector])].filter(Boolean).sort((a, b) => b - a);
}

// Devuelve el año elegido, 'todos', o null si la persona cancela
async function elegirAnioTarjetas(titulo) {
    const opciones = new Map();   // un Map, no un objeto: así "Todos los años" queda primero
    opciones.set('todos', 'Todos los años');
    (await aniosDeTarjetas()).forEach(a => opciones.set(String(a), `Año ${a}`));
    const { value } = await Swal.fire({
        title: titulo,
        text: 'Con "Todos los años" la tarjeta lleva una hoja por cada año.',
        input: 'select',
        inputOptions: opciones,
        inputValue: String(getAnio()),
        showCancelButton: true,
        confirmButtonText: '<i class="fa-solid fa-download"></i> Descargar',
        cancelButtonText: 'Cancelar'
    });
    return value || null;
}

// Los años en los que esta persona informó algo; si nunca informó, una sola hoja con el año más reciente
function aniosConInformes(informes, aniosPosibles) {
    const suyos = [...new Set((informes || []).map(i => Number(i.anio_servicio)).filter(Boolean))].sort((a, b) => a - b);
    return suyos.length ? suyos : [Number(aniosPosibles[0]) || Number(getAnio())];
}

// Una tarjeta con una hoja por año: se arma cada año por separado y se pegan en un solo PDF
async function tarjetaPorAnios(plantillaBuffer, pub, informes, anios) {
    if (anios.length === 1) return await rellenarPlantillaPersonalizada(plantillaBuffer, { informes }, pub, anios[0]);
    const { PDFDocument } = PDFLib;
    const libro = await PDFDocument.create();
    for (const anio of anios) {
        const delAnio = (informes || []).filter(i => String(i.anio_servicio) === String(anio));
        const hoja = await PDFDocument.load(await rellenarPlantillaPersonalizada(plantillaBuffer, { informes: delAnio }, pub, anio));
        const [pagina] = await libro.copyPages(hoja, [0]);   // copiar la página conserva su tamaño recortado
        libro.addPage(pagina);
    }
    return await libro.save();
}

// --- GENERACIÓN MASIVA DE TARJETAS S-21 EN ZIP ---
async function generarTarjetasMasivasZIP() {
    if (faltanLibreriasPDF(true)) return;
    try {
        const elegido = await elegirAnioTarjetas('Descargar tarjetas S-21');
        if (!elegido) return;   // canceló
        const aniosPosibles = await aniosDeTarjetas();
        const plantillaBuffer = await obtenerPlantillaS21();

        Swal.fire({
            title: 'Generando Tarjetas...',
            html: 'Procesando historial y organizando en carpetas.<br><b id="tarjetasAvance">Preparando…</b><br>No cierres esta ventana.',
            allowOutsideClick: false,
            didOpen: () => Swal.showLoading()
        });

        const zip = new JSZip();
        const todosLosAnios = elegido === 'todos';

        // Una sola petición trae a todos los publicadores con sus informes (antes eran N peticiones, una por publicador)
        const resTarjetas = await fetch(`/api/tarjetas?anio_servicio=${encodeURIComponent(elegido)}`);
        if (!resTarjetas.ok) throw falloClaro(`El servidor no entregó los datos de las tarjetas (error ${resTarjetas.status}). Si acabas de pasar mucho rato sin usar el sistema, vuelve a entrar.`);
        const tarjetas = await resTarjetas.json();
        const nombresUsados = new Set();
        // Con todos los años son varias hojas por persona y tarda un buen rato: se va contando en pantalla
        const aHacer = tarjetas.filter(t => t.publicador.activo || t.informes.length > 0).length;
        let hechas = 0;

        for (const item of tarjetas) {
            const pub = item.publicador;
            // activos e inactivos: los inactivos solo se incluyen si tienen informes
            if (!pub.activo && item.informes.length === 0) continue;

            hechas++;
            const avance = document.getElementById('tarjetasAvance');
            if (avance) avance.textContent = `Tarjeta ${hechas} de ${aHacer}`;
            await new Promise(r => setTimeout(r, 0));   // deja que la pantalla se refresque antes de la siguiente

            const anios = todosLosAnios ? aniosConInformes(item.informes, aniosPosibles) : [elegido];
            const pdfBytes = await tarjetaPorAnios(plantillaBuffer, pub, item.informes, anios);
            
            let nombreSeguro = (pub.nombre || 'SinNombre').replace(/[^a-zA-Z0-9]/g, '_');
            const nombreCarpeta = `Grupo ${pub.grupo}`; // subcarpeta por grupo
            if (nombresUsados.has(nombreCarpeta + '/' + nombreSeguro)) nombreSeguro += '_' + pub.id; // evita que dos publicadores con el mismo nombre se sobrescriban
            nombresUsados.add(nombreCarpeta + '/' + nombreSeguro);
            zip.folder(nombreCarpeta).file(`S21_${nombreSeguro}.pdf`, pdfBytes);
        }

        const contenidoZip = await zip.generateAsync({ type: 'blob' });
        Swal.close();
        const nombreZip = `Tarjetas_S21_${todosLosAnios ? 'Todos_los_anios' : elegido}.zip`;
        if (esMovil()) await entregarArchivo(contenidoZip, nombreZip, 'Tarjetas S-21 listas');
        else { descargarBlob(contenidoZip, nombreZip); Swal.fire('¡Éxito!', 'Las tarjetas han sido organizadas por grupos y descargadas.', 'success'); }

    } catch (error) {
        avisarFalloDescarga(error, 'No se pudieron generar las tarjetas');
    }
}

async function rellenarPlantillaPersonalizada(plantillaBuffer, dataHistorial, pub, anioHoja) {
    const { PDFDocument } = PDFLib; 
    const pdfDoc = await PDFDocument.load(plantillaBuffer); 
    const form = pdfDoc.getForm();

    const safeSetText = (field, text) => { try { const f = form.getTextField(field); if (f) f.setText(text ? text.toString() : ''); } catch (e) {} };
    const safeCheck = (field, condition) => { try { const f = form.getCheckBox(field); if (f && condition) f.check(); } catch (e) {} };

    // >>> NUEVO: Función auxiliar para invertir la fecha (De YYYY-MM-DD a DD-MM-YYYY) <<<
    const formatearFecha = (fechaIso) => {
        if (!fechaIso) return '';
        const soloFecha = fechaIso.split('T')[0]; // Toma la fecha limpia
        const partes = soloFecha.split('-'); // Corta en [YYYY, MM, DD]
        if (partes.length !== 3) return soloFecha;
        return `${partes[2]}-${partes[1]}-${partes[0]}`; // Lo arma al revés
    };

    // --- DATOS PERSONALES ---
    const nombreFinal = pub.nombre_completo || pub.nombre || '';
    safeSetText('900_1_Text_SanSerif', nombreFinal);
    
    // >>> ACTUALIZADO: Usamos la nueva función formatearFecha <<<
    safeSetText('900_2_Text_SanSerif', formatearFecha(pub.fecha_nacimiento));
    safeSetText('900_5_Text_SanSerif', formatearFecha(pub.fecha_bautismo));

    // Sexo y Esperanza
    if (pub.sexo === 'Hombre') safeCheck('900_3_CheckBox', true);
    if (pub.sexo === 'Mujer') safeCheck('900_4_CheckBox', true);
    if (pub.esperanza === 'Otras ovejas') safeCheck('900_6_CheckBox', true);
    if (pub.esperanza === 'Ungido') safeCheck('900_7_CheckBox', true);

    // Privilegios (Múltiples)
    const privsS21 = pub.privilegio_s21 || '';
    if (privsS21.includes('Anciano')) safeCheck('900_8_CheckBox', true);
    if (privsS21.includes('Siervo ministerial')) safeCheck('900_9_CheckBox', true);
    if (privsS21.includes('Precursor regular')) safeCheck('900_10_CheckBox', true);
    if (privsS21.includes('Precursor especial')) safeCheck('900_11_CheckBox', true);
    if (privsS21.includes('Misionero que sirve en el campo')) safeCheck('900_12_CheckBox', true);

    // Año de servicio (el de la hoja; con "todos los años" cada hoja lleva el suyo)
    safeSetText('900_13_Text_C_SanSerif', String(anioHoja || getAnio()));

    // --- INFORMES MENSUALES ---
    const mapaMeses = { 'septiembre': 20, 'octubre': 21, 'noviembre': 22, 'diciembre': 23, 'enero': 24, 'febrero': 25, 'marzo': 26, 'abril': 27, 'mayo': 28, 'junio': 29, 'julio': 30, 'agosto': 31 };
    let totalHoras = 0;

    if (dataHistorial && dataHistorial.informes) {
        dataHistorial.informes.forEach(inf => {
            const mesNombre = (inf.mes || '').toLowerCase().trim();
            const index = mapaMeses[mesNombre];
            if (index) {
                safeCheck(`901_${index}_CheckBox`, (inf.horas > 0 || inf.cursos > 0 || inf.predico === 'SI' || inf.predico === 1));
                if (inf.cursos > 0) safeSetText(`902_${index}_Text_C_SanSerif`, inf.cursos.toString());
                safeCheck(`903_${index}_CheckBox`, (inf.priv3 || '').toUpperCase().includes('AUX'));
                
                const cred = parseFloat(inf.credito_hrs) || 0;
                const hrs = parseFloat(inf.horas) || 0; // el crédito NO se suma: solo se anota en la columna de notas
                if (hrs > 0) { 
                    safeSetText(`904_${index}_S21_Value`, hrs.toString()); 
                    totalHoras += hrs; 
                }
                const nota = [inf.comentarios, cred > 0 ? `Incluye ${cred} h de crédito` : ''].filter(Boolean).join('. ');
                if (nota) safeSetText(`905_${index}_Text_SanSerif`, nota);
            }
        });
    }
    
    if (totalHoras > 0) safeSetText('904_32_S21_Value', totalHoras.toString());
    
    form.flatten();
    recortarATarjeta(pdfDoc);
    return await pdfDoc.save();
}

// --- GENERACIÓN DE REPORTES TOTALES DE CONGREGACIÓN (S-21) ---
async function descargarTotalesS21() {
    if (faltanLibreriasPDF(true)) return;
    try {
        const plantillaBuffer = await obtenerPlantillaS21();

        Swal.fire({ title: 'Generando Totales...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });

        const anio = getAnio();
        const res = await fetch(`/api/reportes/totales-s21?anio_servicio=${anio}`);
        if (!res.ok) throw falloClaro(`El servidor no entregó los totales del año ${anio} (error ${res.status}). Si llevas mucho rato sin usar el sistema, vuelve a entrar.`);
        const rawData = await res.json();
        if (!Array.isArray(rawData)) throw falloClaro('El servidor no devolvió los totales en el formato esperado. Vuelve a entrar al sistema y prueba otra vez.');

        // Estructura en blanco para los 12 meses
        const mesesEstructura = () => ({ SEPTIEMBRE: null, OCTUBRE: null, NOVIEMBRE: null, DICIEMBRE: null, ENERO: null, FEBRERO: null, MARZO: null, ABRIL: null, MAYO: null, JUNIO: null, JULIO: null, AGOSTO: null });
        
        let dataCong = mesesEstructura();
        let dataReg = mesesEstructura();
        let dataAux = mesesEstructura();
        let dataPub = mesesEstructura();

        // Agrupar los datos de la base de datos
        rawData.forEach(r => {
            const m = r.mes.toUpperCase().trim();
            if (!dataCong[m]) dataCong[m] = { cantidad: 0, horas: 0, cursos: 0 };
            
            // Sumar al total general de la congregación
            dataCong[m].cantidad += r.cantidad;
            dataCong[m].horas += parseFloat(r.total_horas) || 0;
            dataCong[m].cursos += parseInt(r.total_cursos) || 0;

            // Asignar al grupo específico
            if (r.categoria === 'REG') dataReg[m] = { cantidad: r.cantidad, horas: r.total_horas, cursos: r.total_cursos };
            if (r.categoria === 'AUX') dataAux[m] = { cantidad: r.cantidad, horas: r.total_horas, cursos: r.total_cursos };
            if (r.categoria === 'PUB') dataPub[m] = { cantidad: r.cantidad, horas: r.total_horas, cursos: r.total_cursos };
        });

        const zip = new JSZip();

        // 1. Tarjeta Congregación (Muestra Horas)
        zip.file(`S21_Totales_Congregacion_${anio}.pdf`, await rellenarTarjetaTotales(plantillaBuffer, dataCong, `Totales congregación Umachiri (${anio})`, 'Publicadores', true));
        
        // 2. Tarjeta Precursores Regulares (Muestra Horas)
        zip.file(`S21_Totales_Regulares_${anio}.pdf`, await rellenarTarjetaTotales(plantillaBuffer, dataReg, `Totales precursores regulares (${anio})`, 'precursores regulares', true));
        
        // 3. Tarjeta Precursores Auxiliares (Muestra Horas)
        zip.file(`S21_Totales_Auxiliares_${anio}.pdf`, await rellenarTarjetaTotales(plantillaBuffer, dataAux, `Totales precursores auxiliares (${anio})`, 'precursores auxiliares', true));
        
        // 4. Tarjeta Publicadores (NO Muestra Horas)
        zip.file(`S21_Totales_Publicadores_${anio}.pdf`, await rellenarTarjetaTotales(plantillaBuffer, dataPub, `Totales publicadores (${anio})`, 'publicadores', false));

        // Descargar el ZIP
        const contenidoZip = await zip.generateAsync({ type: 'blob' });
        Swal.close();
        const nombreZip = `Totales_S21_Congregacion_${anio}.zip`;
        if (esMovil()) await entregarArchivo(contenidoZip, nombreZip, 'Totales S-21 listos');
        else { descargarBlob(contenidoZip, nombreZip); Swal.fire('¡Éxito!', 'Los 4 reportes consolidados han sido descargados en un archivo ZIP.', 'success'); }

    } catch (error) {
        avisarFalloDescarga(error, 'No se pudieron generar los totales');
    }
}

// MOTOR ESPECIAL PARA TARJETAS CONSOLIDADAS
// MOTOR ESPECIAL PARA TARJETAS CONSOLIDADAS
async function rellenarTarjetaTotales(plantillaBuffer, datosMeses, titulo, etiquetaNotas, mostrarHoras) {
    const { PDFDocument } = PDFLib; 
    const pdfDoc = await PDFDocument.load(plantillaBuffer); 
    const form = pdfDoc.getForm();
    
    const safeSetText = (f, t) => { try { const field = form.getTextField(f); if (field) field.setText(t ? t.toString() : ''); } catch (e) {} };
    const safeCheck = (f, c) => { try { const field = form.getCheckBox(f); if (field && c) field.check(); } catch (e) {} };

    // Establecer Título y Año
    safeSetText('900_1_Text_SanSerif', titulo);
    safeSetText('900_13_Text_C_SanSerif', getAnio().toString());

    const mapaMeses = { 'SEPTIEMBRE': 20, 'OCTUBRE': 21, 'NOVIEMBRE': 22, 'DICIEMBRE': 23, 'ENERO': 24, 'FEBRERO': 25, 'MARZO': 26, 'ABRIL': 27, 'MAYO': 28, 'JUNIO': 29, 'JULIO': 30, 'AGOSTO': 31 };
    
    let sumaTotalHoras = 0;

    Object.keys(datosMeses).forEach(mes => {
        const data = datosMeses[mes];
        const idx = mapaMeses[mes];
        
        if (data && idx) {
            // Checkbox de participación
            safeCheck(`901_${idx}_CheckBox`, true);
            
            // Cursos Bíblicos
            if (data.cursos > 0) safeSetText(`902_${idx}_Text_C_SanSerif`, data.cursos.toString());
            
            // CONVERSIÓN SEGURA A NÚMERO
            const horasNum = parseFloat(data.horas) || 0;
            
            // Horas (Si la tarjeta lo permite)
            if (mostrarHoras && horasNum > 0) {
                // Formatear a entero si no tiene decimales
                const hrsLimpias = horasNum % 1 === 0 ? horasNum.toString() : horasNum.toFixed(1);
                safeSetText(`904_${idx}_S21_Value`, hrsLimpias);
                sumaTotalHoras += horasNum;
            }
            
            // Columna de Notas (Cantidad de publicadores)
            safeSetText(`905_${idx}_Text_SanSerif`, `${data.cantidad} ${etiquetaNotas}`);
        }
    });

    // Suma final anual de horas
    if (mostrarHoras && sumaTotalHoras > 0) {
        const hrsTotalesLimpias = sumaTotalHoras % 1 === 0 ? sumaTotalHoras.toString() : sumaTotalHoras.toFixed(1);
        safeSetText('904_32_S21_Value', hrsTotalesLimpias);
    }

    form.flatten();
    recortarATarjeta(pdfDoc);
    return await pdfDoc.save();
}

