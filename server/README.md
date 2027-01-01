# API del Turnero Punto Almagro

Node + Express 5 + MongoDB (Mongoose). Las reglas de negocio salen de `demo/js/store.js`. Cómo correrla: ver el README de la raíz.

## Organización

Por capas, como `coder-backend/entrega-final`: una petición entra por el **router**, pasa al **controller** (rutas de Express, validación y permisos), el **service** aplica las reglas de negocio y el **DAO** habla con MongoDB. Los services no conocen Mongoose.

```
src/
  index.js               Arranque: conecta la base, programa las tareas y abre el puerto
  app.js                 Arma Express (middlewares + router); los tests lo usan sin abrir puerto
  configs/
    app.config.js        Variables de entorno validadas con zod
    services.config.js   Crea los services y sus dependencias (los tests cambian reloj, mailer, storage y MP)
  db/index.js            Conexión a MongoDB y registro de modelos
  router/index.js        Monta cada controller en su ruta
  controllers/           auth, users, settings, boxes, agenda, bookings, payments, notifications, waitlist, stats, health
  services/              Reglas de negocio (una por dominio) + jobs.service (tareas automáticas)
  DAO/mongo/
    schemas/             Esquemas de Mongoose
    models/              Modelos (models/index.js los registra todos)
    *-mongo.dao.js       Todas las consultas a la base
  DTOs/                  Forma de las respuestas: reserva (saldo, cumplida) y franja de agenda (privacidad)
  adapters/              Servicios externos: mail (Resend/consola), storage (R2/disco), Mercado Pago
  middlewares/           auth (sesión y roles), validate (zod), upload (multer), logger, error
  handlers/errors/       AppError y atajos (badRequest, notFound, conflict…)
  validations/           Esquemas zod de cada ruta
  utils/                 Fechas, plata, agenda, política de cancelación, sesión, textos de mails
    constants/           Estados, límites y ajustes iniciales
  jobs/index.js          Programa las tareas con node-cron
  seed/                  Datos de ejemplo de la demo
test/                    Vitest + supertest con MongoDB en memoria (replica set) y reloj fijo
```

## Probar con Postman

En `postman/` está la colección con todos los endpoints (`turnero-onzari.postman_collection.json`) y un comprobante de ejemplo para la subida (`comprobante-ejemplo.png`).

1. En Postman: **Import** → elegí el archivo de la colección.
2. Levantá la API (`npm run dev`) y cargá los datos de ejemplo (`npm run seed`).
3. Corré las carpetas en orden, o la colección entera con **Run collection**. Cada carpeta empieza con su login; la cookie de sesión la maneja Postman y los IDs (reservas, pagos, usuarios, turnos libres) se guardan solos en las variables de la colección.
4. En **Subir comprobante**, si Postman no encuentra el archivo, elegí `postman/comprobante-ejemplo.png` en el campo `file`.

La URL base es la variable `baseUrl` (`http://localhost:4000/api`). Para el link de **Restablecer contraseña**, copiá el token del mail que aparece en la consola de la API y pegalo en la variable `resetToken`.

## Sesión y errores

- La sesión es un JWT en la cookie httpOnly `onzari_session` (7 días). El front llama con `credentials: 'include'`.
- Todos los errores responden `{ error: { code, message, details? } }`, con `message` listo para mostrar.
- Fechas `AAAA-MM-DD` y horas en minutos desde las 00:00 (480 = 08:00), siempre en hora de Argentina.

## Rutas

| Método y ruta | Quién | Qué hace |
|---|---|---|
| `POST /api/auth/register` | público | Registro como inquilino pendiente |
| `POST /api/auth/login` · `logout` · `GET /me` | — | Sesión |
| `GET /api/auth/session` | público | Usuario de la sesión o `null` (sin 401): lo usa el front al abrir |
| `POST /api/auth/forgot` · `reset` | público | Recuperar contraseña (link de 1 h) |
| `GET /api/users?status=` | admin | Inquilinos |
| `GET /api/users/:id/summary` | admin | Ficha: abonado, horas, cancelaciones, próximos |
| `PATCH /api/users/:id/status` | admin | Aprobar, rechazar o suspender |
| `GET /api/settings` · `PATCH` | logueados · admin | Ajustes (precio, turnos, horario, seña, política, contacto, términos) y si se puede cobrar por MP (`canCharge`). Los de facturación, `contactEmail` y los días cerrados, solo para la admin |
| `POST /api/settings/closures` · `PATCH /:id` · `DELETE /:id` | admin | Cerrar unos días `{ from, to, message }`, cambiarlos o volver a abrirlos. Devuelven los ajustes. El cartel (`message`) sale en `notice` de `GET /api/public/branding` mientras va (`utils/closures.util.js`) |
| `GET /api/boxes` · `POST` · `PATCH /:id` · `DELETE /:id` | logueados · admin | Boxes |
| `GET /api/agenda?from=&to=` | aprobados | Agenda (máx. 42 días). Inquilino: `libre`, `reserva` (suya), `ocupado`. Admin: además nombres, `bloqueo` y `hueco` |
| `POST /api/agenda/blocks` · `DELETE /:id[?undo=true]` | admin | Bloquear y liberar (lo que tapaba se vuelve a publicar; deshacer uno semanal repone además los sueltos que absorbió) |
| `DELETE /api/agenda/blocks/:id?scope=day&date=` · `POST /:id/days` `{ date }` | admin | De uno semanal, liberar un solo día · volver a bloquearlo |
| `POST /api/agenda/windows` · `DELETE /:id` | admin | Publicar y quitar ratos libres |
| `POST /api/bookings` | inquilino aprobado | Reservar 1 a 8 fechas; por MP devuelve `checkout.url` |
| `POST /api/bookings/admin` | admin | Reserva cargada por Yanina (efectivo o transferencia) |
| `GET /api/bookings/mine` · `GET /api/bookings` · `GET /:id` | inquilino · admin · dueño o admin | Reservas |
| `POST /api/bookings/:id/reschedule` `{ boxId, date, start, end, newTotal? }` · `GET /:id/box-prices` | dueño o admin · admin | Cambiar de día; al pasarlo de box, la admin puede cambiar el precio (`newTotal`) |
| `GET /api/bookings/:id/refund-preview` · `POST /:id/cancel` `{ refund? }` | dueño o admin | Devolución y cancelación. `refund` es cuánto se mostró que se devuelve: si ya no es eso, responde 409 (`REFUND_CHANGED`) y no cancela |
| `GET /api/bookings/:id/machines/:machineId/hours` · `POST /:id/machines` `{ machineId, start, end }` | dueño | Alquilar una máquina por horas: qué horas están libres · guardarla y dar el link de MP |
| `GET /api/bookings/:id/machines/:machineId/refund-preview?start=` · `POST …/remove` `{ start }` | dueño o admin | Quitar una máquina alquilada: cuánto se devuelve · quitarla |
| `POST /api/bookings/:id/refunded` | admin | Marcar devolución hecha |
| `POST /api/bookings/:id/receipt` (multipart `file`, `op`) · `GET` | dueño · dueño o admin | Comprobante de transferencia |
| `POST /api/bookings/:id/verify` `{ ok }` | admin | Aprobar o rechazar la transferencia |
| `POST /api/bookings/:id/checkout` | dueño | Nuevo link de MP mientras dure la retención |
| `POST /api/bookings/:id/balance` | dueño · admin | Saldo: link de MP · registro manual `{ method }` |
| `POST /api/payments/mp/webhook` | Mercado Pago | Aviso de pago (firma `x-signature`) |
| `GET /api/payments/checkouts/:id[?sync=1]` | dueño o admin | Estado del pago (pantalla de vuelta) |
| `POST /api/payments/simulated/:id` `{ approve }` | dueño | Solo sin MP y fuera de producción |
| `GET /api/notifications` · `POST /read` | logueados | Campanita |
| `GET /api/notifications/emails` | admin | Mails enviados |
| `POST /api/waitlist/toggle` · `GET /mine` | inquilino aprobado | "Avisame si se libera" |
| `GET /api/stats` · `POST /reminders` | admin | Resumen y recordatorios de mañana |

## Estados de una reserva

`pendiente_pago` (retenida 15 min) → `pendiente` (transferencia a verificar) → `confirmada`. Salidas: `rechazada` (comprobante rechazado), `cancelada`, `vencida` (no se pagó a tiempo). "Cumplida" = confirmada y ya pasó (`fulfilled` en la respuesta).

## Tareas automáticas (hora de Argentina)

| Cuándo | Qué |
|---|---|
| Cada minuto | Termina los pagos que quedaron a medias (si el servidor se cortó justo), confirma los que Mercado Pago ya aprobó, vence las reservas no pagadas y avisa a la lista de espera |
| Todos los días a las 9 | Avisa a la lista de espera lo que se liberó antes de que esa semana se pudiera reservar |
| Todos los días a las 10 (y a las 11, 12 y 13, los que no hayan salido) | Recordatorio del turno de mañana |
| Cada hora | Avisa a Yanina las transferencias con más de 24 h sin verificar |
