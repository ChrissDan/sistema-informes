# Sistema de Informes de Congregación

Aplicación web para gestionar informes mensuales de servicio, directorio de publicadores, asistencia a reuniones, cierres mensuales y generación de reportes y tarjetas S-21 en PDF.

---

## Requisitos y Puesta en Marcha

1. **Instalar dependencias:**
   ```bash
   npm install
   ```
2. **Configurar variables de entorno:**
   Copia `.env.example` a `.env` y completa las credenciales de tu base de datos MySQL / TiDB Cloud y `JWT_SECRET`.
3. **Inicializar la base de datos (solo en entornos nuevos):**
   ```bash
   node db_setup.js
   ```
4. **Iniciar el servidor:**
   ```bash
   npm start
   ```
   El sistema estará disponible en `http://localhost:3000`.

---

## Base de datos de pruebas
Para probar cambios sin tocar los datos reales:
```bash
node scripts/crear_base_pruebas.js --aplicar                # crea una copia (base `pruebas_umachiri`)
node scripts/crear_base_pruebas.js --aplicar --reemplazar   # vuelve a copiar los datos actuales
npm run pruebas                                             # la app en http://localhost:3001 usando la copia
```
En Vercel, para que la vista previa de una rama use la copia, define `DB_NAME=pruebas_umachiri` solo en el entorno *Preview*.

---

## Arquitectura y Características Principales

### 1. Seguridad y Permisos
- **Contraseñas cifradas con `bcryptjs`**: nunca se almacenan ni se exponen en texto plano.
- **Autenticación con JWT (`jsonwebtoken`)**: sesión de 12 horas en el encabezado `Authorization: Bearer <token>`, con limitador de intentos de login por IP (máx. 25 intentos fallidos cada 5 min). `JWT_SECRET` es **obligatorio** (mín. 32 caracteres) y el rol del usuario se revalida contra la base de datos (caché de 30 s), así que eliminar o cambiar a un usuario surte efecto de inmediato.
- **Variables opcionales:** `TRUST_PROXY=1` si se despliega detrás de un proxy (para que el limitador use la IP real; en Vercel se activa solo) y `DB_SSL_INSECURE=true` solo para depurar la conexión SSL.
- **Perfiles y permisos** (*Configuración → Perfiles y permisos*, solo Super Admin): cada usuario tiene un perfil, y cada acción de un perfil tiene un nivel: **Directo**, **Con PIN**, **Solo ve** (botón desactivado) u **Oculto**. El servidor comprueba el permiso en cada ruta (`lib/autorizar.js`); lo que no figure ahí queda reservado al Super Admin.
  - Perfiles de fábrica: Super Admin, Coordinador, Secretario, Superintendente de Servicio, Superintendente de Grupo y Auxiliar de Grupo. Todos se pueden editar menos Super Admin, y se pueden crear otros.
  - Un perfil alcanza todos los grupos o **solo el grupo del usuario**; en el segundo caso el servidor fuerza ese grupo. Si el usuario está vinculado a un publicador, su grupo es el de ese publicador y lo sigue cuando cambia; si no está vinculado, se elige a mano.
  - Nadie puede asignar ni modificar un perfil con más permisos que el suyo.
- **Mi Servicio**: cada usuario registra su propio informe del mes (hasta que se cierre) y lleva sus **Horas**, **Revisitas**, **Estudios** (con sus sesiones) y direcciones **No en casa**. Esos registros solo los ve quien los anota. El informe propone las horas anotadas en el mes (horas completas) y la cantidad de estudios activos; las direcciones No en casa se filtran, copian o envían por WhatsApp. El perfil **Publicador** (alcance *solo lo suyo*) solo accede a esta sección y necesita estar vinculado a un publicador.
- **Contraseñas e intentos de acceso**: la contraseña que pone otra persona (al crear el usuario o al restablecerla) debe cambiarse al entrar; cada quien puede cambiarla en *Mi contraseña*. Tras 8 fallos en 5 minutos se bloquea esa cuenta desde esa IP (tope de 100 por IP).
- **PIN de autorización**: cada usuario crea el suyo (4 a 6 números, confirmando su contraseña). Vale 5 minutos una vez ingresado y se bloquea 5 minutos tras 5 fallos. Quien puede editar usuarios puede borrarlo para que se cree otro. En las descargas, que se generan en el navegador, el PIN se controla en pantalla.
- **Grupos configurables** (*Configuración → Grupos*, solo super administrador): crear, renombrar, desactivar o eliminar. Las listas de todo el sistema salen de ahí (tabla `grupos`, la misma que crea `db_setup.js`). Un grupo con historial no se elimina, se desactiva. Los números 0 y 9 no se usan para grupos: en `usuarios.grupo` significan Super Admin y "todos los grupos".

### 2. Año de Servicio, Mes Activo y Cierres
- **Año de servicio**: comprende de **septiembre a agosto** (ej. Septiembre 2025 – Agosto 2026 corresponde al año de servicio `2026`).
- **Regla del Mes Activo (`GET /api/mes-activo`)**:
  - El mes activo es automático: siempre el mes calendario inmediatamente anterior (zona horaria UTC-5) y cambia solo al iniciar el siguiente mes.
  - Registrar o editar informes de otros meses abiertos exige el permiso "meses pasados".
  - Un mes cerrado no admite altas, ediciones ni borrados de informes hasta que el superadmin lo reabra (`/api/reabrir-mes`).
  - El servidor toma grupo, nombre y privilegios del publicador desde la base de datos y valida la meta mínima de horas de los auxiliares (30 h AUX/AUX I/AUX M, 15 h AUX C); aprobar excepciones exige el permiso "menos horas que la meta".

### 3. Control de Pendientes sin Duplicados
- **Fuente única de verdad**: quién falta por informar en un mes se calcula directamente sobre la tabla `informes` (publicadores activos cuya `fecha_ingreso` sea anterior o igual al mes consultado y que aún no tengan informe en ese mes y año).
- **Índice único en base de datos**: `uq_informe_pub_mes (publicador_id, mes, anio_servicio)` impide informes duplicados incluso ante envíos concurrentes.
- **Formulario ágil**: el selector de *Nuevo Informe* lista únicamente a los publicadores pendientes del mes y avanza automáticamente al siguiente tras guardar.

### 4. Interfaz Visual (Estilo Vercel / Geist)
- Tema minimalista en `public/css/vercel.css` con soporte para **Modo Claro y Modo Oscuro** (`html[data-theme="dark"]`), persistencia en `localStorage` y adaptación automática de las gráficas de Chart.js.


---

## Estructura del proyecto

```
server.js                 Arranque: Express, estáticos y montaje de routers
lib/
  db.js                   Pool de conexiones MySQL / TiDB
  constantes.js           Meses, privilegios, metas de horas, msgErr
  mes.js                  Año de servicio, mes activo y filtro de pendientes
  auth.js                 JWT, perfil del usuario, PIN y filtro por grupo
  permisos.js             Módulos, niveles y perfiles de fábrica
  autorizar.js            Permiso que exige cada ruta de /api
  esquema.js              Columnas/tablas nuevas (teléfono, vínculos, programas, perfiles); se aplica solo, una vez
routes/                   Un router por área: auth, cierres, dashboard, publicadores,
                          informes, reportes, reuniones, territorios, programas, usuarios,
                          grupos, perfiles
scripts/                  Migraciones puntuales (p. ej. migrar_indice_reuniones.js)
public/
  index.html, js/login.js Inicio de sesión
  dashboard.html          Panel principal
  js/*.js                 Scripts clásicos del panel (comparten ámbito global);
                          el ORDEN de carga está en dashboard.html:
                          permisos, core, grupos, buscador, informes, publicadores, dashboard, reuniones, cierres,
                          reportes, s21, graficas, usuarios, perfiles, territorios-*, programa-predicacion, vcal
```

### Migración de bases de datos existentes
Si tu base ya existía antes del índice único de reuniones, ejecuta una vez: `node scripts/migrar_indice_reuniones.js`.
Para cifrar con bcrypt las contraseñas heredadas en texto plano: `node scripts/migrar_passwords_bcrypt.js` (solo cuenta) y luego `node scripts/migrar_passwords_bcrypt.js --aplicar`.

---

## Despliegue en Vercel y app de Android

### Vercel (arranque rápido, sin "dormirse")
- `api/index.js` + `vercel.json` ejecutan la app de Express como función serverless; `public/` se sirve como estático desde la CDN. En local y en Render sigue valiendo `npm start`.
- En el proyecto de Vercel define las variables de entorno: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET` (mín. 32 caracteres) y `TRUST_PROXY=1`.
- Nota: el límite de intentos de login y la caché de sesión viven en memoria de cada instancia; en serverless el límite es por instancia (menos estricto).

### PWA / Android
- La web es una PWA instalable (`public/manifest.webmanifest`, `public/sw.js`, `public/icons/`). El service worker nunca guarda respuestas de `/api` y usa "red primero".
- Instalar: Chrome en Android → menú ⋮ → *Instalar aplicación*.
- APK / Google Play: en [pwabuilder.com](https://www.pwabuilder.com) ingresa la URL pública (HTTPS) y descarga el paquete de Android (Trusted Web Activity). Para Google Play se necesita cuenta de desarrollador y firmar el paquete.
- La plantilla S-21 en blanco está incluida en el proyecto (`public/plantillas/S-21.pdf`): las tarjetas, el ZIP masivo y los totales se generan sin tener que elegir ningún archivo. Para actualizar el formato, reemplaza ese PDF conservando los nombres de los campos del formulario.
- En el teléfono, el PDF/ZIP generado se entrega con un botón *Guardar / Compartir* (menú de compartir del sistema).

### Buscador de publicador
Los campos de nombre de Informes, Publicadores y Reportes usan el mismo buscador (`public/js/buscador.js`): no distingue mayúsculas ni tildes, acepta las palabras en cualquier orden, muestra debajo los publicadores que coinciden y busca al elegir uno (con clic, o con flechas + Enter). Los endpoints aceptan `publicador_ids` (lista de IDs).

### Programa del servicio del campo (Territorios → pestaña "Programa")
- Hay **un programa guardado por tipo de reunión**: *Vie – Dom*, *Dom – Jue* y *Lun – Dom* (toda la semana, que siempre se imprime **en una hoja completa**). Se guardan solos en la base de datos (tabla `programas_predicacion`); crear uno nuevo del mismo tipo reemplaza al anterior (botón *Nuevo programa*).
- Cada salida puede llevar hasta **3 territorios** (principal, 2° y 3°); los repetidos o vacíos se descartan.
- Las filas nuevas **se colocan solas en orden** (por día según el tipo de programa y luego por hora), así que puedes agregar el sábado después del viernes y el domingo y quedará en medio. Si al editar cambias el día o la hora, la fila se reubica.
- Las filas se **editan en su sitio**: clic en la fila (o en el lápiz), se cambian los datos y *Guardar cambios* actualiza esa misma fila.
- Impresión A4: **se calcula solo cuántos programas caben por hoja** según su tamaño: **3** si es corto (por ejemplo, hasta unas 10 filas), **2** si es mediano y **1** si es muy grande. La letra se agranda al máximo que cabe y el botón muestra la cantidad elegida.
- El teléfono del conductor se completa solo desde el directorio.

### Personas: publicadores, usuarios y conductores
Una misma persona puede ser publicador, usuario del sistema y conductor. El **teléfono** vive en la ficha del publicador (fuente única):
- *Usuarios* se vincula con un publicador (`usuarios.publicador_id`) y *Conductores* también (`conductores.publicador_id`); en ambos el teléfono se lee y se guarda en el publicador vinculado. Si no hay vínculo, se guarda en el propio usuario/conductor.
- En *Publicadores*, la casilla "Puede ser conductor del programa" crea o desactiva su conductor.
- Las columnas nuevas (`publicadores.telefono`, `usuarios.publicador_id`, `usuarios.telefono`, `conductores.telefono`) y la tabla `programas_predicacion` se crean solas, una vez, al primer uso (`lib/esquema.js`); no hay que ejecutar nada.

### Teléfonos y tarjetas de territorio
- Los teléfonos son de **9 dígitos** (Perú): los campos solo aceptan números, recortan a 9, quitan un prefijo +51 y el servidor rechaza cualquier otro largo.
- En *Avance y Bitácora* cada territorio es una tarjeta **plegada** (título, avance y estado); al desplegarla muestra fechas, vueltas, manzanas y el botón de bitácora. Siempre se dibujan plegadas, y la paginación aparece arriba y abajo.

### Historial de cada territorio
Al abrir la bitácora de un territorio se puede **filtrar** por vuelta, conductor, turno, estado y rango de fecha de registro, y **ordenar** por vuelta (1 → última, por defecto, o al revés), por fecha de registro o por conductor. El orden elegido se recuerda; al ordenar por vuelta, una línea separa cada una.

### Formato S-13 (Territorios → *Formato S-13*)
En las hojas de continuación, la *Última fecha* solo aparece en los territorios que tienen vueltas en esa hoja. Al descargar se elige **Continuo** (como la hoja de Google Sheets: todas las vueltas sin cortar en septiembre, 19 territorios por hoja, vueltas 5-8 en la hoja siguiente y el año de servicio de la primera asignación en el encabezado) o **Año de servicio**. Genera el *Registro de asignación de territorio* con el diseño del formato oficial (A4, 20 territorios por hoja, 4 asignaciones por territorio, nombre arriba y fechas de asignación y término abajo), para el **año de servicio elegido** arriba (septiembre a agosto). Si un territorio tiene más de 4 asignaciones en el año, se agrega otra hoja y la columna *Última fecha en que se completó* continúa desde la anterior (`public/js/s13.js`).

### Descargar la bitácora en Excel
En *Territorios → Avance y Bitácora* el botón **Descargar Excel** genera un `.xlsx` con los registros que se están viendo (**respeta los filtros**): fechas como fechas reales de Excel, manzanas completas e incompletas en columnas separadas, encabezado fijo y autofiltro (`public/js/bitacora-excel.js`; la librería ExcelJS se carga solo al usar el botón).

Las fechas van en cápsulas de color: **azul** la de inicio y **verde** la de cierre ("En curso" en gris).

En la bitácora, la *Fecha cierre* de cada registro es la de **cierre de su vuelta**: todos los registros de una vuelta terminada la muestran, y "En curso" solo aparece si la vuelta sigue abierta.

En el S-13 cada conductor sale con su **nombre corto**: por defecto el primer nombre y el primer apellido (`lib/nombres.js`); si no es el que usa el hermano, se corrige en *Territorios → Conductores → Nombre corto* (columna `conductores.nombre_corto`, se crea sola). La bitácora conserva el nombre completo.

### Importar avances desde WhatsApp (solo super admin)
En *Territorios → Avance y Bitácora* el botón **Importar de WhatsApp** lee el chat exportado del grupo (*Exportar chat → Sin multimedia*, `.txt` o `.zip`) y propone los avances de territorio:
- El chat se analiza **en el navegador** (`public/js/whatsapp-parser.js`); al servidor solo llegan los avances que revisas y guardas, nunca el texto de los mensajes.
- Hay que indicar **"Importar desde"** (si el mapa de territorios cambió, los avisos viejos no corresponden a los números actuales).
- Reconoce "se avanzó / terminamos / empezó el territorio N", manzanas hechas ("las manzanas 1, 2 y 5", "del 1 al 4"), manzanas que **faltan** (se registra el resto) y días como "el domingo". Todo se puede corregir en la tabla; un aviso sin manzanas ni cierre no se guarda.
- *Simular* prueba todo sin guardar; *Guardar* aplica las mismas reglas de vuelta/cierre del formulario manual, en orden de fecha (`POST /api/territorios/bitacora/lote`).
- Cada registro lleva un código de origen (`bitacora_territorios.origen`), así que volver a importar el mismo chat no duplica nada. El conductor de cada hermano se elige una vez y se recuerda.

### Informes: privilegio y horas
- Si un precursor marca **NO predicó**, sus horas pasan a 0 automáticamente.
- Quien tiene el permiso "cambiar el privilegio de un informe" (de fábrica, solo Super Admin) puede cambiarlo al editarlo (por ejemplo, AUX → PUB). Solo se permite si el publicador **ya tiene ese privilegio en Publicadores**; si no, hay que cambiarlo primero allí. Sin ese permiso no se puede cambiar. Al pasar a un privilegio sin horas (PUB/PNB), las horas y el crédito pasan a 0.
