/* ===========================================================
   Pdflash · traer cotizaciones de Google Drive

   Lee una carpeta de Drive ordenada así:

     COTIZACIONES
       EXP 901 - CINTA DE PRUEBA      ← un expediente
         EETT                        ← cada subcarpeta, un paquete
         ZETA MEDICA S.A.C.
         …

   Se elige el expediente, se marcan los documentos y entran al tablero
   ya repartidos: un paquete por subcarpeta, con su nombre.

   Solo lee: el permiso que pide (drive.readonly) no deja cambiar, borrar
   ni subir nada. La lista y los archivos van directo de Google a este
   navegador, sin pasar por ningún servidor de Pdflash, y el pase de Google
   (dura una hora) vive en la memoria de la pestaña: no se guarda.

   Hace falta un «ID de cliente» de Google en assets/config.js. Sin él, los
   botones de Drive no aparecen y todo sigue como siempre.
   =========================================================== */
(function () {
  'use strict';
  const G = window.Grapa;
  const CFG = window.GRAPA_CONFIG || {};
  const CLIENTE = String(CFG.googleClientId || '').trim();
  const CARPETA_BASE = String(CFG.driveCarpeta || 'COTIZACIONES').trim();
  if (!CLIENTE) return;

  const PERMISO = 'https://www.googleapis.com/auth/drive.readonly';
  const API = 'https://www.googleapis.com/drive/v3/files';
  const T_CARPETA = 'application/vnd.google-apps.folder';
  const T_ATAJO = 'application/vnd.google-apps.shortcut';
  // lo que es de Google (no un archivo) se pide ya convertido en PDF
  const DE_GOOGLE = /^application\/vnd\.google-apps\.(document|spreadsheet|presentation|drawing)$/;
  const NIVELES = 6;        // subcarpetas dentro de subcarpetas que se recorren
  const A_LA_VEZ = 4;       // descargas en paralelo
  const CLAVE_CARPETA = 'grapa.drive.carpeta' + (G.sufijoDatos || '');

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  function el(etiqueta, clase, texto) {
    const n = document.createElement(etiqueta);
    if (clase) n.className = clase;
    if (texto != null) n.textContent = texto;
    return n;
  }
  const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true, sensitivity: 'base' });
  const sinTildes = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function peso(b) {
    if (!b) return '';
    return b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(1).replace('.', ',') + ' MB';
  }

  class ErrorDrive extends Error {
    constructor(msg, conectar) { super(msg); this.conectar = !!conectar; }
  }

  /* ---------------- entrar con Google ---------------- */
  let pase = null;          // { token, vence }
  let guion = null;         // la carga del programa de acceso de Google

  function cargarGoogle() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    if (!guion) {
      guion = new Promise((bien, mal) => {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.onload = () => bien();
        s.onerror = () => { guion = null; s.remove(); mal(new ErrorDrive('No se pudo llegar a Google. Revisa tu conexión a internet y vuelve a intentar.', true)); };
        document.head.appendChild(s);
      });
    }
    return guion;
  }

  const conectado = () => !!pase && Date.now() < pase.vence;

  /** Abre la ventanita de Google. Tiene que venir de un clic, o el navegador la bloquea. */
  async function conectar(otraCuenta) {
    await cargarGoogle();
    pase = await new Promise((bien, mal) => {
      const cliente = google.accounts.oauth2.initTokenClient({
        client_id: CLIENTE,
        scope: PERMISO,
        callback: (r) => {
          if (r.error) {
            mal(new ErrorDrive(r.error === 'access_denied'
              ? 'Google no dio el permiso. Si tu correo no está en la lista de usuarios autorizados, pídele al administrador que lo agregue.'
              : 'Google no dejó entrar: ' + (r.error_description || r.error), true));
          } else if (!google.accounts.oauth2.hasGrantedAllScopes(r, PERMISO)) {
            mal(new ErrorDrive('Falta el permiso para ver tus archivos: al conectar, deja marcada la casilla de Google Drive.', true));
          } else {
            // un minuto de margen: que no venza a media descarga recién empezada
            bien({ token: r.access_token, vence: Date.now() + (Number(r.expires_in || 3600) - 60) * 1000 });
          }
        },
        error_callback: (e) => mal(new ErrorDrive(e && e.type === 'popup_failed_to_open'
          ? 'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes de esta página y vuelve a intentar.'
          : 'Se cerró la ventana de Google sin terminar de conectar.', true)),
      });
      cliente.requestAccessToken({ prompt: otraCuenta ? 'select_account' : '' });
    });
  }

  /* ---------------- conversación con Drive ---------------- */
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

  async function pedir(url, senal) {
    for (let intento = 0; ; intento++) {
      if (!pase) throw new ErrorDrive('Conéctate con Google para seguir.', true);
      let r;
      try {
        r = await fetch(url, { headers: { Authorization: 'Bearer ' + pase.token }, signal: senal });
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        if (intento < 1) { await esperar(600); continue; }
        throw new ErrorDrive('se cortó la conexión con Drive');
      }
      if (r.ok) return r;
      if (r.status === 401) { pase = null; throw new ErrorDrive('La conexión con Google venció. Vuelve a conectar.', true); }
      let motivo = '';
      try { const j = await r.json(); motivo = ((j.error.errors || [])[0] || {}).reason || j.error.status || ''; } catch (e) { /* sin detalle */ }
      if ((r.status === 429 || r.status >= 500 || /rateLimit/i.test(motivo)) && intento < 2) { await esperar(900 * (intento + 1)); continue; }
      if (/accessNotConfigured|SERVICE_DISABLED/i.test(motivo)) throw new ErrorDrive('Falta activar la «Google Drive API» en el proyecto de Google Cloud.');
      if (/exportSizeLimit/i.test(motivo)) throw new ErrorDrive('es muy pesado para que Google lo convierta en PDF');
      if (r.status === 404) throw new ErrorDrive('ya no está en Drive o tu cuenta no tiene acceso');
      if (r.status === 403) throw new ErrorDrive('tu cuenta no tiene permiso para bajarlo');
      throw new ErrorDrive(`Drive respondió con un error (${r.status})`);
    }
  }

  async function buscar(q, orden) {
    const todo = [];
    let pagina = '';
    do {
      const p = new URLSearchParams({
        q, pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true',
        fields: 'nextPageToken,files(id,name,mimeType,size,createdTime,webViewLink,shortcutDetails(targetId,targetMimeType))',
      });
      if (orden) p.set('orderBy', orden);
      if (pagina) p.set('pageToken', pagina);
      const j = await (await pedir(API + '?' + p)).json();
      (j.files || []).forEach((f) => {
        const atajo = f.mimeType === T_ATAJO && f.shortcutDetails;
        todo.push({
          id: atajo ? atajo.targetId : f.id, nombre: f.name, tipo: atajo ? atajo.targetMimeType : f.mimeType,
          peso: Number(f.size) || 0, enlace: f.webViewLink || '', creado: f.createdTime || '',
        });
      });
      pagina = j.nextPageToken || '';
    } while (pagina);
    return todo;
  }
  const comilla = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const hijosDe = (id) => buscar(`'${comilla(id)}' in parents and trashed = false`);

  /** Todos los archivos de una carpeta, con las subcarpetas aplanadas («ruta»). */
  async function archivosDe(id, ruta, nivel, vistas) {
    if (nivel > NIVELES || vistas.has(id)) return [];
    vistas.add(id);
    const hijos = await hijosDe(id);
    const propios = hijos.filter((h) => h.tipo !== T_CARPETA).sort(porNombre).map((h) => Object.assign(h, { ruta }));
    const subs = hijos.filter((h) => h.tipo === T_CARPETA).sort(porNombre);
    const dentro = await Promise.all(subs.map((s) => archivosDe(s.id, (ruta ? ruta + ' / ' : '') + s.nombre, nivel + 1, vistas)));
    return propios.concat(...dentro);
  }

  /** Los paquetes de un expediente: uno por subcarpeta y uno por cada archivo suelto. */
  async function paquetesDe(exp) {
    const hijos = await hijosDe(exp.id);
    const vistas = new Set([exp.id]);
    const carpetas = hijos.filter((h) => h.tipo === T_CARPETA);
    // las bases van primero: es contra lo que se compara cada oferta
    const esBase = (c) => (/^(eett|tdr|ee\.?\s?tt|requerimiento)/i.test(c.nombre) ? 0 : 1);
    carpetas.sort((a, b) => esBase(a) - esBase(b) || porNombre(a, b));
    const grupos = await Promise.all(carpetas.map(async (c) => (
      { carpeta: c.id, nombre: c.nombre, archivos: await archivosDe(c.id, '', 1, vistas) })));
    hijos.filter((h) => h.tipo !== T_CARPETA).sort(porNombre).forEach((h) => grupos.push(
      { carpeta: h.id, nombre: h.nombre.replace(/\.[^.]+$/, ''), suelto: true, archivos: [Object.assign(h, { ruta: '' })] }));
    return grupos;
  }

  /** ¿Pdflash sabe abrirlo? Los de Google llegan ya en PDF. */
  function seAbre(a) {
    if (DE_GOOGLE.test(a.tipo)) return true;
    const f = { name: a.nombre, type: a.tipo };
    return G.esPdf(f) || G.esImagen(f) || G.esOffice(f);
  }

  async function bajar(a, senal) {
    const deGoogle = DE_GOOGLE.test(a.tipo);
    const url = API + '/' + encodeURIComponent(a.id)
      + (deGoogle ? '/export?mimeType=application%2Fpdf' : '?alt=media&supportsAllDrives=true');
    for (let intento = 0; ; intento++) {
      const r = await pedir(url, senal);
      try {
        const datos = await r.blob();
        return new File([datos], deGoogle ? a.nombre + '.pdf' : a.nombre, { type: deGoogle ? 'application/pdf' : a.tipo });
      } catch (e) {
        if (e.name === 'AbortError' || intento >= 1) throw e.name === 'AbortError' ? e : new ErrorDrive('se cortó la descarga');
      }
    }
  }

  /* ---------------- la ventana ---------------- */
  const modal = $('#modalDrive');
  const cuerpo = $('#driveCuerpo');
  const pie = $('#drivePie');
  let base = null;            // la carpeta que tiene los expedientes
  let expedientes = [];
  let abierto = null;         // el expediente que se está mirando
  let grupos = [];
  let marcados = new Set();   // «carpeta|archivo»
  let turno = 0;              // lo que llega tarde de un expediente que ya no se mira, se ignora

  const clave = (g, a) => g.carpeta + '|' + a.id;

  function leerBase() { try { return JSON.parse(localStorage.getItem(CLAVE_CARPETA)); } catch (e) { return null; } }
  function guardarBase(b) {
    base = b;
    try { if (b) localStorage.setItem(CLAVE_CARPETA, JSON.stringify(b)); else localStorage.removeItem(CLAVE_CARPETA); } catch (e) { /* solo esta vez */ }
  }

  function pintarMensaje(titulo, texto, ...botones) {
    pie.hidden = true;
    const caja = el('div', 'drive-mensaje');
    if (titulo) caja.appendChild(el('strong', '', titulo));
    if (texto) caja.appendChild(el('p', '', texto));
    const fila = el('div', 'fila-botones');
    botones.filter(Boolean).forEach(([t, fn, principal]) => {
      const b = el('button', 'btn ' + (principal ? 'btn-primario' : 'btn-suave'), t);
      b.type = 'button';
      b.addEventListener('click', fn);
      fila.appendChild(b);
    });
    if (fila.children.length) caja.appendChild(fila);
    cuerpo.replaceChildren(caja);
  }

  function pintarError(e, reintentar) {
    console.error(e);
    if (e.conectar) { pintarConectar(e.message); return; }
    pintarMensaje('No se pudo leer Drive', e.message, ['Reintentar', reintentar, true], ['Elegir otra carpeta', () => pintarElegir()]);
  }

  function pintarConectar(aviso) {
    $('#driveCuenta').hidden = true;
    $('#driveCarpeta').hidden = true;
    pintarMensaje('Conecta tu Google Drive',
      (aviso ? aviso + '\n\n' : '')
      + 'Pdflash solo podrá ver tus archivos: no puede cambiar, borrar ni subir nada. Lo que elijas baja directo a este navegador.',
      ['Conectar con Google', () => entrar(false), true]);
  }

  async function entrar(otraCuenta) {
    const boton = $('.drive-mensaje .btn-primario');
    if (boton) boton.disabled = true;
    try {
      await conectar(otraCuenta);
      if (otraCuenta) guardarBase(null);
      await verExpedientes();
    } catch (e) { pintarError(e, verExpedientes); }
  }

  /** La lista de expedientes: las carpetas que hay dentro de la carpeta base. */
  async function verExpedientes() {
    const mio = ++turno;
    abierto = null;
    $('#driveCuenta').hidden = false;
    pintarMensaje('', 'Leyendo tu Drive…');
    try {
      if (!base) base = leerBase();
      if (!base) {
        const hay = await buscar(`name = '${comilla(CARPETA_BASE)}' and mimeType = '${T_CARPETA}' and trashed = false`);
        if (mio !== turno) return;
        if (hay.length !== 1) { pintarElegir(hay); return; }
        guardarBase({ id: hay[0].id, nombre: hay[0].nombre });
      }
      const lista = await buscar(`'${comilla(base.id)}' in parents and mimeType = '${T_CARPETA}' and trashed = false`, 'createdTime desc');
      if (mio !== turno) return;
      expedientes = lista;
      pintarLista();
    } catch (e) { if (mio === turno) pintarError(e, verExpedientes); }
  }

  /** Cuando no está claro cuál es la carpeta de las cotizaciones. */
  function pintarElegir(candidatas) {
    turno++;
    const lista = candidatas || [];
    pintarMensaje('¿En qué carpeta están las cotizaciones?', lista.length
      ? `Hay ${lista.length} carpetas llamadas «${CARPETA_BASE}». Elige una, o pega el enlace de otra.`
      : 'Abre en Drive la carpeta que tiene dentro los expedientes, copia su dirección y pégala aquí.');
    const caja = $('.drive-mensaje', cuerpo);
    lista.forEach((c) => {
      const b = el('button', 'btn btn-secundario', `${c.nombre} · creada el ${new Date(c.creado).toLocaleDateString('es')}`);
      b.type = 'button';
      b.addEventListener('click', () => { guardarBase({ id: c.id, nombre: c.nombre }); verExpedientes(); });
      caja.appendChild(b);
    });
    const campo = el('input', 'drive-campo');
    campo.type = 'text';
    campo.id = 'driveEnlace';
    campo.placeholder = 'https://drive.google.com/drive/folders/…';
    campo.setAttribute('aria-label', 'Enlace de la carpeta de Drive');
    const usar = el('button', 'btn btn-primario', 'Usar esta carpeta');
    usar.type = 'button';
    const aceptar = async () => {
      const m = campo.value.trim().match(/(?:folders\/|[?&]id=|^)([\w-]{15,})/);
      if (!m) { G.aviso('Ese enlace no es de una carpeta de Drive.', 'error'); return; }
      usar.disabled = true;
      try {
        const f = await (await pedir(`${API}/${m[1]}?fields=id,name,mimeType&supportsAllDrives=true`)).json();
        if (f.mimeType !== T_CARPETA) throw new ErrorDrive('Ese enlace es de un archivo, no de una carpeta.');
        guardarBase({ id: f.id, nombre: f.name });
        verExpedientes();
      } catch (e) {
        usar.disabled = false;
        if (e.conectar) pintarConectar(e.message); else G.aviso('No se pudo usar esa carpeta: ' + e.message, 'error');
      }
    };
    usar.addEventListener('click', aceptar);
    campo.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); aceptar(); } });
    caja.append(campo, usar);
    campo.focus();
  }

  function pintarLista() {
    const boton = $('#driveCarpeta');
    boton.hidden = false;
    boton.textContent = base.nombre;
    const izq = el('div', 'drive-exps');
    const filtro = el('input', 'drive-campo');
    filtro.type = 'search';
    filtro.id = 'driveFiltro';
    filtro.placeholder = 'Buscar por número o nombre…';
    filtro.setAttribute('aria-label', 'Buscar un expediente');
    const ul = el('div', 'drive-lista');
    const nada = el('p', 'nota', expedientes.length ? 'Ningún expediente con ese nombre.' : 'Esta carpeta no tiene subcarpetas.');
    expedientes.forEach((e) => {
      const b = el('button', 'drive-exp', e.nombre);
      b.type = 'button';
      b.dataset.id = e.id;
      b.title = e.nombre;
      b.addEventListener('click', () => verExpediente(e));
      ul.appendChild(b);
    });
    ul.appendChild(nada);
    const filtrar = () => {
      const partes = sinTildes(filtro.value).split(/\s+/).filter(Boolean);
      let vistos = 0;
      $$('.drive-exp', ul).forEach((b) => {
        const t = sinTildes(b.textContent);
        b.hidden = !partes.every((p) => t.includes(p));
        if (!b.hidden) vistos++;
      });
      nada.hidden = vistos > 0;
    };
    filtro.addEventListener('input', filtrar);
    filtrar();
    izq.append(filtro, ul);
    const der = el('div', 'drive-docs');
    der.id = 'driveDocs';
    der.appendChild(el('p', 'drive-vacio', 'Elige un expediente para ver sus documentos.'));
    const dos = el('div', 'drive-dos');
    dos.append(izq, der);
    cuerpo.replaceChildren(dos);
    pie.hidden = true;
    filtro.focus();
  }

  async function verExpediente(e) {
    const mio = ++turno;
    abierto = e;
    grupos = [];
    marcados = new Set();
    pie.hidden = true;
    $$('.drive-exp', cuerpo).forEach((b) => b.classList.toggle('activo', b.dataset.id === e.id));
    const der = $('#driveDocs');
    der.replaceChildren(el('p', 'drive-vacio', 'Leyendo los documentos…'));
    try {
      const lista = await paquetesDe(e);
      if (mio !== turno) return;
      grupos = lista;
      // viene todo marcado, menos lo que no se puede abrir y lo que ya está en el tablero
      const ya = G.deDriveEnTablero();
      grupos.forEach((g) => g.archivos.forEach((a) => {
        a.sirve = seAbre(a);
        a.ya = ya.has(a.id);
        if (a.sirve && !a.ya) marcados.add(clave(g, a));
      }));
      pintarDocs();
    } catch (err) {
      if (mio !== turno) return;
      if (err.conectar) { pintarError(err); return; }
      console.error(err);
      const otra = el('button', 'btn btn-suave', 'Reintentar');
      otra.type = 'button';
      otra.addEventListener('click', () => verExpediente(e));
      der.replaceChildren(el('p', 'drive-vacio', 'No se pudieron leer los documentos: ' + err.message), otra);
    }
  }

  function pintarDocs() {
    const der = $('#driveDocs');
    const cab = el('div', 'drive-docs-cab');
    cab.appendChild(el('strong', '', abierto.nombre));
    const todos = el('button', 'btn btn-mini', 'Todos');
    const ninguno = el('button', 'btn btn-mini', 'Ninguno');
    todos.type = ninguno.type = 'button';
    const poner = (si) => { $$('.drive-doc input:not(:disabled)', der).forEach((c) => marcar(c.dataset.clave, si)); refrescar(); };
    todos.addEventListener('click', () => poner(true));
    ninguno.addEventListener('click', () => poner(false));
    cab.append(todos, ninguno);
    const partes = [cab];

    grupos.forEach((g) => {
      const caja = el('section', 'drive-paq');
      const tit = el('label', 'drive-paq-cab');
      const c = el('input');
      c.type = 'checkbox';
      c.disabled = !g.archivos.some((a) => a.sirve);
      c.addEventListener('change', () => { g.archivos.forEach((a) => { if (a.sirve) marcar(clave(g, a), c.checked); }); refrescar(); });
      const cuenta = el('span', 'drive-paq-cuenta');
      tit.append(c);
      tit.insertAdjacentHTML('beforeend', G.icono('paquete'));
      tit.append(el('strong', '', g.nombre), cuenta);
      caja.appendChild(tit);
      if (!g.archivos.length) caja.appendChild(el('p', 'nota', 'Esta carpeta está vacía.'));
      g.archivos.forEach((a) => {
        const fila = el('div', 'drive-doc' + (a.sirve ? '' : ' no'));
        const lab = el('label');
        const casilla = el('input');
        casilla.type = 'checkbox';
        casilla.disabled = !a.sirve;
        casilla.dataset.clave = clave(g, a);
        casilla.addEventListener('change', () => { marcar(casilla.dataset.clave, casilla.checked); refrescar(); });
        const nom = el('span', 'drive-doc-nombre', (a.ruta ? a.ruta + ' / ' : '') + a.nombre);
        nom.title = nom.textContent;
        lab.append(casilla, nom);
        if (!a.sirve) lab.appendChild(el('span', 'drive-marca', 'no se puede abrir aquí'));
        else if (a.ya) lab.appendChild(el('span', 'drive-marca ya', 'ya está en el tablero'));
        fila.append(lab, el('span', 'drive-doc-peso', peso(a.peso)));
        if (/^https:\/\//.test(a.enlace)) {
          const ver = el('a', 'drive-ver', 'Ver');
          ver.href = a.enlace;
          ver.target = '_blank';
          ver.rel = 'noopener noreferrer';
          ver.title = 'Abrir en Drive, en otra pestaña';
          fila.appendChild(ver);
        }
        caja.appendChild(fila);
      });
      g.refrescar = () => {
        const sirven = g.archivos.filter((a) => a.sirve);
        const n = sirven.filter((a) => marcados.has(clave(g, a))).length;
        c.checked = n > 0 && n === sirven.length;
        c.indeterminate = n > 0 && n < sirven.length;
        cuenta.textContent = `${n} de ${g.archivos.length}`;
      };
      partes.push(caja);
    });
    if (!grupos.length) partes.push(el('p', 'drive-vacio', 'Esta carpeta está vacía.'));
    der.replaceChildren(...partes);
    der.scrollTop = 0;
    refrescar();
  }

  function marcar(k, si) { if (si) marcados.add(k); else marcados.delete(k); }

  const elegidos = () => grupos
    .map((g) => ({ carpeta: g.carpeta, nombre: g.nombre, archivos: g.archivos.filter((a) => marcados.has(clave(g, a))) }))
    .filter((g) => g.archivos.length);

  /** Pone al día casillas, cuentas y botones según lo marcado. */
  function refrescar() {
    $$('.drive-doc input', cuerpo).forEach((c) => { c.checked = marcados.has(c.dataset.clave); });
    grupos.forEach((g) => g.refrescar && g.refrescar());
    const sel = elegidos();
    const docs = sel.reduce((s, g) => s + g.archivos.length, 0);
    const bytes = sel.reduce((s, g) => s + g.archivos.reduce((t, a) => t + a.peso, 0), 0);
    pie.hidden = false;
    $('#driveResumen').textContent = docs
      ? `${docs} documento${docs === 1 ? '' : 's'} en ${sel.length} paquete${sel.length === 1 ? '' : 's'}${bytes ? ' · ' + peso(bytes) : ''}`
      : 'Marca los documentos que quieres traer.';
    // Con el tablero ocupado se elige dónde. Si ya tiene hojas de este mismo
    // expediente, lo natural es completarlo; si es de otro, abrir uno nuevo.
    const aqui = $('#driveAqui');
    const nuevo = $('#driveNuevo');
    const ocupado = G.estado.paginas.length > 0;
    const mismo = !ocupado || grupos.some((g) => g.archivos.some((a) => a.ya));
    aqui.textContent = ocupado ? 'Añadir a este tablero' : 'Traer al tablero';
    nuevo.hidden = !ocupado;
    aqui.className = 'btn ' + (mismo ? 'btn-primario' : 'btn-suave');
    nuevo.className = 'btn ' + (mismo ? 'btn-suave' : 'btn-primario');
    aqui.disabled = nuevo.disabled = !docs;
  }

  /* ---------------- traer lo marcado ---------------- */
  async function traer(enNuevo) {
    const exp = abierto;
    const sel = elegidos();
    const cola = [];
    sel.forEach((g) => g.archivos.forEach((a) => cola.push({ g, a })));
    if (!exp || !cola.length) return;
    if (!conectado()) { pase = null; pintarConectar('La conexión con Google venció. Vuelve a conectar.'); return; }
    modal.hidden = true;                      // con una ventana encima no se puede cambiar de tablero
    if (enNuevo && !(await G.tableroEnBlanco())) { modal.hidden = false; return; }

    const corte = new AbortController();
    const faltan = [];
    let hechos = 0;
    const decir = () => G.progreso(`Bajando de Drive: ${hechos} de ${cola.length}…`);
    G.cargando(true, '');
    decir();
    const quitarCancelar = G.ofrecerCancelar(() => corte.abort(), 0);
    try {
      let sig = 0;
      const obrero = async () => {
        while (sig < cola.length && !corte.signal.aborted) {
          const { g, a } = cola[sig++];
          try { a.file = await bajar(a, corte.signal); } catch (e) {
            if (e.name === 'AbortError') return;
            faltan.push(`${a.nombre} (${g.nombre}): ${e.message}`);
          }
          hechos++;
          decir();
        }
      };
      await Promise.all(Array.from({ length: Math.min(A_LA_VEZ, cola.length) }, obrero));
      quitarCancelar();
      if (corte.signal.aborted) { G.aviso('Se canceló: no entró ningún documento.', ''); return; }
      const lotes = sel.map((g) => ({
        carpeta: g.carpeta, nombre: g.nombre,
        archivos: g.archivos.filter((a) => a.file).map((a) => ({ id: a.id, file: a.file })),
      })).filter((g) => g.archivos.length);
      const r = await G.traerPaquetes({ id: exp.id, nombre: exp.nombre }, lotes);
      faltan.push(...r.errores);
      if (r.documentos) {
        G.aviso(`De Drive: ${r.documentos} documento(s) en ${r.paquetes} paquete(s), ${r.hojas} hoja(s).`, 'ok');
      }
      // lo que faltó se queda a la vista hasta cerrarlo: un expediente
      // incompleto no puede pasar por completo
      if (faltan.length) {
        G.aviso(`Faltan ${faltan.length} de ${cola.length} documento(s), no entraron: ${faltan.join(' · ')}`, 'error', null, { fijo: true });
      }
    } catch (e) {
      console.error(e);
      G.aviso('No se pudo traer lo de Drive: ' + e.message, 'error');
    } finally {
      quitarCancelar();
      cola.forEach(({ a }) => { delete a.file; });   // ya están en el tablero: no se guardan dos veces
      G.cargando(false);
    }
  }

  function abrir() {
    if (G.cuentas && !G.cuentas.permitido('drive')) return;
    modal.hidden = false;
    if (location.protocol === 'file:') {
      $('#driveCuenta').hidden = $('#driveCarpeta').hidden = true;
      pintarMensaje('Drive funciona desde la web', 'Google no deja conectarse desde un archivo guardado en la computadora. Abre Pdflash en su página web y entra desde ahí.',
        ['Abrir la web', () => window.open('https://renzomoran9.github.io/GRAPA/', '_blank', 'noopener'), true]);
      return;
    }
    if (!conectado()) {
      pintarConectar();
      cargarGoogle().catch(() => {});         // para que el clic abra la ventana al instante
      return;
    }
    // se vuelve donde se estaba, releyendo: puede haber llegado algo nuevo
    const antes = abierto;
    verExpedientes().then(() => { if (antes && expedientes.some((x) => x.id === antes.id) && $('#driveDocs')) verExpediente(antes); });
  }

  ['#btnDrive', '#btnDriveBarra', '#btnDriveInicio'].forEach((s) => {
    const b = $(s);
    b.hidden = false;
    b.addEventListener('click', abrir);
  });
  $('#driveAqui').addEventListener('click', () => traer(false));
  $('#driveNuevo').addEventListener('click', () => traer(true));
  $('#driveCarpeta').addEventListener('click', () => pintarElegir());
  $('#driveCuenta').addEventListener('click', () => entrar(true));
})();
