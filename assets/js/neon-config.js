/**
 * neon-config.js — Configuración PÚBLICA de Neon para Arte en Lomillo.
 *
 * Solo van URLs públicas (identificadores, como la URL del sitio).
 * NUNCA van aquí contraseñas, tokens ni llaves secretas: el acceso lo
 * dan el JWT de la dueña (que se guarda solo en su navegador) y las
 * políticas RLS de la base de datos.
 *
 * Valores reales (habilitados el 5 dic 2026, proyecto arteenlomillo,
 * rama production br-red-cake-bbqqak65 — ver neon/README.md):
 *   dataApiUrl: https://ep-mute-star-bblclaj3.apirest.c-15.us-east-1.aws.neon.tech/neondb/rest/v1
 *   authBaseUrl: https://ep-mute-star-bblclaj3.neonauth.c-15.us-east-1.aws.neon.tech/neondb/auth
 *   JWKS: https://ep-mute-star-bblclaj3.neonauth.c-15.us-east-1.aws.neon.tech/neondb/auth/.well-known/jwks.json
 *   uploadsFunctionUrl: URL pública de la Neon Function de subida
 *     (plantilla presigned-uploads). Vacía = subir foto queda en modo
 *     manual (ver admin.js y neon/README.md, paso 4).
 *   imagenesBaseUrl: URL base pública del bucket de Object Storage
 *     (bucket sugerido: `imagenes`; copia la URL pública que muestre
 *     Neon Console al crearlo). Vacía = las fotos nuevas se guardan
 *     como nombre de archivo y hay que subirlas a GitHub a mano.
 *
 * SEGURIDAD: mientras neon/0001_schema.sql NO se haya aplicado en el
 * SQL Editor, la Data API NO tiene RLS y da lectura Y escritura a
 * cualquiera. El sitio solo lee de Neon y cae a Google Sheets si
 * Neon falla (las tablas aún no existen), pero NO se debe exponer
 * ningún dato en Neon hasta correr el esquema completo.
 */
window.NEON_CONFIG = {
  dataApiUrl: 'https://ep-mute-star-bblclaj3.apirest.c-15.us-east-1.aws.neon.tech/neondb/rest/v1',
  authBaseUrl: 'https://ep-mute-star-bblclaj3.neonauth.c-15.us-east-1.aws.neon.tech/neondb/auth',
  uploadsFunctionUrl: 'https://br-red-cake-bbqqak65-presigneduploads.compute.c-15.us-east-1.aws.neon.tech/',
  imagenesBaseUrl: 'https://br-red-cake-bbqqak65.storage.c-15.us-east-1.aws.neon.tech/imagenes',
};
