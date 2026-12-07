import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  // auth: true inyecta NEON_AUTH_JWKS_URL y NEON_AUTH_BASE_URL en el
  // entorno de las Functions: sin ellas verificarDuena() no puede
  // comprobar el JWT de la dueña y todo POST /uploads da 401.
  auth: true,
  functions: {
    presigneduploads: {
      name: "Presigned uploads with Object Storage",
      source: "./functions/presigneduploads/index.ts",
    },
  },
  buckets: {
    // El bucket ya existe (creado en consola, public_read). La función
    // sube ahí las fotos del catálogo; la escritura solo se hace con
    // URL prefirmada + JWT de la dueña.
    imagenes: { access: "public_read" },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
