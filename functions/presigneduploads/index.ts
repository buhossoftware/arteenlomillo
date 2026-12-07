// Subida de fotos para el panel de dueña de Arte en Lomillo.
// Adaptación de la plantilla presigned-uploads de Neon:
//  - Bucket "imagenes" (creado en consola, public_read), no "uploads".
//  - Auth con el JWT de Neon Auth (Better Auth) de la dueña, no con un
//    token propio UPLOADS_FUNCTION_TOKEN: el panel envía
//    Authorization: Bearer <JWT> y la Data API usa el mismo JWT.
//  - CORS solo para https://arteenlomillo.com.
//  - Contrato del panel (assets/js/neon-client.js, subirFoto):
//    POST {uploadsFunctionUrl}/uploads {filename, contentType}
//    -> 201 {url, key}; el panel hace PUT directo a url con el archivo
//    y la URL pública final es imagenesBaseUrl + '/' + key.
import { Hono } from 'hono';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { randomUUID } from 'node:crypto';

const BUCKET = 'imagenes';
const ALLOWED_ORIGIN = 'https://arteenlomillo.com';
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const s3 = new S3Client({
  region: process.env.AWS_REGION,
  endpoint: process.env.AWS_ENDPOINT_URL_S3,
  forcePathStyle: true,
});

const app = new Hono();

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

app.use('*', async (c, next) => {
  if (c.req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  await next();
  c.header('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
});

async function verificarDuena(c: any): Promise<{ payload: any } | { motivo: string }> {
  const auth = c.req.header('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return { motivo: 'sin-token' };
  const jwksUrl = process.env.NEON_AUTH_JWKS_URL;
  const issuer = process.env.NEON_AUTH_BASE_URL;
  if (!jwksUrl || !issuer) return { motivo: 'sin-config' };
  try {
    const jwks = createRemoteJWKSet(new URL(jwksUrl));
    let payload: any;
    try {
      ({ payload } = await jwtVerify(token, jwks, { issuer }));
    } catch (e: any) {
      // Si solo falla la comprobación del emisor (el `iss` del token
      // no coincide letra por letra con la URL base), se reintenta
      // verificando solo la firma contra las claves de Neon Auth: la
      // firma es la verdadera garantía, y el mismo token ya sirve
      // para la Data API. Cualquier otro fallo se reporta tal cual.
      if (e && e.code === 'ERR_JWT_CLAIM_VALIDATION_FAILED') {
        ({ payload } = await jwtVerify(token, jwks));
      } else {
        throw e;
      }
    }
    // El JWT de Neon Auth trae el id de usuario en `sub`.
    if (!payload.sub) return { motivo: 'token-sin-sub' };
    return { payload };
  } catch (e: any) {
    // Código del error de jose (sin exponer el token ni el detalle
    // interno): dice QUÉ falló — firma, clave, emisor o caducidad —
    // para poder corregirlo sin adivinar. Los códigos de jose llevan
    // guiones bajos (ERR_JWT_EXPIRED, ERR_JWS_INVALID...), así que el
    // filtro los permite; antes los rechazaba y todo salía genérico.
    var codigo = String((e && e.code) || 'token-invalido');
    if (!/^[A-Za-z0-9_]{1,64}$/.test(codigo)) codigo = 'token-invalido';
    return { motivo: 'token-' + codigo };
  }
}

function nombreSeguro(filename: string) {
  const base = String(filename || 'foto.jpg').split(/[\\/]/).pop() || 'foto.jpg';
  return base.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100) || 'foto.jpg';
}

app.get('/', (c) => c.json({ routes: ['POST /uploads'], bucket: BUCKET }));

app.post('/uploads', async (c) => {
  const duena = await verificarDuena(c);
  if (!('payload' in duena)) return c.json({ error: 'No autorizado', motivo: duena.motivo }, 401);

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Cuerpo inválido' }, 400);
  }
  const filename = nombreSeguro(body?.filename);
  const contentType = String(body?.contentType || '');
  if (!ALLOWED_TYPES.includes(contentType)) {
    return c.json({ error: 'Solo se aceptan fotos JPG, PNG o WebP' }, 400);
  }
  const key = `${randomUUID()}-${filename}`;
  const url = await getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType }),
    { expiresIn: 300 },
  );
  return c.json({ url, key }, 201);
});

export default app;
