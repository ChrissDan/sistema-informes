// Inicia la app usando la base de datos de PRUEBAS (ver scripts/crear_base_pruebas.js): npm run pruebas
require('dotenv').config({ quiet: true });
process.env.DB_NAME = process.env.DB_NAME_PRUEBAS || 'pruebas_umachiri';   // antes de cargar la conexión
if (!/pruebas/i.test(process.env.DB_NAME)) throw new Error('La base de pruebas debe contener "pruebas" en su nombre.');

const app = require('../server');
// puerto propio: el PORT del .env es el de la app normal, así pueden estar abiertas las dos a la vez
const PORT = process.env.PUERTO_PRUEBAS || 3001;
app.listen(PORT, () => console.log(`🧪 PRUEBAS en http://localhost:${PORT} — base de datos: ${process.env.DB_NAME}`));
