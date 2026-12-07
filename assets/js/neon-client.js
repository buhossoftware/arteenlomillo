/**
 * neon-client.js — Cliente de Neon para Arte en Lomillo.
 *
 * Habla con dos cosas, ambas configuradas en neon-config.js:
 *   1. Neon Data API (PostgREST): lectura pública del catálogo y
 *      escritura solo con el JWT de la dueña. Sin dataApiUrl, todo
 *      devuelve null y el sitio usa el flujo de siempre (local +
 *      Google Sheets + Apps Script).
 *   2. Managed Better Auth: login con correo + contraseña de la
 *      dueña (endpoints REST estándar de Better Auth). Sin
 *      authBaseUrl, el panel muestra las instrucciones de alta.
 *
 * No hay secretos en este archivo: el token de la dueña se guarda
 * solo en sessionStorage de su navegador y se manda como
 * Authorization: Bearer en cada llamada de escritura.
 *
 * Documentación: https://neon.com/docs/data-api/get-started
 *                https://neon.com/docs/auth/about
 */
(function () {
  'use strict';

  var config = window.NEON_CONFIG || {};
  var TOKEN_KEY = 'arte-en-lomillo:neon-token';
  var USER_KEY = 'arte-en-lomillo:neon-user';

  function dataApiUrl() {
    return (config.dataApiUrl || '').replace(/\/+$/, '');
  }

  function authBaseUrl() {
    return (config.authBaseUrl || '').replace(/\/+$/, '');
  }

  function isConfigured() {
    return Boolean(dataApiUrl());
  }

  function isAuthConfigured() {
    return Boolean(authBaseUrl());
  }

  function getToken() {
    try { return sessionStorage.getItem(TOKEN_KEY); } catch (e) { return null; }
  }

  function setToken(token, user) {
    try {
      if (token) sessionStorage.setItem(TOKEN_KEY, token);
      else sessionStorage.removeItem(TOKEN_KEY);
      if (user) sessionStorage.setItem(USER_KEY, JSON.stringify(user));
      else sessionStorage.removeItem(USER_KEY);
    } catch (e) { /* navegador sin sessionStorage: la sesión no persiste */ }
  }

  function getUser() {
    try {
      var raw = sessionStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function authHeaders(extra) {
    var headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
    var token = getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    if (extra) Object.assign(headers, extra);
    return headers;
  }

  // --- Data API (PostgREST) -------------------------------------------------

  // Último error de la Data API, para que el panel lo muestre en vez de
  // un mensaje genérico: { status, body } o null si la última llamada
  // fue bien. status 0 = la Data API no respondió (red/CORS).
  var ultimoError = null;
  function getLastError() { return ultimoError; }

  async function rest(tabla, consulta, opciones) {
    if (!isConfigured()) return null;
    var metodo = (opciones && opciones.method) || 'GET';
    // El JWT dura ~15 min: antes de escribir se refresca desde la
    // cookie de sesión, para no guardar con un token ya vencido.
    if (metodo !== 'GET' && getUser() && typeof refrescarTokenJwt === 'function') {
      await refrescarTokenJwt();
    }
    var url = dataApiUrl() + '/' + tabla + (consulta || '');
    var init = {
      method: metodo,
      headers: authHeaders((opciones && opciones.headers) || {}),
    };
    if (opciones && opciones.body !== undefined) init.body = JSON.stringify(opciones.body);
    var respuesta;
    try {
      respuesta = await fetch(url, init);
    } catch (error) {
      console.error('Neon Data API no responde:', error);
      ultimoError = { status: 0, body: 'sin respuesta' };
      return null;
    }
    if (!respuesta.ok) {
      var texto = '';
      try { texto = await respuesta.text(); } catch (e) { /* sin cuerpo */ }
      console.error('Neon Data API ' + respuesta.status + ' en ' + tabla + ':', texto);
      ultimoError = { status: respuesta.status, body: (texto || '').slice(0, 200) };
      return null;
    }
    ultimoError = null;
    if (respuesta.status === 204) return true;
    try { return await respuesta.json(); }
    catch (e) { return true; }
  }

  function normalizarClaveTalla(texto) {
    return String(texto)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // quita acentos
      .replace(/\s+/g, '');
  }

  /**
   * Lee el catálogo completo de Neon y lo devuelve con la misma forma
   * que usa catalogo.js para los datos externos (mapa de overrides +
   * lista completa de productos). Devuelve null si Neon no está
   * configurado o si alguna llamada falla: el llamador debe usar el
   * respaldo (local + Google Sheets) en ese caso.
   */
  async function cargarCatalogo() {
    if (!isConfigured()) return null;
    var resultados;
    try {
      resultados = await Promise.all([
        rest('productos', '?select=*&order=orden.asc'),
        rest('precios_por_talla', '?select=*'),
        rest('ajustes', '?select=*'),
        rest('likes', '?select=*'),
      ]);
    } catch (error) {
      console.error('Neon cargarCatalogo falló:', error);
      return null;
    }
    if (!resultados || resultados.some(function (r) { return r === null; })) return null;
    var filasProductos = resultados[0] || [];
    var filasPrecios = resultados[1] || [];
    var filasAjustes = resultados[2] || [];
    var filasLikes = resultados[3] || [];

    var preciosPorProducto = {};
    filasPrecios.forEach(function (fila) {
      (preciosPorProducto[fila.producto_id] = preciosPorProducto[fila.producto_id] || {})[fila.talla_normalizada] = fila.precio;
    });

    var ajustes = {};
    filasAjustes.forEach(function (fila) { ajustes[fila.clave] = fila.valor; });

    var likes = {};
    filasLikes.forEach(function (fila) { likes[fila.producto_id] = fila.conteo; });

    var productos = filasProductos.map(function (fila) {
      return {
        id: fila.id,
        nombre: fila.nombre,
        descripcion: fila.descripcion || '',
        imagen: fila.imagen,
        categoria: fila.categoria,
        tipoPrecio: fila.tipo_precio,
        tallas: fila.tallas || [],
        puntadasDisponibles: fila.puntadas_disponibles || [],
        exclusivo: Boolean(fila.exclusivo),
        precio: fila.precio != null ? Number(fila.precio) : null,
        unidad: fila.unidad || null,
        disponible: fila.disponible !== false,
        orden: fila.orden != null ? fila.orden : 0,
        preciosPorTalla: preciosPorProducto[fila.id] || {},
        precioPorPuntada: ajustes.precio_por_puntada_default != null
          ? Number(ajustes.precio_por_puntada_default) : 22,
        likes: likes[fila.id] || 0,
      };
    });

    // Mapa con la forma de la hoja de cálculo, para reutilizar la
    // actualización en su lugar de catalogo.js.
    var overrides = {};
    productos.forEach(function (p) {
      overrides[p.id] = {
        precio: p.precio,
        unidad: p.unidad,
        disponible: p.disponible,
        preciosPorTalla: p.preciosPorTalla,
      };
    });

    return {
      productos: productos,
      overrides: overrides,
      likes: likes,
      whatsapp: ajustes.whatsapp || null,
      precioPorPuntada: ajustes.precio_por_puntada_default != null
        ? Number(ajustes.precio_por_puntada_default) : null,
    };
  }

  // --- Escritura (solo dueña, con JWT; RLS decide en la base) -------------

  function filaProductoParaNeon(p) {
    return {
      id: p.id,
      nombre: p.nombre,
      descripcion: p.descripcion || '',
      imagen: p.imagen,
      categoria: p.categoria,
      tipo_precio: p.tipoPrecio,
      tallas: p.tallas || [],
      puntadas_disponibles: p.puntadasDisponibles || [],
      exclusivo: Boolean(p.exclusivo),
      precio: p.precio != null ? p.precio : null,
      unidad: p.unidad || null,
      disponible: p.disponible !== false,
      orden: p.orden != null ? p.orden : 0,
    };
  }

  async function crearProducto(p) {
    var creado = await rest('productos', '', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: filaProductoParaNeon(p),
    });
    if (!creado) return null;
    await guardarPreciosTalla(p.id, p.preciosPorTalla || {}, p.tallas || []);
    return Array.isArray(creado) ? creado[0] : creado;
  }

  async function guardarProducto(p) {
    var actualizado = await rest('productos', '?id=eq.' + encodeURIComponent(p.id), {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: filaProductoParaNeon(p),
    });
    if (!actualizado) return null;
    await guardarPreciosTalla(p.id, p.preciosPorTalla || {}, p.tallas || []);
    return Array.isArray(actualizado) ? actualizado[0] : actualizado;
  }

  async function eliminarProducto(id) {
    await rest('precios_por_talla', '?producto_id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
    await rest('likes', '?producto_id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
    return rest('productos', '?id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
  }

  /**
   * Reemplaza los precios por talla de un producto: borra los que había
   * y escribe los nuevos (upsert por si alguno ya existe).
   */
  async function guardarPreciosTalla(productoId, preciosPorTalla, tallas) {
    await rest('precios_por_talla', '?producto_id=eq.' + encodeURIComponent(productoId), { method: 'DELETE' });
    var filas = (tallas || []).map(function (talla) {
      var clave = normalizarClaveTalla(talla);
      var precio = preciosPorTalla[clave];
      if (precio == null) return null;
      return { producto_id: productoId, talla: talla, talla_normalizada: clave, precio: precio };
    }).filter(Boolean);
    if (!filas.length) return true;
    var guardado = await rest('precios_por_talla', '', {
      method: 'POST',
      headers: { Prefer: 'return=representation,resolution=merge-duplicates' },
      body: filas,
    });
    return guardado !== null;
  }

  async function guardarAjuste(clave, valor) {
    return rest('ajustes', '?clave=eq.' + encodeURIComponent(clave), {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: { valor: String(valor) },
    });
  }

  // --- Likes (público, vía funciones SECURITY DEFINER) ---------------------

  async function enviarLike(id, darLike) {
    if (!isConfigured()) return null;
    var funcion = darLike ? 'incrementar_like' : 'quitar_like';
    var resultado = await rest('rpc/' + funcion, '', {
      method: 'POST',
      body: { p_producto_id: id },
    });
    // PostgREST devuelve el escalar directamente (número) o null.
    return typeof resultado === 'number' ? resultado : null;
  }

  // --- Auth (Managed Better Auth, REST estándar) ----------------------------

  async function llamarAuth(ruta, body) {
    if (!isAuthConfigured()) return null;
    var respuesta;
    try {
      respuesta = await fetch(authBaseUrl() + ruta, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body || {}),
      });
    } catch (error) {
      console.error('Neon Auth no responde:', error);
      return null;
    }
    var datos = null;
    try { datos = await respuesta.json(); } catch (e) { /* sin cuerpo */ }
    if (!respuesta.ok) {
      console.error('Neon Auth ' + respuesta.status + ' en ' + ruta + ':', datos);
      return { error: (datos && (datos.message || datos.error)) || ('Error ' + respuesta.status) };
    }
    return datos;
  }

  // Neon Auth (Managed Better Auth) usa las rutas DIRECTAS bajo la
  // Auth Base URL, SIN el prefijo /api/auth: /sign-in/email,
  // /sign-up/email, /sign-out, /get-session y /token. El prefijo
  // /api/auth/... daba Error 404 en vivo (7 dic 2026) y por eso no
  // se podía crear ni entrar a la cuenta de dueña.
  // El JWT para la Data API se obtiene con GET /token (con la
  // cookie de sesión); el sign-in solo no siempre lo trae.
  async function obtenerTokenJwt() {
    if (!isAuthConfigured()) return null;
    try {
      var respuesta = await fetch(authBaseUrl() + '/token', {
        method: 'GET',
        credentials: 'include',
      });
      if (!respuesta.ok) return null;
      var texto = await respuesta.text();
      if (!texto) return null;
      try {
        var datos = JSON.parse(texto);
        return datos.token || datos.jwt || (typeof datos === 'string' ? datos : null);
      } catch (e) {
        return texto;
      }
    } catch (e) {
      return null;
    }
  }

  // Refresca el JWT de la Data API desde la cookie de sesión
  // (GET /token). Se llama al entrar y al recargar con sesión, porque
  // el JWT dura ~15 min y el token de sesión que devuelve el sign-in
  // NO es un JWT: la Data API lo rechaza y el panel no carga nada.
  async function refrescarTokenJwt() {
    if (!getUser()) return false;
    var jwt = await obtenerTokenJwt();
    if (!jwt) return false;
    setToken(jwt, getUser());
    return true;
  }

  async function signIn(email, password) {
    var datos = await llamarAuth('/sign-in/email', { email: email, password: password });
    if (!datos || datos.error) return datos;
    // Better Auth devuelve un token de sesión OPACO en la respuesta
    // (además de la cookie). El id de usuario es datos.user.id.
    // La Data API solo acepta el JWT firmado, que se obtiene con
    // GET /token desde la sesión: ese es el que hay que guardar.
    var token = await obtenerTokenJwt();
    if (!token) token = datos.token || (datos.session && datos.session.token) || null;
    setToken(token, datos.user || null);
    return datos;
  }

  async function signUp(email, password, name) {
    var datos = await llamarAuth('/sign-up/email', { email: email, password: password, name: name || email });
    if (!datos || datos.error) return datos;
    var token = await obtenerTokenJwt();
    if (!token) token = datos.token || (datos.session && datos.session.token) || null;
    setToken(token, datos.user || null);
    return datos;
  }

  async function signOut() {
    if (isAuthConfigured() && getToken()) {
      try {
        await fetch(authBaseUrl() + '/sign-out', {
          method: 'POST',
          headers: authHeaders(),
          credentials: 'include',
        });
      } catch (e) { /* salir local aunque el servidor no responda */ }
    }
    setToken(null, null);
  }

  // Síncrona a propósito: solo lee sessionStorage, no hace I/O.
  // (Era async antes y devolvía una Promise — siempre truthy — lo que
  // hacía que admin.js entrara al panel sin sesión.)
  function sesionActual() {
    var user = getUser();
    if (user) return { user: user, token: getToken() };
    return null;
  }

  // --- Subida de fotos ------------------------------------------------------
  // Patrón documentado por Neon: la Function verifica el JWT de la
  // dueña y devuelve una URL prefirmada (PUT, 5 min). El navegador
  // sube el archivo directo al bucket, sin pasar por ningún servidor
  // nuestro. Sin Function configurada, devuelve needsManualUpload.

  async function subirFoto(archivo) {
    var functionUrl = (config.uploadsFunctionUrl || '').replace(/\/+$/, '');
    // reason distingue la causa real: antes cualquier fallo caía en el
    // mismo aviso de "Function no configurada" y no se sabía qué pasó.
    if (!functionUrl) return { needsManualUpload: true, filename: archivo.name, reason: 'sin-config' };
    var token = getToken();
    if (!token && getUser() && typeof refrescarTokenJwt === 'function') {
      await refrescarTokenJwt();
      token = getToken();
    }
    if (!token) return { needsManualUpload: true, filename: archivo.name, reason: 'sin-sesion' };
    var respuesta;
    try {
      respuesta = await fetch(functionUrl + '/uploads', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: archivo.name, contentType: archivo.type || 'image/jpeg' }),
      });
    } catch (error) {
      console.error('Function de subida no responde:', error);
      return { needsManualUpload: true, filename: archivo.name, reason: 'sin-respuesta' };
    }
    if (!respuesta.ok) {
      var motivoFn = '';
      try { var cuerpoErr = await respuesta.json(); if (cuerpoErr && cuerpoErr.motivo) motivoFn = ':' + cuerpoErr.motivo; } catch (e) { /* sin cuerpo */ }
      return { needsManualUpload: true, filename: archivo.name, reason: 'http-' + respuesta.status + motivoFn };
    }
    var datos = await respuesta.json();
    if (!datos || !datos.url || !datos.key) return { needsManualUpload: true, filename: archivo.name, reason: 'respuesta-vacia' };
    var subida = await fetch(datos.url, { method: 'PUT', headers: { 'Content-Type': archivo.type || 'image/jpeg' }, body: archivo });
    if (!subida.ok) return { needsManualUpload: true, filename: archivo.name, reason: 'put-' + subida.status };
    var base = (config.imagenesBaseUrl || '').replace(/\/+$/, '');
    return { url: base ? base + '/' + datos.key : datos.key, key: datos.key };
  }

  window.NeonArte = {
    config: config,
    isConfigured: isConfigured,
    isAuthConfigured: isAuthConfigured,
    getToken: getToken,
    getUser: getUser,
    getLastError: getLastError,
    cargarCatalogo: cargarCatalogo,
    crearProducto: crearProducto,
    guardarProducto: guardarProducto,
    eliminarProducto: eliminarProducto,
    guardarPreciosTalla: guardarPreciosTalla,
    guardarAjuste: guardarAjuste,
    enviarLike: enviarLike,
    refrescarTokenJwt: refrescarTokenJwt,
    signIn: signIn,
    signUp: signUp,
    signOut: signOut,
    sesionActual: sesionActual,
    subirFoto: subirFoto,
    normalizarClaveTalla: normalizarClaveTalla,
  };
})();
