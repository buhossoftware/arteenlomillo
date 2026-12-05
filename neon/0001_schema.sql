-- =====================================================================
-- Arte en Lomillo — Esquema Neon (Postgres 18)
-- Proyecto Neon: arteenlomillo (weathered-sea-02657202, us-east-1)
-- Base: neondb, rama production (br-red-cake-bbqqak65)
--
-- CÓMO APLICARLO (ver neon/README.md para el paso a paso):
--   1. Data API y Auth YA están habilitados (5 dic 2026, 11:34):
--      "Use Neon Auth" activado, "Grant public schema access" NO
--      activado (por eso este archivo trae los GRANTs explícitos).
--      Sin Data API este archivo FALLA en la función es_duena(),
--      porque auth.user_id() solo existe cuando la Data API está
--      habilitada (la instala la extensión pg_session_jwt).
--   3. Pegar este archivo en Neon Console > SQL Editor y ejecutarlo.
--   4. Refrescar la caché de la Data API (botón "Refresh schema cache").
--
-- SEGURIDAD (Row-Level Security):
--   - El público (rol `anonymous`) solo puede LEER el catálogo, los
--     precios, los ajustes públicos y los likes. NUNCA puede escribir.
--   - Solo la dueña (rol `authenticated` cuyo auth.user_id() coincide
--     con ajustes.owner_user_id) puede crear/editar/eliminar.
--   - Los likes del público solo se mueven con las funciones
--     incrementar_like() / quitar_like(), que son SECURITY DEFINER y
--     solo suman/restan de 1 en 1 (nunca ponen un número arbitrario).
--   - admin.html es una página pública como cualquier otra: lo que
--     protege los datos es Neon Auth + RLS, no esconder la URL.
--   - El dueño de la tabla (neondb_owner, el SQL Editor) no está
--     sujeto a RLS: Tony puede editar desde el SQL Editor aunque
--     owner_user_id todavía esté vacío.
--
-- RE-EJECUCIÓN: el seed usa ON CONFLICT DO UPDATE, así que volver a
-- correr este archivo RESETEA los 11 productos y sus precios a los
-- valores de aquí. No lo re-ejecutes después de que la dueña edite.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Roles de la Data API (si la Data API ya los creó, este bloque no hace
-- nada; si no existen, los crea sin login, como hace PostgREST).
-- ---------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anonymous') THEN
    CREATE ROLE anonymous NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO anonymous, authenticated;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS productos (
  id                    text PRIMARY KEY,  -- slug, ej. 'blusa-flores-multicolor'
  nombre                text NOT NULL,
  descripcion           text NOT NULL DEFAULT '',
  imagen                text NOT NULL,    -- ruta en el repo (assets/img/...) o URL pública de Neon Object Storage
  categoria             text NOT NULL CHECK (categoria IN ('blusas', 'conjuntos', 'hombres', 'tiras')),
  tipo_precio           text NOT NULL CHECK (tipo_precio IN ('talla', 'fijo', 'puntada')),
  tallas                text[] NOT NULL DEFAULT '{}',   -- ej. {'Chica','Mediana','Grande'} o {'39','40','42','43'}
  puntadas_disponibles  integer[] NOT NULL DEFAULT '{}', -- ej. {23} o {5,10,12,14,16,20,23,30}
  exclusivo             boolean NOT NULL DEFAULT false,
  precio                numeric(10, 2),  -- solo para tipo_precio='fijo' (ej. gala $6,000)
  unidad                text,             -- ej. 'conjunto'; NULL = 'pieza'
  disponible            boolean NOT NULL DEFAULT true,
  orden                 integer NOT NULL DEFAULT 0,
  creado_en             timestamptz NOT NULL DEFAULT now(),
  actualizado_en        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS precios_por_talla (
  producto_id       text NOT NULL REFERENCES productos (id) ON DELETE CASCADE,
  talla             text NOT NULL,  -- como se muestra: 'Chica', '39'
  talla_normalizada text NOT NULL,  -- minúsculas, sin acentos ni espacios: 'chica', '39'
  precio            numeric(10, 2) NOT NULL CHECK (precio > 0),
  PRIMARY KEY (producto_id, talla_normalizada)
);
CREATE INDEX IF NOT EXISTS idx_precios_producto ON precios_por_talla (producto_id);

CREATE TABLE IF NOT EXISTS ajustes (
  clave       text PRIMARY KEY,  -- 'whatsapp', 'precio_por_puntada_default', 'owner_user_id', 'nombre_negocio'
  valor       text NOT NULL,
  descripcion text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS likes (
  producto_id text PRIMARY KEY REFERENCES productos (id) ON DELETE CASCADE,
  conteo      integer NOT NULL DEFAULT 0 CHECK (conteo >= 0)
);

CREATE INDEX IF NOT EXISTS idx_productos_categoria_orden
  ON productos (categoria, orden);

-- ---------------------------------------------------------------------
-- Función: ¿la sesión actual es la dueña?
-- auth.user_id() devuelve el 'sub' del JWT de Neon Auth. La dueña es
-- el usuario cuyo id está en ajustes.owner_user_id (se pone con el
-- UPDATE del neon/README.md, una vez creada su cuenta en Better Auth).
-- SECURITY DEFINER para poder leer ajustes aunque RLS lo restrinja.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION es_duena()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM ajustes
    WHERE clave = 'owner_user_id'
      AND valor <> ''
      AND valor = auth.user_id()
  );
$$;

-- ---------------------------------------------------------------------
-- Likes del público: solo +1 / -1, nunca un número arbitrario.
-- SECURITY DEFINER: el público no escribe en la tabla directamente.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION incrementar_like(p_producto_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  nuevo integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM productos WHERE id = p_producto_id) THEN
    RAISE EXCEPTION 'producto no existe: %', p_producto_id;
  END IF;
  INSERT INTO likes (producto_id, conteo) VALUES (p_producto_id, 1)
  ON CONFLICT (producto_id) DO UPDATE SET conteo = likes.conteo + 1
  RETURNING conteo INTO nuevo;
  RETURN nuevo;
END;
$$;

CREATE OR REPLACE FUNCTION quitar_like(p_producto_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  nuevo integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM productos WHERE id = p_producto_id) THEN
    RAISE EXCEPTION 'producto no existe: %', p_producto_id;
  END IF;
  INSERT INTO likes (producto_id, conteo) VALUES (p_producto_id, 0)
  ON CONFLICT (producto_id) DO UPDATE SET conteo = GREATEST(likes.conteo - 1, 0)
  RETURNING conteo INTO nuevo;
  RETURN nuevo;
END;
$$;

-- ---------------------------------------------------------------------
-- Trigger: actualizado_en se mueve solo en cada UPDATE de productos.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION tocar_actualizado_en()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.actualizado_en = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_productos_actualizado_en ON productos;
CREATE TRIGGER trg_productos_actualizado_en
  BEFORE UPDATE ON productos
  FOR EACH ROW EXECUTE FUNCTION tocar_actualizado_en();

-- ---------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------
ALTER TABLE productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE precios_por_talla ENABLE ROW LEVEL SECURITY;
ALTER TABLE ajustes ENABLE ROW LEVEL SECURITY;
ALTER TABLE likes ENABLE ROW LEVEL SECURITY;

-- Lectura pública del catálogo y los precios (visitantes sin login).
CREATE POLICY productos_lectura_publica ON productos
  FOR SELECT TO anonymous, authenticated USING (true);
CREATE POLICY precios_lectura_publica ON precios_por_talla
  FOR SELECT TO anonymous, authenticated USING (true);
CREATE POLICY likes_lectura_publica ON likes
  FOR SELECT TO anonymous, authenticated USING (true);

-- Ajustes: el público solo ve whatsapp, tarifa y nombre del negocio.
-- El owner_user_id NO se expone a visitantes sin login.
CREATE POLICY ajustes_lectura_publica ON ajustes
  FOR SELECT TO anonymous USING (clave IN ('whatsapp', 'precio_por_puntada_default', 'nombre_negocio'));
CREATE POLICY ajustes_lectura_duena ON ajustes
  FOR SELECT TO authenticated USING (true);

-- Escritura: solo la dueña (todas las operaciones, en las 4 tablas).
CREATE POLICY productos_escritura_duena ON productos
  FOR ALL TO authenticated USING (es_duena()) WITH CHECK (es_duena());
CREATE POLICY precios_escritura_duena ON precios_por_talla
  FOR ALL TO authenticated USING (es_duena()) WITH CHECK (es_duena());
CREATE POLICY ajustes_escritura_duena ON ajustes
  FOR ALL TO authenticated USING (es_duena()) WITH CHECK (es_duena());
CREATE POLICY likes_escritura_duena ON likes
  FOR ALL TO authenticated USING (es_duena()) WITH CHECK (es_duena());

-- Permisos de rol (RLS sigue mandando: el GRANT abre la puerta y la
-- política decide quién pasa).
GRANT SELECT ON productos, precios_por_talla, ajustes, likes TO anonymous, authenticated;
GRANT INSERT, UPDATE, DELETE ON productos, precios_por_talla, ajustes, likes TO authenticated;
GRANT EXECUTE ON FUNCTION incrementar_like(text) TO anonymous, authenticated;
GRANT EXECUTE ON FUNCTION quitar_like(text) TO anonymous, authenticated;
GRANT EXECUTE ON FUNCTION es_duena() TO anonymous, authenticated;

-- ---------------------------------------------------------------------
-- Seed: los 11 productos reales + precios verificados en vivo (5 dic 2026)
-- ---------------------------------------------------------------------
INSERT INTO productos (id, nombre, descripcion, imagen, categoria, tipo_precio, tallas, puntadas_disponibles, exclusivo, precio, unidad, disponible, orden)
VALUES
  ('blusa-flores-multicolor', 'Blusa Tradicional',
   'Blusa bordada a mano, de escote descubierto, con bordado floral multicolor en punto de lomillo sobre fondo negro.',
   'assets/img/productos/blusa-flores-multicolor.jpg', 'blusas', 'talla',
   ARRAY['Chica', 'Mediana', 'Grande'], '{}', false, NULL, NULL, true, 1),
  ('blusa-hibiscus', 'Blusa de Diseño',
   'Blusa bordada a mano en blanco, con holanes y panel bordado de hibiscos en punto de lomillo.',
   'assets/img/productos/blusa-hibiscus.jpg', 'blusas', 'talla',
   ARRAY['Chica', 'Mediana', 'Grande'], '{}', false, NULL, NULL, true, 2),
  ('conjunto-falda-blusa', 'Conjunto Blusa y Falda con Diseño',
   'Falda floral con tiras bordadas a juego y blusa blanca de escote descubierto, conjunto completo hecho a mano. La blusa y la falda también se pueden comprar por separado — pide detalles por WhatsApp.',
   'assets/img/productos/conjunto-falda-blusa.jpg', 'conjuntos', 'talla',
   ARRAY['Chica', 'Mediana', 'Grande'], '{}', false, NULL, NULL, true, 3),
  ('conjunto-tradicional-azul', 'Conjunto de gala completo',
   'Incluye blusa tabasqueña, cinturón y falda de gala azul marino con tiras bordadas a juego en punto de lomillo, hecho a mano. La blusa y la falda también se pueden comprar por separado — pide detalles por WhatsApp.',
   'assets/img/productos/conjunto-tradicional-azul.jpg', 'conjuntos', 'fijo',
   '{}', '{}', false, 6000, 'conjunto', true, 4),
  ('camisa-bordada-hombre', 'Camisa Bordada para Hombre',
   'Camisa blanca de manga larga con cuello mao y tiras bordadas en punto de lomillo a los costados, hecha a mano.',
   'assets/img/productos/camisa-bordada-hombre.jpg', 'hombres', 'talla',
   ARRAY['39', '40', '42', '43'], '{}', false, NULL, NULL, true, 5),
  ('tira-hibiscus-negro', 'Tira Tulipanes con Colores Tradicionales',
   'Tira bordada en punto de lomillo sobre fondo negro, en los colores tradicionales.',
   'assets/img/productos/tira-hibiscus-negro.jpg', 'tiras', 'puntada',
   '{}', ARRAY[23], true, NULL, NULL, true, 6),
  ('tira-floral-crema', 'Tira Floral Crema',
   'Tira bordada a mano en punto de lomillo sobre base crema, flores rojas y doradas.',
   'assets/img/productos/tira-floral-crema.jpg', 'tiras', 'puntada',
   '{}', ARRAY[23], true, NULL, NULL, true, 7),
  ('tira-azul', 'Tira Floral Azul',
   'Tira bordada a mano en punto de lomillo, flores en tonos azules sobre base clara.',
   'assets/img/productos/tira-azul.jpg', 'tiras', 'puntada',
   '{}', ARRAY[23], true, NULL, NULL, true, 8),
  ('tira-magenta', 'Tira Floral Magenta',
   'Tira bordada en punto de lomillo sobre base magenta, flores en tonos cálidos.',
   'assets/img/productos/tira-magenta.jpg', 'tiras', 'puntada',
   '{}', ARRAY[23], true, NULL, NULL, true, 9),
  ('tira-tropical', 'Tira Tropical',
   'Tira bordada a mano en punto de lomillo con motivo tropical, hojas y flores en tonos verdes y rosas.',
   'assets/img/productos/tira-tropical.jpg', 'tiras', 'puntada',
   '{}', ARRAY[23], true, NULL, NULL, true, 10),
  ('tira-roja-clasica', 'Tira Bordada Tradicional',
   'Tira bordada en punto de lomillo, con tulipanes pequeños, con los colores tradicionales.',
   'assets/img/productos/tira-roja-clasica.jpg', 'tiras', 'puntada',
   '{}', ARRAY[5, 10, 12, 14, 16, 20, 23, 30], false, NULL, NULL, true, 11)
ON CONFLICT (id) DO UPDATE SET
  nombre = EXCLUDED.nombre,
  descripcion = EXCLUDED.descripcion,
  imagen = EXCLUDED.imagen,
  categoria = EXCLUDED.categoria,
  tipo_precio = EXCLUDED.tipo_precio,
  tallas = EXCLUDED.tallas,
  puntadas_disponibles = EXCLUDED.puntadas_disponibles,
  exclusivo = EXCLUDED.exclusivo,
  precio = EXCLUDED.precio,
  unidad = EXCLUDED.unidad,
  disponible = EXCLUDED.disponible,
  orden = EXCLUDED.orden;

INSERT INTO precios_por_talla (producto_id, talla, talla_normalizada, precio) VALUES
  ('blusa-flores-multicolor', 'Chica', 'chica', 850),
  ('blusa-flores-multicolor', 'Mediana', 'mediana', 1000),
  ('blusa-flores-multicolor', 'Grande', 'grande', 1200),
  ('blusa-hibiscus', 'Chica', 'chica', 950),
  ('blusa-hibiscus', 'Mediana', 'mediana', 1100),
  ('blusa-hibiscus', 'Grande', 'grande', 1300),
  ('conjunto-falda-blusa', 'Chica', 'chica', 1500),
  ('conjunto-falda-blusa', 'Mediana', 'mediana', 2000),
  ('conjunto-falda-blusa', 'Grande', 'grande', 2500),
  ('camisa-bordada-hombre', '39', '39', 1250),
  ('camisa-bordada-hombre', '40', '40', 1300),
  ('camisa-bordada-hombre', '42', '42', 1350),
  ('camisa-bordada-hombre', '43', '43', 1400)
ON CONFLICT (producto_id, talla_normalizada) DO UPDATE SET
  talla = EXCLUDED.talla,
  precio = EXCLUDED.precio;

INSERT INTO ajustes (clave, valor, descripcion) VALUES
  ('whatsapp', '5219933840634', 'Número de WhatsApp en formato internacional, sin +. Se usa en todos los botones de pedido.'),
  ('precio_por_puntada_default', '22', 'Costo por puntada por metro (MXN). Las tiras a 23 puntadas salen a $506/m.'),
  ('nombre_negocio', 'Arte en Lomillo', 'Nombre del negocio.'),
  ('owner_user_id', '', 'ID de usuario (sub del JWT de Neon Auth) de la dueña. Vacío = nadie puede escribir todavía. Se pone con el UPDATE del neon/README.md.')
ON CONFLICT (clave) DO UPDATE SET
  valor = EXCLUDED.valor,
  descripcion = EXCLUDED.descripcion;

-- Likes: empiezan en 0 en Neon. ANTES de activar Neon como fuente de
-- likes, anota los conteos actuales que se ven en el sitio en vivo y
-- actualízalos aquí, por ejemplo:
--   UPDATE likes SET conteo = 12 WHERE producto_id = 'blusa-flores-multicolor';
INSERT INTO likes (producto_id, conteo)
SELECT id, 0 FROM productos
ON CONFLICT (producto_id) DO NOTHING;

-- ---------------------------------------------------------------------
-- Comprobación rápida (el SQL Editor muestra estos resultados):
-- ---------------------------------------------------------------------
SELECT 'productos' AS tabla, count(*) AS filas FROM productos
UNION ALL SELECT 'precios_por_talla', count(*) FROM precios_por_talla
UNION ALL SELECT 'ajustes', count(*) FROM ajustes
UNION ALL SELECT 'likes', count(*) FROM likes;

-- Verificación de RLS: las 4 tablas DEBEN salir con rowsecurity = true.
-- Si alguna sale en false, NO expongas la base: la Data API daría
-- lectura y escritura sin control.
SELECT tablename AS tabla, rowsecurity AS rls_activo
FROM pg_tables WHERE schemaname = 'public' AND tablename IN
  ('productos', 'precios_por_talla', 'ajustes', 'likes')
ORDER BY tablename;
