# Arte en Lomillo en Neon — guía de puesta en vivo

Base de datos y panel de dueña para https://arteenlomillo.com, sin tocar
el diseño ni el dominio. El sitio sigue en GitHub Pages; Neon solo
reemplaza a Google Sheets + Apps Script como fuente de datos.

Proyecto Neon: **arteenlomillo** · ID `weathered-sea-02657202` · us-east-1 ·
Postgres 18 · base `neondb` · rama `production` (`br-red-cake-bbqqak65`) ·
plan Free, sin tarjeta.
Panel: https://console.neon.tech/app/projects/weathered-sea-02657202/branches/br-red-cake-bbqqak65

## Qué hay en este repo (sin pushear todavía)

| Archivo | Para qué |
|---|---|
| `neon/0001_schema.sql` | Tablas, RLS, funciones de likes, seed con los 11 productos reales |
| `neon/README.md` | Esta guía |
| `assets/js/neon-config.js` | **Config pública** (URL de la Data API y de Auth). Vacía = Neon apagado, el sitio sigue como hoy |
| `assets/js/neon-client.js` | Cliente Data API + Auth + subida de fotos, usado por el catálogo y el panel |
| `assets/js/catalogo.js` | Lee de Neon en segundo plano; si Neon falla o no está configurado, usa Google Sheets como hoy |
| `assets/js/likes.js` | El corazón usa Neon (`incrementar_like` / `quitar_like`) y cae a Apps Script si Neon no está |
| `admin.html` + `assets/js/admin.js` | Panel de dueña (login, lista, crear/editar/eliminar, ajustes) |

**Nada de esto está en vivo todavía.** Los cambios están solo en local
(`~/workspace/arteenlomillo`). El despliegue es el paso 6 de abajo.

## ⚠️ ANTES QUE NADA — RLS está desactivado (estado al 5 dic 11:34)

Data API y Auth **ya están habilitados** (ver abajo), pero **RLS está
desactivado** y la propia consola advierte que la Data API da lectura
**Y escritura** sin RLS. Hoy no hay tablas, así que no hay nada que
robar — pero **no se debe crear ningún dato en Neon hasta correr
`neon/0001_schema.sql` completo** (que activa RLS y las políticas
antes de sembrar). El sitio no usa Neon para escribir nada hasta que
la dueña entre al panel, y para leer cae a Google Sheets si Neon
falla. Verifica el RLS con la consulta del final del esquema: las 4
tablas deben salir con `rls_activo = true`.

## Paso 0 — Endpoints reales (ya habilitados el 5 dic 11:34)

Ya están en `assets/js/neon-config.js`. **Ninguna llave va en el repo
con secretos**: son URLs públicas (identificadores, como la URL del
sitio); el acceso lo dan el JWT de la dueña y las políticas RLS.

1. **Data API URL** — `https://ep-mute-star-bblclaj3.apirest.c-15.us-east-1.aws.neon.tech/neondb/rest/v1`
   (base `neondb`, esquema `public`, rol anónimo `anonymous`).
2. **Auth base URL** — `https://ep-mute-star-bblclaj3.neonauth.c-15.us-east-1.aws.neon.tech/neondb/auth`
   JWKS: `https://ep-mute-star-bblclaj3.neonauth.c-15.us-east-1.aws.neon.tech/neondb/auth/.well-known/jwks.json`
3. **Correo de la dueña (hermana)** — todavía no lo ha dado Tony.
   Sin ese correo no se puede crear su cuenta. No inventes uno.

## Paso 1 — Data API ✅ YA HABILITADA

- **Use Neon Auth: activado.** **Grant public schema access: NO
  activado** — por eso `neon/0001_schema.sql` incluye los GRANTs
  explícitos para `anonymous` y `authenticated`; sin ellos la Data
  API no podría ni leer.
- **Falta**: en la pestaña **Settings** de la Data API, añade el CORS
  del sitio: origen permitido `https://arteenlomillo.com` (y para
  probar en local, `http://localhost:8000`). Sin CORS el navegador
  bloquea las llamadas.

Fuente: https://neon.com/docs/data-api/get-started

## Paso 2 — Auth ✅ YA HABILITADA

- Managed Better Auth habilitada en la rama `production`.
- **Falta verificar**: en **Settings > Better Auth** que **Email +
  Password** esté activo como método de inicio de sesión. Deja OAuth
  apagado (no hace falta).
- **Después de crear la cuenta de la dueña (paso 5), desactiva el
  registro público**: `neon neon-auth config email-password update
  --disable-sign-up` (o su equivalente en Console). Así nadie más
  puede crearse una cuenta.

Fuente: https://neon.com/docs/auth/about

## Paso 3 — Aplicar el esquema

1. Neon Console > **SQL Editor**, rama `production`, base `neondb`.
2. Pega todo `neon/0001_schema.sql` y ejecútalo.
3. La última consulta debe devolver: `productos 11`,
   `precios_por_talla 13`, `ajustes 4`, `likes 11`.
4. Si da error en `auth.user_id()`, es que el paso 1 no está hecho:
   esa función solo existe cuando la Data API está habilitada.
5. Vuelve a **Data API > Refresh schema cache** para que la API vea
   las tablas nuevas.

## Paso 4 — Fotos: bucket de Object Storage (opcional, pero recomendado)

Las fotos del catálogo de hoy siguen en GitHub (`assets/img/...`) y
siguen funcionando. El bucket solo hace falta para que la dueña suba
fotos **nuevas** desde el panel sin tocar GitHub.

1. Crea el bucket **`imagenes`** en la rama `production` con acceso
   **public_read** (las fotos del catálogo son públicas; lo que se
   protege es la *escritura*, que solo se hace con URL prefirmada +
   JWT de la dueña). Sin `public_read` las fotos nuevas no se verían
   en el sitio público. Hoy hay 0 buckets: este sería el primero.
2. Añade la regla CORS del bucket para `https://arteenlomillo.com`.
3. Despliega la Function de subida (plantilla de Neon, verifica el
   JWT de Better Auth y devuelve una URL prefirmada de 5 minutos):
   `neon functions new presigned-uploads` y `neon deploy`
   (ver https://neon.com/functions/templates/presigned-uploads).
   La plantilla trae el bucket `uploads` por defecto: cambia ese
   nombre a `imagenes` en el código de la Function para que coincida
   con el bucket del punto 1.
   La Function necesita las variables que Neon inyecta
   (`AWS_REGION`, `AWS_ENDPOINT_URL_S3`, `NEON_AUTH_JWKS_URL`,
   `NEON_AUTH_BASE_URL`) — no hay que copiar llaves a mano.
4. Copia la URL pública de la Function en `assets/js/neon-config.js`
   (`uploadsFunctionUrl`) y la URL base pública del bucket en
   `imagenesBaseUrl`.

**Si no se hace este paso, el panel sigue funcionando**: al subir una
foto muestra la vista previa y guarda el nombre del archivo, y avisa
que hay que subir el JPG y sus WebP a `assets/img/productos/` en
GitHub (o desplegar la Function). Ningún otro campo se bloquea.

## Paso 5 — Cuenta de la dueña (cuando Tony dé su correo)

1. Abre `https://arteenlomillo.com/admin.html?setup=1` (o en local
   `http://localhost:8000/admin.html?setup=1`). Esa página muestra el
   formulario **Crear cuenta de dueña** (solo visible con `?setup=1`).
2. Crea la cuenta con el correo de la hermana y una contraseña que
   ella elija. El panel muestra su **ID de usuario** después de entrar.
3. En Neon Console > **SQL Editor**, ejecuta (con el ID copiado):
   ```sql
   UPDATE ajustes SET valor = '<ID_DE_USUARIO_COPIADO>'
   WHERE clave = 'owner_user_id';
   ```
4. Desactiva el registro público (paso 2.4). A partir de ahí, solo
   esa cuenta puede escribir; cualquier otra cuenta autenticada solo
   puede leer.
5. La dueña entra siempre por `admin.html` con su correo y
   contraseña. La sesión se guarda solo en esa pestaña del navegador
   (`sessionStorage`): si cierra el navegador, vuelve a entrar.

## Paso 6 — Despliegue (cuando todo lo anterior esté verificado)

1. En local: `git status` y revisa que solo cambian los archivos de
   la tabla de arriba. **No hay secretos en el diff**: revisa que
   `neon-config.js` solo tenga URLs públicas y ningún token.
2. `git add` + `git commit` + `git push origin main`.
3. GitHub Pages reconstruye en unos minutos. Verifica en vivo:
   `https://arteenlomillo.com` (el catálogo debe pintar al instante
   y luego actualizar precios desde Neon) y
   `https://arteenlomillo.com/admin.html` (login de dueña).
4. **Plan de vuelta atrás**: si algo falla en vivo, se revierte el
   commit y el sitio vuelve a leer `productos.json` + Google Sheets
   exactamente como hoy, porque el respaldo local nunca se eliminó.
   No borres la hoja de cálculo ni el Apps Script hasta que el panel
   lleve al menos una semana funcionando.

## Qué cambia en vivo al desplegar (resumen)

- El catálogo deja de esperar a Google Sheets: lee de Neon Data API
  en segundo plano. Si Neon no responde, cae a Sheets como hoy.
- Los likes dejan de ir a Apps Script: van a `incrementar_like()` /
  `quitar_like()` en Neon. Si Neon no responde, caen a Apps Script.
- Aparece `admin.html` (panel de dueña) y un enlace discreto en el
  pie de la página principal.
- Los precios, las fotos y los textos que se ven hoy no cambian: el
  seed de `0001_schema.sql` es una copia exacta de los datos en vivo.

## Límites del plan Free de Neon (para no llevarse sorpresas)

- 100 CU-hours de cómputo por proyecto al mes; 1 GB de base por
  proyecto. Con 11 productos y tráfico bajo sobra.
- El proyecto se duerme a los 5 minutos sin uso y despierta en
  cientos de milisegundos: la primera visita tras un rato puede
  tardar un poco más en actualizar precios, pero el catálogo pinta
  igual de rápido porque primero usa los datos locales.
- La Data API está en Beta: si Neon cambia su protocolo, habría que
  actualizar `assets/js/neon-client.js` (es el único archivo que
  habla con Neon directamente).
