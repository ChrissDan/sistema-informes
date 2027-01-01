# Modo de trabajo

Cuando Christian escriba pidiendo algo —arreglar un fallo, agregar una función,
cambiar una vista— el trabajo va **siempre** en este orden. No se salta ningún paso,
por pequeño que parezca el pedido.

## 1. Primero entender, no tocar

Antes de proponer nada ni escribir una línea:

- **Leer el código** de las partes que intervienen: la vista, el archivo de `public/js/`,
  la ruta de `routes/`, lo que haya en `lib/`. El camino completo, de la pantalla al
  servidor y de vuelta, no solo el sitio donde se nota el problema.
- **Leer la base de datos**: qué tablas y columnas hay, y qué hay guardado de verdad
  en las filas que importan. Muchas veces el dato guardado cuenta la historia que la
  pantalla esconde.
- Con eso, armar un **análisis del sistema**: cómo funciona hoy esa parte y por qué
  se comporta como se comporta.

Leer es siempre seguro. Escribir, no: la base de datos de producción (`test`) no se
toca sin que Christian lo pida, y para probar se usa `npm run pruebas`
(base `pruebas_umachiri`, puerto 3001).

## 2. Evaluar qué hay que hacer

Con el análisis en la mano, decidir qué resuelve el problema de raíz: qué archivos
cambian, qué efectos tiene en el resto del sistema, qué se puede romper.

## 3. Mostrar la propuesta y preguntar

Antes de cambiar nada, contarle a Christian:

- **Qué encontré**: la causa, con el archivo y la línea.
- **Cómo lo resolvería**: la solución sugerida, en concreto.
- **Qué hace falta saber**: las preguntas que quedan abiertas, para tener más
  contexto antes de decidir. Si hay más de un camino, decir cuál recomiendo y por qué.

## 4. Esperar la confirmación

El cambio **no se ejecuta** hasta que Christian lo confirme. Sin confirmación no se
edita ningún archivo, no se escribe en la base de datos y no se hace commit ni push.

## 5. Recién entonces, hacerlo

Con el visto bueno: aplicar el cambio, probarlo, y contar qué pasó de verdad —si algo
falló, se dice con su salida; si algo quedó fuera, se dice también.

---

El commit y el push son aparte: se hacen **solo** cuando Christian los pida, aunque
ya haya confirmado el cambio.
