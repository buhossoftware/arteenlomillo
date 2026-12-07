/**
 * catalogo.js
 * Carga assets/data/productos.json y renderiza las pestañas
 * de categoría y las tarjetas de producto del catálogo.
 * Depende de whatsapp.js (debe cargarse antes en el HTML).
 */

const RUTA_DATOS = 'assets/data/productos.json';

// Número de WhatsApp vigente (lo puede cambiar la dueña en Neon).
// Empieza en null = el de productos.json; Neon lo actualiza en
// segundo plano y el botón de pedido lo lee en el momento del clic.
let whatsappActual = null;

function actualizarEnlacesWhatsapp(numero) {
  if (!numero) return;
  whatsappActual = numero;
  // El pie de página trae el número fijo en el HTML: actualízalo
  // también para que el botón de contacto use el número vigente.
  document.querySelectorAll('a[href^="https://wa.me/"]').forEach((enlace) => {
    enlace.href = 'https://wa.me/' + numero;
  });
}

/**
 * Dimensiones reales de las fotos de producto (verificadas en el repo).
 * Se usan para el width/height del <img> y evitar el salto de diseño
 * al cargar. Las versiones WebP -370/-740 se generan desde el JPG original.
 */
const DIMENSIONES_IMAGEN = {
  'assets/img/productos/blusa-flores-multicolor.jpg': [1100, 1375],
  'assets/img/productos/blusa-hibiscus.jpg': [1100, 1100],
  'assets/img/productos/camisa-bordada-hombre.jpg': [1024, 1536],
  'assets/img/productos/conjunto-falda-blusa.jpg': [1100, 1375],
  'assets/img/productos/conjunto-tradicional-azul.jpg': [1023, 1537],
  'assets/img/productos/tira-azul.jpg': [1100, 1375],
  'assets/img/productos/tira-floral-crema.jpg': [1100, 1375],
  'assets/img/productos/tira-hibiscus-negro.jpg': [1100, 1375],
  'assets/img/productos/tira-magenta.jpg': [1100, 1375],
  'assets/img/productos/tira-roja-clasica.jpg': [1100, 1375],
  'assets/img/productos/tira-tropical.jpg': [1100, 1375],
};

function rutaWebp(rutaJpg, ancho) {
  return rutaJpg.replace(/\.jpg$/, `-${ancho}.webp`);
}

/**
 * <picture> con WebP (370w/740w) y el JPG original como respaldo.
 * sizes refleja la rejilla: 1 columna en móvil, 2 a partir de 640px,
 * 3 a partir de 960px (ver assets/css/style.css).
 */
function imagenProductoHTML(producto) {
  const alt = `${producto.nombre}, bordado artesanal en punto de lomillo, hecho a mano en Tabasco`;
  // Fotos nuevas subidas a Neon Object Storage (URL externa) o sin
  // versión WebP: imagen simple, sin derivar rutas que no existen.
  if (!producto.imagen || !producto.imagen.endsWith('.jpg') || /^https?:\/\//.test(producto.imagen)) {
    return `<img src="${producto.imagen}" alt="${alt}" loading="lazy" decoding="async" />`;
  }
  const [ancho, alto] = DIMENSIONES_IMAGEN[producto.imagen] || [1100, 1375];
  return `
    <picture>
      <source type="image/webp" srcset="${rutaWebp(producto.imagen, 370)} 370w, ${rutaWebp(producto.imagen, 740)} 740w" sizes="(max-width: 639px) 100vw, (max-width: 959px) 50vw, 370px" />
      <img src="${producto.imagen}" alt="${alt}" width="${ancho}" height="${alto}" loading="lazy" decoding="async" />
    </picture>
  `;
}

/**
 * Si "hojaCalculoCSV" viene definido en productos.json, se espera un Google Sheet
 * publicado en la web como CSV (Archivo > Compartir > Publicar en la web > CSV)
 * con columnas: id, precio, unidad, disponible, y una columna "precio_<talla>"
 * por cada talla que maneje el producto (ej. precio_chica, precio_39, precio_extragrande).
 * La parte después de "precio_" debe coincidir con la talla normalizada (minúsculas,
 * sin acentos ni espacios) — así cualquier producto puede tener sus propias tallas,
 * sean letras (Chica/Mediana/Grande) o números (39/40/42/43).
 *
 * Fila especial opcional: id = "config-precio-punto", columna "precio" = costo por
 * puntada por metro (ej. 22). Si no existe esa fila, se usa precioPorPuntadaDefault
 * definido en productos.json.
 *
 * Esto permite actualizar precios sin tocar el código del sitio.
 */
function normalizarClaveTalla(texto) {
  return String(texto)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // quita acentos
    .replace(/\s+/g, '');
}

async function obtenerDatosDesdeHoja(url) {
  if (!url) return { productos: {}, precioPorPuntada: null };

  try {
    const respuesta = await fetch(url);
    if (!respuesta.ok) throw new Error('No se pudo leer la hoja de cálculo.');
    const texto = await respuesta.text();
    const filas = texto.trim().split('\n').map((fila) => fila.split(','));
    const [encabezadosCrudos, ...datos] = filas;
    const encabezados = encabezadosCrudos.map((h) => h.trim().toLowerCase());

    const idx = (nombre) => encabezados.findIndex((h) => h === nombre);
    const idxId = idx('id');
    const idxPrecio = idx('precio');
    const idxUnidad = idx('unidad');
    const idxDisponible = idx('disponible');

    // Cualquier columna "precio_algo" se interpreta como precio de esa talla
    const columnasTalla = [];
    encabezados.forEach((h, i) => {
      const coincide = h.match(/^precio_(.+)$/);
      if (coincide) columnasTalla.push({ clave: coincide[1], indice: i });
    });

    const numero = (valor) => {
      if (!valor) return null;
      const limpio = Number(valor.replace(/[^0-9.]/g, ''));
      return Number.isFinite(limpio) && valor.trim() !== '' ? limpio : null;
    };

    const mapa = {};
    let precioPorPuntada = null;

    datos.forEach((fila) => {
      if (!fila[idxId]) return;
      const id = fila[idxId].trim();

      if (id === 'config-precio-punto') {
        precioPorPuntada = idxPrecio >= 0 ? numero(fila[idxPrecio]) : null;
        return;
      }

      const preciosPorTalla = {};
      columnasTalla.forEach(({ clave, indice }) => {
        const valor = numero(fila[indice]);
        if (valor != null) preciosPorTalla[clave] = valor;
      });

      mapa[id] = {
        precio: idxPrecio >= 0 ? numero(fila[idxPrecio]) : null,
        unidad: idxUnidad >= 0 ? fila[idxUnidad].trim() : null,
        disponible: idxDisponible >= 0 ? fila[idxDisponible].trim().toLowerCase() !== 'no' : true,
        preciosPorTalla,
      };
    });

    return { productos: mapa, precioPorPuntada };
  } catch (error) {
    console.error('No se pudieron cargar los datos desde la hoja de cálculo:', error);
    return { productos: {}, precioPorPuntada: null };
  }
}

function crearIconoFlecha() {
  return `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      <path d="M5 12h13" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  `;
}

function formatoMXN(valor) {
  return `$${valor.toLocaleString('es-MX')} MXN`;
}

/**
 * Arma el bloque de precio + controles según el tipo de precio del producto:
 * - "talla": selector Chica/Mediana/Grande, cada una con su propio precio.
 * - "puntada": selector de puntadas + metraje, precio calculado en vivo.
 * - por defecto ("fijo"): precio único ya resuelto en producto.precio.
 */
function crearBloquePrecio(producto) {
  if (producto.tipoPrecio === 'talla') {
    const idSelect = `talla-${producto.id}`;
    const opciones = producto.tallas
      .map((talla) => {
        const tienePrecio = producto.preciosPorTalla[normalizarClaveTalla(talla)] != null;
        return `<option value="${talla}">${talla}${tienePrecio ? '' : ' (consultar)'}</option>`;
      })
      .join('');

    return `
      <div class="producto-card__campo">
        <label for="${idSelect}">Elige tu talla</label>
        <select id="${idSelect}" data-rol="talla">
          ${opciones}
        </select>
      </div>
      <p class="producto-card__precio" data-rol="precio-mostrado"></p>
    `;
  }

  if (producto.tipoPrecio === 'puntada' && producto.exclusivo) {
    const puntadaFija = producto.puntadasDisponibles[0];
    const precioPorMetro = puntadaFija * producto.precioPorPuntada;

    return `
      <p class="producto-card__precio" data-rol="precio-mostrado">${formatoMXN(precioPorMetro)} <span>/ metro (${puntadaFija} puntadas)</span></p>
      <p class="producto-card__nota-exclusiva">Este diseño solo está disponible en ${puntadaFija} puntadas. ¿Buscas otra cantidad de puntadas, más metros o algún detalle? Pregúntanos por WhatsApp.</p>
    `;
  }

  if (producto.tipoPrecio === 'puntada') {
    const idPuntada = `puntada-${producto.id}`;
    const idMetros = `metros-${producto.id}`;
    const opciones = producto.puntadasDisponibles
      .map((p) => `<option value="${p}">${p} puntadas</option>`)
      .join('');

    return `
      <div class="producto-card__campo">
        <label for="${idPuntada}">Puntadas</label>
        <select id="${idPuntada}" data-rol="puntada">
          ${opciones}
        </select>
      </div>
      <div class="producto-card__campo">
        <label for="${idMetros}">Metros</label>
        <input type="number" id="${idMetros}" data-rol="metros" value="1" min="1" step="1" inputmode="numeric" />
      </div>
      <p class="producto-card__precio" data-rol="precio-mostrado"></p>
    `;
  }

  const precioHTML = producto.precio
    ? `$${producto.precio.toLocaleString('es-MX')} MXN <span>/ ${producto.unidad || 'pieza'}</span>`
    : 'Consultar precio';

  return `<p class="producto-card__precio" data-rol="precio-mostrado">${precioHTML}</p>`;
}

/**
 * Calcula el precio actual mostrado en la tarjeta y regresa también
 * un texto listo para incluir en el mensaje de WhatsApp.
 */
function actualizarPrecioMostrado(card, producto) {
  const elementoPrecio = card.querySelector('[data-rol="precio-mostrado"]');

  if (producto.tipoPrecio === 'talla') {
    const talla = card.querySelector('[data-rol="talla"]').value;
    const precio = producto.preciosPorTalla[normalizarClaveTalla(talla)];

    elementoPrecio.innerHTML = precio
      ? `${formatoMXN(precio)} <span>/ talla ${talla.toLowerCase()}</span>`
      : `<span class="producto-card__precio--consultar">Consultar precio (talla ${talla.toLowerCase()})</span>`;

    return { talla, precio, resumen: precio ? `Talla ${talla}: ${formatoMXN(precio)}` : `Talla ${talla} (consultar precio)` };
  }

  if (producto.tipoPrecio === 'puntada' && producto.exclusivo) {
    const puntadaFija = producto.puntadasDisponibles[0];
    const precioPorMetro = puntadaFija * producto.precioPorPuntada;

    elementoPrecio.innerHTML = `${formatoMXN(precioPorMetro)} <span>/ metro (${puntadaFija} puntadas)</span>`;

    return {
      puntada: puntadaFija,
      precioPorMetro,
      resumen: `Diseño exclusivo, ${puntadaFija} puntadas — ${formatoMXN(precioPorMetro)}/m (metraje a confirmar por WhatsApp)`,
    };
  }

  if (producto.tipoPrecio === 'puntada') {
    const puntada = Number(card.querySelector('[data-rol="puntada"]').value);
    const campoMetros = card.querySelector('[data-rol="metros"]');
    let metros = Math.round(Number(campoMetros.value)) || 1;
    if (metros < 1) metros = 1;
    campoMetros.value = metros;

    const precioPorMetro = puntada * producto.precioPorPuntada;
    const total = precioPorMetro * metros;

    elementoPrecio.innerHTML = `${formatoMXN(total)} <span>(${puntada} puntadas × ${metros} m)</span>`;

    return {
      puntada,
      metros,
      precioPorMetro,
      total,
      resumen: `${puntada} puntadas, ${metros} m — ${formatoMXN(precioPorMetro)}/m — Total: ${formatoMXN(total)}`,
    };
  }

  elementoPrecio.innerHTML = producto.precio
    ? `$${producto.precio.toLocaleString('es-MX')} MXN <span>/ ${producto.unidad || 'pieza'}</span>`
    : 'Consultar precio';

  return { resumen: producto.precio ? `${formatoMXN(producto.precio)} / ${producto.unidad || 'pieza'}` : 'Consultar precio' };
}

function crearTarjetaProducto(producto, numeroWhatsapp, likesScriptURL) {
  const card = document.createElement('article');
  card.className = 'producto-card reveal';
  card.dataset.categoria = producto.categoria;

  if (producto.disponible === false) {
    card.classList.add('producto-card--agotado');
  }

  const idNota = `nota-${producto.id}`;

  card.innerHTML = `
    <div class="producto-card__imagen">
      ${imagenProductoHTML(producto)}
    </div>
    <div class="producto-card__cuerpo">
      <p class="producto-card__categoria">Bordado artesanal · Hecho a mano</p>
      ${producto.exclusivo ? '<span class="etiqueta-exclusiva">Diseño exclusivo</span>' : ''}
      <h3 class="producto-card__nombre">${producto.nombre}</h3>
      <p class="producto-card__descripcion">${producto.descripcion}</p>
      ${crearBloquePrecio(producto)}
      <div class="producto-card__campo">
        <label for="${idNota}">¿Te encantó? Cuéntanos los detalles y pídelo ahora</label>
        <div class="producto-card__input-grupo">
          <input type="text" id="${idNota}" placeholder="Escribe aquí y presiona enviar" />
          <button type="button" class="boton-flecha" data-rol="enviar-pedido" aria-label="Enviar pedido de ${producto.nombre} por WhatsApp">
            ${crearIconoFlecha()}
          </button>
        </div>
        <p class="producto-card__ayuda">Tu mensaje se envía directo por WhatsApp.</p>
      </div>
    </div>
  `;

  const refrescarPrecio = () => actualizarPrecioMostrado(card, producto);
  refrescarPrecio();

  // Lo usa la actualización en segundo plano (hoja de cálculo / likes)
  // para refrescar el precio en su lugar sin re-renderizar la tarjeta.
  card._refrescarPrecio = refrescarPrecio;

  card.querySelectorAll('[data-rol="talla"], [data-rol="puntada"], [data-rol="metros"]').forEach((control) => {
    control.addEventListener('change', refrescarPrecio);
    control.addEventListener('input', refrescarPrecio);
  });

  const campoMetros = card.querySelector('[data-rol="metros"]');
  if (campoMetros) {
    campoMetros.addEventListener('focus', () => campoMetros.select());
  }

  const botonEnviar = card.querySelector('[data-rol="enviar-pedido"]');
  botonEnviar.addEventListener('click', () => {
    const nota = card.querySelector(`#${idNota}`).value.trim();
    const { resumen } = refrescarPrecio();

    const url = construirEnlaceWhatsapp(whatsappActual || numeroWhatsapp, {
      nombre: producto.nombre,
      detallePrecio: resumen,
      nota,
    });

    window.open(url, '_blank', 'noopener');
  });

  agregarBotonLike(card.querySelector('.producto-card__imagen'), producto.id, producto.likes, likesScriptURL);

  return card;
}

function crearTab(categoria, activa) {
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'catalogo__tab';
  boton.textContent = categoria.nombre;
  boton.dataset.categoria = categoria.id;
  boton.setAttribute('role', 'tab');
  boton.setAttribute('aria-selected', String(activa));
  return boton;
}

function filtrarGrid(grid, categoriaId) {
  grid.querySelectorAll('.producto-card').forEach((card) => {
    const visible = categoriaId === 'todas' || card.dataset.categoria === categoriaId;
    card.hidden = !visible;
  });
}

const SITIO_URL = 'https://arteenlomillo.com';

/**
 * Arma el bloque "offers" de un producto para Schema.org, usando siempre
 * los precios ya resueltos (mezcla de productos.json + Google Sheet) en
 * el momento de la carga. Así nunca queda desincronizado con lo que se
 * le muestra al visitante.
 */
function construirOfertaProducto(producto) {
  const disponibilidad = producto.disponible === false
    ? 'https://schema.org/OutOfStock'
    : 'https://schema.org/InStock';

  if (producto.tipoPrecio === 'talla') {
    const precios = Object.values(producto.preciosPorTalla || {});

    if (!precios.length) return null;

    if (precios.length === 1) {
      return { '@type': 'Offer', priceCurrency: 'MXN', price: precios[0], availability: disponibilidad };
    }

    return {
      '@type': 'AggregateOffer',
      priceCurrency: 'MXN',
      lowPrice: Math.min(...precios),
      highPrice: Math.max(...precios),
      offerCount: precios.length,
      availability: disponibilidad,
    };
  }

  if (producto.tipoPrecio === 'puntada') {
    const precios = producto.puntadasDisponibles.map((p) => p * producto.precioPorPuntada);

    if (precios.length === 1) {
      return {
        '@type': 'Offer',
        priceCurrency: 'MXN',
        price: precios[0],
        availability: disponibilidad,
        priceSpecification: { '@type': 'UnitPriceSpecification', price: precios[0], priceCurrency: 'MXN', unitText: 'metro' },
      };
    }

    return {
      '@type': 'AggregateOffer',
      priceCurrency: 'MXN',
      lowPrice: Math.min(...precios),
      highPrice: Math.max(...precios),
      offerCount: precios.length,
      availability: disponibilidad,
    };
  }

  if (producto.precio) {
    return { '@type': 'Offer', priceCurrency: 'MXN', price: producto.precio, availability: disponibilidad };
  }

  return null;
}

function inyectarDatosEstructuradosProductos(productos) {
  const items = productos
    .map((producto) => {
      const offers = construirOfertaProducto(producto);
      if (!offers) return null;

      return {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: producto.nombre,
        description: producto.descripcion,
        image: `${SITIO_URL}/${producto.imagen}`,
        category: 'Ropa y accesorios bordados a mano',
        brand: { '@type': 'Brand', name: 'Arte en Lomillo' },
        offers,
      };
    })
    .filter(Boolean);

  if (!items.length) return;

  // Se vuelve a inyectar cuando llega la hoja de cálculo: reemplaza
  // el bloque anterior para no duplicar los datos estructurados.
  document.getElementById('datos-estructurados-productos')?.remove();

  const script = document.createElement('script');
  script.id = 'datos-estructurados-productos';
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify(items);
  document.head.appendChild(script);
}

/**
 * Actualiza UNA tarjeta ya pintada con los datos que llegan en segundo
 * plano (hoja de cálculo + likes). Solo toca precio, disponibilidad,
 * tarifa por puntada y conteo de likes: no re-renderiza la tarjeta ni
 * recarga la imagen. La hoja sigue siendo la fuente de precios por
 * talla, disponibilidad y tarifa por puntada.
 */
function actualizarTarjetaConDatosExternos(card, producto, override, tarifaPuntada, likes) {
  if (!card) return;

  if (override.precio != null) producto.precio = override.precio;
  if (override.unidad) producto.unidad = override.unidad;
  if (override.disponible !== undefined) {
    producto.disponible = override.disponible;
    card.classList.toggle('producto-card--agotado', override.disponible === false);
  }
  if (override.preciosPorTalla && Object.keys(override.preciosPorTalla).length) {
    producto.preciosPorTalla = override.preciosPorTalla;
    // Las opciones de talla se crearon con "(consultar)" si no había
    // precio local: quítalo ahora que la hoja trae el precio real.
    const select = card.querySelector('[data-rol="talla"]');
    if (select) {
      select.querySelectorAll('option').forEach((opcion) => {
        const tienePrecio = producto.preciosPorTalla[normalizarClaveTalla(opcion.value)] != null;
        opcion.textContent = opcion.value + (tienePrecio ? '' : ' (consultar)');
      });
    }
  }
  if (tarifaPuntada != null) producto.precioPorPuntada = tarifaPuntada;

  if (typeof card._refrescarPrecio === 'function') card._refrescarPrecio();

  const botonLike = card.querySelector('.boton-corazon');
  if (botonLike && typeof botonLike._actualizarConteo === 'function') {
    botonLike._actualizarConteo(likes || 0);
  }
}

async function iniciarCatalogo() {
  const contenedorTabs = document.querySelector('[data-catalogo-tabs]');
  const grid = document.querySelector('[data-catalogo-grid]');

  if (!contenedorTabs || !grid || grid.dataset.catalogoIniciado) return;

  // 1) Pintar el catálogo DE INMEDIATO con los datos locales de
  // productos.json: no se espera a Google Sheets ni a los likes.
  // Los productos por talla no traen precio local y muestran
  // "Consultar precio" hasta que llegue la hoja; el conjunto de gala
  // ($6,000) y las tiras por puntada (tarifa por defecto) ya salen
  // con su precio correcto desde el inicio.
  let datos;
  try {
    const respuesta = await fetch(RUTA_DATOS);
    if (!respuesta.ok) throw new Error('No se pudo cargar el catálogo.');
    datos = await respuesta.json();
  } catch (error) {
    grid.innerHTML = '<p>No se pudo cargar el catálogo en este momento. Escríbenos por WhatsApp para conocer los productos disponibles.</p>';
    console.error(error);
    return;
  }
  // Evita pintar el catálogo dos veces si el script se ejecuta de nuevo.
  grid.dataset.catalogoIniciado = 'true';

  const tarifaLocal = datos.precioPorPuntadaDefault ?? 22;
  const productos = datos.productos.map((producto) => ({
    ...producto,
    preciosPorTalla: producto.preciosPorTalla || {},
    precioPorPuntada: tarifaLocal,
    likes: 0,
  }));

  datos.categorias.forEach((categoria, indice) => {
    const tab = crearTab(categoria, indice === 0);
    tab.addEventListener('click', () => {
      contenedorTabs.querySelectorAll('.catalogo__tab').forEach((t) => t.setAttribute('aria-selected', 'false'));
      tab.setAttribute('aria-selected', 'true');
      filtrarGrid(grid, categoria.id);
    });
    contenedorTabs.appendChild(tab);
  });

  const tarjetasPorId = {};
  productos.forEach((producto) => {
    const card = crearTarjetaProducto(producto, datos.whatsapp, datos.likesScriptURL);
    tarjetasPorId[producto.id] = card;
    grid.appendChild(card);
  });

  if (datos.categorias[0]) {
    filtrarGrid(grid, datos.categorias[0].id);
  }

  inyectarDatosEstructuradosProductos(productos);

  window.dispatchEvent(new Event('catalogo:listo'));

  // 2) En segundo plano, primero Neon (si está configurado en
  // neon-config.js) y si no, la hoja de cálculo + likes de siempre.
  // En ambos casos solo se actualizan precio/disponibilidad/tarifa/
  // likes en su lugar, sin re-renderizar las tarjetas ni recargar
  // las imágenes. Si Neon y la hoja fallan, el catálogo ya está
  // visible con los datos locales (el respaldo de siempre).
  const actualizadoDesdeNeon = await actualizarDesdeNeon();
  if (!actualizadoDesdeNeon) {
    await actualizarDesdeHojaYLikes();
  }

  async function actualizarDesdeNeon() {
    if (!window.NeonArte || !window.NeonArte.isConfigured()) return false;
    const datosNeon = await window.NeonArte.cargarCatalogo();
    if (!datosNeon || !datosNeon.productos.length) return false;

    if (datosNeon.whatsapp) actualizarEnlacesWhatsapp(datosNeon.whatsapp);
    const tarifaNeon = datosNeon.precioPorPuntada ?? tarifaLocal;
    const idsNeon = new Set();

    datosNeon.productos.forEach((productoNeon) => {
      idsNeon.add(productoNeon.id);
      const existente = productos.find((p) => p.id === productoNeon.id);
      const card = tarjetasPorId[productoNeon.id];

      if (existente && card) {
        const estructuraCambio =
          existente.tipoPrecio !== productoNeon.tipoPrecio ||
          JSON.stringify(existente.tallas || []) !== JSON.stringify(productoNeon.tallas || []) ||
          JSON.stringify(existente.puntadasDisponibles || []) !== JSON.stringify(productoNeon.puntadasDisponibles || []) ||
          existente.exclusivo !== productoNeon.exclusivo;

        if (estructuraCambio) {
          // Cambió el tipo de precio o sus opciones: la tarjeta se
          // reconstruye (el precio y los likes se vuelven a leer).
          const nuevo = { ...productoNeon, precioPorPuntada: tarifaNeon };
          const indice = productos.indexOf(existente);
          productos[indice] = nuevo;
          const nuevaCard = crearTarjetaProducto(nuevo, datosNeon.whatsapp || datos.whatsapp, datos.likesScriptURL);
          card.replaceWith(nuevaCard);
          tarjetasPorId[nuevo.id] = nuevaCard;
          return;
        }

        actualizarTarjetaConDatosExternos(
          card, existente,
          datosNeon.overrides[productoNeon.id] || {},
          tarifaNeon,
          datosNeon.likes[productoNeon.id] || 0
        );
        // Cambios de texto/imagen hechos en el panel, en su lugar.
        existente.nombre = productoNeon.nombre;
        existente.descripcion = productoNeon.descripcion;
        existente.categoria = productoNeon.categoria;
        card.dataset.categoria = productoNeon.categoria;
        const titulo = card.querySelector('.producto-card__nombre');
        if (titulo) titulo.textContent = productoNeon.nombre;
        const descripcion = card.querySelector('.producto-card__descripcion');
        if (descripcion) descripcion.textContent = productoNeon.descripcion;
        if (existente.imagen !== productoNeon.imagen) {
          existente.imagen = productoNeon.imagen;
          const contenedor = card.querySelector('.producto-card__imagen');
          const botonLike = contenedor.querySelector('.boton-corazon');
          contenedor.innerHTML = imagenProductoHTML(productoNeon);
          if (botonLike) contenedor.appendChild(botonLike);
        }
        return;
      }

      // Pieza nueva creada en el panel: se agrega al final del grid.
      const nuevo = { ...productoNeon, precioPorPuntada: tarifaNeon };
      productos.push(nuevo);
      const nuevaCard = crearTarjetaProducto(nuevo, datosNeon.whatsapp || datos.whatsapp, datos.likesScriptURL);
      tarjetasPorId[nuevo.id] = nuevaCard;
      grid.appendChild(nuevaCard);
    });

    // Piezas eliminadas en el panel: se quitan. Solo se hace cuando
    // Neon respondió con una lista completa y no vacía.
    productos.slice().forEach((producto) => {
      if (!idsNeon.has(producto.id)) {
        tarjetasPorId[producto.id]?.remove();
        delete tarjetasPorId[producto.id];
        productos.splice(productos.indexOf(producto), 1);
      }
    });

    inyectarDatosEstructuradosProductos(productos);
    return true;
  }

  async function actualizarDesdeHojaYLikes() {
    try {
      const [{ productos: preciosHoja, precioPorPuntada }, conteosLikes] = await Promise.all([
        obtenerDatosDesdeHoja(datos.hojaCalculoCSV),
        obtenerConteosDesdeScript(datos.likesScriptURL),
      ]);
      const tarifaHoja = precioPorPuntada ?? tarifaLocal;
      productos.forEach((producto) => {
        actualizarTarjetaConDatosExternos(
          tarjetasPorId[producto.id],
          producto,
          preciosHoja[producto.id] || {},
          tarifaHoja,
          conteosLikes[producto.id] || 0
        );
      });
      inyectarDatosEstructuradosProductos(productos);
    } catch (error) {
      console.error('No se pudieron actualizar los datos externos del catálogo:', error);
    }
  }
}

document.addEventListener('DOMContentLoaded', iniciarCatalogo);
