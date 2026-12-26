require('dotenv').config();
const express = require('express');
const path = require('path');
const { autenticar, filtroGrupo } = require('./lib/auth'); // valida JWT_SECRET al cargar
const { esquemaListo } = require('./lib/esquema');
const { autorizar } = require('./lib/autorizar');

const app = express();
const PORT = process.env.PORT || 3000;

// Detrás de un proxy (Render, Railway, Nginx...) define TRUST_PROXY=1 para que req.ip sea la IP real del cliente
if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? parseInt(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
else if (process.env.VERCEL) app.set('trust proxy', 1);   // Vercel siempre está delante: sin esto todos tendrían la misma IP
app.use(express.json());
// dotfiles:'allow' para servir /.well-known/assetlinks.json (verificación de la app de Android)
app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'allow' }));

// Login (público, con limitador de intentos)
app.use(require('./routes/auth'));

// Todo lo demás de /api exige token válido y fuerza el grupo del encargado
app.use('/api', esquemaListo);               // crea columnas/tablas nuevas la primera vez (idempotente)
app.use('/api', autenticar);
app.use('/api', filtroGrupo);
app.use('/api', autorizar);                  // permiso que exige cada ruta (lib/autorizar.js)

app.use(require('./routes/perfiles'));       // quién soy, PIN y perfiles
app.use(require('./routes/grupos'));         // grupos configurables
app.use(require('./routes/cierres'));        // mes activo y cierres
app.use(require('./routes/dashboard'));
app.use(require('./routes/publicadores'));
app.use(require('./routes/informes'));
app.use(require('./routes/reportes'));       // reportes, totales S-21 y tarjetas
app.use(require('./routes/reuniones'));
app.use(require('./routes/territorios'));    // catálogo, conductores, turnos, bitácora y S-13
app.use(require('./routes/asignaciones'));   // asignacion de territorios: conductor, dia y territorios
app.use(require('./routes/programas'));      // programa del servicio del campo (uno por tipo)
app.use(require('./routes/usuarios'));
app.use(require('./routes/servicio'));       // mi informe, horas, revisitas, estudios y no en casa

if (require.main === module) {
    app.listen(PORT, () => { console.log(`🚀 Sistema corriendo en http://localhost:${PORT}`); });
}
module.exports = app;
