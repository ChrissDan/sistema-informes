// Tablas como tarjetas en el celular: aquí solo se anota a cada celda qué dato es; el aspecto lo pone
// vercel.css en pantallas estrechas. En la computadora las tablas se ven igual que siempre.
// (script clásico: comparte el ámbito global con el resto de archivos; el orden de carga está en dashboard.html)
(function () {
    // El programa de predicación queda como tabla: es una hoja con celdas combinadas
    const esTarjeta = (tabla) => !tabla.closest('#subview-terr-programa') && tabla.tHead &&
        (tabla.closest('.section-view') || tabla.classList.contains('bit-terr-tabla'));
    // Columna que encabeza la tarjeta
    const TITULO = /^(nombre|perfil|n[°º.] ?territorio|mes$)/i;

    // Nombre de la columna, sin el texto de sus filtros
    function nombreColumna(th) {
        const copia = th.cloneNode(true);
        copia.querySelectorAll('select, input, button, i, .bit-date-filter-wrap').forEach(el => el.remove());
        return copia.textContent.replace(/\s+/g, ' ').trim();
    }

    function preparar(tabla) {
        const encabezados = [...tabla.tHead.rows[0].cells];
        const nombres = encabezados.map(nombreColumna);
        const titulo = nombres.findIndex(n => TITULO.test(n));
        tabla.classList.add('tabla-tarjetas');
        encabezados.forEach(th => th.classList.toggle('th-filtro', Boolean(th.querySelector('select, input'))));
        tabla.tHead.classList.toggle('con-filtros', encabezados.some(th => th.classList.contains('th-filtro')));
        [...tabla.tBodies].forEach(cuerpo => [...cuerpo.rows].forEach(fila => [...fila.cells].forEach((td, i) => {
            const completa = td.colSpan > 1;
            td.classList.toggle('celda-completa', completa);
            if (completa) return;
            const nombre = nombres[i] || '';
            td.dataset.label = nombre;
            td.classList.toggle('celda-acciones', /^acci/i.test(nombre));
            td.classList.toggle('celda-titulo', i === titulo);
            td.classList.toggle('celda-vacia', !td.textContent.trim() && !td.querySelector('input, select, button, img, i, a'));
        })));
    }

    // Las tablas se vuelven a llenar al cargar datos o filtrar: se repasan después de cada cambio
    let pendiente = false;
    function repasar() {
        pendiente = false;
        document.querySelectorAll('.section-view table, #modalBody table').forEach(t => { if (esTarjeta(t)) preparar(t); });
    }
    const observador = new MutationObserver(() => { if (!pendiente) { pendiente = true; requestAnimationFrame(repasar); } });
    ['.main-content', '#modalBody'].forEach(s => { const zona = document.querySelector(s); if (zona) observador.observe(zona, { childList: true, subtree: true }); });
    repasar();
})();
