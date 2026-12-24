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

## Pendiente

- La vista previa de los links (WhatsApp, etc.) dice «Alquiler de boxes»: el `index.html` es uno para todos, y
  el nombre de cada consultorio lo pone la página al cargar. Para que la vista previa diga el nombre de cada uno
  hace falta un paso en el frente que lo reescriba según la dirección.
