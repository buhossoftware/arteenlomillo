# Arte en Lomillo

Sitio web oficial de **Arte en Lomillo**, desarrollado por **Búho's Software**.

## Descripción

Arte en Lomillo es una tienda especializada en artesanías bordadas a mano, donde cada pieza refleja tradición, calidad y dedicación.

Este proyecto fue desarrollado como un sitio web estático optimizado para ofrecer una experiencia rápida, accesible y adaptable a dispositivos móviles.

## Características

- Diseño responsivo (Mobile First)
- Catálogo dinámico: lee de Neon (Postgres) en segundo plano, con
  respaldo local en JSON + Google Sheets si Neon no responde
- Contador de "Me gusta" compartido (Neon, con respaldo en Google Apps Script)
- Panel de dueña en `admin.html`: la dueña edita piezas, fotos,
  precios y ajustes con su correo y contraseña (Neon Auth + RLS)
- Integración directa con WhatsApp
- Optimización para SEO
- Código HTML, CSS y JavaScript puro (sin frameworks)

## Tecnologías

- HTML5
- CSS3
- JavaScript (ES6)
- Neon (Postgres, Data API, Managed Better Auth, Object Storage)
- Google Apps Script y Google Sheets (respaldo de precios y likes)
- GitHub Pages

## Base de datos y panel de dueña (Neon)

Ver `neon/README.md` para la guía completa. Resumen:

1. Habilitar Data API y Auth en Neon Console (proyecto
   `arteenlomillo`, rama `production`) — ya están habilitados.
2. Aplicar `neon/0001_schema.sql` en el SQL Editor (**activa RLS:
   público solo lectura, solo la dueña escribe**).
3. Crear la cuenta de la dueña en `admin.html?setup=1` y poner su ID
   en `ajustes.owner_user_id` (ver `neon/README.md`, paso 5).
4. Panel: `admin.html` (login con correo y contraseña).

## Estructura del proyecto

```
.
├── assets
│   ├── css
│   ├── data
│   ├── img
│   └── js
├── index.html
└── README.md
```

## Desarrollado por

**Búho's Software**

Desarrollo de sitios web modernos, rápidos y optimizados para pequeñas empresas y emprendedores.