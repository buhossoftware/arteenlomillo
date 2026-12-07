/**
 * admin.js — Panel de dueña de Arte en Lomillo.
 *
 * La seguridad NO está en esconder esta página (es pública, como
 * cualquier otra): está en Neon Auth + RLS. Sin el JWT de la dueña,
 * la Data API solo deja leer; escribir exige que auth.user_id()
 * coincida con ajustes.owner_user_id (ver neon/0001_schema.sql).
 *
 * Si Neon no está configurado (neon-config.js vacío), el panel
 * muestra las instrucciones y el catálogo local en solo lectura.
 * La sesión se guarda solo en sessionStorage (esta pestaña).
 */
(function () {
  'use strict';

  var IMAGENES_EXISTENTES = [
    'assets/img/productos/blusa-flores-multicolor.jpg',
    'assets/img/productos/blusa-hibiscus.jpg',
    'assets/img/productos/conjunto-falda-blusa.jpg',
    'assets/img/productos/conjunto-tradicional-azul.jpg',
    'assets/img/productos/camisa-bordada-hombre.jpg',
    'assets/img/productos/tira-hibiscus-negro.jpg',
    'assets/img/productos/tira-floral-crema.jpg',
    'assets/img/productos/tira-azul.jpg',
    'assets/img/productos/tira-magenta.jpg',
    'assets/img/productos/tira-tropical.jpg',
    'assets/img/productos/tira-roja-clasica.jpg',
  ];

  var CATEGORIAS = { blusas: 'Blusas bordadas', conjuntos: 'Conjuntos', hombres: 'Hombres', tiras: 'Tiras bordadas' };

  var productos = [];
  var ajustes = { whatsapp: '', precio_por_puntada_default: 22 };
  var fotoNueva = null; // File elegido en el formulario, si hay

  function $(id) { return document.getElementById(id); }

  function mostrarEstado(texto, tipo) {
    var el = $('admin-estado');
    // Sin texto, el recuadro se oculta: antes quedaba un rectángulo
    // vacío en el panel aunque no hubiera nada que avisar.
    if (!texto) { el.textContent = ''; el.classList.add('admin__oculto'); return; }
    el.textContent = texto;
    el.className = 'admin__aviso' + (tipo === 'error' ? ' admin__aviso--error' : tipo === 'ok' ? ' admin__aviso--ok' : '');
  }

  function mostrarError(id, mensaje) {
    var el = $(id);
    if (!mensaje) { el.classList.add('admin__oculto'); el.textContent = ''; return; }
    el.textContent = mensaje;
    el.classList.remove('admin__oculto');
  }

  function formatoMXN(valor) { return '$' + Number(valor).toLocaleString('es-MX') + ' MXN'; }

  function slug(nombre) {
    return String(nombre).toLowerCase().normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') // quita acentos
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'pieza';
  }

  function listaCSV(valor) {
    return String(valor || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function precioResumen(p) {
    var tarifa = Number(ajustes.precio_por_puntada_default) || 22;
    if (p.tipoPrecio === 'talla') {
      var precios = Object.values(p.preciosPorTalla || {}).filter(function (v) { return v != null; });
      if (!precios.length) return 'Consultar precio';
      return formatoMXN(Math.min.apply(null, precios)) + ' – ' + formatoMXN(Math.max.apply(null, precios));
    }
    if (p.tipoPrecio === 'puntada') {
      var puntada = (p.puntadasDisponibles && p.puntadasDisponibles[0]) || 0;
      return formatoMXN(puntada * tarifa) + ' / metro';
    }
    return p.precio != null ? formatoMXN(p.precio) + ' / ' + (p.unidad || 'pieza') : 'Consultar precio';
  }

  // --- Listado ----------------------------------------------------------------

  function renderLista(soloLectura) {
    var contenedor = $('admin-lista');
    contenedor.innerHTML = '';
    if (!productos.length) {
      contenedor.innerHTML = '<p>No hay piezas todavía.</p>';
      return;
    }
    productos.forEach(function (p) {
      var fila = document.createElement('div');
      fila.className = 'admin__tarjeta';
      fila.innerHTML =
        '<div class="admin__fila">' +
          '<img src="' + p.imagen + '" alt="" loading="lazy" onerror="this.style.visibility=\'hidden\'" />' +
          '<div class="admin__fila-datos">' +
            '<h3>' + p.nombre + '</h3>' +
            '<p>' + (CATEGORIAS[p.categoria] || p.categoria) + ' · ' + precioResumen(p) + '</p>' +
            '<p>❤ ' + (p.likes || 0) + ' · ' + (p.disponible === false ? 'Agotada' : 'Disponible') + '</p>' +
          '</div>' +
        '</div>' +
        (soloLectura ? '' :
          '<div class="admin__acciones">' +
            '<button class="boton boton--secundario boton--chico" type="button" data-editar="' + p.id + '">Editar</button>' +
            '<button class="boton boton--peligro boton--chico" type="button" data-eliminar="' + p.id + '">Eliminar</button>' +
          '</div>');
      contenedor.appendChild(fila);
    });
    if (!soloLectura) {
      contenedor.querySelectorAll('[data-editar]').forEach(function (btn) {
        btn.addEventListener('click', function () { abrirFormulario(productos.find(function (p) { return p.id === btn.dataset.editar; })); });
      });
      contenedor.querySelectorAll('[data-eliminar]').forEach(function (btn) {
        btn.addEventListener('click', function () { eliminarPieza(btn.dataset.eliminar); });
      });
    }
  }

  async function cargarLocalSoloLectura() {
    try {
      var respuesta = await fetch('assets/data/productos.json');
      var datos = await respuesta.json();
      ajustes.whatsapp = datos.whatsapp || '';
      ajustes.precio_por_puntada_default = datos.precioPorPuntadaDefault || 22;
      productos = datos.productos.map(function (p) {
        return Object.assign({}, p, { preciosPorTalla: {}, precioPorPuntada: ajustes.precio_por_puntada_default, likes: 0 });
      });
      renderLista(true);
    } catch (e) {
      $('admin-lista').innerHTML = '<p>No se pudo cargar el catálogo local.</p>';
    }
  }

  // --- Panel (con Neon) ---------------------------------------------------------

  async function entrarAlPanel() {
    var sesion = window.NeonArte.sesionActual();
    if (!sesion) { mostrarLogin(); return; }
    var user = sesion.user || {};
    $('admin-sesion').textContent = 'Sesión: ' + (user.email || user.id || 'dueña') +
      (user.id ? ' · ID: ' + user.id : '') +
      ' — copia este ID si todavía no está en ajustes.owner_user_id (ver neon/README.md, paso 5).';
    $('admin-login').classList.add('admin__oculto');
    $('admin-panel').classList.remove('admin__oculto');
    // Al recargar, el JWT guardado puede estar vencido (~15 min):
    // se refresca desde la cookie de sesión antes de pedir el catálogo.
    if (window.NeonArte.refrescarTokenJwt) await window.NeonArte.refrescarTokenJwt();
    await cargarDatosNeon();
  }

  function mostrarLogin() {
    $('admin-login').classList.remove('admin__oculto');
    $('admin-panel').classList.add('admin__oculto');
    $('admin-formulario').classList.add('admin__oculto');
  }

  async function cargarDatosNeon() {
    mostrarEstado('Cargando el catálogo desde Neon…');
    var datos = await window.NeonArte.cargarCatalogo();
    if (!datos) {
      mostrarEstado('Neon no responde o las tablas no existen todavía. Aplica neon/0001_schema.sql en el SQL Editor (ver neon/README.md, paso 3) y recarga.', 'error');
      return;
    }
    productos = datos.productos;
    if (datos.whatsapp) ajustes.whatsapp = datos.whatsapp;
    if (datos.precioPorPuntada != null) ajustes.precio_por_puntada_default = datos.precioPorPuntada;
    $('ajuste-whatsapp').value = ajustes.whatsapp || '';
    $('ajuste-tarifa').value = ajustes.precio_por_puntada_default;
    renderLista(false);
    mostrarEstado('Catálogo cargado desde Neon: ' + productos.length + ' piezas.', 'ok');
  }

  // --- Formulario de pieza ------------------------------------------------------

  function poblarImagenesExistentes(seleccionada) {
    var select = $('pieza-imagen-existente');
    select.innerHTML = '';
    var opciones = IMAGENES_EXISTENTES.slice();
    if (seleccionada && opciones.indexOf(seleccionada) === -1) opciones.unshift(seleccionada);
    opciones.forEach(function (ruta) {
      var opcion = document.createElement('option');
      opcion.value = ruta;
      opcion.textContent = ruta.split('/').pop();
      select.appendChild(opcion);
    });
    if (seleccionada) select.value = seleccionada;
  }

  function reconstruirPreciosTalla() {
    var contenedor = $('pieza-precios-talla');
    var previas = {};
    contenedor.querySelectorAll('input[data-talla]').forEach(function (input) { previas[input.dataset.talla] = input.value; });
    contenedor.innerHTML = '';
    if ($('pieza-tipo').value !== 'talla') return;
    listaCSV($('pieza-tallas').value).forEach(function (talla) {
      var clave = window.NeonArte.normalizarClaveTalla(talla);
      var campo = document.createElement('div');
      campo.className = 'producto-card__campo';
      campo.innerHTML = '<label>Precio ' + talla + ' (MXN)</label>' +
        '<input type="number" min="0" step="1" data-talla="' + clave + '" value="' + (previas[clave] || '') + '" />';
      contenedor.appendChild(campo);
    });
  }

  function abrirFormulario(p) {
    fotoNueva = null;
    $('pieza-foto-nueva').value = '';
    $('pieza-vista-previa').classList.add('admin__oculto');
    $('pieza-foto-aviso').textContent = '';
    mostrarError('form-error', null);
    $('admin-formulario').classList.remove('admin__oculto');
    if (typeof $('admin-formulario').scrollIntoView === 'function') {
      $('admin-formulario').scrollIntoView({ behavior: 'smooth' });
    }
    if (p) {
      $('form-titulo').textContent = 'Editar pieza';
      $('pieza-id').value = p.id;
      $('pieza-es-nueva').value = '0';
      $('btn-eliminar-form').classList.remove('admin__oculto');
    } else {
      $('form-titulo').textContent = 'Nueva pieza';
      $('pieza-id').value = '';
      $('pieza-es-nueva').value = '1';
      $('btn-eliminar-form').classList.add('admin__oculto');
      p = { nombre: '', descripcion: '', categoria: 'blusas', tipoPrecio: 'talla', tallas: ['Chica', 'Mediana', 'Grande'], puntadasDisponibles: [23], exclusivo: false, disponible: true, precio: null, unidad: '', imagen: IMAGENES_EXISTENTES[0], preciosPorTalla: {} };
    }
    $('pieza-nombre').value = p.nombre || '';
    $('pieza-descripcion').value = p.descripcion || '';
    $('pieza-categoria').value = p.categoria || 'blusas';
    $('pieza-tipo').value = p.tipoPrecio || 'talla';
    $('pieza-tallas').value = (p.tallas || []).join(', ');
    $('pieza-puntadas').value = (p.puntadasDisponibles || []).join(', ');
    $('pieza-precio').value = p.precio != null ? p.precio : '';
    $('pieza-unidad').value = p.unidad || '';
    $('pieza-exclusivo').checked = Boolean(p.exclusivo);
    $('pieza-disponible').checked = p.disponible !== false;
    poblarImagenesExistentes(p.imagen);
    // Precios por talla actuales en los inputs dinámicos.
    reconstruirPreciosTalla();
    Object.keys(p.preciosPorTalla || {}).forEach(function (clave) {
      var input = document.querySelector('#pieza-precios-talla input[data-talla="' + clave + '"]');
      if (input) input.value = p.preciosPorTalla[clave];
    });
  }

  function recogerFormulario() {
    var esNueva = $('pieza-es-nueva').value === '1';
    var nombre = $('pieza-nombre').value.trim();
    if (!nombre) return { error: 'El nombre es obligatorio.' };
    var id = esNueva ? slug(nombre) : $('pieza-id').value;
    if (esNueva && productos.some(function (p) { return p.id === id; })) {
      return { error: 'Ya existe una pieza con ese nombre (id: ' + id + '). Cambia el nombre.' };
    }
    var preciosPorTalla = {};
    document.querySelectorAll('#pieza-precios-talla input[data-talla]').forEach(function (input) {
      var valor = Number(input.value);
      if (input.value !== '' && Number.isFinite(valor) && valor > 0) preciosPorTalla[input.dataset.talla] = valor;
    });
    return {
      pieza: {
        id: id,
        nombre: nombre,
        descripcion: $('pieza-descripcion').value.trim(),
        categoria: $('pieza-categoria').value,
        tipoPrecio: $('pieza-tipo').value,
        tallas: listaCSV($('pieza-tallas').value),
        puntadasDisponibles: listaCSV($('pieza-puntadas').value).map(Number).filter(function (n) { return Number.isFinite(n) && n > 0; }),
        exclusivo: $('pieza-exclusivo').checked,
        disponible: $('pieza-disponible').checked,
        precio: $('pieza-precio').value !== '' ? Number($('pieza-precio').value) : null,
        unidad: $('pieza-unidad').value.trim() || null,
        imagen: $('pieza-imagen-existente').value,
        preciosPorTalla: preciosPorTalla,
        orden: esNueva ? (productos.length ? Math.max.apply(null, productos.map(function (p) { return p.orden != null ? p.orden : 0; })) + 1 : 0) : undefined,
      },
      esNueva: esNueva,
    };
  }

  async function guardarPieza(evento) {
    evento.preventDefault();
    mostrarError('form-error', null);
    var recogido = recogerFormulario();
    if (recogido.error) { mostrarError('form-error', recogido.error); return; }
    var pieza = recogido.pieza;

    // Foto nueva: subir a Neon si la Function está configurada; si no,
    // guardar el nombre y avisar que hay que subirla a GitHub a mano.
    if (fotoNueva) {
      var subida = await window.NeonArte.subirFoto(fotoNueva);
      if (subida.url) {
        pieza.imagen = subida.url;
      } else if (subida.reason === 'sin-config') {
        pieza.imagen = 'assets/img/productos/' + subida.filename;
        $('pieza-foto-aviso').textContent = 'La Function de subida no está configurada: guarda la pieza y sube el archivo "' + subida.filename + '" (JPG y sus WebP -370/-740) a assets/img/productos/ en GitHub. Ver neon/README.md, paso 4.';
      } else {
        mostrarError('form-error', 'No se pudo subir la foto (motivo: ' + (subida.reason || 'desconocido') + '). Vuelve a entrar al panel e inténtalo de nuevo; si sigue, avísale a Tony.');
        return;
      }
    }

    var guardado = recogido.esNueva
      ? await window.NeonArte.crearProducto(pieza)
      : await window.NeonArte.guardarProducto(pieza);
    if (!guardado) {
      var detalle = window.NeonArte.getLastError && window.NeonArte.getLastError();
      mostrarError('form-error', 'No se pudo guardar en Neon' + (detalle ? ' (error ' + detalle.status + ')' : '') + '. Revisa que la Data API y las tablas existan y que tu cuenta sea la dueña (ajustes.owner_user_id).');
      return;
    }
    $('admin-formulario').classList.add('admin__oculto');
    await cargarDatosNeon();
    mostrarEstado('Pieza guardada: ' + pieza.nombre + '.', 'ok');
  }

  async function eliminarPieza(id) {
    var p = productos.find(function (x) { return x.id === id; });
    if (!p) return;
    if (!window.confirm('¿Eliminar "' + p.nombre + '" del catálogo? Esta acción no se puede deshacer.')) return;
    var ok = await window.NeonArte.eliminarProducto(id);
    if (!ok) { mostrarEstado('No se pudo eliminar en Neon. Revisa tu sesión y los permisos.', 'error'); return; }
    await cargarDatosNeon();
    mostrarEstado('Pieza eliminada: ' + p.nombre + '.', 'ok');
  }

  // --- Arranque -----------------------------------------------------------------

  document.addEventListener('DOMContentLoaded', function () {
    var params = new URLSearchParams(window.location.search);
    if (params.get('setup') === '1') $('admin-setup').classList.remove('admin__oculto');

    if (!window.NeonArte) {
      mostrarEstado('No se cargó neon-client.js. Revisa que los archivos assets/js/neon-*.js existan.', 'error');
      return;
    }

    if (!window.NeonArte.isConfigured() || !window.NeonArte.isAuthConfigured()) {
      mostrarEstado('Neon no está configurado todavía: falta la URL de la Data API y/o de Auth en assets/js/neon-config.js (ver neon/README.md, pasos 1 y 2). Abajo ves el catálogo local en solo lectura.', 'error');
      $('admin-login').classList.add('admin__oculto');
      cargarLocalSoloLectura();
      return;
    }

    // Sin anuncio: el panel ya se explica solo con el formulario de
    // inicio de sesión. El aviso solo se usa para errores y avisos
    // de carga/guardado.
    mostrarEstado(null);

    $('form-login').addEventListener('submit', async function (evento) {
      evento.preventDefault();
      mostrarError('login-error', null);
      var datos = await window.NeonArte.signIn($('login-correo').value.trim(), $('login-clave').value);
      if (!datos || datos.error) {
        mostrarError('login-error', 'No se pudo entrar: ' + (datos && datos.error ? datos.error : 'revisa tu correo y contraseña, y que Auth esté habilitado en Neon.'));
        return;
      }
      if (!window.NeonArte.getToken()) {
        mostrarError('login-error', 'Entraste, pero la respuesta de Auth no trajo token para la Data API. Avísale a Tony: hay que revisar la configuración de Neon Auth.');
        return;
      }
      await entrarAlPanel();
    });

    $('form-setup').addEventListener('submit', async function (evento) {
      evento.preventDefault();
      mostrarError('setup-error', null);
      $('setup-ok').classList.add('admin__oculto');
      var datos = await window.NeonArte.signUp($('setup-correo').value.trim(), $('setup-clave').value, 'Dueña Arte en Lomillo');
      if (!datos || datos.error) {
        mostrarError('setup-error', 'No se pudo crear la cuenta: ' + (datos && datos.error ? datos.error : 'revisa que Auth esté habilitado y que el correo no exista ya.'));
        return;
      }
      var user = datos.user || {};
      $('setup-ok').textContent = 'Cuenta creada. ID de usuario: ' + (user.id || '(entra con esa cuenta para verlo)') +
        '. Ahora ejecuta en el SQL Editor: UPDATE ajustes SET valor = \'' + (user.id || 'ID') + '\' WHERE clave = \'owner_user_id\'; y desactiva el registro público (neon/README.md, pasos 2 y 5).';
      $('setup-ok').classList.remove('admin__oculto');
    });

    $('btn-salir').addEventListener('click', async function () {
      await window.NeonArte.signOut();
      window.location.reload();
    });

    $('btn-nueva').addEventListener('click', function () { abrirFormulario(null); });
    $('btn-cancelar-form').addEventListener('click', function () { $('admin-formulario').classList.add('admin__oculto'); });
    $('btn-eliminar-form').addEventListener('click', function () { eliminarPieza($('pieza-id').value); });
    $('form-pieza').addEventListener('submit', guardarPieza);
    $('pieza-tipo').addEventListener('change', reconstruirPreciosTalla);
    $('pieza-tallas').addEventListener('change', reconstruirPreciosTalla);
    $('pieza-foto-nueva').addEventListener('change', function (evento) {
      fotoNueva = evento.target.files && evento.target.files[0] ? evento.target.files[0] : null;
      var vista = $('pieza-vista-previa');
      if (!fotoNueva) { vista.classList.add('admin__oculto'); return; }
      var lector = new FileReader();
      lector.onload = function (e) { vista.src = e.target.result; vista.classList.remove('admin__oculto'); };
      lector.readAsDataURL(fotoNueva);
    });
    $('form-ajustes').addEventListener('submit', async function (evento) {
      evento.preventDefault();
      var ok1 = await window.NeonArte.guardarAjuste('whatsapp', $('ajuste-whatsapp').value.trim());
      var ok2 = await window.NeonArte.guardarAjuste('precio_por_puntada_default', $('ajuste-tarifa').value);
      if (!ok1 || !ok2) { mostrarEstado('No se pudieron guardar los ajustes en Neon.', 'error'); return; }
      ajustes.whatsapp = $('ajuste-whatsapp').value.trim();
      ajustes.precio_por_puntada_default = Number($('ajuste-tarifa').value);
      mostrarEstado('Ajustes guardados.', 'ok');
    });

    // Si ya hay sesión guardada en esta pestaña, entrar directo.
    // (Va al final para que todos los botones ya tengan su listener.)
    if (window.NeonArte.sesionActual()) { entrarAlPanel(); }
  });
})();
