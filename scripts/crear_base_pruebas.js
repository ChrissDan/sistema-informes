// Crea una base de datos de PRUEBAS con una copia de la actual. La base real solo se lee.
//   node scripts/crear_base_pruebas.js                          -> muestra lo que haría (no escribe nada)
//   node scripts/crear_base_pruebas.js --aplicar                -> crea la copia
//   node scripts/crear_base_pruebas.js --aplicar --reemplazar   -> vuelve a copiar (borra la copia anterior)
require('dotenv').config({ quiet: true });
const pool = require('../lib/db');

const ORIGEN = process.env.DB_NAME;
const DESTINO = process.env.DB_NAME_PRUEBAS || 'pruebas_umachiri';
const MARCA = '_copia_de_pruebas';   // solo se reemplaza una base que tenga esta tabla (creada por este script)
const APLICAR = process.argv.includes('--aplicar');
const REEMPLAZAR = process.argv.includes('--reemplazar');
const id = (n) => '`' + String(n).replace(/`/g, '``') + '`';

async function tablasDe(db, base) {
    const [r] = await db.query("SELECT TABLE_NAME AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'", [base]);
    return r.map(x => x.n);
}
const filas = async (db, base, tabla) => Number((await db.query(`SELECT COUNT(*) AS n FROM ${id(base)}.${id(tabla)}`))[0][0].n);

(async () => {
    if (!ORIGEN || !/^[a-z0-9_]*pruebas[a-z0-9_]*$/i.test(DESTINO) || DESTINO.toLowerCase() === ORIGEN.toLowerCase()) {
        throw new Error('El nombre de la base de pruebas debe contener "pruebas" y ser distinto de la base real.');
    }
    const db = await pool.getConnection();
    try {
        const origen = (await tablasDe(db, ORIGEN)).filter(t => t !== MARCA);
        const destino = await tablasDe(db, DESTINO);
        console.log(`Origen: ${ORIGEN} (${origen.length} tablas)  ->  Destino: ${DESTINO} (${destino.length} tablas)`);
        if (destino.length) {
            if (!destino.includes(MARCA)) throw new Error(`"${DESTINO}" ya existe y no la creó este script: no se toca. Usa otro nombre con DB_NAME_PRUEBAS.`);
            if (!REEMPLAZAR) throw new Error('La copia ya existe. Para volver a copiar agrega --reemplazar.');
        }
        if (!APLICAR) { console.log('SIMULACIÓN: no se escribió nada. Para crear la copia agrega --aplicar'); return; }

        await db.query(`CREATE DATABASE IF NOT EXISTS ${id(DESTINO)}`);
        await db.query(`USE ${id(DESTINO)}`);
        await db.query('SET FOREIGN_KEY_CHECKS = 0');
        for (const t of destino) await db.query(`DROP TABLE ${id(DESTINO)}.${id(t)}`);
        await db.query(`CREATE TABLE ${id(DESTINO)}.${id(MARCA)} (creada TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
        await db.query(`INSERT INTO ${id(DESTINO)}.${id(MARCA)} VALUES ()`);
        for (const t of origen) {
            const [[def]] = await db.query(`SHOW CREATE TABLE ${id(ORIGEN)}.${id(t)}`);
            await db.query(def['Create Table']);   // se crea en la base actual de la conexión: la de pruebas
            await db.query(`INSERT INTO ${id(DESTINO)}.${id(t)} SELECT * FROM ${id(ORIGEN)}.${id(t)}`);
            const a = await filas(db, ORIGEN, t), b = await filas(db, DESTINO, t);
            console.log(`  ${a === b ? 'ok' : '!!'} ${t}: ${b} de ${a}`);
        }
        console.log(`Listo. Para usar la app con la copia: npm run pruebas`);
    } finally {
        await db.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => {});
        db.destroy();
    }
})().then(() => pool.end()).catch((e) => { console.error(e.message); process.exit(1); });
