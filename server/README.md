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
  controllers/           auth, users, settings, branding, boxes, catalog, agenda, bookings, payments, refunds, invoices,
                         notifications, waitlist, stats, public, health
  services/              Reglas de negocio (una por dominio) + jobs.service (tareas automáticas)
  DAO/mongo/
    schemas/             Esquemas de Mongoose
    models/              Modelos (models/index.js los registra todos)
    *-mongo.dao.js       Todas las consultas a la base
  DTOs/                  Forma de las respuestas: reserva (saldo, cumplida) y franja de agenda (privacidad)
  adapters/              Servicios externos: mail (Resend/consola), storage (R2/disco), Mercado Pago, ARCA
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

En `postman/` está la colección de la **primera versión** (`turnero-onzari.postman_collection.json`). No se actualizó: le faltan las rutas que se sumaron después y trae las de las transferencias (subir, ver y aprobar el comprobante), que ya no existen. Sirve como punto de partida; las rutas que valen son las de la tabla de más abajo.

1. En Postman: **Import** → elegí el archivo de la colección.
2. Levantá la API (`npm run dev`) y cargá los datos de ejemplo (`npm run seed`).
3. Cada carpeta empieza con su login: mandalo primero. La cookie de sesión la maneja Postman, y los IDs (reservas, pagos, usuarios) se guardan solos en las variables de la colección.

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
| `PATCH /api/auth/me` `{ phone?, address? }` | inquilino, con la cuenta en cualquier estado | Cambia su teléfono y su domicilio fiscal |
| `POST /api/auth/password` `{ current, password }` | logueados | Cambia la contraseña. Si la actual no es esa, 400 (un 401 es que venció la sesión). Cierra las otras sesiones y manda otra cookie |
| `GET /api/users?status=` | admin | Inquilinos |
| `GET /api/users/:id/summary` | admin | Ficha: abonado, horas, cancelaciones, próximos |
| `PATCH /api/users/:id/profile` `{ phone?, cuit?, ivaCondition?, address?, agreedPrice? }` | admin | Corregir el teléfono o los datos fiscales de alguien, o arreglarle un precio por hora (`agreedPrice`; con `null` se saca) |
| `PATCH /api/users/:id/status` | admin | Aprobar, rechazar o suspender |
| `GET /api/settings` · `PATCH` | logueados · admin | Ajustes (precio, turnos, horario, seña, política, contacto, términos) y si se puede cobrar por MP (`canCharge`). Los de facturación, `contactEmail` y los días cerrados, solo para la admin |
| `POST /api/settings/closures` · `PATCH /:id` · `DELETE /:id` | admin | Cerrar unos días `{ from, to, message }`, cambiarlos o volver a abrirlos. Devuelven los ajustes. El cartel (`message`) sale en `notice` de `GET /api/public/branding` mientras va (`utils/closures.util.js`) |
| `GET /api/boxes` · `POST` · `PATCH /:id` · `DELETE /:id` | logueados · admin | Boxes |
| `GET /api/agenda?from=&to=` | aprobados | Agenda (máx. 42 días). Inquilino: `libre`, `reserva` (suya), `ocupado`. Admin: además nombres, `bloqueo` y `hueco` |
| `POST /api/agenda/blocks` · `DELETE /:id[?undo=true]` | admin | Bloquear y liberar (lo que tapaba se vuelve a publicar; deshacer uno semanal repone además los sueltos que absorbió) |
| `DELETE /api/agenda/blocks/:id?scope=day&date=` · `POST /:id/days` `{ date }` | admin | De uno semanal, liberar un solo día · volver a bloquearlo |
| `POST /api/agenda/windows` · `DELETE /:id` | admin | Publicar y quitar ratos libres |
| `POST /api/bookings` | inquilino aprobado | Reservar de 1 a 28 fechas en un solo pago. Devuelve `checkout.url`, el link de MP |
| `POST /api/bookings/admin` `{ …, late?, total?, deposit? }` | admin | Reserva cargada por Yanina (efectivo). Con `late`, un turno que ya empezó o ya pasó, hasta 365 días para atrás. `total` y `deposit` son lo que se le mostró que sale y su seña: si ya no es eso, 409. Devuelve `{ reservation, mailed, invoiced }`: `mailed`, si salió el mail; `invoiced`, si esa fecha ya se le había facturado |
| `POST /api/bookings/:id/remove-late` | admin | Saca un turno que cargó Yanina por error (`byAdmin`) y que ya empezó, lo haya cargado antes o después de la hora: queda `cancelada` con `late`, así no figura en ningún lado, y sus pagos, `anulado`. 409 si tiene un pago de Mercado Pago, si está en una factura o si ya se le devolvió plata de ese turno. Devuelve `{ reservation, mailed }` |
| `GET /api/bookings/mine` · `GET /api/bookings` · `GET /:id` | inquilino · admin · dueño o admin | Reservas. En `/:id`, a la admin, de una cancelada le llega además `refundLeft` `{ own, failed, done }`: lo que tiene que devolver ella, lo que Mercado Pago no pudo y lo que ya se devolvió |
| `POST /api/bookings/:id/reschedule` `{ boxId, date, start, end, newTotal? }` · `GET /:id/box-prices` | dueño o admin · admin | Cambiar de día; al pasarlo de box, la admin puede cambiar el precio (`newTotal`) |
| `GET /api/bookings/:id/refund-preview` · `POST /:id/cancel` `{ refund? }` | dueño o admin | Devolución y cancelación. `refund` es cuánto se mostró que se devuelve: si ya no es eso, responde 409 (`REFUND_CHANGED`) y no cancela |
| `GET /api/bookings/:id/machines/:machineId/hours` · `POST /:id/machines` `{ machineId, start, end }` | dueño | Alquilar una máquina por horas: qué horas están libres · guardarla y dar el link de MP |
| `GET /api/bookings/:id/machines/:machineId/refund-preview?start=` · `POST …/remove` `{ start }` | dueño o admin | Quitar una máquina alquilada: cuánto se devuelve · quitarla |
| `POST /api/bookings/:id/refunded` | admin | Marcar hecha la parte de la devolución que hace ella: lo cobrado en efectivo. Lo que Mercado Pago no pudo se sigue intentando, y si lo dio ella se marca en `/api/refunds` |
| `POST /api/bookings/:id/checkout` | dueño | Nuevo link de MP mientras dure la retención |
| `POST /api/bookings/:id/balance` | dueño · admin | Saldo: link de MP · registro manual `{ method }` |
| `POST /api/bookings/balances` `{ items: [{ id, amount }] }` | admin | Varios saldos que una persona le pagó juntos en efectivo (hasta 50): todos o ninguno. `amount` es el saldo que se mostró; si alguno ya no es ese, 409. Devuelve `{ reservations, mailed }` |
| `GET /api/payments/history?month=AAAA-MM` | admin | Lo que entró y lo que se devolvió en un mes, por el día en que se pagó: `{ month, in, out, entries }` |
| `POST /api/payments/mp/webhook` | Mercado Pago | Aviso de pago (firma `x-signature`) |
| `GET /api/payments/checkouts/:id[?sync=1]` | dueño o admin | Estado del pago (pantalla de vuelta) |
| `POST /api/payments/simulated/:id` `{ approve }` | dueño | Solo sin MP y fuera de producción |
| `GET /api/notifications` · `POST /read` `{ until? }` | logueados | Campanita. `until`: la hora del último que se mostró; los que llegaron después siguen sin leer. `link` `{ label, path }` es el botón del mail; no lo tienen los avisos de antes ni los que llevan un token |
| `GET /api/notifications/emails` | admin | Mails enviados. `files`: los nombres de los adjuntos, si llevaba |
| `POST /api/waitlist/toggle` `{ boxId, date, start, end, on?, scope? }` · `GET /mine` | inquilino aprobado | "Avisame si se libera". `scope`: `turno` (si no se manda), `dia` o `semana`. Devuelve `{ waiting, count }` |
| `GET /api/invoices/mine` · `/mine/:id/pdf` · `/mine/:id/credit-note/pdf` | inquilino, con la cuenta en cualquier estado | Sus facturas, el PDF de cada una y el de la nota de crédito que la anuló |
| `GET /api/invoices?from=&to=` | admin | Facturación de esas fechas: en `rows`, cada profesional con lo que falta facturarle, su factura y las de otras fechas (`billed`). Además, sean de cuando sean, las que quedaron en duda con ARCA y no están en esas filas (`doubts`), las que hay que revisar (`reviews`) y las que hay que anular (`creditNotesDue`) |
| `POST /api/invoices/run` `{ from, to, tenant?, expected? }` | admin | Facturar esas fechas, a todas o a una (`tenant`). Antes le pregunta a ARCA por las que estaban en duda, de quien sean. `expected` `{ amount, reservations }` es lo que se le mostró de esa profesional, también si la suya está en duda: si ya no es eso, no factura nada. Devuelve `emitidas` (cada una con `name`, `period`, `pointOfSale`, `number` y `mailed`), `rechazadas`, `inciertas`, `revisar`, `faltan` y `sinIntentar`; y `error`, si no se pudo |
| `GET /api/invoices/:id/pdf` · `/:id/credit-note/pdf` · `/pdf?from=&to=` | admin | Una factura · su nota de crédito · todas las de esas fechas |
| `POST /api/invoices/:id/credit-note` · `GET /:id/review` · `POST /:id/review` `{ action }` | admin | Anularla con una nota de crédito · qué tiene ARCA con ese número · `vincular` o `liberar` |
| `GET /api/stats` · `POST /reminders` | admin | Resumen y recordatorios de mañana |

## Estados de una reserva

`pendiente_pago` (retenida mientras dura el plazo para pagar: `payWindowMin`, 15 minutos si no se cambió) → `confirmada`. Salidas: `cancelada`, `vencida` (no se pagó a tiempo). "Cumplida" = confirmada y ya pasó (`fulfilled` en la respuesta).

## Tareas automáticas (hora de Argentina)

| Cuándo | Qué |
|---|---|
| Cada minuto | Termina los pagos que quedaron a medias (si el servidor se cortó justo), confirma los que Mercado Pago ya aprobó, vence las reservas no pagadas y avisa a la lista de espera |
| Todos los días a las 9 | Avisa a la lista de espera lo que se liberó antes de que esa semana se pudiera reservar |
| Todos los días a las 10 (y a las 11, 12 y 13, los que no hayan salido) | Recordatorio del turno de mañana |
| Cada 2 minutos | Hace las devoluciones de Mercado Pago que faltan, y reintenta las que no salieron |
| Todos los días a las 3:20 | Copia de seguridad cifrada de la base |
| Todos los días a las 4:30 | Renueva el pase de Mercado Pago antes de que venza |
