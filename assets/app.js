/* ===========================================================
   Pdflash · interfaz del taller
   =========================================================== */
(function () {
  'use strict';
  const G = window.Grapa;
  const E = G.estado;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  /** ¿La cuenta tiene esa función? Si no, lo explica. Sin cuentas, siempre sí. */
  const permitido = (f) => !G.cuentas || G.cuentas.permitido(f);

  /* ---------------- avisos y capa de carga ---------------- */
  /**
   * «accion» ({texto, fn}) pone un botón en el aviso, y entonces dura más.
   * Devuelve un mando para cambiarle el texto mientras se ve (lo usa la
   * carga de archivos para sumar en un solo aviso). El mismo aviso repetido
   * no se apila: se cuenta «×2» en el que ya está. Y nunca hay más de cuatro
   * a la vista: con diez archivos cargados de uno en uno, la pila tapaba media
   * pantalla. Con «opciones.fijo» no se va solo: se queda hasta que se pulsa
   * su botón o su ×.
   */
  const MAX_AVISOS = 4;
  G.aviso = function (texto, tipo, accion, opciones) {
    const fijo = !!(opciones && opciones.fijo);
    const caja = $('#avisos');
    const vivos = () => Array.from(caja.children).filter((x) => !x.classList.contains('saliendo'));
    const igual = !accion && vivos().find((x) => x.dataset.texto === texto && x.dataset.tipo === (tipo || '') && !x.querySelector('.aviso-accion'));
    if (igual) {
      igual._veces = (igual._veces || 1) + 1;
      igual.querySelector('.aviso-veces').textContent = '×' + igual._veces;
      igual._programar();
      return igual._mando;
    }
    const el = document.createElement('div');
    el.className = 'aviso ' + (tipo || '');
    el.dataset.texto = texto;
    el.dataset.tipo = tipo || '';
    const txt = document.createElement('span');
    txt.className = 'aviso-texto';
    txt.textContent = texto;
    const veces = document.createElement('b');
    veces.className = 'aviso-veces';
    el.append(txt, veces);
    const quitar = () => {
      if (el.classList.contains('saliendo')) return;
      el.classList.add('saliendo');
      clearTimeout(el._reloj);
      el.style.transition = 'opacity .3s';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 320);
    };
    if (accion && accion.texto && accion.fn) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-mini aviso-accion';
      b.textContent = accion.texto;
      b.addEventListener('click', () => { el.remove(); accion.fn(); });
      el.appendChild(b);
    }
    if (fijo) {
      el._fijo = true;
      el.classList.add('fijo');
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'aviso-cerrar';
      x.title = 'Cerrar';
      x.setAttribute('aria-label', 'Cerrar');
      x.textContent = '×';
      x.addEventListener('click', quitar);
      el.appendChild(x);
    }
    el._programar = () => {
      clearTimeout(el._reloj);
      if (fijo) return;
      el._reloj = setTimeout(quitar, accion ? 9000 : tipo === 'error' ? 5200 : 3200);
    };
    el._mando = {
      vivo: () => el.isConnected && !el.classList.contains('saliendo'),
      cambiar: (nuevo) => { txt.textContent = nuevo; el.dataset.texto = nuevo; el._programar(); },
    };
    caja.appendChild(el);
    el._programar();
    // los de más: se va el más viejo (los que llevan botón, los últimos)
    const lista = vivos();
    while (lista.length > MAX_AVISOS) {
      const viejo = lista.find((x) => !x.querySelector('.aviso-accion')) || lista.find((x) => !x._fijo) || lista[0];
      lista.splice(lista.indexOf(viejo), 1);
      viejo.classList.add('saliendo');
      viejo.remove();
    }
    return el._mando;
  };

  /**
   * Pregunta dentro de la propia página. No usamos confirm() del navegador
   * porque Chrome deja marcar "impedir que esta página cree más diálogos":
   * a partir de ahí confirm() devuelve siempre que no, y los botones que
   * dependían de él se quedaban muertos sin explicación.
   */
  /** Pide un texto con un cuadro propio (los del navegador se pueden suprimir). */
  G.pedirTexto = function (opciones) {
    const o = opciones || {};
    return new Promise((resolve) => {
      const modal = $('#modalTexto');
      const campo = $('#textoValor');
      const si = $('#textoSi');
      const no = $('#textoNo');
      $('#textoTitulo').textContent = o.titulo || 'Escribe un nombre';
      $('#textoMensaje').textContent = o.mensaje || '';
      campo.value = o.valor || '';
      campo.type = o.tipo || 'text';
      si.textContent = o.aceptar || 'Guardar';
      const cerrar = (valor) => {
        modal.hidden = true;
        campo.type = 'text';
        si.removeEventListener('click', alSi);
        no.removeEventListener('click', alNo);
        modal.removeEventListener('click', alFondo);
        document.removeEventListener('keydown', alTecla, true);
        resolve(valor);
      };
      const alSi = () => cerrar(campo.value.trim() || null);
      const alNo = () => cerrar(null);
      const alFondo = (ev) => { if (ev.target === modal) cerrar(null); };
      const alTecla = (ev) => {
        if (ev.key === 'Escape') { ev.stopPropagation(); cerrar(null); }
        if (ev.key === 'Enter') { ev.stopPropagation(); ev.preventDefault(); alSi(); }
      };
      si.addEventListener('click', alSi);
      no.addEventListener('click', alNo);
      modal.addEventListener('click', alFondo);
      document.addEventListener('keydown', alTecla, true);
      modal.hidden = false;
      campo.focus();
      campo.select();
    });
  };

  /**
   * Devuelve true (aceptar), false (cancelar) o, si se pidió una tercera
   * salida con «otro», 'otro'. Sirve para «Guardar y cerrar» / «Cerrar sin
   * guardar» / «Cancelar»: antes solo se podía perder lo hecho o volver atrás.
   */
  G.confirmar = function (opciones) {
    const o = opciones || {};
    return new Promise((resolve) => {
      const modal = $('#modalConfirmar');
      const si = $('#confirmarSi');
      const no = $('#confirmarNo');
      const otro = $('#confirmarOtro');
      $('#confirmarTitulo').textContent = o.titulo || '¿Continuar?';
      $('#confirmarMensaje').textContent = o.mensaje || '';
      si.textContent = o.aceptar || 'Continuar';
      si.className = 'btn ' + (o.peligro ? 'btn-primario btn-riesgo' : 'btn-primario');
      otro.hidden = !o.otro;
      otro.textContent = o.otro || '';
      otro.className = 'btn btn-suave' + (o.otroPeligro ? ' btn-peligro-suave' : '');

      const cerrar = (valor) => {
        modal.hidden = true;
        si.removeEventListener('click', alSi);
        no.removeEventListener('click', alNo);
        otro.removeEventListener('click', alOtro);
        modal.removeEventListener('click', alFondo);
        document.removeEventListener('keydown', alTecla, true);
        resolve(valor);
      };
      const alSi = () => cerrar(true);
      const alNo = () => cerrar(false);
      const alOtro = () => cerrar('otro');
      const alFondo = (ev) => { if (ev.target === modal) cerrar(false); };
      const alTecla = (ev) => {
        if (ev.key === 'Escape') { ev.stopPropagation(); cerrar(false); }
        else if (ev.key === 'Enter') {
          // Enter es el botón que tiene el foco: con «Cancelar» enfocado no puede aceptar
          ev.stopPropagation();
          ev.preventDefault();
          const f = document.activeElement;
          cerrar(f === otro ? 'otro' : f === no ? false : true);
        }
      };
      si.addEventListener('click', alSi);
      no.addEventListener('click', alNo);
      otro.addEventListener('click', alOtro);
      modal.addEventListener('click', alFondo);
      document.addEventListener('keydown', alTecla, true);
      modal.hidden = false;
      si.focus();
    });
  };

  let contadorCarga = 0;
  /**
   * Cambia el texto de la capa de espera sin tocar su contador. Avisar del
   * avance con G.cargando(true, …) lo subía una vez por hoja y la capa se
   * quedaba abierta al terminar.
   */
  G.progreso = function (texto) {
    const c = $('#cargandoTexto');
    if (c) c.textContent = texto;
  };

  G.cargando = function (activo, texto) {
    const capa = $('#cargando');
    const antes = contadorCarga;
    contadorCarga = Math.max(0, contadorCarga + (activo ? 1 : -1));
    if (texto) $('#cargandoTexto').textContent = texto;
    capa.hidden = contadorCarga === 0;
    if (capa.hidden) $('#cargandoCancelar').hidden = true;
    // un trabajo largo: que siga aunque la pestaña quede detrás de otra ventana
    if (!antes && contadorCarga) G.ocupado(true);
    if (antes && !contadorCarga) G.ocupado(false);
  };

  /* ---------- «Cancelar» en la capa de espera ----------
     Un trabajo que se queda parado dejaba la pantalla tapada y no quedaba
     más que recargar. Pasado un rato aparece «Cancelar»: suelta la pantalla
     y lo que estaba en marcha, si termina después, ya no hace nada.
     Devuelve con qué quitar el botón al terminar. */
  let alCancelar = null;
  let relojCancelar = null;
  G.ofrecerCancelar = function (fn, tras) {
    clearTimeout(relojCancelar);
    alCancelar = fn;
    relojCancelar = setTimeout(() => {
      if (alCancelar === fn && !$('#cargando').hidden) $('#cargandoCancelar').hidden = false;
    }, tras || 0);
    return () => {
      if (alCancelar !== fn) return;
      alCancelar = null;
      clearTimeout(relojCancelar);
      $('#cargandoCancelar').hidden = true;
    };
  };
  $('#cargandoCancelar').addEventListener('click', () => {
    const fn = alCancelar;
    alCancelar = null;
    $('#cargandoCancelar').hidden = true;
    if (fn) fn();
  });
  G.cancelarTras = 15000;   // antes, casi todo termina solo (las pruebas lo bajan)

  /* ---------------- tableros: el estado, antes que nada ---------------- */
  // Quince a la vez: con tres se quedaba corto para llevar en paralelo los
  // expedientes de una semana, y con diez también. Los PDF de origen se
  // comparten, así que un tablero más no duplica nada que ya esté abierto en
  // otro; lo que pesa lo vigila el aviso de memoria.
  const MAX_TABLEROS = 15;
  const tableros = [];          // los abiertos, en el orden de sus pestañas
  let tableroActivo = null;     // el que se está viendo
  let contadorTablero = 0;

  /* ---------------- historial (deshacer / rehacer) ---------------- */
  const historial = { atras: [], adelante: [] };

  function instantanea(paginas, seleccion, paquetes) {
    // Los paquetes van dentro: si no, al deshacer el borrado de uno volverían
    // sus hojas pero con el nombre perdido, rebautizado con el del archivo.
    // Sin argumentos es el tablero que se está viendo; con ellos, el de otro
    // (al enviarle hojas desde aquí hay que poder deshacerlo allí).
    return JSON.stringify({
      paginas: paginas || E.paginas,
      seleccion: Array.from(seleccion || E.seleccion),
      paquetes: Array.from((paquetes || E.paquetes).values()),
    });
  }
  function aplicarInstantanea(txt) {
    const d = JSON.parse(txt);
    E.paginas = d.paginas;
    if (d.paquetes) E.paquetes = new Map(d.paquetes.map((q) => [q.id, q]));
    E.seleccion = new Set(d.seleccion.filter((u) => d.paginas.some((p) => p.uid === u)));
    // Si al vaciarse el tablero se soltó el expediente guardado que se
    // editaba, al volver las hojas vuelve con ellas: si no, deshacer un
    // «borrar todo» dejaba el trabajo como nuevo y «Guardar» creaba otro.
    const t = tableroActivo;
    if (d.paginas.length && !expedienteAbierto && t && t.aparcado) {
      expedienteAbierto = t.aparcado.expediente;
      t.firmaGuardada = t.aparcado.firmaGuardada;
      t.guardadoEn = t.aparcado.guardadoEn;
      nombreManual = t.aparcado.nombreManual;
      t.aparcado = null;
    }
    pintar();
  }
  function marcar() {
    historial.atras.push(instantanea());
    if (historial.atras.length > 60) historial.atras.shift();
    historial.adelante.length = 0;
    actualizarBotonesHistorial();
  }
  function actualizarBotonesHistorial() {
    $('#btnDeshacer').disabled = !historial.atras.length;
    $('#btnRehacer').disabled = !historial.adelante.length;
  }
  function deshacer() {
    if (!historial.atras.length) return;
    historial.adelante.push(instantanea());
    aplicarInstantanea(historial.atras.pop());
    actualizarBotonesHistorial();
  }
  function rehacer() {
    if (!historial.adelante.length) return;
    historial.atras.push(instantanea());
    aplicarInstantanea(historial.adelante.pop());
    actualizarBotonesHistorial();
  }

  /* ---------------- consultas del estado ---------------- */
  const metaDe = (p) => {
    const f = E.fuentes.get(p.fuenteId);
    return f ? f.paginas[p.indice] : { w: 595, h: 842, giro: 0 };
  };
  const visDe = (p) => { const m = metaDe(p); return G.cajaVisible(m.w, m.h, p.giro); };
  /** Pone uno de los iconos del juego dentro de un elemento. */
  function icono(nombre, clase) {
    return `<svg class="${clase || 'ico'}" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${nombre}"/></svg>`;
  }
  G.icono = icono;

  const seleccionadas = () => E.paginas.filter((p) => E.seleccion.has(p.uid));
  const objetivo = () => (E.seleccion.size ? seleccionadas() : hojasVisibles());

  /* ---------------- paquetes ---------------- */
  // Un paquete es lo que entró de una vez: si una empresa manda su cotización
  // en tres archivos y se cargan juntos, esos tres son un paquete. Es solo una
  // forma de ver y trabajar: el PDF final sale exactamente igual.
  // Con un solo documento no hay nada que agrupar: se ven las hojas, como
  // siempre. La vista de paquetes se enciende sola en cuanto llega el segundo,
  // que es cuando empieza a estorbar tener todo suelto.
  let vista = 'hojas';             // 'paquetes' | 'hojas'
  let paqueteAbierto = null;       // id del paquete que se está mirando por dentro

  const COLORES_PAQUETE = ['#e0532f', '#2f7de0', '#2fa36b', '#a3652f', '#7d2fe0', '#c02f7d'];
  let contadorPaquete = 0;

  function nuevoPaquete(nombre) {
    const id = 'q' + (++contadorPaquete) + '-' + Date.now().toString(36);
    const paq = {
      id,
      nombre: G.nombreSeguro(nombre, 'Paquete ' + contadorPaquete),
      color: COLORES_PAQUETE[(contadorPaquete - 1) % COLORES_PAQUETE.length],
    };
    E.paquetes.set(id, paq);
    return paq;
  }

  /** Páginas de antes de los paquetes (o de un expediente viejo): una por archivo. */
  function asegurarPaquetes() {
    const porFuente = new Map();
    E.paginas.forEach((p) => {
      if (p.paqueteId && E.paquetes.has(p.paqueteId)) return;
      if (!porFuente.has(p.fuenteId)) {
        const f = E.fuentes.get(p.fuenteId);
        porFuente.set(p.fuenteId, nuevoPaquete(f ? f.nombre : 'Documento'));
      }
      p.paqueteId = porFuente.get(p.fuenteId).id;
    });
  }

  /**
   * Mantiene juntas las hojas de un mismo paquete y en el orden en que aparece
   * cada paquete. Sin esto, mover una hoja al otro extremo dejaría el paquete
   * partido en dos trozos por el expediente.
   */
  function normalizarPaquetes() {
    const orden = [];
    const grupos = new Map();
    E.paginas.forEach((p) => {
      if (!grupos.has(p.paqueteId)) { grupos.set(p.paqueteId, []); orden.push(p.paqueteId); }
      grupos.get(p.paqueteId).push(p);
    });
    let plano = [];
    orden.forEach((id) => { plano = plano.concat(grupos.get(id)); });
    E.paginas = plano;
    // se olvidan los paquetes que ya no tienen ninguna hoja
    Array.from(E.paquetes.keys()).forEach((id) => { if (!grupos.has(id)) E.paquetes.delete(id); });
    if (paqueteAbierto && !grupos.has(paqueteAbierto)) paqueteAbierto = null;
  }

  /** [{paquete, paginas}] en el orden en que están en el expediente. */
  function paquetesEnOrden() {
    const orden = [];
    const grupos = new Map();
    E.paginas.forEach((p) => {
      if (!grupos.has(p.paqueteId)) { grupos.set(p.paqueteId, []); orden.push(p.paqueteId); }
      grupos.get(p.paqueteId).push(p);
    });
    return orden.map((id) => ({ paquete: E.paquetes.get(id), paginas: grupos.get(id) }))
      .filter((g) => g.paquete);
  }

  /** Lo que se ve ahora mismo: todo el expediente, o solo el paquete abierto. */
  function hojasVisibles() {
    return paqueteAbierto ? E.paginas.filter((p) => p.paqueteId === paqueteAbierto) : E.paginas;
  }

  /**
   * Al soltar hojas en otro sitio del expediente, pasan a ser del paquete de
   * su nuevo vecino: es lo que uno espera al meter una hoja dentro de otra
   * cotización, y evita dejar el paquete partido.
   */
  function adoptarPaquete(movidas) {
    if (!movidas.length) return;
    // Con un paquete abierto, lo que se mueve se queda en él: si adoptara el
    // paquete del vecino, desaparecería de lo que se está mirando.
    if (paqueteAbierto) {
      movidas.forEach((p) => { p.paqueteId = paqueteAbierto; });
      return;
    }
    const desde = E.paginas.indexOf(movidas[0]);
    if (desde < 0) return;
    const antes = E.paginas[desde - 1];
    const despues = E.paginas[desde + movidas.length];
    const destino = (antes && antes.paqueteId) || (despues && despues.paqueteId);
    if (destino) movidas.forEach((p) => { p.paqueteId = destino; });
  }

  /* ---------------- numeración de folios ---------------- */
  /**
   * Reparte los folios entre las páginas que llevan sello de foliación.
   * En el sentido de expediente la última página es el folio inicial y se
   * cuenta hacia arriba: así, adjuntar documentos encima no obliga a
   * renumerar lo que ya estaba foliado.
   */
  let folios = new Map();
  let totalFolios = 0;

  function recalcularFolios() {
    folios = new Map();
    const conFolio = E.paginas.filter((p) => p.sellos.some((s) => s.rol === 'folio'));
    totalFolios = conFolio.length;
    conFolio.forEach((p, k) => {
      const s = p.sellos.find((x) => x.rol === 'folio');
      const inicio = s.inicio == null ? 1 : s.inicio;
      folios.set(p.uid, s.invertido ? inicio + (totalFolios - 1 - k) : inicio + k);
    });
  }

  /* ---------------- pintado ---------------- */
  /**
   * Ancho real de una hoja en pantalla. Se mide del DOM y no de la variable
   * CSS porque la rejilla usa 1fr: la columna se estira más allá del mínimo
   * y, si nos guiábamos por el mínimo, la miniatura salía corta de detalle.
   */
  const anchoTarjeta = () => {
    const marco = document.querySelector('.pag-marco');
    const real = marco ? marco.getBoundingClientRect().width : 0;
    return Math.round(real
      || parseInt(getComputedStyle(document.documentElement).getPropertyValue('--ancho-pag'))
      || 180);
  };

  // El nivel se calcula una vez por pintada, no por tarjeta: medir el DOM
  // dentro del bucle obligaba al navegador a recalcular la maqueta 80 veces.
  let nivelActual = 0;
  const refrescarNivel = () => (nivelActual = G.nivelPara(anchoTarjeta()));
  const nivelVigente = () => nivelActual || refrescarNivel();

  /** ¿Sigue haciendo falta la miniatura de esta tarjeta? 'ya' si se ve,
   *  true si está cerca (se va a ver al bajar un poco), false si no. */
  const vigenciaDe = (el) => () => {
    if (!el.isConnected) return false;
    const c = el.getBoundingClientRect(), H = window.innerHeight;
    if (c.bottom >= 0 && c.top <= H) return 'ya';
    return c.bottom >= -500 && c.top <= H + 500;
  };

  const observador = new IntersectionObserver((entradas) => {
    entradas.forEach((en) => {
      if (!en.isIntersecting) return;
      observador.unobserve(en.target);
      const uid = en.target.dataset.uid;
      const pagina = E.paginas.find((p) => p.uid === uid);
      if (!pagina) return;
      // Primero la versión ligera, para que la hoja aparezca cuanto antes;
      // afinarVisibles() la vuelve a pedir con el detalle que pida el zoom.
      G.miniatura(pagina, G.NIVELES_MINI[0], vigenciaDe(en.target)).then((url) => {
        const img = en.target.querySelector('.mini');
        if (img && !img.src.startsWith('data:')) { img.src = url; img.style.display = 'block'; }
        const hueco = en.target.querySelector('.pag-cargando');
        if (hueco) hueco.remove();
        afinarVisibles();
      }).catch((e) => {
        // se pasó de largo: cuando vuelva a verse, se pide otra vez
        if (e && e.message === G.MINI_FUERA && en.target.isConnected) observador.observe(en.target);
      });
    });
  }, { rootMargin: '400px 0px' });

  /**
   * Con la pestaña escondida (otra ventana u otro programa delante) el
   * navegador deja de avisar qué hojas se ven, y las miniaturas se quedaban
   * girando hasta volver. Escondida, se dibujan igual las de la zona que se
   * estaba mirando y algo más abajo: al volver ya están.
   */
  function adelantarMiniaturas() {
    if (!document.hidden) return;
    const alto = window.innerHeight;
    $$('#rejilla .pag').forEach((el) => {
      if (!el.querySelector('.pag-cargando')) return;          // ya tiene su imagen
      const c = el.getBoundingClientRect();
      if (c.bottom < -600 || c.top > alto + 2000) return;      // lejos de lo que se veía
      const pagina = E.paginas.find((p) => p.uid === el.dataset.uid);
      if (!pagina) return;
      observador.unobserve(el);
      G.miniatura(pagina, G.NIVELES_MINI[0], () => (el.isConnected ? 'ya' : false)).then((url) => {
        const img = el.querySelector('.mini');
        if (img && !img.src.startsWith('data:')) { img.src = url; img.style.display = 'block'; }
        const hueco = el.querySelector('.pag-cargando');
        if (hueco) hueco.remove();
      }).catch(() => { if (el.isConnected) observador.observe(el); });
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) adelantarMiniaturas();
    else afinarVisibles();   // al volver, con el detalle que pida el zoom
  });

  function nodoSellos(pagina, anchoPx) {
    const capa = document.createElement('div');
    capa.className = 'pag-sellos';
    const vis = visDe(pagina);
    const k = anchoPx / vis.w;
    // lo corregido va debajo: una firma puesta encima de un texto cambiado se tiene que ver
    const textos = nodoTextos(pagina, vis);
    if (textos) capa.appendChild(textos);
    pagina.sellos.forEach((s) => {
      if (s.rol === 'texto') return;
      if (s.rol === 'firma') {
        const firma = G.firmaPorId(s.firmaId);
        if (!firma) return;
        const img = document.createElement('img');
        img.className = 'sello-mini';
        img.draggable = false;
        img.src = firma.dataUrl;
        img.style.left = s.fx * 100 + '%';
        img.style.top = s.fy * 100 + '%';
        img.style.width = s.fw * 100 + '%';
        img.style.aspectRatio = firma.ancho + ' / ' + firma.alto * estiraDe(s);
        img.style.objectFit = 'fill';
        img.style.opacity = s.opacidad == null ? 1 : s.opacidad;
        if (s.giro) { img.style.transformOrigin = '0 100%'; img.style.transform = `rotate(${-s.giro}deg)`; }
        capa.appendChild(img);
      } else {
        const texto = s.rol === 'folio'
          ? String(s.plantilla || '{n}')
              .replace(/\{n\}/g, String(folios.get(pagina.uid) != null ? folios.get(pagina.uid) : ''))
              .replace(/\{t\}/g, String(totalFolios))
          : String(s.texto || '');
        const sp = document.createElement('span');
        sp.className = 'sello-texto';
        sp.textContent = texto;
        const margen = G.mm(s.margen == null ? 12 : s.margen);
        const pt = G.puntoPorCodigo(s.pos || 'ad', vis, margen);
        sp.style.left = (pt.x / vis.w) * 100 + '%';
        sp.style.top = (pt.y / vis.h) * 100 + '%';
        sp.style.fontSize = Math.max(4, (s.tam || 11) * k) + 'px';
        sp.style.color = s.color || '#111';
        sp.style.opacity = s.opacidad == null ? 1 : s.opacidad;
        sp.style.lineHeight = '1';
        const tx = pt.alineaH === 'c' ? '-50%' : pt.alineaH === 'd' ? '-100%' : '0';
        const ty = pt.alineaV === 'c' ? '-50%' : pt.alineaV === 'b' ? '-100%' : '0';
        sp.style.transform = `translate(${tx}, ${ty})` + (s.giro ? ` rotate(${-s.giro}deg)` : '');
        capa.appendChild(sp);
      }
    });
    return capa;
  }

  /** Vuelve a pedir las miniaturas visibles con el detalle que pide el zoom. */
  let relojNitidez = null;
  function afinarVisibles() {
    clearTimeout(relojNitidez);
    relojNitidez = setTimeout(() => {
      const nivel = refrescarNivel();
      const alto = window.innerHeight;
      $$('.pag').forEach((el) => {
        const caja = el.getBoundingClientRect();
        if (caja.bottom < -600 || caja.top > alto + 600) return;   // fuera de vista
        const pagina = E.paginas.find((p) => p.uid === el.dataset.uid);
        const img = el.querySelector('.mini');
        if (!pagina || !img) return;
        G.miniatura(pagina, nivel, vigenciaDe(el)).then((url) => {
          if (url && img.src !== url) { img.src = url; img.style.display = 'block'; }
          const hueco = el.querySelector('.pag-cargando');
          if (hueco) hueco.remove();
        }).catch(() => {});
      });
    }, 250);
  }

  /** Barra de arriba: dice en qué paquete estás y cómo salir. */
  function pintarBarraPaquete() {
    const btnVista = $('#btnVista');
    const btnVolver = $('#btnVolverPaquetes');
    if (!btnVista || !btnVolver) return;
    const hay = E.paginas.length > 0;
    btnVista.hidden = true;     // el selector de vista de arriba ocupa su lugar
    btnVista.innerHTML = vista === 'paquetes'
      ? icono('hojas') + ' Ver todas las hojas'
      : icono('paquete') + ' Ver por paquetes';
    if (paqueteAbierto) {
      const paq = E.paquetes.get(paqueteAbierto);
      btnVolver.hidden = false;
      btnVolver.innerHTML = icono('volver') + ' Paquetes · ' + G.escapaHtml(paq ? paq.nombre : '');
    } else {
      btnVolver.hidden = true;
    }
  }

  /** Tarjeta de un paquete: portada, nombre y lo que trae dentro. */
  function tarjetaPaquete(grupo) {
    const { paquete, paginas } = grupo;
    const portada = paginas[0];
    const vis = visDe(portada);

    const el = document.createElement('div');
    el.className = 'pag paquete';
    el.dataset.uid = portada.uid;           // el observador dibuja la portada
    el.dataset.paquete = paquete.id;
    el.draggable = true;

    const marco = document.createElement('div');
    marco.className = 'pag-marco';
    marco.style.aspectRatio = vis.w + ' / ' + vis.h;
    const hueco = document.createElement('div');
    hueco.className = 'pag-cargando';
    marco.appendChild(hueco);
    const img = document.createElement('img');
    img.className = 'mini';
    img.draggable = false;
    img.alt = paquete.nombre;
    img.style.cssText = 'display:none;width:100%;height:auto';
    const previa = G.miniaturaCacheada(portada, nivelVigente());
    if (previa) { img.src = previa; img.style.display = 'block'; hueco.remove(); }
    marco.appendChild(img);
    const cinta = document.createElement('div');
    cinta.className = 'pag-cinta';
    cinta.style.background = paquete.color;
    marco.appendChild(cinta);
    const cuenta = document.createElement('span');
    cuenta.className = 'paquete-cuenta';
    cuenta.textContent = paginas.length + (paginas.length === 1 ? ' hoja' : ' hojas');
    marco.appendChild(cuenta);
    const enPaquete = nodoHallazgosPaquete(paginas);
    if (enPaquete) { marco.appendChild(enPaquete); el.classList.add('hallada'); }
    el.appendChild(marco);

    const pie = document.createElement('div');
    pie.className = 'paquete-pie';
    const nom = document.createElement('strong');
    nom.className = 'paquete-nombre';
    nom.textContent = paquete.nombre;
    nom.title = 'Doble clic para cambiarle el nombre';
    nom.addEventListener('dblclick', () => renombrarPaquete(paquete.id));
    const archivos = new Set(paginas.map((p) => p.fuenteId)).size;
    const meta = document.createElement('span');
    meta.className = 'paquete-meta';
    meta.textContent = archivos === 1 ? '1 archivo' : archivos + ' archivos';
    pie.append(nom, meta);
    el.appendChild(pie);

    const acciones = document.createElement('div');
    acciones.className = 'paquete-acciones';
    [
      ['Ver', 'Abrir este paquete y trabajar sus hojas', () => abrirPaquete(paquete.id)],
      [icono('editar'), 'Cambiar el nombre', () => renombrarPaquete(paquete.id)],
      [icono('mas'), 'Añadir más archivos a este paquete', () => anadirAPaquete(paquete.id)],
      [icono('imprimir'), 'Imprimir el paquete entero', () => imprimirHojas(paginas, `«${paquete.nombre}»`)],
      [icono('cerrar'), 'Quitar el paquete entero del taller', async () => {
        const sigue = await G.confirmar({
          titulo: 'Quitar el paquete',
          mensaje: `Se quitan del taller las ${paginas.length} hoja(s) de «${paquete.nombre}».`,
          aceptar: 'Quitar', peligro: true,
        });
        if (!sigue) return;
        marcar();
        eliminar(paginas);
      }],
    ].forEach(([txt, tit, fn]) => {
      const b = document.createElement('button');
      b.className = 'btn btn-mini' + (txt === 'Ver' ? ' btn-primario' : '');
      b.innerHTML = txt;
      b.title = tit;
      if (!b.textContent.trim()) b.setAttribute('aria-label', tit);
      b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
      acciones.appendChild(b);
    });
    el.appendChild(acciones);

    el.addEventListener('dblclick', (ev) => {
      if (ev.target.closest('.paquete-nombre, .paquete-acciones')) return;
      abrirPaquete(paquete.id);
    });
    observador.observe(el);
    return el;
  }

  function abrirPaquete(id) {
    paqueteAbierto = id;
    vista = 'paquetes';
    E.seleccion.clear();
    pintar();
    $('#lienzo').scrollTop = 0;
  }

  function cerrarPaquete() {
    paqueteAbierto = null;
    E.seleccion.clear();
    pintar();
  }

  async function renombrarPaquete(id) {
    const paq = E.paquetes.get(id);
    if (!paq) return;
    const nombre = await G.pedirTexto({
      titulo: 'Nombre del paquete',
      mensaje: 'Ponle el nombre de la empresa o del documento, para reconocerlo de un vistazo.',
      valor: paq.nombre,
    });
    if (nombre == null) return;
    marcar();
    paq.nombre = G.nombreSeguro(nombre, paq.nombre);
    pintar();
  }

  let cargaReciente = null;   // el aviso de la última carga, para sumarle las siguientes

  /** Lo que «Ubicar formatos» encontró en cada hoja (uid → 1, 5 o 'cot'). */
  const formatosHallados = new Map();

  /** Carga archivos directamente dentro de un paquete que ya existe. */
  function anadirAPaquete(id) {
    const entrada = $('#entradaArchivos');
    destinoCarga = id;
    entrada.click();
  }

  /**
   * La cabecera de un documento en la vista de hojas: su color, su nombre,
   * cuántas hojas trae y en qué posiciones, lo que encontró «Ubicar
   * formatos» en él y sus botones. Plegarlo deja solo la cabecera.
   */
  function cabeceraDePaquete(grupo, plegado) {
    const { paquete, paginas } = grupo;
    const desde = E.paginas.indexOf(paginas[0]) + 1;
    const hasta = desde + paginas.length - 1;
    const el = document.createElement('div');
    el.className = 'grupo-cab' + (plegado ? ' plegado' : '');
    el.dataset.paquete = paquete.id;
    el.style.setProperty('--color-paquete', paquete.color);

    const plegar = document.createElement('button');
    plegar.type = 'button';
    plegar.className = 'grupo-plegar';
    plegar.innerHTML = icono(plegado ? 'fin' : 'abajo');
    plegar.title = plegado ? 'Desplegar sus hojas' : 'Plegar: dejar solo la cabecera';
    plegar.setAttribute('aria-expanded', String(!plegado));
    plegar.setAttribute('aria-label', (plegado ? 'Desplegar ' : 'Plegar ') + paquete.nombre);
    const alternar = () => {
      const s = tableroActivo.plegados;
      if (s.has(paquete.id)) s.delete(paquete.id); else s.add(paquete.id);
      pintar();
    };
    plegar.addEventListener('click', alternar);

    const nom = document.createElement('b');
    nom.className = 'grupo-nombre';
    nom.textContent = paquete.nombre;
    nom.title = 'Doble clic para cambiarle el nombre';
    nom.addEventListener('dblclick', () => renombrarPaquete(paquete.id));

    const meta = document.createElement('span');
    meta.className = 'grupo-meta';
    meta.textContent = paginas.length === 1 ? `1 hoja · hoja ${desde}` : `${paginas.length} hojas · hojas ${desde}–${hasta}`;

    const partes = [plegar, nom, meta];
    // lo que «Ubicar formatos» marcó en este documento
    const tipos = new Set(paginas.map((p) => formatosHallados.get(p.uid)).filter(Boolean));
    [[1, 'Formato 1'], [5, 'Formato 5'], ['cot', 'Cotización']].forEach(([k, t]) => {
      if (!tipos.has(k)) return;
      const chip = document.createElement('span');
      chip.className = 'grupo-chip';
      chip.textContent = t;
      partes.push(chip);
    });
    const marcadas = paginas.filter((p) => E.seleccion.has(p.uid)).length;
    if (marcadas) {
      const chip = document.createElement('span');
      chip.className = 'grupo-chip marcadas';
      chip.textContent = marcadas === paginas.length ? 'todas marcadas' : `${marcadas} marcada${marcadas === 1 ? '' : 's'}`;
      partes.push(chip);
    }

    const acciones = document.createElement('div');
    acciones.className = 'grupo-acciones';
    const todas = marcadas === paginas.length;
    [
      [todas ? 'Desmarcar' : 'Marcar todo', todas ? 'Quitar la marca a sus hojas' : 'Marcar todas sus hojas', () => {
        paginas.forEach((p) => { if (todas) E.seleccion.delete(p.uid); else E.seleccion.add(p.uid); });
        pintar();
      }],
      [icono('editar'), 'Cambiar el nombre', () => renombrarPaquete(paquete.id)],
      [icono('mas'), 'Añadir más archivos a este documento', () => anadirAPaquete(paquete.id)],
      [icono('imprimir'), 'Imprimir este documento', () => imprimirHojas(paginas, `«${paquete.nombre}»`)],
      [icono('lupa'), 'Ver sus hojas en grande', () => abrirLector(paginas[0])],
    ].forEach(([txt, tit, fn]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-mini';
      b.innerHTML = txt;
      b.title = tit;
      if (!b.textContent.trim()) b.setAttribute('aria-label', tit);
      b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
      acciones.appendChild(b);
    });
    el.append(...partes, acciones);
    el.addEventListener('dblclick', (ev) => {
      if (ev.target.closest('.grupo-acciones, .grupo-nombre, .grupo-plegar')) return;
      alternar();
    });
    return el;
  }

  function tarjeta(pagina, indice, enPaquete) {
    const fuente = E.fuentes.get(pagina.fuenteId);
    const vis = visDe(pagina);
    const anchoPx = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--ancho-pag')) || 180;

    const el = document.createElement('div');
    el.className = 'pag' + (E.seleccion.has(pagina.uid) ? ' sel' : '');
    el.dataset.uid = pagina.uid;
    el.draggable = true;

    const marco = document.createElement('div');
    marco.className = 'pag-marco';
    marco.style.aspectRatio = vis.w + ' / ' + vis.h;

    // Casilla para marcar hojas sin teclado: suma o quita esta sola, sin tocar
    // las demás. Antes había que saberse Ctrl+clic.
    const casilla = document.createElement('button');
    casilla.className = 'pag-check';
    casilla.type = 'button';
    casilla.title = 'Marcar o desmarcar esta hoja';
    casilla.setAttribute('aria-label', 'Marcar esta hoja');
    // Marcar es cosa de la casilla y de nadie más. Conserva Shift+clic para
    // marcar un rango entero desde la última que se tocó.
    casilla.addEventListener('click', (ev) => {
      ev.stopPropagation();
      clicPagina(ev, pagina, indice);
    });
    casilla.addEventListener('dblclick', (ev) => ev.stopPropagation());
    marco.appendChild(casilla);

    const hueco = document.createElement('div');
    hueco.className = 'pag-cargando';
    marco.appendChild(hueco);

    const img = document.createElement('img');
    img.className = 'mini';
    // Una imagen es arrastrable por su cuenta: si no se apaga, al agarrar la
    // miniatura el navegador arrastra LA IMAGEN (y le adjunta un JPEG), no la
    // hoja, y ese archivo acaba entrando como una página nueva.
    img.draggable = false;
    img.alt = 'Página ' + (indice + 1);
    img.style.cssText = 'display:none;width:100%;height:auto';
    // si ya se dibujó antes, se muestra al instante y luego se afina
    const previa = G.miniaturaCacheada(pagina, nivelVigente());
    if (previa) {
      img.src = previa;
      img.style.display = 'block';
      hueco.remove();
    }
    marco.appendChild(img);

    const cinta = document.createElement('div');
    cinta.className = 'pag-cinta';
    cinta.style.background = fuente ? fuente.color : '#999';
    marco.appendChild(cinta);

    marco.appendChild(nodoSellos(pagina, anchoPx));
    const capaHallazgos = nodoHallazgos(pagina);
    if (capaHallazgos) { marco.appendChild(capaHallazgos); el.classList.add('hallada'); }

    const avisoRevision = nodoRevision(pagina);
    if (avisoRevision) marco.appendChild(avisoRevision);

    // Marcas de lo que la hoja ya lleva: firmada, y con qué folio
    if (pagina.sellos.some((x) => x.rol === 'firma')) {
      const f = document.createElement('span');
      f.className = 'pag-marca-firma';
      f.title = 'Lleva firma o sello';
      f.innerHTML = icono('firma');
      marco.appendChild(f);
    }
    // su lugar dentro del documento: «2/3»
    if (enPaquete) {
      const d = document.createElement('span');
      d.className = 'pag-dentro';
      d.textContent = enPaquete.k + '/' + enPaquete.n;
      d.title = `Hoja ${enPaquete.k} de ${enPaquete.n} de este documento`;
      marco.appendChild(d);
    }
    const folioDe = folios.get(pagina.uid);
    if (folioDe != null) {
      const f = document.createElement('span');
      f.className = 'pag-folio';
      f.textContent = 'F. ' + folioDe;
      f.title = 'Folio ' + folioDe;
      marco.appendChild(f);
    }

    const acciones = document.createElement('div');
    acciones.className = 'pag-acciones';
    [
      [icono('girar-izq'), 'Girar a la izquierda', () => { marcar(); pagina.giro = G.norm(pagina.giro - 90); pintar(); }],
      [icono('girar-der'), 'Girar a la derecha', () => { marcar(); pagina.giro = G.norm(pagina.giro + 90); pintar(); }],
      // se pasa la página misma: cualquier posición que se calcule aquí puede
      // no corresponder con la lista que el lector acabe recorriendo
      [icono('lupa'), 'Ver esta hoja en grande', () => abrirLector(pagina)],
      [icono('firma'), 'Colocar firma o sello', () => abrirFirmar(pagina)],
      [icono('texto'), 'Corregir el texto de esta hoja', () => editarTextoAqui(pagina)],
      [icono('guardar'), 'Descargar solo esta hoja', () => descargarHoja(pagina)],
      [icono('imprimir'), 'Imprimir esta hoja', () => imprimirHojas([pagina], 'la hoja ' + (E.paginas.indexOf(pagina) + 1))],
      [icono('duplicar'), 'Duplicar', () => { marcar(); duplicar([pagina]); }],
      [icono('borrar'), 'Eliminar', () => { marcar(); eliminar([pagina]); }, 'peligro'],
    ].forEach(([txt, titulo, fn, clase]) => {
      const b = document.createElement('button');
      b.innerHTML = txt;
      b.title = titulo;
      // Solo si no hay texto visible: un aria-label sobre un botón que ya se
      // lee lo renombra, y entonces lo que se ve y lo que se anuncia difieren.
      if (!b.textContent.trim()) b.setAttribute('aria-label', titulo);
      if (clase) b.className = clase;
      b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
      acciones.appendChild(b);
    });
    marco.appendChild(acciones);

    el.appendChild(marco);

    // El pie: su sitio en el expediente y a qué paquete pertenece. El tamaño y
    // el archivo de origen quedan en el texto que sale al apuntarlo.
    const etiqueta = document.createElement('div');
    etiqueta.className = 'pag-etiqueta';
    const numero = document.createElement('b');
    numero.textContent = indice + 1;
    const paq = E.paquetes.get(pagina.paqueteId);
    const quien = document.createElement('span');
    quien.textContent = fuente ? fuente.nombre : '';
    etiqueta.append(numero, quien);
    etiqueta.title = (paq ? 'Paquete «' + paq.nombre + '» · ' : '')
      + (fuente ? fuente.nombreCompleto + ' · página original ' + (pagina.indice + 1) + ' · ' : '')
      + `${Math.round(vis.w * 0.3528)}×${Math.round(vis.h * 0.3528)} mm`;
    el.appendChild(etiqueta);

    // tijera de corte (no aparece en la última página)
    if (indice < E.paginas.length - 1) {
      const corte = document.createElement('div');
      corte.className = 'corte' + (pagina.corte ? ' activo' : '');
      const b = document.createElement('button');
      b.innerHTML = icono('dividir');
      b.title = pagina.corte ? 'Quitar la marca de corte' : 'Cortar después de esta página';
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        marcar();
        pagina.corte = !pagina.corte;
        pintar();
      });
      corte.appendChild(b);
      el.appendChild(corte);
    }

    // Doble clic = verla en grande. El clic suelto sobre la hoja no hace nada:
    // marcar pasó a ser solo de la casilla, para no desmarcar sin querer.
    el.addEventListener('dblclick', (ev) => {
      if (ev.target.closest('.pag-acciones, .pag-check, .corte')) return;
      abrirLector(pagina);
    });
    observador.observe(el);
    return el;
  }

  /**
   * Cambiar la selección no altera el contenido de las hojas, así que basta
   * con mover las clases: reconstruir toda la rejilla en cada clic hacía
   * parpadear las miniaturas y costaba cada vez más con expedientes largos.
   */
  /** Sobre qué van a actuar los botones. Sin nada marcado actúan sobre TODO,
   *  y eso conviene que se vea, no que se descubra después de girar 80 hojas. */
  function textoAlcance(enPaquetes) {
    if (enPaquetes) {
      return E.paginas.length
        ? { txt: 'arrastra un paquete para cambiarlo de orden · «Ver» para entrar', alerta: false }
        : { txt: 'sin documentos', alerta: false };
    }
    if (!E.paginas.length) return { txt: 'sin documentos', alerta: false };
    const n = E.seleccion.size;
    if (n) return { txt: n === 1 ? '1 hoja marcada' : n + ' hojas marcadas', alerta: false };
    const cuantas = hojasVisibles().length;
    return { txt: `sin marcar · las acciones van a las ${cuantas}`, alerta: true };
  }

  function pintarAlcance(enPaquetes) {
    pintarEnviar();
    const el = $('#infoSeleccion');
    const a = textoAlcance(enPaquetes);
    el.textContent = a.txt;
    el.classList.toggle('alcance-todo', a.alerta);
    pintarBarraSeleccion(enPaquetes);
  }

  /** La barra flotante: cuántas hojas marcadas, o «Todas» si no hay ninguna. */
  function pintarBarraSeleccion(enPaquetes) {
    const barra = $('#barraSeleccion');
    if (!barra) return;
    barra.hidden = !E.paginas.length || !!enPaquetes;
    const n = E.seleccion.size;
    $('#bsNumero').textContent = n ? n : 'Todas';
    $('#bsTexto').textContent = n ? (n === 1 ? 'hoja' : 'hojas') : '';
    $('#bsCuenta').classList.toggle('todas', !n);
    $('#bsCuenta').title = n
      ? (n === 1 ? '1 hoja marcada' : n + ' hojas marcadas')
      : `Sin marcar: las acciones van a las ${hojasVisibles().length} hojas`;
  }

  function refrescarSeleccion() {
    $$('.pag').forEach((el) => el.classList.toggle('sel', E.seleccion.has(el.dataset.uid)));
    // las cabeceras dicen cuántas hojas suyas están marcadas
    $$('#rejilla .grupo-cab').forEach((cab) => {
      const g = paquetesEnOrden().find((x) => x.paquete.id === cab.dataset.paquete);
      if (g) cab.replaceWith(cabeceraDePaquete(g, cab.classList.contains('plegado')));
    });
    pintarAlcance(vista === 'paquetes' && !paqueteAbierto);
  }

  function pintar() {
    asegurarPaquetes();
    normalizarPaquetes();
    recalcularFolios();
    recalcularBusqueda();
    const rejilla = $('#rejilla');
    rejilla.innerHTML = '';
    rejilla.classList.toggle('con-hallazgos', hojasConHallazgos().size > 0);
    const enPaquetes = vista === 'paquetes' && !paqueteAbierto;
    rejilla.classList.toggle('rejilla-paquetes', enPaquetes);
    if (enPaquetes) {
      paquetesEnOrden().forEach((g) => rejilla.appendChild(tarjetaPaquete(g)));
    } else {
      // el número que lleva la hoja es su sitio en el expediente entero, no
      // dentro del paquete: si no, dentro de una cotización todo empieza en 1
      const grupos = paqueteAbierto ? [] : paquetesEnOrden();
      if (grupos.length > 1) {
        // Con varios documentos, cada uno empieza con su cabecera: se ve dónde
        // empieza y acaba cada cotización sin tener que pasar a «Paquetes».
        const plegados = tableroActivo.plegados || (tableroActivo.plegados = new Set());
        grupos.forEach((g) => {
          const plegado = plegados.has(g.paquete.id);
          rejilla.appendChild(cabeceraDePaquete(g, plegado));
          if (!plegado) {
            g.paginas.forEach((p, k) => rejilla.appendChild(tarjeta(p, E.paginas.indexOf(p), { k: k + 1, n: g.paginas.length })));
          }
        });
      } else {
        hojasVisibles().forEach((p) => rejilla.appendChild(tarjeta(p, E.paginas.indexOf(p))));
      }
    }
    $('#vacio').hidden = E.paginas.length > 0;
    pintarBarraPaquete();
    // escondida, nadie avisa de qué hojas se ven: se adelantan las miniaturas
    if (document.hidden) queueMicrotask(adelantarMiniaturas);

    const grupos = paquetesEnOrden();
    const visibles = hojasVisibles().length;
    $('#infoPaginas').textContent = enPaquetes
      ? `${grupos.length} paquete(s) · ${E.paginas.length} páginas`
      : (paqueteAbierto
        ? `${visibles} de ${E.paginas.length} páginas`
        : (E.paginas.length === 1 ? '1 página' : E.paginas.length + ' páginas'));
    pintarAlcance(enPaquetes);
    // En la vista de paquetes no se enseñan herramientas de hoja suelta:
    // actuarían sobre una selección que no se está viendo.
    $('.taller-herramientas').classList.toggle('solo-paquetes', enPaquetes);
    $('.taller-herramientas').classList.toggle('sin-hojas', !E.paginas.length);
    pintarTamano();
    pintarSegVista();

    pintarDocs();
    pintarEstadoExpediente();
    pintarFirmas();
    actualizarBotonesHistorial();
    // Taller vacío es empezar de nuevo, se haya llegado ahí por el botón
    // Nuevo o borrando las hojas: el nombre escrito para el documento
    // anterior no lo puede heredar el siguiente.
    if (!E.paginas.length) {
      // se aparta por si un Ctrl+Z devuelve las hojas (ver aplicarInstantanea)
      if (expedienteAbierto && tableroActivo) {
        tableroActivo.aparcado = { expediente: expedienteAbierto, firmaGuardada: tableroActivo.firmaGuardada,
          guardadoEn: tableroActivo.guardadoEn, nombreManual };
      }
      expedienteAbierto = null;
      nombreManual = false;
      if ($('#guardarNombre').value) $('#guardarNombre').value = '';
    }
    actualizarEstadoGuardado();
    sincronizarNombreSalida();
    afinarVisibles();
    programarAutoguardado();
    programarPestanas();
    seguirBusquedaTrasPintar();
    pintarRevision();
    pintarPesos();
    seguirLectorTrasPintar();
    pintarDividir();
  }
  G.pintar = pintar;
  /** Para la guía: abre archivos como si se hubieran soltado. */
  G.anadirArchivos = (files) => anadir(files);
  G.irASeccion = (s) => irASeccion(s);

  /** «A4» si todas las hojas son A4; si no, el tamaño o «Tamaños mixtos». */
  function pintarTamano() {
    const el = $('#infoTamano');
    if (!el) return;
    if (!E.paginas.length) { el.textContent = ''; return; }
    const medidas = new Set(E.paginas.map((p) => {
      const v = visDe(p);
      const a = Math.round(v.w * 0.3528), b = Math.round(v.h * 0.3528);
      return a + '×' + b;
    }));
    if (medidas.size > 1) { el.textContent = 'Tamaños mixtos'; return; }
    const [m] = medidas;
    el.textContent = (m === '210×297' || m === '297×210') ? 'A4' : m + ' mm';
  }

  /** Hojas · Paquetes · En grande: la vista que está encendida. */
  function irAVista(v) {
    if (!E.paginas.length) return;
    if (paqueteAbierto) { if (v === 'paquetes') cerrarPaquete(); return; }
    if (vista === v) return;
    vista = v;
    E.seleccion.clear();
    pintar();
  }
  function pintarSegVista() {
    const seg = $('#segVista');
    if (!seg) return;
    const hay = E.paginas.length > 0;
    const enPaquetes = vista === 'paquetes' && !paqueteAbierto;
    $$('[data-vista]', seg).forEach((b) => {
      const on = !lector.abierto && (b.dataset.vista === 'paquetes' ? enPaquetes : !enPaquetes);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.disabled = !hay;
    });
    $('#btnLector').classList.toggle('on', !!lector.abierto);
    $('#btnLector').disabled = !hay;
  }

  /** Lo que de un vistazo falta o sobra en el expediente que se ve. */
  function pintarEstadoExpediente() {
    const caja = $('#estadoExp');
    if (!caja) return;
    caja.hidden = !E.paginas.length;
    if (caja.hidden) return;
    const filas = [];
    filas.push(['Foliación', totalFolios
      ? { ok: true, t: totalFolios === 1 ? '1 folio' : totalFolios + ' folios' }
      : { t: 'Sin foliar' }]);
    const sellos = E.paginas.reduce((n, p) => n + p.sellos.filter((x) => x.rol !== 'folio' && x.rol !== 'texto').length, 0);
    filas.push(['Firmas y sellos', sellos ? { t: sellos === 1 ? '1 colocado' : sellos + ' colocados' } : { t: 'Ninguno' }]);
    const { blancas, giradas } = avisosRevision();
    const sinRevisar = E.paginas.filter((p) => !revision.hechas.has(p.uid)).length;
    const porMirar = blancas.length + giradas.length;
    filas.push(['Blancas o torcidas', sinRevisar === E.paginas.length
      ? { t: 'Sin revisar' }
      : porMirar ? { aviso: true, t: porMirar === 1 ? '1 por revisar' : porMirar + ' por revisar' }
        : { ok: true, t: sinRevisar ? 'Ninguna (faltan ' + sinRevisar + ')' : 'Ninguna' }]);
    const bytes = fuentesUsadas().reduce((n, f) => n + (f.bytes ? f.bytes.length : 0), 0);
    filas.push(['Peso de los originales', { t: enMb(bytes) }]);

    const dl = $('#estadoExpLista');
    dl.innerHTML = '';
    filas.forEach(([nombre, v]) => {
      const fila = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = nombre;
      const dd = document.createElement('dd');
      if (v.ok) { dd.className = 'ok'; dd.innerHTML = icono('check'); }
      if (v.aviso) dd.className = 'aviso';
      dd.append(v.t);
      fila.append(dt, dd);
      dl.appendChild(fila);
    });
  }

  /** Los menús de arriba: cada opción acciona el botón de siempre. */
  function conectarMenus() {
    const menus = $$('#menus .menu');
    const cerrar = () => menus.forEach((m) => {
      m.classList.remove('abierto');
      m.querySelector('.menu-lista').hidden = true;
      m.querySelector('.menu-boton').setAttribute('aria-expanded', 'false');
    });
    const abrir = (m) => {
      cerrar();
      // lo que no se puede hacer ahora se ve apagado, como el botón que lo acciona
      $$('.menu-item[data-clic]', m).forEach((it) => {
        const d = $(it.dataset.clic);
        it.disabled = !!(d && d.disabled);
      });
      $$('.menu-item[data-vista]', m).forEach((it) => { it.disabled = !E.paginas.length; });
      m.classList.add('abierto');
      m.querySelector('.menu-lista').hidden = false;
      m.querySelector('.menu-boton').setAttribute('aria-expanded', 'true');
    };
    menus.forEach((m) => {
      const boton = m.querySelector('.menu-boton');
      boton.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (m.classList.contains('abierto')) cerrar(); else abrir(m);
      });
      // con uno abierto, pasar el puntero a otro lo abre, como en cualquier programa
      boton.addEventListener('mouseenter', () => {
        if (menus.some((x) => x.classList.contains('abierto')) && !m.classList.contains('abierto')) abrir(m);
      });
      m.querySelector('.menu-lista').addEventListener('click', (ev) => {
        const it = ev.target.closest('.menu-item');
        if (!it || it.disabled) return;
        cerrar();
        if (it.dataset.clic) { const d = $(it.dataset.clic); if (d) d.click(); }
        else if (it.dataset.vista) irAVista(it.dataset.vista);
      });
    });
    document.addEventListener('click', (ev) => { if (!ev.target.closest('#menus')) cerrar(); });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') cerrar(); }, true);
    window.addEventListener('blur', cerrar);
  }

  function pintarDocs() {
    const lista = $('#listaDocs');
    lista.innerHTML = '';
    const usados = new Map();
    E.paginas.forEach((p) => usados.set(p.fuenteId, (usados.get(p.fuenteId) || 0) + 1));
    let vivos = 0;
    E.fuentes.forEach((f) => {
      const cuenta = usados.get(f.id) || 0;
      if (!cuenta) return;
      vivos++;
      const li = document.createElement('li');
      const punto = document.createElement('span');
      punto.className = 'punto-color';
      punto.style.background = f.color;
      const nom = document.createElement('span');
      nom.className = 'doc-nombre';
      nom.textContent = f.nombreCompleto;
      // el nombre se corta: un clic lo enseña entero, para copiarlo
      nom.title = f.nombreCompleto + ' · Clic: ver el nombre completo y copiarlo';
      nom.tabIndex = 0;
      nom.setAttribute('role', 'button');
      const verNombre = () => { if (tableroActivo) abrirFichaNombre(tableroActivo.id, nom); };
      nom.addEventListener('click', verNombre);
      nom.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); verNombre(); } });
      const meta = document.createElement('span');
      meta.className = 'doc-meta';
      meta.textContent = cuenta + (cuenta === 1 ? ' pág.' : ' págs.');
      const sel = document.createElement('button');
      sel.className = 'btn btn-mini';
      sel.innerHTML = icono('diana');
      sel.setAttribute('aria-label', 'Seleccionar sus páginas');
      sel.title = 'Seleccionar sus páginas';
      sel.addEventListener('click', () => {
        E.seleccion = new Set(E.paginas.filter((p) => p.fuenteId === f.id).map((p) => p.uid));
        pintar();
      });
      const quitar = document.createElement('button');
      quitar.className = 'btn btn-mini btn-peligro-suave';
      quitar.innerHTML = icono('cerrar');
      quitar.setAttribute('aria-label', 'Quitar este documento del taller');
      quitar.title = 'Quitar este documento del taller';
      quitar.addEventListener('click', () => {
        marcar();
        eliminar(E.paginas.filter((p) => p.fuenteId === f.id));
      });
      li.append(punto, nom, meta, sel, quitar);
      lista.appendChild(li);
    });
    $('#contDocs').textContent = vivos;
    pintarMarcaRiel('#marcaDocs', vivos);
  }

  function pintarFirmas() {
    const lista = $('#listaFirmas');
    lista.innerHTML = '';
    E.firmas.forEach((f) => {
      const li = document.createElement('li');
      li.className = E.firmaActiva === f.id ? 'activa' : '';
      const previa = document.createElement('div');
      previa.className = 'firma-previa';
      const img = document.createElement('img');
      img.src = f.dataUrl;
      img.alt = f.nombre;
      previa.appendChild(img);
      const nom = document.createElement('span');
      nom.className = 'firma-nombre';
      nom.textContent = f.nombre;
      nom.title = f.nombre;
      // la medida es también el botón para corregirla
      const medida = G.medidaFirma(f);
      const tam = document.createElement('button');
      tam.type = 'button';
      const estimada = !medida || medida.estimada;
      tam.className = 'firma-medida' + (estimada ? ' sin-medida' : '');
      tam.textContent = medida
        ? `${estimada ? '≈ ' : ''}${G.formatoCm(medida.w).replace(' cm', '')} × ${G.formatoCm(medida.h)}` : 'sin medir';
      tam.title = estimada
        ? `Tamaño típico de ${medida ? medida.tipo : 'un sello'}: se coloca así. Clic para poner la medida exacta de la tuya.`
        : 'Lo que mide en el papel: se coloca siempre de este tamaño. Clic para corregirlo.';
      const texto = document.createElement('span');
      texto.className = 'firma-texto';
      texto.append(nom, tam);
      tam.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const valor = await G.pedirTexto({
          titulo: 'Tamaño real',
          mensaje: `¿Cuántos milímetros mide «${f.nombre}» de ancho en el papel? Mídelo con una regla `
            + 'sobre el sello o la firma de verdad. Se pondrá siempre de ese tamaño.',
          valor: medida && !medida.estimada ? String(Math.round(medida.w)) : '',
          tipo: 'number',
          aceptar: 'Guardar',
        });
        if (valor === null) return;
        if (!G.fijarTamanoReal(f.id, Number(valor.replace(',', '.')))) {
          G.aviso('Escribe un ancho entre 2 y 300 mm.', 'error');
        }
      });
      const borrar = document.createElement('button');
      borrar.className = 'btn btn-mini btn-peligro-suave';
      borrar.innerHTML = icono('cerrar');
      borrar.setAttribute('aria-label', 'Borrar');
      borrar.title = 'Borrar esta firma';
      borrar.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const sigue = await G.confirmar({
          titulo: 'Borrar la firma',
          mensaje: `Se borra «${f.nombre}» de tu biblioteca de firmas.`,
          aceptar: 'Borrar',
          peligro: true,
        });
        if (sigue) G.borrarFirma(f.id);
      });
      li.append(previa, texto, borrar);
      li.addEventListener('click', () => { E.firmaActiva = f.id; pintarFirmas(); });
      lista.appendChild(li);
    });
    if (!E.firmas.length) {
      const p = document.createElement('p');
      p.className = 'nota';
      p.textContent = 'Todavía no tienes firmas guardadas. Crea la primera desde el escaneo de tu sello.';
      lista.appendChild(p);
    }
    $('#contFirmas').textContent = E.firmas.length;
    pintarMarcaRiel('#marcaFirmas', E.firmas.length);
  }

  G.alCambiarFirmas = function (guardado) {
    pintarFirmas();
    pintar();
    if (!guardado) G.aviso('La firma se usará ahora, pero este navegador no permitió guardarla para la próxima vez.', 'error');
  };

  /* ---------------- selección ---------------- */
  function clicPagina(ev, pagina, indice) {
    if (ev.shiftKey && E.ancla != null) {
      const a = Math.min(E.ancla, indice), b = Math.max(E.ancla, indice);
      if (!ev.ctrlKey && !ev.metaKey) E.seleccion.clear();
      for (let i = a; i <= b; i++) E.seleccion.add(E.paginas[i].uid);
    } else {
      // Clic = marcar o desmarcar esa hoja, igual que su casilla, sin tocar
      // las demás. Antes el clic reemplazaba la selección entera: con todo
      // marcado, pulsar una lo desmarcaba todo menos esa.
      if (E.seleccion.has(pagina.uid)) E.seleccion.delete(pagina.uid);
      else E.seleccion.add(pagina.uid);
      E.ancla = indice;
    }
    refrescarSeleccion();
  }

  /* ---------------- operaciones sobre páginas ---------------- */
  function eliminar(paginas) {
    const fuera = new Set(paginas.map((p) => p.uid));
    E.paginas = E.paginas.filter((p) => !fuera.has(p.uid));
    fuera.forEach((u) => E.seleccion.delete(u));
    pintar();
  }
  function duplicar(paginas) {
    const copias = [];
    paginas.forEach((p) => {
      const idx = E.paginas.indexOf(p);
      const copia = JSON.parse(JSON.stringify(p));
      copia.uid = G.nuevoUid();
      E.paginas.splice(idx + 1, 0, copia);
      copias.push(copia.uid);
    });
    E.seleccion = new Set(copias);
    pintar();
  }
  function girar(delta) {
    const objs = objetivo();
    if (!objs.length) return;
    marcar();
    objs.forEach((p) => { p.giro = G.norm(p.giro + delta); });
    pintar();
  }
  /**
   * Adelanta o retrasa las páginas dadas una posición, respetando el orden
   * entre ellas. Es la manera rápida de reordenar sin arrastrar: sirve
   * igual para una selección de varias páginas que para una sola.
   */
  function moverPosiciones(objs, delta) {
    if (!objs.length || !delta) return;
    marcar();
    const marcados = new Set(objs.map((p) => p.uid));
    const orden = E.paginas;
    if (delta < 0) {
      for (let i = 1; i < orden.length; i++) {
        if (marcados.has(orden[i].uid) && !marcados.has(orden[i - 1].uid)) {
          const t = orden[i - 1]; orden[i - 1] = orden[i]; orden[i] = t;
        }
      }
    } else {
      for (let i = orden.length - 2; i >= 0; i--) {
        if (marcados.has(orden[i].uid) && !marcados.has(orden[i + 1].uid)) {
          const t = orden[i]; orden[i] = orden[i + 1]; orden[i + 1] = t;
        }
      }
    }
    adoptarPaquete(objs);
    pintar();
  }

  /** Mueve la selección para que empiece justo en la posición dada (1 = primera). */
  function moverSeleccionAPosicion(numeroPos) {
    const objs = hojasVisibles().filter((p) => E.seleccion.has(p.uid));
    if (!objs.length) { G.aviso('Selecciona primero las páginas que quieres mover.', 'error'); return; }
    if (!Number.isFinite(numeroPos)) { G.aviso('Escribe el número de la posición.', 'error'); return; }
    marcar();
    const mover = new Set(objs.map((p) => p.uid));
    if (paqueteAbierto) {
      // la posición es la del paquete, que es lo que se está viendo
      const suyas = E.paginas.filter((p) => p.paqueteId === paqueteAbierto);
      const resto = suyas.filter((p) => !mover.has(p.uid));
      const destino = Math.max(0, Math.min(resto.length, Math.round(numeroPos) - 1));
      resto.splice(destino, 0, ...objs);
      let i = 0;
      E.paginas = E.paginas.map((p) => (p.paqueteId === paqueteAbierto ? resto[i++] : p));
      pintar();
      G.aviso(`Movidas a la posición ${destino + 1} del paquete.`, 'ok');
      return;
    }
    const resto = E.paginas.filter((p) => !mover.has(p.uid));
    const destino = Math.max(0, Math.min(resto.length, Math.round(numeroPos) - 1));
    resto.splice(destino, 0, ...objs);
    E.paginas = resto;
    adoptarPaquete(objs);
    pintar();
    G.aviso(`Movidas a la posición ${destino + 1}.`, 'ok');
  }

  /**
   * Manda la selección al principio o al final. Dentro de un paquete, al
   * principio o al final DE ESE paquete; con todas las hojas a la vista, del
   * expediente entero.
   */
  function moverExtremo(alInicio) {
    const objs = hojasVisibles().filter((p) => E.seleccion.has(p.uid));
    if (!objs.length) { G.aviso('Selecciona primero las páginas que quieres mover.', 'error'); return; }
    marcar();
    const mover = new Set(objs.map((p) => p.uid));
    if (paqueteAbierto) {
      const suyas = E.paginas.filter((p) => p.paqueteId === paqueteAbierto);
      const resto = suyas.filter((p) => !mover.has(p.uid));
      const nuevas = alInicio ? objs.concat(resto) : resto.concat(objs);
      let i = 0;
      // el paquete ocupa un tramo seguido: se reescribe ese tramo y ya
      E.paginas = E.paginas.map((p) => (p.paqueteId === paqueteAbierto ? nuevas[i++] : p));
      pintar();
      return;
    }
    const resto = E.paginas.filter((p) => !mover.has(p.uid));
    E.paginas = alInicio ? objs.concat(resto) : resto.concat(objs);
    adoptarPaquete(objs);
    pintar();
  }

  /* ---------------- reordenar arrastrando ---------------- */
  // Tipo propio: viaja dentro del arrastre y dice que la carga es una hoja de
  // Pdflash. Sobrevive aunque el estado se haya limpiado antes de que el evento
  // termine de subir, así que es el guardia fiable contra tratarla como
  // archivo que llega de fuera.
  const TIPO_HOJA = 'application/x-grapa-hoja';
  let arrastrando = null;
  const esArrastreDeHoja = (ev) => !!arrastrando
    || (!!ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes(TIPO_HOJA));

  let arrastrandoPaquete = null;

  /** El tacho solo asoma mientras arrastras: el resto del tiempo estorba. */
  function mostrarTacho(si) {
    const t = $('#tacho');
    if (!t) return;
    t.hidden = !si;
    if (!si) t.classList.remove('encima');
  }

  function conectarTacho() {
    const t = $('#tacho');
    if (!t) return;
    ['dragenter', 'dragover'].forEach((tipo) => t.addEventListener(tipo, (ev) => {
      if (!arrastrando && !arrastrandoPaquete) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      t.classList.add('encima');
    }));
    t.addEventListener('dragleave', (ev) => {
      if (t.contains(ev.relatedTarget)) return;
      t.classList.remove('encima');
    });
    t.addEventListener('drop', (ev) => {
      ev.preventDefault();
      t.classList.remove('encima');
      if (arrastrandoPaquete) {
        const grupo = paquetesEnOrden().find((g) => g.paquete.id === arrastrandoPaquete);
        arrastrandoPaquete = null;
        mostrarTacho(false);
        if (!grupo) return;
        marcar();
        const nombre = grupo.paquete.nombre;
        const cuantas = grupo.paginas.length;
        eliminar(grupo.paginas);
        G.aviso(`«${nombre}» al tacho: ${cuantas} hoja(s). Ctrl+Z lo devuelve.`, 'ok');
        return;
      }
      if (!arrastrando) return;
      const fuera = new Set(arrastrando);
      const objs = E.paginas.filter((p) => fuera.has(p.uid));
      arrastrando = null;
      mostrarTacho(false);
      if (!objs.length) return;
      marcar();
      eliminar(objs);
      G.aviso(`${objs.length} hoja(s) al tacho. Ctrl+Z las devuelve.`, 'ok');
    });
  }

  $('#rejilla').addEventListener('dragstart', (ev) => {
    const tarjeta = ev.target.closest('.pag');
    if (!tarjeta) return;
    if (tarjeta.dataset.paquete) {
      // se arrastra la cotización entera, con todas sus hojas dentro
      arrastrandoPaquete = tarjeta.dataset.paquete;
      mostrarTacho(true);
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', arrastrandoPaquete);
      ev.dataTransfer.setData(TIPO_HOJA, arrastrandoPaquete);
      setTimeout(() => tarjeta.classList.add('arrastrando'), 0);
      return;
    }
    const uid = tarjeta.dataset.uid;
    // Nunca repintar aquí: el navegador acaba de tomar la instantánea para
    // arrastrar esta misma tarjeta. Si reconstruimos la rejilla (innerHTML),
    // el nodo original queda fuera del documento y, por especificación,
    // el navegador cancela el arrastre sin avisar: nunca llega el drop.
    // Arrastrar una hoja que NO está marcada mueve solo esa, sin tocar lo
    // marcado. Antes reemplazaba la selección entera, y como basta con mover
    // el ratón un par de píxeles al pulsar para que el navegador lo tome por
    // arrastre, marcar hojas desmarcaba las anteriores sin motivo aparente.
    arrastrando = E.seleccion.has(uid) ? Array.from(E.seleccion) : [uid];
    const enArrastre = new Set(arrastrando);
    mostrarTacho(true);
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', uid);
    ev.dataTransfer.setData(TIPO_HOJA, uid);
    setTimeout(() => {
      $$('.pag').forEach((t) => { if (enArrastre.has(t.dataset.uid)) t.classList.add('arrastrando'); });
    }, 0);
  });

  $('#rejilla').addEventListener('dragend', () => {
    arrastrando = null;
    arrastrandoPaquete = null;
    mostrarTacho(false);
    $$('.pag').forEach((t) => t.classList.remove('arrastrando', 'destino-izq', 'destino-der'));
    $$('.grupo-cab').forEach((c) => c.classList.remove('destino'));
  });

  $('#rejilla').addEventListener('dragover', (ev) => {
    if (arrastrandoPaquete) {
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      const t = ev.target.closest('.pag');
      $$('.pag').forEach((x) => x.classList.remove('destino-izq', 'destino-der'));
      if (!t) return;
      const r = t.getBoundingClientRect();
      t.classList.add(ev.clientX < r.left + r.width / 2 ? 'destino-izq' : 'destino-der');
      return;
    }
    if (!arrastrando) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'move';
    const tarjeta = ev.target.closest('.pag');
    $$('.pag').forEach((t) => t.classList.remove('destino-izq', 'destino-der'));
    const cab = ev.target.closest('.grupo-cab');
    $$('.grupo-cab').forEach((c) => c.classList.toggle('destino', c === cab));
    if (!tarjeta) return;
    const r = tarjeta.getBoundingClientRect();
    tarjeta.classList.add(ev.clientX < r.left + r.width / 2 ? 'destino-izq' : 'destino-der');
  });

  $('#rejilla').addEventListener('drop', (ev) => {
    if (arrastrandoPaquete) {
      ev.preventDefault();
      $$('.pag').forEach((x) => x.classList.remove('destino-izq', 'destino-der'));
      const t = ev.target.closest('.pag');
      const movido = arrastrandoPaquete;
      arrastrandoPaquete = null;
      if (!t || !t.dataset.paquete || t.dataset.paquete === movido) return;
      marcar();
      const grupos = paquetesEnOrden();
      const orden = grupos.map((g) => g.paquete.id).filter((id) => id !== movido);
      const r = t.getBoundingClientRect();
      let pos = orden.indexOf(t.dataset.paquete);
      if (pos < 0) pos = orden.length;
      else if (ev.clientX >= r.left + r.width / 2) pos++;
      orden.splice(pos, 0, movido);
      // se rehace el expediente con los paquetes en el orden nuevo
      const porId = new Map(grupos.map((g) => [g.paquete.id, g.paginas]));
      let plano = [];
      orden.forEach((id) => { plano = plano.concat(porId.get(id) || []); });
      E.paginas = plano;
      mostrarTacho(false);
      pintar();
      return;
    }
    if (!arrastrando) return;
    ev.preventDefault();
    const tarjeta = ev.target.closest('.pag');
    $$('.pag').forEach((t) => t.classList.remove('destino-izq', 'destino-der'));
    $$('.grupo-cab').forEach((c) => c.classList.remove('destino'));
    const mover = new Set(arrastrando);
    const movidas = E.paginas.filter((p) => mover.has(p.uid));
    const resto = E.paginas.filter((p) => !mover.has(p.uid));
    // Soltadas sobre la cabecera de un documento: pasan a ser sus primeras
    // hojas. Sin esto, soltar ahí las mandaba al final del expediente.
    const cab = !tarjeta && ev.target.closest('.grupo-cab');
    if (cab) {
      const suyas = resto.filter((p) => p.paqueteId === cab.dataset.paquete);
      arrastrando = null;
      mostrarTacho(false);
      if (!suyas.length) return;
      marcar();
      resto.splice(resto.indexOf(suyas[0]), 0, ...movidas);
      movidas.forEach((p) => { p.paqueteId = cab.dataset.paquete; });
      E.paginas = resto;
      pintar();
      return;
    }
    marcar();
    let destino = resto.length;
    if (tarjeta) {
      const uidRef = tarjeta.dataset.uid;
      const r = tarjeta.getBoundingClientRect();
      const antes = ev.clientX < r.left + r.width / 2;
      const pos = resto.findIndex((p) => p.uid === uidRef);
      destino = pos < 0 ? resto.length : (antes ? pos : pos + 1);
    } else if (paqueteAbierto) {
      // soltar en el hueco vacío, dentro de un paquete, es «al final de este
      // paquete»: al final del expediente saldría de lo que se está viendo
      const suyas = resto.filter((p) => p.paqueteId === paqueteAbierto);
      destino = suyas.length ? resto.indexOf(suyas[suyas.length - 1]) + 1 : resto.length;
    }
    resto.splice(destino, 0, ...movidas);
    E.paginas = resto;
    // Con las cabeceras a la vista, la hoja sobre la que se suelta dice a qué
    // documento va: soltarla junto a la primera hoja de uno la mete en ese, y
    // no en el de arriba, que es lo que se ve.
    const ref = tarjeta && $('#rejilla .grupo-cab') && E.paginas.find((p) => p.uid === tarjeta.dataset.uid && !mover.has(p.uid));
    if (ref) movidas.forEach((p) => { p.paqueteId = ref.paqueteId; });
    else adoptarPaquete(movidas);
    arrastrando = null;
    mostrarTacho(false);
    pintar();
  });

  /* ---------------- añadir archivos ---------------- */
  /** Índice de inserción a partir de la tarjeta sobre la que se soltó. */
  function indiceDesdeEvento(ev) {
    const tarjeta = ev.target.closest && ev.target.closest('.pag');
    if (!tarjeta) return null;
    const r = tarjeta.getBoundingClientRect();
    const antes = ev.clientX < r.left + r.width / 2;
    // Sobre la tarjeta de un paquete: antes o después del paquete ENTERO. La
    // tarjeta lleva el uid de su portada, y «después de la portada» caía
    // dentro del paquete.
    if (tarjeta.dataset.paquete) {
      const suyas = E.paginas.filter((p) => p.paqueteId === tarjeta.dataset.paquete);
      if (!suyas.length) return null;
      return antes ? E.paginas.indexOf(suyas[0]) : E.paginas.indexOf(suyas[suyas.length - 1]) + 1;
    }
    const pos = E.paginas.findIndex((p) => p.uid === tarjeta.dataset.uid);
    if (pos < 0) return null;
    return antes ? pos : pos + 1;
  }

  // Cuando se pulsa el «＋» de un paquete, lo que se cargue va dentro de él
  let destinoCarga = null;

  /* La pantalla de inicio pregunta qué se quiere hacer. Se abre el archivo y,
     en cuanto carga, se va a la herramienta de esa tarea con una frase que
     dice el paso siguiente: quien llega por primera vez no tiene que
     adivinar en qué botón está cada cosa. */
  let tareaPedida = null;
  const TAREAS = {
    unir: ['docs', 'Arrastra las hojas para ordenarlas. Puedes abrir más archivos. Al terminar, «Exportar PDF».'],
    editar: [null, ''],
    firmar: ['firmas', 'Crea tu firma una vez (desde un escaneo, una imagen o dibujándola) y colócala con el botón de firma de cada hoja.'],
    foliar: ['foliar', 'Elige el formato del número y pulsa «Foliar».'],
    comprimir: ['salida', 'Elige el peso del archivo, o escribe el máximo permitido y pulsa «¿Cabe?». Luego, «Exportar PDF».'],
    separar: ['dividir', 'Elige qué hojas sacar; antes de descargar te dice qué va a salir.'],
    buscar: ['buscar', 'Si hay hojas escaneadas, pulsa «Hacerlas buscables» y luego escribe lo que buscas.'],
    revisar: ['revisar', 'Pulsa «Revisar las hojas»: te lista las blancas y las torcidas, y no cambia nada hasta que lo pidas.'],
  };
  function irATarea(cual) {
    if (!E.paginas.length || !TAREAS[cual]) return;
    if (cual === 'editar') { editarTextoAqui(hojasVisibles()[0]); return; }
    irASeccion(TAREAS[cual][0]);
    G.aviso(TAREAS[cual][1], '');
  }

  async function anadir(files, indice) {
    const lote = Array.from(files || []);   // copia inmediata: la FileList puede vaciarse
    const pedido = destinoCarga;            // el «＋» de un paquete
    destinoCarga = null;
    if (!lote.length) return;
    G.cargando(true, 'Abriendo archivos…');
    try {
      await G.prepararMotor();
      const r = await G.cargarArchivos(lote, (t) => { $('#cargandoTexto').textContent = t; });
      if (r.paginas.length) {
        marcar();
        // lo que entra en un tablero vacío es trabajo nuevo: el expediente que
        // se apartó al vaciarlo ya no vuelve con un Ctrl+Z
        if (!E.paginas.length) tableroActivo.aparcado = null;
        r.fuentes.forEach((f) => E.fuentes.set(f.id, f));
        const total = E.paginas.length;
        const documentosAntes = paquetesEnOrden().length;
        const sitio = indice == null ? null : Math.max(0, Math.min(indice, total));
        const finDe = (id) => {
          const suyas = E.paginas.filter((x) => x.paqueteId === id);
          return suyas.length ? E.paginas.indexOf(suyas[suyas.length - 1]) + 1 : total;
        };
        // Dónde va y de qué paquete es. Lo que entra de una vez es un paquete
        // propio: si una empresa manda su cotización en varios archivos y se
        // cargan juntos, van juntos. Pero si se suelta ENTRE dos hojas de un
        // mismo paquete, es parte de ese documento: antes se le hacía paquete
        // aparte y al ordenar los paquetes acababa al final, no donde se soltó.
        let paq = null, donde = 0;
        if (pedido && E.paquetes.has(pedido)) {
          paq = E.paquetes.get(pedido);
          donde = finDe(pedido);                 // al final de ese paquete, no encima de todo
        } else if (paqueteAbierto && E.paquetes.has(paqueteAbierto)) {
          paq = E.paquetes.get(paqueteAbierto);
          donde = sitio == null ? finDe(paqueteAbierto) : sitio;
        } else if (sitio != null) {
          const antes = E.paginas[sitio - 1], despues = E.paginas[sitio];
          if (antes && despues && antes.paqueteId === despues.paqueteId && E.paquetes.has(antes.paqueteId)) {
            paq = E.paquetes.get(antes.paqueteId);
          }
          donde = sitio;
        }
        // Lo nuevo va encima de lo que ya había, como al grapar un documento
        // sobre un expediente físico: no al final.
        if (!paq) paq = nuevoPaquete(r.fuentes[0] ? r.fuentes[0].nombre : 'Paquete');
        r.paginas.forEach((p) => { p.paqueteId = paq.id; });
        E.paginas.splice(donde, 0, ...r.paginas);
        // Lo que se añade a un expediente que ya tenía hojas queda marcado, para verlo de un
        // vistazo. En un tablero vacío no: antes todo salía marcado nada más abrir, sin
        // que nadie hubiera marcado nada.
        E.seleccion = total ? new Set(r.paginas.map((p) => p.uid)) : new Set();
        // La vista de paquetes se enciende sola al llegar el SEGUNDO documento.
        // Después se respeta la que se eligió: antes, cada archivo nuevo sacaba
        // de la vista de hojas aunque se estuviera trabajando en ella.
        if (!paqueteAbierto && documentosAntes <= 1 && paquetesEnOrden().length > 1) vista = 'paquetes';
        pintar();
        // varias cargas seguidas suman en el mismo aviso
        if (cargaReciente && cargaReciente.mando.vivo()) {
          cargaReciente.paginas += r.paginas.length;
          cargaReciente.archivos += r.fuentes.length;
        } else {
          cargaReciente = { paginas: r.paginas.length, archivos: r.fuentes.length, mando: null };
        }
        // se venía de «¿Qué quieres hacer?»: directo a esa herramienta
        const tarea = tareaPedida;
        tareaPedida = null;
        if (tarea) setTimeout(() => irATarea(tarea), 0);
        const t = `Se añadieron ${cargaReciente.paginas} página(s) de ${cargaReciente.archivos} archivo(s).`;
        if (cargaReciente.mando && cargaReciente.mando.vivo()) cargaReciente.mando.cambiar(t);
        else cargaReciente.mando = G.aviso(t, 'ok');
        if (lote.some((f) => G.esOffice && G.esOffice(f))) {
          // La composición la rehace el navegador, no Word: conviene mirarla
          G.aviso('Word/Excel convertido a PDF. Revisa cómo quedó: el reparto de '
            + 'líneas y hojas puede moverse un poco respecto a Office.', '');
        }
      }
      r.errores.forEach((e) => G.aviso(e, 'error'));
    } catch (e) {
      console.error(e);
      G.aviso('No se pudieron abrir los archivos: ' + e.message, 'error');
    } finally {
      G.cargando(false);
    }
  }

  /* ---------- lo que llega de Google Drive (drive.js) ---------- */
  /** Los archivos de Drive que ya tienen alguna hoja en el tablero que se ve. */
  G.deDriveEnTablero = () => new Set(E.paginas.map((p) => p.drive).filter(Boolean));

  /** Deja a la vista un tablero en blanco. false si la persona se echó atrás. */
  G.tableroEnBlanco = async () => { await nuevoTablero(); return !E.paginas.length; };

  /**
   * Pone en el tablero varios paquetes de una vez, ya con su nombre:
   * [{carpeta, nombre, archivos: [{id, file}]}]. Entran encima de lo que hay,
   * en ese orden. Si el paquete de esa carpeta ya está (llegó un documento
   * más del mismo postor), lo nuevo va al final de ese paquete. Todo es un
   * solo paso de Ctrl+Z.
   */
  G.traerPaquetes = async function (expediente, lotes) {
    const errores = [];
    const listos = [];
    let documentos = 0, hojas = 0;
    await G.prepararMotor();
    for (const lote of lotes) {
      const paginas = [];
      for (const a of lote.archivos) {
        const r = await G.cargarArchivos([a.file], (t) => G.progreso(t));
        r.errores.forEach((e) => errores.push(`${e} (${lote.nombre})`));
        if (!r.paginas.length) continue;
        // cada hoja recuerda su archivo de Drive: así se sabe cuáles ya están
        r.paginas.forEach((p) => { p.drive = a.id; });
        r.fuentes.forEach((f) => E.fuentes.set(f.id, f));
        paginas.push(...r.paginas);
        documentos++;
      }
      if (paginas.length) { listos.push({ lote, paginas }); hojas += paginas.length; }
    }
    if (listos.length) {
      marcar();
      const habia = E.paginas.length > 0;
      if (!habia) tableroActivo.aparcado = null;
      tareaPedida = null;
      const nuevas = [];
      listos.forEach(({ lote, paginas }) => {
        let paq = Array.from(E.paquetes.values()).find((q) => q.deDrive && q.deDrive.carpeta === lote.carpeta
          && E.paginas.some((p) => p.paqueteId === q.id));
        if (paq) {
          const suyas = E.paginas.filter((p) => p.paqueteId === paq.id);
          E.paginas.splice(E.paginas.indexOf(suyas[suyas.length - 1]) + 1, 0, ...paginas);
        } else {
          paq = nuevoPaquete(lote.nombre);
          paq.deDrive = { carpeta: lote.carpeta, expediente: expediente.nombre };
          nuevas.push(...paginas);
        }
        paginas.forEach((p) => { p.paqueteId = paq.id; });
      });
      E.paginas.unshift(...nuevas);
      E.seleccion = habia ? new Set(listos.flatMap((x) => x.paginas.map((p) => p.uid))) : new Set();
      paqueteAbierto = null;
      if (paquetesEnOrden().length > 1) vista = 'paquetes';
      pintar();
      if (lotes.some((l) => l.archivos.some((a) => G.esOffice(a.file)))) {
        G.aviso('Hay Word/Excel convertidos a PDF. Revisa cómo quedaron: el reparto de '
          + 'líneas y hojas puede moverse un poco respecto a Office.', '');
      }
    }
    return { documentos, hojas, paquetes: listos.length, errores };
  };

  function conectarSoltar(zona, resaltado, conPosicion) {
    ['dragenter', 'dragover'].forEach((t) => zona.addEventListener(t, (ev) => {
      if (esArrastreDeHoja(ev)) return;
      ev.preventDefault();
      zona.classList.add(resaltado);
    }));
    ['dragleave', 'drop'].forEach((t) => zona.addEventListener(t, (ev) => {
      if (t === 'drop') ev.preventDefault();
      if (t === 'dragleave' && zona.contains(ev.relatedTarget)) return;
      zona.classList.remove(resaltado);
    }));
    zona.addEventListener('drop', (ev) => {
      if (esArrastreDeHoja(ev)) return;
      const archivos = ev.dataTransfer && ev.dataTransfer.files;
      if (!archivos || !archivos.length) return;
      // sobre la cabecera de un documento: se añaden a ese documento, al final
      const cab = conPosicion && ev.target.closest && ev.target.closest('.grupo-cab');
      if (cab && E.paquetes.has(cab.dataset.paquete)) { destinoCarga = cab.dataset.paquete; anadir(archivos, null); return; }
      anadir(archivos, conPosicion ? indiceDesdeEvento(ev) : null);
    });
  }

  /* ---------------- editor de firma ---------------- */
  const fir = { pagina: null, sello: null, vis: null, arrastre: null,
                dibujado: 0, reloj: null, base: 0 };

  /**
   * Ajusta el tamaño con el que se ve la página al colocar la firma. El 100 %
   * es «lo que cabe en el hueco»; de ahí para arriba el escenario se desplaza.
   * La firma se guarda en fracciones de la página, así que acercar no mueve
   * nada de lo ya colocado: solo se ve más grande para afinar mejor.
   */
  function ajustarZoomFirma(volverADibujar) {
    const esc = $('#firmarEscenario');
    const caja = $('#firmarPagina');
    if (!esc || !caja || !fir.vis) return;
    const z = Number($('#firmarZoom').value || 100) / 100;
    // La base —lo que mide la página al 100 %— se calcula una sola vez, al
    // abrir o al cambiar de tamaño la ventana. Recalcularla en cada paso del
    // acercamiento la hacía encoger: al crecer la página aparece la barra de
    // desplazamiento, el hueco se estrecha y la cuenta salía cada vez menor.
    if (!fir.base || volverADibujar === 'medir') {
      const hueco = 28;                                 // el relleno del escenario
      const dispW = Math.max(120, esc.clientWidth - hueco);
      const dispH = Math.max(120, esc.clientHeight - hueco);
      fir.base = Math.min(dispW, dispH * (fir.vis.w / fir.vis.h));
    }
    const ancho = Math.round(fir.base * z);
    caja.style.setProperty('--firmar-ancho', ancho + 'px');
    if (volverADibujar !== true) return;
    // Si se acerca mucho, se vuelve a dibujar con más detalle: si no, se ve
    // el mismo dibujo estirado y la firma se coloca a ciegas.
    clearTimeout(fir.reloj);
    fir.reloj = setTimeout(() => {
      const quiere = Math.min(3000, Math.round(ancho * (window.devicePixelRatio || 1)));
      if (quiere <= fir.dibujado + 200 || !fir.pagina) return;
      const pagina = fir.pagina;
      G.renderGrande(pagina, quiere).then((lienzo) => {
        if (fir.pagina !== pagina) return;              // se cambió de página entretanto
        const destino = $('#firmarLienzo');
        destino.width = lienzo.width;
        destino.height = lienzo.height;
        destino.getContext('2d').drawImage(lienzo, 0, 0);
        fir.dibujado = quiere;
      }).catch(() => {});
    }, 220);
  }

  async function abrirFirmar(pagina) {
    if (!permitido('firmas')) return;
    if (!E.firmas.length) {
      G.aviso('Primero crea una firma: usa «Desde escaneo» en el panel de la izquierda.', 'error');
      return;
    }
    fir.pagina = pagina;
    fir.vis = visDe(pagina);
    const sel = $('#firmarSelector');
    sel.innerHTML = E.firmas.map((f) => `<option value="${f.id}">${G.escapaHtml(f.nombre)}</option>`).join('');
    sel.value = E.firmaActiva || E.firmas[0].id;

    // La firma que se arrastra es siempre UNA NUEVA. De la última puesta solo
    // se hereda el tamaño y el giro, que es lo que ahorra trabajo al repetir;
    // ella se queda donde está, dibujada como una más de la página.
    // Si la firma sabe cuánto mide en el papel, sale de ese tamaño: así un
    // sello no hereda el ancho de la firma que se puso antes que él.
    const previo = pagina.sellos.filter((s) => s.rol === 'firma').slice(-1)[0];
    const misma = previo && previo.firmaId === sel.value;
    const real = fwReal(G.firmaPorId(sel.value), pagina);
    fir.sello = {
      rol: 'firma',
      firmaId: sel.value,
      fx: previo ? previo.fx : 0.58,
      fy: previo ? Math.min(0.92, previo.fy + 0.04) : 0.72,
      fw: real || (previo ? previo.fw : 0.28),
      estira: misma ? estiraDe(previo) : 1,
      giro: previo ? previo.giro || 0 : 0,
      opacidad: previo && previo.opacidad != null ? previo.opacidad : 1,
    };

    pintarAnchoFirma();
    $('#firmarGiro').value = fir.sello.giro || 0;
    $('#firmarOpacidad').value = Math.round((fir.sello.opacidad == null ? 1 : fir.sello.opacidad) * 100);
    $('#modalFirmar').hidden = false;

    $('#firmarZoom').value = 100;
    fir.base = 0;
    ajustarZoomFirma('medir');

    G.cargando(true, 'Preparando la página…');
    try {
      const lienzo = await G.renderGrande(pagina, 1200);
      const destino = $('#firmarLienzo');
      destino.width = lienzo.width;
      destino.height = lienzo.height;
      destino.getContext('2d').drawImage(lienzo, 0, 0);
      fir.dibujado = 1200;
    } catch (e) {
      G.aviso('No se pudo mostrar la página: ' + e.message, 'error');
    } finally {
      G.cargando(false);
    }
    ajustarZoomFirma('medir');
    pintarPuestas();
    pintarSello();
  }

  /**
   * Dibuja en el modal las firmas que ya están puestas en esta página. Antes
   * no se veían, así que colocar una segunda era a ciegas.
   */
  function pintarPuestas() {
    const capa = $('#firmarPuestas');
    if (!capa || !fir.pagina) return;
    capa.innerHTML = '';
    fir.pagina.sellos.forEach((sello, i) => {
      if (sello.rol !== 'firma') return;
      const firma = G.firmaPorId(sello.firmaId);
      if (!firma) return;
      const el = document.createElement('div');
      el.className = 'firmar-puesta';
      el.title = 'Clic para volver a cogerla y moverla';
      el.style.left = sello.fx * 100 + '%';
      el.style.top = sello.fy * 100 + '%';
      el.style.width = sello.fw * 100 + '%';
      el.style.aspectRatio = firma.ancho + ' / ' + firma.alto * estiraDe(sello);
      el.style.opacity = sello.opacidad == null ? 1 : sello.opacidad;
      el.style.transformOrigin = '0 100%';
      if (sello.giro) el.style.transform = `rotate(${-sello.giro}deg)`;
      const img = document.createElement('img');
      img.src = firma.dataUrl;
      img.draggable = false;
      el.appendChild(img);
      el.addEventListener('click', () => recogerFirma(i));
      capa.appendChild(el);
    });
    // El botón existe porque la firma que se está moviendo tapa a las puestas:
    // acertarle el clic a la de debajo no siempre se puede.
    const btn = $('#btnFirmarRecoger');
    if (btn) {
      const cuantas = capa.children.length;
      btn.disabled = !cuantas;
      btn.innerHTML = cuantas
        ? icono('recoger') + ` Recoger la última (hay ${cuantas})`
        : icono('recoger') + ' Recoger la última puesta';
    }
  }

  /** Saca una firma ya puesta del papel para volver a colocarla. */
  function recogerFirma(indice) {
    const sello = fir.pagina.sellos[indice];
    if (!sello || sello.rol !== 'firma') return;
    marcar();
    fir.pagina.sellos.splice(indice, 1);
    fir.sello = Object.assign({}, sello);
    $('#firmarSelector').value = fir.sello.firmaId;
    pintarAnchoFirma();
    $('#firmarGiro').value = fir.sello.giro || 0;
    $('#firmarOpacidad').value = Math.round((fir.sello.opacidad == null ? 1 : fir.sello.opacidad) * 100);
    pintarPuestas();
    pintarSello();
    pintar();
    G.aviso('Firma recogida: muévela y vuelve a colocarla.', 'ok');
  }

  /** Cuánto se estiró la firma a lo alto respecto de su forma original (1 = sin estirar). */
  function estiraDe(s) {
    return s && s.estira > 0 ? s.estira : 1;
  }

  /** Ancho de la hoja como se ve, en milímetros de papel. */
  const anchoHojaMm = (pagina) => (visDe(pagina).w * 25.4) / 72;

  /**
   * La fracción del ancho de la hoja que ocupa la firma a su tamaño real, o
   * null si todavía no se sabe cuánto mide. Es lo que hace que un sello de
   * 4 cm salga de 4 cm en un A4, en un oficio o en un A3.
   */
  function fwReal(firma, pagina) {
    const m = G.medidaFirma(firma);
    if (!m || !pagina) return null;
    return Math.max(0.03, Math.min(1.6, m.imagen / anchoHojaMm(pagina)));
  }

  /** Cuántos mm de papel ocupa la tinta de una firma puesta (sin su margen transparente). */
  const tintaMm = (sello, pagina) =>
    sello.fw * anchoHojaMm(pagina) * G.tintaDe(G.firmaPorId(sello.firmaId)).w;

  /** El ancho de la firma que se mueve, en mm, y lo que se sabe de su tamaño real. */
  function pintarAnchoFirma() {
    if (!fir.pagina || !fir.sello) return;
    const mm = tintaMm(fir.sello, fir.pagina);
    $('#firmarAncho').value = Math.round(mm);
    const firma = G.firmaPorId(fir.sello.firmaId);
    const m = G.medidaFirma(firma);
    const nota = $('#firmarReal');
    const btnReal = $('#btnFirmarReal');
    const btnRecordar = $('#btnFirmarRecordar');
    if (!nota) return;
    const enReal = m && Math.abs(mm - m.w) < 0.6 && estiraDe(fir.sello) === 1;
    if (m && m.estimada) {
      nota.textContent = `Tamaño de ${m.tipo} de verdad: ${G.formatoCm(m.w)} × ${G.formatoCm(m.h)}. `
        + 'Si el tuyo mide distinto, ajústalo y pulsa «Recordar tamaño».';
    } else if (m) {
      nota.textContent = `Tamaño real: ${G.formatoCm(m.w)} × ${G.formatoCm(m.h)}.`
        + (enReal ? ' Está a su tamaño.' : '');
    }
    if (btnReal) btnReal.disabled = !m || enReal;
    if (btnRecordar) btnRecordar.disabled = !!m && !m.estimada && Math.abs(mm - m.w) < 0.6;
  }

  /**
   * Agranda o achica la firma desde el tirador que se arrastra. Las esquinas
   * conservan la forma (con Mayús, libres); los bordes estiran solo a lo
   * ancho (izquierda/derecha) o solo a lo alto (arriba/abajo). El lado
   * opuesto al tirador se queda quieto.
   */
  function redimensionarSello(a, px, py, libre) {
    const MIN = 8;
    // punto del puntero en el marco de la firma: origen en su esquina
    // inferior izquierda, x hacia la derecha, y hacia abajo
    const dx = px - a.ax, dy = py - a.ay;
    const c = Math.cos(a.giro), s = Math.sin(a.giro);
    const u = dx * c - dy * s;
    const v = dx * s + dy * c;
    let izq = 0, der = a.bw, arr = -a.bh, aba = 0;
    const lado = a.lado;
    const esquina = lado.length === 2;
    if (lado.includes('e')) der = Math.max(izq + MIN, u);
    if (lado.includes('w')) izq = Math.min(der - MIN, u);
    if (lado.includes('n')) arr = Math.min(aba - MIN, v);
    if (lado.includes('s')) aba = Math.max(arr + MIN, v);
    if (esquina && !libre) {
      // la esquina manda por el eje que más se movió, y el otro la acompaña
      const prop = a.bh / a.bw;
      let w = der - izq, h = aba - arr;
      if (w * prop >= h) h = w * prop; else w = h / prop;
      if (lado.includes('e')) der = izq + w; else izq = der - w;
      if (lado.includes('s')) aba = arr + h; else arr = aba - h;
    }
    const w = der - izq, h = aba - arr;
    const fw = Math.max(0.03, Math.min(1.6, w / a.W));
    const wReal = fw * a.W;
    // si el ancho topó con su límite, la esquina fija sigue fija
    if (lado.includes('w')) izq = der - wReal;
    // nueva esquina inferior izquierda, de vuelta a la página
    const ax = a.ax + izq * c + aba * s;
    const ay = a.ay - izq * s + aba * c;
    fir.sello.fw = fw;
    fir.sello.estira = Math.max(0.05, Math.min(20, h / (wReal * a.natural)));
    fir.sello.fx = ax / a.W;
    fir.sello.fy = (ay - h) / a.H;
  }

  function pintarSello() {
    const caja = $('#firmarSello');
    const img = $('#firmarSelloImg');
    const firma = G.firmaPorId(fir.sello.firmaId);
    if (!firma) { caja.hidden = true; return; }
    caja.hidden = false;
    img.src = firma.dataUrl;
    caja.style.left = fir.sello.fx * 100 + '%';
    caja.style.top = fir.sello.fy * 100 + '%';
    caja.style.width = fir.sello.fw * 100 + '%';
    caja.style.aspectRatio = firma.ancho + ' / ' + firma.alto * estiraDe(fir.sello);
    caja.style.opacity = fir.sello.opacidad;
    caja.style.transformOrigin = '0 100%';
    caja.style.transform = fir.sello.giro ? `rotate(${-fir.sello.giro}deg)` : '';
  }

  function iniciarEditorFirma() {
    const caja = $('#firmarSello');
    const pagina = $('#firmarPagina');

    const frac = (ev) => {
      const r = pagina.getBoundingClientRect();
      return { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height, r };
    };

    caja.addEventListener('pointerdown', (ev) => {
      const p = frac(ev);
      const tirador = ev.target.closest('.tirador');
      if (tirador) {
        // Todo se mide en píxeles de pantalla y en el marco de la propia firma
        // (girada sobre su esquina inferior izquierda), así cada borde se
        // estira hacia donde apunta aunque la firma esté inclinada.
        const firma = G.firmaPorId(fir.sello.firmaId);
        const W = p.r.width, H = p.r.height;
        const bw = fir.sello.fw * W;
        const bh = bw * (firma.alto / firma.ancho) * estiraDe(fir.sello);
        fir.arrastre = {
          modo: 'tam', lado: tirador.dataset.tirador, W, H, bw, bh,
          natural: firma.alto / firma.ancho,
          ax: fir.sello.fx * W, ay: fir.sello.fy * H + bh,
          giro: ((fir.sello.giro || 0) * Math.PI) / 180,
        };
      } else {
        fir.arrastre = { modo: 'mover', dx: p.x - fir.sello.fx, dy: p.y - fir.sello.fy };
      }
      caja.setPointerCapture(ev.pointerId);
      ev.preventDefault();
      ev.stopPropagation();
    });
    caja.addEventListener('pointermove', (ev) => {
      if (!fir.arrastre) return;
      const p = frac(ev);
      if (fir.arrastre.modo === 'mover') {
        fir.sello.fx = Math.max(-0.2, Math.min(1.1, p.x - fir.arrastre.dx));
        fir.sello.fy = Math.max(-0.2, Math.min(1.1, p.y - fir.arrastre.dy));
      } else {
        redimensionarSello(fir.arrastre, ev.clientX - p.r.left, ev.clientY - p.r.top, ev.shiftKey);
        pintarAnchoFirma();
      }
      pintarSello();
    });
    const fin = () => { fir.arrastre = null; };
    caja.addEventListener('pointerup', fin);
    caja.addEventListener('pointercancel', fin);

    // clic en la página: llevar la firma a ese punto
    pagina.addEventListener('pointerdown', (ev) => {
      if (ev.target.closest('#firmarSello')) return;
      const p = frac(ev);
      const firma = G.firmaPorId(fir.sello.firmaId);
      if (!firma || !fir.vis) return;
      const alto = (fir.sello.fw * fir.vis.w * (firma.alto / firma.ancho) * estiraDe(fir.sello)) / fir.vis.h;
      fir.sello.fx = Math.max(0, Math.min(1 - fir.sello.fw, p.x - fir.sello.fw / 2));
      fir.sello.fy = Math.max(0, Math.min(1 - alto, p.y - alto / 2));
      pintarSello();
    });

    $('#firmarZoom').addEventListener('input', () => ajustarZoomFirma(true));
    window.addEventListener('resize', () => {
      if (!$('#modalFirmar').hidden) ajustarZoomFirma('medir');
    });
    $('#firmarSelector').addEventListener('change', (ev) => {
      fir.sello.firmaId = ev.target.value;
      fir.sello.estira = 1;   // otra imagen: empieza con su forma de verdad
      const real = fwReal(G.firmaPorId(ev.target.value), fir.pagina);
      if (real) fir.sello.fw = real;   // y con su tamaño de verdad, si se sabe
      E.firmaActiva = ev.target.value;
      pintarAnchoFirma();
      pintarSello();
      pintarFirmas();
    });
    $('#firmarAncho').addEventListener('input', (ev) => {
      const mm = Number(ev.target.value);
      if (!(mm > 0) || !fir.pagina) return;
      const t = G.tintaDe(G.firmaPorId(fir.sello.firmaId));
      fir.sello.fw = Math.max(0.03, Math.min(1.6, mm / t.w / anchoHojaMm(fir.pagina)));
      pintarAnchoFirma();
      $('#firmarAncho').value = ev.target.value;   // no pisar lo que se está escribiendo
      pintarSello();
    });
    $('#btnFirmarForma').addEventListener('click', () => {
      fir.sello.estira = 1;
      pintarAnchoFirma();
      pintarSello();
    });
    $('#btnFirmarReal').addEventListener('click', () => {
      const real = fwReal(G.firmaPorId(fir.sello.firmaId), fir.pagina);
      if (!real) return;
      fir.sello.fw = real;
      fir.sello.estira = 1;
      pintarAnchoFirma();
      pintarSello();
    });
    $('#btnFirmarRecordar').addEventListener('click', () => {
      const firma = G.firmaPorId(fir.sello.firmaId);
      if (!firma || !fir.pagina) return;
      const mm = tintaMm(fir.sello, fir.pagina);
      if (!G.fijarTamanoReal(firma.id, mm)) {
        G.aviso('Ese ancho no parece el de una firma o un sello (de 2 mm a 30 cm).', 'error');
        return;
      }
      pintarAnchoFirma();
      G.aviso(`«${firma.nombre}» se pondrá siempre a ${G.formatoCm(mm)} de ancho.`, 'ok');
    });
    $('#firmarGiro').addEventListener('input', (ev) => {
      fir.sello.giro = Number(ev.target.value) || 0;
      pintarSello();
    });
    $('#firmarOpacidad').addEventListener('input', (ev) => {
      fir.sello.opacidad = Number(ev.target.value) / 100;
      pintarSello();
    });

    rejillaPosiciones($('#firmarPos'), 'bd', (codigo) => {
      const firma = G.firmaPorId(fir.sello.firmaId);
      if (!firma || !fir.vis) return;
      const m = 0.05;
      const alto = (fir.sello.fw * fir.vis.w * (firma.alto / firma.ancho) * estiraDe(fir.sello)) / fir.vis.h;
      const h = codigo[1], v = codigo[0];
      fir.sello.fx = h === 'i' ? m : h === 'd' ? 1 - m - fir.sello.fw : (1 - fir.sello.fw) / 2;
      fir.sello.fy = v === 'a' ? m : v === 'b' ? 1 - m - alto : (1 - alto) / 2;
      pintarSello();
    });

    $('#btnFirmarAplicar').addEventListener('click', () => {
      const alcance = $('#firmarAlcance').value;
      let destino;
      if (alcance === 'seleccion') destino = seleccionadas().length ? seleccionadas() : [fir.pagina];
      else if (alcance === 'todas') destino = E.paginas.slice();
      else if (alcance === 'ultima') destino = E.paginas.length ? [E.paginas[E.paginas.length - 1]] : [];
      else destino = [fir.pagina];
      if (!destino.length) return;
      marcar();
      // Se añade, no se reemplaza: antes borraba la firma anterior que tuviera
      // el mismo sello, así que la segunda se comía a la primera.
      // El ancho se guarda como fracción de la hoja: en una hoja de otro
      // tamaño se recalcula para que mida lo mismo en el papel.
      const mmPuesto = fir.sello.fw * anchoHojaMm(fir.pagina);
      destino.forEach((p) => {
        const s = Object.assign({}, fir.sello);
        if (p !== fir.pagina) {
          const firma = G.firmaPorId(s.firmaId);
          const prop = firma ? (firma.alto / firma.ancho) * estiraDe(s) : 1;
          const vis = visDe(p);
          s.fw = Math.max(0.03, Math.min(1.6, mmPuesto / anchoHojaMm(p)));
          const alto = (s.fw * vis.w * prop) / vis.h;
          s.fx = Math.max(-0.2, Math.min(s.fx, 1 - s.fw));
          s.fy = Math.max(-0.2, Math.min(s.fy, 1 - alto));
        }
        p.sellos.push(s);
      });
      // El modal se queda abierto: la puesta pasa a verse fija y aparece otra
      // un poco más abajo, lista para colocar sin volver a entrar.
      fir.sello = Object.assign({}, fir.sello, { fy: Math.min(0.92, fir.sello.fy + 0.04) });
      pintarPuestas();
      pintarSello();
      pintar();
      pintarAnchoFirma();
      G.aviso(`Firma colocada en ${destino.length} página(s). `
        + 'Puedes poner otra o salir con «Listo».', 'ok');
    });

    $('#btnFirmarQuitarPagina').addEventListener('click', () => {
      marcar();
      fir.pagina.sellos = fir.pagina.sellos.filter((s) => s.rol !== 'firma');
      pintarPuestas();
      pintar();
      G.aviso('Firmas quitadas de esta página.', 'ok');
    });

    $('#btnFirmarListo').addEventListener('click', () => { $('#modalFirmar').hidden = true; });

    $('#btnFirmarRecoger').addEventListener('click', () => {
      for (let i = fir.pagina.sellos.length - 1; i >= 0; i--) {
        if (fir.pagina.sellos[i].rol === 'firma') { recogerFirma(i); return; }
      }
    });
  }

  /* ---------------- rejillas de posición ---------------- */
  function rejillaPosiciones(cont, porDefecto, alElegir) {
    cont.innerHTML = '';
    cont.dataset.valor = cont.dataset.valor || porDefecto;
    G.CODIGOS_POS.forEach((codigo) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.codigo = codigo;
      b.title = codigo;
      b.appendChild(document.createElement('span'));
      if (cont.dataset.valor === codigo) b.classList.add('activo');
      b.addEventListener('click', () => {
        cont.dataset.valor = codigo;
        $$('button', cont).forEach((o) => o.classList.toggle('activo', o.dataset.codigo === codigo));
        if (alElegir) alElegir(codigo);
      });
      cont.appendChild(b);
    });
  }

  /* ---------------- foliación y marca de agua ---------------- */
  function plantillaFolio() {
    const v = $('#folioFormato').value;
    return v === '__libre__' ? ($('#folioTextoLibre').value || '{n}') : v;
  }

  function aplicarFolio() {
    const soloSel = $('#folioSoloSel').checked;
    const destino = soloSel ? seleccionadas() : E.paginas;
    if (!destino.length) { G.aviso('No hay páginas a las que aplicar la foliación.', 'error'); return; }
    marcar();
    const saltaPrimera = $('#folioSaltaPrimera').checked;
    const conf = {
      rol: 'folio',
      plantilla: plantillaFolio(),
      inicio: Number($('#folioInicio').value) || 0,
      tam: Number($('#folioTam').value) || 11,
      margen: Number($('#folioMargen').value),
      color: $('#folioColor').value,
      pos: $('#folioPos').dataset.valor || 'ad',
      invertido: $('#folioSentido').value === 'inverso',
    };
    destino.forEach((p) => {
      p.sellos = p.sellos.filter((s) => s.rol !== 'folio');
      if (saltaPrimera && E.paginas.indexOf(p) === 0) return;
      p.sellos.push(Object.assign({}, conf));
    });
    pintar();
    G.aviso('Foliación aplicada.', 'ok');
  }

  function aplicarMarca() {
    const soloSel = $('#marcaSoloSel').checked;
    const destino = soloSel ? seleccionadas() : E.paginas;
    if (!destino.length) { G.aviso('No hay páginas a las que aplicar el sello.', 'error'); return; }
    const texto = $('#marcaTexto').value.trim();
    if (!texto) { G.aviso('Escribe el texto del sello.', 'error'); return; }
    marcar();
    const conf = {
      rol: 'marca', texto,
      tam: Number($('#marcaTam').value) || 34,
      giro: Number($('#marcaGiro').value) || 0,
      color: $('#marcaColor').value,
      opacidad: Number($('#marcaOpacidad').value) / 100,
      margen: 12,
      pos: $('#marcaPos').dataset.valor || 'cc',
      negrita: true,
    };
    destino.forEach((p) => {
      p.sellos = p.sellos.filter((s) => s.rol !== 'marca');
      p.sellos.push(Object.assign({}, conf));
    });
    pintar();
    G.aviso('Sello aplicado.', 'ok');
  }

  function quitarRol(rol, soloSel) {
    const destino = soloSel ? seleccionadas() : E.paginas;
    if (!destino.length) return;
    marcar();
    destino.forEach((p) => { p.sellos = p.sellos.filter((s) => s.rol !== rol); });
    pintar();
  }

  /* ---------------- guardar y dividir ---------------- */
  /** Lo que informó el último armado sobre el peso, para contarlo al guardar. */
  let ultimoInforme = null;

  function opcionesSalida(paginas) {
    recalcularFolios();
    ultimoInforme = null;
    return {
      titulo: $('#metaTitulo').value.trim() || undefined,
      autor: $('#metaAutor').value.trim() || undefined,
      totalFolio: totalFolios || E.paginas.length,
      numeros: paginas.map((p) => folios.get(p.uid)),
      baseIndices: paginas.map((p) => E.paginas.indexOf(p)),
      comprimir: G.PESOS[$('#pesoSalida').value] || null,
      informe: (d) => { ultimoInforme = d; },
      alProgresar: (t) => G.progreso(t),
    };
  }

  const enMb = (n) => (n < 1048576
    ? Math.max(1, Math.round(n / 1024)) + ' KB'
    : (n / 1048576).toFixed(1) + ' MB');

  const NOTAS_PESO = {
    original: 'Deja el PDF tal cual, con todo el detalle de los originales.',
    ligero: 'Las hojas escaneadas se vuelven a dibujar a 150 ppp. En las que tienen texto de verdad '
      + '(correos, fichas, escaneos con texto buscable) el texto no se toca: se achican sus fotos y logos '
      + 'a 150 ppp. Lo repetido entre archivos se guarda una sola vez. No se pierde ninguna hoja, ni las firmas ni los folios.',
    minimo: 'Todo a 100 ppp y con más compresión. Las hojas de texto sin fotos se vuelven foto y su texto deja de '
      + 'poder seleccionarse; las que tienen fotos o son escaneos con texto buscable lo conservan. Conserva el color.',
    bn: 'Las hojas escaneadas pasan a blanco y negro, a 200 ppp: pesan la mitad que en «Mínimo» '
      + 'y se leen mejor. En las hojas con texto de verdad el texto no se toca: sus imágenes de papel escrito '
      + 'pasan a blanco y negro y sus fotos se achican a 150 ppp. Se pierde el color, y una hoja que sea una '
      + 'fotografía se guarda a color igual, para no estropearla.',
  };
  function pintarNotaPeso() {
    const v = $('#pesoSalida').value;
    $('#pesoNota').textContent = NOTAS_PESO[v] || NOTAS_PESO.original;
  }

  /** Una línea contando cómo quedó el peso, si se pidió aligerar. */
  /** Lo que fue como imagen porque no se podía copiar: se dice siempre, con cualquier peso. */
  function fraseComoImagen(d) {
    const c = d && d.comoImagen;
    let f = '';
    const lista = (xs) => xs.slice(0, 3).map((x) => `«${nombreCorto(x, 40)}»`).join(', ') + (xs.length > 3 ? ` y ${xs.length - 3} más` : '');
    if (c && c.cifradas.length) {
      f += ` ${lista(c.cifradas)} ${c.cifradas.length === 1 ? 'viene protegido' : 'vienen protegidos'} (cifrado): `
        + 'sus hojas van como imagen. Se ven igual, pero su texto no se puede seleccionar.';
    }
    if (c && c.danadas.length) {
      f += ` ${lista(c.danadas)} ${c.danadas.length === 1 ? 'está dañado' : 'están dañados'} por dentro y no se podía copiar tal cual: sus hojas van como imagen.`;
    }
    if (d && d.perdidas) {
      f += ` ${d.perdidas === 1 ? '1 hoja no se pudo' : d.perdidas + ' hojas no se pudieron'} copiar ni dibujar: en su lugar va una hoja que lo dice.`;
    }
    return f;
  }

  function frasePeso() {
    const d = ultimoInforme;
    if (!d) return '';
    const comoImagen = fraseComoImagen(d);
    if (!d.comp) return comoImagen;
    return frasePesoAligerado(d) + comoImagen;
  }

  function frasePesoAligerado(d) {
    if (!d || !d.antes) return '';
    // lo que Pdflash no supo achicar: así se sabe dónde queda el peso
    const quedan = (d.sinSaber && d.sinSaber.n
      ? ` Quedaron ${d.sinSaber.n === 1 ? '1 imagen' : d.sinSaber.n + ' imágenes'} en un formato que Pdflash no sabe achicar (${enMb(d.sinSaber.peso)}).`
      : '')
      + (d.sinAligerar
        ? ` ${d.sinAligerar === 1 ? '1 hoja no se dejó' : d.sinAligerar + ' hojas no se dejaron'} aligerar a tiempo y ${d.sinAligerar === 1 ? 'va' : 'van'} como estaba${d.sinAligerar === 1 ? '' : 'n'}.`
        : '');
    if (d.sinMejora) {
      return ` El archivo ya venía bien comprimido: aligerarlo lo habría engordado, así que se dejó igual (${enMb(d.despues)}).${quedan}`;
    }
    if (!d.aligeradas) {
      // todo el documento son hojas de texto: solo cuentan sus imágenes
      if (!d.imagenes && !quedan) return '';
      return ` Pasó de ${enMb(d.antes)} a ${enMb(d.despues)}: todas las hojas conservan su texto`
        + (d.imagenes ? ` y se achicaron ${d.imagenes === 1 ? '1 imagen' : d.imagenes + ' imágenes'}` : '') + '.' + quedan;
    }
    const img = d.imagenes === 1 ? '1 imagen' : d.imagenes + ' imágenes';
    const intactas = !d.intactas ? ''
      : (d.intactas === 1 ? '. La otra tiene texto de verdad: lo conserva' : `. Las otras ${d.intactas} tienen texto de verdad: lo conservan`)
        + (d.imagenes ? `, y se achicaron sus ${img}` : '');
    return ` Pasó de ${enMb(d.antes)} a ${enMb(d.despues)}: se aligeraron ${d.aligeradas} hoja(s)${intactas}.${quedan}`;
  }

  /* ---------- peso máximo ----------
     Muchos sistemas no aceptan más de tantos MB. Se escribe el máximo y
     Pdflash arma el PDF DE VERDAD con cada ajuste de peso, del que menos
     pierde al que más, hasta dar con el primero que cabe: no es una
     estimación, es lo que pesará. Y al guardar, si el ajuste elegido no
     cabe, lo dice antes, con el que sí cabe ya armado.

     El MB es el de Windows: 1 MB = 1024 × 1024 bytes.                    */
  const ORDEN_PESOS = ['original', 'ligero', 'bn', 'minimo'];
  const NOMBRE_PESO = { original: 'Original', ligero: 'Ligero', bn: 'Blanco y negro', minimo: 'Mínimo' };
  let calculoPeso = null;   // { firma, limite, pesos: { modo: bytes } }

  function limitePeso() {
    const v = parseFloat(String($('#pesoMaximo').value).replace(',', '.'));
    return v > 0 ? Math.round(v * 1048576) : 0;
  }
  /** Lo que decide el peso: qué hojas, cómo giradas y qué llevan encima. */
  function firmaPeso() {
    return JSON.stringify(E.paginas.map((p) => [p.fuenteId, p.indice, p.giro, p.enderezo || 0, p.sellos]))
      + '|' + totalFolios;
  }
  const primeroQueCabe = (pesos, limite) => ORDEN_PESOS.find((m) => pesos[m] != null && pesos[m] <= limite);

  /** Arma el PDF con cada ajuste, en orden, y para en el primero que cabe. */
  async function pesarAjustes(limite, yaArmado) {
    const pesos = {}, bytesDe = {};
    if (yaArmado) { pesos[yaArmado.modo] = yaArmado.bytes.length; bytesDe[yaArmado.modo] = yaArmado.bytes; }
    for (const modo of ORDEN_PESOS) {
      if (pesos[modo] == null) {
        G.progreso(`Calculando el peso: «${NOMBRE_PESO[modo]}»…`);
        const op = Object.assign(opcionesSalida(E.paginas), { comprimir: G.PESOS[modo] || null, informe: null });
        const b = await G.construirPdf(E.paginas, op);
        pesos[modo] = b.length; bytesDe[modo] = b;
      }
      if (limite && pesos[modo] <= limite) break;
    }
    calculoPeso = { firma: firmaPeso(), limite, pesos };
    return { pesos, bytesDe };
  }

  async function calcularPeso() {
    if (!E.paginas.length) { G.aviso('Primero abre un PDF.', 'error'); return; }
    G.cargando(true, 'Calculando el peso…');
    try { await pesarAjustes(limitePeso()); }
    catch (e) { console.error(e); G.aviso('No se pudo calcular: ' + e.message, 'error'); }
    finally { G.cargando(false); }
    pintarPesos();
  }

  function usarPeso(modo) {
    $('#pesoSalida').value = modo;
    $('#pesoSalida').dispatchEvent(new Event('change'));
  }

  function pintarPesos() {
    const lista = $('#pesosLista');
    lista.innerHTML = '';
    const limite = limitePeso();
    const c = calculoPeso;
    if (!c || !E.paginas.length) { lista.hidden = true; return; }
    lista.hidden = false;
    if (c.firma !== firmaPeso()) {
      const li = document.createElement('li');
      li.className = 'pesos-aviso';
      li.textContent = 'Cambiaste hojas desde el último cálculo: vuelve a calcular.';
      lista.appendChild(li);
      return;
    }
    const recomendado = limite ? primeroQueCabe(c.pesos, limite) : null;
    const elegido = $('#pesoSalida').value;
    ORDEN_PESOS.forEach((modo) => {
      const n = c.pesos[modo];
      const li = document.createElement('li');
      li.className = 'peso-fila' + (modo === elegido ? ' elegido' : '');
      li.dataset.modo = modo;
      const nom = document.createElement('span');
      nom.className = 'peso-nombre';
      nom.textContent = NOMBRE_PESO[modo];
      const mb = document.createElement('span');
      mb.className = 'peso-mb';
      mb.textContent = n == null ? '—' : enMb(n);
      li.append(nom, mb);
      if (limite && n != null) {
        const cabe = document.createElement('span');
        cabe.className = 'peso-cabe ' + (n <= limite ? 'si' : 'no');
        cabe.textContent = n <= limite ? 'cabe' : 'no cabe';
        li.appendChild(cabe);
      }
      if (n != null && modo !== elegido && (!limite || modo === recomendado)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-mini';
        b.textContent = 'Usar';
        b.title = 'Guardar con «' + NOMBRE_PESO[modo] + '»';
        b.addEventListener('click', () => usarPeso(modo));
        li.appendChild(b);
      }
      if (n == null) li.title = 'No hizo falta calcularlo: ya cabe con uno que pierde menos.';
      lista.appendChild(li);
    });
    if (limite) {
      const li = document.createElement('li');
      li.className = 'pesos-aviso';
      li.textContent = recomendado
        ? (recomendado === elegido
          ? `Con «${NOMBRE_PESO[recomendado]}» cabe en ${enMb(limite)}.`
          : `Cabe en ${enMb(limite)} con «${NOMBRE_PESO[recomendado]}»: es el que menos pierde de los que caben.`)
        : `No cabe en ${enMb(limite)} ni con el más chico. Divídelo en partes (en «Dividir») o quita hojas.`;
      lista.appendChild(li);
    }
  }

  /**
   * Lo que suele faltar en un expediente antes de exportarlo. Cada falta dice
   * a qué sección del panel ir a corregirla. Lo usa también la ruta del
   * expediente, para que las dos digan lo mismo.
   */
  function faltasParaExportar() {
    const faltas = [];
    const total = E.paginas.length;
    if (!total) return faltas;
    if (!totalFolios) faltas.push({ texto: 'no está foliado', seccion: 'foliar', paso: 'folios' });
    else {
      const sin = E.paginas.filter((p) => !p.sellos.some((x) => x.rol === 'folio'));
      // «No numerar la primera página» deja la primera sin folio a propósito
      const aProposito = sin.length === 1 && sin[0] === E.paginas[0];
      if (sin.length && !aProposito) {
        faltas.push({ texto: sin.length === 1 ? '1 hoja no tiene folio' : `${sin.length} hojas no tienen folio`, seccion: 'foliar', paso: 'folios' });
      }
    }
    if (!E.paginas.some((p) => p.sellos.some((x) => x.rol === 'firma'))) {
      faltas.push({ texto: 'no lleva ninguna firma ni sello', seccion: 'firmas', paso: 'firmas' });
    }
    const { blancas, giradas } = avisosRevision();
    const nb = activosEn(blancas, 'b').length;
    const ng = activosEn(giradas, 'g').filter((x) => !x.r.deLadoSinSentido).length;
    if (nb) faltas.push({ texto: nb === 1 ? 'tiene 1 hoja en blanco sin quitar' : `tiene ${nb} hojas en blanco sin quitar`, seccion: 'revisar', paso: 'revisar' });
    if (ng) faltas.push({ texto: ng === 1 ? '1 hoja está de lado o torcida' : `${ng} hojas están de lado o torcidas`, seccion: 'revisar', paso: 'revisar' });
    return faltas;
  }

  const CLAVE_AVISAR_EXPORTAR = 'grapa.avisar-exportar';
  const avisarAlExportar = () => { try { return localStorage.getItem(CLAVE_AVISAR_EXPORTAR) !== '0'; } catch (e) { return true; } };

  async function guardar() {
    if (!permitido('exportar')) return;
    if (!E.paginas.length) { G.aviso('No hay páginas para guardar.', 'error'); return; }
    // Antes de armar nada, lo que suele olvidarse: exportar sin foliar o sin
    // firmar obliga a repetirlo todo después. Se puede apagar en «Salida».
    const faltas = avisarAlExportar() ? faltasParaExportar() : [];
    if (faltas.length) {
      const r = await G.confirmar({
        titulo: 'Antes de exportar',
        mensaje: `«${nombreTablero(tableroActivo)}»:\n` + faltas.map((f) => '• ' + f.texto).join('\n')
          + '\n\n¿Lo exportas igual?',
        aceptar: 'Exportar igual',
        otro: 'Corregir primero',
      });
      if (!r) return;
      if (r === 'otro') { irASeccion(faltas[0].seccion); return; }
    }
    const t = tableroActivo;
    // armar el PDF necesita memoria: lo de los otros tableros se duerme ya
    dormirLosDeOtros(true);
    // la capa de espera se quita mientras se pregunta: se lleva la cuenta para
    // no descontarla dos veces al salir
    let esperando = false;
    const espera = (si, texto) => { if (si !== esperando) { G.cargando(si, texto); esperando = si; } };
    // el permiso de la carpeta vinculada, ahora que dura el clic
    await G.prepararCarpeta();
    let cancelado = false;
    let quitarCancelar = () => {};
    const alCancelar = new Promise((listo) => {
      quitarCancelar = G.ofrecerCancelar(() => { cancelado = true; listo(); }, G.cancelarTras);
    });
    espera(true, 'Armando el PDF…');
    const trabajo = (async () => {
      try {
        let bytes = await G.construirPdf(E.paginas, opcionesSalida(E.paginas));
        if (cancelado) return;
        // ¿cabe en el máximo? Si no, se dice ANTES de guardar, con el ajuste
        // que sí cabe ya armado
        const limite = limitePeso();
        if (limite && bytes.length > limite) {
          const modo = $('#pesoSalida').value;
          const informe = ultimoInforme;
          const { pesos, bytesDe } = await pesarAjustes(limite, { modo, bytes });
          const cabe = primeroQueCabe(pesos, limite);
          espera(false);
          pintarPesos();
          const ok = cabe
            ? await G.confirmar({
              titulo: 'No cabe en ' + enMb(limite),
              mensaje: `Con «${NOMBRE_PESO[modo]}» pesa ${enMb(bytes.length)}. Con «${NOMBRE_PESO[cabe]}» queda en ${enMb(pesos[cabe])} y sí cabe.`,
              aceptar: `Guardar con «${NOMBRE_PESO[cabe]}»`,
            })
            : await G.confirmar({
              titulo: 'No cabe en ' + enMb(limite),
              mensaje: `Pesa ${enMb(bytes.length)}, y ni con el ajuste más chico baja de ${enMb(Math.min(...Object.values(pesos)))}. Puedes dividirlo en partes en «Dividir».`,
              aceptar: 'Guardar igual', peligro: true,
            });
          if (!ok) { G.aviso('No se guardó nada.'); return; }
          espera(true, 'Guardando…');
          if (cabe) {
            if (cabe !== modo) usarPeso(cabe);
            bytes = bytesDe[cabe];
            ultimoInforme = null;
          } else ultimoInforme = informe;
        }
        const nombre = G.nombreSeguro($('#nombreSalida').value, 'documento-unido') + '.pdf';
        if (cancelado) return;
        G.progreso(G.carpeta && G.carpeta.actual() ? `Guardando en «${G.carpeta.nombre()}»…` : 'Descargando el PDF…');
        const r = await G.guardarArchivo(bytes, nombre, 'application/pdf');
        G.aviso(
          (r.estado === 'carpeta' ? `Guardado en «${G.carpeta.nombre()}» como ${r.nombre}`
            : r.estado === 'guardado' ? 'PDF guardado.' : 'Guardado cancelado.')
            + (r.estado === 'cancelado' ? '' : frasePeso()),
          r.estado === 'cancelado' ? '' : 'ok'
        );
        if (r.estado !== 'cancelado') {
          t.exportado = firmaPeso();       // para la ruta del expediente
          pintarRuta();
          // Mucha gente exporta y cierra: si el expediente no quedó guardado en
          // Pdflash, se dice ahora y se ofrece guardarlo de un clic.
          if (sinGuardar(t)) {
            G.aviso(estadoDe(t) === 'nuevo'
              ? 'El PDF ya está exportado, pero el expediente no está guardado en Pdflash: para retomarlo otro día, guárdalo.'
              : 'El PDF ya está exportado, pero los últimos cambios del expediente no están guardados en Pdflash.',
            'error', { texto: 'Guardar expediente', fn: () => guardarTablero(t) });
          }
        }
      } catch (e) {
        console.error(e);
        if (!cancelado) G.aviso('No se pudo guardar: ' + e.message, 'error');
      }
    })();
    try {
      await Promise.race([trabajo, alCancelar]);
    } finally {
      quitarCancelar();
      espera(false);
    }
    if (cancelado) {
      G.reanudarMiniaturas();
      G.aviso('Se canceló la exportación; tu trabajo sigue aquí. Si vuelve a quedarse parada, '
        + 'prueba con el peso «Original» o recarga la página con Ctrl+F5 (todo queda autoguardado).', 'error');
    }
  }

  async function entregarGrupos(grupos, prefijo) {
    const validos = grupos.filter((g) => g.length);
    if (!validos.length) { G.aviso('No hay páginas que dividir.', 'error'); return; }
    G.cargando(true, 'Dividiendo…');
    try {
      const base = G.nombreSeguro($('#nombreSalida').value, 'documento');
      const archivos = [];
      for (let i = 0; i < validos.length; i++) {
        $('#cargandoTexto').textContent = `Generando parte ${i + 1} de ${validos.length}…`;
        const bytes = await G.construirPdf(validos[i], opcionesSalida(validos[i]));
        archivos.push({
          bytes,
          nombre: validos.length === 1
            ? `${base}-${prefijo}.pdf`
            : `${base}-${prefijo}-${String(i + 1).padStart(2, '0')}.pdf`,
        });
      }
      const guardados = await G.entregarVarios(archivos, `${base}-${prefijo}.zip`, (i, total) => {
        $('#cargandoTexto').textContent = `Guardando archivo ${i + 1} de ${total}…`;
      });
      G.aviso(
        guardados === archivos.length
          ? `Listo: ${guardados} archivo(s).`
          : `Se guardaron ${guardados} de ${archivos.length} archivos.`,
        guardados ? 'ok' : ''
      );
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo dividir: ' + e.message, 'error');
    } finally {
      G.cargando(false);
    }
  }

  /* ---------- separar en otro PDF ----------
     Antes eran cuatro botones sueltos y había que adivinar qué hacía cada
     uno. Ahora se elige qué sacar y, antes de descargar, se lee en palabras
     qué va a salir: «Saldrán 3 PDF: hojas 1–2 · 3–5 · 6». */

  const modoDividir = () => (($$('input[name="divModo"]').find((r) => r.checked)) || {}).value || 'marcadas';

  /** «1, 2, 3, 5, 7, 8» → «1–3, 5, 7–8». */
  function rangosDeHojas(nums) {
    const out = [];
    for (let i = 0; i < nums.length; i++) {
      let j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      out.push(j > i ? `${nums[i]}–${nums[j]}` : String(nums[i]));
      i = j;
    }
    return out.join(', ');
  }

  /** Qué va a salir con lo elegido: los grupos de hojas y cómo decirlo. */
  function planDividir() {
    const modo = modoDividir();
    const pos = (p) => E.paginas.indexOf(p) + 1;
    const hojas = (n) => (n === 1 ? '1 hoja' : `${n} hojas`);
    if (!E.paginas.length) return { error: 'Primero abre un PDF.' };
    if (modo === 'marcadas') {
      const objs = seleccionadas();
      if (!objs.length) return { error: 'Marca las hojas que quieres sacar con la casilla de cada una (Ctrl+A las marca todas).' };
      return { grupos: [objs], prefijo: 'extraido', texto: `Saldrá 1 PDF con ${hojas(objs.length)}: ${rangosDeHojas(objs.map(pos))}.` };
    }
    if (modo === 'cortes') {
      const grupos = gruposPorMarcas().filter((g) => g.length);
      if (grupos.length < 2) return { error: 'Pulsa las tijeras entre dos hojas para marcar dónde cortar. Aparecen al pasar el ratón por el borde derecho de cada hoja.' };
      return { grupos, prefijo: 'parte', texto: `Saldrán ${grupos.length} PDF: ` + grupos.map((g) => (g.length === 1 ? 'hoja ' : 'hojas ') + rangosDeHojas(g.map(pos))).join(' · ') + '.' };
    }
    if (modo === 'rangos') {
      const txt = $('#divRangos').value.trim();
      if (!txt) return { error: 'Escribe las hojas de cada PDF, por ejemplo: 1-3, 5, 8-10' };
      const grupos = parsearRangos(txt, E.paginas.length);
      if (!grupos.length) return { error: `No entendí «${txt}». Usa números de 1 a ${E.paginas.length}, por ejemplo: 1-3, 5, 8-10` };
      return { grupos, prefijo: 'rango', texto: `Saldrán ${grupos.length} PDF: ` + grupos.map((g) => (g.length === 1 ? 'hoja ' : 'hojas ') + rangosDeHojas(g.map(pos))).join(' · ') + '.' };
    }
    return { grupos: E.paginas.map((p) => [p]), prefijo: 'pag', texto: `Saldrán ${E.paginas.length} PDF, uno por cada hoja.` };
  }

  function pintarDividir() {
    const caja = $('#divResultado');
    if (!caja) return;
    const modo = modoDividir();
    document.body.classList.toggle('modo-cortes', modo === 'cortes' && !!$('.bloque[data-bloque="dividir"].abierto'));
    $('#campoRangos').hidden = modo !== 'rangos';
    const plan = planDividir();
    caja.textContent = plan.error || plan.texto;
    caja.classList.toggle('falta', !!plan.error);
    $('#btnDividirHacer').disabled = !!plan.error;
    $('#txtDividirHacer').textContent = plan.grupos && plan.grupos.length > 1 ? `Descargar los ${plan.grupos.length} PDF` : 'Descargar el PDF';
    $('#btnQuitarCortes').hidden = !(modo === 'cortes' && E.paginas.some((p) => p.corte));
  }

  function conectarDividir() {
    $$('input[name="divModo"]').forEach((r) => r.addEventListener('change', () => {
      pintarDividir();
      if (r.value === 'rangos' && r.checked) $('#divRangos').focus();
    }));
    $('#divRangos').addEventListener('input', pintarDividir);
    $('#divRangos').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') $('#btnDividirHacer').click(); });
    $('#btnDividirHacer').addEventListener('click', () => {
      const plan = planDividir();
      if (plan.error) { G.aviso(plan.error, 'error'); return; }
      entregarGrupos(plan.grupos, plan.prefijo);
    });
    $('#btnQuitarCortes').addEventListener('click', () => {
      marcar();
      E.paginas.forEach((p) => { p.corte = false; });
      pintar();
    });
    // marcar o desmarcar hojas no siempre repinta todo: el resumen se pone al día igual
    // (en fase de captura: la casilla de cada hoja no deja subir su clic)
    ['click', 'change', 'keyup'].forEach((t) => $('#rejilla').addEventListener(t, () => setTimeout(pintarDividir, 0), true));
    document.addEventListener('keyup', () => setTimeout(pintarDividir, 0));
  }

  function gruposPorMarcas() {
    const grupos = [[]];
    E.paginas.forEach((p) => {
      grupos[grupos.length - 1].push(p);
      if (p.corte) grupos.push([]);
    });
    return grupos;
  }

  function parsearRangos(txt, total) {
    const grupos = [];
    String(txt).split(',').forEach((trozo) => {
      const t = trozo.trim();
      if (!t) return;
      const m = /^(\d+)\s*(?:-\s*(\d+))?$/.exec(t);
      if (!m) return;
      let a = parseInt(m[1], 10);
      let b = m[2] ? parseInt(m[2], 10) : a;
      if (a > b) { const c = a; a = b; b = c; }
      a = Math.max(1, a); b = Math.min(total, b);
      if (a > total || b < 1) return;
      grupos.push(E.paginas.slice(a - 1, b));
    });
    return grupos;
  }

  /* =========================================================
     TABLEROS
     Hasta quince expedientes abiertos a la vez, cada uno en su pestaña, para
     avanzar con varios en paralelo. Cada tablero tiene lo suyo: sus hojas,
     paquetes, selección, deshacer, el expediente que se está editando, los
     campos del archivo de salida y su propio autoguardado.
     Se comparten los PDF de origen, las firmas y sellos, la lista de
     guardados y las preferencias.

     Solo hay UNA pantalla de trabajo: al cambiar de tablero, el estado vivo
     (E y las variables de este archivo) se guarda en el tablero que se deja
     y se carga el del que se abre. Así todo el programa sigue leyendo E como
     siempre y no hay que enseñarle a ningún módulo qué es un tablero.
     ========================================================= */
  // uno por pestaña, distinguibles entre sí y legibles en los dos temas
  const COLORES_TABLERO = ['#e0532f', '#2f6fed', '#1f9d64', '#8b5cf6', '#d4930d',
    '#0e9fa5', '#d6336c', '#64748b', '#a3652f', '#4f46e5',
    '#65a30d', '#c026d3', '#0284c7', '#be123c', '#b45309'];
  const colorDe = (t) => COLORES_TABLERO[(t.slot - 1) % COLORES_TABLERO.length];
  const CAMPOS_TABLERO = ['nombreSalida', 'metaTitulo', 'metaAutor', 'guardarNombre', 'divRangos'];

  function leerCampos() {
    const c = {};
    CAMPOS_TABLERO.forEach((id) => { const el = $('#' + id); if (el) c[id] = el.value; });
    return c;
  }
  function escribirCampos(c) {
    CAMPOS_TABLERO.forEach((id) => {
      const el = $('#' + id);
      if (el) el.value = c && c[id] != null ? c[id] : (id === 'nombreSalida' ? 'documento-unido' : '');
    });
  }

  /** Lo que tiene un tablero ahora: lo vivo si es el que se ve, lo guardado si no. */
  function datosDe(t) {
    if (t === tableroActivo) {
      return { paginas: E.paginas, paquetes: E.paquetes, seleccion: E.seleccion, expediente: expedienteAbierto,
        nombreManual, campos: leerCampos(), historial };
    }
    return { paginas: t.paginas, paquetes: t.paquetes, seleccion: t.seleccion, expediente: t.expedienteAbierto,
      nombreManual: t.nombreManual, campos: t.campos, historial: t.historial };
  }

  function crearTablero() {
    if (tableros.length >= MAX_TABLEROS) return null;
    const usados = new Set(tableros.map((t) => t.slot));
    let slot = 1;
    while (usados.has(slot)) slot++;
    const t = {
      id: 't' + (++contadorTablero),
      slot,                        // su color y su clave de autoguardado
      paginas: [], paquetes: new Map(), seleccion: new Set(), ancla: null,
      historial: { atras: [], adelante: [] },
      vista: 'hojas', paqueteAbierto: null,
      expedienteAbierto: null, nombreManual: false,
      campos: {}, scroll: 0,
      firmaGuardada: null,         // cómo estaba lo último que se guardó con nombre
      firmaActual: '',             // cómo está ahora (se calcula al dejarlo)
      guardadoEn: null,
      desfasado: false,            // otra ventana lo guardó después de abrirlo aquí
      aparcado: null,              // el expediente que se soltó al vaciarlo (vuelve con Ctrl+Z)
      autoEscrito: false,          // ya dejó un autoguardado en la base
      sinGuardarDesde: 0,          // desde cuándo tiene cambios sin guardar
      recordado: false,            // ya se le recordó que no está guardado
    };
    tableros.push(t);
    return t;
  }

  function volcarEnTablero(t) {
    t.paginas = E.paginas;
    t.paquetes = E.paquetes;
    t.seleccion = E.seleccion;
    t.ancla = E.ancla;
    t.historial = { atras: historial.atras, adelante: historial.adelante };
    t.vista = vista;
    t.paqueteAbierto = paqueteAbierto;
    t.expedienteAbierto = expedienteAbierto;
    t.nombreManual = nombreManual;
    t.campos = leerCampos();
    t.scroll = $('#lienzo').scrollTop;
    t.firmaActual = firmaTrabajo(E.paginas, E.paquetes);
  }

  function cargarDeTablero(t) {
    E.paginas = t.paginas;
    E.paquetes = t.paquetes;
    E.seleccion = t.seleccion;
    E.ancla = t.ancla;
    historial.atras = t.historial.atras;
    historial.adelante = t.historial.adelante;
    vista = t.vista;
    paqueteAbierto = t.paqueteAbierto;
    expedienteAbierto = t.expedienteAbierto;
    nombreManual = t.nombreManual;
    escribirCampos(t.campos);
  }

  /** Lo que identifica el contenido de un tablero, sin los identificadores de sesión. */
  function firmaTrabajo(paginas, paquetes) {
    return JSON.stringify([
      paginas.map((p) => [p.fuenteId, p.indice, p.giro, p.enderezo || 0, p.paqueteId, !!p.corte, p.sellos]),
      Array.from(paquetes.values()).map((q) => [q.id, q.nombre, q.color]),
    ]);
  }

  /** 'vacio' · 'nuevo' (sin guardar nunca) · 'sucio' (cambió desde que se guardó) · 'guardado'. */
  function estadoDe(t) {
    const d = datosDe(t);
    if (!d.paginas.length) return 'vacio';
    if (!d.expediente) return 'nuevo';
    const ahora = t === tableroActivo ? firmaTrabajo(d.paginas, d.paquetes) : t.firmaActual;
    return ahora === t.firmaGuardada ? 'guardado' : 'sucio';
  }
  /** ¿Se pierde algo si se cierra? Un tablero en blanco o ya guardado, no. */
  const sinGuardar = (t) => { const e = estadoDe(t); return e === 'nuevo' || e === 'sucio'; };

  function nombreTablero(t) {
    const d = datosDe(t);
    if (d.expediente && d.expediente.nombre) return d.expediente.nombre;
    return nombreDeLaBase(d.paginas, d.paquetes) || 'Tablero en blanco';
  }

  /**
   * Cómo se llama el documento base: el de abajo, que lleva el folio 1. Es
   * el nombre de su PAQUETE, no el del archivo de la última hoja: con este,
   * añadir un anexo al final con el «＋» rebautizaba el tablero y el PDF de
   * salida como «Anexo». Y si se renombró el paquete, manda ese nombre.
   */
  function nombreDeLaBase(paginas, paquetes) {
    const base = paginas[paginas.length - 1];
    if (!base) return '';
    const paq = paquetes && paquetes.get(base.paqueteId);
    // lo traído de Drive se llama como su expediente («EXP 901 - …»), no como
    // el postor que haya quedado abajo
    if (paq && paq.deDrive && paq.deDrive.expediente) return paq.deDrive.expediente;
    if (paq && paq.nombre) return paq.nombre;
    const f = E.fuentes.get(base.fuenteId);
    return f ? f.nombre : '';
  }
  const numeroDe = (t) => tableros.indexOf(t) + 1;

  /** Lo que hay que parar o soltar antes de mostrar otro tablero. */
  function prepararCambio() {
    if (lector.abierto) cerrarLector();
    if (capturando) alternarCaptura(false);
    if (revision.corriendo) revision.corriendo.cancelada = true;
    busqueda.turno++;
    busqueda.actual = -1;
    calculoPeso = null;
    ultimoInforme = null;
    destinoCarga = null;
    // lo que dicen los paneles de Revisar es de las hojas del tablero que se deja
    $('#formatosResultado').hidden = true;
    if (!ubicacion.corriendo) $('#formatosEstado').textContent = '';
    $('#revisarEstado').textContent = '';
  }

  /**
   * Cambia de tablero. No lo hace con una carga a medias ni con una ventana
   * abierta encima (firma, captura…): lo que se está haciendo caería en el
   * tablero equivocado. «interno» es para lo que lo pide el propio programa.
   */
  function activarTablero(id, opciones) {
    const t = tableros.find((x) => x.id === id);
    if (!t || t === tableroActivo) return false;
    if (!(opciones && opciones.interno)) {
      if (contadorCarga > 0 || $$('.modal:not([hidden])').length) return false;
    }
    adelantarAutoguardado();
    prepararCambio();
    volcarEnTablero(tableroActivo);
    tableroActivo = t;
    cargarDeTablero(t);
    pintar();
    pintarTableros();
    const donde = t.scroll;
    requestAnimationFrame(() => { $('#lienzo').scrollTop = donde; });
    marcarGuardadosAbiertos();
    return true;
  }

  /**
   * Antes de soltar lo de un tablero sin guardar: «Guardar y …», «… sin
   * guardar» o «Cancelar». Devuelve true si se puede seguir. Antes solo se
   * podía elegir entre perder lo hecho o volver atrás a guardarlo a mano.
   */
  async function ofrecerGuardar(t, que) {
    if (!sinGuardar(t)) return true;
    const nombre = nombreTablero(t);
    const nunca = estadoDe(t) === 'nuevo';
    const r = await G.confirmar({
      titulo: nunca ? 'Este expediente no está guardado' : 'Hay cambios sin guardar',
      mensaje: (nunca
        ? `«${nombre}» todavía no se ha guardado nunca.`
        : `«${nombre}» tiene cambios que no has guardado.`)
        + ` Si ${que.verbo} sin guardar, se pierden.`,
      aceptar: `Guardar y ${que.accion}`,
      otro: `${que.Accion} sin guardar`,
      otroPeligro: true,
    });
    if (!r) return false;
    if (r === 'otro') return true;
    // se guarda desde su propio tablero, que es lo que sabe guardar Pdflash
    if (t !== tableroActivo) activarTablero(t.id, { interno: true });
    return guardarExpedienteActual();
  }

  async function cerrarTablero(id) {
    const t = tableros.find((x) => x.id === id);
    if (!t || tableros.length < 2) return;
    if (!(await ofrecerGuardar(t, { verbo: 'lo cierras', accion: 'cerrar', Accion: 'Cerrar' }))) return;
    if (!tableros.includes(t) || tableros.length < 2) return;
    const i = tableros.indexOf(t);
    if (t === tableroActivo) {
      const vecino = tableros[i + 1] || tableros[i - 1];
      clearTimeout(relojAuto);
      relojAuto = null;
      prepararCambio();
      tableros.splice(i, 1);
      tableroActivo = vecino;
      cargarDeTablero(vecino);
      pintar();
      pintarTableros();
      const donde = vecino.scroll;
      requestAnimationFrame(() => { $('#lienzo').scrollTop = donde; });
    } else {
      tableros.splice(i, 1);
    }
    await borrarAutoguardado(t);
    soltarFuentesSinUso();
    pintarTableros();
    marcarGuardadosAbiertos();
  }

  /** Otro tablero en blanco; si ya están todos en uso, vacía el que se ve. */
  async function nuevoTablero() {
    // si ya hay uno en blanco, se va a ese: no hace falta otra pestaña vacía
    const enBlanco = tableros.find((x) => !datosDe(x).paginas.length);
    if (enBlanco) {
      if (enBlanco !== tableroActivo) activarTablero(enBlanco.id);
      else G.aviso('Este tablero ya está en blanco: arrastra aquí los PDF del otro expediente.', 'ok');
      return;
    }
    const t = crearTablero();
    if (t) { activarTablero(t.id, { interno: true }); return; }
    await empezarDeCero();
  }

  /**
   * Abre un expediente guardado. Solo puede estar abierto en UN tablero: si ya
   * lo está, se va a ese. Si no, va al tablero actual cuando está en blanco, a
   * otro tablero en blanco si lo hay, a uno nuevo si hay sitio, y si están los
   * tres en uso pregunta antes de pisar.
   */
  async function abrirEnTablero(r) {
    const abierto = tableros.find((t) => { const d = datosDe(t); return d.expediente && d.expediente.id === r.id; });
    if (abierto) {
      activarTablero(abierto.id);
      G.aviso(`«${r.nombre}» ya estaba abierto en el tablero ${numeroDe(abierto)}.`, 'ok');
      return;
    }
    // ¿abierto en otra ventana (otra pestaña de Pdflash)?
    const fuera = (await abiertosFuera()).get(r.id);
    if (fuera) {
      pedirAVentana(fuera.ventana, { tipo: 'mostrar', id: r.id }, 1500);
      const q = await G.confirmar({
        titulo: 'Ya está abierto en otra ventana',
        mensaje: `«${r.nombre}» ya está abierto en otra pestaña de Pdflash, en el tablero ${fuera.tablero}. `
          + 'Esa pestaña ahora empieza con 👉.\n\nPuedes seguir allí, o traerlo a esta ventana: allí se cierra '
          + '(si tiene cambios sin guardar, se te avisa y no se toca nada).',
        aceptar: 'Traerlo aquí',
        otro: 'Sigo en la otra',
      });
      if (q !== true) return;
      G.cargando(true, 'Trayéndolo de la otra ventana…');
      let resp = null;
      try { resp = await pedirAVentana(fuera.ventana, { tipo: 'soltar', id: r.id }, 10000); } finally { G.cargando(false); }
      if (!resp) {
        G.aviso('La otra ventana de Pdflash no contestó. Ve a esa pestaña (la que empieza con 👉) y sigue allí, o ciérrala y vuelve a abrirlo aquí.', 'error');
        return;
      }
      if (!resp.ok) {
        G.aviso(resp.motivo === 'sin-guardar'
          ? `En la otra ventana «${r.nombre}» tiene cambios sin guardar, así que no se tocó. Ve a esa pestaña (la que empieza con 👉), guárdalo, y vuelve a abrirlo aquí.`
          : 'La otra ventana está ocupada ahora mismo; prueba otra vez en unos segundos.', 'error');
        return;
      }
      // lo último que se guardó allí
      try { r = (await G.bd.leerExpediente(r.id)) || r; } catch (e) { /* se abre lo que había */ }
    }
    if (!E.paginas.length) { await restaurarExpediente(r); return; }
    // un tablero en blanco que ya esté abierto se aprovecha antes que ocupar otro sitio
    const enBlanco = tableros.find((t) => t !== tableroActivo && !datosDe(t).paginas.length);
    if (enBlanco) {
      activarTablero(enBlanco.id, { interno: true });
      await restaurarExpediente(r);
      return;
    }
    const nuevo = crearTablero();
    if (nuevo) {
      activarTablero(nuevo.id, { interno: true });
      await restaurarExpediente(r);
      return;
    }
    // Con todos en uso se reemplaza el que se ve. Si tiene algo sin guardar,
    // se ofrece guardarlo antes; si ya está guardado, se pregunta igual.
    const actual = tableroActivo;
    if (sinGuardar(actual)) {
      if (!(await ofrecerGuardar(actual, { verbo: 'lo reemplazas', accion: 'reemplazar', Accion: 'Reemplazar' }))) return;
    } else {
      const sigue = await G.confirmar({
        titulo: 'Abrir este expediente',
        mensaje: `Los ${MAX_TABLEROS} tableros están en uso. Se reemplaza lo del tablero ${numeroDe(actual)} `
          + `(«${nombreTablero(actual)}», que está guardado) por «${r.nombre}».`,
        aceptar: 'Reemplazar',
      });
      if (!sigue) return;
    }
    if (actual !== tableroActivo) activarTablero(actual.id, { interno: true });
    await restaurarExpediente(r);
  }

  /**
   * Guarda lo del tablero que se ve: actualiza su guardado, o lo guarda con
   * nombre si es nuevo. Devuelve true si quedó guardado.
   */
  async function guardarExpedienteActual() {
    if (!permitido('expedientes')) return false;
    if (!E.paginas.length) { G.aviso('No hay nada que guardar todavía.', 'error'); return false; }
    if (expedienteAbierto) return actualizarGuardado();
    const nombre = await G.pedirTexto({
      titulo: 'Guardar el expediente',
      mensaje: 'Ponle un nombre para reconocerlo en la lista de guardados. Se guarda en este navegador.',
      valor: nombreDelTrabajo() || '',
    });
    if (!nombre) return false;
    $('#guardarNombre').value = nombre;
    return guardarComoNuevo();
  }

  /** Lo recién guardado es lo que hay ahora en el tablero que se ve. */
  function marcarGuardado() {
    const t = tableroActivo;
    t.firmaGuardada = firmaTrabajo(E.paginas, E.paquetes);
    t.guardadoEn = Date.now();
    t.desfasado = false;
    t.aparcado = null;
    t.sinGuardarDesde = 0;
    t.recordado = false;
    pintarTableros();
  }

  /** Suelta de la memoria los PDF de origen que ya no usa ningún tablero (ni su deshacer). */
  function soltarFuentesSinUso() {
    const usadas = new Set();
    tableros.forEach((t) => {
      const d = datosDe(t);
      d.paginas.forEach((p) => usadas.add(p.fuenteId));
      [].concat(d.historial.atras, d.historial.adelante).forEach((txt) => {
        for (const m of String(txt).matchAll(/"fuenteId":"([^"]+)"/g)) usadas.add(m[1]);
      });
    });
    const sueltas = [];
    E.fuentes.forEach((f, id) => { if (!usadas.has(id)) sueltas.push(id); });
    if (!sueltas.length) return;
    sueltas.forEach((id) => {
      const f = E.fuentes.get(id);
      E.fuentes.delete(id);
      try { if (f && f.doc && f.doc.destroy) f.doc.destroy(); } catch (e) {}
    });
    G.olvidarDocs();
    G.olvidarBusqueda(sueltas);
    if (G.olvidarLecturas) G.olvidarLecturas(sueltas);
  }

  /* ---------- dormir los PDF de los tableros que no se ven ----------
     Cada PDF abierto tiene su copia en el lector de pdf.js, y con muchos
     tableros de escaneos el navegador se quedaba sin memoria: todo iba
     lento y exportar podía no terminar. Cada tanto, los PDF que solo usan
     otros tableros (y que nadie tocó en el último medio minuto) se duermen;
     al volver a ese tablero se despiertan solos al pedir la primera hoja.
     Mientras hay un trabajo largo en marcha no se duerme nada: puede estar
     leyendo los escaneos de otro tablero. */
  const DORMIR_CADA = 15000;
  /** `ya`: sin esperar el medio minuto (antes de exportar, por ejemplo). */
  function dormirLosDeOtros(ya) {
    if (G.trabajando && G.trabajando()) return;
    const enUso = new Set(E.paginas.map((p) => p.fuenteId));
    E.fuentes.forEach((f, id) => { if (!enUso.has(id)) G.dormirFuente(id, ya === true); });
  }
  G.dormirLosDeOtros = dormirLosDeOtros;   // para las pruebas
  setInterval(dormirLosDeOtros, DORMIR_CADA);

  /* ---------------- enviar hojas a otro tablero ---------------- */
  /**
   * Copia (o mueve) las hojas marcadas a otro tablero. Los folios no viajan:
   * se numeraban dentro del expediente de origen y allí tienen otro sitio;
   * las firmas y los sellos sí.
   */
  function enviarHojas(destinoId, mover) {
    const t = tableros.find((x) => x.id === destinoId);
    const objs = seleccionadas();
    if (!t || t === tableroActivo) return;
    if (!objs.length) { G.aviso('Marca primero las hojas que quieres enviar.', 'error'); return; }
    const origen = nombreTablero(tableroActivo);
    // el deshacer del tablero de destino también las quita
    t.historial.atras.push(instantanea(t.paginas, t.seleccion, t.paquetes));
    if (t.historial.atras.length > 60) t.historial.atras.shift();
    t.historial.adelante = [];

    contadorPaquete++;
    // A un tablero en blanco llegan como su documento base: con el nombre de
    // lo que se manda, no «De …», que pasaría a ser el nombre del tablero y
    // del PDF de salida.
    const base = !t.paginas.length && E.paquetes.get(objs[objs.length - 1].paqueteId);
    const paq = {
      id: 'q' + contadorPaquete + '-' + Date.now().toString(36),
      nombre: base ? base.nombre : G.nombreSeguro('De ' + origen, 'Hojas enviadas'),
      color: COLORES_PAQUETE[(contadorPaquete - 1) % COLORES_PAQUETE.length],
    };
    t.paquetes.set(paq.id, paq);
    const copias = objs.map((p) => {
      const c = JSON.parse(JSON.stringify(p));
      c.uid = G.nuevoUid();
      c.paqueteId = paq.id;
      c.sellos = (c.sellos || []).filter((x) => x.rol !== 'folio');
      return c;
    });
    t.paginas = copias.concat(t.paginas);     // encima, como al grapar sobre un expediente
    t.seleccion = new Set(copias.map((c) => c.uid));
    t.paqueteAbierto = null;                  // si estaba dentro de un paquete, no vería lo que llega
    t.firmaActual = firmaTrabajo(t.paginas, t.paquetes);
    autoguardarTablero(t);

    if (mover) { marcar(); eliminar(objs); }
    G.aviso(`${objs.length} hoja(s) ${mover ? 'movida(s)' : 'copiada(s)'} al tablero ${numeroDe(t)} `
      + `(«${nombreTablero(t)}»). Ctrl+Z allí las quita.`, 'ok');
    pintarTableros();
    const el = $(`.tablero[data-id="${t.id}"]`);
    if (el) { el.classList.remove('recibe'); void el.offsetWidth; el.classList.add('recibe'); }
  }

  /* ---------- el mismo expediente en otra ventana de Pdflash ----------
     Un expediente guardado solo puede estar abierto en un tablero, pero eso
     solo se miraba en ESTA ventana: con dos pestañas de Pdflash, abrirlo en
     la otra hacía una segunda copia, y la que se guardaba última pisaba a la
     primera. Cada ventana anota en el navegador qué expedientes tiene
     abiertos y en qué tablero. Al abrir uno se mira ahí y, si está en otra,
     se dice, esa otra lo pone a la vista y marca su pestaña con 👉, y se
     ofrece traerlo (allí se cierra, si no tiene cambios sin guardar). */
  const CLAVE_ABIERTOS = 'pdflash.abiertos:';
  let anotadoAbiertos = null;
  function anotarAbiertos() {
    const items = [];
    tableros.forEach((t) => {
      const d = datosDe(t);
      if (d.expediente) items.push({ id: d.expediente.id, nombre: d.expediente.nombre, tablero: numeroDe(t) });
    });
    const txt = JSON.stringify(items);
    if (txt === anotadoAbiertos) return;
    anotadoAbiertos = txt;
    try { localStorage.setItem(CLAVE_ABIERTOS + G.ventana.id(), txt); } catch (e) { /* sin almacenamiento: solo esta ventana */ }
  }
  window.addEventListener('pagehide', () => {
    try { localStorage.removeItem(CLAVE_ABIERTOS + G.ventana.id()); } catch (e) { /* nada que quitar */ }
    anotadoAbiertos = null;
  });
  window.addEventListener('pageshow', (ev) => { if (ev.persisted) anotarAbiertos(); });

  /** Los expedientes abiertos en las OTRAS ventanas vivas: Map id → {ventana, tablero, nombre}. */
  async function abiertosFuera() {
    const fuera = new Map();
    let vivas;
    try { vivas = await G.ventana.vivas(); } catch (e) { return fuera; }
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(CLAVE_ABIERTOS)) continue;
        const ventana = k.slice(CLAVE_ABIERTOS.length);
        if (ventana === G.ventana.id()) continue;
        // de una ventana que se cerró sin avisar: se limpia
        if (!vivas.has(ventana)) { localStorage.removeItem(k); continue; }
        (JSON.parse(localStorage.getItem(k) || '[]') || []).forEach((x) => {
          if (x && x.id && !fuera.has(x.id)) fuera.set(x.id, Object.assign({ ventana }, x));
        });
      }
    } catch (e) { /* sin almacenamiento */ }
    return fuera;
  }

  let canalVentanas = null;
  try { if ('BroadcastChannel' in window) canalVentanas = new BroadcastChannel('pdflash-ventanas'); } catch (e) { canalVentanas = null; }
  const respuestas = new Map();
  /** Le pide algo a otra ventana y espera su respuesta (null si no contesta a tiempo). */
  function pedirAVentana(ventana, msg, espera) {
    if (!canalVentanas) return Promise.resolve(null);
    const n = Math.random().toString(36).slice(2) + Date.now().toString(36);
    return new Promise((listo) => {
      const reloj = setTimeout(() => { respuestas.delete(n); listo(null); }, espera);
      respuestas.set(n, (r) => { clearTimeout(reloj); listo(r); });
      canalVentanas.postMessage(Object.assign({ n, de: G.ventana.id(), para: ventana }, msg));
    });
  }
  // 👉 delante del título mientras esta ventana no está al frente: «lo que buscas está aquí»
  let llamado = false;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && llamado) { llamado = false; pintarCabeceraYEstado(); }
  });
  if (canalVentanas) {
    canalVentanas.onmessage = async (ev) => {
      const m = ev.data || {};
      if (m.para !== G.ventana.id()) return;
      if (m.tipo === 'respuesta') {
        const fn = respuestas.get(m.n);
        if (fn) { respuestas.delete(m.n); fn(m); }
        return;
      }
      const responder = (extra) => canalVentanas.postMessage(Object.assign({ tipo: 'respuesta', n: m.n, de: G.ventana.id(), para: m.de }, extra));
      const t = tableros.find((x) => { const d = datosDe(x); return d.expediente && d.expediente.id === m.id; });
      if (m.tipo === 'mostrar') {
        if (t) {
          if (t !== tableroActivo && !(G.trabajando && G.trabajando())) activarTablero(t.id, { interno: true });
          if (document.hidden) llamado = true;
          pintarCabeceraYEstado();
          G.aviso(`Desde otra ventana de Pdflash buscaron «${nombreTablero(t)}»: está aquí, en el tablero ${numeroDe(t)}.`, 'ok');
        }
        responder({ ok: !!t });
        return;
      }
      if (m.tipo === 'soltar') {
        if (!t) { responder({ ok: true }); return; }
        const nombre = nombreTablero(t);
        if (sinGuardar(t)) {
          if (document.hidden) llamado = true;
          pintarCabeceraYEstado();
          G.aviso(`Otra ventana de Pdflash quiere abrir «${nombre}», pero aquí tiene cambios sin guardar. Guárdalo aquí y vuelve a abrirlo allí, o sigue aquí.`, 'error');
          responder({ ok: false, motivo: 'sin-guardar' });
          return;
        }
        if (G.trabajando && G.trabajando()) { responder({ ok: false, motivo: 'ocupado' }); return; }
        if (tableros.length > 1) await cerrarTablero(t.id);
        else await empezarDeCero({ sinPreguntar: true });
        G.aviso(`«${nombre}» se pasó a otra ventana de Pdflash.`, 'ok');
        responder({ ok: true });
      }
    };
  }

  /* ---------------- sincronía entre tableros y ventanas ---------------- */
  /** Cambia el nombre en todo tablero que tenga abierto ese expediente. */
  function renombrarEnTableros(id, nombre) {
    tableros.forEach((t) => {
      const e = t === tableroActivo ? expedienteAbierto : t.expedienteAbierto;
      if (e && e.id === id) e.nombre = nombre;
    });
    actualizarEstadoGuardado();
    sincronizarNombreSalida();
    pintarTableros();
  }

  /** Si se borró de la lista, el tablero que lo tenía abierto pasa a ser uno sin guardar. */
  function olvidarEnTableros(id) {
    tableros.forEach((t) => {
      const e = t === tableroActivo ? expedienteAbierto : t.expedienteAbierto;
      if (!e || e.id !== id) return;
      if (t === tableroActivo) expedienteAbierto = null; else t.expedienteAbierto = null;
      t.firmaGuardada = null;
    });
    tableros.forEach((t) => { if (t.aparcado && t.aparcado.expediente.id === id) t.aparcado = null; });
    actualizarEstadoGuardado();
    sincronizarNombreSalida();
    pintarTableros();
  }

  /** En la lista de guardados, dice cuáles están abiertos y en qué tablero. */
  function marcarGuardadosAbiertos() {
    $$('#listaGuardados li[data-id]').forEach((li) => {
      const t = tableros.find((x) => { const d = datosDe(x); return d.expediente && d.expediente.id === li.dataset.id; });
      li.classList.toggle('actual', !!t && t === tableroActivo);
      li.classList.toggle('en-otro', !!t && t !== tableroActivo);
      let chip = li.querySelector('.guardado-tablero');
      if (!t) { if (chip) chip.remove(); } else {
        if (!chip) {
          chip = document.createElement('span');
          chip.className = 'guardado-tablero';
          li.querySelector('.guardado-datos').appendChild(chip);
        }
        chip.textContent = 'Tablero ' + numeroDe(t);
        chip.style.setProperty('--color-tablero', colorDe(t));
      }
      const abrir = li.querySelector('.guardado-abrir');
      if (abrir) abrir.textContent = t ? (t === tableroActivo ? 'Abierto' : 'Ir al tablero ' + numeroDe(t)) : 'Abrir';
      li.classList.toggle('en-otra-ventana', false);
    });
    // y los que están abiertos en otra ventana de Pdflash
    abiertosFuera().then((fuera) => {
      $$('#listaGuardados li[data-id]').forEach((li) => {
        const f = fuera.get(li.dataset.id);
        if (!f || li.classList.contains('actual') || li.classList.contains('en-otro')) return;
        li.classList.add('en-otra-ventana');
        let chip = li.querySelector('.guardado-tablero');
        if (!chip) {
          chip = document.createElement('span');
          chip.className = 'guardado-tablero';
          li.querySelector('.guardado-datos').appendChild(chip);
        }
        chip.textContent = 'En otra ventana';
        chip.title = `Abierto en otra pestaña de Pdflash, en el tablero ${f.tablero}`;
        chip.style.setProperty('--color-tablero', 'var(--texto-3)');
        const abrir = li.querySelector('.guardado-abrir');
        if (abrir) abrir.textContent = 'Ver';
      });
    });
  }
  // otra ventana abrió o cerró un expediente: la lista lo dice al momento
  window.addEventListener('storage', (ev) => {
    if (ev.key && ev.key.startsWith(CLAVE_ABIERTOS)) marcarGuardadosAbiertos();
  });

  /** Otra ventana de Pdflash guardó, renombró o borró un expediente. */
  function alCambioDeOtraVentana(msg) {
    pintarGuardados();
    const t = tableros.find((x) => { const d = datosDe(x); return d.expediente && d.expediente.id === msg.id; });
    if (!t) return;
    if (msg.op === 'renombrar') { renombrarEnTableros(msg.id, msg.nombre); return; }
    if (msg.op === 'borrar') {
      olvidarEnTableros(msg.id);
      G.aviso('Ese expediente se borró desde otra ventana. Lo que tienes aquí queda sin guardar.', 'error');
      return;
    }
    if (msg.op === 'guardar') {
      t.desfasado = true;
      G.aviso(`«${msg.nombre || nombreTablero(t)}» se guardó desde otra ventana. Si lo actualizas aquí, pisarás ese cambio.`, 'error');
    }
  }

  /* ---------------- las pestañas ---------------- */
  let relojPestanas = null;
  let pestanaEnMovimiento = null;   // la que se está arrastrando para cambiarla de sitio
  /** Tras cada pintada, y sin apurar: no hace falta rehacer las pestañas por cada gesto. */
  function programarPestanas() {
    clearTimeout(relojPestanas);
    relojPestanas = setTimeout(pintarTableros, 120);
  }

  function pintarTableros() {
    const lista = $('#tablerosLista');
    if (!lista) return;
    // con una pestaña a medio arrastrar no se rehace la tira: se perdería el
    // arrastre. Se pinta al soltarla.
    if (pestanaEnMovimiento) return;
    lista.innerHTML = '';
    let activa = null;
    tableros.forEach((t) => {
      const d = datosDe(t);
      const estado = estadoDe(t);
      const el = document.createElement('div');
      // «est-»: «vacio» ya es la clase de la pantalla «Aún no hay páginas»
      el.className = 'tablero est-' + estado + (t === tableroActivo ? ' activo' : '');
      el.dataset.id = t.id;
      el.setAttribute('role', 'tab');
      el.setAttribute('aria-selected', t === tableroActivo ? 'true' : 'false');
      el.tabIndex = 0;
      el.style.setProperty('--color-tablero', colorDe(t));
      const nombre = nombreTablero(t);
      const n = numeroDe(t);
      el.title = `Tablero ${n} · ${nombre} · `
        + (estado === 'vacio' ? 'en blanco' : estado === 'guardado' ? 'guardado'
          : estado === 'nuevo' ? 'nunca guardado' : 'con cambios sin guardar')
        + (d.paginas.length ? ` · ${d.paginas.length} ${d.paginas.length === 1 ? 'hoja' : 'hojas'}` : '')
        + (n <= 10 ? ` · Alt+${n % 10}` : '')
        + (tableros.length > 1 ? ' · Arrástrala para cambiarla de sitio' : '')
        + ' · Clic derecho: ver el nombre completo y copiarlo';

      const punto = document.createElement('span');
      punto.className = 'tablero-punto';
      const nom = document.createElement('span');
      nom.className = 'tablero-nombre';
      nom.textContent = nombreCorto(nombre, 30);
      const meta = document.createElement('span');
      meta.className = 'tablero-meta';
      meta.textContent = d.paginas.length ? d.paginas.length + (d.paginas.length === 1 ? ' hoja' : ' hojas') : '';
      el.append(punto, nom, meta);

      const marca = document.createElement('span');
      marca.className = 'tablero-estado';
      marca.title = estado === 'guardado' ? 'Guardado' : 'Sin guardar';
      el.appendChild(marca);

      if (tableros.length > 1) {
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'tablero-cerrar';
        x.setAttribute('aria-label', 'Cerrar el tablero ' + n);
        x.title = 'Cerrar este tablero';
        x.innerHTML = icono('cerrar');
        el.appendChild(x);
      }
      lista.appendChild(el);
      if (t === tableroActivo) activa = el;
    });
    // Si no caben enteras, se estrechan (sin el número de hojas, que sale al
    // apuntar); y si ni así caben, la tira se desplaza.
    const barra = $('#tableros');
    barra.classList.remove('muchos');
    if (tableros.length > 1 && lista.scrollWidth - lista.clientWidth > 2) barra.classList.add('muchos');
    // la pestaña que se ve, siempre a la vista aunque haya que desplazar la tira
    if (activa) {
      const a = activa.offsetLeft, b = a + activa.offsetWidth;
      if (a < lista.scrollLeft) lista.scrollLeft = a - 8;
      else if (b > lista.scrollLeft + lista.clientWidth) lista.scrollLeft = b - lista.clientWidth + 8;
    }

    marcarDesborde();
    anotarAbiertos();

    const lleno = tableros.length >= MAX_TABLEROS;
    const nuevo = $('#btnTableroNuevo');
    nuevo.disabled = lleno;
    // «1 de 10» no se entendía: se dice qué es, y solo cuando quedan pocos
    $('#tablerosCupo').textContent = `${tableros.length} de ${MAX_TABLEROS} tableros`;
    $('#tablerosCupo').title = `Puedes tener hasta ${MAX_TABLEROS} expedientes abiertos a la vez`;
    $('#tablerosCupo').hidden = tableros.length < MAX_TABLEROS - 2;
    nuevo.hidden = lleno;
    $('#tablerosCupo').classList.toggle('lleno', lleno);
    actualizarBotonNuevo();
    pintarEnviar();
    pintarSinGuardar();
    vigilarMemoria();
    pintarCabeceraYEstado();
  }

  /* ---------------- cambiar las pestañas de sitio ----------------
     Cada quien ordena sus expedientes como le acomoda: arrastrando la
     pestaña, o con Ctrl+Mayús+← / → sobre ella. El orden es el de los
     atajos Alt+número y el de «tablero N», y se recuerda al recuperar el
     trabajo que quedó abierto. */
  /** Pone las pestañas en ese orden (los ids de todas). ¿Cambió algo? */
  function reordenarTableros(ids) {
    const nuevos = ids.map((id) => tableros.find((t) => t.id === id)).filter(Boolean);
    if (nuevos.length !== tableros.length || new Set(nuevos).size !== tableros.length) return false;
    if (nuevos.every((t, i) => t === tableros[i])) return false;
    tableros.splice(0, tableros.length, ...nuevos);
    pintarTableros();
    anotarPosiciones();
    return true;
  }

  /** Corre una pestaña un lugar a la izquierda (-1) o a la derecha (1). */
  function moverTablero(id, lado) {
    const ids = tableros.map((t) => t.id);
    const i = ids.indexOf(id);
    const j = i + lado;
    if (i < 0 || j < 0 || j >= ids.length) return false;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    return reordenarTableros(ids);
  }

  /** Los autoguardados anotan en qué pestaña iban, para volver en ese orden. */
  function anotarPosiciones() {
    const mapa = {};
    tableros.forEach((t) => { if (t.autoEscrito) mapa[claveAuto(t)] = numeroDe(t); });
    if (!Object.keys(mapa).length || !G.bd.posicionesAutoguardados) return;
    G.bd.posicionesAutoguardados(mapa).catch(() => { /* sin base: el orden no se recuerda */ });
  }

  /* ---------------- memoria ----------------
     Los PDF de todos los tableros están a la vez en la memoria del
     navegador. Con quince expedientes escaneados de 30 a 50 MB cada uno, más
     lo que pdf.js necesita para dibujarlos, el navegador puede quedarse sin
     memoria y cerrar la pestaña. Se vigila el peso de lo abierto y, antes de
     llegar ahí, se avisa y se propone cerrar lo que ya está guardado. */
  const MB = 1048576;
  G.limitesMemoria = { aviso: 350 * MB, fuerte: 700 * MB };   // las pruebas los bajan
  let nivelMemoria = 0;

  const pesoDeFuentes = (ids) => {
    let n = 0;
    ids.forEach((id) => { const f = E.fuentes.get(id); if (f && f.bytes) n += f.bytes.length; });
    return n;
  };
  /** Lo que pesan todos los PDF abiertos, en todos los tableros (cada uno una vez). */
  const pesoAbierto = () => pesoDeFuentes(new Set(E.fuentes.keys()));
  /** Lo que pesan los PDF que usa ese tablero. */
  const pesoDeTablero = (t) => pesoDeFuentes(new Set(datosDe(t).paginas.map((p) => p.fuenteId)));

  function vigilarMemoria() {
    const peso = pesoAbierto();
    const L = G.limitesMemoria;
    const nivel = peso >= L.fuerte ? 2 : peso >= L.aviso ? 1 : 0;
    const chip = $('#estadoMemoria');
    if (chip) {
      chip.hidden = !nivel;
      chip.classList.toggle('fuerte', nivel === 2);
      $('#estadoMemoriaTexto').textContent = enMb(peso) + ' abiertos';
      chip.title = `Los PDF de los ${tableros.length} tableros ocupan ${enMb(peso)} en la memoria del navegador. `
        + 'Clic para ver los tableros y cerrar los que ya estén guardados.';
    }
    // se avisa al subir de nivel, una vez; si baja, se vuelve a avisar la próxima
    if (nivel > nivelMemoria) {
      const guardados = tableros.filter((t) => t !== tableroActivo && estadoDe(t) === 'guardado').length;
      const consejo = guardados
        ? ` Cierra los que ya estén guardados (hay ${guardados}): se vuelven a abrir desde «Exped.» cuando haga falta.`
        : ' Guarda y cierra los que no estés usando ahora.';
      G.aviso(nivel === 2
        ? `Hay ${enMb(peso)} de PDF abiertos: el navegador puede quedarse sin memoria y cerrar la pestaña.` + consejo
        : `Llevas ${enMb(peso)} de PDF abiertos en ${tableros.length} tableros. Con mucho más, el navegador puede ir lento o cerrar la pestaña.` + consejo,
      nivel === 2 ? 'error' : '', { texto: 'Ver tableros', fn: () => abrirMenuTodos() });
    }
    nivelMemoria = nivel;
  }

  /** Si las pestañas no caben: degradado en el lado que esconde más y la lista de todas. */
  function marcarDesborde() {
    const lista = $('#tablerosLista');
    const sobra = lista.scrollWidth - lista.clientWidth > 2;
    lista.classList.toggle('mas-izq', sobra && lista.scrollLeft > 2);
    lista.classList.toggle('mas-der', sobra && lista.scrollLeft < lista.scrollWidth - lista.clientWidth - 2);
    // cuántas quedan escondidas a cada lado, para las flechas
    const izq = $('#tablerosIzq'), der = $('#tablerosDer');
    izq.hidden = der.hidden = !sobra;
    if (sobra) {
      const caja = lista.getBoundingClientRect();
      let antes = 0, despues = 0;
      lista.querySelectorAll('.tablero').forEach((p) => {
        const r = p.getBoundingClientRect();
        if (r.left < caja.left - 4) antes++;
        else if (r.right > caja.right + 4) despues++;
      });
      izq.disabled = lista.scrollLeft <= 2;
      der.disabled = lista.scrollLeft >= lista.scrollWidth - lista.clientWidth - 2;
      izq.title = antes ? `${antes} ${antes === 1 ? 'pestaña' : 'pestañas'} más a la izquierda` : 'Ya estás en la primera';
      der.title = despues ? `${despues} ${despues === 1 ? 'pestaña' : 'pestañas'} más a la derecha` : 'Ya estás en la última';
    }
    $('#btnTodosTableros').hidden = tableros.length < 2;
    if (!$('#menuTodosTableros').hidden) abrirMenuTodos();
  }

  function cerrarMenuTodos() {
    const m = $('#menuTodosTableros');
    if (m) m.hidden = true;
    const b = $('#btnTodosTableros');
    if (b) b.setAttribute('aria-expanded', 'false');
  }

  /**
   * Todos los tableros de un vistazo: una tarjeta por expediente con su
   * portada, cuántas hojas y documentos trae y si está guardado, foliado y
   * firmado. Se despliega desde la tira de pestañas, sin salir del tablero
   * que se está viendo: con quince abiertos, los nombres de las pestañas se
   * cortan y no dicen qué falta en cada uno.
   */
  /* ---------- el nombre completo de un tablero, para leerlo y copiarlo ----------
     En la pestaña y en la lista de documentos el nombre se corta. Con clic
     derecho en la pestaña (o un clic en la que ya está abierta, o en el nombre
     de un documento) sale entero, con el de cada documento, y se copia. */
  function abrirFichaNombre(id, ancla) {
    const t = tableros.find((x) => x.id === id);
    if (!t) return;
    cerrarMenuTodos();
    cerrarMenuSinGuardar();
    let ficha = $('#fichaNombre');
    if (!ficha) {
      ficha = document.createElement('div');
      ficha.id = 'fichaNombre';
      ficha.className = 'ficha-nombre';
      ficha.setAttribute('role', 'dialog');
      ficha.setAttribute('aria-label', 'Nombre completo');
      document.body.appendChild(ficha);
    }
    const d = datosDe(t);
    const nombre = nombreTablero(t);
    ficha.innerHTML = '';
    const el = (tag, clase, texto) => {
      const e = document.createElement(tag);
      if (clase) e.className = clase;
      if (texto != null) e.textContent = texto;
      return e;
    };
    /** Un botón que copia ese texto y lo dice. */
    const copiar = (texto, conTexto) => {
      const b = el('button', 'btn btn-mini fn-copiar');
      b.type = 'button';
      const pintarB = (hecho) => {
        b.innerHTML = icono(hecho ? 'check' : 'duplicar') + (conTexto ? (hecho ? ' Copiado' : ' Copiar') : '');
        b.title = hecho ? 'Copiado' : 'Copiar: ' + texto;
        b.setAttribute('aria-label', hecho ? 'Copiado' : 'Copiar ' + texto);
        b.classList.toggle('hecho', hecho);
      };
      pintarB(false);
      b.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        let ok = false;
        try { await navigator.clipboard.writeText(texto); ok = true; } catch (e) {
          // sin permiso del navegador: se copia por el camino antiguo
          const tmp = el('textarea');
          tmp.value = texto;
          tmp.setAttribute('readonly', '');
          tmp.style.cssText = 'position:fixed;left:-9999px;top:0';
          ficha.appendChild(tmp);
          tmp.select();
          try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
          tmp.remove();
        }
        if (!ok) { G.aviso('No se pudo copiar. Selecciona el nombre y usa Ctrl+C.', 'error'); return; }
        pintarB(true);
        setTimeout(() => { if (b.isConnected) pintarB(false); }, 1600);
      });
      return b;
    };

    const cab = el('div', 'fn-cab');
    cab.append(el('span', 'fn-etiqueta', 'Nombre del tablero'));
    const cerrar = el('button', 'btn btn-fantasma fn-cerrar');
    cerrar.type = 'button';
    cerrar.innerHTML = icono('cerrar');
    cerrar.setAttribute('aria-label', 'Cerrar');
    cerrar.addEventListener('click', cerrarFichaNombre);
    cab.append(cerrar);
    // en una caja de texto: se ve entero, y se puede seleccionar solo una parte
    const caja = el('textarea', 'fn-nombre');
    caja.readOnly = true;
    caja.rows = 1;
    caja.value = nombre;
    caja.spellcheck = false;
    caja.setAttribute('aria-label', 'Nombre del tablero');
    const fila = el('div', 'fn-fila');
    fila.append(caja, copiar(nombre, true));
    ficha.append(cab, fila);

    // los documentos que tiene, con su nombre de archivo entero
    const vistos = new Set();
    const docs = [];
    d.paginas.forEach((p) => {
      if (vistos.has(p.fuenteId)) return;
      vistos.add(p.fuenteId);
      const f = E.fuentes.get(p.fuenteId);
      if (f) docs.push(f);
    });
    if (docs.length) {
      ficha.append(el('span', 'fn-etiqueta', docs.length === 1 ? 'Su documento' : `Sus ${docs.length} documentos`));
      const lista = el('ul', 'fn-docs');
      docs.forEach((f) => {
        const li = el('li');
        const punto = el('span', 'punto-color');
        punto.style.background = f.color;
        li.append(punto, el('span', 'fn-doc', f.nombreCompleto), copiar(f.nombreCompleto, false));
        lista.append(li);
      });
      ficha.append(lista);
    }

    ficha.hidden = false;
    // la caja crece hasta enseñar el nombre entero
    caja.style.height = 'auto';
    caja.style.height = caja.scrollHeight + 'px';
    // debajo de lo que se tocó, sin salirse de la ventana
    const r = (ancla || $('#tableros')).getBoundingClientRect();
    const w = ficha.offsetWidth, h = ficha.offsetHeight;
    const x = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    let y = r.bottom + 6;
    if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 6);
    ficha.style.left = x + 'px';
    ficha.style.top = y + 'px';
    // el nombre ya seleccionado: Ctrl+C también sirve
    caja.focus({ preventScroll: true });
    caja.select();
  }
  function cerrarFichaNombre() {
    const f = $('#fichaNombre');
    if (!f) return;
    // el foco no se queda en la caja escondida: si no, los atajos (F, V…) dejan de responder
    if (f.contains(document.activeElement)) document.activeElement.blur();
    f.hidden = true;
  }
  /** La pestaña con la que se cerró la ficha: su clic no la vuelve a abrir. */
  let fichaRecienCerrada = null;
  document.addEventListener('mousedown', (ev) => {
    const f = $('#fichaNombre');
    if (!f || f.hidden || f.contains(ev.target)) return;
    const pest = ev.target.closest && ev.target.closest('.tablero.activo');
    fichaRecienCerrada = pest && ev.button === 0 ? pest.dataset.id : null;
    cerrarFichaNombre();
  }, true);
  document.addEventListener('keydown', (ev) => {
    const f = $('#fichaNombre');
    if (ev.key === 'Escape' && f && !f.hidden) { ev.stopPropagation(); cerrarFichaNombre(); }
  }, true);
  window.addEventListener('resize', cerrarFichaNombre);

  function abrirMenuTodos() {
    const m = $('#menuTodosTableros');
    m.innerHTML = '';
    const el = (tag, clase, texto) => {
      const e = document.createElement(tag);
      if (clase) e.className = clase;
      if (texto != null) e.textContent = texto;
      return e;
    };
    const boton = (texto, clase, fn) => {
      const b = el('button', 'btn btn-mini ' + (clase || ''), texto);
      b.type = 'button';
      b.addEventListener('click', (ev) => { ev.stopPropagation(); cerrarMenuTodos(); fn(); });
      return b;
    };

    const pendientes = tableros.filter(sinGuardar).length;
    const cab = el('div', 'tt-cab');
    cab.append(el('b', '', tableros.length === 1 ? '1 tablero abierto' : `${tableros.length} tableros abiertos`));
    const peso = pesoAbierto();
    const memoria = el('span', 'tt-memoria' + (nivelMemoria ? ' alto' : ''), enMb(peso) + ' de PDF en memoria');
    memoria.title = 'Lo que ocupan los PDF de todos los tableros. Cerrar un tablero guardado lo libera.';
    if (peso) cab.append(memoria);
    if (pendientes) cab.append(el('span', 'tt-pendientes', pendientes === 1 ? '1 sin guardar' : `${pendientes} sin guardar`));
    const acciones = el('span', 'tt-cab-acciones');
    if (pendientes > 1) acciones.append(boton(`Guardar los ${pendientes}`, 'btn-primario', guardarTodos));
    if (tableros.length < MAX_TABLEROS) acciones.append(boton('＋ Nuevo tablero', '', nuevoTablero));
    cab.append(acciones);
    m.appendChild(cab);

    const rejilla = el('div', 'tt-rejilla');
    tableros.forEach((t) => {
      const d = datosDe(t);
      const estado = estadoDe(t);
      const n = numeroDe(t);
      const tarjeta = el('div', 'tt-tarjeta' + (t === tableroActivo ? ' actual' : ''));
      tarjeta.setAttribute('role', 'button');
      tarjeta.tabIndex = 0;
      tarjeta.style.setProperty('--color-tablero', colorDe(t));
      tarjeta.title = t === tableroActivo ? 'Es el tablero que estás viendo' : `Ir al tablero ${n}` + (n <= 10 ? ` (Alt+${n % 10})` : '');

      const portada = el('div', 'tt-portada');
      portada.append(el('span', 'tt-num', String(n)));
      const primera = d.paginas[0];
      if (primera) {
        const img = el('img');
        img.alt = '';
        img.draggable = false;
        const previa = G.miniaturaCacheada(primera, G.NIVELES_MINI[1]);
        if (previa) img.src = previa;
        else G.miniatura(primera, G.NIVELES_MINI[0], () => 'ya').then((url) => { img.src = url; }).catch(() => {});
        portada.append(img);
      } else {
        portada.append(el('span', 'tt-blanco', 'En blanco'));
      }
      tarjeta.append(portada);

      const cuerpo = el('div', 'tt-cuerpo');
      const nombre = nombreTablero(t);
      const nom = el('b', 'tt-nombre', nombre);
      nom.title = nombre;
      cuerpo.append(nom);
      if (d.paginas.length) {
        const docs = new Set(d.paginas.map((p) => p.paqueteId)).size;
        cuerpo.append(el('span', 'tt-meta', `${d.paginas.length} ${d.paginas.length === 1 ? 'hoja' : 'hojas'} · `
          + `${docs} ${docs === 1 ? 'documento' : 'documentos'} · ${enMb(pesoDeTablero(t))}`));
        const folios = d.paginas.filter((p) => p.sellos.some((x) => x.rol === 'folio')).length;
        const firmas = d.paginas.reduce((k, p) => k + p.sellos.filter((x) => x.rol === 'firma').length, 0);
        const chips = el('div', 'tt-chips');
        chips.append(
          estado === 'guardado' ? el('span', 'tt-chip ok', '✓ Guardado')
            : el('span', 'tt-chip no', estado === 'nuevo' ? '● Nunca guardado' : '● Sin guardar'),
          folios ? el('span', 'tt-chip ok', folios === d.paginas.length ? '✓ Foliado' : `✓ ${folios} de ${d.paginas.length} foliadas`)
            : el('span', 'tt-chip', 'Sin foliar'),
          firmas ? el('span', 'tt-chip ok', firmas === 1 ? '✓ 1 firma' : `✓ ${firmas} firmas`)
            : el('span', 'tt-chip', 'Sin firmar'));
        cuerpo.append(chips);
      } else {
        cuerpo.append(el('span', 'tt-meta', 'Arrastra aquí los PDF de otro expediente'));
      }
      const pie = el('div', 'tt-acciones');
      if (sinGuardar(t)) pie.append(boton('Guardar', 'btn-primario', () => guardarTablero(t)));
      if (tableros.length > 1) pie.append(boton('Cerrar', 'btn-peligro-suave', () => cerrarTablero(t.id)));
      if (pie.children.length) cuerpo.append(pie);
      tarjeta.append(cuerpo);

      const ir = () => { cerrarMenuTodos(); if (t !== tableroActivo) activarTablero(t.id); };
      tarjeta.addEventListener('click', ir);
      tarjeta.addEventListener('keydown', (ev) => {
        if (ev.target !== tarjeta) return;
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ir(); }
      });
      rejilla.appendChild(tarjeta);
    });
    m.appendChild(rejilla);
    m.hidden = false;
    $('#btnTodosTableros').setAttribute('aria-expanded', 'true');
  }

  /* ---------------- lo que no está guardado ----------------
     Que se vea siempre qué expedientes tienen trabajo sin guardar, aunque su
     pestaña esté desplazada fuera de la vista o se esté en otro tablero, y
     que guardarlos esté a un clic. */
  const RECORDAR_TRAS = 10 * 60 * 1000;   // diez minutos con cambios sin guardar

  function pintarSinGuardar() {
    const ahora = Date.now();
    const pendientes = tableros.filter((t) => {
      const si = sinGuardar(t);
      if (!si) { t.sinGuardarDesde = 0; t.recordado = false; }
      else if (!t.sinGuardarDesde) t.sinGuardarDesde = ahora;
      return si;
    });
    const b = $('#btnSinGuardar');
    if (!b) return;
    b.hidden = !pendientes.length;
    $('#sinGuardarTexto').textContent = pendientes.length === 1 ? '1 sin guardar' : `${pendientes.length} sin guardar`;
    b.title = pendientes.length
      ? 'Sin guardar: ' + pendientes.map((t) => `«${nombreTablero(t)}»`).join(', ') + '. Clic para verlos y guardarlos.'
      : '';
    if (!pendientes.length) cerrarMenuSinGuardar();
    else if (!$('#menuSinGuardar').hidden) abrirMenuSinGuardar();
  }

  /** Una vez por expediente, si lleva un buen rato con cambios sin guardar. */
  function recordarSinGuardar() {
    const ahora = Date.now();
    tableros.forEach((t) => {
      if (t.recordado || !t.sinGuardarDesde || ahora - t.sinGuardarDesde < RECORDAR_TRAS) return;
      if (!sinGuardar(t)) return;
      t.recordado = true;
      const nunca = estadoDe(t) === 'nuevo';
      const min = Math.round((ahora - t.sinGuardarDesde) / 60000);
      G.aviso(`«${nombreCorto(nombreTablero(t), 40)}» ${nunca ? 'todavía no está guardado' : 'tiene cambios sin guardar'} `
        + `(hace ${min} min). El autoguardado lo recupera si se cierra el navegador, pero no queda en tu lista de guardados.`,
      'error', { texto: 'Guardar', fn: () => guardarTablero(t) });
    });
  }

  /** Guarda ese tablero, yendo a él si no es el que se ve. */
  async function guardarTablero(t) {
    if (!tableros.includes(t)) return false;
    if (t !== tableroActivo && !activarTablero(t.id)) {
      G.aviso('Termina primero lo que tienes abierto y vuelve a intentarlo.', 'error');
      return false;
    }
    return guardarExpedienteActual();
  }

  /** Guarda uno tras otro todos los que tienen algo sin guardar. */
  async function guardarTodos() {
    cerrarMenuSinGuardar();
    const pendientes = tableros.filter(sinGuardar);
    let hechos = 0;
    for (const t of pendientes) {
      if (await guardarTablero(t)) hechos++;
    }
    const faltan = tableros.filter(sinGuardar).length;
    if (pendientes.length > 1) {
      G.aviso(faltan
        ? `Se guardaron ${hechos} de ${pendientes.length}. Quedan ${faltan} sin guardar.`
        : `Listo: los ${hechos} expedientes quedaron guardados.`, faltan ? 'error' : 'ok');
    }
  }

  function cerrarMenuSinGuardar() {
    const m = $('#menuSinGuardar');
    if (m) m.hidden = true;
    const b = $('#btnSinGuardar');
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  function abrirMenuSinGuardar() {
    const m = $('#menuSinGuardar');
    const pendientes = tableros.filter(sinGuardar);
    m.innerHTML = '';
    const tit = document.createElement('p');
    tit.className = 'menu-enviar-titulo';
    tit.textContent = pendientes.length === 1 ? 'Este expediente no está guardado' : `Estos ${pendientes.length} expedientes no están guardados`;
    m.appendChild(tit);
    pendientes.forEach((t) => {
      const fila = document.createElement('div');
      fila.className = 'menu-enviar-fila';
      fila.style.setProperty('--color-tablero', colorDe(t));
      const txt = document.createElement('span');
      txt.className = 'menu-enviar-nombre';
      const nom = document.createElement('b');
      nom.textContent = `${numeroDe(t)} · ${nombreCorto(nombreTablero(t), 30)}`;
      const det = document.createElement('small');
      det.className = 'sucio';
      det.textContent = estadoDe(t) === 'nuevo' ? 'nunca guardado' : 'cambios sin guardar';
      txt.append(nom, det);
      const ir = document.createElement('button');
      ir.type = 'button';
      ir.className = 'btn btn-mini';
      ir.textContent = 'Ir';
      ir.disabled = t === tableroActivo;
      ir.addEventListener('click', () => { cerrarMenuSinGuardar(); activarTablero(t.id); });
      const g = document.createElement('button');
      g.type = 'button';
      g.className = 'btn btn-mini btn-primario';
      g.textContent = 'Guardar';
      g.addEventListener('click', () => { cerrarMenuSinGuardar(); guardarTablero(t); });
      fila.append(txt, ir, g);
      m.appendChild(fila);
    });
    if (pendientes.length > 1) {
      const todos = document.createElement('button');
      todos.type = 'button';
      todos.className = 'btn btn-suave ancho menu-sin-guardar-todos';
      todos.textContent = `Guardar los ${pendientes.length}`;
      todos.addEventListener('click', guardarTodos);
      m.appendChild(todos);
    }
    m.hidden = false;
    $('#btnSinGuardar').setAttribute('aria-expanded', 'true');
  }

  /** «hace un momento», «hace 5 min»… para lo último que se guardó. */
  function haceCuanto(ms) {
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 45) return 'hace un momento';
    if (s < 3600) return 'hace ' + Math.max(1, Math.round(s / 60)) + ' min';
    if (s < 86400) return 'hace ' + Math.round(s / 3600) + ' h';
    return fechaCorta(ms);
  }

  /** El título del tablero, su chip de estado y la barra de abajo. */
  // core.js pone ⏳ / ✓ delante del título mientras la pestaña está escondida
  G.pintarTitulo = () => pintarCabeceraYEstado();
  function pintarCabeceraYEstado() {
    const t = tableroActivo;
    if (!t || !$('#tituloTablero')) return;
    const estado = estadoDe(t);
    const nombre = nombreTablero(t);
    $('#tituloTablero').textContent = nombre;
    $('#tituloTablero').title = nombre;
    // «●» delante, como los editores, si algo de esta ventana está sin guardar:
    // se ve en la pestaña del navegador aunque Pdflash no esté al frente
    const pendientes = tableros.filter(sinGuardar).length;
    document.title = (llamado && document.hidden ? '👉 ' : '') + (G.marcaTitulo ? G.marcaTitulo() : '') + (pendientes ? '● ' : '')
      + (estado === 'vacio' ? 'Pdflash · Taller de PDF' : nombre + ' · Pdflash')
      + (pendientes > 1 ? ` (${pendientes} sin guardar)` : '');

    const chip = $('#chipEstado');
    chip.hidden = estado === 'vacio';
    chip.className = 'chip-estado est-' + estado;
    chip.innerHTML = estado === 'guardado'
      ? icono('check') + ' Guardado'
      : '<i class="punto-sucio"></i> Sin guardar';
    chip.title = estado === 'guardado'
      ? 'Todo lo que ves está guardado'
      : 'Hay cambios sin guardar. Clic para guardar (Ctrl+Mayús+S).';
    chip.disabled = estado === 'guardado';

    const g = $('#estadoGuardado');
    g.className = 'estado-guardado est-' + estado;
    g.innerHTML = estado === 'vacio' ? 'Tablero en blanco'
      : estado === 'guardado'
        ? icono('check') + ' Guardado ' + haceCuanto(t.guardadoEn || Date.now())
        : '<i class="punto-sucio"></i> Sin guardar';
    const n = tableros.length;
    $('#estadoSyncTexto').textContent = n === 1 ? 'Guardado en este equipo' : `Guardado en este equipo · ${n} tableros`;
    pintarRuta();
  }

  /* ---------------- la ruta del expediente ----------------
     Bajo el título, los pasos de siempre: documentos, revisado, foliado,
     firmado, guardado y exportado. Marca lo hecho, avisa de lo que pide
     atención y deja a un clic el paso siguiente. Cada paso se calcula con lo
     que Pdflash ya sabe; pulsarlo lleva a su herramienta. Revisar es
     opcional: no se propone como siguiente salvo que haya algo que corregir. */
  const CLAVE_RUTA = 'grapa.ruta';
  const rutaOculta = () => { try { return localStorage.getItem(CLAVE_RUTA) === 'oculta'; } catch (e) { return false; } };

  function pasosDeRuta() {
    const t = tableroActivo;
    const total = E.paginas.length;
    const faltas = faltasParaExportar();
    const falta = (paso) => faltas.filter((f) => f.paso === paso);
    const docs = paquetesEnOrden().length;
    const revisadas = E.paginas.filter((p) => revision.hechas.has(p.uid)).length;
    const firmas = E.paginas.reduce((k, p) => k + p.sellos.filter((x) => x.rol === 'firma').length, 0);
    const estado = estadoDe(t);
    const alDia = !!t.exportado && t.exportado === firmaPeso();
    const fRev = falta('revisar'), fFol = falta('folios');
    return [
      { nombre: 'Documentos', estado: 'hecho', ir: () => irASeccion('docs'),
        detalle: `${docs} ${docs === 1 ? 'documento' : 'documentos'} · ${total} ${total === 1 ? 'hoja' : 'hojas'}` },
      { nombre: 'Revisado', opcional: true, accion: 'Revisar', ir: () => irASeccion('revisar'),
        estado: fRev.length ? 'alerta' : revisadas === total ? 'hecho' : 'opcional',
        detalle: fRev.length ? fRev[0].texto.replace(/^tiene /, '')
          : revisadas === total ? 'sin blancas ni torcidas' : revisadas ? `faltan ${total - revisadas} hojas` : 'opcional' },
      { nombre: 'Foliado', accion: 'Foliar', ir: () => irASeccion('foliar'),
        estado: fFol.length ? (totalFolios ? 'alerta' : 'pendiente') : 'hecho',
        detalle: fFol.length ? (totalFolios ? fFol[0].texto : 'pendiente') : `${totalFolios} folios` },
      { nombre: 'Firmado', accion: 'Firmar', ir: () => irASeccion('firmas'),
        estado: firmas ? 'hecho' : 'pendiente',
        detalle: firmas ? (firmas === 1 ? '1 firma o sello' : `${firmas} firmas o sellos`) : 'sin firmas' },
      { nombre: 'Guardado', accion: 'Guardar', ir: () => guardarExpedienteActual(),
        estado: estado === 'guardado' ? 'hecho' : 'alerta',
        detalle: estado === 'guardado' ? 'en tu lista' : estado === 'nuevo' ? 'nunca guardado' : 'cambios sin guardar' },
      { nombre: 'Exportado', accion: 'Exportar PDF', ir: () => guardar(),
        estado: alDia ? 'hecho' : 'pendiente',
        detalle: alDia ? 'el PDF está al día' : t.exportado ? 'cambió desde que se exportó' : 'pendiente' },
    ];
  }

  function pintarRuta() {
    const nav = $('#ruta');
    if (!nav || !tableroActivo) return;
    nav.hidden = !E.paginas.length || rutaOculta();
    const txt = $('#txtRuta');
    if (txt) txt.textContent = rutaOculta() ? 'Mostrar la ruta del expediente' : 'Ocultar la ruta del expediente';
    if (nav.hidden) return;
    const pasos = pasosDeRuta();
    const ol = $('#rutaPasos');
    ol.innerHTML = '';
    pasos.forEach((p, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'paso est-' + p.estado;
      b.title = `${p.nombre}: ${p.detalle}`;
      const circulo = document.createElement('span');
      circulo.className = 'paso-circulo';
      if (p.estado === 'hecho') circulo.innerHTML = icono('check');
      else circulo.textContent = p.estado === 'alerta' ? '!' : String(i + 1);
      const texto = document.createElement('span');
      texto.className = 'paso-txt';
      const nom = document.createElement('b');
      nom.textContent = p.nombre;
      const det = document.createElement('small');
      det.textContent = p.detalle;
      texto.append(nom, det);
      b.append(circulo, texto);
      b.addEventListener('click', p.ir);
      li.appendChild(b);
      ol.appendChild(li);
    });
    // lo siguiente: lo primero que falte, sin contar «revisar» si no hay nada que corregir
    const siguiente = pasos.find((p) => p.estado === 'alerta' || (p.estado === 'pendiente' && !p.opcional));
    const btn = $('#rutaSiguiente');
    $$('.paso', ol).forEach((b, i) => b.classList.toggle('siguiente', pasos[i] === siguiente));
    if (siguiente) {
      btn.className = 'btn btn-mini ruta-siguiente';
      btn.textContent = siguiente.accion + ' →';
      btn.title = `Lo siguiente: ${siguiente.nombre.toLowerCase()} (${siguiente.detalle})`;
      btn.onclick = siguiente.ir;
      btn.disabled = false;
    } else {
      btn.className = 'btn btn-mini ruta-siguiente listo';
      btn.innerHTML = icono('check') + ' Todo listo';
      btn.title = 'Foliado, firmado, guardado y con el PDF exportado al día';
      btn.onclick = null;
      btn.disabled = true;
    }
  }

  function alternarRuta() {
    const oculta = !rutaOculta();
    try { localStorage.setItem(CLAVE_RUTA, oculta ? 'oculta' : 'visible'); } catch (e) {}
    pintarRuta();
    if (oculta) G.aviso('Ruta oculta. Vuelve desde Ver ▸ Mostrar la ruta del expediente.', 'ok');
  }

  function actualizarBotonNuevo() {
    const b = $('#btnNuevo');
    if (!b) return;
    const lleno = tableros.length >= MAX_TABLEROS && tableros.every((x) => datosDe(x).paginas.length);
    b.title = lleno
      ? `Están los ${MAX_TABLEROS} tableros en uso: vacía este para armar otro expediente.`
      : 'Abre otro tablero en blanco para armar otro expediente a la vez. No toca lo que ya tienes.';
    $('#txtNuevo').textContent = lleno ? 'Vaciar este tablero' : 'Nuevo tablero';
  }

  /** «Enviar a»: solo aparece si hay otros tableros y hojas marcadas. */
  function pintarEnviar() {
    const b = $('#btnEnviar');
    if (!b) return;
    b.hidden = tableros.length < 2 || !E.seleccion.size;
    if (b.hidden) cerrarMenuEnviar();
  }
  function cerrarMenuEnviar() { const m = $('#menuEnviar'); if (m) m.hidden = true; }
  function abrirMenuEnviar() {
    const m = $('#menuEnviar');
    m.innerHTML = '';
    const n = E.seleccion.size;
    const tit = document.createElement('p');
    tit.className = 'menu-enviar-titulo';
    tit.textContent = n === 1 ? 'Enviar 1 hoja a…' : `Enviar ${n} hojas a…`;
    m.appendChild(tit);
    tableros.filter((t) => t !== tableroActivo).forEach((t) => {
      const fila = document.createElement('div');
      fila.className = 'menu-enviar-fila';
      fila.style.setProperty('--color-tablero', colorDe(t));
      const nom = document.createElement('span');
      nom.className = 'menu-enviar-nombre';
      nom.textContent = `Tablero ${numeroDe(t)} · ${nombreCorto(nombreTablero(t), 26)}`;
      const copiar = document.createElement('button');
      copiar.type = 'button';
      copiar.className = 'btn btn-mini';
      copiar.textContent = 'Copiar';
      copiar.addEventListener('click', () => { cerrarMenuEnviar(); enviarHojas(t.id, false); });
      const mover = document.createElement('button');
      mover.type = 'button';
      mover.className = 'btn btn-mini';
      mover.textContent = 'Mover';
      mover.addEventListener('click', () => { cerrarMenuEnviar(); enviarHojas(t.id, true); });
      fila.append(nom, copiar, mover);
      m.appendChild(fila);
    });
    m.hidden = false;
  }

  function conectarTableros() {
    const barra = $('#tableros');
    barra.addEventListener('click', (ev) => {
      const cerrar = ev.target.closest('.tablero-cerrar');
      const pest = ev.target.closest('.tablero');
      if (cerrar && pest) { ev.stopPropagation(); cerrarTablero(pest.dataset.id); return; }
      // un clic en la que ya está abierta enseña su nombre entero (y otro, lo cierra)
      if (pest && pest.classList.contains('activo')) {
        if (fichaRecienCerrada === pest.dataset.id) { fichaRecienCerrada = null; return; }
        abrirFichaNombre(pest.dataset.id, pest);
        return;
      }
      if (pest) activarTablero(pest.dataset.id);
    });
    // clic derecho en cualquier pestaña: su nombre entero, para copiarlo
    barra.addEventListener('contextmenu', (ev) => {
      const pest = ev.target.closest('.tablero');
      if (!pest) return;
      ev.preventDefault();
      abrirFichaNombre(pest.dataset.id, pest);
    });
    barra.addEventListener('keydown', (ev) => {
      const pest = ev.target.closest('.tablero');
      if (pest && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); activarTablero(pest.dataset.id); }
      // Ctrl+Mayús+← / → sobre una pestaña la cambia de sitio, sin ratón
      if (pest && (ev.ctrlKey || ev.metaKey) && ev.shiftKey && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
        ev.preventDefault();
        ev.stopPropagation();
        const id = pest.dataset.id;
        if (moverTablero(id, ev.key === 'ArrowLeft' ? -1 : 1)) {
          const otra = $(`#tablerosLista .tablero[data-id="${id}"]`);
          if (otra) otra.focus();
        }
      }
    });
    // una pestaña con el botón central se cierra, como en el navegador
    barra.addEventListener('auxclick', (ev) => {
      const pest = ev.target.closest('.tablero');
      if (ev.button === 1 && pest) { ev.preventDefault(); cerrarTablero(pest.dataset.id); }
    });
    // con muchas pestañas la tira se desplaza: la rueda del ratón la mueve de lado
    const lista = $('#tablerosLista');
    lista.addEventListener('wheel', (ev) => {
      if (lista.scrollWidth <= lista.clientWidth || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
      ev.preventDefault();
      lista.scrollLeft += ev.deltaY;
    }, { passive: false });
    lista.addEventListener('scroll', marcarDesborde, { passive: true });
    window.addEventListener('resize', marcarDesborde);
    // Con muchas pestañas no había cómo volver a las de la izquierda sin
    // saber lo de la rueda o abrir la lista de todos: flechas a los lados…
    const correr = (lado) => lista.scrollBy({ left: lado * Math.max(150, lista.clientWidth * 0.75), behavior: 'smooth' });
    $('#tablerosIzq').addEventListener('click', () => correr(-1));
    $('#tablerosDer').addEventListener('click', () => correr(1));
    [$('#tablerosIzq'), $('#tablerosDer')].forEach((b) => b.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      lista.scrollLeft += ev.deltaY || ev.deltaX;
    }, { passive: false }));
    // Arrastrar una PESTAÑA la cambia de sitio, como en el navegador: las
    // demás se apartan y, cerca de los bordes, la tira se corre sola hacia
    // las que no se ven. Arrastrar el hueco de la tira la desplaza. Esc
    // deja todo como estaba. Solo un clic sin mover cambia de pestaña.
    let arrastre = null;
    let tragarClic = false;
    lista.addEventListener('pointerdown', (ev) => {
      tragarClic = false;
      if (ev.button !== 0 || ev.pointerType === 'touch' || ev.target.closest('.tablero-cerrar')) return;
      const pest = ev.target.closest('.tablero');
      if (pest) {
        if (tableros.length < 2) return;
        arrastre = { tipo: 'pestana', el: pest, x: ev.clientX, cx: ev.clientX, rect0: pest.getBoundingClientRect(),
          desv: 0, raf: null, movio: false, id: ev.pointerId };
        return;
      }
      if (lista.scrollWidth - lista.clientWidth <= 2) return;
      arrastre = { tipo: 'tira', x: ev.clientX, desde: lista.scrollLeft, movio: false, id: ev.pointerId };
    });

    /** La vecina que se aparta se desliza a su sitio nuevo en vez de saltar. */
    const deslizar = (el, antes) => {
      const ahora = el.getBoundingClientRect().left;
      if (Math.abs(antes - ahora) < 1) return;
      el.style.transition = 'none';
      el.style.transform = `translateX(${antes - ahora}px)`;
      void el.offsetWidth;
      el.style.transition = 'transform .15s ease-out';
      el.style.transform = '';
      setTimeout(() => { el.style.transition = ''; }, 170);
    };

    /** Deja la pestaña bajo el puntero y la cambia de sitio al pasar la mitad de una vecina. */
    const colocarPestana = () => {
      const a = arrastre;
      const el = a.el;
      const caja = lista.getBoundingClientRect();
      const ancho = a.rect0.width;
      let izq = a.rect0.left + (a.cx - a.x);
      // casi entera dentro de la tira, pero con su centro alcanzando la mitad de las de los extremos
      izq = Math.max(caja.left - ancho / 4, Math.min(caja.right - ancho * 3 / 4, izq));
      // de la pantalla a la tira (offsetLeft no cuenta los desplazamientos de las animaciones)
      const aTira = () => el.offsetLeft - (el.getBoundingClientRect().left - a.desv);
      const centro = izq + ancho / 2 + aTira();
      const mitad = (v) => v.offsetLeft + v.offsetWidth / 2;
      let v;
      while ((v = el.previousElementSibling) && centro < mitad(v)) {
        const antes = v.getBoundingClientRect().left;
        lista.insertBefore(el, v);
        deslizar(v, antes);
      }
      while ((v = el.nextElementSibling) && centro > mitad(v)) {
        const antes = v.getBoundingClientRect().left;
        lista.insertBefore(v, el);
        deslizar(v, antes);
      }
      const natural = el.getBoundingClientRect().left - a.desv;
      a.desv = izq - natural;
      el.style.transform = `translateX(${a.desv}px)`;
    };

    /** Cerca de un borde, la tira se corre sola mientras se arrastra una pestaña. */
    const correrSola = () => {
      const a = arrastre;
      if (!a || a.tipo !== 'pestana' || !a.movio) return;
      const caja = lista.getBoundingClientRect();
      const zona = 40;
      let v = 0;
      if (a.cx < caja.left + zona) v = -(caja.left + zona - a.cx) / 3;
      else if (a.cx > caja.right - zona) v = (a.cx - caja.right + zona) / 3;
      v = Math.max(-16, Math.min(16, v));
      const antes = lista.scrollLeft;
      if (v) lista.scrollLeft += v;
      if (lista.scrollLeft !== antes) {
        colocarPestana();
        a.raf = requestAnimationFrame(correrSola);
      } else a.raf = null;
    };

    lista.addEventListener('pointermove', (ev) => {
      if (!arrastre || ev.pointerId !== arrastre.id) return;
      const dx = ev.clientX - arrastre.x;
      if (!arrastre.movio) {
        if (Math.abs(dx) < 6) return;
        arrastre.movio = true;
        try { lista.setPointerCapture(ev.pointerId); } catch (e) { /* ya soltó */ }
        lista.classList.add('arrastrando');
        // mientras se arrastra no se selecciona el texto de la cabecera
        document.body.classList.add('arrastrando-pestanas');
        try { window.getSelection().removeAllRanges(); } catch (e) { /* nada seleccionado */ }
        if (arrastre.tipo === 'pestana') {
          pestanaEnMovimiento = arrastre.el;
          arrastre.el.classList.add('moviendo');
          cerrarFichaNombre();
        }
      }
      if (arrastre.tipo === 'tira') { lista.scrollLeft = arrastre.desde - dx; return; }
      arrastre.cx = ev.clientX;
      colocarPestana();
      if (!arrastre.raf) correrSola();
    });

    /** Suelta lo que se arrastraba. Con una pestaña: queda donde se dejó, o donde estaba si se canceló. */
    const soltarArrastre = (ev, cancelar) => {
      const a = arrastre;
      arrastre = null;
      if (!a || !a.movio) return;
      tragarClic = true;   // el clic que cierra el arrastre (o el de soltar tras Esc) no cambia de pestaña
      lista.classList.remove('arrastrando');
      document.body.classList.remove('arrastrando-pestanas');
      try { window.getSelection().removeAllRanges(); } catch (e) { /* nada seleccionado */ }
      if (a.tipo !== 'pestana') return;
      if (a.raf) cancelAnimationFrame(a.raf);
      a.el.classList.remove('moviendo');
      a.el.style.transform = '';
      pestanaEnMovimiento = null;
      try { lista.releasePointerCapture(a.id); } catch (e) { /* ya la soltó */ }
      const ids = Array.from(lista.querySelectorAll('.tablero'), (p) => p.dataset.id);
      if (cancelar || !reordenarTableros(ids)) pintarTableros();
    };
    lista.addEventListener('pointerup', (ev) => soltarArrastre(ev, false));
    lista.addEventListener('pointercancel', (ev) => soltarArrastre(ev, true));
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && arrastre && arrastre.movio && arrastre.tipo === 'pestana') {
        ev.preventDefault();
        ev.stopPropagation();
        soltarArrastre(ev, true);
      }
    }, true);
    // el clic que cierra un arrastre no abre la pestaña donde se soltó
    lista.addEventListener('click', (ev) => {
      if (!tragarClic) return;
      tragarClic = false;
      ev.stopPropagation();
      ev.preventDefault();
    }, true);
    // abrir uno cierra los demás: el clic no llega al documento, que es quien los cierra
    $('#btnTodosTableros').addEventListener('click', (ev) => {
      ev.stopPropagation();
      cerrarMenuSinGuardar();
      if ($('#menuTodosTableros').hidden) abrirMenuTodos(); else cerrarMenuTodos();
    });
    $('#btnTableroNuevo').addEventListener('click', nuevoTablero);
    $('#btnEnviar').addEventListener('click', (ev) => {
      ev.stopPropagation();
      if ($('#menuEnviar').hidden) abrirMenuEnviar(); else cerrarMenuEnviar();
    });
    $('#estadoMemoria').addEventListener('click', (ev) => {
      ev.stopPropagation();
      cerrarMenuSinGuardar();
      if ($('#menuTodosTableros').hidden) abrirMenuTodos(); else cerrarMenuTodos();
    });
    $('#btnSinGuardar').addEventListener('click', (ev) => {
      ev.stopPropagation();
      cerrarMenuTodos();
      if ($('#menuSinGuardar').hidden) abrirMenuSinGuardar(); else cerrarMenuSinGuardar();
    });
    document.addEventListener('click', (ev) => {
      if (!ev.target.closest('#menuEnviar, #btnEnviar')) cerrarMenuEnviar();
      if (!ev.target.closest('#menuSinGuardar, #btnSinGuardar')) cerrarMenuSinGuardar();
      if (!ev.target.closest('#menuTodosTableros, #btnTodosTableros, #estadoMemoria')) cerrarMenuTodos();
    });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { cerrarMenuSinGuardar(); cerrarMenuTodos(); } });
    G.bd.alCambiar(alCambioDeOtraVentana);
  }

  /* =========================================================
     GUARDAR EL TRABAJO
     El expediente a medio armar (orden, giros, firmas, folios) vive en
     la base de datos del navegador junto con los PDF de origen.
     ========================================================= */
  /** Expediente guardado que se está editando ahora mismo, o null si es nuevo. */
  let expedienteAbierto = null;

  function actualizarEstadoGuardado() {
    anotarAbiertos();
    const caja = $('#expedienteActual');
    const btn = $('#btnActualizarTrabajo');
    if (!caja || !btn) return;
    if (expedienteAbierto) {
      caja.hidden = false;
      $('#expedienteActualNombre').textContent = expedienteAbierto.nombre;
      btn.hidden = false;
      btn.textContent = 'Actualizar este guardado';
      btn.title = `Sobrescribe «${expedienteAbierto.nombre}» con lo que tienes ahora`;
    } else {
      caja.hidden = true;
      btn.hidden = true;
    }
  }

  function fuentesUsadas(paginas) {
    const ids = new Set((paginas || E.paginas).map((p) => p.fuenteId));
    return Array.from(ids).map((id) => {
      const f = E.fuentes.get(id);
      return f ? {
        id: f.id, nombre: f.nombre, nombreCompleto: f.nombreCompleto,
        color: f.color, paginas: f.paginas, bytes: f.bytes,
      } : null;
    }).filter(Boolean);
  }

  function serializar(id, nombre, tablero) {
    const d = datosDe(tablero || tableroActivo);
    const fuentes = fuentesUsadas(d.paginas);
    const registro = {
      id, nombre,
      fecha: Date.now(),
      numPaginas: d.paginas.length,
      fuenteIds: fuentes.map((f) => f.id),
      paginas: JSON.parse(JSON.stringify(d.paginas)),
      paquetes: Array.from(d.paquetes.values()),
      salida: {
        nombre: d.campos.nombreSalida,
        titulo: d.campos.metaTitulo,
        autor: d.campos.metaAutor,
        nombreManual: d.nombreManual,
      },
    };
    // El autoguardado recuerda de qué expediente con nombre venía, para que
    // "Continuar donde lo dejé" también recupere la opción de Actualizar.
    if (String(id).startsWith('__auto')) {
      registro.resumen = nombreTablero(tablero || tableroActivo);   // para reconocerlo en el aviso de recuperación
      if (d.expediente) {
        registro.origenId = d.expediente.id;
        registro.origenNombre = d.expediente.nombre;
      }
    }
    return { registro, fuentes };
  }

  async function restaurarExpediente(registro) {
    G.cargando(true, 'Abriendo el expediente…');
    try {
      const fuentes = await G.bd.leerFuentes(registro.fuenteIds || []);
      await G.restaurarFuentes(fuentes);
      const vivas = new Set(fuentes.map((f) => f.id));
      const perdidas = (registro.paginas || []).filter((p) => !vivas.has(p.fuenteId)).length;
      E.paquetes = new Map((registro.paquetes || []).map((q) => [q.id, Object.assign({}, q)]));
      E.paginas = (registro.paginas || [])
        .filter((p) => vivas.has(p.fuenteId))
        .map((p) => Object.assign({}, p, { uid: G.nuevoUid() }));
      paqueteAbierto = null;
      vista = 'hojas';   // se recalcula abajo, cuando ya están puestas las hojas
      E.seleccion = new Set();
      historial.atras = [];
      historial.adelante = [];
      // Deja anotado sobre qué guardado se está trabajando: el próximo
      // guardado lo actualiza en vez de crear uno nuevo por separado.
      const esAuto = String(registro.id).startsWith('__auto');
      // Un autoguardado que viene de un expediente con nombre: se mira cómo
      // está ese guardado ahora. Si se borró, el trabajo queda como nuevo; si
      // no cambió nada desde que se guardó, queda «Guardado» y no «Sin
      // guardar», que era lo que salía siempre al continuar donde se dejó.
      let origen = null;
      if (esAuto && registro.origenId) {
        try { origen = await G.bd.leerExpediente(registro.origenId); } catch (e) { origen = null; }
      }
      tableroActivo.aparcado = null;
      expedienteAbierto = esAuto
        ? (origen ? { id: origen.id, nombre: origen.nombre || registro.origenNombre || 'expediente' } : null)
        : { id: registro.id, nombre: registro.nombre };
      // Abrir un expediente es entrar en él: el nombre del archivo pasa a ser
      // el suyo. Lo que quedara escrito en «Guardar como nuevo» era para otro
      // trabajo y no debe mandar sobre el expediente que se acaba de abrir.
      $('#guardarNombre').value = '';
      if (registro.salida) {
        $('#metaTitulo').value = registro.salida.titulo || '';
        $('#metaAutor').value = registro.salida.autor || '';
        // Solo se conserva el nombre del archivo si consta que lo escribió el
        // usuario. Los expedientes guardados antes de que el nombre se
        // sincronizara no lo dicen, y ahí manda el nombre del expediente.
        nombreManual = registro.salida.nombreManual === true;
        if (nombreManual) $('#nombreSalida').value = registro.salida.nombre || '';
      } else {
        nombreManual = false;
      }
      actualizarEstadoGuardado();
      asegurarPaquetes();
      if (paquetesEnOrden().length > 1) vista = 'paquetes';
      pintar();
      // Un guardado con nombre es lo que hay en la base: queda «guardado» hasta
      // que se cambie algo. Un autoguardado no lo es, y hay que volver a guardar.
      if (!esAuto) {
        tableroActivo.firmaGuardada = firmaTrabajo(E.paginas, E.paquetes);
        tableroActivo.guardadoEn = registro.fecha || Date.now();
      } else if (origen) {
        tableroActivo.firmaGuardada = firmaTrabajo(origen.paginas || [],
          new Map((origen.paquetes || []).map((q) => [q.id, q])));
        tableroActivo.guardadoEn = origen.fecha || null;
      } else {
        tableroActivo.firmaGuardada = null;
        tableroActivo.guardadoEn = null;
      }
      tableroActivo.desfasado = false;
      tableroActivo.sinGuardarDesde = 0;
      tableroActivo.recordado = false;
      soltarFuentesSinUso();
      pintarTableros();
      await pintarGuardados();
      G.aviso(perdidas
        ? `Expediente abierto; faltaban ${perdidas} página(s) por un archivo que ya no está.`
        : `Expediente abierto: ${E.paginas.length} página(s).`, perdidas ? 'error' : 'ok');
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo abrir el expediente: ' + e.message, 'error');
    } finally {
      G.cargando(false);
    }
  }

  /* ---------------- autoguardado ---------------- */
  let relojAuto = null;
  let autoguardar = true;

  /**
   * Cada tablero de cada ventana tiene su propio autoguardado:
   * «__auto:<ventana>:<n.º del tablero>». Antes era «__auto1», «__auto2»… y
   * dos ventanas abiertas a la vez escribían en el mismo (ver expedientes.js).
   */
  const claveAuto = (t) => '__auto:' + G.ventana.id() + ':' + t.slot;
  /** De qué ventana y qué tablero es un autoguardado. Los de antes no tienen ventana. */
  function datosDeAuto(id) {
    const m = /^__auto(?::([^:]+):(\d+)|(\d*))$/.exec(String(id));
    if (!m) return { ventana: null, slot: 0 };
    return { ventana: m[1] || null, slot: Number(m[2] || m[3] || 0) };
  }

  function programarAutoguardado() {
    if (!autoguardar) return;
    clearTimeout(relojAuto);
    const t = tableroActivo;
    relojAuto = setTimeout(() => { relojAuto = null; autoguardarTablero(t); }, 2500);
  }

  /**
   * Guarda el trabajo en curso de ese tablero. El registro se arma al instante
   * (antes del primer await), así que lo que se guarda es lo de ese momento
   * aunque después se cambie de tablero.
   */
  async function autoguardarTablero(t) {
    try {
      if (!autoguardar || !tableros.includes(t)) return;
      // Un tablero que se quedó sin hojas borra su autoguardado: si no, al
      // volver a entrar ofrecía recuperar lo que se había quitado a propósito.
      if (!datosDe(t).paginas.length) { await borrarAutoguardado(t); return; }
      const { registro, fuentes } = serializar(claveAuto(t), 'Trabajo en curso', t);
      registro.posicion = numeroDe(t);   // en qué pestaña iba, por si se reordenaron
      await G.ventana.lista;
      registro.id = claveAuto(t);
      await G.bd.guardarExpediente(registro, fuentes);
      t.autoEscrito = true;
    } catch (e) {
      console.warn('autoguardado no disponible', e);
      autoguardar = false;
    }
  }

  async function borrarAutoguardado(t) {
    if (!t.autoEscrito) return;
    t.autoEscrito = false;
    try { await G.bd.borrarExpediente(claveAuto(t)); } catch (e) {}
  }

  /** Lo que estaba por guardarse se guarda ya, de SU tablero: al cambiar de tablero o al cerrar la ventana. */
  function adelantarAutoguardado() {
    if (!relojAuto) return;
    clearTimeout(relojAuto);
    relojAuto = null;
    autoguardarTablero(tableroActivo);
  }

  const fechaCorta = (ms) => {
    const d = new Date(ms || Date.now());
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
      ' ' + d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
  };

  /**
   * Corta por el MEDIO, no por el final. Los expedientes empiezan igual
   * («EXP. 10488-2026 ADQUISICION DE…») y lo que los distingue está al final,
   * así que cortando por detrás se leían todos iguales.
   */
  function nombreCorto(texto, tope) {
    const t = String(texto || '');
    const max = tope || 62;
    if (t.length <= max) return t;
    const cola = Math.min(22, Math.floor(max / 3));
    return t.slice(0, max - cola - 1).trimEnd() + '…' + t.slice(-cola).trimStart();
  }

  /** Para la lista: «hoy», «ayer» o la fecha. La hora solo si es de hoy. */
  const fechaLista = (ms) => {
    const d = new Date(ms || Date.now());
    const hoy = new Date();
    const dia = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const dias = Math.round((dia(hoy) - dia(d)) / 86400000);
    if (dias === 0) return 'hoy ' + d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
    if (dias === 1) return 'ayer';
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: '2-digit' });
  };

  const CADUCAN_AUTOGUARDADOS = 30 * 86400000;   // un mes

  /**
   * Al arrancar, ofrece seguir con lo que quedó abierto. Solo lo de las
   * ventanas que ya se cerraron: lo de otra ventana de Pdflash que sigue
   * abierta es de ella, y ofrecerlo aquí lo duplicaba.
   */
  async function comprobarAutoguardado() {
    try {
      const vivas = await G.ventana.vivas();
      const muertos = (await G.bd.listarAutoguardados()).filter((r) => !vivas.has(datosDeAuto(r.id).ventana));
      // Lo que nadie recuperó en un mes, o no tiene hojas, se borra solo: si
      // nunca se pulsaba «Continuar» ni «Descartar», los autoguardados de
      // cada sesión se iban sumando y ocupaban espacio con PDF que ya nadie usa.
      const caducado = (r) => !r.numPaginas || Date.now() - (r.fecha || 0) > CADUCAN_AUTOGUARDADOS;
      for (const r of muertos.filter(caducado)) { try { await G.bd.borrarExpediente(r.id); } catch (e) {} }
      const todos = muertos.filter((r) => !caducado(r));
      if (!todos.length) return;
      const regs = todos.slice(0, MAX_TABLEROS);   // los más recientes, si hubiera de más
      const nombres = regs.map((r) => `«${nombreCorto(r.resumen || r.origenNombre || 'Trabajo en curso', 26)}» (${r.numPaginas} pág.)`);
      $('#restaurarTexto').textContent = regs.length === 1
        ? `Quedó un trabajo sin terminar: «${nombreCorto(regs[0].resumen || regs[0].origenNombre || 'Trabajo en curso', 40)}», `
          + `${regs[0].numPaginas} página(s) del ${fechaCorta(regs[0].fecha)}.`.replace(/\.\.$/, '.')
        : `Quedaron ${regs.length} tableros sin terminar: `
          + (nombres.length > 4 ? nombres.slice(0, 3).join(' · ') + ` y ${nombres.length - 3} más` : nombres.join(' · ')) + '.';
      $('#btnRestaurar').textContent = regs.length === 1 ? 'Continuar donde lo dejé' : `Continuar con los ${regs.length} tableros`;
      $('#restaurar').hidden = false;
      $('#btnRestaurar').onclick = async () => {
        $('#restaurar').hidden = true;
        await restaurarAutoguardados(regs);
      };
      $('#btnDescartarAuto').onclick = async () => {
        $('#restaurar').hidden = true;
        for (const r of todos) { try { await G.bd.borrarExpediente(r.id); } catch (e) {} }
      };
    } catch (e) { /* sin base de datos: se sigue sin guardar */ }
  }

  /** Vuelve a poner cada tablero en su pestaña, en el orden en que estaban. */
  async function restaurarAutoguardados(regs) {
    // en el orden de sus pestañas (las de antes, sin posición, por su número)
    const lugar = (r) => r.posicion || datosDeAuto(r.id).slot || 99;
    const orden = regs.slice().sort((a, b) => (lugar(a) - lugar(b)) || ((b.fecha || 0) - (a.fecha || 0)));
    const reciente = regs.reduce((m, r) => ((r.fecha || 0) > (m.fecha || 0) ? r : m), regs[0]);
    let dondeSeguia = null;
    for (const r of orden) {
      let t = tableroActivo;
      if (datosDe(t).paginas.length) {
        t = crearTablero();
        if (!t) break;
        activarTablero(t.id, { interno: true });
      }
      // conserva su número (y su color) si está libre
      const quiere = datosDeAuto(r.id).slot;
      if (quiere && !tableros.some((x) => x !== t && x.slot === quiere)) t.slot = quiere;
      await restaurarExpediente(r);
      if (r === reciente) dondeSeguia = t;
      // queda en el autoguardado de ESTA ventana antes de soltar el de la otra:
      // si se cerrara justo en medio, no se pierde nada
      await autoguardarTablero(t);
      if (r.id !== claveAuto(t)) { try { await G.bd.borrarExpediente(r.id); } catch (e) {} }
    }
    if (dondeSeguia && dondeSeguia !== tableroActivo) activarTablero(dondeSeguia.id, { interno: true });
  }

  /* ---------------- lista de expedientes guardados ---------------- */
  async function pintarGuardados() {
    const lista = $('#listaGuardados');
    if (!lista) return;
    let regs = [];
    try { regs = await G.bd.listarExpedientes(); }
    catch (e) {
      lista.innerHTML = '';
      $('#espacioUsado').textContent = 'Este navegador no permite guardar expedientes.';
      return;
    }
    $('#contGuardados').textContent = regs.length;
    pintarMarcaRiel('#marcaGuardados', regs.length);

    // el buscador solo asoma cuando ya hay unos cuantos y estorba buscarlos a ojo
    const buscador = $('#buscarGuardados');
    if (buscador) buscador.hidden = regs.length < 5;
    const filtro = (buscador && !buscador.hidden ? buscador.value : '').trim().toLowerCase();
    const visibles = filtro
      ? regs.filter((r) => String(r.nombre || '').toLowerCase().includes(filtro))
      : regs;

    lista.innerHTML = '';
    visibles.forEach((r) => {
      const li = document.createElement('li');
      li.dataset.id = r.id;
      const datos = document.createElement('div');
      datos.className = 'guardado-datos';
      const nom = document.createElement('strong');
      nom.textContent = nombreCorto(r.nombre);
      nom.title = r.nombre;
      const meta = document.createElement('span');
      meta.textContent = `${r.numPaginas} pág. · ${fechaLista(r.fecha)}`;
      meta.title = fechaCorta(r.fecha);
      datos.append(nom, meta);

      const abrir = document.createElement('button');
      abrir.className = 'btn btn-mini';
      abrir.textContent = 'Abrir';
      abrir.className += ' guardado-abrir';
      abrir.addEventListener('click', () => abrirEnTablero(r));

      const renombrar = document.createElement('button');
      renombrar.className = 'btn btn-mini';
      renombrar.innerHTML = icono('editar');
      renombrar.setAttribute('aria-label', 'Cambiar el nombre');
      renombrar.title = 'Cambiarle el nombre a este expediente guardado';
      renombrar.addEventListener('click', async () => {
        const nuevo = await G.pedirTexto({
          titulo: 'Cambiar el nombre',
          mensaje: 'Solo cambia cómo se llama en la lista. No se toca ninguna hoja.',
          valor: r.nombre,
        });
        if (!nuevo || nuevo === r.nombre) return;
        await G.bd.renombrarExpediente(r.id, nuevo);
        // si está abierto en algún tablero, el taller y el nombre de salida lo siguen
        renombrarEnTableros(r.id, nuevo);
        await pintarGuardados();
        G.aviso(`Ahora se llama «${nuevo}».`, 'ok');
      });

      const borrar = document.createElement('button');
      borrar.className = 'btn btn-mini btn-peligro-suave';
      borrar.innerHTML = icono('cerrar');
      borrar.setAttribute('aria-label', 'Borrar');
      borrar.title = 'Borrar este expediente guardado';
      borrar.addEventListener('click', async () => {
        const sigue = await G.confirmar({
          titulo: 'Borrar el expediente guardado',
          mensaje: `Se borra «${r.nombre}» de la lista. Esto no toca los PDF de tu computadora.`,
          aceptar: 'Borrar',
          peligro: true,
        });
        if (!sigue) return;
        await G.bd.borrarExpediente(r.id);
        olvidarEnTableros(r.id);
        pintarGuardados();
      });

      // Las acciones van en su propia línea: apretadas al lado del nombre le
      // dejaban 125 px de 300, y dos expedientes distintos se leían igual.
      const acciones = document.createElement('div');
      acciones.className = 'guardado-acciones';
      acciones.append(abrir, renombrar, borrar);
      li.append(datos, acciones);
      lista.appendChild(li);
    });
    if (!visibles.length) {
      const p = document.createElement('p');
      p.className = 'nota';
      p.textContent = regs.length
        ? `Ninguno de los ${regs.length} guardados dice «${filtro}».`
        : 'Todavía no has guardado ningún expediente.';
      lista.appendChild(p);
    }
    marcarGuardadosAbiertos();
    const esp = await G.bd.espacio();
    $('#espacioUsado').textContent = esp && esp.total
      ? `Ocupado: ${(esp.usado / 1048576).toFixed(1)} MB de ${(esp.total / 1048576 / 1024).toFixed(1)} GB disponibles.`
      : '';
  }

  /* ---------------- nombre del archivo de salida ---------------- */
  // El nombre del PDF terminado sigue solo al documento que se está
  // trabajando. En cuanto lo escribes tú, manda el tuyo y deja de moverse.
  let nombreManual = false;

  /** Cómo se llama lo que hay ahora mismo en el taller. */
  function nombreDelTrabajo() {
    const escribiendo = ($('#guardarNombre').value || '').trim();
    if (escribiendo) return escribiendo;                       // lo que va a guardar
    if (expedienteAbierto && expedienteAbierto.nombre) return expedienteAbierto.nombre;
    // Lo que se adjunta va encima, así que el documento base es el de abajo:
    // el que lleva el folio 1 y da nombre al expediente.
    return nombreDeLaBase(E.paginas, E.paquetes);
  }

  function sincronizarNombreSalida() {
    const campo = $('#nombreSalida');
    if (!campo) return;
    if (!nombreManual) {
      const automatico = G.nombreSeguro(nombreDelTrabajo(), 'documento-unido');
      if (campo.value !== automatico) campo.value = automatico;
    }
    const nota = $('#nombreNotaTexto');
    const btn = $('#btnNombreAuto');
    if (!nota || !btn) return;
    nota.textContent = nombreManual
      ? 'Nombre puesto por ti.'
      : 'Toma el nombre del documento que estás trabajando.';
    btn.hidden = !nombreManual;
  }

  function volverANombreAutomatico() {
    nombreManual = false;
    sincronizarNombreSalida();
    G.aviso('El nombre vuelve a seguir al documento que estás trabajando.', 'ok');
  }

  async function guardarComoNuevo() {
    if (!E.paginas.length) { G.aviso('No hay nada que guardar todavía.', 'error'); return false; }
    const nombre = ($('#guardarNombre').value || '').trim()
      || G.nombreSeguro($('#nombreSalida').value, 'Expediente');
    G.cargando(true, 'Guardando el expediente…');
    try {
      const id = 'exp-' + Date.now().toString(36);
      const { registro, fuentes } = serializar(id, nombre);
      await G.bd.guardarExpediente(registro, fuentes);
      expedienteAbierto = { id, nombre };
      marcarGuardado();
      actualizarEstadoGuardado();
      $('#guardarNombre').value = '';
      sincronizarNombreSalida();
      await pintarGuardados();
      G.aviso(`Expediente «${nombre}» guardado.`, 'ok');
      return true;
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo guardar: ' + e.message, 'error');
      return false;
    } finally {
      G.cargando(false);
    }
  }

  async function actualizarGuardado() {
    if (!expedienteAbierto) return false;
    if (!E.paginas.length) { G.aviso('No hay nada que guardar todavía.', 'error'); return false; }
    if (tableroActivo.desfasado) {
      const sigue = await G.confirmar({
        titulo: 'Se guardó desde otra ventana',
        mensaje: `«${expedienteAbierto.nombre}» cambió en otra ventana de Pdflash después de que lo abrieras aquí. `
          + 'Si lo actualizas ahora, se pisa ese cambio.',
        aceptar: 'Actualizar igual',
        peligro: true,
      });
      if (!sigue) return false;
    }
    G.cargando(true, 'Actualizando el expediente…');
    try {
      const { registro, fuentes } = serializar(expedienteAbierto.id, expedienteAbierto.nombre);
      await G.bd.guardarExpediente(registro, fuentes);
      marcarGuardado();
      await pintarGuardados();
      G.aviso(`«${expedienteAbierto.nombre}» actualizado: no se pierde lo que acabas de firmar o adjuntar.`, 'ok');
      return true;
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo actualizar: ' + e.message, 'error');
      return false;
    } finally {
      G.cargando(false);
    }
  }

  function dejarDeEditar() {
    expedienteAbierto = null;
    tableroActivo.firmaGuardada = null;
    pintarTableros();
    marcarGuardadosAbiertos();
    actualizarEstadoGuardado();
    sincronizarNombreSalida();
  }

  /**
   * Vacía el taller para armar otro expediente, sin cerrar el navegador.
   * No borra el historial de deshacer por capricho: al soltar también los
   * PDF de origen, una vuelta atrás dejaría páginas apuntando a archivos
   * que ya no están en memoria.
   */
  async function empezarDeCero(opciones) {
    if (E.paginas.length && !(opciones && opciones.sinPreguntar && !sinGuardar(tableroActivo))) {
      // Antes decía «queda guardado» con solo tener un expediente abierto,
      // aunque lo último que se hizo en él no se hubiera guardado.
      if (sinGuardar(tableroActivo)) {
        if (!(await ofrecerGuardar(tableroActivo, { verbo: 'lo vacías', accion: 'vaciar', Accion: 'Vaciar' }))) return;
      } else {
        const sigue = await G.confirmar({
          titulo: 'Empezar otro expediente',
          mensaje: `Se vacía el taller. «${expedienteAbierto ? expedienteAbierto.nombre : nombreTablero(tableroActivo)}» `
            + 'queda guardado y lo puedes volver a abrir cuando quieras.',
          aceptar: 'Vaciar el taller',
        });
        if (!sigue) return;
      }
    }
    E.paginas = [];
    E.seleccion = new Set();
    E.paquetes = new Map();
    paqueteAbierto = null;
    vista = 'hojas';
    E.ancla = null;
    $('#buscarTexto').value = '';
    busqueda.texto = '';
    busqueda.turno++;
    historial.atras = [];
    historial.adelante = [];
    // los PDF de origen que ningún otro tablero usa se sueltan de la memoria
    soltarFuentesSinUso();
    expedienteAbierto = null;
    tableroActivo.firmaGuardada = null;
    tableroActivo.aparcado = null;
    nombreManual = false;
    $('#nombreSalida').value = 'documento-unido';
    $('#metaTitulo').value = '';
    $('#metaAutor').value = '';
    $('#guardarNombre').value = '';
    $('#divRangos').value = '';
    // la pantalla se refresca ya; el borrado del autoguardado va a disco y no
    // debe dejar la insignia "Editando…" visible mientras tanto
    pintar();
    G.aviso('Taller vacío. Ya puedes armar otro expediente.', 'ok');
    // si no se borra, al volver a entrar ofrecería recuperar lo descartado
    await borrarAutoguardado(tableroActivo);
  }

  /** Saca una sola hoja a su propio PDF, sin tocar el expediente. */
  async function descargarHoja(pagina) {
    G.cargando(true, 'Armando la hoja…');
    try {
      // se numera por su sitio en el expediente, para reconocerla después
      const n = String(E.paginas.indexOf(pagina) + 1).padStart(2, '0');
      const bytes = await G.construirPdf([pagina], opcionesSalida([pagina]));
      const base = G.nombreSeguro($('#nombreSalida').value, 'documento');
      // a Descargas a propósito: la carpeta vinculada es para el expediente
      // terminado, no para una hoja que se saca de paso
      const r = await G.guardarArchivo(
        bytes, `${base} - hoja ${n}.pdf`, 'application/pdf', { aDescargas: true });
      G.aviso(r.estado === 'cancelado'
        ? 'Descarga cancelada.'
        : `Hoja ${n} descargada (va a Descargas, no a la carpeta vinculada).`,
        r.estado === 'cancelado' ? '' : 'ok');
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo descargar la hoja: ' + e.message, 'error');
    } finally {
      G.cargando(false);
    }
  }


  /** Abre en grande, una al lado de otra, solo las hojas marcadas. */
  function compararMarcadas() {
    const objs = hojasVisibles().filter((p) => E.seleccion.has(p.uid));
    if (objs.length < 2) {
      G.aviso('Marca al menos dos hojas para compararlas una al lado de otra.', 'error');
      return;
    }
    lector.columnas = Math.min(4, objs.length);
    $('#lectorColumnas').value = String(lector.columnas);
    // comparando, el 100 % es «que las columnas llenen el ancho»
    $('#lectorZoom').value = '100';
    abrirLector(objs[0], { soloMarcadas: true });
    G.aviso(`Comparando ${objs.length} hoja(s). Cambia las columnas o el tamaño arriba.`, 'ok');
  }

  /** Baja las hojas marcadas en un solo PDF, siempre a Descargas. */
  async function descargarSeleccion() {
    const objs = seleccionadas();
    if (!objs.length) {
      G.aviso('Marca primero las hojas que quieres bajar.', 'error');
      return;
    }
    G.cargando(true, 'Armando el PDF…');
    try {
      const bytes = await G.construirPdf(objs, opcionesSalida(objs));
      const base = G.nombreSeguro($('#nombreSalida').value, 'documento');
      // a Descargas a propósito, como la hoja suelta: la carpeta vinculada es
      // para el expediente terminado, no para un recorte que se saca de paso
      const r = await G.guardarArchivo(
        bytes, `${base} - seleccion (${objs.length} hojas).pdf`, 'application/pdf',
        { aDescargas: true });
      G.aviso(r.estado === 'cancelado'
        ? 'Descarga cancelada.'
        : `${objs.length} hoja(s) descargadas en un PDF (van a Descargas).` + fraseComoImagen(ultimoInforme),
        r.estado === 'cancelado' ? '' : 'ok');
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo descargar la selección: ' + e.message, 'error');
    } finally {
      G.cargando(false);
    }
  }

  /* ---------------- imprimir ----------------
     Se arma el PDF de esas hojas tal como saldría al exportarlo —con sus
     folios, firmas y sellos—, pero sin comprimir: al papel va el detalle
     entero. Ese PDF se carga en un marco invisible y se le pide al visor de
     PDF del navegador que lo imprima, así sale su cuadro de impresión de
     siempre (impresora, copias, a doble cara…). Imprimir la pantalla de
     Pdflash no serviría: lo que se ve son miniaturas. */
  let marcoImpresion = null;

  async function imprimirHojas(objs, que) {
    if (!permitido('imprimir')) return;
    if (!objs || !objs.length) { G.aviso('Primero abre un PDF.', 'error'); return; }
    G.cargando(true, objs.length === 1 ? 'Preparando la hoja para imprimir…'
      : `Preparando ${objs.length} hojas para imprimir…`);
    let bytes;
    try {
      bytes = await G.construirPdf(objs, Object.assign(opcionesSalida(objs), { comprimir: null }));
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo preparar la impresión: ' + e.message, 'error');
      return;
    } finally {
      G.cargando(false);
    }
    mandarAImprimir(bytes, que || (objs.length === 1 ? 'la hoja' : `las ${objs.length} hojas`));
  }

  function mandarAImprimir(bytes, que) {
    // la impresión anterior ya salió: se suelta su PDF de la memoria
    if (marcoImpresion) {
      URL.revokeObjectURL(marcoImpresion.dataset.url);
      marcoImpresion.remove();
      marcoImpresion = null;
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    // Si el navegador no deja imprimir desde el marco (Firefox, Safari), se
    // abre el PDF en otra pestaña, que trae su propio botón de imprimir.
    const enOtraPestana = () => {
      const v = window.open(url, '_blank');
      if (v) G.aviso(`Abrí ${que} en otra pestaña: imprime desde ahí con Ctrl+P.`, 'ok');
      else G.aviso('El navegador bloqueó la pestaña para imprimir. Permite las ventanas emergentes '
        + 'para Pdflash y vuelve a intentarlo.', 'error');
    };
    const f = document.createElement('iframe');
    f.className = 'marco-impresion';
    f.title = 'Impresión';
    f.tabIndex = -1;
    f.setAttribute('aria-hidden', 'true');
    f.dataset.url = url;
    let lanzado = false;
    f.addEventListener('load', () => {
      if (lanzado) return;
      lanzado = true;
      // un respiro para que el visor de PDF termine de montarse
      setTimeout(() => {
        try {
          f.contentWindow.focus();
          f.contentWindow.print();
        } catch (e) {
          enOtraPestana();
        }
      }, 400);
    });
    f.src = url;
    document.body.appendChild(f);
    marcoImpresion = f;
  }

  /** Lo que se ve: la hoja del lector, las marcadas o, si no hay, todas. */
  function imprimirLoQueSeVe() {
    if (!E.paginas.length) { G.aviso('Primero abre un PDF.', 'error'); return; }
    if (lector.abierto) {
      const p = paginaActualLector();
      if (p) { imprimirHojas([p], 'la hoja ' + (E.paginas.indexOf(p) + 1)); return; }
    }
    const marcadas = hojasVisibles().filter((p) => E.seleccion.has(p.uid));
    if (marcadas.length) { imprimirHojas(marcadas, marcadas.length === 1 ? 'la hoja marcada' : `las ${marcadas.length} hojas marcadas`); return; }
    const todas = hojasVisibles();
    const paq = paqueteAbierto && E.paquetes.get(paqueteAbierto);
    imprimirHojas(todas, paq ? `«${paq.nombre}»` : (todas.length === 1 ? 'la hoja' : `las ${todas.length} hojas`));
  }

  /* ---------------- editor externo ---------------- */
  const EDITOR_POR_DEFECTO = 'https://pdfguru.com/app/account';
  const CLAVE_EDITOR = 'grapa.editor.url';

  function urlEditor() {
    const escrita = ($('#editorUrl').value || '').trim();
    if (escrita) return escrita;
    try { return localStorage.getItem(CLAVE_EDITOR) || EDITOR_POR_DEFECTO; } catch (e) {}
    return EDITOR_POR_DEFECTO;
  }

  /** El botón dice a dónde lleva, sacándolo de la propia dirección. */
  function pintarEditorExterno() {
    const btn = $('#btnEditorExterno');
    if (!btn) return;
    let donde = '';
    try { donde = new URL(urlEditor()).hostname.replace(/^www\./, ''); } catch (e) {}
    // No puede llamarse «Editar…»: al lado está «Editar texto», que es otra
    // cosa y no saca el documento del equipo. Confundirlos sale caro, porque
    // este sí lo descarga para que lo subas a una web ajena.
    btn.innerHTML = icono('externo') + (donde ? ' Subir a ' + G.escapaHtml(donde) : ' Subir a otra web');
    btn.title = donde
      ? `Guarda el PDF en Descargas y abre ${donde} en otra pestaña para que lo subas ahí. `
        + 'Lo que subas sale de tu computadora.'
      : 'Escribe primero la dirección de esa web en «Archivo ▸ Ajustes»';
  }

  /**
   * Guarda lo que se está viendo y abre el editor externo. La pestaña se abre
   * antes de armar el PDF: si se abriera después, el navegador la tomaría por
   * una ventana emergente no pedida y la bloquearía.
   */
  async function editarFuera() {
    if (!permitido('subirWeb')) return;
    const objs = E.seleccion.size ? seleccionadas() : hojasVisibles();
    if (!objs.length) { G.aviso('Primero abre un PDF.', 'error'); return; }
    const destino = urlEditor();
    let bien = true;
    try { new URL(destino); } catch (e) { bien = false; }
    if (!bien) {
      G.aviso('La dirección del editor no es válida. Revísala en «Archivo ▸ Ajustes».', 'error');
      return;
    }
    window.open(destino, '_blank', 'noopener,noreferrer');
    G.cargando(true, 'Armando el PDF para editar…');
    try {
      const bytes = await G.construirPdf(objs, opcionesSalida(objs));
      const base = G.nombreSeguro($('#nombreSalida').value, 'documento');
      // a Descargas, como la hoja suelta: es un archivo de paso para subirlo
      // a otro sitio, no tiene por qué acabar en la carpeta del expediente
      const r = await G.guardarArchivo(
        bytes, `${base} - para editar.pdf`, 'application/pdf', { aDescargas: true });
      G.aviso(r.estado === 'cancelado'
        ? 'Se abrió el editor, pero no se guardó el PDF.'
        : `«${base} - para editar.pdf» está en Descargas (${objs.length} hoja(s)). `
          + 'Arrástralo en la pestaña que se abrió.', r.estado === 'cancelado' ? '' : 'ok');
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo armar el PDF: ' + e.message, 'error');
    } finally {
      G.cargando(false);
    }
  }

  /* ---------------- capturas ----------------
     Marcar un trozo de una hoja y llevárselo como imagen, para pegarlo en
     un correo, un informe o donde haga falta. La captura NO se saca del
     lienzo que se está viendo —que está al tamaño de la pantalla y saldría
     borroso al pegarlo— sino de un dibujo nuevo a alta resolución, y encima
     se le pintan los sellos que lleve la hoja, para que salga tal como se
     ve.                                                                   */
  const ANCHO_CAPTURA = 2400;
  let capturando = false;
  let modoCaptura = 'imagen';     // 'imagen' (se lleva como imagen) o 'texto' (se copia su texto)
  let arrastreCaptura = null;

  function pintarBotonCaptura() {
    const b = $('#lectorCapturar');
    if (b) b.classList.toggle('activo', capturando && modoCaptura === 'imagen');
    const t = $('#lectorCopiarTexto');
    if (t) t.classList.toggle('activo', capturando && modoCaptura === 'texto');
    document.body.classList.toggle('capturando', capturando);
  }

  function alternarCaptura(si, modo) {
    const nuevo = modo || 'imagen';
    if (si !== false && editando) alternarEdicion(false);
    // pulsar el otro botón no apaga: cambia de herramienta
    if (si == null && capturando && modoCaptura !== nuevo) si = true;
    capturando = si == null ? !capturando : si;
    modoCaptura = nuevo;
    quitarMarcoCaptura();
    pintarBotonCaptura();
    if (!capturando) cerrarTextoCopiado();
    if (capturando) {
      G.aviso(nuevo === 'texto'
        ? 'Arrastra sobre la hoja para marcar el texto que quieres copiar.'
        : 'Arrastra sobre la hoja para marcar el trozo que quieres.', '');
    }
  }

  function quitarMarcoCaptura() {
    $$('.captura-marco').forEach((m) => m.remove());
    arrastreCaptura = null;
  }

  /** Dibuja los sellos de la hoja sobre la captura, como se ven en pantalla. */
  function dibujarSellosEn(ctx, pagina, W, H) {
    const vis = visDe(pagina);
    const k = W / vis.w;
    const pendientes = [];
    pagina.sellos.forEach((s) => {
      ctx.save();
      ctx.globalAlpha = s.opacidad == null ? 1 : s.opacidad;
      if (s.rol === 'texto' && s.img && s.cajaImg) {
        const q = s.cajaImg, d = giroDeMas(pagina, s), p0 = girarPunto(q.x, q.y, d);
        const img = new window.Image();
        pendientes.push(new Promise((listo) => {
          img.onload = () => {
            ctx.save();
            ctx.translate(p0.x * W, p0.y * H);
            if (d) ctx.rotate((d * Math.PI) / 180);
            ctx.drawImage(img, 0, 0, q.w * (d % 180 ? H : W), q.h * (d % 180 ? W : H));
            ctx.restore();
            listo();
          };
          img.onerror = () => listo();
          img.src = s.img;
        }));
        ctx.restore();
        return;
      }
      if (s.rol === 'texto') { dibujarTextoEn(ctx, pagina, s, W, H); ctx.restore(); return; }
      if (s.rol === 'firma') {
        const firma = G.firmaPorId(s.firmaId);
        if (!firma) { ctx.restore(); return; }
        const an = s.fw * W, al = an * (firma.alto / firma.ancho) * estiraDe(s);
        const x = s.fx * W, y = s.fy * H;
        const img = new window.Image();
        pendientes.push(new Promise((listo) => {
          img.onload = () => {
            ctx.save();
            ctx.globalAlpha = s.opacidad == null ? 1 : s.opacidad;
            ctx.translate(x, y + al);
            if (s.giro) ctx.rotate((-s.giro * Math.PI) / 180);
            ctx.drawImage(img, 0, -al, an, al);
            ctx.restore();
            listo();
          };
          img.onerror = () => listo();
          img.src = firma.dataUrl;
        }));
      } else {
        const texto = s.rol === 'folio'
          ? String(s.plantilla || '{n}')
              .replace(/\{n\}/g, String(folios.get(pagina.uid) != null ? folios.get(pagina.uid) : ''))
              .replace(/\{t\}/g, String(totalFolios))
          : String(s.texto || '');
        const margen = G.mm(s.margen == null ? 12 : s.margen);
        const pt = G.puntoPorCodigo(s.pos || 'ad', vis, margen);
        const tam = Math.max(4, (s.tam || 11) * k);
        ctx.font = tam + 'px Helvetica, Arial, sans-serif';
        ctx.fillStyle = s.color || '#111';
        ctx.textAlign = pt.alineaH === 'c' ? 'center' : pt.alineaH === 'd' ? 'right' : 'left';
        ctx.textBaseline = pt.alineaV === 'c' ? 'middle' : pt.alineaV === 'b' ? 'bottom' : 'top';
        ctx.translate((pt.x / vis.w) * W, (pt.y / vis.h) * H);
        if (s.giro) ctx.rotate((-s.giro * Math.PI) / 180);
        ctx.fillText(texto, 0, 0);
      }
      ctx.restore();
    });
    return Promise.all(pendientes);
  }

  /** Saca el trozo marcado, en fracciones de la hoja, como un lienzo aparte. */
  async function sacarCaptura(pagina, f) {
    const grande = await G.renderGrande(pagina, ANCHO_CAPTURA);
    const ctx0 = grande.getContext('2d');
    await dibujarSellosEn(ctx0, pagina, grande.width, grande.height);
    const x = Math.round(f.x * grande.width), y = Math.round(f.y * grande.height);
    const an = Math.max(1, Math.round(f.an * grande.width));
    const al = Math.max(1, Math.round(f.al * grande.height));
    const trozo = document.createElement('canvas');
    trozo.width = an; trozo.height = al;
    trozo.getContext('2d').drawImage(grande, x, y, an, al, 0, 0, an, al);
    return trozo;
  }

  async function terminarCaptura(pagina, f) {
    if (f.an < 0.004 || f.al < 0.004) { quitarMarcoCaptura(); return; }
    G.cargando(true, 'Preparando la captura…');
    try {
      const trozo = await sacarCaptura(pagina, f);
      const blob = await new Promise((r) => trozo.toBlob(r, 'image/png'));
      quitarMarcoCaptura();
      alternarCaptura(false);
      abrirCaptura(blob, trozo.width, trozo.height);
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo hacer la captura: ' + e.message, 'error');
    } finally {
      G.cargando(false);
    }
  }

  /* ---------- copiar el texto de un trozo de hoja ----------
     Marcas un recuadro y el texto que haya dentro queda en el portapapeles,
     listo para pegarlo en otro programa. Si la hoja es un escaneo se lee con
     el reconocimiento de texto; si trae texto de verdad, se usa ese. Siempre
     queda a la vista lo que se copió, para corregirlo antes de pegar.      */
  let textoLeido = [];          // los renglones de la última lectura
  const preferencia = {
    leer() { try { return localStorage.getItem('pdflash-texto-una-linea') === '1'; } catch (e) { return false; } },
    poner(v) { try { localStorage.setItem('pdflash-texto-una-linea', v ? '1' : '0'); } catch (e) { /* sin almacenamiento */ } },
  };

  function cerrarTextoCopiado() {
    const p = $('#textoCopiado');
    if (p) p.hidden = true;
  }

  async function copiarAlPortapapeles(texto) {
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch (e) {
      // sin permiso o sin gesto reciente: se prueba por el camino antiguo
      const caja = $('#textoCopiadoCaja');
      try {
        caja.focus();
        caja.select();
        return document.execCommand('copy');
      } catch (e2) { return false; }
    }
  }

  function textoParaCopiar() {
    return G.unirLineas(textoLeido, $('#textoUnaLinea').checked);
  }

  async function copiarTextoLeido(desdeBoton) {
    const caja = $('#textoCopiadoCaja');
    const texto = caja.value;
    if (!texto.trim()) return;
    const ok = await copiarAlPortapapeles(texto);
    const estado = $('#textoCopiadoEstado');
    estado.textContent = ok ? 'Copiado: pégalo con Ctrl+V' : 'No se pudo copiar solo: pulsa «Copiar»';
    estado.classList.toggle('ok', ok);
    if (ok && desdeBoton) G.aviso('Texto copiado.', 'ok');
  }

  async function terminarTexto(pagina, f, marco) {
    if (f.an < 0.006 || f.al < 0.004) { quitarMarcoCaptura(); return; }
    if (marco) marco.classList.add('leyendo');
    const baja = G.alEstadoOcr((t) => { if (t) G.progreso(t); });
    G.cargando(true, 'Leyendo el texto…');
    try {
      const r = await G.textoDeZona(pagina, f);
      textoLeido = r.lineas;
      const texto = textoParaCopiar();
      quitarMarcoCaptura();
      if (!texto.trim()) {
        cerrarTextoCopiado();
        G.aviso('No se encontró texto en ese recuadro. Marca un poco más grande.', 'error');
        return;
      }
      $('#textoCopiadoCaja').value = texto;
      $('#textoCopiadoFuente').textContent = r.origen === 'ocr' ? 'leído de un escaneo: revisa las cifras' : 'texto del documento';
      $('#textoCopiado').hidden = false;
      await copiarTextoLeido(false);
    } catch (e) {
      console.error(e);
      quitarMarcoCaptura();
      G.aviso('No se pudo leer el texto: ' + e.message, 'error');
    } finally {
      baja();
      G.cargando(false);
    }
  }

  function conectarTextoCopiado() {
    $('#textoCopiadoCopiar').addEventListener('click', () => copiarTextoLeido(true));
    $('#textoCopiadoCerrar').addEventListener('click', cerrarTextoCopiado);
    $('#textoUnaLinea').checked = preferencia.leer();
    $('#textoUnaLinea').addEventListener('change', (ev) => {
      preferencia.poner(ev.target.checked);
      if (textoLeido.length) { $('#textoCopiadoCaja').value = textoParaCopiar(); copiarTextoLeido(false); }
    });
    // a mano también se puede corregir y volver a copiar
    $('#textoCopiadoCaja').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); copiarTextoLeido(true); }
      ev.stopPropagation();
    });
  }

  function abrirCaptura(blob, an, al) {
    const url = URL.createObjectURL(blob);
    $('#capturaPrevia').src = url;
    $('#capturaMedidas').textContent = an + ' × ' + al + ' px · ' + enMb(blob.size);
    $('#modalCaptura').hidden = false;
    $('#modalCaptura').dataset.url = url;
    $('#btnCapturaCopiar').onclick = async () => {
      try {
        await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
        G.aviso('Copiado. Pégalo donde quieras con Ctrl+V.', 'ok');
        cerrarCaptura();
      } catch (e) {
        // sin permiso de portapapeles: queda la descarga, que siempre funciona
        G.aviso('El navegador no dejó copiar. Usa «Descargar».', 'error');
      }
    };
    $('#btnCapturaDescargar').onclick = async () => {
      const base = G.nombreSeguro($('#nombreSalida').value, 'recorte');
      await G.guardarArchivo(new Uint8Array(await blob.arrayBuffer()),
        base + ' - captura.png', 'image/png', { aDescargas: true });
      G.aviso('La captura está en Descargas.', 'ok');
      cerrarCaptura();
    };
  }

  function cerrarCaptura() {
    const m = $('#modalCaptura');
    if (m.dataset.url) { URL.revokeObjectURL(m.dataset.url); delete m.dataset.url; }
    m.hidden = true;
  }

  function conectarCaptura() {
    const zona = $('#lectorHojas');
    zona.addEventListener('mousedown', (ev) => {
      if (!capturando || ev.button !== 0) return;
      const hoja = ev.target.closest('.hoja');
      if (!hoja) return;
      ev.preventDefault();
      const caja = hoja.getBoundingClientRect();
      const marco = document.createElement('div');
      marco.className = 'captura-marco';
      hoja.appendChild(marco);
      arrastreCaptura = { hoja, caja, x0: ev.clientX, y0: ev.clientY, marco };
    });
    window.addEventListener('mousemove', (ev) => {
      const a = arrastreCaptura;
      if (!a) return;
      const x = Math.min(Math.max(ev.clientX, a.caja.left), a.caja.right);
      const y = Math.min(Math.max(ev.clientY, a.caja.top), a.caja.bottom);
      const izq = Math.min(a.x0, x) - a.caja.left, arr = Math.min(a.y0, y) - a.caja.top;
      a.marco.style.left = izq + 'px';
      a.marco.style.top = arr + 'px';
      a.marco.style.width = Math.abs(x - a.x0) + 'px';
      a.marco.style.height = Math.abs(y - a.y0) + 'px';
    });
    window.addEventListener('mouseup', (ev) => {
      const a = arrastreCaptura;
      if (!a) return;
      arrastreCaptura = null;
      const x = Math.min(Math.max(ev.clientX, a.caja.left), a.caja.right);
      const y = Math.min(Math.max(ev.clientY, a.caja.top), a.caja.bottom);
      const f = {
        x: (Math.min(a.x0, x) - a.caja.left) / a.caja.width,
        y: (Math.min(a.y0, y) - a.caja.top) / a.caja.height,
        an: Math.abs(x - a.x0) / a.caja.width,
        al: Math.abs(y - a.y0) / a.caja.height,
      };
      const pagina = hojasLector()[Number(a.hoja.dataset.indice)];
      if (!pagina) quitarMarcoCaptura();
      else if (modoCaptura === 'texto') terminarTexto(pagina, f, a.marco);
      else terminarCaptura(pagina, f);
    });
  }

  /* =========================================================
     EDITAR TEXTO · dentro de Pdflash
     En «Ver en grande», con «Editar texto» encendido, cada trozo de texto
     de la hoja se puede pulsar y corregir ahí mismo, y pulsando en un sitio
     vacío se escribe texto nuevo. Vale para un PDF con texto y para un
     escaneo, que se lee primero con el lector de escaneos.

     Cada corrección es un sello más de la hoja (rol «texto»): un parche del
     color del papel que tapa lo que había y, encima, lo nuevo. Por eso se
     deshace con Ctrl+Z, se guarda con el expediente, se puede volver a
     cambiar y viaja con la hoja como una firma. Al exportar se escribe en el
     PDF como texto de verdad.
     ========================================================= */
  const FAMILIAS_CSS = {
    sans: 'Helvetica, Arial, "Liberation Sans", sans-serif',
    serif: '"Times New Roman", Times, "Liberation Serif", serif',
    mono: '"Courier New", Courier, "Liberation Mono", monospace',
    signos: '"Segoe UI Symbol", "Apple Symbols", "DejaVu Sans", "Noto Sans Symbols2", sans-serif',
    // la gemela libre de Calibri, que es la que queda dentro del PDF
    calibri: G.cssDeLetra('calibri'),
  };
  const NS_SVG = 'http://www.w3.org/2000/svg';
  let editando = false;
  let edicion = null;             // la caja abierta: { hoja, pagina, m, nodo, campo }
  let ultimoEstilo = { tam: 11, color: '#111111', familia: 'sans', negrita: false, cursiva: false };

  /** Un punto guardado con la hoja girada de una manera, visto con `giro` grados más. */
  function girarPunto(x, y, giro) {
    switch (G.norm(giro || 0)) {
      case 90: return { x: 1 - y, y: x };
      case 180: return { x: 1 - x, y: 1 - y };
      case 270: return { x: y, y: 1 - x };
      default: return { x, y };
    }
  }
  const giroDeMas = (pagina, s) => G.norm(pagina.giro - (s.giroAl == null ? pagina.giro : s.giroAl));
  const cajaDeTapa = (t) => ({ x0: t.x, x1: t.x + t.w, y0: t.y, y1: t.y + t.h });

  /** Los textos corregidos o añadidos de la hoja, como se ven: un dibujo que crece con ella. */
  function nodoTextos(pagina, vis) {
    const textos = pagina.sellos.filter((s) => s.rol === 'texto');
    if (!textos.length) return null;
    const svg = document.createElementNS(NS_SVG, 'svg');
    svg.setAttribute('class', 'sellos-texto');
    svg.setAttribute('viewBox', `0 0 ${vis.w} ${vis.h}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    textos.forEach((s) => {
      const d = giroDeMas(pagina, s);
      if (esFigura(s)) { svg.appendChild(elementoFigura(s, vis, d)); return; }
      if (s.img && s.cajaImg) {
        // un renglón de escaneo rehecho con su propia letra: es una foto, y se pone tal cual
        const q = s.cajaImg, im = document.createElementNS(NS_SVG, 'image');
        im.setAttribute('href', s.img);
        im.setAttribute('preserveAspectRatio', 'none');
        im.setAttribute('width', q.w * (d % 180 ? vis.h : vis.w)); im.setAttribute('height', q.h * (d % 180 ? vis.w : vis.h));
        const p0 = girarPunto(q.x, q.y, d);
        im.setAttribute('transform', `translate(${p0.x * vis.w} ${p0.y * vis.h}) rotate(${d})`);
        svg.appendChild(im);
        return;
      }
      if (s.tapa) {
        const c = G.girarCaja(cajaDeTapa(s.tapa), d);
        const r = document.createElementNS(NS_SVG, 'rect');
        r.setAttribute('x', c.x0 * vis.w); r.setAttribute('y', c.y0 * vis.h);
        r.setAttribute('width', (c.x1 - c.x0) * vis.w); r.setAttribute('height', (c.y1 - c.y0) * vis.h);
        r.setAttribute('fill', s.tapa.color || '#ffffff');
        if (s.tapa.opacidad != null) { r.setAttribute('fill-opacity', s.tapa.opacidad); r.style.mixBlendMode = 'multiply'; }
        svg.appendChild(r);
      }
      if (String(s.texto || '').trim()) {
        // un expediente guardado con texto en Calibri: la letra se trae al verlo (el navegador
        // la pone sola en cuanto llega)
        if (G.esLetraPropia(s.familia) && !G.letraLista(s.familia)) G.cargarLetra(s.familia);
        const p = girarPunto(s.x, s.y, d);
        const t = document.createElementNS(NS_SVG, 'text');
        t.setAttribute('x', p.x * vis.w); t.setAttribute('y', p.y * vis.h);
        t.setAttribute('font-size', s.tam || 11);
        t.setAttribute('font-family', FAMILIAS_CSS[s.familia] || FAMILIAS_CSS.sans);
        if (s.negrita) t.setAttribute('font-weight', '700');
        if (s.cursiva) t.setAttribute('font-style', 'italic');
        t.setAttribute('fill', s.color || '#111111');
        t.setAttribute('xml:space', 'preserve');
        const e = s.estira || 1;
        if (d || e !== 1) {
          t.setAttribute('x', 0); t.setAttribute('y', 0);
          t.setAttribute('transform', `translate(${p.x * vis.w} ${p.y * vis.h}) rotate(${d}) scale(${e} 1)`);
        }
        t.textContent = s.texto;
        svg.appendChild(t);
      }
    });
    return svg;
  }

  /** Una figura como elemento SVG, en las medidas de la hoja vista (`d`: giro de más desde que se puso). */
  function elementoFigura(s, vis, d) {
    const ps = puntosDeFigura(s).map((q) => girarPunto(q.x, q.y, d)).map((q) => ({ x: q.x * vis.w, y: q.y * vis.h }));
    let el;
    if (s.tipo === 'trazo') {
      el = document.createElementNS(NS_SVG, 'path');
      el.setAttribute('d', ps.map((q, i) => (i ? 'L' : 'M') + q.x.toFixed(2) + ' ' + q.y.toFixed(2)).join(' '));
    } else if (s.tipo === 'linea') {
      el = document.createElementNS(NS_SVG, 'line');
      el.setAttribute('x1', ps[0].x); el.setAttribute('y1', ps[0].y); el.setAttribute('x2', ps[1].x); el.setAttribute('y2', ps[1].y);
    } else {
      const x0 = Math.min(ps[0].x, ps[1].x), x1 = Math.max(ps[0].x, ps[1].x), y0 = Math.min(ps[0].y, ps[1].y), y1 = Math.max(ps[0].y, ps[1].y);
      if (s.tipo === 'rect') {
        el = document.createElementNS(NS_SVG, 'rect');
        el.setAttribute('x', x0); el.setAttribute('y', y0); el.setAttribute('width', x1 - x0); el.setAttribute('height', y1 - y0);
      } else {
        el = document.createElementNS(NS_SVG, 'ellipse');
        el.setAttribute('cx', (x0 + x1) / 2); el.setAttribute('cy', (y0 + y1) / 2);
        el.setAttribute('rx', (x1 - x0) / 2); el.setAttribute('ry', (y1 - y0) / 2);
      }
    }
    el.setAttribute('stroke', s.color || '#d0021b');
    el.setAttribute('stroke-width', s.grosor || 2);
    el.setAttribute('stroke-linecap', 'round');
    el.setAttribute('stroke-linejoin', 'round');
    if (s.relleno && (s.tipo === 'rect' || s.tipo === 'elipse')) { el.setAttribute('fill', s.color || '#d0021b'); el.setAttribute('fill-opacity', '0.18'); }
    else el.setAttribute('fill', 'none');
    return el;
  }

  /** Lo mismo, pintado en un lienzo (las capturas). */
  function dibujarFiguraEn(ctx, pagina, s, W, H) {
    const vis = visDe(pagina), d = giroDeMas(pagina, s);
    const ps = puntosDeFigura(s).map((q) => girarPunto(q.x, q.y, d)).map((q) => ({ x: q.x * W, y: q.y * H }));
    ctx.strokeStyle = ctx.fillStyle = s.color || '#d0021b';
    ctx.lineWidth = (s.grosor || 2) * (W / vis.w);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    if (s.tipo === 'trazo' || s.tipo === 'linea') ps.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    else {
      const x0 = Math.min(ps[0].x, ps[1].x), x1 = Math.max(ps[0].x, ps[1].x), y0 = Math.min(ps[0].y, ps[1].y), y1 = Math.max(ps[0].y, ps[1].y);
      if (s.tipo === 'rect') ctx.rect(x0, y0, x1 - x0, y1 - y0);
      else ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, Math.PI * 2);
      if (s.relleno) { ctx.save(); ctx.globalAlpha = 0.18; ctx.fill(); ctx.restore(); }
    }
    ctx.stroke();
  }

  function dibujarTextoEn(ctx, pagina, s, W, H) {
    if (esFigura(s)) { dibujarFiguraEn(ctx, pagina, s, W, H); return; }
    const vis = visDe(pagina), k = W / vis.w, d = giroDeMas(pagina, s);
    if (s.tapa) {
      const c = G.girarCaja(cajaDeTapa(s.tapa), d);
      ctx.save();
      if (s.tapa.opacidad != null) { ctx.globalAlpha = s.tapa.opacidad; ctx.globalCompositeOperation = 'multiply'; }
      ctx.fillStyle = s.tapa.color || '#ffffff';
      ctx.fillRect(c.x0 * W, c.y0 * H, (c.x1 - c.x0) * W, (c.y1 - c.y0) * H);
      ctx.restore();
    }
    if (!String(s.texto || '').trim()) return;
    const p = girarPunto(s.x, s.y, d);
    ctx.font = `${s.cursiva ? 'italic ' : ''}${s.negrita ? 'bold ' : ''}${(s.tam || 11) * k}px ${FAMILIAS_CSS[s.familia] || FAMILIAS_CSS.sans}`;
    ctx.fillStyle = s.color || '#111111';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.translate(p.x * W, p.y * H);
    if (d) ctx.rotate((d * Math.PI) / 180);
    if (s.estira) ctx.scale(s.estira, 1);
    ctx.fillText(s.texto, 0, 0);
  }

  /** Cuánto ocupa un texto a tamaño 1, con la letra del navegador más parecida. */
  let lienzoMedir = null;
  function anchoTexto(texto, estilo) {
    if (!lienzoMedir) lienzoMedir = document.createElement('canvas').getContext('2d');
    lienzoMedir.font = `${estilo.cursiva ? 'italic ' : ''}${estilo.negrita ? 'bold ' : ''}100px ${FAMILIAS_CSS[estilo.familia] || FAMILIAS_CSS.sans}`;
    return lienzoMedir.measureText(texto).width / 100;
  }

  /** Lo que ocupa la tinta de un texto a tamaño 1 (sin el aire de los lados) y cuánto aire lleva a la izquierda. */
  function tintaTexto(texto, estilo) {
    anchoTexto(texto, estilo);                 // deja puesta la letra en el lienzo de medir
    const m = lienzoMedir.measureText(texto);
    if (m.actualBoundingBoxRight == null) return { ancho: m.width / 100, izq: 0 };
    return { ancho: (m.actualBoundingBoxRight + m.actualBoundingBoxLeft) / 100, izq: -m.actualBoundingBoxLeft / 100 };
  }

  /* ---------- los trozos de texto de una hoja ---------- */

  const trozosLeidos = new Map();
  const claveTrozos = (p) => `${p.fuenteId}:${p.indice}:${G.norm(p.giro)}:${p.enderezo || 0}`;

  /**
   * Los trozos que se pueden pulsar: cada renglón, partido donde hay un hueco
   * grande (las columnas de una tabla van cada una por su lado, para que
   * corregir un precio no arrastre la descripción de al lado).
   */
  function armarTrozo(grupo, lec, vis) {
    const th = ((lec.torcida || 0) * Math.PI) / 180;
    let texto = '';
    grupo.forEach((w, i) => {
      if (i) {
        const hueco = (w.x0 - grupo[i - 1].x1) * vis.w, alto = (w.y1 - w.y0) * vis.h;
        // un PDF parte «48,000.00» en trozos que se tocan: esos van pegados
        texto += lec.origen === 'texto' && hueco < alto * 0.12 ? '' : ' ';
      }
      texto += w.t;
    });
    const t = {
      texto, origen: lec.origen, palabras: grupo, lec,
      x0: Math.min(...grupo.map((w) => w.x0)), x1: Math.max(...grupo.map((w) => w.x1)),
      y0: Math.min(...grupo.map((w) => w.y0)), y1: Math.max(...grupo.map((w) => w.y1)),
    };
    if (th) {
      // se leyó enderezada: el trozo vuelve a donde está en la hoja torcida
      const co = Math.cos(th), si = Math.sin(th);
      const cx = ((t.x0 + t.x1) / 2 - 0.5) * vis.w, cy = ((t.y0 + t.y1) / 2 - 0.5) * vis.h;
      const mx = (cx * co + cy * si - cx) / vis.w, my = (-cx * si + cy * co - cy) / vis.h;
      t.x0 += mx; t.x1 += mx; t.y0 += my; t.y1 += my;
    }
    return texto.trim() && t.x1 > t.x0 && t.y1 > t.y0 ? t : null;
  }

  function trozosDe(pagina) {
    const k = claveTrozos(pagina);
    if (trozosLeidos.has(k)) return trozosLeidos.get(k);
    const p = (async () => {
      const lec = await G.leerLineas(pagina);
      // una hoja que hubo que girar para poder leerla: sus letras están de cabeza o de lado
      if (lec.girada) return { trozos: [], girada: true, origen: lec.origen };
      const vis = visDe(pagina);
      let trozos = [];
      (lec.lineas || []).forEach((l) => {
        const ws = (l.palabras || []).slice().sort((a, b) => a.x0 - b.x0);
        let grupo = [];
        const cerrar = () => {
          const t = grupo.length ? armarTrozo(grupo, lec, vis) : null;
          if (t) trozos.push(t);
          grupo = [];
        };
        ws.forEach((w) => {
          const previo = grupo[grupo.length - 1];
          if (previo && (w.x0 - previo.x1) * vis.w > (l.y1 - l.y0) * vis.h * 1.1) cerrar();
          grupo.push(w);
        });
        cerrar();
      });
      // lo que no es texto pero se ve —letras dibujadas, una foto pegada, la fila de asteriscos
      // de una celda vacía, la palabra que al lector se le escapó—: también se puede pulsar
      try {
        const r = await tintaSinLeer(pagina, trozos);
        trozos = r.trozos.concat(r.sueltas);
      } catch (e) { console.warn('No se pudo buscar la tinta sin leer', e); }
      return { trozos, girada: false, origen: lec.origen };
    })();
    trozosLeidos.set(k, p);
    p.catch(() => trozosLeidos.delete(k));
    return p;
  }

  /* ---------- lo que se ve y no es texto ----------
     «Editar texto» ofrece todo lo que hay en la hoja, no solo lo que el PDF
     trae como texto o lo que el lector de escaneos supo leer. La tinta que no
     quedó en ningún trozo se ofrece igual, sin leerla todavía: qué dice se
     averigua cuando se pulsa (`afinarTrozo`).                              */

  const LETRAS_RARAS = (texto) => Array.from(texto).some((c) => !/\s/.test(c) && !G.seEscribe(c));
  /** «*****», «-----», «xxxx»: el relleno de una celda vacía. */
  const esRelleno = (texto) => /^([*\-._=xX#+~·•])\1{2,}$/.test(String(texto || '').replace(/\s/g, ''));
  // sin leerla todavía, una fila de relleno se reconoce de lejos: baja y larga, de muchas manchas
  const pareceRelleno = (t) => (t.sinLeer ? t.manchas >= 4 && t.larga : esRelleno(t.texto));
  // lo que el lector suele leer donde hay asteriscos: «8888», «sss8», «xx»
  const MAL_LEIDO = (texto) => /^[sS8$xX*+·.\-_=~oO0#%&]{2,10}$/.test(texto) && new Set(texto).size <= 2;

  async function tintaSinLeer(pagina, trozos) {
    if (!G.tintaSuelta) return { trozos, sueltas: [] };
    const lienzo = await lienzoParaCopiar(pagina);
    const vis = visDe(pagina);
    // Lo que el lector leyó sin entender no vale como texto: signos que no existen en español,
    // o un trozo de una fila de asteriscos leído como «sss8». Se suelta, y su tinta se ofrece
    // entera con la de al lado (al pulsarla se mira en grande qué es).
    const buenos = trozos.filter((t) => t.origen === 'texto' || !(LETRAS_RARAS(t.texto) || MAL_LEIDO(t.texto.replace(/\s/g, ''))));
    const lec = { origen: 'ocr', lineas: [] };
    const sueltas = G.tintaSuelta(lienzo, buenos, lienzo.width / vis.w).map((c) => ({
      texto: '', origen: 'ocr', suelta: true, sinLeer: true, palabras: [], lec, x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, manchas: c.n,
      larga: (c.x1 - c.x0) * vis.w > (c.y1 - c.y0) * vis.h * 5,
    }));
    return { trozos: buenos, sueltas };
  }

  /** Un trozo de la hoja en grande, con aire alrededor, para mirarlo de cerca: { lienzo, caja }. */
  async function zonaDe(pagina, t) {
    const vis = visDe(pagina);
    const altoPt = Math.max(0.5, (t.y1 - t.y0) * vis.h), anchoPt = Math.max(0.5, (t.x1 - t.x0) * vis.w);
    const aire = altoPt * 0.7;
    const f = { x0: Math.max(0, t.x0 - aire / vis.w), x1: Math.min(1, t.x1 + aire / vis.w),
                y0: Math.max(0, t.y0 - aire / vis.h), y1: Math.min(1, t.y1 + aire / vis.h) };
    const grande = await lienzoParaCopiar(pagina);
    const ppt = grande.width / vis.w;
    let lienzo, escala = ppt;
    if (altoPt * ppt < 30 && !pagina.enderezo) {
      // letra chica: se vuelve a dibujar ese trozo, más grande (un PDF dibujado sale nítido a cualquier tamaño)
      escala = Math.min(40 / altoPt, 3400 / (anchoPt + 2 * aire), 30);
      try { lienzo = await G.renderZona(pagina, f, escala); } catch (e) { lienzo = null; escala = ppt; }
    }
    if (!lienzo) {
      const x = Math.floor(f.x0 * grande.width), y = Math.floor(f.y0 * grande.height);
      lienzo = document.createElement('canvas');
      lienzo.width = Math.max(1, Math.ceil(f.x1 * grande.width) - x);
      lienzo.height = Math.max(1, Math.ceil(f.y1 * grande.height) - y);
      lienzo.getContext('2d', { willReadFrequently: true }).drawImage(grande, -x, -y);
    }
    const W = vis.w * escala, H = vis.h * escala, ox = Math.floor(f.x0 * W), oy = Math.floor(f.y0 * H);
    const caja = { x0: Math.round(t.x0 * W) - ox, x1: Math.round(t.x1 * W) - ox, y0: Math.round(t.y0 * H) - oy, y1: Math.round(t.y1 * H) - oy };
    // de un punto del recorte a la hoja, en fracciones
    return { lienzo, caja, aHoja: (x, y) => ({ x: (x + ox) / W, y: (y + oy) / H }), escala };
  }

  /** ¿Cae este trozo sobre una foto de la hoja (un escaneo, un logo)? */
  async function estaEnFoto(pagina, t) {
    let fotos = [];
    try { fotos = await G.fotosDeHoja(pagina); } catch (e) { return true; }   // ante la duda, como un escaneo
    const cx = (t.x0 + t.x1) / 2, cy = (t.y0 + t.y1) / 2;
    return fotos.some((c) => cx >= c.x0 && cx <= c.x1 && cy >= c.y0 && cy <= c.y1);
  }

  /**
   * Antes de corregir algo que no es texto del PDF, se mira de cerca: qué
   * dice (si aún no se leyó), si está dibujado o es una foto y, si está
   * dibujado, cómo es su letra, medida en grande: dónde empieza y acaba la
   * tinta, su color y a qué letra de la computadora se parece.
   */
  async function afinarTrozo(pagina, t) {
    if (t.afinado || t.origen === 'texto') return;
    const enFoto = await estaEnFoto(pagina, t);
    t.dibujado = !enFoto;
    if (!t.sinLeer && enFoto) { t.afinado = true; return; }       // un escaneo ya leído: como siempre
    const z = await zonaDe(pagina, t);
    if (t.sinLeer) {
      let texto = G.signoRepetido ? G.signoRepetido(z.lienzo, z.caja, null) : null;
      if (!texto || !/^[*\-._=]/.test(texto)) {
        // no es un relleno evidente: se lee, y si son varias manchas iguales manda el signo que diga el lector
        let dicho = '';
        try {
          // solo el trozo: en el aire de alrededor asoman las letras de los vecinos
          const c = z.caja, aire = Math.max(2, Math.round((c.y1 - c.y0) * 0.12));
          const solo = document.createElement('canvas');
          solo.width = Math.max(1, c.x1 - c.x0 + 2 * aire); solo.height = Math.max(1, c.y1 - c.y0 + 2 * aire);
          const cs = solo.getContext('2d');
          cs.fillStyle = '#fff'; cs.fillRect(0, 0, solo.width, solo.height);
          cs.drawImage(z.lienzo, -(c.x0 - aire), -(c.y0 - aire));
          const r = await G.leerRecorte(solo);
          dicho = Array.from(r.texto).filter((c) => G.seEscribe(c)).join('').replace(/\s+/g, ' ').trim();
        } catch (e) { dicho = ''; }
        texto = (G.signoRepetido && G.signoRepetido(z.lienzo, z.caja, dicho)) || dicho;
      }
      t.texto = texto || '';
      t.sinLeer = false;
    }
    else if (G.signoRepetido) {
      // leído, pero puede ser una fila de asteriscos leída como letras: en grande se ve
      const fila = G.signoRepetido(z.lienzo, z.caja, t.texto.replace(/\s/g, ''));
      if (fila) t.texto = fila;
    }
    if (t.dibujado && G.medirDibujo) {
      const m = G.medirDibujo(z.lienzo, z.caja, t.texto);
      if (m) {
        const a = z.aHoja(m.x0, m.y0), b = z.aHoja(m.x1 + 1, m.y1 + 1), vis = visDe(pagina);
        t.tinta = { x0: a.x, y0: a.y, x1: b.x, y1: b.y, px: 0.35 / vis.w, py: 0.35 / vis.h, forma: m.forma, cubre: m.cubre };
        t.colores = { papel: m.papel, tinta: m.tinta };
        if (m.letra) {
          const familia = G.letraPropiaDe && G.letraPropiaDe(m.letra.fuente.toLowerCase());
          t.letra = { familia: 'sans', negrita: m.letra.negrita, cursiva: false, sabe: true };
          if (familia && await G.cargarLetra(familia)) t.letra.familia = familia;
          else if (/times|serif/i.test(m.letra.fuente) && !/sans/i.test(m.letra.fuente)) t.letra.familia = 'serif';
        }
      }
    }
    t.afinado = true;
  }

  /**
   * La celda de la tabla donde está una caja: las rayas más cercanas a cada
   * lado, mirando la hoja dibujada en grande. Devuelve fracciones de la hoja;
   * lo que no tenga raya queda en null.
   */
  function celdaDe(lienzo, c) {
    const r = { x0: null, x1: null, y0: null, y1: null };
    try {
      const W = lienzo.width, H = lienzo.height, ctx = lienzo.getContext('2d', { willReadFrequently: true });
      const bx0 = Math.max(0, Math.floor(c.x0 * W)), bx1 = Math.min(W - 1, Math.ceil(c.x1 * W));
      const by0 = Math.max(0, Math.floor(c.y0 * H)), by1 = Math.min(H - 1, Math.ceil(c.y1 * H));
      const alto = by1 - by0 + 1, ancho = bx1 - bx0 + 1;
      const oscuro = (d, i, papel) => papel - (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 > 45;
      const papelDe = (d) => {
        const h = new Uint32Array(256);
        for (let i = 0; i < d.length; i += 16) h[Math.round((d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000)]++;
        let m = 255; for (let v = 0; v < 256; v++) if (h[v] > h[m]) m = v;
        return m;
      };
      // a los lados: una franja a la altura del texto; raya = una columna con tinta de arriba abajo
      {
        const y = Math.max(0, by0 - Math.round(alto * 0.25)), al = Math.min(H - y, alto + Math.round(alto * 0.5));
        const lejos = Math.round(W * 0.6);
        const x = Math.max(0, bx0 - lejos), an = Math.min(W, bx1 + lejos) - x;
        const d = ctx.getImageData(x, y, an, al).data, papel = papelDe(d);
        const raya = (cx) => { let n = 0; for (let f = 0; f < al; f++) if (oscuro(d, (f * an + cx) * 4, papel)) n++; return n >= al * 0.92; };
        for (let cx = bx0 - x - 1; cx >= 0; cx--) if (raya(cx)) { r.x0 = (x + cx + 1) / W; break; }
        for (let cx = bx1 - x + 1; cx < an; cx++) if (raya(cx)) { r.x1 = (x + cx) / W; break; }
      }
      // arriba y abajo: una franja del ancho del texto; raya = una fila con tinta de lado a lado
      {
        const lejos = Math.round(H * 0.25);
        const y = Math.max(0, by0 - lejos), al = Math.min(H, by1 + lejos) - y;
        const d = ctx.getImageData(bx0, y, ancho, al).data, papel = papelDe(d);
        const raya = (cy) => { let n = 0; for (let k = 0; k < ancho; k++) if (oscuro(d, (cy * ancho + k) * 4, papel)) n++; return n >= ancho * 0.92; };
        for (let cy = by0 - y - 1; cy >= 0; cy--) if (raya(cy)) { r.y0 = (y + cy + 1) / H; break; }
        for (let cy = by1 - y + 1; cy < al; cy++) if (raya(cy)) { r.y1 = (y + cy) / H; break; }
      }
    } catch (e) { /* sin celda */ }
    return r;
  }

  /**
   * En un cuadro, la celda vacía lleva un relleno («*****») y la llena lleva
   * el dato («SI», «NO», un precio), casi siempre con otra letra y otro
   * tamaño. Al cambiar un relleno por un dato, lo natural es que salga como
   * los demás datos del cuadro. Aquí se busca ese dato vecino: algo que no
   * sea relleno y que tenga rellenos en su misma columna y en su misma fila
   * (así no se confunde con el título de la columna ni con la descripción de
   * la fila). Primero los de la misma columna, luego los de la fila.
   */
  async function datoVecino(lienzo, pagina, t, celda, todos) {
    if (celda.x0 == null || celda.x1 == null) return null;
    const cx = (q) => (q.x0 + q.x1) / 2, cy = (q) => (q.y0 + q.y1) / 2;
    const enCol = (q, c) => c.x0 != null && c.x1 != null && cx(q) > c.x0 && cx(q) < c.x1;
    const enFila = (q, c) => c.y0 != null && c.y1 != null && cy(q) > c.y0 && cy(q) < c.y1;
    const dist = (q) => {
      const col = enCol(q, celda), fila = enFila(q, celda);
      return (col ? 0 : fila ? 1 : 2) * 10 + Math.hypot(cx(q) - cx(t), (cy(q) - cy(t)) * 0.6);
    };
    // ¿hay algún relleno entre estos? Los que aún no se leyeron se miran de cerca, pocos: cuesta
    let miradas = 0;
    const hayRelleno = async (donde) => {
      for (const f of todos) {
        if (f === t || !donde(f) || !pareceRelleno(f)) continue;
        if (f.sinLeer) {
          if (miradas++ >= 8) return false;
          try { await afinarTrozo(pagina, f); } catch (e) { continue; }
        }
        if (esRelleno(f.texto)) return true;
      }
      return false;
    };
    const candidatos = todos.filter((q) => q !== t && !pareceRelleno(q) && (q.x1 - q.x0) < (celda.x1 - celda.x0) * 1.05)
      .sort((a, b) => dist(a) - dist(b)).slice(0, 30);
    let leidos = 0;
    for (const q of candidatos) {
      const c = celdaDe(lienzo, q);
      if (!enCol(q, celda) && !(await hayRelleno((f) => enCol(f, c)))) continue;
      if (!enFila(q, celda) && !(await hayRelleno((f) => enFila(f, c)))) continue;
      if (q.sinLeer) {
        if (leidos++ >= 3) continue;                 // leer cuesta: no más de tres intentos
        try { await afinarTrozo(pagina, q); } catch (e) { continue; }
      }
      if (!String(q.texto || '').trim() || esRelleno(q.texto)) continue;
      return q;
    }
    return null;
  }

  /**
   * En una tabla, dos celdas vecinas pueden quedar tan juntas que parecen un
   * solo renglón («13,500.00 27,000.00»): son dos datos, y entre ellos pasa
   * la raya de la tabla. Mirando la hoja dibujada, donde entre dos palabras
   * hay una raya de arriba abajo, el trozo se parte ahí.
   */
  function partirPorRayas(hoja, pagina, trozos) {
    const lienzo = hoja.querySelector('canvas');
    if (!lienzo || !trozos.some((t) => t.palabras && t.palabras.length > 1)) return trozos;
    let ctx;
    try { ctx = lienzo.getContext('2d'); } catch (e) { return trozos; }
    const W = lienzo.width, H = lienzo.height, vis = visDe(pagina);
    const hayRaya = (xa, xb, y0, y1) => {
      const alto = (y1 - y0) * H;
      const x = Math.max(0, Math.floor(xa * W) - 2), an = Math.min(W - x, Math.max(1, Math.ceil((xb - xa) * W) + 4));
      const y = Math.max(0, Math.floor(y0 * H - alto * 0.6)), al = Math.min(H - y, Math.ceil(alto * 2.2));
      if (an < 1 || al < 4) return false;
      let d;
      try { d = ctx.getImageData(x, y, an, al).data; } catch (e) { return false; }
      // el papel, por las esquinas del trocito; raya = una columna con tinta casi de arriba abajo
      const pr = d[0], pg = d[1], pb = d[2];
      for (let c = 0; c < an; c++) {
        let run = 0, mayor = 0;
        for (let f = 0; f < al; f++) {
          const i = (f * an + c) * 4;
          run = Math.abs(d[i] - pr) + Math.abs(d[i + 1] - pg) + Math.abs(d[i + 2] - pb) > 110 ? run + 1 : 0;
          if (run > mayor) mayor = run;
        }
        if (mayor >= al * 0.9) return true;
      }
      return false;
    };
    const salida = [];
    trozos.forEach((t) => {
      if (!t.palabras || t.palabras.length < 2) { salida.push(t); return; }
      const mov = { x: t.x0 - Math.min(...t.palabras.map((w) => w.x0)), y: t.y0 - Math.min(...t.palabras.map((w) => w.y0)) };
      let grupo = [t.palabras[0]], partes = [];
      for (let i = 1; i < t.palabras.length; i++) {
        const a = t.palabras[i - 1], b = t.palabras[i];
        if (b.x0 > a.x1 - 0.002 && hayRaya(a.x1 + mov.x, Math.max(b.x0, a.x1) + mov.x, t.y0, t.y1)) { partes.push(grupo); grupo = []; }
        grupo.push(b);
      }
      partes.push(grupo);
      if (partes.length === 1) { salida.push(t); return; }
      partes.forEach((g) => { const n = armarTrozo(g, t.lec, vis); if (n) salida.push(n); });
    });
    return salida;
  }

  /** La letra con la que está escrito un trozo de un PDF con texto: familia, negrita y cursiva. */
  async function letraDe(pagina, t) {
    const r = { familia: 'sans', negrita: false, cursiva: false, sabe: false };
    try {
      const fuente = E.fuentes.get(pagina.fuenteId);
      const pag = await fuente.doc.getPage(pagina.indice + 1);
      const tc = await pag.getTextContent();
      const vp = pag.getViewport({ scale: 1, rotation: G.norm(pagina.giro) });
      const it = tc.items.find((x) => {
        if (!String(x.str || '').trim()) return false;
        const m = window.pdfjsLib.Util.transform(vp.transform, x.transform);
        const px = m[4] / vp.width, py = m[5] / vp.height;
        return px >= t.x0 - 0.004 && px <= t.x1 && py >= t.y0 && py <= t.y1 + 0.004;
      });
      if (!it) return r;
      const estilo = (tc.styles || {})[it.fontName] || {};
      let nombre = '';
      try { nombre = String((pag.commonObjs.get(it.fontName) || {}).name || ''); } catch (e) { /* aún no se dibujó */ }
      const pista = (nombre + ' ' + (estilo.fontFamily || '')).toLowerCase();
      const propia = G.letraPropiaDe(pista);
      if (propia && await G.cargarLetra(propia)) r.familia = propia;
      else if (/mono|courier|consol/.test(pista)) r.familia = 'mono';
      else if (/times|serif|roman|georgia|garamond|cambria|book/.test(pista) && !/sans/.test(pista)) r.familia = 'serif';
      if (nombre) {
        r.sabe = true;
        r.negrita = /bold|black|heavy|semibold|demi/i.test(nombre);
        r.cursiva = /italic|oblique/i.test(nombre);
      }
      // Un nombre que no dice nada («CIDFont+F3», como deja el texto un editor en línea) no
      // sirve para saber la letra, y pdf.js en la duda dice «serif». Entonces se mira el texto
      // dibujado, como con las letras hechas curvas.
      if (!/arial|helvet|calibri|carlito|verdana|tahoma|segoe|sans|gothic|times|roman|georgia|garamond|cambria|book|serif|courier|mono|consol/.test(nombre.toLowerCase()) && G.medirDibujo) {
        r.familia = 'sans';
        const z = await zonaDe(pagina, t);
        const m = G.medirDibujo(z.lienzo, z.caja, t.texto);
        if (m && m.letra) {
          const propia2 = G.letraPropiaDe(m.letra.fuente.toLowerCase());
          if (propia2 && await G.cargarLetra(propia2)) r.familia = propia2;
          else if (/times|serif/i.test(m.letra.fuente) && !/sans/i.test(m.letra.fuente)) r.familia = 'serif';
          r.negrita = m.letra.negrita; r.cursiva = false; r.sabe = true;
        }
      }
    } catch (e) { /* se queda con la letra corriente */ }
    return r;
  }

  /** El color del papel y el de la tinta en un trozo de la hoja ya dibujada. */
  function coloresEn(hoja, c) {
    const lienzo = hoja.querySelector('canvas');
    const r = { papel: '#ffffff', tinta: '#111111' };
    if (!lienzo) return r;
    try {
      const W = lienzo.width, H = lienzo.height;
      const x = Math.max(0, Math.floor(c.x0 * W) - 2), y = Math.max(0, Math.floor(c.y0 * H) - 2);
      const an = Math.min(W - x, Math.ceil((c.x1 - c.x0) * W) + 4), al = Math.min(H - y, Math.ceil((c.y1 - c.y0) * H) + 4);
      if (an < 2 || al < 2) return r;
      const d = lienzo.getContext('2d').getImageData(x, y, an, al).data;
      // el papel es el color que más se repite (de 16 en 16, para juntar los parecidos)
      const cuenta = new Map();
      for (let i = 0; i < d.length; i += 4) {
        const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | (d[i + 2] >> 4);
        const v = cuenta.get(k) || [0, 0, 0, 0];
        v[0]++; v[1] += d[i]; v[2] += d[i + 1]; v[3] += d[i + 2];
        cuenta.set(k, v);
      }
      let mejor = null;
      cuenta.forEach((v) => { if (!mejor || v[0] > mejor[0]) mejor = v; });
      const pr = mejor[1] / mejor[0], pg = mejor[2] / mejor[0], pb = mejor[3] / mejor[0];
      // la tinta, lo que más se aparta del papel
      let lejos = 0;
      const dist = (i) => Math.abs(d[i] - pr) + Math.abs(d[i + 1] - pg) + Math.abs(d[i + 2] - pb);
      for (let i = 0; i < d.length; i += 4) lejos = Math.max(lejos, dist(i));
      let n = 0, tr = 0, tg = 0, tb = 0;
      if (lejos > 90) {
        for (let i = 0; i < d.length; i += 4) {
          if (dist(i) < lejos * 0.7) continue;
          n++; tr += d[i]; tg += d[i + 1]; tb += d[i + 2];
        }
      }
      const hex = (a, b, c2) => '#' + [a, b, c2].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
      r.papel = hex(pr, pg, pb);
      if (n) r.tinta = hex(tr / n, tg / n, tb / n);
    } catch (e) { /* un lienzo que no deja leerse: blanco y negro */ }
    return r;
  }

  /**
   * Dónde está de verdad la tinta de un trozo, mirando la hoja dibujada.
   * La caja que da el lector de escaneos es aproximada: a veces sobra, a veces
   * corta la cola de una «p», y en una tabla incluye las rayas de la celda.
   * Aquí se mide la letra punto por punto, sin contar las rayas (una fila o
   * una columna con un trazo largo y seguido es una raya, no una letra), y se
   * deja crecer un poco si la letra se sale de la caja. Con eso se sabe el
   * tamaño real de la letra y el parche tapa justo la palabra: no se come
   * las rayas de la tabla ni deja restos.
   */
  function tintaDe(hoja, c, papel) {
    const lienzo = hoja.querySelector('canvas');
    if (!lienzo) return null;
    try {
      const W = lienzo.width, H = lienzo.height;
      const altoCaja = Math.max(2, (c.y1 - c.y0) * H);
      const P = Math.max(3, Math.round(altoCaja * 0.35));          // cuánto se mira alrededor
      const bx = Math.max(0, Math.floor(c.x0 * W) - P), by = Math.max(0, Math.floor(c.y0 * H) - P);
      const bw = Math.min(W, Math.ceil(c.x1 * W) + P) - bx, bh = Math.min(H, Math.ceil(c.y1 * H) + P) - by;
      if (bw < 3 || bh < 3) return null;
      const d = lienzo.getContext('2d').getImageData(bx, by, bw, bh).data;
      const n = parseInt(papel.slice(1), 16), pr = n >> 16, pg = (n >> 8) & 255, pb = n & 255;
      const m = new Uint8Array(bw * bh);
      for (let i = 0, k = 0; i < d.length; i += 4, k++) {
        m[k] = Math.abs(d[i] - pr) + Math.abs(d[i + 1] - pg) + Math.abs(d[i + 2] - pb) > 110 ? 1 : 0;
      }
      // las rayas: un trazo seguido mucho más largo que una letra
      const largoLetra = altoCaja * 1.6;
      const filaRaya = new Uint8Array(bh), colRaya = new Uint8Array(bw);
      for (let y = 0; y < bh; y++) {
        let run = 0, mayor = 0;
        for (let x = 0; x < bw; x++) { run = m[y * bw + x] ? run + 1 : 0; if (run > mayor) mayor = run; }
        if (mayor > Math.max(largoLetra, bw * 0.5)) filaRaya[y] = 1;
      }
      for (let x = 0; x < bw; x++) {
        let run = 0, mayor = 0;
        for (let y = 0; y < bh; y++) { run = m[y * bw + x] ? run + 1 : 0; if (run > mayor) mayor = run; }
        if (mayor > Math.max(altoCaja * 1.15, bh * 0.8)) colRaya[x] = 1;
      }
      // junto a una raya queda su borde difuminado: tampoco cuenta
      const ancha = (v) => { const r = new Uint8Array(v.length); for (let i = 0; i < v.length; i++) if (v[i]) { r[i] = 1; if (i) r[i - 1] = 1; if (i + 1 < v.length) r[i + 1] = 1; } return r; };
      const fR = ancha(filaRaya), cR = ancha(colRaya);
      const tinta = (x, y) => !fR[y] && !cR[x] && m[y * bw + x];
      // la tinta dentro de la caja
      const cx0 = Math.max(0, Math.floor(c.x0 * W) - bx), cx1 = Math.min(bw - 1, Math.ceil(c.x1 * W) - bx - 1);
      const cy0 = Math.max(0, Math.floor(c.y0 * H) - by), cy1 = Math.min(bh - 1, Math.ceil(c.y1 * H) - by - 1);
      let x0 = bw, x1 = -1, y0 = bh, y1 = -1;
      for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) {
        if (!tinta(x, y)) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 < 0) return null;
      // y lo que se sale de ella, hasta que deja de haber tinta (o se llega a una raya)
      const fila = (y) => { for (let x = x0; x <= x1; x++) if (tinta(x, y)) return true; return false; };
      const columna = (x) => { for (let y = y0; y <= y1; y++) if (tinta(x, y)) return true; return false; };
      let hubo = true;
      while (hubo) {
        hubo = false;
        if (y0 > 0 && !fR[y0 - 1] && fila(y0 - 1)) { y0--; hubo = true; }
        if (y1 < bh - 1 && !fR[y1 + 1] && fila(y1 + 1)) { y1++; hubo = true; }
        if (x0 > 0 && !cR[x0 - 1] && columna(x0 - 1)) { x0--; hubo = true; }
        if (x1 < bw - 1 && !cR[x1 + 1] && columna(x1 + 1)) { x1++; hubo = true; }
      }
      let llena = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (tinta(x, y)) llena++;
      const an = x1 - x0 + 1, al = y1 - y0 + 1;
      return { x0: (bx + x0) / W, x1: (bx + x1 + 1) / W, y0: (by + y0) / H, y1: (by + y1 + 1) / H, px: 1 / W, py: 1 / H,
               forma: an / al, cubre: llena / (an * al) };
    } catch (e) { return null; }
  }

  /**
   * Cómo se ve un texto escrito con una letra: lo ancho que sale para su alto
   * y cuánta tinta lleva. De un escaneo no se sabe con qué letra se escribió,
   * pero sí cuánta tinta lleva, medida en la hoja: una negrita lleva más.
   */
  const aspectos = new Map();
  function aspectoDe(texto, estilo) {
    const k = [estilo.familia, estilo.negrita ? 1 : 0, texto].join('|');
    if (aspectos.has(k)) return aspectos.get(k);
    let r = null;
    try {
      const T = 48;
      const c = document.createElement('canvas');
      c.width = Math.min(4000, Math.ceil(anchoTexto(texto, estilo) * T) + 40); c.height = T * 2;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#000';
      g.font = `${estilo.negrita ? 'bold ' : ''}${T}px ${FAMILIAS_CSS[estilo.familia] || FAMILIAS_CSS.sans}`;
      g.textBaseline = 'alphabetic';
      g.fillText(texto, 20, T * 1.4);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let x0 = c.width, x1 = -1, y0 = c.height, y1 = -1, llena = 0;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        if (d[(y * c.width + x) * 4] > 128) continue;
        llena++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 >= 0) r = { forma: (x1 - x0 + 1) / (y1 - y0 + 1), cubre: llena / ((x1 - x0 + 1) * (y1 - y0 + 1)) };
    } catch (e) { r = null; }
    aspectos.set(k, r);
    return r;
  }

  function letraParecida(texto, tinta) {
    // Solo se decide la negrita, por la tinta que lleva. La familia no se adivina: probado,
    // el ancho de un escaneo no alcanza para distinguir Arial de Times y se equivocaba.
    const r = { familia: 'sans', negrita: false, cursiva: false, sabe: false };
    if (!tinta || !tinta.cubre) return r;
    const fina = aspectoDe(texto, { familia: 'sans', negrita: false }), gruesa = aspectoDe(texto, { familia: 'sans', negrita: true });
    if (!fina || !gruesa) return r;
    r.negrita = Math.abs(Math.log(gruesa.cubre / tinta.cubre)) < Math.abs(Math.log(fina.cubre / tinta.cubre));
    r.sabe = true;
    return r;
  }

  /** Qué parte del tamaño de la letra ocupa un texto, de arriba abajo, según sus letras. */
  // lo que mide una mayúscula y una minúscula en cada letra, como parte de su tamaño
  const ALTURAS = { sans: [0.716, 0.519], serif: [0.662, 0.448], mono: [0.562, 0.426], calibri: [0.644, 0.466] };
  function alturasDe(texto, familia) {
    const cola = /[gjpqyQ]/.test(texto) ? 0.21 : /[,;]/.test(texto) ? 0.13 : 0;
    const hayAlta = /[A-ZÁÉÍÓÚÑ0-9bdfhkltáéíóú()/\\|°%$#&¿?¡!]/.test(texto);
    // de un escaneo no se sabe la letra: valen las medidas de siempre
    const m = ALTURAS[familia];
    const alta = m ? (hayAlta ? m[0] : m[1]) : (hayAlta ? 0.72 : 0.52);
    return { cola, alta };
  }

  /* ---------- el editor: herramientas, selección y capa que se pulsa ---------- */

  const HERRAMIENTAS = {
    editar: 'Pulsa un texto de la hoja para corregirlo.',
    texto: 'Pulsa donde quieras escribir.',
    borrador: 'Arrastra sobre lo que quieras tapar con el color del papel.',
    resaltar: 'Arrastra sobre lo que quieras resaltar.',
    check: 'Pulsa donde va el visto.',
    cruz: 'Pulsa donde va la equis.',
    lapiz: 'Dibuja a mano: arrastra sobre la hoja.',
    linea: 'Arrastra para trazar una línea. Con Mayús sale recta.',
    rect: 'Arrastra para dibujar un recuadro alrededor de lo que quieras marcar.',
    elipse: 'Arrastra para rodear algo con un círculo.',
  };
  /* Formas y dibujo a mano: para marcar al revisar (encerrar un monto, rodear
     un RUC, subrayar un plazo, anotar «falta firma»). Se guardan como un sello
     más de la hoja, con sus puntos en fracciones de la hoja, y en el PDF salen
     como trazos de verdad, no como imagen. */
  const FIGURAS = new Set(['lapiz', 'linea', 'rect', 'elipse']);
  const TIPO_DE = { lapiz: 'trazo', linea: 'linea', rect: 'rect', elipse: 'elipse' };
  const esFigura = (s) => !!s && (s.tipo === 'trazo' || s.tipo === 'linea' || s.tipo === 'rect' || s.tipo === 'elipse');
  // rojo de revisión, como el bolígrafo de quien corrige
  let estiloFigura = { color: '#d0021b', grosor: 2, relleno: false };
  let herramienta = 'editar';
  let elegido = null;             // lo seleccionado: { uid, indice }
  let arrastre = null;            // mover algo ya puesto, o marcar un recuadro

  /** Dónde cae en la hoja algo ya puesto, para poder pulsarlo y moverlo. */
  /** Los puntos de una figura, como se guardaron. */
  const puntosDeFigura = (s) => (s.tipo === 'trazo' ? (s.puntos || []).map(([x, y]) => ({ x, y })) : [s.a, s.b]);
  function moverFigura(n, dx, dy) {
    if (n.tipo === 'trazo') n.puntos = n.puntos.map(([x, y]) => [x + dx, y + dy]);
    else { n.a = { x: n.a.x + dx, y: n.a.y + dy }; n.b = { x: n.b.x + dx, y: n.b.y + dy }; }
    n.x += dx; n.y += dy;
  }

  function cajaDeSello(pagina, s) {
    if (esFigura(s)) {
      const ps = puntosDeFigura(s), vis = visDe(pagina);
      // con un poco de aire: una línea recta no tiene alto, y hay que poder pulsarla
      const ax = ((s.grosor || 2) / 2 + 4) / vis.w, ay = ((s.grosor || 2) / 2 + 4) / vis.h;
      return { x0: Math.min(...ps.map((q) => q.x)) - ax, x1: Math.max(...ps.map((q) => q.x)) + ax,
               y0: Math.min(...ps.map((q) => q.y)) - ay, y1: Math.max(...ps.map((q) => q.y)) + ay };
    }
    if (s.img && s.cajaImg) return { x0: s.cajaImg.x, x1: s.cajaImg.x + s.cajaImg.w, y0: s.cajaImg.y, y1: s.cajaImg.y + s.cajaImg.h };
    const cajas = [];
    if (s.tapa) cajas.push(cajaDeTapa(s.tapa));
    if (String(s.texto || '').trim()) {
      const vis = visDe(pagina), tam = s.tam || 11;
      const an = Math.max(anchoTexto(s.texto, s) * tam * (s.estira || 1), tam * 0.6) / vis.w;
      cajas.push({ x0: s.x, x1: s.x + an, y0: s.y - (tam * 0.85) / vis.h, y1: s.y + (tam * 0.25) / vis.h });
    }
    if (!cajas.length) return { x0: s.x, x1: s.x + 0.02, y0: s.y - 0.01, y1: s.y };
    return { x0: Math.min(...cajas.map((c) => c.x0)), x1: Math.max(...cajas.map((c) => c.x1)),
             y0: Math.min(...cajas.map((c) => c.y0)), y1: Math.max(...cajas.map((c) => c.y1)) };
  }
  const esDeTexto = (s) => !s.tipo || s.tipo === 'correccion' || s.tipo === 'nuevo';
  const selloElegido = () => {
    if (!elegido) return null;
    const p = E.paginas.find((x) => x.uid === elegido.uid);
    const s = p && p.sellos[elegido.indice];
    return s && s.rol === 'texto' ? { pagina: p, sello: s } : null;
  };

  function ponerCapaEdicion(hoja, pagina) {
    const previa = hoja.querySelector('.capa-editar');
    if (previa) previa.remove();
    if (!editando) return;
    const capa = document.createElement('div');
    capa.className = 'capa-editar herr-' + herramienta;
    const poner = (c, clase, datos, titulo) => {
      const b = document.createElement('div');
      b.className = 'trozo ' + clase;
      b.style.left = c.x0 * 100 + '%'; b.style.top = c.y0 * 100 + '%';
      b.style.width = (c.x1 - c.x0) * 100 + '%'; b.style.height = (c.y1 - c.y0) * 100 + '%';
      Object.assign(b.dataset, datos);
      b.title = titulo;
      capa.appendChild(b);
      return b;
    };
    const tapados = [];
    pagina.sellos.forEach((s, i) => {
      if (s.rol !== 'texto') return;
      const d = giroDeMas(pagina, s);
      const c = G.girarCaja(cajaDeSello(pagina, s), d);
      if (s.tapa) tapados.push(G.girarCaja(cajaDeTapa(s.tapa), d));
      const b = poner(c, 'puesto' + (d ? ' fijo' : ''), d ? {} : { sello: String(i) },
        d ? 'Se puso con la hoja girada de otra manera: gírala como estaba para cambiarlo'
          : esDeTexto(s) ? 'Pulsa para cambiarlo · arrastra para moverlo' : 'Arrastra para moverlo · Supr lo quita');
      if (elegido && elegido.uid === pagina.uid && elegido.indice === i) b.classList.add('elegido');
    });
    hoja.appendChild(capa);
    conectarCapa(capa, hoja, pagina);
    if (herramienta !== 'editar') return;

    const nota = document.createElement('span');
    nota.className = 'capa-editar-nota';
    nota.textContent = 'Leyendo el texto de la hoja…';
    capa.appendChild(nota);
    const baja = G.alEstadoOcr ? G.alEstadoOcr((t) => { if (t) nota.textContent = t; }) : null;
    trozosDe(pagina).then((r) => {
      if (!capa.isConnected) return;
      capa._trozos = partirPorRayas(hoja, pagina, r.trozos);
      capa._trozos.forEach((t, i) => {
        // lo que ya se corrigió no se ofrece otra vez: debajo está el texto viejo
        const cx = (t.x0 + t.x1) / 2, cy = (t.y0 + t.y1) / 2;
        if (tapados.some((c) => cx >= c.x0 && cx <= c.x1 && cy >= c.y0 && cy <= c.y1)) return;
        const b = poner(t, t.suelta ? 'leido suelto' : 'leido', { trozo: String(i) }, t.suelta ? 'Pulsa para corregirlo' : 'Pulsa para corregir este texto');
        // una fila de asteriscos es una raya de dos milímetros: se le da más sitio donde pulsar
        if ((t.y1 - t.y0) * hoja.clientHeight < 9) b.classList.add('fino');
        capa.insertBefore(b, capa.firstChild);   // debajo de lo ya puesto
      });
      if (r.girada) {
        nota.textContent = 'Esta hoja está de lado o de cabeza: gírala para corregir su texto. Sí puedes añadir texto.';
        nota.classList.add('fija');
      } else if (!r.trozos.length) {
        nota.textContent = 'No se encontró texto en esta hoja. Usa «Añadir texto» para escribir.';
        nota.classList.add('fija');
      } else nota.remove();
    }).catch((e) => {
      console.error(e);
      if (!capa.isConnected) return;
      nota.textContent = 'No se pudo leer el texto de esta hoja. Sí puedes añadir texto.';
      nota.classList.add('fija');
    }).then(() => { if (baja) baja(); });
  }

  function conectarCapa(capa, hoja, pagina) {
    const punto = (ev) => {
      const r = hoja.getBoundingClientRect();
      return { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height };
    };
    capa.addEventListener('mousedown', (ev) => {
      if (ev.button !== 0 || ev.target.closest('.editor-texto')) return;
      const b = ev.target.closest('.trozo');
      const p = punto(ev);
      if (b && b.dataset.sello != null) {
        // algo ya puesto: si se arrastra, se mueve; si solo se pulsa, se abre o se elige
        ev.preventDefault();
        if (edicion) cerrarEdicion(true);
        const fijo = !!(pagina.sellos[Number(b.dataset.sello)] || {}).img;   // un renglón rehecho no se mueve: es parte de la foto
        arrastre = { tipo: 'mover', hoja, pagina, nodo: b, indice: Number(b.dataset.sello), p0: p, movido: false, fijo };
      } else if (!b && FIGURAS.has(herramienta)) {
        ev.preventDefault();
        if (edicion) cerrarEdicion(true);
        const vis = visDe(pagina);
        const vivo = document.createElementNS(NS_SVG, 'svg');
        vivo.setAttribute('class', 'sellos-texto figura-viva');
        vivo.setAttribute('viewBox', `0 0 ${vis.w} ${vis.h}`);
        vivo.setAttribute('preserveAspectRatio', 'none');
        capa.appendChild(vivo);
        arrastre = { tipo: 'figura', hoja, pagina, nodo: vivo, vis, p0: p, p1: p, pts: [[p.x, p.y]] };
      } else if (!b && (herramienta === 'borrador' || herramienta === 'resaltar')) {
        ev.preventDefault();
        if (edicion) cerrarEdicion(true);
        const marco = document.createElement('div');
        marco.className = 'editor-marco ' + herramienta;
        capa.appendChild(marco);
        arrastre = { tipo: 'marco', hoja, pagina, nodo: marco, p0: p, p1: p };
      }
    });
    capa.addEventListener('click', (ev) => {
      if (ev.target.closest('.editor-texto')) return;
      if (capa._recienArrastrado) { capa._recienArrastrado = false; return; }
      // con una caja abierta, pulsar fuera la da por buena
      if (edicion) { cerrarEdicion(true); return; }
      const b = ev.target.closest('.trozo');
      if (b && b.dataset.sello != null) return;          // lo resolvió el mouseup
      if (b && b.dataset.trozo != null) { abrirEdicion(hoja, pagina, { trozo: capa._trozos[Number(b.dataset.trozo)] }); return; }
      if (b) return;
      const p = punto(ev);
      if (herramienta === 'texto') abrirEdicion(hoja, pagina, { x: p.x, y: p.y });
      else if (herramienta === 'check' || herramienta === 'cruz') ponerMarca(pagina, p, herramienta);
      else if (elegido) { elegido = null; pintarBarraEditor(); refrescarCapasEdicion(); }
    });
  }

  function conectarArrastreEditor() {
    window.addEventListener('mousemove', (ev) => {
      const a = arrastre;
      if (!a) return;
      const r = a.hoja.getBoundingClientRect();
      const p = { x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) };
      if (a.tipo === 'figura') {
        if (herramienta === 'lapiz') {
          // un punto cada par de píxeles: más no se nota, y el expediente no engorda
          const u = a.pts[a.pts.length - 1];
          if (Math.hypot((p.x - u[0]) * r.width, (p.y - u[1]) * r.height) < 2) return;
          a.pts.push([p.x, p.y]);
        } else if (herramienta === 'linea' && ev.shiftKey) {
          // con Mayús, recta: horizontal o vertical, la que esté más cerca
          if (Math.abs(p.x - a.p0.x) * r.width >= Math.abs(p.y - a.p0.y) * r.height) p.y = a.p0.y; else p.x = a.p0.x;
        }
        a.p1 = p;
        a.nodo.textContent = '';
        a.nodo.appendChild(elementoFigura(figuraDe(a), a.vis, 0));
        return;
      }
      if (a.tipo === 'marco') {
        a.p1 = p;
        a.nodo.style.left = Math.min(a.p0.x, p.x) * 100 + '%'; a.nodo.style.top = Math.min(a.p0.y, p.y) * 100 + '%';
        a.nodo.style.width = Math.abs(p.x - a.p0.x) * 100 + '%'; a.nodo.style.height = Math.abs(p.y - a.p0.y) * 100 + '%';
        return;
      }
      const dx = p.x - a.p0.x, dy = p.y - a.p0.y;
      if (a.fijo || (!a.movido && Math.hypot(dx * r.width, dy * r.height) < 4)) return;
      a.movido = true; a.dx = dx; a.dy = dy;
      a.nodo.classList.add('moviendo');
      a.nodo.style.transform = `translate(${dx * r.width}px, ${dy * r.height}px)`;
    });
    window.addEventListener('mouseup', () => {
      const a = arrastre;
      if (!a) return;
      arrastre = null;
      const capa = a.hoja.querySelector('.capa-editar');
      if (a.tipo === 'figura') {
        a.nodo.remove();
        if (capa) capa._recienArrastrado = true;
        const f = figuraDe(a);
        const c = cajaDeSello(a.pagina, f), aire = ((f.grosor || 2) / 2 + 4);
        // un clic suelto no deja una figura de nada
        const an = (c.x1 - c.x0) * a.hoja.clientWidth - 2 * aire * (a.hoja.clientWidth / a.vis.w);
        const al = (c.y1 - c.y0) * a.hoja.clientHeight - 2 * aire * (a.hoja.clientHeight / a.vis.h);
        if (Math.max(an, al) < 6 || (f.tipo === 'trazo' && f.puntos.length < 2)) return;
        if ((f.tipo === 'rect' || f.tipo === 'elipse') && Math.min(an, al) < 4) return;
        marcar();
        a.pagina.sellos.push(f);
        elegido = { uid: a.pagina.uid, indice: a.pagina.sellos.length - 1 };
        pintarSinSaltar();
        return;
      }
      if (a.tipo === 'marco') {
        a.nodo.remove();
        if (capa) capa._recienArrastrado = true;
        const c = { x0: Math.min(a.p0.x, a.p1.x), x1: Math.max(a.p0.x, a.p1.x), y0: Math.min(a.p0.y, a.p1.y), y1: Math.max(a.p0.y, a.p1.y) };
        if ((c.x1 - c.x0) * a.hoja.clientWidth < 5 || (c.y1 - c.y0) * a.hoja.clientHeight < 5) return;
        const resalte = herramienta === 'resaltar';
        marcar();
        a.pagina.sellos.push({
          rol: 'texto', tipo: resalte ? 'resalte' : 'borrador', texto: '', x: c.x0, y: c.y1, tam: 11,
          tapa: resalte ? { x: c.x0, y: c.y0, w: c.x1 - c.x0, h: c.y1 - c.y0, color: '#ffe14a', opacidad: 0.45 }
            : { x: c.x0, y: c.y0, w: c.x1 - c.x0, h: c.y1 - c.y0, color: papelAlrededor(a.hoja, c) },
          giroAl: G.norm(a.pagina.giro),
        });
        elegido = { uid: a.pagina.uid, indice: a.pagina.sellos.length - 1 };
        pintarSinSaltar();
        return;
      }
      const s = a.pagina.sellos[a.indice];
      if (!s) return;
      // el clic que viene detrás de soltar no es otro gesto: que no cierre lo que se abra aquí
      if (capa) capa._recienArrastrado = true;
      if (!a.movido) {
        // solo se pulsó: un texto se abre para cambiarlo; lo demás queda elegido
        elegido = { uid: a.pagina.uid, indice: a.indice };
        pintarBarraEditor();
        if (esDeTexto(s)) abrirEdicion(a.hoja, a.pagina, { sello: a.indice });
        else refrescarCapasEdicion();
        return;
      }
      if (capa) capa._recienArrastrado = true;
      marcar();
      const n = JSON.parse(JSON.stringify(s));
      if (esFigura(n)) moverFigura(n, a.dx, a.dy);
      else {
        // de una corrección se mueve lo escrito; el parche se queda tapando lo viejo
        if (String(n.texto || '').trim()) { n.x += a.dx; n.y += a.dy; delete n.derecha; delete n.centro; }
        if (n.tapa && n.tipo !== 'correccion' && n.tipo) { n.tapa.x += a.dx; n.tapa.y += a.dy; if (!String(n.texto || '').trim()) { n.x += a.dx; n.y += a.dy; } }
      }
      a.pagina.sellos[a.indice] = n;
      elegido = { uid: a.pagina.uid, indice: a.indice };
      pintarSinSaltar();
    });
  }

  /** La figura que se está dibujando, como el sello que va a quedar. */
  function figuraDe(a) {
    const tipo = TIPO_DE[herramienta];
    const f = { rol: 'texto', tipo, texto: '', color: estiloFigura.color, grosor: estiloFigura.grosor,
                relleno: !!estiloFigura.relleno && (tipo === 'rect' || tipo === 'elipse'), giroAl: G.norm(a.pagina.giro) };
    if (tipo === 'trazo') f.puntos = a.pts.map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
    else { f.a = { x: a.p0.x, y: a.p0.y }; f.b = { x: a.p1.x, y: a.p1.y }; }
    const ps = puntosDeFigura(f);
    f.x = Math.min(...ps.map((q) => q.x)); f.y = Math.max(...ps.map((q) => q.y)); f.tam = 11;
    return f;
  }

  /** El color del papel justo alrededor de un recuadro (para el borrador). */
  function papelAlrededor(hoja, c) {
    const m = 0.006;
    return coloresEn(hoja, { x0: c.x0 - m, x1: c.x1 + m, y0: c.y0 - m, y1: c.y1 + m }, true).papel;
  }

  function ponerMarca(pagina, p, cual) {
    const vis = visDe(pagina), tam = 16;
    marcar();
    pagina.sellos.push({
      rol: 'texto', tipo: 'marca', texto: cual === 'check' ? '✔' : '✘',
      x: p.x - (tam * 0.42) / vis.w, y: p.y + (tam * 0.36) / vis.h, tam,
      color: ultimoEstilo.color || '#111111', familia: 'signos', negrita: false, cursiva: false,
      tapa: null, giroAl: G.norm(pagina.giro),
    });
    elegido = { uid: pagina.uid, indice: pagina.sellos.length - 1 };
    pintarSinSaltar();
  }

  function refrescarCapasEdicion() {
    $$('.hoja', $('#lectorHojas')).forEach((hoja) => {
      const pagina = E.paginas.find((p) => p.uid === hoja.dataset.uid);
      if (!pagina || hoja.dataset.pintada !== '1') { const c = hoja.querySelector('.capa-editar'); if (c) c.remove(); return; }
      ponerCapaEdicion(hoja, pagina);
    });
  }

  /* ---------- la barra del editor ---------- */

  /** A qué se le aplica el formato: a la caja abierta, a lo elegido, o a lo próximo que se escriba. */
  function destinoFormato() {
    if (edicion) return { m: edicion.m, abierta: true };
    const e = selloElegido();
    if (e && (String(e.sello.texto || '').trim() || esFigura(e.sello))) return { m: e.sello, elegida: e };
    if (FIGURAS.has(herramienta)) return { m: estiloFigura };
    return { m: ultimoEstilo };
  }

  function pintarBarraEditor() {
    const barra = $('#barraEditor');
    barra.hidden = !editando;
    if (!editando) return;
    $$('[data-herr]', barra).forEach((b) => {
      b.classList.toggle('activo', b.dataset.herr === herramienta);
      b.setAttribute('aria-pressed', String(b.dataset.herr === herramienta));
    });
    const { m } = destinoFormato();
    // con una figura, la barra enseña grosor y relleno en vez de la letra
    const figura = !edicion && (selloElegido() ? esFigura(selloElegido().sello) : FIGURAS.has(herramienta));
    $('#edLetra').hidden = figura;
    $('#edFigura').hidden = !figura;
    if (figura) {
      $('#edGrosor').value = String(m.grosor || 2);
      $('#edRelleno').classList.toggle('activo', !!m.relleno);
      const conRelleno = selloElegido() ? /^(rect|elipse)$/.test(selloElegido().sello.tipo) : /^(rect|elipse)$/.test(herramienta);
      $('#edRelleno').disabled = !conRelleno;
    }
    const signo = m.familia === 'signos';
    $('#edFamilia').value = signo ? 'sans' : (m.familia || 'sans');
    $('#edFamilia').disabled = signo;
    $('#edTam').textContent = String(m.tam || 11).replace('.', ',');
    $('#edNegrita').classList.toggle('activo', !!m.negrita);
    $('#edCursiva').classList.toggle('activo', !!m.cursiva);
    $('#edNegrita').disabled = $('#edCursiva').disabled = signo;
    $('#edColor').value = /^#[0-9a-f]{6}$/i.test(m.color || '') ? m.color : (figura ? '#d0021b' : '#111111');
    const hay = !!edicion || !!selloElegido();
    $('#edQuitar').disabled = !hay;
    const ed = edicion && edicion.m;
    $('#edQuitar').textContent = ed && ed.indice < 0 && ed.tapa ? 'Borrar texto'
      : (ed && ed.indice >= 0 && ed.tipo === 'correccion') || (!ed && selloElegido() && selloElegido().sello.tipo === 'correccion') ? 'Dejar como estaba' : 'Quitar';
    $('#edPista').textContent = edicion ? 'Escribe y pulsa Enter. Esc lo deja como estaba.'
      : selloElegido() ? 'Arrástralo para moverlo. Supr lo quita.' : HERRAMIENTAS[herramienta];
  }

  function elegirHerramienta(cual) {
    if (!HERRAMIENTAS[cual]) return;
    if (edicion) cerrarEdicion(true);
    herramienta = cual;
    elegido = null;
    pintarBarraEditor();
    refrescarCapasEdicion();
  }

  function cambiarFormato(cambio) {
    const d = destinoFormato();
    if (d.abierta) {
      cambio(d.m);
      edicion.tocado = true;
      acomodarEdicion();
      edicion.campo.focus();
    } else if (d.elegida) {
      marcar();
      const n = JSON.parse(JSON.stringify(d.m));
      cambio(n);
      d.elegida.pagina.sellos[elegido.indice] = n;
      // lo que se le cambia a una figura queda para las siguientes
      if (esFigura(n)) cambio(estiloFigura);
      pintarSinSaltar();
    } else cambio(d.m);
    pintarBarraEditor();
  }

  function quitarDelEditor() {
    if (edicion) {
      if (edicion.m.indice >= 0) { quitarTextoPuesto(); return; }
      if (edicion.m.tapa) { edicion.campo.value = ''; cerrarEdicion(true); return; }   // borrar el texto de la hoja
      cerrarEdicion(false);
      return;
    }
    const e = selloElegido();
    if (!e) return;
    marcar();
    e.pagina.sellos.splice(elegido.indice, 1);
    elegido = null;
    pintarSinSaltar();
  }

  function conectarBarraEditor() {
    const barra = $('#barraEditor');
    barra.addEventListener('mousedown', (ev) => { if (!/SELECT|INPUT/.test(ev.target.tagName)) ev.preventDefault(); });
    $$('[data-herr]', barra).forEach((b) => b.addEventListener('click', () => elegirHerramienta(b.dataset.herr)));
    $('#edMenos').addEventListener('click', () => cambiarFormato((m) => { m.tam = Math.max(4, (m.tam || 11) - 0.5); }));
    $('#edMas').addEventListener('click', () => cambiarFormato((m) => { m.tam = Math.min(96, (m.tam || 11) + 0.5); }));
    $('#edNegrita').addEventListener('click', () => cambiarFormato((m) => { m.negrita = !m.negrita; }));
    $('#edCursiva').addEventListener('click', () => cambiarFormato((m) => { m.cursiva = !m.cursiva; }));
    $('#edFamilia').addEventListener('change', async (ev) => {
      const familia = ev.target.value;
      // una letra propia se trae la primera vez que se pide; si no se puede, se dice y se queda la que había
      if (G.esLetraPropia(familia) && !(await G.cargarLetra(familia))) {
        G.aviso('No se pudo cargar esa letra. Abre Pdflash desde la web, o usa el Grapa.html completo.', 'error');
        pintarBarraEditor();
        return;
      }
      cambiarFormato((m) => { m.familia = familia; });
    });
    $('#edColor').addEventListener('change', (ev) => cambiarFormato((m) => { m.color = ev.target.value; }));
    $('#edColor').addEventListener('input', (ev) => { if (edicion) { edicion.m.color = ev.target.value; edicion.tocado = true; acomodarEdicion(); } });
    $('#edGrosor').addEventListener('change', (ev) => cambiarFormato((m) => { m.grosor = Number(ev.target.value) || 2; }));
    $('#edRelleno').addEventListener('click', () => cambiarFormato((m) => { m.relleno = !m.relleno; }));
    $('#edQuitar').addEventListener('click', quitarDelEditor);
    $('#edListo').addEventListener('click', () => alternarEdicion(false));
    conectarArrastreEditor();
    document.addEventListener('keydown', (ev) => {
      if (!editando || edicion || /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)) return;
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && selloElegido()) {
        ev.preventDefault(); ev.stopImmediatePropagation();
        quitarDelEditor();
      }
    }, true);
  }

  function alternarEdicion(si) {
    const nuevo = si == null ? !editando : !!si;
    if (nuevo && !permitido('editarTexto')) return;
    if (nuevo && capturando) alternarCaptura(false);
    if (!nuevo && edicion) cerrarEdicion(true);
    if (nuevo === editando) return;
    editando = nuevo;
    elegido = null;
    if (editando) herramienta = 'editar';
    document.body.classList.toggle('editando-texto', editando);
    $('#lectorEditarTexto').classList.toggle('activo', editando);
    $('#lectorEditarTexto').setAttribute('aria-pressed', String(editando));
    pintarBarraEditor();
    refrescarCapasEdicion();
  }

  /** Desde la barra, el menú o el menú de una hoja: se abre en grande y con el editor puesto. */
  function editarTextoAqui(pagina) {
    if (!permitido('editarTexto')) return;
    if (!E.paginas.length) { G.aviso('Primero abre un PDF.', 'error'); return; }
    const cual = pagina && pagina.uid ? pagina : null;
    if (!lector.abierto || cual) abrirLector(cual || undefined);
    if (lector.abierto) alternarEdicion(true);
  }

  /* ---------- la caja donde se escribe ---------- */

  let turnoEdicion = 0;           // si se pulsa otro trozo mientras se mira uno, gana el último

  /**
   * Cómo está escrito un trozo de la hoja: su letra, su tamaño, su color, dónde
   * está su tinta y dónde apoya. De un PDF con texto lo dice el propio PDF; de
   * un escaneo se mide en la hoja; de unas letras dibujadas, mirándolas en grande.
   */
  async function estiloDeTrozo(hoja, pagina, t) {
    const vis = visDe(pagina);
    if (t.origen !== 'texto') await afinarTrozo(pagina, t);
    const col = t.colores || coloresEn(hoja, t);
    let letra = t.origen === 'texto' ? await letraDe(pagina, t) : (t.letra ? Object.assign({}, t.letra) : null);
    // la letra, medida en la hoja: de ahí salen el tamaño, el sitio y el parche
    const tinta = t.tinta || tintaDe(hoja, t, col.papel) || t;
    if (!letra) letra = letraParecida(t.texto, tinta);
    const alto = (tinta.y1 - tinta.y0) * vis.h, ancho = (tinta.x1 - tinta.x0) * vis.w;
    const { cola, alta } = alturasDe(t.texto, t.dibujado ? letra.familia : null);
    let tam, y;
    if (t.origen === 'texto') {
      // un PDF dice a qué tamaño escribió y dónde apoya la letra
      const altoCaja = (t.y1 - t.y0) * vis.h;
      tam = altoCaja / 1.05;
      y = t.y1 - (0.19 * altoCaja) / vis.h;
    } else {
      tam = alto / (alta + cola);
      y = tinta.y1 - (cola * tam) / vis.h;
    }
    if (!letra.sabe) {
      // no se sabe si es negrita: se mira con cuál de las dos el texto ocupa lo que ocupa
      const fina = Math.abs(anchoTexto(t.texto, letra) * tam - ancho);
      const gruesa = Math.abs(anchoTexto(t.texto, Object.assign({}, letra, { negrita: true })) * tam - ancho);
      letra.negrita = gruesa < fina;
    }
    // medida en grande, una letra dibujada da su tamaño con décimas; lo demás, de medio en medio punto
    tam = t.tinta ? Math.round(Math.min(Math.max(tam, 3), 96) * 10) / 10 : Math.round(Math.min(Math.max(tam, 4), 96) * 2) / 2;
    // La letra de fábrica no es la del original (Calibri sale más estrecha que Arial): se
    // estrecha o se ensancha lo justo para que el texto ocupe lo que ocupaba. Así el nuevo
    // sale igual de ancho y no se monta en la columna de al lado.
    const anchoReal = t.origen === 'texto' ? (t.x1 - t.x0) * vis.w : ancho;
    // de lo dibujado se midió la tinta justa: se compara con la tinta, no con lo que avanza la letra
    const escrito = t.tinta ? tintaTexto(t.texto, letra) : { ancho: anchoTexto(t.texto, letra), izq: 0 };
    let estira = anchoReal / ((escrito.ancho * tam) || 1);
    estira = Math.abs(estira - 1) < (t.tinta ? 0.045 : 0.03) ? 1 : Math.round(Math.min(Math.max(estira, 0.7), 1.2) * 1000) / 1000;
    // dónde empieza a escribirse para que la tinta caiga donde estaba
    const x = t.origen === 'texto' ? t.x0 : tinta.x0 - (escrito.izq * tam * estira) / vis.w;
    return { col, letra, tinta, tam, y, estira, x };
  }

  async function abrirEdicion(hoja, pagina, que) {
    const vis = visDe(pagina);
    let m;
    if (que.sello != null) {
      const s = pagina.sellos[que.sello];
      if (!s) return;
      m = Object.assign({ indice: que.sello, original: s.texto || '' }, JSON.parse(JSON.stringify(s)));
      delete m.img; delete m.cajaImg;
    } else if (que.trozo) {
      const t = que.trozo;
      const turno = ++turnoEdicion;
      const capa0 = hoja.querySelector('.capa-editar');
      // mirar de cerca algo que no es texto tarda un instante: que se note que se pulsó
      const espera = t.origen !== 'texto' && !t.afinado && capa0 ? document.createElement('span') : null;
      if (espera) { espera.className = 'capa-editar-nota'; espera.textContent = 'Leyendo lo que dice…'; capa0.appendChild(espera); }
      let e, vecino = null, celda = { x0: null, x1: null, y0: null, y1: null };
      try {
        e = await estiloDeTrozo(hoja, pagina, t);
        if (t.origen !== 'texto' || esRelleno(t.texto)) {
          // en un cuadro: la celda, para dejar centrado lo que estaba centrado, y el dato vecino
          const grande = await lienzoParaCopiar(pagina);
          celda = celdaDe(grande, e.tinta);
          if (esRelleno(t.texto) && capa0 && capa0._trozos) {
            const q = await datoVecino(grande, pagina, t, celda, capa0._trozos);
            if (q) vecino = await estiloDeTrozo(hoja, pagina, q);
          }
        }
      } catch (err) {
        console.warn('No se pudo mirar ese trozo', err);
        if (turno === turnoEdicion) G.aviso('No se pudo leer ese trozo. Puedes taparlo con el borrador y escribir encima con «Añadir texto».', 'error');
        return;
      } finally { if (espera) espera.remove(); }
      if (turno !== turnoEdicion || !editando || !hoja.isConnected) return;
      const tinta = e.tinta, col = e.col;
      let { letra, tam, y, estira } = e, color = col.tinta;
      const cxTinta = (tinta.x0 + tinta.x1) / 2, altoTinta = tinta.y1 - tinta.y0;
      // centrado en su celda: si a los dos lados queda el mismo aire (y queda aire)
      let centro = null;
      if (celda.x0 != null && celda.x1 != null) {
        const izq = tinta.x0 - celda.x0, der = celda.x1 - tinta.x1, aire = (altoTinta * vis.h * 0.5) / vis.w;
        if (izq > aire && der > aire && Math.abs(izq - der) <= Math.max((celda.x1 - celda.x0) * 0.08, 1.5 / vis.w)) centro = (celda.x0 + celda.x1) / 2;
      }
      const relleno = esRelleno(t.texto);
      if (relleno) {
        // una celda vacía: lo que se escriba sale como los demás datos del cuadro, y centrado donde estaba el relleno
        if (vecino) { letra = vecino.letra; tam = vecino.tam; estira = vecino.estira; color = vecino.col.tinta; }
        else {
          estira = 1;
          tam = /^\*/.test(t.texto.trim()) ? Math.round(Math.min(Math.max((altoTinta * vis.h) / 0.36, 5), 14) * 2) / 2 : ultimoEstilo.tam;
        }
        if (centro == null) centro = cxTinta;
        y = (tinta.y0 + tinta.y1) / 2 + (alturasDe('S', letra.familia).alta * tam * 0.5) / vis.h;
      }
      const ax = (tinta.px || 0.001) * 2, ay = (tinta.py || 0.001) * 2;
      const deTexto = t.origen === 'texto';
      m = {
        indice: -1, tipo: 'correccion', original: t.texto, texto: t.texto,
        x: relleno ? tinta.x0 : e.x, y, tam, color, estira,
        centro,
        // un número va arrimado a la derecha, como en toda tabla de precios: si el nuevo tiene
        // más o menos cifras, crece hacia la izquierda y la columna sigue alineada
        derecha: centro == null && /^[\s\d.,:%$S/+-]+$/.test(t.texto) && /\d/.test(t.texto) ? (deTexto ? t.x1 : tinta.x1) : null,
        // en un PDF con texto, lo viejo se quita del propio archivo al exportar: aquí, dónde está
        quita: deTexto ? { x: t.x0, y: t.y0, w: t.x1 - t.x0, h: t.y1 - t.y0 } : null,
        // en un escaneo, el renglón tal como estaba: con él se rehace copiando su propia letra
        de: deTexto || t.dibujado ? null : { x0: t.x0, y0: t.y0, x1: t.x1, y1: t.y1, texto: t.texto },
        // letras dibujadas (hechas curvas): al exportar se quitan esos trazos del propio PDF
        dibujo: !deTexto && t.dibujado ? { x: tinta.x0, y: tinta.y0, w: tinta.x1 - tinta.x0, h: tinta.y1 - tinta.y0 } : null,
        familia: letra.familia, negrita: letra.negrita, cursiva: letra.cursiva,
        tapa: { x: tinta.x0 - ax, y: tinta.y0 - ay, w: (tinta.x1 - tinta.x0) + 2 * ax, h: (tinta.y1 - tinta.y0) + 2 * ay, color: col.papel },
      };
    } else {
      m = Object.assign({ indice: -1, tipo: 'nuevo', original: '', texto: '', x: que.x, y: que.y, tapa: null }, ultimoEstilo);
    }
    if (edicion) cerrarEdicion(true);
    const capa = hoja.querySelector('.capa-editar');
    if (!capa) return;

    const nodo = document.createElement('div');
    nodo.className = 'editor-texto';
    nodo.innerHTML = '<input type="text" class="editor-campo" spellcheck="false" autocomplete="off" aria-label="Texto">';
    const campo = nodo.querySelector('.editor-campo');
    campo.value = m.texto || '';
    capa.appendChild(nodo);
    edicion = { hoja, pagina, m, nodo, campo };
    acomodarEdicion();
    pintarBarraEditor();
    campo.addEventListener('input', acomodarEdicion);
    campo.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); cerrarEdicion(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cerrarEdicion(false); }
    });
    nodo.addEventListener('mousedown', (ev) => ev.stopPropagation());
    nodo.addEventListener('click', (ev) => ev.stopPropagation());
    campo.focus();
    if (m.indice >= 0 || que.trozo) campo.select();
  }

  /** Pone la caja sobre su texto, con la letra y el tamaño con que va a quedar. */
  function acomodarEdicion() {
    if (!edicion) return;
    const { hoja, pagina, m, nodo, campo } = edicion;
    const vis = visDe(pagina), k = hoja.clientWidth / vis.w;
    const px = (m.tam || 11) * k;
    nodo.style.left = m.x * 100 + '%';
    // el pie de la letra cae, dentro del campo, a un tamaño de letra de su borde de arriba
    nodo.style.top = ((m.y * vis.h - m.tam) / vis.h) * 100 + '%';
    campo.style.fontSize = px + 'px';
    campo.style.height = campo.style.lineHeight = px * 1.3 + 'px';
    campo.style.fontFamily = FAMILIAS_CSS[m.familia] || FAMILIAS_CSS.sans;
    campo.style.fontWeight = m.negrita ? '700' : '400';
    campo.style.fontStyle = m.cursiva ? 'italic' : 'normal';
    campo.style.color = m.color || '#111111';
    campo.style.background = (m.tapa && m.tapa.color) || '#ffffff';
    const e = m.estira || 1;
    campo.style.transformOrigin = 'left center';
    campo.style.transform = e === 1 ? '' : `scaleX(${e})`;
    const escrito = anchoTexto(campo.value || ' ', m) * px;
    const minimo = m.tapa ? (m.tapa.w * hoja.clientWidth) / e : px * 6;
    campo.style.width = Math.ceil(Math.max(escrito + px * 0.6, minimo)) + 'px';
    // lo que va a quedar centrado en su celda se escribe ya centrado sobre lo que había
    campo.style.textAlign = m.centro != null && m.tapa ? 'center' : '';
    if (m.centro != null && m.tapa) {
      const sobra = (campo.offsetWidth * e - m.tapa.w * hoja.clientWidth) / 2;
      nodo.style.left = `calc(${m.tapa.x * 100}% - ${Math.max(0, sobra)}px)`;
    }
    pintarBarraEditor();
  }

  /** Repinta sin que la hoja que se está corrigiendo salte de sitio. */
  function pintarSinSaltar() {
    const cont = $('#lectorHojas');
    const arriba = cont.scrollTop, lado = cont.scrollLeft;
    pintar();
    cont.scrollTop = arriba; cont.scrollLeft = lado;
    pintarBarraEditor();
    // si nada cambió en las hojas (solo la selección), las capas no se rehicieron solas
    refrescarCapasEdicion();
  }

  function cerrarEdicion(guardar) {
    const ed = edicion;
    if (!ed) return;
    edicion = null;
    ed.nodo.remove();
    pintarBarraEditor();
    if (!guardar) return;
    const { pagina, m } = ed;
    if (!E.paginas.includes(pagina)) return;
    const escrito = ed.campo.value.replace(/\s+/g, ' ').trim();
    const sinSigno = Array.from(escrito).filter((c) => !G.seEscribe(c));
    const texto = Array.from(escrito).filter((c) => G.seEscribe(c)).join('').replace(/\s+/g, ' ').trim();
    const sello = {
      rol: 'texto', tipo: m.tipo || (m.tapa ? 'correccion' : 'nuevo'), texto, x: m.x, y: m.y, tam: m.tam, color: m.color || '#111111',
      familia: m.familia || 'sans', negrita: !!m.negrita, cursiva: !!m.cursiva,
      tapa: m.tapa || null, giroAl: G.norm(pagina.giro),
    };
    if (m.estira && m.estira !== 1) sello.estira = m.estira;
    if (m.centro != null && !ed.movido) {
      // centrado en su celda, tenga las letras que tenga
      sello.centro = m.centro;
      sello.x = m.centro - (anchoTexto(texto, sello) * sello.tam * (sello.estira || 1)) / visDe(pagina).w / 2;
    } else if (m.derecha != null && !ed.movido) {
      sello.derecha = m.derecha;
      sello.x = m.derecha - (anchoTexto(texto, sello) * sello.tam * (sello.estira || 1)) / visDe(pagina).w;
    }
    if (m.quita) sello.quita = m.quita;
    if (m.de) sello.de = m.de;
    if (m.dibujo) sello.dibujo = m.dibujo;
    // si se le cambió la letra a mano, se respeta: se escribe con esa y no con la del papel
    if (m.aMano || ed.tocado) sello.aMano = true;
    if (m.indice >= 0) {
      const previo = pagina.sellos[m.indice];
      if (!previo) return;
      if (texto === (previo.texto || '') && !ed.tocado) return;
      marcar();
      if (!texto && !sello.tapa) { pagina.sellos.splice(m.indice, 1); elegido = null; }
      else pagina.sellos[m.indice] = sello;
    } else {
      // sin tocar nada no se pone nada: ni un parche sobre el texto que ya estaba bien
      if (m.tapa ? (texto === m.original && !ed.tocado) : !texto) return;
      marcar();
      pagina.sellos.push(sello);
      elegido = { uid: pagina.uid, indice: pagina.sellos.length - 1 };
    }
    // el texto nuevo que se escriba después sale como el último que se escribió, no como un título corregido
    if (texto && !sello.tapa) ultimoEstilo = { tam: sello.tam, color: sello.color, familia: sello.familia, negrita: sello.negrita, cursiva: sello.cursiva };
    pintarSinSaltar();
    if (sello.de && !sello.aMano && texto && pagina.sellos.includes(sello)) conLaLetraDeLaHoja(pagina, sello);
    if (sinSigno.length) {
      G.aviso(`No se pudo escribir «${Array.from(new Set(sinSigno)).join(' ')}»: ese signo no está en las letras del PDF. Lo demás quedó puesto.`, 'error');
    }
  }

  /* ---------- un escaneo se corrige con su propia letra ---------- */

  // la hoja dibujada en grande, para copiar de ella: se guarda la última, que pesa
  let hojaEnGrande = { clave: '', lienzo: null };
  async function lienzoParaCopiar(pagina) {
    const k = claveTrozos(pagina);
    if (hojaEnGrande.clave === k && hojaEnGrande.lienzo) return hojaEnGrande.lienzo;
    const lienzo = await G.renderGrande(pagina, 2600);
    hojaEnGrande = { clave: k, lienzo };
    return lienzo;
  }

  /**
   * Lo recién corregido en un escaneo queda primero escrito con letra de
   * computadora; enseguida se rehace copiando las letras de la propia hoja y,
   * si sale, lo sustituye. Si no se puede, se queda como estaba.
   */
  async function conLaLetraDeLaHoja(pagina, sello) {
    if (!G.corregirConSuLetra) return;
    try {
      const [lienzo, leido] = await Promise.all([lienzoParaCopiar(pagina), trozosDe(pagina)]);
      const d = sello.de;
      const otros = leido.trozos
        .filter((t) => t.origen !== 'texto' && !(Math.abs(t.x0 - d.x0) < 1e-6 && Math.abs(t.y0 - d.y0) < 1e-6))
        // primero los renglones de cerca: son los que más se le parecen
        .sort((a, b) => Math.abs(a.y0 - d.y0) - Math.abs(b.y0 - d.y0))
        .map((t) => ({ caja: t, texto: t.texto }));
      const r = G.corregirConSuLetra(lienzo, d, d.texto, sello.texto, otros);
      const i = pagina.sellos.indexOf(sello);
      if (!r || i < 0 || !E.paginas.includes(pagina) || G.norm(pagina.giro) !== sello.giroAl) return;
      pagina.sellos[i] = Object.assign({}, sello, { img: r.url, cajaImg: r.caja });
      pintarSinSaltar();
    } catch (e) {
      console.warn('No se pudo copiar la letra de la hoja', e);
    }
  }

  function quitarTextoPuesto() {
    const ed = edicion;
    if (!ed || ed.m.indice < 0) return;
    edicion = null;
    ed.nodo.remove();
    if (!E.paginas.includes(ed.pagina) || !ed.pagina.sellos[ed.m.indice]) return;
    marcar();
    ed.pagina.sellos.splice(ed.m.indice, 1);
    elegido = null;
    pintarSinSaltar();
    G.aviso(ed.m.tapa ? 'Quitado tu cambio: se ve el texto que traía la hoja.' : 'Texto quitado.', 'ok');
  }

  /* ---------------- editor de texto (Pdflash Editor) ----------------
     Pdflash no lleva el motor de edición dentro: abre Pdflash Editor en otra
     pestaña y le pasa el documento en memoria. Por eso siguen siendo dos
     programas independientes, y Pdflash no hereda su licencia.            */
  const EDITOR_AL_LADO = 'GrapaEditor.html';
  const EDITOR_PUBLICADO = 'https://renzomoran9.github.io/HERRAMIENTA-PDF/';
  const CLAVE_EDITOR_TEXTO = 'grapa.editor.texto';

  function editorConfigurado() {
    const campo = $('#editorTextoUrl');
    const escrita = ((campo && campo.value) || '').trim();
    if (escrita) return escrita;
    try { return (localStorage.getItem(CLAVE_EDITOR_TEXTO) || '').trim(); } catch (e) {}
    return '';
  }

  /**
   * Dónde está el editor. Abierta desde el disco, se busca el archivo suelto
   * al lado, que es lo normal; servida desde la web, se comprueba si está al
   * lado y, si no, se va al editor publicado. Antes se iba siempre al de al
   * lado y, desde GitHub Pages, eso dejaba una pestaña con un 404 y ninguna
   * explicación.
   */
  async function urlEditorTexto() {
    const escrita = editorConfigurado();
    if (escrita) return escrita;
    const alLado = new URL(EDITOR_AL_LADO, location.href).href;
    if (location.protocol === 'file:') return alLado;   // preguntar no funciona en file://
    try {
      const r = await fetch(alLado, { method: 'HEAD', cache: 'no-store' });
      if (r.ok) return alLado;
    } catch (e) { /* no está, o no deja preguntar */ }
    return EDITOR_PUBLICADO;
  }

  /* Cada envío lleva su número, y lo que vuelve del editor dice de qué envío
     es: así, si entre medias se le mandó otra cosa, cada corrección vuelve a
     SUS hojas y no a las del último envío. */
  const puente = { ventana: null, listo: false, arrancando: false, pendiente: null,
                   reloj: null, alSaludar: null, envios: new Map(), ultimo: 0 };

  function mandarAlEditor() {
    if (!puente.pendiente || !puente.listo) return;
    if (!puente.ventana || puente.ventana.closed) return;
    const carga = puente.pendiente;
    clearTimeout(puente.reloj);
    // no se suelta hasta que el editor acuse recibo: si la pestaña se estaba
    // recargando justo entonces, el mensaje se pierde y se repite al saludar
    if (carga.mandado) return;
    carga.mandado = true;
    puente.ventana.postMessage(
      { grapa: 'documento', envio: carga.envio, nombre: carga.nombre, bytes: carga.bytes, tarea: carga.tarea || null }, '*');
    G.aviso(carga.tarea === 'buscable'
      ? 'El editor está leyendo las hojas escaneadas. Al terminar vuelven solas aquí.'
      : 'Documento enviado al editor de texto.', 'ok');
  }

  /**
   * Abre el editor y le manda lo que se está viendo. La ventana se abre dentro
   * del propio clic: si se abriera al terminar de armar el PDF, el navegador la
   * tomaría por una ventana emergente no pedida y la bloquearía.
   */
  /**
   * Lo que viaja al editor va SIN comprimir y SIN sellos.
   *
   * Comprimir vuelve cada hoja una foto —con «Mínimo», también las de
   * texto—, y entonces al editor no le llega ni una letra que corregir;
   * además rasterizar un expediente entero tarda minutos con la pantalla
   * bloqueada. Y los folios y las firmas los vuelve a poner Pdflash al
   * guardar, así que si viajaran pegados a la hoja saldrían por duplicado:
   * se quedan aquí y se le devuelven a la hoja corregida cuando vuelve.
   */
  function paraElEditor(objs) {
    return objs.map((p) => Object.assign({}, p, { sellos: [] }));
  }

  /**
   * ¿Esa pestaña es ya un editor abierto? Se le pregunta y se espera un
   * momento la respuesta. Si lo es, se le manda la hoja tal cual: recargarlo
   * se llevaba por delante lo que tuviera sin devolver —el navegador paraba
   * en «¿Salir del sitio?» con la hoja de antes congelada en pantalla— y,
   * mientras, aquí se daba por muerto y se le cerraba la pestaña.
   */
  function saludarEditor(v) {
    return new Promise((listo) => {
      const reloj = setTimeout(() => { puente.alSaludar = null; listo(false); }, 3000);
      puente.alSaludar = () => { clearTimeout(reloj); puente.alSaludar = null; listo(true); };
      try { v.postMessage({ grapa: 'hola' }, '*'); }
      catch (e) { clearTimeout(reloj); puente.alSaludar = null; listo(false); }
    });
  }

  async function editarTexto(cuales, opciones) {
    if (!permitido('editarTexto')) return;
    const tarea = (opciones && opciones.tarea) || null;
    const objs = (cuales && cuales.length) ? cuales
      : (E.seleccion.size ? seleccionadas() : hojasVisibles());
    if (!objs.length) { G.aviso('Primero abre un PDF.', 'error'); return; }

    // La ventana se abre en blanco dentro del propio clic y se la manda a su
    // destino después: así no la bloquea el navegador aunque averiguar dónde
    // está el editor lleve un momento.
    const v = window.open('', 'grapa-editor');
    if (!v) {
      G.aviso('El navegador bloqueó la ventana del editor. Permite las ventanas '
        + 'emergentes para Pdflash y vuelve a intentarlo.', 'error');
      return;
    }
    puente.ventana = v;
    puente.listo = false;
    puente.arrancando = false;
    puente.pendiente = null;
    clearTimeout(puente.reloj);

    // una pestaña recién abierta está en blanco; si no, es la de antes
    let enBlanco;
    try { enBlanco = v.location.href === 'about:blank'; } catch (e) { enBlanco = false; }
    const yaAbierto = !enBlanco && await saludarEditor(v);
    if (v.closed) return;
    if (yaAbierto) {
      try { v.focus(); } catch (e) {}
    } else {
      const destino = await urlEditorTexto();
      if (v.closed) return;
      try { v.location.replace(destino); } catch (e) { v.location.href = destino; }

      puente.reloj = setTimeout(() => {
        if (puente.listo || puente.arrancando) return;
        // Ahí no hay ningún editor: la pestaña solo estorba, y un 404 no explica
        // nada. Solo se cierra la que abrimos en blanco: una que ya estaba puede
        // tener algo del usuario.
        if (enBlanco) {
          try { if (puente.ventana && !puente.ventana.closed) puente.ventana.close(); } catch (e) {}
        }
        G.aviso((enBlanco ? 'Ahí no hay ningún editor, así que cerré la pestaña. ' : 'La pestaña del editor no responde. ')
          + 'Guarda «GrapaEditor.html» en la misma carpeta que Pdflash, o escribe dónde está '
          + 'en «Archivo ▸ Ajustes» → «Editor avanzado».', 'error');
      }, 12000);
    }

    G.cargando(true, objs.length > 1
      ? `Preparando ${objs.length} hojas para el editor…`
      : 'Preparando la hoja para el editor…');
    try {
      const bytes = await G.construirPdf(paraElEditor(objs), { alProgresar: (t) => G.progreso(t) });
      const base = G.nombreSeguro($('#nombreSalida').value, 'documento');
      // para poder devolver la corrección a su sitio exacto, y a ese tablero
      // vuelve lo corregido, esté donde esté el usuario
      const envio = ++puente.ultimo;
      puente.envios.set(envio, { enviadas: objs.map((x) => x.uid), tablero: tableroActivo.id });
      for (const k of puente.envios.keys()) if (k <= envio - 5) puente.envios.delete(k);
      puente.pendiente = { envio, nombre: base + '.pdf', bytes, tarea };
      mandarAlEditor();
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo armar el PDF: ' + e.message, 'error');
    } finally {
      G.cargando(false);
    }
  }

  /* Lo que llega de la otra pestaña. Solo se atiende a la ventana que abrimos
     nosotros: cualquier otra pestaña que mande mensajes se ignora. Comparar el
     origen no serviría, porque abriendo Pdflash desde el disco el origen es
     «null» para todos. */
  window.addEventListener('message', (ev) => {
    const d = ev.data;
    if (!d || typeof d !== 'object' || !d.grapa) return;
    if (!puente.ventana || ev.source !== puente.ventana) return;

    // El editor saluda nada más abrirse, antes de cargar su motor: así se
    // distingue «no hay editor ahí» de «lo hay, pero tarda en arrancar».
    if (d.grapa === 'editor-arrancando') { puente.arrancando = true; return; }

    if (d.grapa === 'editor-listo') {
      puente.listo = true;
      if (puente.alSaludar) puente.alSaludar();
      // si se recargó con el envío ya mandado, se le vuelve a mandar
      if (puente.pendiente) puente.pendiente.mandado = false;
      mandarAlEditor();
      return;
    }

    if (d.grapa === 'documento-recibido') {
      if (puente.pendiente && puente.pendiente.envio === d.envio) puente.pendiente = null;
      return;
    }

    // tenía cambios sin devolver y el usuario prefirió quedárselos
    if (d.grapa === 'documento-rechazado') {
      if (puente.pendiente && puente.pendiente.envio === d.envio) puente.pendiente = null;
      puente.envios.delete(d.envio);
      G.aviso('El editor tiene cambios que aún no devolviste, así que no se le cambió el documento. '
        + 'Devuélvelos (o descártalos allí) y vuelve a mandar la hoja.', 'error');
      return;
    }

    if (d.grapa === 'documento-editado') {
      const bytes = d.bytes instanceof Uint8Array ? d.bytes : new Uint8Array(d.bytes || []);
      if (!bytes.length) { G.aviso('El editor devolvió un documento vacío.', 'error'); return; }
      const base = G.nombreSeguro(String(d.nombre || 'documento'), 'documento').replace(/\.pdf$/i, '');
      const cambios = Number(d.cambios) || 0, buscable = d.tarea === 'buscable' ? d : null;
      // un editor de antes no dice de qué envío es: será del último
      const envio = puente.envios.get(d.envio != null ? d.envio : puente.ultimo) || null;
      // Lo corregido vuelve al tablero que mandó las hojas. Si mientras tanto se
      // cambió de tablero, se va a aquel primero: no se mezcla con otro expediente.
      if (envio && envio.tablero && tableroActivo.id !== envio.tablero) {
        const origen = tableros.find((x) => x.id === envio.tablero);
        if (!origen) {
          envio.enviadas = null;
          G.aviso('El tablero que mandó esas hojas ya se cerró: lo que volvió del editor no se aplicó.', 'error');
          return;
        }
        activarTablero(origen.id, { interno: true });
        G.aviso(`Lo corregido vuelve al tablero ${numeroDe(origen)}.`, 'ok');
      }
      recibirDelEditor(bytes, base, cambios, buscable, envio);
    }
  });

  /* ---------------- hacer buscable lo escaneado ----------------
     Una hoja escaneada es una foto: el buscador no tiene letras en las que
     buscar. Pdflash las lee con su propio lector de escaneos, aquí mismo, y
     les pone el texto invisible encima; cada una sigue en su sitio, con sus
     folios y firmas, y se ve igual que antes. Antes había que mandarlas al
     editor, en otra pestaña.                                              */
  const lecturaEscaneos = { corriendo: null, hechas: 0, total: 0, estado: '' };
  // hojas donde el lector no encontró letras (una foto, un plano): no se vuelven a ofrecer
  const sinLetras = new Set();
  const claveHoja = (p) => p.fuenteId + ':' + p.indice;
  const escaneadasPorLeer = () => (E.paginas.length ? G.hojasSinTexto(E.paginas) : [])
    .filter((p) => !sinLetras.has(claveHoja(p)));

  function pintarEscaneadas() {
    const caja = $('#buscarEscaneadas'), boton = $('#btnHacerBuscables');
    const tarea = lecturaEscaneos.corriendo;
    if (tarea) {
      caja.hidden = false;
      $('#buscarEscaneadasTexto').textContent = lecturaEscaneos.estado
        || (tarea.cancelada ? 'Deteniendo…'
          : `Leyendo las hojas escaneadas: ${lecturaEscaneos.hechas} de ${lecturaEscaneos.total}. Puedes seguir trabajando.`);
      boton.textContent = 'Detener';
      boton.disabled = !!tarea.cancelada;
      return;
    }
    boton.disabled = false;
    const sin = escaneadasPorLeer();
    caja.hidden = !sin.length || !!busqueda.leyendo;
    if (caja.hidden) return;
    const n = sin.length;
    $('#buscarEscaneadasTexto').textContent = (n === 1
      ? 'Una hoja es escaneada: es una foto del papel y el buscador no puede leerla.'
      : `${n} hojas son escaneadas: son fotos del papel y el buscador no puede leerlas.`)
      + ' Pdflash puede leerlas y dejarlas buscables, sin cambiar cómo se ven.';
    boton.textContent = n === 1 ? 'Hacerla buscable' : `Hacer buscables las ${n} hojas`;
  }

  const letrasDe = (lec) => (lec.lineas || []).reduce((n, l) => n + String(l.texto || '').replace(/\s/g, '').length, 0);

  async function hacerBuscables() {
    if (lecturaEscaneos.corriendo) {          // el mismo botón, mientras lee, detiene
      lecturaEscaneos.corriendo.cancelada = true;
      pintarEscaneadas();
      return;
    }
    const sin = escaneadasPorLeer();
    if (!sin.length) { G.aviso('No hay hojas escaneadas por leer.', 'ok'); return; }
    const tarea = (lecturaEscaneos.corriendo = { cancelada: false });
    G.ocupado(true);   // que siga aunque la pestaña quede detrás de otra ventana
    const dueno = tableroActivo;              // se puede cambiar de tablero mientras lee
    Object.assign(lecturaEscaneos, { hechas: 0, total: sin.length, estado: '' });
    pintarEscaneadas();

    const lecturas = new Map();               // uid → { lec, giro, enderezo }
    let falladas = 0, rota = false, siguiente = 0;
    const lector = async () => {
      while (!tarea.cancelada && !rota) {
        const i = siguiente++;
        if (i >= sin.length) return;
        const p = sin[i];
        const giro = p.giro, enderezo = p.enderezo || 0;
        try {
          // una hoja que no sale en dos minutos se da por no leída y se sigue con las demás
          const lec = await (G.conTopeOcr ? G.conTopeOcr(G.leerLineas(p), 120000, 'la hoja') : G.leerLineas(p));
          lecturas.set(p.uid, { lec, giro, enderezo });
        } catch (e) {
          console.error(e);
          falladas++;
          if (/lector de texto|antiguo/.test(e.message)) { G.aviso(e.message, 'error'); rota = true; }
        }
        lecturaEscaneos.hechas++;
        pintarEscaneadas();
      }
    };
    // mientras arranca el lector de escaneos (unos segundos la primera vez), se dice
    const bajaEstado = G.alEstadoOcr ? G.alEstadoOcr((t) => { lecturaEscaneos.estado = t || ''; pintarEscaneadas(); }) : null;
    try {
      await Promise.all(Array.from({ length: G.lectoresOcr ? G.lectoresOcr() : 1 }, lector));
    } finally {
      if (bajaEstado) bajaEstado();
      lecturaEscaneos.estado = '';
    }

    try {
      // Lo leído es del tablero que lo pidió: si mientras tanto se pasó a
      // otro, se vuelve a aquel para ponerlo, como con lo que venía del editor.
      if (dueno !== tableroActivo) {
        if (!tableros.includes(dueno)) return;
        activarTablero(dueno.id, { interno: true });
        G.aviso(`Las hojas leídas son del tablero ${numeroDe(dueno)}.`, 'ok');
      }
      // Solo las que siguen en el expediente y tal como se leyeron: una hoja
      // girada o enderezada mientras tanto tendría el texto en otro sitio.
      const listas = [];
      let vacias = 0;
      sin.forEach((p) => {
        const r = lecturas.get(p.uid);
        if (!r || !E.paginas.includes(p)) return;
        if (p.giro !== r.giro || (p.enderezo || 0) !== r.enderezo) return;
        if (letrasDe(r.lec) < 20) { sinLetras.add(claveHoja(p)); vacias++; return; }
        listas.push(p);
      });
      if (!listas.length) {
        G.aviso(tarea.cancelada && !vacias ? 'Detenido. No se cambió ninguna hoja.'
          : falladas && !vacias ? 'No se pudo leer ninguna hoja.'
          : 'En esas hojas no se reconoció ninguna palabra: parecen fotos o dibujos.', falladas ? 'error' : 'ok');
        return;
      }
      lecturaEscaneos.estado = 'Poniendo el texto en las hojas…';
      pintarEscaneadas();
      const bytes = await G.construirPdf(paraElEditor(listas), { capaTexto: listas.map((p) => lecturas.get(p.uid).lec) });
      const base = G.nombreSeguro($('#nombreSalida').value, 'documento');
      await recibirDelEditor(bytes, base, 0,
        { tarea: 'buscable', leidas: listas.length, vacias, falladas, detenido: tarea.cancelada },
        { enviadas: listas.map((p) => p.uid), tablero: dueno.id });
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo poner el texto en las hojas: ' + e.message, 'error');
    } finally {
      lecturaEscaneos.corriendo = null;
      G.ocupado(false);
      lecturaEscaneos.estado = '';
      pintarEscaneadas();
    }
  }

  function avisarBuscables(d) {
    const leidas = Number(d.leidas) || 0, vacias = Number(d.vacias) || 0;
    let t = leidas === 1 ? 'Listo: 1 hoja escaneada ya se puede buscar.'
      : `Listo: ${leidas} hojas escaneadas ya se pueden buscar.`;
    if (vacias) t += vacias === 1 ? ' En 1 no se reconoció ninguna palabra.' : ` En ${vacias} no se reconoció ninguna palabra.`;
    const falladas = Number(d.falladas) || 0;
    if (falladas) t += falladas === 1 ? ' 1 no se pudo leer.' : ` ${falladas} no se pudieron leer.`;
    if (d.detenido) t += ' Se detuvo antes de terminar: las demás siguen como estaban.';
    // lo que hizo el editor por su cuenta, que su pestaña ya no enseña
    const enderezadas = Number(d.enderezadas) || 0;
    if (enderezadas) t += enderezadas === 1 ? ' 1 hoja estaba torcida y se enderezó.' : ` ${enderezadas} hojas estaban torcidas y se enderezaron.`;
    const corr = d.corregidos && typeof d.corregidos === 'object' ? d.corregidos : {};
    const nCorr = Object.values(corr).reduce((a, n) => a + (Number(n) || 0), 0);
    if (nCorr) t += ` Se corrigieron ${nCorr} errores típicos de lectura (`
      + Object.entries(corr).map(([k, n]) => `${String(k).slice(0, 4)} ×${Number(n) || 0}`).join(', ') + ').';
    G.aviso(t, 'ok');
    // se vuelve a buscar lo que estuviera escrito, ahora también en esas hojas
    leerTextoQueFalta().then(() => {
      busqueda.turno++;
      recalcularBusqueda();
      ponerCapasHallazgos();
      pintarPanelBusqueda();
      if (lector.abierto) pintarLectorBusqueda();
    });
  }

  /**
   * Lo corregido vuelve a su sitio. Si vuelven tantas hojas como se
   * mandaron, cada una sustituye a la suya: misma posición, mismo paquete y
   * con los folios y las firmas que llevaba, que se habían quedado aquí
   * para no viajar pegados. Si el número no cuadra —porque en el editor se
   * hizo otra cosa— entra como documento aparte y no se toca nada.
   */
  async function recibirDelEditor(bytes, base, cuantos, buscable, envio) {
    const enviadas = ((envio && envio.enviadas) || [])
      .map((u) => E.paginas.find((x) => x.uid === u))
      .filter(Boolean);
    if (envio) envio.enviadas = null;

    G.cargando(true, buscable ? 'Poniendo las hojas leídas en su sitio…' : 'Recogiendo lo corregido…');
    try {
      await G.prepararMotor();
      const archivo = new File([bytes], base + (buscable ? ' (buscable).pdf' : ' (texto editado).pdf'), { type: 'application/pdf' });
      const r = await G.cargarArchivos([archivo], (t) => G.progreso(t));
      if (!r.paginas.length) {
        (r.errores || []).forEach((e) => G.aviso(e, 'error'));
        G.aviso('No se pudo leer lo que devolvió el editor.', 'error');
        return;
      }
      marcar();
      r.fuentes.forEach((f) => E.fuentes.set(f.id, f));

      if (enviadas.length && enviadas.length === r.paginas.length) {
        enviadas.forEach((vieja, i) => {
          const nueva = r.paginas[i];
          nueva.paqueteId = vieja.paqueteId;
          nueva.giro = vieja.giro;
          nueva.sellos = vieja.sellos;     // los folios y firmas vuelven a la hoja
          nueva.corte = vieja.corte;
          const donde = E.paginas.indexOf(vieja);
          if (donde >= 0) E.paginas[donde] = nueva;
        });
        E.seleccion = new Set(r.paginas.map((x) => x.uid));
        // la pestaña del editor sigue abierta con estas hojas: si se corrige algo más
        // y se vuelve a devolver, tiene que reemplazar ESTAS, no entrar como documento nuevo
        if (envio) envio.enviadas = r.paginas.map((x) => x.uid);
        pintar();
        if (buscable) { avisarBuscables(buscable); return; }
        G.aviso(cuantos
          ? `${cuantos} corrección(es) puesta(s) en su sitio.`
          : `${r.paginas.length} hoja(s) actualizada(s) en su sitio.`, 'ok');
        return;
      }

      const paq = nuevoPaquete(base + ' (texto editado)');
      r.paginas.forEach((x) => { x.paqueteId = paq.id; });
      E.paginas = r.paginas.concat(E.paginas);
      E.seleccion = new Set(r.paginas.map((x) => x.uid));
      if (!paqueteAbierto && paquetesEnOrden().length > 1) vista = 'paquetes';
      pintar();
      G.aviso(enviadas.length
        ? `Volvieron ${r.paginas.length} hoja(s) y se habían mandado ${enviadas.length}: `
          + 'entra como documento aparte para no descuadrar el expediente.'
        : 'Volvió del editor como documento nuevo.', 'ok');
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo recoger lo corregido: ' + e.message, 'error');
    } finally {
      G.cargando(false);
    }
  }

  /* ---------------- carpeta de destino ---------------- */
  function pintarCarpeta() {
    const est = $('#carpetaEstado'), nota = $('#carpetaNota');
    if (!G.carpeta.soportado()) {
      $('#carpetaBotones').hidden = true;
      est.textContent = 'Los PDF van a tu carpeta de Descargas.';
      est.classList.remove('vinculada');
      nota.textContent = 'Elegir una carpeta de destino solo funciona en Chrome o Edge, con Pdflash abierto desde tu computadora.';
      return;
    }
    const c = G.carpeta.actual();
    $('#btnDesvincularCarpeta').hidden = !c;
    $('#btnVincularCarpeta').textContent = c ? 'Cambiar carpeta' : 'Elegir carpeta';
    est.classList.toggle('vinculada', !!c);
    est.textContent = c ? c.name : 'Los PDF van a tu carpeta de Descargas.';
    nota.textContent = c
      ? 'Lo que guardes se escribe aquí directamente. Si ya hay un archivo con ese nombre, Pdflash añade (2) en vez de pisarlo.'
      : 'Si vinculas una carpeta, el PDF terminado se escribe ahí, sin pasar por Descargas.';
  }

  /* =========================================================
     LECTOR · las hojas en grande, una debajo de otra
     ========================================================= */
  const lector = { abierto: false, actual: 0, obs: null, soloMarcadas: false, columnas: 1, huella: '' };

  /**
   * Lo que recorre el lector: normalmente lo que se está viendo en el taller,
   * y en modo comparar solo las hojas marcadas.
   */
  function hojasLector() {
    if (!lector.soloMarcadas) return hojasVisibles();
    const marcadas = hojasVisibles().filter((p) => E.seleccion.has(p.uid));
    return marcadas.length ? marcadas : hojasVisibles();
  }

  function paginaActualLector() { return hojasLector()[lector.actual] || null; }

  /**
   * Lo que se ve en el lector: qué hojas, en qué orden, giradas cómo y con
   * qué firmas, sellos y folios. Si cambia, hay que volver a dibujarlo.
   */
  function huellaLector() {
    return hojasLector().map((p) => [p.uid, p.fuenteId, p.indice, p.giro, p.enderezo || 0,
      folios.get(p.uid), JSON.stringify(p.sellos)].join('|')).join('/') + '#' + totalFolios;
  }

  /**
   * El lector ya no tapa el panel: lo que se haga desde ahí (firmar, foliar,
   * sellar, girar, borrar las blancas…) tiene que verse en él enseguida,
   * sin cerrarlo y volverlo a abrir. Sigue en la misma hoja que se miraba.
   */
  function seguirLectorTrasPintar() {
    if (!lector.abierto || huellaLector() === lector.huella) return;
    const antes = $$('.hoja', $('#lectorHojas'))[lector.actual];
    const uid = antes && antes.dataset.uid;
    const i = hojasLector().findIndex((p) => p.uid === uid);
    refrescarLector(i >= 0 ? i : Math.min(lector.actual, hojasLector().length - 1));
  }

  /** Píxeles de dibujo por cada píxel de pantalla. Por debajo de 1 se ve borroso. */
  const TOPE_LIENZO = 3500;   // más allá de esto la memoria no compensa

  function anchoDeseado(hoja) {
    const css = hoja.clientWidth || 700;
    // 1.5 dibujando por cada píxel de pantalla: con 1 clavado el texto sale
    // correcto pero pastoso; con 1.5 se lee fino, y es lo que ya se veía bien
    const quiere = css * (window.devicePixelRatio || 1) * 1.5;
    return Math.max(700, Math.min(TOPE_LIENZO, Math.round(quiere)));
  }

  /** Dibuja la hoja del lector al tamaño al que se está viendo ahora mismo. */
  function pintarHojaLector(hoja, pagina) {
    hoja.dataset.pintada = '1';
    const quiere = anchoDeseado(hoja);
    hoja.dataset.ancho = String(quiere);
    return G.renderGrande(pagina, quiere).then((lienzo) => {
      if (hoja.dataset.pintada !== '1') return;
      const hueco = hoja.querySelector('.hoja-hueco');
      if (hueco) hueco.remove();
      const previo = hoja.querySelector('canvas');
      if (previo) previo.remove();
      const sellosPrevios = hoja.querySelector('.pag-sellos');
      if (sellosPrevios) sellosPrevios.remove();
      hoja.insertBefore(lienzo, hoja.firstChild);
      hoja.appendChild(nodoSellos(pagina, hoja.clientWidth));
      ponerCapaEdicion(hoja, pagina);
    }).catch(() => {});
  }

  /**
   * Al mover el tamaño, la hoja se estiraba: el mismo dibujo de 700 px sobre
   * el doble de pantalla, y por eso se veía borrosa. Aquí se vuelve a dibujar
   * a la medida nueva, que es lo que la deja nítida de verdad.
   */
  let reloj = null;
  function renitidezLector() {
    clearTimeout(reloj);
    reloj = setTimeout(() => {
      if (!lector.abierto) return;
      $$('.hoja', $('#lectorHojas')).forEach((hoja) => {
        if (hoja.dataset.pintada !== '1') return;
        const tiene = Number(hoja.dataset.ancho) || 0;
        // un 2 % de margen: mover el deslizador no debe redibujar por nada
        if (anchoDeseado(hoja) <= tiene * 1.02) return;
        const pagina = E.paginas.find((p) => p.uid === hoja.dataset.uid);
        if (pagina) pintarHojaLector(hoja, pagina);
      });
    }, 260);
  }

  function construirLector() {
    const cont = $('#lectorHojas');
    cont.innerHTML = '';
    if (lector.obs) lector.obs.disconnect();
    lector.huella = huellaLector();

    lector.obs = new IntersectionObserver((entradas) => {
      entradas.forEach((en) => {
        const hoja = en.target;
        // La hoja se identifica por su uid, no por su posición: dentro de un
        // paquete la posición es la del paquete y buscarla en la lista global
        // dibujaba una página que no era la que se está mirando.
        const pagina = E.paginas.find((p) => p.uid === hoja.dataset.uid);
        if (!pagina) return;
        if (en.isIntersecting) {
          if (hoja.dataset.pintada === '1') return;
          pintarHojaLector(hoja, pagina);
        } else if (hoja.dataset.pintada === '1') {
          // se suelta la memoria de las hojas que quedaron lejos
          hoja.dataset.pintada = '0';
          hoja.dataset.ancho = '0';
          const c = hoja.querySelector('canvas');
          const sellos = hoja.querySelector('.pag-sellos');
          if (sellos) sellos.remove();
          const capaEd = hoja.querySelector('.capa-editar');
          if (capaEd) { if (edicion && edicion.hoja === hoja) cerrarEdicion(true); capaEd.remove(); }
          if (c) {
            const hueco = document.createElement('div');
            hueco.className = 'hoja-hueco';
            hueco.style.aspectRatio = c.width + ' / ' + c.height;
            c.replaceWith(hueco);
          }
        }
      });
    }, { root: cont, rootMargin: '1400px 0px' });

    hojasLector().forEach((pagina, i) => {
      const vis = visDe(pagina);
      const fuente = E.fuentes.get(pagina.fuenteId);
      const hoja = document.createElement('div');
      hoja.className = 'hoja';
      hoja.dataset.indice = i;
      hoja.dataset.uid = pagina.uid;
      hoja.dataset.pintada = '0';

      const hueco = document.createElement('div');
      hueco.className = 'hoja-hueco';
      hueco.style.aspectRatio = vis.w + ' / ' + vis.h;
      hoja.appendChild(hueco);

      const num = document.createElement('span');
      num.className = 'hoja-num';
      num.textContent = 'Hoja ' + (i + 1);
      hoja.appendChild(num);

      if (fuente) {
        const org = document.createElement('span');
        org.className = 'hoja-origen';
        org.textContent = fuente.nombreCompleto;
        hoja.appendChild(org);
      }

      // el resaltado va desde ya, antes de dibujar la hoja: así se puede
      // saltar a una coincidencia de una hoja que todavía no se pintó
      const capa = nodoHallazgos(pagina);
      if (capa) hoja.appendChild(capa);

      hoja.addEventListener('click', () => {
        marcarHoja(i);
        // la hoja que se mira queda seleccionada: así lo que se haga desde
        // el panel o la barra de arriba va a ESA hoja. Comparando no, que ahí
        // lo marcado es justamente lo que se está comparando.
        if (!lector.soloMarcadas && !capturando) {
          E.seleccion = new Set([pagina.uid]);
          refrescarSeleccion();
        }
      });
      cont.appendChild(hoja);
      lector.obs.observe(hoja);
    });
    aplicarZoomLector();
    pintarLectorBusqueda();
  }

  function aplicarZoomLector() {
    const v = Number($('#lectorZoom').value) / 100;
    const cont = $('#lectorHojas');
    const cols = Math.max(1, Math.min(4, lector.columnas || 1));
    cont.classList.add('columnas');
    cont.style.setProperty('--lector-cols', cols);
    // el 100 % es «que quepan justo las columnas pedidas»; de ahí para arriba
    // se desplaza a los lados, que es lo que hace falta para leer de cerca
    const hueco = Math.max(240, (cont.clientWidth || window.innerWidth) - 32);
    const ancho = Math.round(((hueco - (cols - 1) * 26) / cols) * v);
    cont.style.setProperty('--hoja-ancho', Math.max(160, ancho) + 'px');
  }

  function marcarHoja(i) {
    const cuantas = hojasLector().length;
    lector.actual = Math.max(0, Math.min(cuantas - 1, i));
    $$('.hoja', $('#lectorHojas')).forEach((h) => {
      h.classList.toggle('actual', Number(h.dataset.indice) === lector.actual);
    });
    const pagina = paginaActualLector();
    const fuente = pagina ? E.fuentes.get(pagina.fuenteId) : null;
    $('#lectorTitulo').textContent = `Hoja ${lector.actual + 1} de ${cuantas}`;
    $('#lectorOrigen').textContent = fuente
      ? `${fuente.nombreCompleto} · página ${pagina.indice + 1}` : '';
  }

  function irAHoja(i, alInstante) {
    marcarHoja(i);
    const hoja = $$('.hoja', $('#lectorHojas'))[lector.actual];
    if (hoja) hoja.scrollIntoView({ behavior: alInstante ? 'instant' : 'smooth', block: 'start' });
  }

  /** Admite la página, su posición, o nada (y entonces la que esté marcada). */
  function abrirLector(donde, opciones) {
    lector.soloMarcadas = !!(opciones && opciones.soloMarcadas);
    const visibles = hojasLector();
    if (!visibles.length) { G.aviso('Primero abre un PDF.', 'error'); return; }
    let indice;
    if (donde && typeof donde === 'object') indice = visibles.indexOf(donde);
    else if (typeof donde === 'number') indice = donde;
    else {
      // Sin decirle cuál, la primera seleccionada. Antes usaba la última que
      // se hubiera mirado, que podía ser de otro rato y de otra hoja.
      const sel = visibles.findIndex((p) => E.seleccion.has(p.uid));
      indice = sel >= 0 ? sel : lector.actual;
    }
    if (!(indice >= 0)) indice = 0;
    lector.abierto = true;
    $('#lector').hidden = false;
    construirLector();
    irAHoja(indice, true);
    pintarSegVista();
  }

  function cerrarLector() {
    if (editando) alternarEdicion(false);
    if (capturando) alternarCaptura(false);
    cerrarTextoCopiado();
    lector.abierto = false;
    lector.soloMarcadas = false;
    lector.columnas = 1;
    $('#lectorColumnas').value = '1';
    $('#lector').hidden = true;
    lector.huella = '';
    if (lector.obs) lector.obs.disconnect();
    $('#lectorHojas').innerHTML = '';
    pintarLectorBusqueda();
    pintarSegVista();
  }

  function refrescarLector(indice) {
    if (!lector.abierto) return;
    if (!hojasLector().length) { cerrarLector(); return; }
    // si ya se había redibujado al pintar el taller, no se hace dos veces
    if (huellaLector() !== lector.huella) construirLector();
    irAHoja(indice == null ? lector.actual : indice, true);
  }

  /** Sube o baja la hoja que se está viendo, y la sigue en la pantalla. */
  function moverHojaLector(delta) {
    const pagina = paginaActualLector();
    if (!pagina) return;
    const visibles = hojasVisibles();
    const idx = visibles.indexOf(pagina);
    const destino = idx + delta;
    if (destino < 0 || destino >= visibles.length) return;
    moverPosiciones([pagina], delta);
    // comparando, la hoja cambia de sitio en el expediente pero sigue siendo
    // la misma de la comparación: el hueco que se mira no cambia
    refrescarLector(lector.soloMarcadas ? lector.actual : destino);
  }

  function accionLector(fn) {
    const pagina = paginaActualLector();
    if (!pagina) return;
    marcar();
    fn(pagina);
    pintar();
    refrescarLector();
  }

  function seguirScrollLector() {
    const cont = $('#lectorHojas');
    let pendiente = false;
    cont.addEventListener('scroll', () => {
      if (pendiente) return;
      pendiente = true;
      requestAnimationFrame(() => {
        pendiente = false;
        const hojas = $$('.hoja', cont);
        const limite = cont.getBoundingClientRect().top + 80;
        let mejor = 0;
        if (lector.columnas > 1) {
          // en rejilla la fila entera empieza a la misma altura: la que cuenta
          // es la PRIMERA que todavía se ve, no la última de esa fila
          mejor = hojas.findIndex((h) => h.getBoundingClientRect().bottom > limite);
          if (mejor < 0) mejor = hojas.length - 1;
        } else {
          for (let i = 0; i < hojas.length; i++) {
            if (hojas[i].getBoundingClientRect().top <= limite) mejor = i; else break;
          }
        }
        if (mejor !== lector.actual) marcarHoja(mejor);
      });
    }, { passive: true });
  }

  /* ---------------- buscar en el expediente ----------------
     En qué hojas aparece una palabra y en qué sitio de cada una, sin salir
     del taller. El texto de cada hoja se lee una sola vez: buscar otra
     palabra, girar o mover hojas ya no vuelve a leer nada. */
  const busqueda = {
    texto: '',            // lo escrito, tal cual
    resultado: null,      // lo que devuelve G.buscarEnHojas
    porUid: new Map(),    // uid -> [{caja, n}] para pintar el resaltado
    actual: -1,           // la coincidencia a la que se saltó por última vez
    leyendo: null,        // {hechas, total} mientras se lee el texto
    turno: 0,             // para descartar una búsqueda que ya quedó vieja
    saltarAlLeer: false,  // se pulsó Enter antes de que terminara de leer
  };
  const MOSTRAR_HALLAZGOS = 200;
  const AYUDA_BUSCAR = 'Busca en el texto de todas las hojas. Da igual si escribes con tildes o mayúsculas.';

  const hayBusqueda = () => !!G.normalizarParaBuscar(busqueda.texto);
  const hallazgos = () => (busqueda.resultado ? busqueda.resultado.hallazgos : []);
  const hojasConHallazgos = () => (busqueda.resultado ? busqueda.resultado.porHoja : new Map());

  /** Recalcula con lo ya leído. Es barato: se hace en cada pintada. */
  function recalcularBusqueda() {
    busqueda.porUid = new Map();
    if (!hayBusqueda()) { busqueda.resultado = null; busqueda.actual = -1; return; }
    busqueda.resultado = G.buscarEnHojas(E.paginas, busqueda.texto);
    hallazgos().forEach((h, n) => {
      if (!busqueda.porUid.has(h.pagina.uid)) busqueda.porUid.set(h.pagina.uid, []);
      const lista = busqueda.porUid.get(h.pagina.uid);
      h.cajas.forEach((caja) => lista.push({ caja, n }));
    });
    if (busqueda.actual >= hallazgos().length) busqueda.actual = hallazgos().length - 1;
  }

  /** El resaltado de una hoja, girado como se ve la hoja. null si no hay nada. */
  function nodoHallazgos(pagina) {
    const lista = busqueda.porUid.get(pagina.uid);
    if (!lista || !lista.length) return null;
    const capa = document.createElement('div');
    capa.className = 'pag-hallazgos';
    // la hoja enderezada se dibuja girada esos grados: la palabra también
    if (pagina.enderezo) capa.style.transform = `rotate(${pagina.enderezo}deg)`;
    lista.forEach(({ caja, n }) => {
      const c = G.girarCaja(caja, pagina.giro);
      const m = document.createElement('mark');
      m.className = 'hallazgo' + (n === busqueda.actual ? ' actual' : '');
      m.dataset.n = n;
      m.style.left = c.x0 * 100 + '%';
      m.style.top = c.y0 * 100 + '%';
      m.style.width = (c.x1 - c.x0) * 100 + '%';
      m.style.height = (c.y1 - c.y0) * 100 + '%';
      capa.appendChild(m);
    });
    return capa;
  }

  /** Cuántas veces sale en un paquete, para enseñarlo en su tarjeta. */
  function nodoHallazgosPaquete(paginas) {
    const porHoja = hojasConHallazgos();
    const veces = paginas.reduce((n, p) => n + (porHoja.get(p.uid) || 0), 0);
    if (!veces) return null;
    const el = document.createElement('span');
    el.className = 'paquete-hallazgos';
    el.innerHTML = icono('lupa');
    el.append(' ' + veces);
    el.title = veces === 1 ? 'Aparece 1 vez en este paquete' : `Aparece ${veces} veces en este paquete`;
    return el;
  }

  /**
   * Pone o quita el resaltado en lo que ya está pintado, sin rehacer la
   * rejilla: rehacerla en cada letra que se escribe hacía parpadear todas
   * las miniaturas.
   */
  function ponerCapasHallazgos() {
    const porUid = new Map(E.paginas.map((p) => [p.uid, p]));
    const porHoja = hojasConHallazgos();
    const rejilla = $('#rejilla');
    rejilla.classList.toggle('con-hallazgos', porHoja.size > 0);
    $$('.pag', rejilla).forEach((el) => {
      const marco = el.querySelector('.pag-marco');
      if (!marco) return;
      if (el.classList.contains('paquete')) {
        const previo = marco.querySelector('.paquete-hallazgos');
        if (previo) previo.remove();
        const g = paquetesEnOrden().find((x) => x.paquete.id === el.dataset.paquete);
        const nodo = g ? nodoHallazgosPaquete(g.paginas) : null;
        if (nodo) marco.appendChild(nodo);
        el.classList.toggle('hallada', !!nodo);
        return;
      }
      const pagina = porUid.get(el.dataset.uid);
      const previo = marco.querySelector('.pag-hallazgos');
      if (previo) previo.remove();
      const capa = pagina ? nodoHallazgos(pagina) : null;
      if (capa) (marco.querySelector('.pag-sellos') || marco.querySelector('.mini')).after(capa);
      el.classList.toggle('hallada', !!capa);
    });
    $$('.hoja', $('#lectorHojas')).forEach((hoja) => {
      const previo = hoja.querySelector('.pag-hallazgos');
      if (previo) previo.remove();
      const pagina = porUid.get(hoja.dataset.uid);
      const capa = pagina ? nodoHallazgos(pagina) : null;
      if (capa) hoja.appendChild(capa);
    });
  }

  function marcarHallazgoActual() {
    $$('.hallazgo').forEach((m) => m.classList.toggle('actual', Number(m.dataset.n) === busqueda.actual));
    $$('.hallazgo-fila').forEach((b) => b.classList.toggle('actual', Number(b.dataset.n) === busqueda.actual));
  }

  const listaHojas = (nums) => nums.length === 1 ? 'la ' + nums[0]
    : 'las ' + nums.slice(0, -1).join(', ') + ' y ' + nums[nums.length - 1];

  function textoEstadoBusqueda() {
    if (busqueda.leyendo && (hayBusqueda() || document.activeElement === $('#buscarTexto'))) {
      const { hechas, total } = busqueda.leyendo;
      return `Leyendo el texto de las hojas… ${hechas} de ${total}`;
    }
    if (!hayBusqueda()) return AYUDA_BUSCAR;
    if (!E.paginas.length) return 'Primero abre un PDF.';
    const r = busqueda.resultado;
    if (!r) return 'Buscando…';
    const buscado = busqueda.texto.trim();
    let t;
    if (!r.total) {
      t = `«${buscado}» no aparece en ninguna hoja.`;
    } else {
      const hojas = r.porHoja.size;
      t = (r.total === 1 ? 'Aparece 1 vez' : `Aparece ${r.total} veces`)
        + (hojas === 1 ? ' en 1 hoja.' : ` en ${hojas} hojas.`);
      if (busqueda.actual >= 0) t = `${busqueda.actual + 1} de ${r.hallazgos.length} · ` + t;
    }
    const escaneadas = r.sinTexto.length;
    if (escaneadas) {
      if (escaneadas === E.paginas.length) {
        t += ' Todas las hojas son escaneadas: son fotos del papel y no llevan texto en el que buscar.';
      } else {
        const pos = new Map(E.paginas.map((p, i) => [p.uid, i + 1]));
        const nums = r.sinTexto.map((p) => pos.get(p.uid)).sort((a, b) => a - b);
        t += escaneadas <= 6
          ? ` ${escaneadas === 1 ? 'La hoja' : 'Las hojas'} ${listaHojas(nums).replace(/^la |^las /, '')} ${escaneadas === 1 ? 'es escaneada' : 'son escaneadas'}: ahí no se puede buscar todavía.`
          : ` ${escaneadas} hojas son escaneadas: ahí no se puede buscar todavía.`;
      }
    }
    return t;
  }

  function pintarListaHallazgos() {
    const ol = $('#listaHallazgos');
    ol.innerHTML = '';
    const hs = hallazgos();
    if (!hs.length) return;
    const pos = new Map(E.paginas.map((p, i) => [p.uid, i + 1]));
    hs.slice(0, MOSTRAR_HALLAZGOS).forEach((h, n) => {
      const li = document.createElement('li');
      li.className = 'hallazgo-li';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'hallazgo-fila' + (n === busqueda.actual ? ' actual' : '');
      b.dataset.n = n;
      const cab = document.createElement('span');
      cab.className = 'hallazgo-hoja';
      const f = E.fuentes.get(h.pagina.fuenteId);
      const num = document.createElement('strong');
      num.textContent = 'Hoja ' + pos.get(h.pagina.uid);
      cab.appendChild(num);
      if (f) cab.append(' · ' + f.nombre);
      const txt = document.createElement('span');
      txt.className = 'hallazgo-texto';
      const m = document.createElement('mark');
      m.textContent = h.dentro;
      txt.append(h.antes, m, h.despues);
      b.append(cab, txt);
      b.addEventListener('click', () => irAHallazgo(n));
      const ver = document.createElement('button');
      ver.type = 'button';
      ver.className = 'btn btn-mini hallazgo-ver';
      ver.innerHTML = icono('lupa');
      ver.title = 'Ver esta hoja en grande';
      ver.setAttribute('aria-label', 'Ver la hoja ' + pos.get(h.pagina.uid) + ' en grande');
      ver.addEventListener('click', () => {
        busqueda.actual = n;
        abrirLector(h.pagina);
        centrarHallazgoEnLector();
      });
      li.append(b, ver);
      ol.appendChild(li);
    });
    if (hs.length > MOSTRAR_HALLAZGOS) {
      const li = document.createElement('li');
      li.className = 'nota hallazgos-mas';
      li.textContent = `Y ${hs.length - MOSTRAR_HALLAZGOS} más: sigue con ↓, o escribe algo más preciso.`;
      ol.appendChild(li);
    }
  }

  function pintarLectorBusqueda() {
    const caja = $('#lectorBusqueda');
    const hs = hallazgos();
    caja.hidden = !(lector.abierto && hs.length);
    if (caja.hidden) return;
    $('#lectorBuscarCuenta').textContent = `«${busqueda.texto.trim()}» · `
      + (busqueda.actual >= 0 ? `${busqueda.actual + 1} de ${hs.length}` : `${hs.length}`);
  }

  function pintarPanelBusqueda() {
    $('#buscarEstado').textContent = textoEstadoBusqueda();
    const hs = hallazgos();
    const porHoja = hojasConHallazgos();
    $('#buscarAnterior').disabled = !hs.length;
    $('#buscarSiguiente').disabled = !hs.length;
    const marcarBtn = $('#buscarMarcar');
    marcarBtn.hidden = !porHoja.size;
    marcarBtn.textContent = porHoja.size === 1 ? 'Marcar esta hoja' : `Marcar estas ${porHoja.size} hojas`;
    pintarListaHallazgos();
    pintarMarcaRiel('#marcaBuscar', porHoja.size);
    const chip = $('#chipBusqueda');
    chip.hidden = !hayBusqueda();
    if (!chip.hidden) {
      $('#chipBusquedaTexto').textContent = `«${busqueda.texto.trim()}» · `
        + (busqueda.leyendo || !busqueda.resultado ? 'buscando…'
          : porHoja.size === 1 ? 'en 1 hoja' : porHoja.size ? `en ${porHoja.size} hojas` : 'en ninguna');
    }
    pintarLectorBusqueda();
    pintarEscaneadas();
  }

  /** Lee el texto de las hojas que falten, una sola lectura a la vez. */
  let lecturaBusqueda = null;
  function leerTextoQueFalta() {
    if (lecturaBusqueda) return lecturaBusqueda;
    if (G.buscadorListo(E.paginas)) return Promise.resolve();
    lecturaBusqueda = (async () => {
      try {
        // mientras se lee pueden entrar hojas nuevas: se sigue hasta tenerlas todas
        while (!G.buscadorListo(E.paginas)) {
          await G.prepararBusqueda(E.paginas, (hechas, total) => {
            busqueda.leyendo = { hechas, total };
            $('#buscarEstado').textContent = textoEstadoBusqueda();
          });
        }
      } finally {
        busqueda.leyendo = null;
        lecturaBusqueda = null;
        pintarEscaneadas();
      }
    })();
    return lecturaBusqueda;
  }

  async function lanzarBusqueda() {
    busqueda.texto = $('#buscarTexto').value;
    busqueda.actual = -1;
    const turno = ++busqueda.turno;
    if (hayBusqueda() && !G.buscadorListo(E.paginas)) {
      // lo que ya está leído se enseña ya; el resto llega al terminar
      recalcularBusqueda();
      ponerCapasHallazgos();
      pintarPanelBusqueda();
      await leerTextoQueFalta();
      if (turno !== busqueda.turno) return;
    }
    recalcularBusqueda();
    ponerCapasHallazgos();
    pintarPanelBusqueda();
    if (busqueda.saltarAlLeer) { busqueda.saltarAlLeer = false; irAHallazgo(0); }
  }

  /** Después de pintar(): si entraron hojas nuevas, leerlas y volver a buscar. */
  function seguirBusquedaTrasPintar() {
    pintarPanelBusqueda();
    if (!hayBusqueda() || G.buscadorListo(E.paginas)) return;
    const turno = busqueda.turno;
    leerTextoQueFalta().then(() => {
      if (turno !== busqueda.turno) return;
      recalcularBusqueda();
      ponerCapasHallazgos();
      pintarPanelBusqueda();
    });
  }

  function limpiarBusqueda() {
    $('#buscarTexto').value = '';
    busqueda.texto = '';
    busqueda.turno++;
    busqueda.saltarAlLeer = false;
    recalcularBusqueda();
    ponerCapasHallazgos();
    pintarPanelBusqueda();
  }

  /**
   * En el lector, con la hoja ya arriba (irAHoja), trae la coincidencia a la
   * vista si quedó fuera. Solo se baja, nunca se sube: centrarla subiendo
   * dejaba a la vista el final de la hoja anterior, el lector la tomaba por
   * la actual, y «Texto» o «Girar» habrían caído en la hoja equivocada.
   */
  function centrarHallazgoEnLector() {
    const cont = $('#lectorHojas');
    const m = $(`#lectorHojas .hallazgo[data-n="${busqueda.actual}"]`);
    if (m) {
      const c = cont.getBoundingClientRect();
      const r = m.getBoundingClientRect();
      const abajo = r.bottom > c.bottom - 40;
      const deLado = r.left < c.left || r.right > c.right;
      if (abajo || deLado) {
        cont.scrollBy({
          top: abajo ? Math.max(0, r.top + r.height / 2 - (c.top + c.height / 2)) : 0,
          left: deLado ? r.left + r.width / 2 - (c.left + c.width / 2) : 0,
          behavior: 'instant',
        });
      }
    }
    marcarHallazgoActual();
    pintarLectorBusqueda();
  }

  /**
   * Salta a una coincidencia. Si la hoja no está a la vista —porque se ven
   * los paquetes cerrados, o otro paquete— se pasa a ver todas las hojas:
   * abrir el paquete obligaría a soltar lo que esté marcado.
   */
  function irAHallazgo(n) {
    const hs = hallazgos();
    if (!hs.length) return;
    busqueda.actual = ((n % hs.length) + hs.length) % hs.length;   // da la vuelta
    const h = hs[busqueda.actual];

    if (lector.abierto) {
      const i = hojasLector().indexOf(h.pagina);
      if (i >= 0) { irAHoja(i, true); centrarHallazgoEnLector(); }
      return;
    }

    const aLaVista = !(vista === 'paquetes' && !paqueteAbierto) && hojasVisibles().includes(h.pagina);
    if (!aLaVista) { vista = 'hojas'; paqueteAbierto = null; pintar(); }
    marcarHallazgoActual();
    $('#buscarEstado').textContent = textoEstadoBusqueda();
    const el = $(`#rejilla .pag[data-uid="${h.pagina.uid}"]`);
    if (el) {
      const marca = el.querySelector(`.hallazgo[data-n="${busqueda.actual}"]`);
      (marca || el).scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      el.classList.remove('destello');
      void el.offsetWidth;
      el.classList.add('destello');
    }
    const fila = $(`#listaHallazgos .hallazgo-fila[data-n="${busqueda.actual}"]`);
    if (fila) fila.scrollIntoView({ block: 'nearest' });
  }

  /** En el lector con «solo marcadas», salta solo entre las que se ven. */
  function saltarHallazgoLector(delta) {
    const hs = hallazgos();
    if (!hs.length) return;
    const enLector = new Set(hojasLector().map((p) => p.uid));
    // sin ninguna elegida, «siguiente» es la primera y «anterior» la última
    const base = busqueda.actual >= 0 ? busqueda.actual : (delta > 0 ? -1 : 0);
    for (let k = 1; k <= hs.length; k++) {
      const n = ((base + delta * k) % hs.length + hs.length) % hs.length;
      if (enLector.has(hs[n].pagina.uid)) { irAHallazgo(n); return; }
    }
  }

  function abrirBuscador() {
    // el lector se queda abierto: la búsqueda salta dentro de él
    irASeccion('buscar');
    const campo = $('#buscarTexto');
    campo.focus();
    campo.select();
    leerTextoQueFalta();
  }

  function conectarBuscador() {
    const campo = $('#buscarTexto');
    let reloj = null;
    campo.addEventListener('input', () => {
      clearTimeout(reloj);
      reloj = setTimeout(lanzarBusqueda, 220);
    });
    // se empieza a leer en cuanto se va a buscar, no al escribir la primera letra
    campo.addEventListener('focus', () => {
      if (!E.paginas.length || G.buscadorListo(E.paginas)) return;
      leerTextoQueFalta().then(() => { $('#buscarEstado').textContent = textoEstadoBusqueda(); });
      $('#buscarEstado').textContent = textoEstadoBusqueda();
    });
    campo.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (campo.value) { ev.preventDefault(); ev.stopPropagation(); limpiarBusqueda(); }
        return;
      }
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      // lo último escrito puede no haberse buscado aún
      if (campo.value !== busqueda.texto || busqueda.leyendo) {
        clearTimeout(reloj);
        busqueda.saltarAlLeer = true;
        if (campo.value !== busqueda.texto) lanzarBusqueda();
        return;
      }
      if (ev.shiftKey) irAHallazgo(busqueda.actual < 0 ? -1 : busqueda.actual - 1);
      else irAHallazgo(busqueda.actual + 1);
    });
    $('#buscarSiguiente').addEventListener('click', () => irAHallazgo(busqueda.actual + 1));
    $('#buscarAnterior').addEventListener('click', () => irAHallazgo(busqueda.actual < 0 ? -1 : busqueda.actual - 1));
    $('#chipBusqueda').addEventListener('click', limpiarBusqueda);
    $('#lectorBuscarSiguiente').addEventListener('click', () => saltarHallazgoLector(1));
    $('#lectorBuscarAnterior').addEventListener('click', () => saltarHallazgoLector(-1));
    $('#btnHacerBuscables').addEventListener('click', hacerBuscables);
    $('#buscarMarcar').addEventListener('click', () => {
      const uids = new Set(hojasConHallazgos().keys());
      if (!uids.size) return;
      // marcadas se tienen que ver: lo que se haga con ellas no puede caer
      // sobre hojas escondidas en un paquete cerrado
      vista = 'hojas';
      paqueteAbierto = null;
      E.seleccion = uids;
      pintar();
      G.aviso(uids.size === 1
        ? 'Hoja marcada. Ahora puedes bajarla, moverla o sacarla a un PDF aparte.'
        : `${uids.size} hojas marcadas. Ahora puedes bajarlas, moverlas o sacarlas a un PDF aparte.`);
    });
  }

  /* ---------------- revisar: hojas en blanco, de lado o torcidas ----------------
     «Revisar» mira cada hoja (revisar.js) y deja apuntado qué le pasa. Lo
     que se enseña se calcula siempre sobre cómo están ahora las hojas: si
     una se endereza, se gira a mano o se borra, su aviso desaparece solo, y
     con Ctrl+Z vuelve. Nada se toca hasta pulsar «Borrarlas» o
     «Enderezarlas», y solo lo que siga con la casilla puesta. */
  const revision = {
    hechas: new Map(),   // uid -> { r, giro, enderezo } · la hoja tal como se miró
    fuera: new Set(),    // 'b:uid' o 'g:uid' · lo que se quitó de la lista a mano
    corriendo: null,     // { cancelada } mientras revisa
    revisadas: 0,        // cuántas se miraron la última vez
  };

  /** Lo que queda por hacer, con las hojas como están ahora. */
  function avisosRevision() {
    const blancas = [], giradas = [];
    E.paginas.forEach((p, i) => {
      const h = revision.hechas.get(p.uid);
      if (!h) return;
      if (h.r.blanca) { blancas.push({ p, num: i + 1 }); return; }
      // si la hoja se giró o se enderezó después de mirarla, ya no vale
      if (G.norm(p.giro) !== h.giro || (p.enderezo || 0) !== h.enderezo) return;
      if (h.r.giro || h.r.torcida || h.r.deLadoSinSentido) giradas.push({ p, num: i + 1, r: h.r });
    });
    return { blancas, giradas };
  }

  function textoGirada(r) {
    const partes = [];
    if (r.deLadoSinSentido) partes.push('de lado: gírala a mano');
    else if (r.giro === 180) partes.push('de cabeza');
    else if (r.giro) partes.push('de lado');
    if (r.torcida) partes.push(`torcida ${String(Math.abs(r.torcida)).replace('.', ',')}°`);
    return partes.join(' y ');
  }

  /** La etiqueta de la miniatura. */
  function nodoRevision(pagina) {
    const h = revision.hechas.get(pagina.uid);
    if (!h) return null;
    let texto = '', clase = '';
    if (h.r.blanca) { texto = 'En blanco'; clase = ' blanca'; }
    else if (G.norm(pagina.giro) === h.giro && (pagina.enderezo || 0) === h.enderezo
             && (h.r.giro || h.r.torcida || h.r.deLadoSinSentido)) {
      texto = textoGirada(h.r);
      texto = texto.charAt(0).toUpperCase() + texto.slice(1);
    }
    if (!texto) return null;
    const el = document.createElement('span');
    el.className = 'pag-revision' + clase;
    el.textContent = texto;
    return el;
  }

  const activosEn = (lista, letra) => lista.filter((x) => !revision.fuera.has(letra + ':' + x.p.uid));

  function filaRevision(item, letra, texto, conCasilla) {
    const li = document.createElement('li');
    li.className = 'revisar-li';
    const fila = document.createElement('label');
    const clave = letra + ':' + item.p.uid;
    fila.className = 'revisar-fila' + (revision.fuera.has(clave) ? ' fuera' : '') + (conCasilla ? '' : ' solo-aviso');
    if (conCasilla) {
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = !revision.fuera.has(clave);
      c.title = 'Quítale la marca si esta hoja está bien';
      c.addEventListener('change', () => {
        if (c.checked) revision.fuera.delete(clave); else revision.fuera.add(clave);
        pintarRevision();
      });
      fila.appendChild(c);
    }
    const sp = document.createElement('span');
    const num = document.createElement('strong');
    num.textContent = 'Hoja ' + item.num;
    sp.append(num, ' · ' + texto);
    fila.appendChild(sp);
    const ver = document.createElement('button');
    ver.type = 'button';
    ver.className = 'btn btn-mini';
    ver.innerHTML = icono('lupa');
    ver.title = 'Ver esta hoja en grande';
    ver.setAttribute('aria-label', 'Ver la hoja ' + item.num + ' en grande');
    ver.addEventListener('click', () => abrirLector(item.p));
    li.append(fila, ver);
    return li;
  }

  function pintarRevision() {
    const { blancas, giradas } = avisosRevision();
    const boton = $('#btnRevisar');
    const estado = $('#revisarEstado');
    if (revision.corriendo) {
      boton.textContent = 'Detener';
    } else {
      const faltan = E.paginas.filter((p) => !revision.hechas.has(p.uid)).length;
      boton.textContent = !revision.hechas.size || faltan === E.paginas.length
        ? 'Revisar las hojas'
        : faltan ? `Revisar también las ${faltan} nuevas` : 'Volver a revisar';
      boton.disabled = !E.paginas.length;
      if (!revision.hechas.size) estado.textContent = '';
      else if (!blancas.length && !giradas.length) {
        estado.textContent = 'Todo en orden: ninguna hoja en blanco, de lado ni torcida.';
      } else estado.textContent = '';
    }

    const grupo = (id, lista, letra, titulo, texto, botones) => {
      $(id).hidden = !lista.length;
      $(id + 'Titulo').textContent = titulo;
      const ul = $(id + 'Lista');
      ul.innerHTML = '';
      lista.forEach((x) => ul.appendChild(filaRevision(x, letra, texto(x), !x.r || !x.r.deLadoSinSentido)));
      const n = activosEn(lista, letra).filter((x) => !x.r || !x.r.deLadoSinSentido).length;
      botones(n);
    };
    grupo('#revisarBlancas', blancas, 'b',
      blancas.length === 1 ? '1 hoja en blanco' : `${blancas.length} hojas en blanco`,
      () => 'en blanco', (n) => {
        $('#revisarBlancasBorrar').disabled = $('#revisarBlancasMarcar').disabled = !n;
        $('#revisarBlancasBorrar').textContent = n === 1 ? 'Borrar 1 hoja' : `Borrar ${n} hojas`;
      });
    grupo('#revisarGiradas', giradas, 'g',
      giradas.length === 1 ? '1 hoja por enderezar' : `${giradas.length} hojas por enderezar`,
      (x) => textoGirada(x.r), (n) => {
        $('#revisarGiradasEnderezar').disabled = $('#revisarGiradasMarcar').disabled = !n;
        $('#revisarGiradasEnderezar').textContent = n === 1 ? 'Enderezar 1 hoja' : `Enderezar ${n} hojas`;
      });
    pintarMarcaRiel('#marcaRevisar', blancas.length + giradas.length);
  }

  /* ---------------- ubicar los Formatos 1 y 5 ----------------
     Lee el título de cada hoja, deja marcadas las que son Formato 1 o Formato 5 y dice,
     paquete por paquete, cuáles encontró y cuáles faltan.                              */
  const ubicacion = { corriendo: null };

  function nombreDePaqueteDe(p) {
    const paq = p.paqueteId && E.paquetes.get(p.paqueteId);
    const f = E.fuentes.get(p.fuenteId);
    return (paq && paq.nombre) || (f && f.nombre) || 'Sin nombre';
  }

  async function ubicarFormatos() {
    const boton = $('#btnUbicarFormatos');
    if (ubicacion.corriendo) { ubicacion.corriendo.cancelada = true; return; }
    if (!E.paginas.length) { G.aviso('Primero abre el expediente.', 'error'); return; }
    const tarea = (ubicacion.corriendo = { cancelada: false });
    G.ocupado(true);   // que siga aunque la pestaña quede detrás de otra ventana
    const dueno = tableroActivo;     // se puede cambiar de tablero mientras lee
    const lista = E.paginas.slice();
    const continuaciones = new Set();
    const estado = $('#formatosEstado'), barra = $('#formatosBarra');
    $('#formatosProgreso').hidden = false;
    $('#formatosResultado').hidden = true;
    boton.textContent = 'Detener';
    const hallados = new Map();      // uid → 1 o 5
    const cabeceras = new Map();     // uid → renglones de arriba, para ver qué hoja sigue al Formato 5
    let falladas = 0, hechas = 0, rota = false;
    // Varias hojas a la vez: las que traen texto salen al instante y los escaneos se
    // reparten entre los lectores que haya (uno por núcleo libre).
    const aLaVez = (G.lectoresOcr ? G.lectoresOcr() : 1) + 1;
    let siguiente = 0;
    const lector = async () => {
      while (!tarea.cancelada && !rota) {
        const i = siguiente++;
        if (i >= lista.length) return;
        const p = lista[i];
        try {
          // una hoja que no sale en dos minutos se da por no leída y se sigue con las demás
          const cab = await (G.conTopeOcr ? G.conTopeOcr(G.leerCabecera(p), 120000, 'la hoja') : G.leerCabecera(p));
          cabeceras.set(p.uid, cab.lineas);
          const f = G.ofertas.formatoDe(cab.lineas);
          if (f === 1 || f === 5 || f === 'cot') hallados.set(p.uid, f);
        } catch (e) {
          console.error(e);
          falladas++;
          if (/lector de texto|antiguo/.test(e.message)) { G.aviso(e.message, 'error'); rota = true; }
        }
        hechas++;
        estado.textContent = `Leyendo los títulos: ${hechas} de ${lista.length} hojas…`;
        barra.style.width = Math.round((hechas / lista.length) * 100) + '%';
      }
    };
    // mientras arranca el lector de escaneos (unos segundos la primera vez), se dice
    const bajaEstado = G.alEstadoOcr ? G.alEstadoOcr((t) => {
      estado.textContent = t || `Leyendo los títulos: ${hechas} de ${lista.length} hojas…`;
    }) : null;
    try {
      estado.textContent = `Leyendo los títulos: 0 de ${lista.length} hojas…`;
      await Promise.all(Array.from({ length: aLaVez }, lector));
      // la tabla de precios que sigue en la hoja de al lado también es del Formato 5
      lista.forEach((p, i) => {
        if (hallados.get(p.uid) !== 5) return;
        const grupo = (q) => q.paqueteId || q.fuenteId;
        for (let j = i + 1; j < lista.length && j <= i + 3; j++) {
          const q = lista[j];
          if (grupo(q) !== grupo(p) || hallados.has(q.uid)) break;
          if (!G.ofertas.pareceContinuacion(cabeceras.get(q.uid) || [])) break;
          hallados.set(q.uid, 5);
          continuaciones.add(q.uid);
        }
      });
    } finally {
      if (bajaEstado) bajaEstado();
      ubicacion.corriendo = null;
      G.ocupado(false);
      boton.textContent = 'Ubicar y marcar los Formatos 1 y 5';
      $('#formatosProgreso').hidden = true;
    }
    if (tarea.cancelada) { estado.textContent = 'Detenido. No se marcó nada.'; return; }
    const nota = falladas ? `${falladas} hoja(s) no se pudieron leer.` : '';
    // Si mientras leía se pasó a otro tablero, lo hallado es del que lo pidió:
    // antes se marcaba (o se decía «no encontré nada») sobre el que se estaba viendo.
    if (dueno !== tableroActivo) {
      estado.textContent = '';
      if (!tableros.includes(dueno)) return;
      G.aviso(`Ya están ubicados los Formatos 1 y 5 del tablero ${numeroDe(dueno)} («${nombreCorto(nombreTablero(dueno), 30)}»).`, 'ok', {
        texto: 'Verlos',
        fn: () => {
          if (dueno !== tableroActivo && !activarTablero(dueno.id)) return;
          $('#formatosEstado').textContent = nota;
          mostrarFormatos(lista, hallados, continuaciones);
          irASeccion('revisar');
        },
      });
      return;
    }
    estado.textContent = nota;
    mostrarFormatos(lista, hallados, continuaciones);
  }

  /** Marca las hojas halladas y cuenta, paquete por paquete, lo que hay y lo que falta. */
  function mostrarFormatos(lista, hallados, continuaciones) {
    const caja = $('#formatosResultado');
    const vivas = lista.filter((p) => E.paginas.includes(p) && hallados.has(p.uid));
    // las cabeceras de cada documento dicen qué se encontró en él
    lista.forEach((p) => formatosHallados.delete(p.uid));
    vivas.forEach((p) => formatosHallados.set(p.uid, hallados.get(p.uid)));
    caja.hidden = false;
    if (!vivas.length) {
      caja.replaceChildren(Object.assign(document.createElement('p'), {
        className: 'formatos-resumen vacio-resumen',
        textContent: 'No encontré ningún Formato 1 ni Formato 5. Si las hojas están torcidas o muy borrosas, marca a mano las que quieras evaluar.',
      }));
      return;
    }
    // las marcadas pasan a ser exactamente estas, y se ven en la vista de hojas
    E.seleccion = new Set(vivas.map((p) => p.uid));
    if (paqueteAbierto) cerrarPaquete();
    vista = 'hojas';
    pintar();
    const n1 = vivas.filter((p) => hallados.get(p.uid) === 1).length;
    const n5 = vivas.filter((p) => hallados.get(p.uid) === 5).length;
    const nc = vivas.filter((p) => hallados.get(p.uid) === 'cot').length;

    // por paquete (o por archivo, si no hay paquete), en el orden del expediente
    const grupos = new Map();
    vivas.forEach((p) => {
      const k = p.paqueteId || p.fuenteId;
      if (!grupos.has(k)) grupos.set(k, { nombre: nombreDePaqueteDe(p), f1: [], f5: [], cot: [] });
      const f = hallados.get(p.uid);
      grupos.get(k)[f === 1 ? 'f1' : f === 5 ? 'f5' : 'cot'].push(p);
    });
    const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
    const resumen = el('p', 'formatos-resumen', `Se marcaron ${vivas.length} hojas: ${n1} del Formato 1, ${n5} del Formato 5`
      + (nc ? ` y ${nc} de cotización del postor` : '') + `, de ${grupos.size} ${grupos.size === 1 ? 'paquete' : 'paquetes'}.`);
    const filas = [...grupos.values()].map((g) => {
      const fila = el('div', 'formatos-fila');
      fila.append(el('div', 'formatos-nombre', g.nombre));
      const chips = el('div', 'formatos-chips');
      [['Formato 1', g.f1], ['Formato 5', g.f5], ['Cotización', g.cot]].forEach(([t, ps]) => {
        // la hoja de cotización es un extra: si no la hay, no falta nada
        if (!ps.length && t === 'Cotización') return;
        if (!ps.length) { chips.append(Object.assign(el('span', 'formatos-chip falta', 'sin ' + t + ' aquí'), { title: 'No hay ' + t + ' en este paquete (puede estar en otro)' })); return; }
        ps.forEach((p) => {
          const sigue = continuaciones && continuaciones.has(p.uid);
          const b = el('button', 'formatos-chip', `${t}${sigue ? ' (sigue)' : ''} · p. ${E.paginas.indexOf(p) + 1}`);
          b.type = 'button';
          b.title = 'Ver esta hoja en grande';
          b.addEventListener('click', () => abrirLector(p));
          chips.append(b);
        });
      });
      fila.append(chips);
      return fila;
    });
    // lo que se hace con ellas: mirarlas una al lado de otra, o llevárselas aparte
    const acciones = el('div', 'formatos-acciones');
    const ver = el('button', 'btn btn-primario', vivas.length > 1 ? 'Verlas una al lado de otra' : 'Verla en grande');
    ver.type = 'button';
    ver.addEventListener('click', () => (vivas.length > 1 ? $('#btnComparar').click() : abrirLector(vivas[0])));
    const sacar = el('button', 'btn btn-secundario', 'Sacarlas a un PDF');
    sacar.type = 'button';
    sacar.title = 'Baja las hojas marcadas en un solo PDF, a Descargas';
    sacar.addEventListener('click', () => $('#btnDescargarSel').click());
    acciones.append(ver, sacar);
    caja.replaceChildren(resumen, ...filas, acciones);
    G.aviso(`Marqué ${vivas.length} hojas (Formatos 1 y 5${nc ? ' y cotizaciones' : ''}).`, 'ok');
  }

  async function revisarHojas() {
    if (revision.corriendo) { revision.corriendo.cancelada = true; return; }
    if (!E.paginas.length) return;
    const tarea = (revision.corriendo = { cancelada: false });
    G.ocupado(true);   // que siga aunque la pestaña quede detrás de otra ventana
    const estado = $('#revisarEstado');
    pintarRevision();
    const lista = E.paginas.slice();
    const t0 = performance.now();
    // Varias a la vez: mientras se hacen las cuentas de una hoja, las siguientes
    // se van dibujando en los hilos aparte del lector (una copia del PDF cada uno).
    // El resultado de cada hoja es el mismo; solo se espera menos.
    const enCurso = new Map();
    const lanzar = (j) => {
      if (j >= lista.length || enCurso.has(j) || !E.paginas.includes(lista[j])) return;
      const q = lista[j];
      const foto = { giro: G.norm(q.giro), enderezo: q.enderezo || 0 };
      enCurso.set(j, G.revisarHoja(q).then((r) => ({ r, foto }), (e) => ({ e, foto })));
    };
    try {
      for (let i = 0; i < lista.length && !tarea.cancelada; i++) {
        const p = lista[i];
        const adelante = (G.copiasParaLeer ? G.copiasParaLeer() : 1) + 1;
        for (let j = i; j <= i + adelante; j++) lanzar(j);
        if (!enCurso.has(i)) continue;
        estado.textContent = `Revisando hoja ${i + 1} de ${lista.length}…`;
        const hecho = await enCurso.get(i);
        enCurso.delete(i);
        const foto = hecho.foto;
        if (hecho.e) { console.error(hecho.e); continue; }
        const r = hecho.r;
        revision.hechas.set(p.uid, Object.assign({ r }, foto));
        // una hoja revisada otra vez vuelve a salir aunque antes se quitara a mano
        revision.fuera.delete('b:' + p.uid);
        revision.fuera.delete('g:' + p.uid);
      }
    } finally {
      revision.corriendo = null;
      G.ocupado(false);
    }
    pintar();
    if (tarea.cancelada) {
      estado.textContent = 'Revisión detenida. Lo que se alcanzó a revisar está abajo.';
      return;
    }
    const { blancas, giradas } = avisosRevision();
    if (blancas.length || giradas.length) {
      const partes = [];
      if (blancas.length) partes.push(blancas.length === 1 ? '1 en blanco' : `${blancas.length} en blanco`);
      if (giradas.length) partes.push(giradas.length === 1 ? '1 por enderezar' : `${giradas.length} por enderezar`);
      estado.textContent = `Revisadas ${lista.length} hojas en ${Math.max(1, Math.round((performance.now() - t0) / 1000))} s: `
        + partes.join(' y ') + '. Quita la marca a las que estén bien.';
    }
  }

  function marcarLasDeRevision(lista) {
    if (!lista.length) return;
    vista = 'hojas';
    paqueteAbierto = null;
    E.seleccion = new Set(lista.map((x) => x.p.uid));
    pintar();
    G.aviso(lista.length === 1 ? 'Hoja marcada.' : `${lista.length} hojas marcadas.`, 'ok');
  }

  function borrarBlancas() {
    const lista = activosEn(avisosRevision().blancas, 'b');
    if (!lista.length) return;
    marcar();
    eliminar(lista.map((x) => x.p));
    G.aviso((lista.length === 1 ? 'Se borró 1 hoja en blanco.' : `Se borraron ${lista.length} hojas en blanco.`)
      + ' Ctrl+Z la(s) devuelve.', 'ok');
  }

  function enderezarGiradas() {
    const lista = activosEn(avisosRevision().giradas, 'g').filter((x) => !x.r.deLadoSinSentido);
    if (!lista.length) return;
    marcar();
    lista.forEach(({ p, r }) => {
      p.giro = G.norm(p.giro + r.giro);
      const e = Math.round(((p.enderezo || 0) + r.torcida) * 100) / 100;
      if (Math.abs(e) < 0.05) delete p.enderezo; else p.enderezo = e;
    });
    pintar();
    G.aviso((lista.length === 1 ? '1 hoja enderezada.' : `${lista.length} hojas enderezadas.`)
      + ' Ctrl+Z lo deshace.', 'ok');
  }

  function conectarRevisar() {
    $('#btnRevisar').addEventListener('click', revisarHojas);
    $('#btnUbicarFormatos').addEventListener('click', ubicarFormatos);
    $('#revisarBlancasMarcar').addEventListener('click', () => marcarLasDeRevision(activosEn(avisosRevision().blancas, 'b')));
    $('#revisarGiradasMarcar').addEventListener('click', () => marcarLasDeRevision(
      activosEn(avisosRevision().giradas, 'g').filter((x) => !x.r.deLadoSinSentido)));
    $('#revisarBlancasBorrar').addEventListener('click', borrarBlancas);
    $('#revisarGiradasEnderezar').addEventListener('click', enderezarGiradas);
  }

  /* ---------------- atajos de teclado ---------------- */
  document.addEventListener('keydown', (ev) => {
    const enCampo = /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName);
    // donde se escribe texto (no un deslizador ni una casilla)
    const escribiendo = ev.target.isContentEditable || ev.target.tagName === 'TEXTAREA'
      || (ev.target.tagName === 'INPUT' && !/^(range|checkbox|radio|button|color|file)$/.test(ev.target.type));
    const ctrl = ev.ctrlKey || ev.metaKey;

    if (ev.key === 'Escape') {
      // estando a media captura, Esc cancela la captura y no cierra el lector
      if (capturando && $$('.modal:not([hidden])').length === 0) { alternarCaptura(false); return; }
      // y con «Editar texto» puesto, lo apaga
      if (editando && $$('.modal:not([hidden])').length === 0) { alternarEdicion(false); return; }
      // Esc en un campo del panel (el buscador, por ejemplo) es para ese
      // campo, no para cerrar las hojas en grande
      const enPanel = enCampo && !ev.target.closest('#lector');
      if (lector.abierto && !enPanel && $$('.modal:not([hidden])').length === 0) { cerrarLector(); return; }
      if (!$('#modalCaptura').hidden) cerrarCaptura();
      $$('.modal').forEach((m) => { m.hidden = true; });
      return;
    }
    if (lector.abierto && !enCampo && !$$('.modal:not([hidden])').length) {
      if (ev.altKey && ev.key === 'ArrowUp') { ev.preventDefault(); moverHojaLector(-1); return; }
      if (ev.altKey && ev.key === 'ArrowDown') { ev.preventDefault(); moverHojaLector(1); return; }
      if (ev.key === 'ArrowDown' || ev.key === 'PageDown' || ev.key === ' ') {
        ev.preventDefault(); irAHoja(lector.actual + 1); return;
      }
      if (ev.key === 'ArrowUp' || ev.key === 'PageUp') {
        ev.preventDefault(); irAHoja(lector.actual - 1); return;
      }
      if (ev.key === 'Home') { ev.preventDefault(); irAHoja(0); return; }
      if (ev.key === 'End') { ev.preventDefault(); irAHoja(hojasLector().length - 1); return; }
      if ((ev.key === 't' || ev.key === 'T') && !ctrl && !ev.altKey) { ev.preventDefault(); alternarCaptura(null, 'texto'); return; }
      if (ev.key === '[') { accionLector((p) => { p.giro = G.norm(p.giro - 90); }); return; }
      if (ev.key === ']') { accionLector((p) => { p.giro = G.norm(p.giro + 90); }); return; }
    }
    // Alt+1 … Alt+9 y Alt+0 (el décimo): de tablero en tablero. Del 11 al 15
    // no hay atajo (Alt+Mayús cambia el idioma del teclado en Windows): se
    // llega con un clic en su pestaña o desde la lista de todos.
    if (ev.altKey && !ctrl && /^Digit[0-9]$/.test(ev.code)) {
      const n = Number(ev.code.slice(5)) || 10;
      const t = tableros[n - 1];
      if (t) { ev.preventDefault(); activarTablero(t.id); }
      return;
    }
    // En un campo, Ctrl+Z deshace lo que se escribe, no las hojas: antes,
    // corregir el nombre del expediente con Ctrl+Z se llevaba lo último que
    // se había cargado o, peor, dejaba el tablero vacío.
    if (ctrl && !escribiendo && ev.key.toLowerCase() === 'z' && !ev.shiftKey) { ev.preventDefault(); deshacer(); return; }
    if (ctrl && !escribiendo && (ev.key.toLowerCase() === 'y' || (ev.shiftKey && ev.key.toLowerCase() === 'z'))) { ev.preventDefault(); rehacer(); return; }
    if (ctrl && ev.key.toLowerCase() === 's' && ev.shiftKey) { ev.preventDefault(); guardarExpedienteActual(); return; }
    if (ctrl && ev.key.toLowerCase() === 's') { ev.preventDefault(); guardar(); return; }
    // Ctrl+P imprime las hojas, no la pantalla de Pdflash
    if (ctrl && !ev.altKey && ev.key.toLowerCase() === 'p') { ev.preventDefault(); imprimirLoQueSeVe(); return; }
    // Ctrl+F busca dentro del expediente: la del navegador no ve el texto de
    // las hojas, que en pantalla son imágenes
    if (ctrl && ev.key.toLowerCase() === 'f' && !$$('.modal:not([hidden])').length) {
      ev.preventDefault(); abrirBuscador(); return;
    }
    if (ctrl && ev.key.toLowerCase() === 'o') { ev.preventDefault(); $('#entradaArchivos').click(); return; }
    if (enCampo) return;
    if (ctrl && ev.key.toLowerCase() === 'a') {
      ev.preventDefault();
      E.seleccion = new Set(hojasVisibles().map((p) => p.uid));
      pintar();
      return;
    }
    if (ctrl && ev.key.toLowerCase() === 'd') {
      ev.preventDefault();
      const objs = seleccionadas();
      if (objs.length) { marcar(); duplicar(objs); }
      return;
    }
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      const objs = seleccionadas();
      if (objs.length) { ev.preventDefault(); marcar(); eliminar(objs); }
      return;
    }
    if (ev.altKey && ev.key === 'ArrowUp') {
      ev.preventDefault();
      const objs = seleccionadas();
      if (!objs.length) { G.aviso('Selecciona primero las páginas que quieres mover.', 'error'); return; }
      moverPosiciones(objs, -1);
      return;
    }
    if (ev.altKey && ev.key === 'ArrowDown') {
      ev.preventDefault();
      const objs = seleccionadas();
      if (!objs.length) { G.aviso('Selecciona primero las páginas que quieres mover.', 'error'); return; }
      moverPosiciones(objs, 1);
      return;
    }
    if (ev.key === '[') { girar(-90); return; }
    if (ev.key === ']') { girar(90); return; }
    if (ev.key.toLowerCase() === 'p') { $('#btnPanel').click(); return; }
    if (ev.key.toLowerCase() === 'v') { abrirLector(); return; }
  });

  /* ---------------- arranque ---------------- */
  /* ---------------- riel de herramientas ---------------- */
  const CLAVE_RIEL = 'grapa.riel';

  /**
   * Abre esa sección y la trae a la vista. No cierra las demás: dejarlas
   * abiertas a la vez es útil (ver los documentos mientras se ajusta la
   * salida), y el riel ya sirve para llegar a cualquiera de un clic.
   */
  function irASeccion(cual, opciones) {
    const o = opciones || {};
    // una sección apagada por el administrador: al arrancar se cae a
    // Documentos sin más; a pedido, se explica
    if (G.cuentas && !G.cuentas.seccionPermitida(cual)) {
      if (o.desplegar === false) cual = 'docs';
      else { G.cuentas.permitido(G.cuentas.funcionDeSeccion(cual)); return; }
    }
    const seccion = $$('.bloque').find((b) => b.dataset.bloque === cual);
    if (!seccion) return;
    // Al elegir en el riel se queda esa y las demás se pliegan: el panel no
    // se convierte en una tira larga de todo abierto a la vez.
    $$('.bloque').forEach((b) => b.classList.toggle('abierto', b === seccion));
    // si el panel estaba recogido, el riel lo vuelve a abrir. Al arrancar no:
    // ahí se respeta cómo lo dejó el usuario la última vez.
    if (o.desplegar !== false) {
      abrirPanel();
      seccion.scrollIntoView({ behavior: 'smooth', block: 'start' });
      // un destello para no perder de vista a dónde acaba de saltar
      seccion.classList.remove('destacada');
      void seccion.offsetWidth;
      seccion.classList.add('destacada');
    }
    seccionActual = cual;
    marcarRiel();
    pintarDividir();
    try { localStorage.setItem(CLAVE_RIEL, cual); } catch (e) {}
    // al abrir Buscar se lee ya el texto, para saber de entrada qué hojas
    // son escaneadas y ofrecer hacerlas buscables sin esperar a escribir
    if (cual === 'buscar' && E.paginas.length) leerTextoQueFalta();
  }

  /**
   * Marca SOLO la sección donde estás, no todas las abiertas: con varias
   * abiertas se encendía medio riel y dejaba de señalar nada.
   */
  let seccionActual = null;
  /** Lo rellena conectar(); el riel lo usa para desplegar el panel recogido. */
  let abrirPanel = () => {};
  function marcarRiel() {
    $$('.riel-btn').forEach((b) => {
      const s = $$('.bloque').find((x) => x.dataset.bloque === b.dataset.va);
      const abierta = !!(s && s.classList.contains('abierto'));
      b.classList.toggle('activo', b.dataset.va === seccionActual && abierta);
      b.classList.toggle('abierta', abierta);
      b.setAttribute('aria-expanded', String(abierta));
    });
  }

  /** Los contadores viven en el riel, para verlos sin abrir ninguna sección. */
  function pintarMarcaRiel(id, n) {
    const el = $(id);
    if (!el) return;
    el.textContent = n;
    el.hidden = !n;
  }

  /* ---------- deslizadores con botones ----------
     Arrastrar el tirador pide pulso fino y basta un roce para pasarse de
     largo. Cada deslizador lleva ahora un «−» y un «+»: una pulsación mueve
     un paso, y si se mantiene pulsado sigue moviéndose solo. */

  /** Los deslizadores que llevan botones, con el tamaño de su paso.
   *  «factor» multiplica —los acercamientos suben mejor a saltos
   *  proporcionales: cortos abajo y largos arriba— y «paso» suma. */
  const DESLIZADORES = [
    ['#zoom', 'zoom', { factor: 1.12 }],
    ['#lectorZoom', 'tamaño', { factor: 1.12 }],
    ['#firmarZoom', 'acercamiento', { factor: 1.12 }],
    ['#firmarOpacidad', 'opacidad', { paso: 5 }],
    ['#marcaOpacidad', 'opacidad', { paso: 5 }],
    ['#recorteLimpieza', 'limpieza', { paso: 5 }],
    ['#recorteIntensidad', 'intensidad', { paso: 5 }],
    ['#dibujoGrosor', 'grosor', { paso: 1 }],
  ];

  /**
   * Mueve un deslizador un paso y avisa a quien lo escuchaba, igual que si
   * lo hubieran arrastrado. Devuelve false cuando ya estaba en el tope, que
   * es como la repetición sabe que tiene que parar.
   */
  function moverDeslizador(ent, dir, como) {
    const min = Number(ent.min || 0);
    const max = Number(ent.max === '' || ent.max == null ? 100 : ent.max);
    const antes = Number(ent.value);
    let v;
    if (como.factor) {
      v = dir > 0 ? antes * como.factor : antes / como.factor;
      // con valores pequeños el redondeo se comía el paso entero
      v = dir > 0 ? Math.max(Math.ceil(v), antes + 1) : Math.min(Math.floor(v), antes - 1);
    } else {
      v = antes + dir * como.paso;
    }
    v = Math.max(min, Math.min(max, Math.round(v)));
    if (v === antes) return false;
    ent.value = String(v);
    ent.dispatchEvent(new Event('input', { bubbles: true }));
    ent.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function botonDePaso(ent, dir, como, nombre) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn paso';
    b.textContent = dir > 0 ? '+' : '−';
    b.title = (dir > 0 ? 'Más ' : 'Menos ') + nombre + ' (mantén pulsado para seguir)';
    b.setAttribute('aria-label', (dir > 0 ? 'Más ' : 'Menos ') + nombre);
    let tempo = 0;
    const parar = () => { clearTimeout(tempo); tempo = 0; };
    const seguir = (espera) => {
      tempo = setTimeout(() => {
        if (moverDeslizador(ent, dir, como)) seguir(110); else parar();
      }, espera);
    };
    b.addEventListener('pointerdown', (ev) => {
      if (ev.button > 0) return;
      ev.preventDefault();                       // ni arrastra la página ni roba el foco
      try { b.setPointerCapture(ev.pointerId); } catch (e) {}
      moverDeslizador(ent, dir, como);
      seguir(420);
    });
    ['pointerup', 'pointercancel', 'pointerleave', 'blur'].forEach((t) => b.addEventListener(t, parar));
    // con el teclado no hay pointerdown y el clic llega con detail 0
    b.addEventListener('click', (ev) => { if (!ev.detail) moverDeslizador(ent, dir, como); });
    return b;
  }

  function ponerBotonesDePaso() {
    DESLIZADORES.forEach(([sel, nombre, como]) => {
      const ent = $(sel);
      if (!ent || ent.dataset.conPasos) return;
      ent.dataset.conPasos = '1';
      const caja = document.createElement('span');
      caja.className = 'deslizador';
      ent.parentNode.insertBefore(caja, ent);
      caja.appendChild(botonDePaso(ent, -1, como, nombre));
      caja.appendChild(ent);
      caja.appendChild(botonDePaso(ent, 1, como, nombre));
    });
  }

  function conectar() {
    $$('.riel-btn').forEach((b) => {
      b.addEventListener('click', () => irASeccion(b.dataset.va));
    });
    // El panel enseña una sola herramienta, la que se eligió en el riel: antes
    // salían todas apiladas como acordeón, repitiendo lo que ya dice el riel.
    // La cabecera queda como título; no pliega nada.
    $$('.bloque-cabecera').forEach((cab) => { cab.tabIndex = -1; });
    // arranca en la sección donde se quedó, y solo en esa
    let inicial = 'docs';
    try { inicial = localStorage.getItem(CLAVE_RIEL) || 'docs'; } catch (e) {}
    irASeccion(inicial, { desplegar: false });

    // tema
    const temaGuardado = (() => { try { return localStorage.getItem('grapa.tema'); } catch (e) { return null; } })();
    if (temaGuardado) document.documentElement.dataset.tema = temaGuardado;
    // Sin preferencia propia, Pdflash hereda el tema de quien la muestra.
    const temaEfectivo = () => {
      const propio = document.documentElement.dataset.tema;
      if (propio) return propio;
      const impuesto = document.documentElement.getAttribute('data-theme');
      if (impuesto === 'dark') return 'oscuro';
      if (impuesto === 'light') return 'claro';
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro';
    };
    $('#btnTema').addEventListener('click', () => {
      const nuevo = temaEfectivo() === 'oscuro' ? 'claro' : 'oscuro';
      document.documentElement.dataset.tema = nuevo;
      try { localStorage.setItem('grapa.tema', nuevo); } catch (e) {}
    });

    // abrir archivos
    const entrada = $('#entradaArchivos');
    entrada.addEventListener('change', () => {
      const lote = Array.from(entrada.files || []);
      entrada.value = '';
      anadir(lote);
    });
    ['#btnAbrir', '#btnAbrir2', '#zonaSoltar'].forEach((s) => $(s).addEventListener('click', () => { tareaPedida = null; entrada.click(); }));
    $$('#vacioTareas .tarea').forEach((b) => b.addEventListener('click', () => { tareaPedida = b.dataset.tarea; entrada.click(); }));
    // Ajustes: lo que casi nunca se toca, fuera del panel de exportar
    $$('[data-abre-ajustes]').forEach((b) => b.addEventListener('click', () => { $('#modalAjustes').hidden = false; }));
    $$('[data-clic-panel]').forEach((b) => b.addEventListener('click', () => $(b.dataset.clicPanel).click()));
    // pegar con Ctrl+V: los archivos copiados entran igual que si se soltaran
    document.addEventListener('paste', (ev) => {
      const archivos = Array.from((ev.clipboardData && ev.clipboardData.files) || []);
      if (!archivos.length) return;      // pegar texto en un campo sigue siendo pegar texto
      ev.preventDefault();
      anadir(archivos, null);
    });

    conectarTacho();

    conectarSoltar($('#zonaSoltar'), 'encima');
    conectarSoltar($('#lienzo'), 'encima', true);

    // historial
    $('#btnDeshacer').addEventListener('click', deshacer);
    $('#btnRehacer').addEventListener('click', rehacer);

    // barra del taller
    $('#btnSelTodo').addEventListener('click', () => { E.seleccion = new Set(hojasVisibles().map((p) => p.uid)); refrescarSeleccion(); });
    $('#btnSelNada').addEventListener('click', () => { E.seleccion.clear(); refrescarSeleccion(); });
    $('#btnSelInvertir').addEventListener('click', () => {
      const nueva = new Set();
      hojasVisibles().forEach((p) => { if (!E.seleccion.has(p.uid)) nueva.add(p.uid); });
      E.seleccion = nueva;
      refrescarSeleccion();
    });
    // panel lateral plegable: con el expediente largo, la parrilla agradece
    // los 300 px de más y el panel casi nunca hace falta a la vez
    const CLAVE_PANEL = 'grapa.panel.oculto';
    function pintarPanel(oculto) {
      document.body.classList.toggle('sin-panel', oculto);
      const b = $('#btnPanel');
      b.innerHTML = icono('panel');
      b.title = (oculto ? 'Mostrar' : 'Ocultar') + ' el panel lateral (P)';
      b.setAttribute('aria-expanded', String(!oculto));
      refrescarNivel();
      afinarVisibles();
    }
    let panelOculto = false;
    try { panelOculto = localStorage.getItem(CLAVE_PANEL) === '1'; } catch (e) {}
    const recordarPanel = () => {
      try { localStorage.setItem(CLAVE_PANEL, panelOculto ? '1' : '0'); } catch (e) {}
    };
    pintarPanel(panelOculto);
    // Recogido queda el riel: desde ahí se abre cualquier sección y el panel
    // se despliega solo, sin tener que devolverlo a mano primero.
    abrirPanel = () => {
      if (!panelOculto) return;
      panelOculto = false;
      recordarPanel();
      pintarPanel(panelOculto);
    };
    $('#btnPanel').addEventListener('click', () => {
      panelOculto = !panelOculto;
      recordarPanel();
      pintarPanel(panelOculto);
    });

    // editor externo
    try {
      const peso = localStorage.getItem('grapa-peso');
      if (peso && G.PESOS[peso] !== undefined) $('#pesoSalida').value = peso;
    } catch (e) {}
    pintarNotaPeso();
    try { $('#editorUrl').value = localStorage.getItem(CLAVE_EDITOR) || EDITOR_POR_DEFECTO; } catch (e) {
      $('#editorUrl').value = EDITOR_POR_DEFECTO;
    }
    pintarEditorExterno();
    $('#editorUrl').addEventListener('input', () => {
      try { localStorage.setItem(CLAVE_EDITOR, $('#editorUrl').value.trim()); } catch (e) {}
      pintarEditorExterno();
    });
    $('#btnEditorExterno').addEventListener('click', editarFuera);

    // editor de texto
    try { $('#editorTextoUrl').value = localStorage.getItem(CLAVE_EDITOR_TEXTO) || ''; } catch (e) {}
    $('#editorTextoUrl').addEventListener('input', () => {
      try { localStorage.setItem(CLAVE_EDITOR_TEXTO, $('#editorTextoUrl').value.trim()); } catch (e) {}
    });
    $('#btnEditarTexto').addEventListener('click', () => editarTextoAqui());
    $('#menuEditorAvanzado').addEventListener('click', () => editarTexto());

    $('#btnVista').addEventListener('click', () => {
      vista = vista === 'paquetes' ? 'hojas' : 'paquetes';
      E.seleccion.clear();
      pintar();
    });
    $('#btnVolverPaquetes').addEventListener('click', cerrarPaquete);
    $('#btnDescargarSel').addEventListener('click', descargarSeleccion);
    $('#btnImprimirSel').addEventListener('click', () => {
      const objs = seleccionadas();
      if (!objs.length) { G.aviso('Marca primero las hojas que quieres imprimir.', 'error'); return; }
      imprimirHojas(objs, objs.length === 1 ? 'la hoja marcada' : `las ${objs.length} hojas marcadas`);
    });
    $('#btnImprimir').addEventListener('click', imprimirLoQueSeVe);
    $('#buscarGuardados').addEventListener('input', () => pintarGuardados());
    $('#pesoSalida').addEventListener('change', (ev) => {
      pintarNotaPeso();
      pintarPesos();
      try { localStorage.setItem('grapa-peso', ev.target.value); } catch (e) {}
    });
    try { $('#pesoMaximo').value = localStorage.getItem('grapa-peso-max') || ''; } catch (e) {}
    $('#pesoMaximo').addEventListener('input', () => {
      try { localStorage.setItem('grapa-peso-max', $('#pesoMaximo').value); } catch (e) {}
      pintarPesos();
    });
    $('#btnVerPeso').addEventListener('click', calcularPeso);
    $('#avisarExportar').checked = avisarAlExportar();
    $('#avisarExportar').addEventListener('change', (ev) => {
      try { localStorage.setItem(CLAVE_AVISAR_EXPORTAR, ev.target.checked ? '1' : '0'); } catch (e) {}
    });
    $('#btnComparar').addEventListener('click', compararMarcadas);
    $('#lectorColumnas').addEventListener('change', (ev) => {
      lector.columnas = Number(ev.target.value) || 1;
      aplicarZoomLector();
      irAHoja(lector.actual, true);
      renitidezLector();
    });
    $('#btnGirarIzq').addEventListener('click', () => girar(-90));
    $('#btnGirarDer').addEventListener('click', () => girar(90));
    $('#btnDuplicar').addEventListener('click', () => {
      const objs = seleccionadas();
      if (!objs.length) { G.aviso('Selecciona las páginas que quieres duplicar.', 'error'); return; }
      marcar(); duplicar(objs);
    });
    $('#btnEliminar').addEventListener('click', () => {
      const objs = seleccionadas();
      if (!objs.length) { G.aviso('Selecciona las páginas que quieres eliminar.', 'error'); return; }
      marcar(); eliminar(objs);
    });
    $('#btnMoverInicio').addEventListener('click', () => moverExtremo(true));
    $('#btnMoverFin').addEventListener('click', () => moverExtremo(false));
    $('#btnSaltoPos').addEventListener('click', () => {
      moverSeleccionAPosicion(Number($('#saltoPos').value));
    });
    $('#saltoPos').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); $('#btnSaltoPos').click(); }
    });
    $('#zoom').addEventListener('input', (ev) => {
      document.documentElement.style.setProperty('--ancho-pag', ev.target.value + 'px');
      afinarVisibles();
    });
    $('#lienzo').addEventListener('scroll', afinarVisibles, { passive: true });
    document.documentElement.style.setProperty('--ancho-pag', $('#zoom').value + 'px');

    // firmas
    $('#btnNuevaFirmaArchivo').addEventListener('click', () => $('#entradaImagenFirma').click());
    $('#entradaImagenFirma').addEventListener('change', async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      try {
        const lienzo = await G.firmaDesdeArchivo(file);
        const res = G.limpiarFondo(lienzo, { mono: false, recortar: true });
        G.guardarFirma(file.name.replace(/\.[^.]+$/, ''), res.dataUrl, res.ancho, res.alto, { tinta: res.tinta });
        G.aviso('Firma añadida desde la imagen.', 'ok');
      } catch (e) {
        G.aviso('No se pudo usar la imagen: ' + e.message, 'error');
      }
    });
    $('#btnNuevaFirmaEscaneo').addEventListener('click', () => {
      const pref = seleccionadas()[0] || E.paginas[0];
      G.abrirRecorte(pref);
    });
    $('#btnNuevaFirmaDibujo').addEventListener('click', () => { $('#modalDibujo').hidden = false; });

    // foliación
    $('#folioFormato').addEventListener('change', (ev) => {
      $('#campoFolioLibre').classList.toggle('oculto', ev.target.value !== '__libre__');
    });
    const explicaFolio = () => {
      $('#folioExplica').textContent = $('#folioSentido').value === 'inverso'
        ? 'La última página lleva el folio 1 y se cuenta hacia arriba, así los documentos que adjuntes encima no obligan a renumerar los anteriores.'
        : 'La primera página lleva el folio 1 y se cuenta hacia abajo, como en un informe corriente.';
    };
    $('#folioSentido').addEventListener('change', explicaFolio);
    explicaFolio();
    rejillaPosiciones($('#folioPos'), 'ad');
    rejillaPosiciones($('#marcaPos'), 'cc');
    $('#btnFoliarAplicar').addEventListener('click', aplicarFolio);
    $('#btnFoliarQuitar').addEventListener('click', () => quitarRol('folio', $('#folioSoloSel').checked));
    $('#btnMarcaAplicar').addEventListener('click', aplicarMarca);
    $('#btnMarcaQuitar').addEventListener('click', () => quitarRol('marca', $('#marcaSoloSel').checked));

    // guardar / dividir
    $('#btnGuardar').addEventListener('click', guardar);
    conectarDividir();

    // modales
    $('#btnAyuda').addEventListener('click', () => { $('#modalAyuda').hidden = false; });
    $$('.modal').forEach((m) => {
      if (m.id === 'modalConfirmar') return;   // se cierra por su propia promesa
      m.addEventListener('click', (ev) => { if (ev.target === m) m.hidden = true; });
      $$('[data-cerrar]', m).forEach((b) => b.addEventListener('click', () => {
        if (m.id === 'modalCaptura') { cerrarCaptura(); return; }
        m.hidden = true;
      }));
    });

    // empezar otro expediente
    $('#btnNuevo').addEventListener('click', nuevoTablero);
    $('#rutaOcultar').addEventListener('click', alternarRuta);
    $('#menuRuta').addEventListener('click', alternarRuta);
    conectarTableros();
    conectarMenus();
    $$('#segVista [data-vista]').forEach((b) => b.addEventListener('click', () => irAVista(b.dataset.vista)));
    $('#btnBuscarBarra').addEventListener('click', abrirBuscador);
    $('#btnGuardarExp').addEventListener('click', guardarExpedienteActual);
    $('#chipEstado').addEventListener('click', guardarExpedienteActual);
    $('#bsFirmar').addEventListener('click', () => irASeccion('firmas'));
    setInterval(() => { pintarCabeceraYEstado(); recordarSinGuardar(); }, 30000);

    // nombre del archivo de salida
    $('#nombreSalida').addEventListener('input', () => {
      nombreManual = true;
      sincronizarNombreSalida();
    });
    $('#btnNombreAuto').addEventListener('click', volverANombreAutomatico);

    // guardar el trabajo
    $('#btnGuardarTrabajo').addEventListener('click', guardarComoNuevo);
    $('#guardarNombre').addEventListener('input', sincronizarNombreSalida);
    $('#btnActualizarTrabajo').addEventListener('click', actualizarGuardado);
    $('#btnDejarDeEditar').addEventListener('click', dejarDeEditar);

    // carpeta de destino
    $('#btnVincularCarpeta').addEventListener('click', async () => {
      try {
        await G.carpeta.vincular();
        pintarCarpeta();
        G.aviso(`Los PDF se guardarán en «${G.carpeta.nombre()}».`, 'ok');
      } catch (e) {
        if (e && e.name === 'AbortError') return;   // el usuario cerró el diálogo
        G.aviso(e && (e.name === 'SecurityError' || e.name === 'NotAllowedError')
          ? 'Para elegir carpeta, abre Pdflash desde el archivo de tu computadora, no desde el enlace.'
          : 'No se pudo vincular la carpeta: ' + e.message, 'error');
      }
    });
    $('#btnDesvincularCarpeta').addEventListener('click', async () => {
      await G.carpeta.desvincular();
      pintarCarpeta();
    });

    // lector
    $('#btnLector').addEventListener('click', () => abrirLector());
    $('#lectorCerrar').addEventListener('click', cerrarLector);
    $('#lectorAnterior').addEventListener('click', () => irAHoja(lector.actual - 1));
    $('#lectorSiguiente').addEventListener('click', () => irAHoja(lector.actual + 1));
    $('#lectorGirarIzq').addEventListener('click', () => accionLector((p) => { p.giro = G.norm(p.giro - 90); }));
    $('#lectorGirarDer').addEventListener('click', () => accionLector((p) => { p.giro = G.norm(p.giro + 90); }));
    $('#lectorSubir').addEventListener('click', () => moverHojaLector(-1));
    $('#lectorBajar').addEventListener('click', () => moverHojaLector(1));
    $('#lectorFirmar').addEventListener('click', () => {
      const p = paginaActualLector();
      if (p) abrirFirmar(p);
    });
    $('#lectorImprimir').addEventListener('click', () => {
      const p = paginaActualLector();
      if (p) imprimirHojas([p], 'la hoja ' + (E.paginas.indexOf(p) + 1));
    });
    $('#lectorEditarTexto').addEventListener('click', () => alternarEdicion());
    conectarBarraEditor();
    $('#lectorCapturar').addEventListener('click', () => alternarCaptura(null, 'imagen'));
    $('#lectorCopiarTexto').addEventListener('click', () => alternarCaptura(null, 'texto'));
    conectarCaptura();
    conectarTextoCopiado();
    $('#lectorEliminar').addEventListener('click', () => {
      const p = paginaActualLector();
      if (!p) return;
      marcar();
      const i = lector.actual;
      eliminar([p]);
      refrescarLector(Math.min(i, E.paginas.length - 1));
    });
    $('#lectorZoom').addEventListener('input', () => {
      aplicarZoomLector();
      // al agrandar, la hoja que se estaba mirando se iba de la pantalla:
      // se la vuelve a traer en vez de dejar la vista donde estaba
      const hoja = $$('.hoja', $('#lectorHojas'))[lector.actual];
      if (hoja) hoja.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
      renitidezLector();
    });
    window.addEventListener('resize', () => { if (lector.abierto) aplicarZoomLector(); });
    seguirScrollLector();

    ponerBotonesDePaso();
    conectarBuscador();
    conectarRevisar();

    iniciarEditorFirma();
    G.iniciarFirmasUI();

    // Avisar antes de cerrar solo si algo está sin guardar: preguntar también
    // con todo guardado acostumbraba a decir que sí sin leer.
    window.addEventListener('beforeunload', (ev) => {
      if (tableros.some(sinGuardar)) { ev.preventDefault(); ev.returnValue = ''; }
    });
    // lo que estaba por autoguardarse se guarda ya, aunque se cierre en esos 2,5 s
    window.addEventListener('pagehide', adelantarAutoguardado);
  }

  /* ---------------- versión nueva publicada ---------------- */
  // Quien deja Pdflash abierto días enteros seguía con la versión del día en
  // que lo abrió, y no se enteraba de los cambios. Cada tanto se mira la marca
  // de versión publicada (la «?v=» de index.html): si hay una más nueva y no
  // hay nada en la mesa, se recarga sola; si hay trabajo abierto no se toca
  // nada: lo avisa con un botón para recargar cuando convenga.
  // Grapa.html, el archivo suelto, no puede cambiarse a sí mismo: avisa que
  // hay una versión nueva y ofrece abrir la de la web.
  const WEB_PUBLICADA = 'https://renzomoran9.github.io/GRAPA/';
  const MARCA_VERSION = /assets\/app\.js\?v=([\w.-]+)/;
  G.versionMirarCada = 15 * 60 * 1000;   // las pruebas lo bajan

  function versionPropia() {
    if (window.PDFLASH_VERSION) return window.PDFLASH_VERSION;   // Grapa.html la lleva escrita
    const s = document.querySelector('script[src*="assets/app.js?v="]');
    const m = s && MARCA_VERSION.exec(s.getAttribute('src'));
    return m ? m[1] : '';
  }
  /** Sin hojas en ningún tablero, sin cuadros abiertos y sin nada cargando. */
  function nadaAbierto() {
    if (tableros.some((t) => datosDe(t).paginas.length)) return false;
    if (document.querySelector('.modal:not([hidden])')) return false;
    const carga = $('#cargando');
    return !carga || carga.hidden;
  }
  function vigilarVersion() {
    const propia = versionPropia();
    if (!propia || !window.fetch) return;
    const suelto = !/^https?:$/.test(location.protocol);
    const url = suelto ? WEB_PUBLICADA + 'index.html' : new URL('index.html', location.href).href;
    let ultima = 0;
    let avisada = '';
    let reloj = null;

    async function mirar() {
      ultima = Date.now();
      let nueva = '';
      try {
        const r = await fetch(url, { cache: 'no-store' });
        if (!r.ok) return;
        const m = MARCA_VERSION.exec(await r.text());
        nueva = m ? m[1] : '';
      } catch (e) { return; }   // sin internet: se mira la próxima vez
      // las marcas son fechas (20261222a): la más nueva es la mayor
      if (!nueva || nueva <= propia || nueva === avisada) return;
      if (!suelto && nadaAbierto()) {
        // Una sola vez por versión: si el navegador insistiera en servir la
        // página vieja, se avisa en vez de recargar en bucle.
        let intentada = '';
        try { intentada = sessionStorage.getItem('pdflash-recarga') || ''; } catch (e) {}
        if (intentada !== nueva) {
          try { sessionStorage.setItem('pdflash-recarga', nueva); } catch (e) {}
          location.reload();
          return;
        }
      }
      avisada = nueva;
      if (suelto) {
        G.aviso('Este archivo es una versión anterior de Pdflash. La nueva ya está en la web.', '',
          { texto: 'Abrir la versión web', fn: () => window.open(WEB_PUBLICADA, '_blank', 'noopener') }, { fijo: true });
      } else {
        G.aviso('Hay una versión nueva de Pdflash. Guarda tu trabajo y recarga la página para usarla.', '',
          { texto: 'Recargar ahora', fn: () => location.reload() }, { fijo: true });
      }
    }
    function programar() {
      clearTimeout(reloj);
      reloj = setTimeout(async () => { await mirar(); programar(); }, G.versionMirarCada);
    }
    // al volver a la pestaña después de un rato, se mira enseguida
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - ultima > 5 * 60 * 1000) { mirar(); programar(); }
    });
    setTimeout(mirar, 20000);   // después del arranque, sin competir con él
    programar();
    G.mirarVersion = mirar;     // las pruebas no esperan los 20 s
  }

  E.firmas = G.almacen.leer();
  if (E.firmas.length) E.firmaActiva = E.firmas[0].id;
  tableroActivo = crearTablero();       // el primero es lo que ya hay en pantalla
  conectar();
  pintar();
  pintarTableros();
  G.prepararMotor();
  vigilarVersion();

  // lo que necesita la base de datos se resuelve aparte, sin frenar el arranque
  (async () => {
    try { await G.carpeta.recuperar(); } catch (e) {}
    pintarCarpeta();
    await pintarGuardados();
    await comprobarAutoguardado();
  })();
})();
