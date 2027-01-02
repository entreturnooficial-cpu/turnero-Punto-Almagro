# Turnero Punto Almagro

Sistema de reservas online para alquilar los **3 boxes** de Punto Almagro a otros profesionales.

- **Profesionales:** piden acceso, ven los horarios libres, reservan y pagan **solo por Mercado Pago** y gestionan sus reservas.
- **Administradora (Yanina):** aprueba cuentas, maneja la agenda, sigue los saldos y las devoluciones, ve el resumen del mes y configura todo.

El repositorio tiene dos cosas:

| Carpeta | Qué es |
|---|---|
| `server/` + `client/` | **El sistema real**: API en Node + Express + MongoDB y front en React + Vite. |
| `demo/` | La demo original para presentar (HTML/CSS/JS sin dependencias). Es la referencia del diseño y de las reglas de negocio. |

## Cómo correr el sistema

**Requisitos:** Node 22 o más nuevo y una base de MongoDB Atlas (el plan gratis alcanza). Para los tests no hace falta Atlas.

1. `npm install` en la raíz (instala `server` y `client`, que son *npm workspaces*).
2. Copiá `server/.env.example` como `server/.env` y completá `MONGODB_URI` y `JWT_SECRET`. Dejá `MONGODB_DB=turnero-onzari-dev`: es la base de prueba (ver abajo).
   - En Atlas: **Database → Connect → Drivers**. Si la cadena `mongodb+srv://` da error de DNS (`querySrv ECONNREFUSED`), usá la cadena estándar (`mongodb://host1,host2,host3/...?replicaSet=...&tls=true`).
   - El resto de las variables es opcional (ver abajo).
3. `npm run seed` carga los datos de ejemplo: ajustes, los 3 boxes, reservas y bloqueos de la semana actual y estos usuarios (contraseña `demo1234`). **Borra lo que había en esas colecciones:** solo para desarrollo.

   | Usuario | Mail | Para probar |
   |---|---|---|
   | Yanina | yanina@demo.com | Panel de administradora |
   | Laura, Martín, Sofía | laura@demo.com… | Profesionales aprobados |
   | Carolina | carolina@demo.com | Cuenta esperando aprobación |

4. `npm run dev` levanta la API (`http://localhost:4000`) y el front (`http://localhost:5173`). Abrí el front: Vite le pasa las llamadas a `/api` al servidor, así la cookie de sesión funciona sin configurar CORS.

### Base de prueba y base de producción

Las dos viven en el mismo cluster de Atlas; las separa el nombre de la base (`MONGODB_DB`):

| | Dónde se configura | `MONGODB_DB` | `NODE_ENV` |
|---|---|---|---|
| Prueba (desarrollo) | `server/.env` de cada uno | `turnero-onzari-dev` | sin definir (development) |
| Producción | Variables de entorno del hosting | `turnero-onzari` | `production` |

- Fuera de producción, la API y `npm run seed` **no arrancan** si el nombre de la base no dice `dev`, `test` o `prueba`: así nadie usa la de producción por error desde su compu. El seed, además, nunca borra una base que no sea de prueba (salvo con `--force`).
- Al arrancar, la API muestra a qué base se conectó (`Base de datos conectada: turnero-onzari-dev`).
- **Recomendado en Atlas** (Security → Database Access): un usuario para desarrollo con permiso `readWrite` solo sobre `turnero-onzari-dev`, y otro para producción con `readWrite` solo sobre `turnero-onzari`. Cada `.env` local usa el de desarrollo; el hosting, el de producción. Así, aunque alguien cambie el nombre de la base, su usuario no puede tocar la otra.
- En **Security → Network Access** tienen que estar autorizadas las IP desde donde se conecta (tu compu y el hosting). Si `npm run dev` dice que no puede conectarse a MongoDB, casi siempre es eso.

### Variables opcionales (sin ellas todo funciona en desarrollo)

| Servicio | Variables | Sin configurar |
|---|---|---|
| Mercado Pago (Checkout Pro) | `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_TOKEN_KEY`, `MP_WEBHOOK_SECRET`, `PUBLIC_API_URL` | La conexión de la cuenta y los pagos son de prueba: una pantalla (`/pago/simulado`) aprueba o rechaza el pago. |
| Cloudflare R2 (fotos y copias de seguridad) | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Se guardan en `server/uploads/`. |
| Resend (mails) | `RESEND_API_KEY`, `MAIL_FROM` | Los mails se muestran en la consola y quedan registrados: Yanina los ve en la campanita → **Mails enviados**. |
| ARCA (facturación) | `ARCA_MODE`, `ARCA_CERT`, `ARCA_KEY` (y `ARCA_TEST_*` para homologación) | `ARCA_MODE=apagado`: la página de Facturación muestra qué se facturaría, sin emitir. |
| Copia de seguridad | `BACKUP_PUBLIC_KEYS`, `SUPPORT_EMAIL` | No se hace la copia diaria. |

**Mercado Pago de la administradora:** Yanina conecta su propia cuenta desde **Ajustes → Mercado Pago** (OAuth: autoriza en Mercado Pago y no pasa ninguna clave). La plata de las reservas entra directo en su cuenta. Los pases se guardan cifrados con `MP_TOKEN_KEY` y se renuevan solos antes de vencer; si Mercado Pago deja de aceptarlos, la cuenta queda "caída", le llega un mail y las reservas por Mercado Pago se frenan hasta que la vuelva a conectar. La aplicación de Mercado Pago (`MP_CLIENT_ID`/`MP_CLIENT_SECRET`) tiene que tener como URL de redireccionamiento `https://<la API>/api/payments/mp/oauth/callback`. `MP_ACCESS_TOKEN` queda como alternativa: una cuenta fija, que se usa solo si no hay ninguna conectada.

Con las credenciales **de prueba** de Mercado Pago se usa el checkout real de sandbox. Para que MP avise los pagos hace falta una URL pública (`PUBLIC_API_URL`); sin ella, la pantalla de vuelta del pago le pregunta a MP igual.

### Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | API + front con recarga automática (`dev:api` o `dev:web` para uno solo) |
| `npm run seed` | Reinicia los datos de ejemplo en la base de `MONGODB_URI` |
| `npm test` | Tests del servidor (MongoDB en memoria, con reloj fijo) y del front (Vitest + Testing Library) |
| `npm run test:e2e` | Tests de punta a punta con Playwright (ver abajo) |
| `npm run build` | Compila el front para producción (`client/dist`) |
| `npm run lint` | Revisa el código con ESLint |
| `npm run setup` | **Producción, una sola vez:** crea la administradora, los 3 boxes, sin datos de ejemplo |
| `npm run admin:add -w server` | Suma otra cuenta de administración. Si es de **soporte** de Entreturno, los avisos de la administración no le llegan mientras esté la dueña (si es la única, sí). Con un mail que ya es de administración, la marca o desmarca como soporte |
| `npm run backup:keygen -w server` | Genera el par de claves de la copia de seguridad (la privada queda protegida con una frase) |
| `npm run backup:open -w server -- <copia> <clave>` | Abre una copia (`--restore` la carga en la base de `MONGODB_DB`) |
| `npm run format` | Da formato con Prettier |

## Qué hace

**Profesionales**
- Piden acceso con su profesión, CUIT y condición frente al IVA, aceptan el aviso de datos personales (Ley 25.326, queda registrado con fecha, versión e IP) y **confirman el mail** con un link. Después esperan la aprobación de Yanina. Recuperan la contraseña por mail.
- **Reservar:** al entrar elige el consultorio en una portada: cada uno con su foto, para qué es ideal, cuánto sale, la lista de lo que tiene, el próximo turno libre y cuántos quedan en 7 días (si hay uno solo activo, se entra directo a él). Adentro ve sus fotos y solo sus horarios, por semana (así se abre siempre), día o mes, y puede pasar al otro en el mismo día para compararlos. Los libres muestran el precio; los de otros, "Ocupado" sin datos ajenos. Se cambia de día con la tira de la semana, las flechas o deslizando el dedo; en el mes, cada día dice cuántos turnos libres quedan.
- **Reserva en 2 pasos:** cuánto pagar (seña o total, si se fija por 4 semanas y si se suman otros días con "Agregar días", que también se repiten esas semanas) y confirmar aceptando los términos. Todos los días van en un solo pago, hasta 28 turnos juntos (todos los días de la semana durante 4 semanas). **Cuándo se puede dejar seña:** lo elige la administradora: siempre, desde 2, 3 o 4 turnos juntos (por ejemplo, para que solo quien fija el turno 4 semanas pague la mitad), o nunca; las semanas que se saltean por estar ocupadas o ser feriado cuentan igual. El servidor también lo controla. Se paga **siempre por Mercado Pago** (no hay transferencias ni comprobantes). El turno queda guardado el plazo para pagar mientras se paga. Quien deja 2 reservas sin pagar en 3 horas tiene que esperar a que pase ese tiempo para volver a reservar.
- **Lista de espera:** en un horario ocupado, "Avisame si se libera": solo ese, cualquiera de ese día o cualquiera de esa semana. Si se liberan varios juntos, llega un solo mail con todos.
- Al reservar pueden anotar el servicio que van a dar y sumar **equipos** (se cobran por hora y no se pueden usar en dos consultorios a la vez). Se reserva hasta N semanas adelante y el turno queda guardado el plazo para pagar que fije Yanina.
- **Equipos por hora:** desde «Equipos» alquilan uno para un turno que ya tienen confirmado, eligiendo a qué hora la usan, y pagan solo esas horas por Mercado Pago. Mientras pagan queda guardada; si el pago llega cuando ya no se puede sumar, se devuelve entero. El equipo sigue al turno si se cambia de día, y se puede quitar sin cancelarlo con la misma anticipación que da la devolución total.
- **Mis reservas:** cancelar viendo la devolución, **cambiar de día** (en el mismo consultorio, las veces y con la anticipación que fije Yanina; lo pagado sigue valiendo; a otro box lo pasa solo ella), responder si le sirve cuando Yanina lo pasa de consultorio por un imprevisto (confirmar, elegir otro día sin gastar su cambio, en ese consultorio o en el que había elegido, o cancelar con devolución completa), pagar por Mercado Pago el saldo o lo pendiente y agregar el turno a Google Calendar. El historial muestra los últimos cinco, en un renglón cada uno, y «Ver más».
- **Mis facturas:** en Mis reservas, las suyas en PDF (y la nota de crédito, si se anuló), también con la cuenta suspendida. Además le llegan adjuntas en el mail.
- **Tu cuenta:** cambia su teléfono, su domicilio fiscal (sale en su factura) y su contraseña. La contraseña pide la actual; al cambiarla se cierran las sesiones de los otros dispositivos y le llega un mail.
- **Reglamento:** consultorios con sus fotos (se pasan con el dedo y se ven en grande al tocarlas), horarios, su precio por hora, términos y política de cancelación.
- **Campanita** con los avisos (los mismos que llegan por mail). Cada uno tiene el botón de su mail, que lleva al turno del que habla (`?turno=`): abre esa reserva, o la ventana para reservar el horario que se liberó. Los que traen la llave de una cuenta (confirmar el mail, otra contraseña) van solo por mail.
- **Escribirle a la administradora:** si cargó su WhatsApp, hay un botón para escribirle, con el mensaje ya empezado, en la entrada (también sin cuenta), en «Tu cuenta», en el Reglamento, en los mails y en cada aviso que manda a hablar con la administración. Si contestan un mail, la respuesta le llega al que puso en Ajustes, menos los de confirmar la cuenta y cambiar la contraseña: la respuesta llevaría citado el link para entrar a esa cuenta.
- **Cartel de días cerrados:** si la administradora cierra unos días y pone un motivo («Cerramos por vacaciones»), se lee en la entrada (también sin cuenta), arriba de la agenda y mientras se espera la aprobación de la cuenta, con cuándo vuelve. A quien ya tiene turnos esos días le dice que siguen en pie. Aparece desde que esas fechas se pueden reservar y se va solo el primer día que se atiende.

**Administradora**
- **Agenda** por día, semana o mes: elige un consultorio en la portada o los mira todos juntos; ve quién reservó, bloquea horarios en los que usa el consultorio (uno o varios consultorios, y si quiere **todas las semanas**; de un bloqueo semanal puede liberar un solo día), publica ratos libres, reserva para un profesional, **carga un turno que ya pasó** (alguien que vino sin reservar: toca ese horario vacío, hasta un año para atrás, y anota quién lo usó y qué le pagó en efectivo; suma en el Resumen y queda para facturar con los de su mes) y cambia turnos de día o de consultorio. Si lo pasa a un consultorio más caro no se le cobra de más (salvo que el cambio lo haya pedido la profesional); si sale menos, el turno baja de precio y se devuelve lo que pagó de más. Si fue por un imprevisto, a la profesional le llega un mail para que diga si le sirve, y el horario que deja no se le ofrece a la lista de espera; mientras no responda, el turno queda como lo dejó Yanina y aparece en Resumen como "sin confirmar". Un turno que ya empezó no se cancela, pero si lo cargó ella y fue un error (otra persona, otro horario), «Sacar este turno» lo saca de la agenda, del Resumen y de lo que falta facturar. Da lo mismo si lo había cargado antes de la hora o después; no se puede si ya está en una factura, si tiene un pago por Mercado Pago o si ya se le devolvió plata de ese turno.
- **Pagos:** saldos por cobrar, agrupados por persona: si alguien le paga en mano, registra uno o varios juntos como efectivo (todos o ninguno), y sale un solo mail. Abajo, **lo que entró y lo que se devolvió** mes por mes, por el día en que se pagó (lo de efectivo, el día en que ella lo anotó; lo de Mercado Pago, sin descontar su comisión): no tiene por qué dar igual que el Resumen, que cuenta por la fecha del turno. **Devoluciones:** las de Mercado Pago las hace el sistema solo (si no hay saldo, reintenta y avisa por mail); las de efectivo se marcan a mano. Un pago de más o que llega tarde se devuelve solo, y también la diferencia cuando un turno pasa a un consultorio más barato.
- **Profesionales:** aprueba, rechaza o suspende cuentas; ve la profesión, cuánto debe cada uno, la CUIT, el IVA y si aceptó el aviso de datos, y puede cambiar los datos fiscales y el teléfono. Con «Arreglar precio» le pone a alguien **un precio por hora propio, en cualquier consultorio**: le gana al del consultorio, vale para las reservas que se hagan desde ese momento y se puede sacar cuando quiera.
- **Resumen:** ingresos del mes, saldos por cobrar, ocupación de la semana, ingresos por consultorio, próximos 7 días y envío de recordatorios (si alguno no salió, se puede volver a mandar).
- **Facturación:** una Factura C de ARCA por profesional y por las fechas elegidas, con los turnos confirmados que todavía no se facturaron (enteros: si la profesional todavía debe una parte, antes de emitirla se ve cuánto falta cobrar). Se factura hasta ayer: un turno de hoy todavía se puede cancelar. Si después se cancela un turno ya facturado, la factura aparece en "Facturas para anular" con el botón "Hacer nota de crédito": se anula entera y los turnos que no se cancelaron se pueden volver a facturar. Si ARCA no contesta justo cuando se hace una, queda en duda: no se sabe si salió, y antes de hacer cualquier otra el sistema se lo pregunta. Las que quedaron así y no son de las fechas que se están mirando aparecen arriba, en "Facturas en duda", con "Ver esas fechas". Si ARCA tiene ese número con otros datos, el comprobante pasa a "Para revisar con ARCA": el sistema compara lo que se mandó con lo que tiene ARCA y ofrece vincularlo o liberarlo. Abajo se muestra aparte la plata que quedó por cancelaciones, que no entra en las facturas. En el detalle de la factura cada renglón dice «Alquiler de consultorio (Gabinete)» o «Alquiler de equipo (…)», con el día y el horario. Arriba, "Facturar a N profesionales" las hace todas, de a una: muestra antes de qué fechas, a quién y cuánto, avisa quién queda afuera y por qué, se frena si ARCA no contesta y al final dice cómo salió cada una, si algún mail no salió y qué pasó con las que habían quedado en duda. Si aparece un turno en fechas ya facturadas (lo cargó después), "Elegir esas fechas" lleva a hacerle otra factura solo por esos días; mientras tanto no aparece el botón de facturar a todas, que a las demás les haría una por esos días sueltos. Al lado de cada profesional está "Facturar": la factura sale con el nombre que tiene ARCA para su CUIT (si ARCA no contesta, con el de la cuenta) y el PDF se baja solo como «Factura - Laura Gómez - noviembre de 2026.pdf». También "Descargar todas (PDF)" y "Probar la conexión con ARCA". La conexión con ARCA (`server/src/adapters/arca-fetch.js`) no usa cifrados DHE: así anda también con Node 24, donde el servidor de factura real de ARCA se corta por «dh key too small».
- **Domicilio fiscal desde ARCA:** cuando la administradora aprueba una cuenta, su domicilio fiscal se trae del padrón de ARCA con la CUIT (solo si no es consumidora final y si coinciden nombre y apellido con los que tiene ARCA). En "Completar datos" está el botón "Traer de ARCA". Para que ande, el titular del certificado autoriza en ARCA el servicio «Consulta a Padrón Alcance 13» (`ws_sr_padron_a13`) para su computador fiscal (Administrador de Relaciones de Clave Fiscal). Nadie más tiene que autorizar nada.
- **Ajustes:** duración de turnos, horarios, días, seña (de cuánto es y desde cuántos turnos juntos se puede dejar), política de cancelación (y si la seña no se devuelve nunca), reglas de reserva (semanas adelante, plazo para pagar, turnos con saldo, cambios de día), términos (con historial de versiones), aviso de datos personales, datos de facturación, equipos y la cuenta de Mercado Pago. Además:
  - **Lo que falta completar:** arriba de todo, una lista con el botón que lleva a cada cosa: primero lo que no deja reservar (Mercado Pago sin conectar, ningún consultorio activo) y después precios, fotos, qué tiene y para qué es ideal cada consultorio, contacto, aviso de datos personales y datos para facturar. Se va sola cuando está todo; si no falta nada imprescindible, se puede ocultar en ese navegador.
  - **Días cerrados:** uno o varios seguidos (hasta 200), con un cartel optativo. Se guardan al tocar el botón, se pueden cambiar y volver a abrir. Lo que ya estaba reservado sigue en pie, y los horarios extra que publicó se pueden reservar igual: dice cuántos son y lleva a cada día. Los feriados nacionales están cerrados solos; ella marca los que atiende.
  - **Contacto:** su WhatsApp (escrito como sea; lo ve cualquiera que abra la página) y el mail donde le llegan las respuestas. Lo que deja vacío no se ofrece.
  - **Alquiler de equipos por hora:** el mínimo de horas, y si un equipo se puede pasar de un consultorio a otro en el medio de un turno (si no, queda tomado todo el turno de quien lo alquila).
  - **Consultorios:** agregar, desactivar y sacar, cada uno con sus fotos (hasta 8; la primera es la principal), su precio, para qué es ideal y lo que tiene. Uno nuevo se crea desactivado: aparece para reservar cuando ella lo activa. No deja desactivar uno con reservas por delante, sacar uno que tuvo reservas ni quedarse sin ninguno activo.
  - **Cómo se ve tu página:** logo (también va en los mails), color y fotos del lugar para la pantalla de entrada (hasta 8, con lo que se ve en cada una: pasan solas y abajo se elige). Lo que no se cambia queda como viene de fábrica.
  - **Tu link:** la dirección para pasarles a los profesionales y su código QR para bajar o imprimir.
- **Tu cuenta:** cambia su contraseña, igual que las profesionales.
- **Verla como profesional** (en Ajustes y en «Tu cuenta»): abre la página en otra pestaña como la ve un profesional. Desde ahí no se reserva ni se cambia nada.

**Automático:** se liberan las reservas no pagadas al vencer el plazo para pagar, sale un recordatorio el día anterior a las 10, las devoluciones de Mercado Pago se procesan cada 2 minutos, se renueva el acceso a Mercado Pago y a las 03:20 se hace una **copia de seguridad cifrada** de la base.

**Con dos toques seguidos no se confirma nada:** los botones de abajo de una ventana no toman toques hasta casi medio segundo después de aparecer. En el celular el segundo toque caía en el botón que confirma, y se sacaba un turno o se registraba un pago sin llegar a leer la pregunta. Con el teclado andan siempre.

**Política de cancelación (configurable)**

| | 7 días o más de anticipación | Menos de 7 días |
|---|---|---|
| Dejó seña | Se devuelve la seña | No se devuelve |
| Pagó el total | Se devuelve el 100 % | Se devuelve el 50 % |

Si cancela la administradora, se devuelve todo lo abonado. Si ella adelanta un turno sin que se lo hayan pedido, los días de anticipación (para la devolución y para cambiarlo de día) se cuentan desde la fecha que tenía antes.

## Estructura

```
server/                 API (detalle en server/README.md)
  src/                  controllers → services → DAO (Mongoose), DTOs, adapters (MP, mail, archivos)
  test/                 Vitest + supertest con MongoDB en memoria
client/                 Front en React 19 + Vite (arquitectura por funcionalidad)
  src/app/              Rutas, guards por rol y estado de cuenta, marco de la app
  src/features/         Una carpeta por funcionalidad, cada una con api/, hooks/, components/, pages/, styles/ e index.js
    auth/               Ingresar, pedir acceso, recuperar contraseña, estado de la cuenta y «Tu cuenta»
    agenda/             Portada con los consultorios, agenda de cada uno por día, semana y mes, lista de espera y herramientas de la administradora
    booking/            Reserva en 2 pasos (pago por Mercado Pago)
    payments/           Vuelta de Mercado Pago, pago de prueba y la pantalla Pagos
    invoices/           Facturación con ARCA y «Mis facturas»
    reservations/       Mis reservas y el detalle de cada reserva
    tenants/            Profesionales y su ficha
    stats/              Resumen
    settings/, boxes/   Ajustes y boxes
    rules/              Reglamento
    machines/           Máquinas y su alquiler por horas dentro de un turno
    notifications/      Campanita y mails enviados
  src/shared/           Cliente de la API, componentes (Modal, Toast, íconos), estilos y utilidades
demo/                   Demo original (referencia de diseño y reglas)
docs/                   Especificaciones y mejoras acordadas
e2e/                    Tests de punta a punta (Playwright)
```

Cada funcionalidad expone lo que usan las demás desde su `index.js`; el resto queda adentro.

## Tests de punta a punta

`npm run test:e2e` levanta una API propia con MongoDB **en memoria** y los datos de ejemplo (no toca Atlas ni el `.env`), un front en otro puerto, y recorre los flujos principales en Chromium (escritorio y celular): registro y aprobación, cambiar el teléfono y la contraseña, reserva con pago de prueba por Mercado Pago, cancelación, bloqueo con deshacer, publicación de horarios, lista de espera, registrar varios saldos juntos, y cargar y sacar un turno que ya pasó. La primera vez puede hacer falta `npx playwright install chromium`.

## La demo

Para presentar sin instalar nada: abrí `demo/index.html` en Chrome, Edge o Firefox (en Windows, doble clic en `demo/Abrir demo.bat`). Funciona sin internet; los pagos, los mails y los datos son simulados y quedan en el navegador. Abajo a la derecha está el botón **Presentación** (cambiar de usuario, recorrido guiado, mails enviados, calculadora de ganancias y vista celular).

## Cómo trabajar en equipo

1. Cada socio necesita una cuenta de GitHub. El dueño del repositorio los invita en **Settings → Collaborators**.
2. Para cambios más grandes, trabajá en una rama nueva y abrí un *pull request* para que otro lo revise antes de unirlo.
3. Antes de subir: `npm run lint` y `npm test`.

## Puesta en producción (puntoalmagro.entreturno.com.ar)

| Pieza | Dónde | Dirección |
|---|---|---|
| Front (`client/`) | Vercel (carpeta raíz del proyecto: `client`, ya trae `vercel.json`) | `https://puntoalmagro.entreturno.com.ar` |
| API (`server/`) | Railway (o Render), comando `npm start` en `server` | `https://api.puntoalmagro.entreturno.com.ar` |
| Base | El mismo cluster de Atlas, base `turnero-onzari` | |

Los dos están bajo `entreturno.com.ar`, así que la cookie de sesión funciona con `COOKIE_SAMESITE=lax`.

**Variables del front (Vercel):** `VITE_API_URL=https://api.puntoalmagro.entreturno.com.ar/api`. Si la página se publica en otra dirección, también `SITE_URL` (`https://…`): es la que usan WhatsApp, Instagram y Facebook para mostrar la foto (`client/public/compartir.jpg`) y el nombre al mandar el link. Sin ella, va `https://puntoalmagro.entreturno.com.ar`.

**Variables de la API (Railway):** `NODE_ENV=production`, `MONGODB_URI` (usuario de producción), `MONGODB_DB=turnero-onzari`, `JWT_SECRET` (nuevo, largo), `CLIENT_URL=https://puntoalmagro.entreturno.com.ar`, `PUBLIC_API_URL=https://api.puntoalmagro.entreturno.com.ar`, `COOKIE_SAMESITE=lax`, las de Mercado Pago, Resend, R2, ARCA y copia de seguridad (ver `server/.env.example`).

**Una sola vez:** con las variables de producción, `npm run setup` (por ejemplo desde la consola de Railway) crea la cuenta de Yanina, los boxes. Después ella completa todo desde Ajustes. La cuenta de soporte de Entreturno se suma (o, si ya existe, se marca) con `npm run admin:add -w server`, respondiendo que es de soporte: así los avisos de la administración le llegan solo a Yanina. También se puede marcar a mano en la base: en el usuario, `support: true`.
