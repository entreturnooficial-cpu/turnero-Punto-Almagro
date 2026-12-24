# Varios consultorios en un solo sistema

Un servidor y una base para todos. Cada consultorio entra por su dirección (`<dirección>.entreturno.com.ar`) y ve
solo lo suyo.

## Cómo funciona

- **De qué consultorio es cada pedido:** lo dice la dirección (`server/src/services/sites.service.js`,
  `fromRequest`). Sin `SITE_DOMAIN`, toda dirección que no nombra a un consultorio es la de `DEFAULT_SITE`.
- **Separación:** todos los modelos con datos de un consultorio tienen el campo `site`, y el plugin
  `site-scope` lo agrega a cada búsqueda, cambio, borrado y alta. Sin consultorio, la consulta falla (no devuelve
  todo). `runUnscoped` es la salida explícita para lo que mira a todos (la copia de cada noche, la CUIT repetida).
- **Sesión:** lleva el consultorio; la de uno no sirve en otro. Las sesiones de antes de esta versión no lo
  llevan: al publicarla, todos vuelven a entrar una vez.
- **Trabajos automáticos:** cada uno corre para cada consultorio (`jobs.service.js`, `perSite`). La copia de
  cada noche es una sola, con todos.
- **ARCA:** un certificado (el de Entreturno) para todos; cada consultorio factura con su CUIT y su punto de
  venta, que no pueden estar en dos consultorios.
- **Mercado Pago:** cada consultorio conecta su cuenta en Ajustes. El aviso de pago trae `?site=` para saber
  de cuál es.
- **Marca:** nombre, `subtitle` (lo que acompaña al nombre en la barra), `tagline` (la frase grande de la
  entrada), `accreditation` (las habilitaciones, en el texto de la entrada) y `brand`: la carpeta
  `client/public/marcas/<dirección>/` con `logo.png` (512×512), `isotipo.png` (256×256, se ve en un círculo),
  `favicon.png` (64×64) y `apple-touch-icon.png` (180×180). Sin `brand`, la marca general.
- **Bajar los datos:** la dueña, en Ajustes → Tus datos (`GET /api/settings/export`): un JSON con todo lo de su
  consultorio, sin contraseñas ni pases de Mercado Pago.

## Variables del servidor

| Variable | Qué es |
| --- | --- |
| `DEFAULT_SITE` | El consultorio de las direcciones que no nombran a ninguno. Con un solo consultorio, alcanza con esta. |
| `SITE_DOMAIN` | `entreturno.com.ar`: cada consultorio es `<dirección>.entreturno.com.ar`. Con esto, hace falta `PROXY_SECRET`. |
| `PROXY_SECRET` | Secreto compartido con el pasamanos de `/api` (32 caracteres o más). Con `SITE_DOMAIN` en producción, sin esto el servidor no arranca. |
| `SITE_URL` | Opcional: cómo se escribe la dirección de cada consultorio, con `{slug}`. Por defecto `https://{slug}.<SITE_DOMAIN>`; sin `SITE_DOMAIN`, `CLIENT_URL`. |

## Publicar esta versión sobre la base de Punto Almagro (una vez)

La base de hoy es de un solo consultorio: sus datos no dicen de cuál son.

1. A la noche. Antes, una copia de la base.
2. En Railway: `DEFAULT_SITE=puntoalmagro`.
3. Publicar.
4. Enseguida, con las variables de producción (por ejemplo `railway run`, sin un `server/.env` en la carpeta):
   ```
   npm run site:migrate -w server -- sites/puntoalmagro.json
   ```
   Crea el consultorio con `server/sites/puntoalmagro.json` y le asigna todo lo que no tiene consultorio. No
   borra ni cambia datos, comprueba que las cantidades sean las mismas antes y después, y saca los índices únicos
   viejos sin el consultorio (`users.email_1`, `settings.key_1`, `mpaccounts.key_1`, `termsversions.version_1`)
   recién después de crear los nuevos. Correrlo otra vez no cambia nada. Entre el paso 3 y este, la página dice
   que la dirección no es de ningún consultorio; después del paso, el servidor tarda hasta 30 segundos en verlo
   (recuerda medio minuto qué consultorios hay). Si ya hay otros consultorios, se niega: no dejarlo como paso fijo
   de cada publicación.
5. Probar: entrar como administradora, ver reservas, Ajustes y Facturación.

## Sumar consultorios

1. `SITE_DOMAIN` y `PROXY_SECRET` en el servidor.
2. El pasamanos de `/api` en el frente, para que cada consultorio tenga su sesión en su dirección y la API sepa de
   cuál es el pedido: en Cloudflare Pages es `functions/api/[[path]].js` (con `API_ORIGIN` y el mismo
   `PROXY_SECRET`). En Vercel falta hacerlo.
3. Sacar `MP_ACCESS_TOKEN`: con varios consultorios, lo que cobre uno sin su cuenta conectada iría a esa.
4. Por cada consultorio:
   - su logo en `client/public/marcas/<dirección>/` (los cuatro archivos de arriba);
   - su archivo de alta, como `docs/alta-ejemplo.json`. Tiene datos de personas: no va al repositorio. Se carga
     con las variables de producción:
     ```
     npm run site:import -w server -- <archivo>.json
     ```
     A cada administradora le llega un mail para elegir su contraseña (`--sin-mail` no manda nada);
   - su dirección en el frente (Cloudflare o Vercel) y en el DNS.

| Parte del archivo | Qué es |
| --- | --- |
| `site` | `slug` (la dirección), `name`, `subtitle`, `tagline`, `accreditation`, `brand` (`/marcas/<dirección>` o vacío) y `oldSlugs` (direcciones viejas que siguen entrando) |
| `admins` | nombre y mail de quienes lo administran |
| `settings` | horarios, seña, plazos, cancelaciones, reglamento y datos para facturar (la CUIT, si ya está; si no, la carga la dueña en Ajustes) |
| `privacy` | quién responde por los datos personales (completa el aviso) |
| `categories`, `boxes`, `machines` | las categorías con su precio por hora, los boxes y las máquinas |

## El alta: cada consultorio crea su página

En `consultorios.entreturno.com.ar/alta` cada uno crea su página, solo, con 3 días gratis; en `/alta/entrar` inicia
sesión sin saber su dirección. Llega ahí con «Crear ahora», en la prueba de entreturno.com.ar, con lo que armó en el
enlace, después del `#` (repositorio `entreturno-pagina-web`, `public/ejemplos/alquiler/js/crear.js`). Si cambia lo que
se manda, hay que cambiarlo en los dos: acá lo revisa `server/src/validations/signup.validation.js`.

- **Para probarlo en la compu:** `npm run local`. Base en memoria, Mercado Pago simulado y ningún mail de verdad. Con la
  página prendida en `localhost:4321`, «Crear ahora» va a este.
- **La dirección** es la que eligió en Ajustes. Si está ocupada, elige otra ahí mismo. Comparte dominio con la Agenda:
  con `AGENDA_URL`, el alta también se fija que no sea de una agenda.
- **El plan:** precios y días en `server/src/utils/constants/plan.constants.js`. Al terminar la prueba la página no toma
  reservas nuevas; no se borra nada. Todavía no se paga desde el sistema: el botón de «Tu plan» abre WhatsApp, y cuando
  pagan se anota con `npm run site:plan -w server -- <dirección> --pago AAAA-MM-DD`. Los consultorios de antes no tienen plan:
  siguen sin cargo.
- **Facturación y ARCA** están en Ajustes igual que en la Agenda: los datos se guardan solos, y la conexión lleva un
  video y cuatro pasos hasta «Probar la conexión». El video se rehace con `docs/tutorial-arca` del repositorio
  `entreturno-turnos`, cambiando «Agenda» por «Consultorios»; si cambia, va con otro número (`arca-v2`).
- **La foto de la entrada** (el lado izquierdo de «Ingresar») sí viaja: se sube en Ajustes, y sin foto queda el color
  (`server/src/services/cover.service.js`).
- **No pasan solos** las fotos de los boxes (no entran en un enlace: se suben en Ajustes, una por box) ni el logo.

| Variable | Qué es |
| --- | --- |
| `SIGNUP_OWNER` | Mails de Entreturno que reciben el aviso de cada consultorio nuevo. |
| `AGENDA_URL` | Dirección de la Agenda, para no repetir una dirección que ya usa. |

**Para publicarlo falta:**

1. Un servidor y una base propios, aparte de los de Punto Almagro, con las variables de arriba, el mail y la carpeta de fotos.
2. Que `consultorios.entreturno.com.ar` y `*.entreturno.com.ar` lleguen al frente. El comodín hoy es de la Agenda: hace falta
   un paso que mande cada dirección al sistema que corresponde.
3. Que la Agenda también se fije en este sistema antes de dar una dirección.
4. Recién después, publicar la página con el «Crear ahora» nuevo.

## Pendiente

- La vista previa de los links (WhatsApp, etc.) dice «Alquiler de boxes»: el `index.html` es uno para todos, y
  el nombre de cada consultorio lo pone la página al cargar. Para que la vista previa diga el nombre de cada uno
  hace falta un paso en el frente que lo reescriba según la dirección.
