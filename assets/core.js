/* ===========================================================
   Pdflash · núcleo: estado, carga de PDF, miniaturas y geometría
   Todo ocurre en el navegador. Ningún archivo sale del equipo.
   =========================================================== */
(function () {
  'use strict';

  const G = (window.Grapa = window.Grapa || {});
  const { PDFDocument, StandardFonts, degrees, rgb, PDFRawStream, PDFName, PDFDict, PDFStream,
          PDFArray, PDFRef, PDFNumber, decodePDFRawStream,
          pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject,
          beginText, endText, setFontAndSize, setTextRenderingMode, TextRenderingMode,
          setCharacterSqueeze, setTextMatrix, showText, setFillingColor,
          setStrokingColor, setLineWidth, setLineCap, setLineJoin, LineCapStyle, LineJoinStyle,
          moveTo, lineTo, stroke } = PDFLib;

  /* ---------- que el trabajo no se duerma con la pestaña escondida ----------
     pdf.js dibuja cada hoja por tramos y espera al «siguiente cuadro» de la
     pantalla (requestAnimationFrame) entre uno y otro. Con la pestaña detrás
     de otra ventana o de otro programa el navegador no da cuadros, y TODO lo
     que dibuja hojas se quedaba parado hasta volver: las miniaturas, revisar,
     leer escaneos, bajar el peso. Escondida, el siguiente cuadro llega por un
     mensaje entre puertos, que nadie frena; a la vista, todo sigue igual. Y si
     se esconde con un cuadro pedido, ese también pasa por mensaje. */
  (function () {
    const raf = window.requestAnimationFrame && window.requestAnimationFrame.bind(window);
    const caf = window.cancelAnimationFrame && window.cancelAnimationFrame.bind(window);
    if (!raf || !caf) return;
    const pendientes = new Map();   // id → { cb, nativo }
    let siguiente = 1;
    const porMensaje = (id) => {
      const canal = new MessageChannel();
      canal.port1.onmessage = () => {
        canal.port1.close();
        const p = pendientes.get(id);
        if (!p) return;
        pendientes.delete(id);
        p.cb(performance.now());
      };
      canal.port2.postMessage(0);
    };
    window.requestAnimationFrame = function (cb) {
      const id = siguiente++;
      const p = { cb, nativo: 0 };
      pendientes.set(id, p);
      if (document.hidden) porMensaje(id);
      else p.nativo = raf((t) => { if (!pendientes.has(id)) return; pendientes.delete(id); cb(t); });
      return id;
    };
    window.cancelAnimationFrame = function (id) {
      const p = pendientes.get(id);
      if (!p) { caf(id); return; }
      pendientes.delete(id);
      if (p.nativo) caf(p.nativo);
    };
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) return;
      pendientes.forEach((p, id) => { if (p.nativo) { caf(p.nativo); p.nativo = 0; porMensaje(id); } });
    });
  })();

  /* ---------- configuración de pdf.js ---------- */
  const pdfjsLib = window['pdfjs-dist/build/pdf'] || window.pdfjsLib;
  G.pdfjsLib = pdfjsLib;
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';

  // Al abrir el archivo con doble clic (file://) el navegador no permite crear
  // Workers, así que cargamos el worker como script normal: pdf.js lo detecta y
  // trabaja en el hilo principal. Con servidor web usa el Worker de verdad.
  G.prepararMotor = function () {
    if (location.protocol !== 'file:') return Promise.resolve();
    if (window.pdfjsWorker) return Promise.resolve();
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'lib/pdf.worker.min.js';
      s.onload = () => resolve();
      s.onerror = () => resolve();
      document.head.appendChild(s);
    });
  };

  /* ---------- estado ---------- */
  const COLORES = ['#e0532f', '#2f6fed', '#1f9d64', '#8b5cf6', '#e0a92f', '#0ea5a5', '#d6336c', '#5c6472'];
  let contadorColor = 0;

  G.estado = {
    // Los PDF de origen son comunes a todos los tableros (cada hoja dice cuál es
    // el suyo por id): así una lectura, una revisión o una miniatura en marcha
    // sigue valiendo aunque cambies de tablero.
    fuentes: new Map(),  // id -> {id, nombre, bytes, color, paginas:[{w,h,giro}]}
    paginas: [],         // {uid, fuenteId, paqueteId, indice, giro, sellos:[], corte}
    paquetes: new Map(), // id -> {id, nombre, color}  ·  lo que entró de una vez
    seleccion: new Set(),
    firmas: [],
    firmaActiva: null,
    ancla: null,
  };

  let uidSiguiente = 1;
  G.nuevoUid = () => 'p' + uidSiguiente++;

  /* ---------- utilidades ---------- */
  G.mm = (v) => (v * 72) / 25.4;
  G.norm = (r) => ((Math.round(r / 90) * 90) % 360 + 360) % 360;
  G.escapaHtml = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  G.aColorPdf = function (hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '') ;
    if (!m) return rgb(0, 0, 0);
    const n = parseInt(m[1], 16);
    return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  };

  /** Tamaño de la página tal como se ve, ya girada. */
  G.cajaVisible = function (W, H, R) {
    return G.norm(R) % 180 === 90 ? { w: H, h: W } : { w: W, h: H };
  };

  /**
   * Convierte un punto de la página "como se ve" (origen arriba-izquierda,
   * y hacia abajo) a coordenadas PDF sin girar (origen abajo-izquierda).
   */
  G.aPuntoPdf = function (px, py, W, H, R) {
    switch (G.norm(R)) {
      case 90:  return { x: py,     y: px };
      case 180: return { x: W - px, y: py };
      case 270: return { x: W - py, y: H - px };
      default:  return { x: px,     y: H - py };
    }
  };

  /**
   * Enderezar una hoja torcida: girarla unos pocos grados alrededor de su
   * centro. «grados» va a favor del reloj, como se ve en la pantalla. Para
   * dibujarla en un lienzo de W × H devuelve la matriz que pide pdf.js, o
   * undefined si no hay nada que enderezar.
   */
  G.matrizEnderezo = function (grados, W, H) {
    if (!grados) return undefined;
    const r = (grados * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
    const cx = W / 2, cy = H / 2;
    return [co, si, -si, co, cx - co * cx + si * cy, cy - si * cx - co * cy];
  };

  /* ---------- carga de archivos ---------- */
  G.esPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  G.esImagen = (f) => /^image\/(png|jpeg|jpg|webp)$/i.test(f.type) || /\.(png|jpe?g|webp)$/i.test(f.name);

  async function imagenAPdf(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await PDFDocument.create();
    const esPng = /png/i.test(file.type) || /\.png$/i.test(file.name);
    let img;
    try {
      img = esPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    } catch (e) {
      // WebP u otros: pasamos por un canvas para convertir a PNG.
      const url = URL.createObjectURL(file);
      const bmp = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = url;
      });
      const c = document.createElement('canvas');
      c.width = bmp.naturalWidth; c.height = bmp.naturalHeight;
      c.getContext('2d').drawImage(bmp, 0, 0);
      URL.revokeObjectURL(url);
      const png = await new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
      img = await doc.embedPng(new Uint8Array(await png.arrayBuffer()));
    }
    const horizontal = img.width > img.height;
    const PW = horizontal ? 841.89 : 595.28;
    const PH = horizontal ? 595.28 : 841.89;
    const pag = doc.addPage([PW, PH]);
    const k = Math.min(PW / img.width, PH / img.height);
    const w = img.width * k, h = img.height * k;
    pag.drawImage(img, { x: (PW - w) / 2, y: (PH - h) / 2, width: w, height: h });
    return new Uint8Array(await doc.save());
  }

  /* ---------- el PDF abierto en pdf.js, que se puede dormir ----------
     Cada PDF abierto vive dos veces: sus bytes (para guardar y exportar) y
     su copia en el lector de pdf.js (para dibujar las hojas), con lo que el
     lector va guardando de cada hoja que dibuja. Con quince tableros de
     escaneos, el navegador se quedaba sin memoria: todo iba lento y armar
     un PDF podía no terminar nunca.
     Los PDF de los tableros que no se ven se «duermen»: se cierra su copia
     en el lector y se vuelve a abrir sola (unas décimas de segundo) la
     primera vez que se pide una hoja. Quien usa `fuente.doc` no se entera:
     solo se le pide `getPage`. */
  const DORMIR_SIN_USO = 30000;   // nunca se duerme lo que se usó hace menos de esto
  function docDormible(real, bytes) {
    let doc = real, abriendo = null, ultimoUso = Date.now();
    const abrir = () => {
      ultimoUso = Date.now();
      if (doc) return Promise.resolve(doc);
      if (!abriendo) {
        abriendo = pdfjsLib.getDocument({ data: bytes.slice(0), isEvalSupported: false, disableAutoFetch: true }).promise
          .then((d) => { doc = d; abriendo = null; ultimoUso = Date.now(); return d; },
            (e) => { abriendo = null; throw e; });
      }
      return abriendo;
    };
    return {
      async getPage(n) { const d = await abrir(); ultimoUso = Date.now(); return d.getPage(n); },
      get despierto() { return !!doc; },
      /** Cierra la copia del lector si nadie la usa hace rato. true si la cerró. */
      dormir(ya) {
        if (!doc || abriendo || (!ya && Date.now() - ultimoUso < DORMIR_SIN_USO)) return false;
        const d = doc;
        doc = null;
        try { d.destroy(); } catch (e) { /* ya estaba cerrado */ }
        return true;
      },
      destroy() { const d = doc; doc = null; if (d) { try { d.destroy(); } catch (e) { /* ya estaba cerrado */ } } },
    };
  }

  /**
   * Duerme el PDF `id`: cierra su copia en el lector y suelta lo que se
   * guardó de él para armar PDF y para leer escaneos. Sus bytes y sus
   * miniaturas ya dibujadas se quedan. true si soltó algo.
   */
  G.dormirFuente = function (id, ya) {
    const f = G.estado.fuentes.get(id);
    if (!f || !f.doc || !f.doc.dormir) return false;
    const durmio = f.doc.dormir(ya);
    if (durmio) {
      cacheDocsPdfLib.delete(id);
      if (G.soltarCopiasLectura) G.soltarCopiasLectura([id]);
    }
    return durmio;
  };

  /**
   * Añade archivos al taller. Devuelve {fuentes:[], paginas:[], errores:[]}
   */
  G.cargarArchivos = async function (files, alProgresar) {
    const nuevasFuentes = [];
    const nuevasPaginas = [];
    const errores = [];
    const lista = Array.from(files);

    for (let i = 0; i < lista.length; i++) {
      const file = lista[i];
      if (alProgresar) alProgresar(`Leyendo ${file.name} (${i + 1}/${lista.length})…`);
      try {
        let bytes;
        if (G.esPdf(file)) {
          bytes = new Uint8Array(await file.arrayBuffer());
        } else if (G.esImagen(file)) {
          bytes = await imagenAPdf(file);
        } else if (G.esOffice && G.esOffice(file)) {
          // Word y Excel se convierten aquí mismo, sin salir del navegador
          bytes = await G.officeAPdf(file, alProgresar);
        } else if (G.esOfficeNoLeible && G.esOfficeNoLeible(file)) {
          errores.push(`${file.name}: ese formato de Office no se puede convertir `
            + 'aquí. Ábrelo en Office y guárdalo como PDF.');
          continue;
        } else {
          errores.push(`${file.name}: formato no admitido`);
          continue;
        }

        const doc = await pdfjsLib.getDocument({
          data: bytes.slice(0),
          isEvalSupported: false,
          disableAutoFetch: true,
        }).promise;

        // Los tamaños de página se piden por lotes en paralelo: de a una,
        // un expediente largo tardaba varios segundos en abrirse.
        const metas = new Array(doc.numPages);
        const LOTE = 16;
        for (let desde = 0; desde < doc.numPages; desde += LOTE) {
          const hasta = Math.min(doc.numPages, desde + LOTE);
          const pedidos = [];
          for (let p = desde + 1; p <= hasta; p++) pedidos.push(doc.getPage(p));
          (await Promise.all(pedidos)).forEach((pag, k) => {
            const v = pag.view; // [x0,y0,x1,y1] del CropBox
            metas[desde + k] = {
              w: Math.abs(v[2] - v[0]),
              h: Math.abs(v[3] - v[1]),
              giro: G.norm(pag.rotate || 0),
            };
          });
          if (alProgresar && doc.numPages > 40) {
            alProgresar(`Leyendo ${file.name}: ${hasta} de ${doc.numPages} páginas…`);
          }
        }

        const id = 'f' + (G.estado.fuentes.size + nuevasFuentes.length + 1) + '-' + Date.now().toString(36)
          + Math.random().toString(36).slice(2, 5);
        const fuente = {
          id,
          nombre: file.name.replace(/\.[^.]+$/, ''),
          nombreCompleto: file.name,
          bytes,
          doc: docDormible(doc, bytes),
          color: COLORES[contadorColor++ % COLORES.length],
          paginas: metas,
        };
        nuevasFuentes.push(fuente);

        metas.forEach((m, idx) => {
          nuevasPaginas.push({
            uid: G.nuevoUid(),
            fuenteId: id,
            indice: idx,
            giro: m.giro,
            sellos: [],
            corte: false,
          });
        });
      } catch (e) {
        console.error(e);
        errores.push(`${file.name}: ${e && e.message ? e.message : 'no se pudo leer'}`);
      }
    }
    return { fuentes: nuevasFuentes, paginas: nuevasPaginas, errores };
  };

  /** Vuelve a poner en pie los PDF de un expediente guardado. */
  G.restaurarFuentes = async function (fuentes) {
    await G.prepararMotor();
    G.olvidarDocs();
    for (const f of fuentes) {
      // Si otro tablero ya la tiene abierta, se usa esa: volver a abrirla
      // dejaba el documento anterior de pdf.js ocupando memoria sin dueño.
      if (G.estado.fuentes.has(f.id)) continue;
      const doc = await pdfjsLib.getDocument({
        data: f.bytes.slice(0),
        isEvalSupported: false,
        disableAutoFetch: true,
      }).promise;
      G.estado.fuentes.set(f.id, {
        id: f.id,
        nombre: f.nombre,
        nombreCompleto: f.nombreCompleto,
        bytes: f.bytes,
        color: f.color,
        paginas: f.paginas,
        doc: docDormible(doc, f.bytes),
      });
    }
  };

  /* ---------- miniaturas ---------- */
  /**
   * La miniatura se dibuja al detalle que haga falta según el zoom y la
   * densidad de la pantalla. Con un solo tamaño fijo, al ampliar las hojas
   * el texto se veía como una mancha: era un bitmap pequeño estirado.
   */
  G.NIVELES_MINI = [300, 620, 1000, 1500, 2100, 2900];

  G.nivelPara = function (anchoCSS) {
    const necesario = (anchoCSS || 180) * (window.devicePixelRatio || 1);
    for (const n of G.NIVELES_MINI) if (n >= necesario) return n;
    return G.NIVELES_MINI[G.NIVELES_MINI.length - 1];
  };

  const cacheMini = new Map();      // clave -> {url, peso}
  const TOPE_CACHE = 72 * 1024 * 1024;
  let pesoCache = 0;

  function leerCache(clave) {
    const v = cacheMini.get(clave);
    if (!v) return null;
    cacheMini.delete(clave);        // reinsertar = marcarla como reciente
    cacheMini.set(clave, v);
    return v.url;
  }

  function guardarCache(clave, url) {
    const peso = Math.round(url.length * 0.75);
    cacheMini.set(clave, { url, peso });
    pesoCache += peso;
    while (pesoCache > TOPE_CACHE && cacheMini.size > 1) {
      const vieja = cacheMini.keys().next().value;
      pesoCache -= cacheMini.get(vieja).peso;
      cacheMini.delete(vieja);
    }
  }

  const clave = (pagina, nivel) =>
    `${pagina.fuenteId}:${pagina.indice}:${G.norm(pagina.giro)}:${pagina.enderezo || 0}:${nivel}`;

  /** La mejor versión ya dibujada que no pase del nivel pedido, o null. */
  G.miniaturaCacheada = function (pagina, nivelTope) {
    for (let i = G.NIVELES_MINI.length - 1; i >= 0; i--) {
      const n = G.NIVELES_MINI[i];
      if (n > nivelTope) continue;
      const url = leerCache(clave(pagina, n));
      if (url) return url;
    }
    return null;
  };

  /* ---------- miniatura rápida de una hoja escaneada ----------
     Una hoja escaneada es una foto de la página. Para dibujar su miniatura,
     pdf.js descomprime la foto ENTERA (a 300 ppp, con su propio decodificador,
     lento) y luego la achica: unos 350 ms por hoja. El navegador sabe
     descomprimir un JPEG ya en chico, y mucho más rápido (unos 80 ms).

     Solo se hace cuando la hoja no tiene NADA más que fotos JPEG corrientes
     (y, como mucho, texto invisible, el de «Hacer buscables»): nada de texto
     visible, rayas, rellenos, recortes, formularios ni anotaciones. Ante
     cualquier otra cosa, o ante la duda, se dibuja con pdf.js como siempre,
     para que la miniatura nunca salga distinta de la hoja. */
  const ORDENES_DE_ESTADO = new Set(['q', 'Q', 'cm', 'w', 'J', 'j', 'M', 'd', 'ri', 'i',
    'g', 'G', 'rg', 'RG', 'k', 'K', 'cs', 'CS', 'sc', 'SC', 'scn', 'SCN',
    'BT', 'ET', 'Tc', 'Tw', 'Tz', 'TL', 'Tf', 'Tr', 'Ts', 'Td', 'TD', 'Tm', 'T*', 'BX', 'EX', 'BMC', 'BDC', 'EMC', 'MP', 'DP']);
  const ORDENES_DE_TEXTO = new Set(['Tj', 'TJ', "'", '"']);

  /** ¿Es una foto JPEG que el navegador dibuja igual que pdf.js? */
  function jpegCorriente(context, obj) {
    if (!(obj instanceof PDFRawStream)) return false;
    const d = obj.dict;
    let filtro = context.lookup(d.get(PDFName.of('Filter')));
    if (filtro instanceof PDFArray) filtro = filtro.size() === 1 ? context.lookup(filtro.get(0)) : null;
    if (nombreDe(filtro) !== 'DCTDecode') return false;
    if (d.get(PDFName.of('SMask')) || d.get(PDFName.of('Mask')) || d.get(PDFName.of('Decode')) || d.get(PDFName.of('ImageMask'))) return false;
    if (numeroDe(context, d.get(PDFName.of('BitsPerComponent'))) !== 8) return false;
    const cs = context.lookup(d.get(PDFName.of('ColorSpace')));
    const n = nombreDe(cs);
    if (n === 'DeviceGray' || n === 'DeviceRGB') return true;
    if (cs instanceof PDFArray && nombreDe(context.lookup(cs.get(0))) === 'ICCBased') {
      const icc = context.lookup(cs.get(1));
      const k = icc instanceof PDFStream ? numeroDe(context, icc.dict.get(PDFName.of('N'))) : 0;
      return k === 1 || k === 3;
    }
    return false;
  }

  /** Las fotos de la hoja y dónde van, si la hoja no es más que eso; si no, null. */
  async function soloFotos(pagina) {
    const src = await docPdfLib(pagina.fuenteId);
    const ctx = src.context;
    const nodo = src.getPage(pagina.indice).node;
    const anot = ctx.lookup(nodo.get(PDFName.of('Annots')));
    if (anot instanceof PDFArray && anot.size()) return null;
    const res = ctx.lookup(nodo.Resources());
    const xo = res instanceof PDFDict ? ctx.lookup(res.get(PDFName.of('XObject'))) : null;
    const c = nodo.Contents();
    const flujos = c instanceof PDFArray ? c.asArray().map((r) => ctx.lookup(r)) : [c];
    const fotos = [];
    let ctm = [1, 0, 0, 1, 0, 0], modo = 0, vale = true;
    const pila = [];
    for (const f of flujos) {
      if (!f || !vale) break;
      leerOrdenes(bytesDeFlujo(f), (op, a) => {
        if (!vale) return;
        if (op === 'q') pila.push(ctm);
        else if (op === 'Q') ctm = pila.length ? pila.pop() : [1, 0, 0, 1, 0, 0];
        else if (op === 'cm') {
          if (a.length < 6 || !a.slice(-6).every((x) => typeof x === 'number')) { vale = false; return; }
          ctm = porMatriz(a.slice(-6), ctm);
        } else if (op === 'Tr') modo = typeof a[a.length - 1] === 'number' ? a[a.length - 1] : 0;
        else if (ORDENES_DE_TEXTO.has(op)) { if (modo !== 3) vale = false; }   // texto que se ve
        else if (op === 'Do') {
          const ref = xo instanceof PDFDict && a.length && a[a.length - 1] && a[a.length - 1].nombre
            ? xo.get(PDFName.of(a[a.length - 1].nombre)) : null;
          const obj = ref ? ctx.lookup(ref) : null;
          if (!(obj instanceof PDFStream) || obj.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image') || !jpegCorriente(ctx, obj)) { vale = false; return; }
          fotos.push({ obj, m: ctm.slice() });
        } else if (!ORDENES_DE_ESTADO.has(op)) vale = false;   // rayas, rellenos, recortes, formularios…
      });
    }
    return vale && fotos.length ? fotos : null;
  }

  /** Dibuja la miniatura por el camino rápido. false si no se puede. */
  async function miniaturaRapida(pagina, vp, lienzo) {
    let fotos;
    try { fotos = await soloFotos(pagina); } catch (e) { return false; }
    if (!fotos) return false;
    const bmps = [];
    try {
      for (const f of fotos) {
        const w = Math.max(1, Math.round(Math.hypot(f.m[0], f.m[1]) * vp.scale));
        const h = Math.max(1, Math.round(Math.hypot(f.m[2], f.m[3]) * vp.scale));
        bmps.push(await createImageBitmap(new Blob([f.obj.contents], { type: 'image/jpeg' }),
          { resizeWidth: w, resizeHeight: h, resizeQuality: 'high', imageOrientation: 'none' }));
      }
    } catch (e) { bmps.forEach((b) => b.close()); return false; }
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    const endereza = G.matrizEnderezo(pagina.enderezo, lienzo.width, lienzo.height);
    ctx.setTransform(...(endereza || [1, 0, 0, 1, 0, 0]));
    ctx.transform(...vp.transform);
    ctx.imageSmoothingQuality = 'high';
    fotos.forEach((f, i) => {
      ctx.save();
      ctx.transform(...f.m);
      ctx.transform(1, 0, 0, -1, 0, 1);   // la foto va de arriba abajo; el PDF, al revés
      ctx.drawImage(bmps[i], 0, 0, 1, 1);
      ctx.restore();
      bmps[i].close();
    });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return true;
  }
  G.miniaturaRapida = miniaturaRapida;   // para las pruebas

  let enCola = 0;
  const cola = [];

  // Con worker propio se pueden dibujar varias a la vez; en hilo principal
  // (al abrir el archivo con doble clic) conviene no atorar la interfaz.
  const limiteCola = () => (window.pdfjsWorker ? 2 : 4);

  // Primero lo que se está viendo: una miniatura pedida al pasar por una
  // hoja que ya salió de la pantalla no le quita el turno a las que están
  // a la vista. Si cuando le toca ya no hace falta, se descarta (quien la
  // pidió la vuelve a pedir cuando la hoja vuelva a verse).
  const FUERA = 'fuera de vista';
  let pausas = 0;
  /** Mientras se arma un PDF, no se empiezan miniaturas nuevas (se pueden anidar). */
  G.pausarMiniaturas = function (si) {
    pausas = Math.max(0, pausas + (si ? 1 : -1));
    if (!pausas) siguienteDeCola();
  };
  /** Al cancelar un PDF que se quedó parado: las miniaturas siguen ya, sin esperarlo. */
  G.reanudarMiniaturas = function () { pausas = 0; siguienteDeCola(); };
  function siguienteDeCola() {
    if (pausas) return;
    while (enCola < limiteCola() && cola.length) {
      let i = cola.findIndex((t) => !t.vigente || t.vigente() === 'ya');
      if (i < 0) i = cola.findIndex((t) => t.vigente() !== false);
      if (i < 0) { cola.splice(0).forEach((t) => t.descartar()); return; }
      const [t] = cola.splice(i, 1);
      enCola++;
      t.correr().finally(() => { enCola--; siguienteDeCola(); });
    }
  }

  function encolar(fn, vigente) {
    return new Promise((res, rej) => {
      cola.push({ vigente, correr: () => fn().then(res, rej), descartar: () => rej(new Error(FUERA)) });
      siguienteDeCola();
    });
  }
  G.MINI_FUERA = FUERA;

  /**
   * La miniatura de una hoja. `vigente`, si se da, dice si todavía hace
   * falta: 'ya' (está a la vista, va primero), true (cerca) o false (lejos:
   * se descarta).
   */
  G.miniatura = function (pagina, nivel, vigente) {
    const fuente = G.estado.fuentes.get(pagina.fuenteId);
    if (!fuente) return Promise.reject(new Error('fuente ausente'));
    const n = nivel || G.NIVELES_MINI[0];
    const k = clave(pagina, n);
    const ya = leerCache(k);
    if (ya) return Promise.resolve(ya);

    return encolar(async () => {
      const otra = leerCache(k);
      if (otra) return otra;
      const pag = await fuente.doc.getPage(pagina.indice + 1);
      const base = pag.getViewport({ scale: 1, rotation: G.norm(pagina.giro) });
      const vp = pag.getViewport({ scale: n / base.width, rotation: G.norm(pagina.giro) });
      const lienzo = document.createElement('canvas');
      lienzo.width = Math.max(1, Math.floor(vp.width));
      lienzo.height = Math.max(1, Math.floor(vp.height));
      if (!(await miniaturaRapida(pagina, vp, lienzo))) {
        const ctx = lienzo.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, lienzo.width, lienzo.height);
        await pag.render({ canvasContext: ctx, viewport: vp,
          transform: G.matrizEnderezo(pagina.enderezo, lienzo.width, lienzo.height) }).promise;
      }
      // más calidad en los niveles altos: ahí es donde se va a leer el texto
      const url = lienzo.toDataURL('image/jpeg', n >= 620 ? 0.9 : 0.85);
      guardarCache(k, url);
      return url;
    }, vigente);
  };

  /**
   * Render de una página a canvas, en grande (para el editor de firma / recorte).
   * `doc`: otra copia abierta del mismo PDF (el lector de escaneos dibuja con las suyas,
   * cada una en su hilo, para no hacer fila detrás de la pantalla).
   */
  G.renderGrande = async function (pagina, anchoMax, doc) {
    const fuente = G.estado.fuentes.get(pagina.fuenteId);
    const pag = await (doc || fuente.doc).getPage(pagina.indice + 1);
    const base = pag.getViewport({ scale: 1, rotation: G.norm(pagina.giro) });
    const escala = Math.min(anchoMax / base.width, 3500 / base.width);
    const vp = pag.getViewport({ scale: escala, rotation: G.norm(pagina.giro) });
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.floor(vp.width);
    lienzo.height = Math.floor(vp.height);
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    await pag.render({ canvasContext: ctx, viewport: vp,
      transform: G.matrizEnderezo(pagina.enderezo, lienzo.width, lienzo.height) }).promise;
    return lienzo;
  };

  /**
   * Un trozo de la hoja dibujado en grande: `f` ({x0,y0,x1,y1}, fracciones de
   * la hoja como se ve) a `escala` píxeles por punto. Un PDF dibujado (no una
   * foto) sale nítido a cualquier tamaño, así que una letra de 5 puntos se
   * puede mirar como si fuera de 40.
   */
  G.renderZona = async function (pagina, f, escala) {
    const fuente = G.estado.fuentes.get(pagina.fuenteId);
    const pag = await fuente.doc.getPage(pagina.indice + 1);
    const giro = G.norm(pagina.giro);
    const base = pag.getViewport({ scale: 1, rotation: giro });
    const x = Math.floor(f.x0 * base.width * escala), y = Math.floor(f.y0 * base.height * escala);
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.max(1, Math.min(4000, Math.ceil(f.x1 * base.width * escala) - x));
    lienzo.height = Math.max(1, Math.min(4000, Math.ceil(f.y1 * base.height * escala) - y));
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    const vp = pag.getViewport({ scale: escala, rotation: giro, offsetX: -x, offsetY: -y });
    await pag.render({ canvasContext: ctx, viewport: vp }).promise;
    return lienzo;
  };

  /* ---------- posiciones 3x3 ---------- */
  // códigos: [a|c|b][i|c|d]  (arriba/centro/abajo  ·  izquierda/centro/derecha)
  G.CODIGOS_POS = ['ai', 'ac', 'ad', 'ci', 'cc', 'cd', 'bi', 'bc', 'bd'];

  /** Devuelve el punto de anclaje en la caja visible, en puntos. */
  G.puntoPorCodigo = function (codigo, caja, margen) {
    const v = codigo[0], h = codigo[1];
    const x = h === 'i' ? margen : h === 'd' ? caja.w - margen : caja.w / 2;
    const y = v === 'a' ? margen : v === 'b' ? caja.h - margen : caja.h / 2;
    return { x, y, alineaH: h, alineaV: v };
  };

  /* ---------- construcción del PDF final ---------- */
  const cacheDocsPdfLib = new Map();

  /**
   * Espera `promesa`, pero no más de `ms`: si no llega, falla con «tarde»
   * (y llama a `alVencer`, para cancelar lo que quedó corriendo). Armar un
   * PDF depende del lector de pdf.js, y si este se atasca —sin memoria, o
   * con una hoja que no sabe dibujar— la espera no terminaba nunca.
   */
  function conTope(promesa, ms, alVencer) {
    let reloj;
    const tarde = new Promise((_, no) => {
      reloj = setTimeout(() => { try { if (alVencer) alVencer(); } catch (e) { /* nada que cancelar */ } no(new Error('tarde')); }, ms);
    });
    return Promise.race([promesa, tarde]).finally(() => clearTimeout(reloj));
  }
  G.conTope = conTope;
  // cuánto se espera al lector, por hoja; las pruebas los bajan
  G.topesExportar = { texto: 20000, dibujo: 90000 };

  async function docPdfLib(fuenteId) {
    if (cacheDocsPdfLib.has(fuenteId)) return cacheDocsPdfLib.get(fuenteId);
    const fuente = G.estado.fuentes.get(fuenteId);
    const d = await PDFDocument.load(fuente.bytes, { ignoreEncryption: true });
    cacheDocsPdfLib.set(fuenteId, d);
    return d;
  }
  G.olvidarDocs = () => { cacheDocsPdfLib.clear(); cacheFotos.clear(); };

  /* =========================================================
     ALIGERAR · bajar el peso del PDF sin perder hojas
     Los expedientes escaneados pesan por las imágenes, no por el texto.
     Se vuelven a dibujar esas hojas a menos resolución; las que llevan
     texto de verdad se copian tal cual, para no quedarse sin él.
     ========================================================= */
  G.PESOS = {
    original: null,
    ligero: { ppp: 150, calidad: 0.72, tambienConTexto: false },
    // Mínimo: el más chico que se sigue leyendo. Antes bajaba TODO a 100 ppp
    // y volvía foto hasta las hojas de texto: salían borrosas, a veces sin
    // poder leerse, y además pesaban MÁS que su texto (una hoja de texto
    // ocupa 3 KB; su foto, 50). Ahora las hojas con texto se copian tal
    // cual (solo se achican sus imágenes) y las escaneadas se limpian como
    // hace un escáner en modo «documento»: el papel queda blanco y la tinta
    // más firme. El papel blanco no pesa nada en JPEG, así que se puede ir a
    // 120 ppp y apretar más la compresión sin que las letras se deshagan:
    // pesa lo mismo que antes y la letra chica se lee.
    minimo: { ppp: 120, calidad: 0.5, tambienConTexto: false, limpiar: true },
    // Blanco y negro: las hojas escaneadas a un bit. Las que llevan texto
    // de verdad NO se tocan —pesan poco y rasterizarlas sería perder el
    // texto—, así que este modo es a la vez el más chico y el que menos
    // pierde de los tres.
    bn: { ppp: 200, bn: true, tambienConTexto: false },
  };

  /** ¿La hoja lleva texto de verdad, o es una foto de un papel? */
  const cacheTexto = new Map();
  G.tieneTexto = async function (pagina) {
    const k = pagina.fuenteId + ':' + pagina.indice;
    if (cacheTexto.has(k)) return cacheTexto.get(k);
    let r = false;
    try {
      const fuente = G.estado.fuentes.get(pagina.fuenteId);
      const tc = await conTope((async () => {
        const pag = await fuente.doc.getPage(pagina.indice + 1);
        return pag.getTextContent();
      })(), G.topesExportar.texto);
      const letras = tc.items.reduce((n, it) => n + String(it.str || '').replace(/\s/g, '').length, 0);
      // un par de letras sueltas puede ser basura del escáner; 20 ya es texto
      r = letras >= 20;
    } catch (e) {
      // ante la duda, no se toca; si fue por tardar, se vuelve a mirar otra vez
      if (e && e.message === 'tarde') return true;
      r = true;
    }
    cacheTexto.set(k, r);
    return r;
  };
  G.olvidarTexto = () => cacheTexto.clear();


  /* ---------- blanco y negro: lo más chico sin volver la hoja ilegible ----

     Un expediente escaneado pesa por las fotos de sus hojas, y una foto a
     color de un papel con letras negras es casi todo información que no
     hace falta. Guardada a UN BIT —cada píxel es tinta o papel— y
     comprimida sin pérdida, una hoja A4 a 200 ppp ocupa unos 30 KB: la
     mitad que la misma hoja a 100 ppp en color, y al doble de resolución,
     así que además se lee mejor.

     Lo delicado es decidir qué es tinta. Un umbral único no vale: las
     hojas escaneadas tienen sombras, y una cabecera de color saldría
     entera negra. Se hacen dos cosas:

       · el papel se mide POR ZONAS, en bloques, y se interpola entre
         ellos, de modo que cada trozo de hoja se compara con el papel que
         tiene al lado y no con el de la esquina opuesta;
       · y se exige CONTRASTE: en una zona lisa —una banda de color, un
         sombreado— no hay letra por mucho que sea más oscura que el papel.

     Las hojas que son una FOTO de verdad no pasan por aquí: a un bit se
     destrozan, así que se guardan como las demás.                        */

  /** Media y desviación de cualquier ventana, en tiempo constante. */
  function integrales(gris, W, H) {
    const W1 = W + 1;
    const S = new Float64Array(W1 * (H + 1));
    const S2 = new Float64Array(W1 * (H + 1));
    for (let y = 0; y < H; y++) {
      let f = 0, f2 = 0;
      for (let x = 0; x < W; x++) {
        const v = gris[y * W + x];
        f += v; f2 += v * v;
        S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + f;
        S2[(y + 1) * W1 + x + 1] = S2[y * W1 + x + 1] + f2;
      }
    }
    return (x0, y0, x1, y1) => {
      const n = (x1 - x0 + 1) * (y1 - y0 + 1);
      const su = S[(y1 + 1) * W1 + x1 + 1] - S[y0 * W1 + x1 + 1] - S[(y1 + 1) * W1 + x0] + S[y0 * W1 + x0];
      const su2 = S2[(y1 + 1) * W1 + x1 + 1] - S2[y0 * W1 + x1 + 1] - S2[(y1 + 1) * W1 + x0] + S2[y0 * W1 + x0];
      const m = su / n;
      return { media: m, desv: Math.sqrt(Math.max(0, su2 / n - m * m)) };
    };
  }

  const BN = { umbral: 0.78, desvMinima: 10, medioTono: 0.38 };

  /**
   * Pasa la hoja a un bit. Devuelve null si la hoja parece una fotografía,
   * para que se guarde por el camino de siempre.
   */
  function aBlancoYNegro(img, W, H, ppp) {
    const gris = new Uint8Array(W * H);
    let medios = 0;
    for (let i = 0, j = 0; i < gris.length; i++, j += 4) {
      const v = (img[j] * 299 + img[j + 1] * 587 + img[j + 2] * 114) / 1000;
      gris[i] = v;
      if (v > 60 && v < 200) medios++;
    }
    // una hoja de papel escrito es casi todo blanco con unas pocas letras;
    // si más de un tercio son medios tonos, esto es una foto
    if (medios > gris.length * BN.medioTono) return null;

    // el papel de cada zona
    const B = Math.max(16, Math.round(ppp / 6));
    const bx = Math.ceil(W / B), by = Math.ceil(H / B);
    const fondo = new Float32Array(bx * by);
    for (let cy = 0; cy < by; cy++) {
      for (let cx = 0; cx < bx; cx++) {
        const m = [];
        for (let y = cy * B; y < Math.min(H, (cy + 1) * B); y += 2) {
          for (let x = cx * B; x < Math.min(W, (cx + 1) * B); x += 2) m.push(gris[y * W + x]);
        }
        m.sort((a, b) => a - b);
        fondo[cy * bx + cx] = m.length ? m[Math.floor(m.length * 0.85)] : 255;
      }
    }
    const orden = Array.from(fondo).sort((a, b) => a - b);
    const papel = orden[Math.floor(orden.length * 0.75)] || 255;
    const fondoEn = (x, y) => {
      const fx = x / B - 0.5, fy = y / B - 0.5;
      const x0 = Math.max(0, Math.min(bx - 1, Math.floor(fx)));
      const y0 = Math.max(0, Math.min(by - 1, Math.floor(fy)));
      const x1 = Math.min(bx - 1, x0 + 1), y1 = Math.min(by - 1, y0 + 1);
      const tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
      const a = fondo[y0 * bx + x0] * (1 - tx) + fondo[y0 * bx + x1] * tx;
      const b = fondo[y1 * bx + x0] * (1 - tx) + fondo[y1 * bx + x1] * tx;
      return a * (1 - ty) + b * ty;
    };

    const ventana = integrales(gris, W, H);
    const rad = Math.max(4, Math.round(ppp / 24));
    const anchoBytes = Math.ceil(W / 8);
    const bits = new Uint8Array(anchoBytes * H).fill(0xFF);   // todo papel
    for (let y = 0; y < H; y++) {
      const y0 = Math.max(0, y - rad), y1 = Math.min(H - 1, y + rad);
      for (let x = 0; x < W; x++) {
        const f = Math.max(papel * 0.45, fondoEn(x, y));
        if (gris[y * W + x] > f * BN.umbral) continue;        // claro: papel
        const x0 = Math.max(0, x - rad), x1 = Math.min(W - 1, x + rad);
        if (ventana(x0, y0, x1, y1).desv <= BN.desvMinima) continue;   // zona lisa
        bits[y * anchoBytes + (x >> 3)] &= ~(0x80 >> (x & 7));         // tinta
      }
    }
    return bits;
  }

  /** Comprime sin pérdida, como manda el formato para una imagen a un bit. */
  async function desinflar(bytes) {
    const cs = new CompressionStream('deflate');
    const w = cs.writable.getWriter();
    w.write(bytes); w.close();
    return new Uint8Array(await new Response(cs.readable).arrayBuffer());
  }

  /** La hoja a un bit, lista para meter en el PDF; null si es una foto. */
  /**
   * Dibuja la hoja para aligerarla, sin esperar para siempre: si el lector
   * no termina a tiempo se cancela y falla (quien llama copia la hoja tal
   * cual). Al terminar, el lector suelta lo que guardó de la hoja: una foto
   * de 300 ppp ya descomprimida ocupa decenas de MB, y de hoja en hoja eso
   * se iba sumando.
   */
  async function dibujarConTope(pag, params, lienzo) {
    const tarea = pag.render(params);
    try {
      await conTope(tarea.promise, G.topesExportar.dibujo, () => tarea.cancel());
    } catch (e) {
      lienzo.width = lienzo.height = 0;
      throw e;
    } finally {
      try { pag.cleanup(); } catch (e) { /* sigue dibujando otra cosa: ya se soltará */ }
    }
  }

  async function hojaEnUnBit(pagina, ppp) {
    if (typeof CompressionStream !== 'function') return null;
    const fuente = G.estado.fuentes.get(pagina.fuenteId);
    const pag = await conTope(fuente.doc.getPage(pagina.indice + 1), G.topesExportar.texto);
    const base = pag.getViewport({ scale: 1, rotation: 0 });
    const escala = escalaSegura(base, ppp);
    ppp = escala * 72;
    const vp = pag.getViewport({ scale: escala, rotation: 0 });
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.max(1, Math.floor(vp.width));
    lienzo.height = Math.max(1, Math.floor(vp.height));
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    await dibujarConTope(pag, { canvasContext: ctx, viewport: vp }, lienzo);
    const W = lienzo.width, H = lienzo.height;
    const img = ctx.getImageData(0, 0, W, H).data;
    lienzo.width = lienzo.height = 0;
    const bits = aBlancoYNegro(img, W, H, ppp);
    if (!bits) return null;
    return { datos: await desinflar(bits), W, H, ancho: base.width, alto: base.height, x: pag.view[0], y: pag.view[1] };
  }

  /** Mete la imagen de un bit en la hoja, a pelo: pdf-lib solo sabe de
   *  JPEG y PNG, y lo que hace falta aquí es un flujo con su diccionario. */
  function refUnBit(salida, bn) {
    const dic = salida.context.obj({
      Type: 'XObject', Subtype: 'Image', Width: bn.W, Height: bn.H,
      ColorSpace: 'DeviceGray', BitsPerComponent: 1,
      Filter: 'FlateDecode', Length: bn.datos.length,
    });
    return salida.context.register(PDFRawStream.of(dic, bn.datos));
  }
  function dibujarUnBit(salida, hoja, bn) {
    const nombre = hoja.node.newXObject('Image', refUnBit(salida, bn));
    hoja.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(bn.ancho, 0, 0, bn.alto, 0, 0),
      drawObject(nombre),
      popGraphicsState(),
    );
  }

  /**
   * Lienzo a JPEG sin congelar la pantalla: toBlob comprime fuera del hilo
   * de la página (toDataURL lo hacía dentro y, además, pasaba por un texto
   * en base64 de varios MB por hoja).
   */
  G.lienzoAJpeg = function (lienzo, calidad) {
    return new Promise((listo, mal) => {
      try {
        lienzo.toBlob((b) => {
          if (!b) { mal(new Error('el navegador no pudo comprimir la imagen')); return; }
          b.arrayBuffer().then((ab) => listo(new Uint8Array(ab)), mal);
        }, 'image/jpeg', calidad);
      } catch (e) { mal(e); }
    });
  };

  /**
   * Una hoja enorme (un plano A0, un panorámico) a la resolución pedida da un
   * lienzo de cientos de MB: el navegador se quedaba sin memoria y el armado
   * se trababa. Se limita lo que ocupa; una hoja normal no se toca.
   */
  const PIXELES_MAX = 20e6;
  function escalaSegura(base, ppp) {
    const k = ppp / 72;
    const px = base.width * base.height * k * k;
    return px > PIXELES_MAX ? k * Math.sqrt(PIXELES_MAX / px) : k;
  }

  /** Vuelve a dibujar la hoja a la resolución pedida y la devuelve en JPEG.
   *  Con `limpiar`, si es papel escrito se le blanquea el papel. */
  async function hojaEnJpeg(pagina, ppp, calidad, limpiar) {
    const fuente = G.estado.fuentes.get(pagina.fuenteId);
    const pag = await conTope(fuente.doc.getPage(pagina.indice + 1), G.topesExportar.texto);
    // sin girar: el giro lo pone después setRotation, igual que en la copia
    const base = pag.getViewport({ scale: 1, rotation: 0 });
    const escala = escalaSegura(base, ppp);
    ppp = escala * 72;
    const vp = pag.getViewport({ scale: escala, rotation: 0 });
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.max(1, Math.floor(vp.width));
    lienzo.height = Math.max(1, Math.floor(vp.height));
    const ctx = lienzo.getContext('2d', limpiar ? { willReadFrequently: true } : undefined);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    await dibujarConTope(pag, { canvasContext: ctx, viewport: vp }, lienzo);
    if (limpiar) limpiarLienzo(ctx, lienzo.width, lienzo.height, ppp);
    let bytes;
    try { bytes = await G.lienzoAJpeg(lienzo, calidad); }
    finally { lienzo.width = lienzo.height = 0; }   // suelta la memoria del lienzo
    return { bytes, ancho: base.width, alto: base.height, x: pag.view[0], y: pag.view[1] };
  }

  /* ---------- papel limpio: lo que hace un escáner en modo «documento» ----

     Una hoja escaneada pesa, sobre todo, por su PAPEL: el gris, el
     amarillento, las sombras y el grano. Es información que no sirve y que
     el JPEG guarda con cuidado, y además le quita contraste a la letra, que
     a poca resolución se emborrona. Aquí el papel de cada zona se mide y se
     lleva a blanco (dividiendo cada píxel por el papel que tiene alrededor,
     así una sombra en el borde también desaparece), y lo que ya era casi
     papel se vuelve blanco del todo. La tinta conserva su color —la firma
     azul sigue azul, el sello rojo sigue rojo— y queda más oscura.

     Una hoja que es una FOTO no es papel: se deja como está. */
  function limpiarLienzo(ctx, W, H, ppp) {
    const datos = ctx.getImageData(0, 0, W, H);
    if (limpiarPapel(datos.data, W, H, ppp)) ctx.putImageData(datos, 0, 0);
  }

  let curva = null;
  function curvaTinta() {
    if (!curva) {
      curva = new Uint8Array(256);
      for (let v = 0; v < 256; v++) curva[v] = Math.round(255 * Math.pow(v / 255, 1.5));
    }
    return curva;
  }

  /** Blanquea el papel de `img` (RGBA, en su sitio). false si es una foto. */
  function limpiarPapel(img, W, H, ppp) {
    const N = W * H;
    const gris = new Uint8Array(N);
    let medios = 0;
    for (let i = 0, j = 0; i < N; i++, j += 4) {
      const v = (img[j] * 77 + img[j + 1] * 150 + img[j + 2] * 29) >> 8;
      gris[i] = v;
      if (v > 60 && v < 200) medios++;
    }
    // el mismo criterio que el blanco y negro: papel escrito es casi todo claro
    if (medios > N * BN.medioTono) return false;

    // el papel de cada zona: el tono claro que más abunda en ella
    const B = Math.max(16, Math.round(ppp / 5));
    const bx = Math.ceil(W / B), by = Math.ceil(H / B);
    const fondo = new Float32Array(bx * by);
    const hist = new Uint32Array(256);
    for (let cy = 0; cy < by; cy++) {
      for (let cx = 0; cx < bx; cx++) {
        hist.fill(0);
        let n = 0;
        const yf = Math.min(H, (cy + 1) * B), xf = Math.min(W, (cx + 1) * B);
        for (let y = cy * B; y < yf; y += 2) {
          for (let x = cx * B; x < xf; x += 2) { hist[gris[y * W + x]]++; n++; }
        }
        // el 85 % más oscuro queda debajo: lo de arriba es papel aunque haya letra
        let falta = n * 0.85, v = 0;
        while (v < 255 && (falta -= hist[v]) > 0) v++;
        fondo[cy * bx + cx] = v;
      }
    }
    const orden = Array.from(fondo).sort((a, b) => a - b);
    const papel = orden[Math.floor(orden.length * 0.75)] || 255;
    // papel muy oscuro: no es una hoja escaneada normal (un negativo, una foto oscura)
    if (papel < 110) return false;
    // una zona mucho más oscura que el papel no es papel: una foto pegada, un
    // recuadro de color. Para no «blanquearla», se toma el papel de la hoja.
    for (let k = 0; k < fondo.length; k++) if (fondo[k] < papel * 0.7) fondo[k] = papel;

    // lo que ya es casi papel (el grano, la sombra leve) pasa a blanco del
    // todo, y la tinta se oscurece un poco: a poca resolución la letra fina
    // se aclara al achicarse, y así vuelve a leerse
    const CORTE = 0.86;
    const tinta = curvaTinta();
    const fila = new Float32Array(W);
    for (let y = 0; y < H; y++) {
      const fy = y / B - 0.5;
      const y0 = Math.max(0, Math.min(by - 1, Math.floor(fy))), y1 = Math.min(by - 1, y0 + 1);
      const ty = Math.max(0, Math.min(1, fy - y0));
      for (let x = 0; x < W; x++) {
        const fx = x / B - 0.5;
        const x0 = Math.max(0, Math.min(bx - 1, Math.floor(fx))), x1 = Math.min(bx - 1, x0 + 1);
        const tx = Math.max(0, Math.min(1, fx - x0));
        const a = fondo[y0 * bx + x0] * (1 - tx) + fondo[y0 * bx + x1] * tx;
        const b = fondo[y1 * bx + x0] * (1 - tx) + fondo[y1 * bx + x1] * tx;
        // cuánto hay que multiplicar este píxel para que su papel quede en blanco
        fila[x] = 255 / (Math.max(40, a * (1 - ty) + b * ty) * CORTE);
      }
      for (let x = 0, j = y * W * 4; x < W; x++, j += 4) {
        const k = fila[x];
        img[j] = tinta[Math.min(255, (img[j] * k) | 0)];
        img[j + 1] = tinta[Math.min(255, (img[j + 1] * k) | 0)];
        img[j + 2] = tinta[Math.min(255, (img[j + 2] * k) | 0)];
      }
    }
    return true;
  }

  /* ---------- hojas escaneadas CON texto buscable ----------

     Un escaneo que pasó por un reconocedor de texto (el del escáner, o
     «Hacer buscables») lleva la foto de la hoja y encima el texto,
     invisible. Pesa como un escaneo, pero tiene texto: no se vuelve foto
     entera (se perdería el texto); se le achica la foto por dentro, como a
     cualquier imagen de una hoja con texto (ver «achicar las imágenes»). */
  const PESO_ESCANEO = 40 * 1024;   // imágenes de más de esto en una hoja: pesa por ellas

  /** Recorre las imágenes que dibuja una hoja, también las de dentro de un
   *  formulario. `hacer(dicXObject, nombre, ref, flujo)` por cada una. */
  function recorrerImagenes(context, recursos, hacer, vistos = new Set()) {
    const res = context.lookup(recursos);
    if (!(res instanceof PDFDict)) return;
    const xo = context.lookup(res.get(PDFName.of('XObject')));
    if (!(xo instanceof PDFDict)) return;
    for (const [nombre, ref] of xo.entries()) {
      const obj = context.lookup(ref);
      if (!(obj instanceof PDFStream)) continue;
      const tipo = obj.dict.get(PDFName.of('Subtype'));
      if (tipo === PDFName.of('Image')) hacer(xo, nombre, ref, obj);
      else if (tipo === PDFName.of('Form') && !vistos.has(obj)) {
        vistos.add(obj);
        recorrerImagenes(context, obj.dict.get(PDFName.of('Resources')), hacer, vistos);
      }
    }
  }

  /** Cuánto pesan las imágenes de una hoja del documento original. */
  async function pesoImagenes(pagina) {
    const src = await docPdfLib(pagina.fuenteId);
    const nodo = src.getPage(pagina.indice).node;
    let n = 0;
    const contadas = new Set();
    recorrerImagenes(src.context, nodo.Resources(), (xo, nombre, ref, img) => {
      if (contadas.has(img)) return;
      contadas.add(img);
      n += img.getContentsSize();
      const mascara = src.context.lookup(img.dict.get(PDFName.of('SMask')));
      if (mascara instanceof PDFStream) n += mascara.getContentsSize();
    });
    return n;
  }

  /* ---------- achicar las imágenes de las hojas con texto ----------

     Como hacen los compresores de PDF (PDF24, Acrobat): no se toca el texto;
     se entra en cada IMAGEN —la foto de una ficha técnica, el logo, el
     sello— y se guarda a la resolución a la que de verdad se ve en la hoja.
     Una foto de 1600 puntos de ancho dibujada en 15 cm está a 270 ppp: a
     150 ppp se ve igual en pantalla y pesa la cuarta parte.

     Para saber a qué tamaño se ve cada imagen se lee el contenido de la hoja
     (las órdenes «cm», «q», «Q» y «Do»), también dentro de los formularios.
     Una imagen que no se sabe leer —JBIG2, CCITT, JPEG 2000, CMYK— se deja
     como está: esas ya vienen comprimidas. */

  const BLANCOS = new Set([0, 9, 10, 12, 13, 32]);
  const DELIM = new Set([40, 41, 60, 62, 91, 93, 123, 125, 47, 37]);

  /** Recorre las órdenes de un contenido de hoja: `alOrden(op, operandos)`. */
  function leerOrdenes(b, alOrden) {
    const n = b.length;
    let i = 0, ops = [];
    const leerPalabra = () => { const ini = i; while (i < n && !BLANCOS.has(b[i]) && !DELIM.has(b[i])) i++; return String.fromCharCode.apply(null, b.subarray(ini, i)); };
    while (i < n) {
      const c = b[i];
      if (BLANCOS.has(c)) { i++; continue; }
      if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; }            // %
      if (c === 40) {                                                                        // ( … )
        let prof = 1; i++;
        while (i < n && prof) { if (b[i] === 92) i++; else if (b[i] === 40) prof++; else if (b[i] === 41) prof--; i++; }
        ops.push(null); continue;
      }
      if (c === 60) {                                                                        // < … > o <<
        if (b[i + 1] === 60) { i += 2; continue; }
        while (i < n && b[i] !== 62) i++;
        i++; ops.push(null); continue;
      }
      if (c === 62 || c === 91 || c === 93 || c === 123 || c === 125) { i += (c === 62 && b[i + 1] === 62) ? 2 : 1; continue; }
      if (c === 47) { i++; ops.push({ nombre: leerPalabra().replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) }); continue; }
      const p = leerPalabra();
      if (!p) { i++; continue; }
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(p)) { ops.push(parseFloat(p)); continue; }
      if (p === 'BI') {
        // imagen dentro del contenido: se salta hasta su «EI»
        while (i < n && !(BLANCOS.has(b[i]) && b[i + 1] === 69 && b[i + 2] === 73 && (i + 3 >= n || BLANCOS.has(b[i + 3]) || DELIM.has(b[i + 3])))) i++;
        i += 3; ops = []; continue;
      }
      alOrden(p, ops);
      ops = [];
    }
  }

  const porMatriz = (m, t) => [
    m[0] * t[0] + m[1] * t[2], m[0] * t[1] + m[1] * t[3],
    m[2] * t[0] + m[3] * t[2], m[2] * t[1] + m[3] * t[3],
    m[4] * t[0] + m[5] * t[2] + t[4], m[4] * t[1] + m[5] * t[3] + t[5],
  ];

  function bytesDeFlujo(obj) {
    if (obj instanceof PDFRawStream) return decodePDFRawStream(obj).decode();
    if (obj && typeof obj.getContents === 'function') return obj.getContents();
    return new Uint8Array(0);
  }

  /** A qué tamaño (en puntos) se dibuja cada imagen de estas hojas. */
  function medirImagenes(context, hojas) {
    const usos = new Map();
    const visitar = (contenidos, recursos, ctm0, prof) => {
      if (prof > 12) return;
      const res = context.lookup(recursos);
      const xo = res instanceof PDFDict ? context.lookup(res.get(PDFName.of('XObject'))) : null;
      let ctm = ctm0.slice();
      const pila = [];
      for (const bytes of contenidos) {
        leerOrdenes(bytes, (op, a) => {
          if (op === 'q') pila.push(ctm);
          else if (op === 'Q') ctm = pila.length ? pila.pop() : ctm0.slice();
          else if (op === 'cm' && a.length >= 6 && a.slice(-6).every((x) => typeof x === 'number')) ctm = porMatriz(a.slice(-6), ctm);
          else if (op === 'Do' && a.length && a[a.length - 1] && a[a.length - 1].nombre && xo instanceof PDFDict) {
            const ref = xo.get(PDFName.of(a[a.length - 1].nombre));
            const obj = context.lookup(ref);
            if (!(obj instanceof PDFStream)) return;
            const tipo = obj.dict.get(PDFName.of('Subtype'));
            if (tipo === PDFName.of('Image') && ref instanceof PDFRef) {
              const w = Math.hypot(ctm[0], ctm[1]), h = Math.hypot(ctm[2], ctm[3]);
              const u = usos.get(ref.toString()) || { ref, w: 0, h: 0 };
              u.w = Math.max(u.w, w); u.h = Math.max(u.h, h);
              usos.set(ref.toString(), u);
            } else if (tipo === PDFName.of('Form')) {
              const mat = context.lookup(obj.dict.get(PDFName.of('Matrix')));
              const m = mat instanceof PDFArray && mat.size() === 6
                ? [0, 1, 2, 3, 4, 5].map((k) => { const v = context.lookup(mat.get(k)); return v instanceof PDFNumber ? v.asNumber() : 0; })
                : [1, 0, 0, 1, 0, 0];
              let bytes = null;
              try { bytes = bytesDeFlujo(obj); } catch (e) { bytes = null; }
              if (bytes) visitar([bytes], obj.dict.get(PDFName.of('Resources')) || recursos, porMatriz(m, ctm), prof + 1);
            }
          }
        });
      }
    };
    for (const hoja of hojas) {
      const c = hoja.node.Contents();
      const flujos = c instanceof PDFArray ? c.asArray().map((r) => context.lookup(r)) : [c];
      const contenidos = [];
      for (const f of flujos) { try { if (f) contenidos.push(bytesDeFlujo(f)); } catch (e) { /* ilegible: se salta */ } }
      visitar(contenidos, hoja.node.Resources(), [1, 0, 0, 1, 0, 0], 0);
    }
    return usos;
  }

  /**
   * Dónde hay fotos en una hoja: las cajas que ocupan sus imágenes, en
   * fracciones de la hoja como se ve. El editor lo usa para saber si lo que
   * se corrige está en una foto (un escaneo: se rehace con su propia letra)
   * o dibujado (letras hechas curvas: se escribe encima, nítido).
   */
  const cacheFotos = new Map();
  G.fotosDeHoja = async function (pagina) {
    const k = pagina.fuenteId + ':' + pagina.indice;
    if (!cacheFotos.has(k)) {
      cacheFotos.set(k, (async () => {
        const src = await docPdfLib(pagina.fuenteId);
        const context = src.context, hoja = src.getPage(pagina.indice);
        const cajas = [];
        const visitar = (contenidos, recursos, ctm0, prof) => {
          if (prof > 12) return;
          const res = context.lookup(recursos);
          const xo = res instanceof PDFDict ? context.lookup(res.get(PDFName.of('XObject'))) : null;
          let ctm = ctm0.slice();
          const pila = [];
          for (const bytes of contenidos) {
            leerOrdenes(bytes, (op, a) => {
              if (op === 'q') pila.push(ctm);
              else if (op === 'Q') ctm = pila.length ? pila.pop() : ctm0.slice();
              else if (op === 'cm' && a.length >= 6 && a.slice(-6).every((x) => typeof x === 'number')) ctm = porMatriz(a.slice(-6), ctm);
              else if (op === 'Do' && a.length && a[a.length - 1] && a[a.length - 1].nombre && xo instanceof PDFDict) {
                const obj = context.lookup(xo.get(PDFName.of(a[a.length - 1].nombre)));
                if (!(obj instanceof PDFStream)) return;
                const tipo = obj.dict.get(PDFName.of('Subtype'));
                if (tipo === PDFName.of('Image')) {
                  // la foto ocupa el cuadrado de lado 1, llevado a su sitio por la matriz
                  const ps = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * ctm[0] + y * ctm[2] + ctm[4], x * ctm[1] + y * ctm[3] + ctm[5]]);
                  cajas.push({ x0: Math.min(...ps.map((p) => p[0])), x1: Math.max(...ps.map((p) => p[0])),
                               y0: Math.min(...ps.map((p) => p[1])), y1: Math.max(...ps.map((p) => p[1])) });
                } else if (tipo === PDFName.of('Form')) {
                  const mat = context.lookup(obj.dict.get(PDFName.of('Matrix')));
                  const m = mat instanceof PDFArray && mat.size() === 6
                    ? [0, 1, 2, 3, 4, 5].map((i) => { const v = context.lookup(mat.get(i)); return v instanceof PDFNumber ? v.asNumber() : 0; })
                    : [1, 0, 0, 1, 0, 0];
                  let bytes = null;
                  try { bytes = bytesDeFlujo(obj); } catch (e) { bytes = null; }
                  if (bytes) visitar([bytes], obj.dict.get(PDFName.of('Resources')) || recursos, porMatriz(m, ctm), prof + 1);
                }
              }
            });
          }
        };
        const c = hoja.node.Contents();
        const flujos = c instanceof PDFArray ? c.asArray().map((r) => context.lookup(r)) : [c];
        const contenidos = [];
        for (const f of flujos) { try { if (f) contenidos.push(bytesDeFlujo(f)); } catch (e) { /* ilegible: se salta */ } }
        visitar(contenidos, hoja.node.Resources(), [1, 0, 0, 1, 0, 0], 0);
        const caja = hoja.getCropBox ? hoja.getCropBox() : { x: 0, y: 0, width: hoja.getWidth(), height: hoja.getHeight() };
        return { cajas, W: caja.width, H: caja.height, OX: caja.x, OY: caja.y };
      })().catch(() => null));
    }
    const r = await cacheFotos.get(k);
    if (!r) return [];
    const R = G.norm(pagina.giro), vis = G.cajaVisible(r.W, r.H, R);
    const aVista = (x, y) => (R === 90 ? [y, x] : R === 180 ? [r.W - x, y] : R === 270 ? [r.H - y, r.W - x] : [x, r.H - y]);
    return r.cajas.map((c) => {
      const a = aVista(c.x0 - r.OX, c.y0 - r.OY), b = aVista(c.x1 - r.OX, c.y1 - r.OY);
      return { x0: Math.min(a[0], b[0]) / vis.w, x1: Math.max(a[0], b[0]) / vis.w, y0: Math.min(a[1], b[1]) / vis.h, y1: Math.max(a[1], b[1]) / vis.h };
    });
  };

  const nombreDe = (v) => (v instanceof PDFName ? v.asString().replace(/^\//, '') : null);
  const numeroDe = (context, v) => { const x = context.lookup(v); return x instanceof PDFNumber ? x.asNumber() : null; };

  /** Deshace el «predictor PNG» con que se guardan muchas imágenes. */
  function sinPredictor(datos, colores, columnas) {
    const fila = colores * columnas, filas = Math.floor(datos.length / (fila + 1));
    const out = new Uint8Array(fila * filas);
    for (let y = 0; y < filas; y++) {
      const tipo = datos[y * (fila + 1)], ent = y * (fila + 1) + 1, sal = y * fila;
      for (let x = 0; x < fila; x++) {
        const v = datos[ent + x];
        const a = x >= colores ? out[sal + x - colores] : 0;
        const b = y ? out[sal - fila + x] : 0;
        const c = x >= colores && y ? out[sal - fila + x - colores] : 0;
        let p = 0;
        if (tipo === 1) p = a; else if (tipo === 2) p = b; else if (tipo === 3) p = (a + b) >> 1;
        else if (tipo === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        out[sal + x] = (v + p) & 255;
      }
    }
    return out;
  }

  /** Los puntos de una imagen del PDF, en un lienzo; null si no se sabe leer. */
  async function imagenALienzo(context, obj) {
    const d = obj.dict;
    const W = numeroDe(context, d.get(PDFName.of('Width'))), H = numeroDe(context, d.get(PDFName.of('Height')));
    if (!W || !H || W * H > 40e6) return null;
    if (d.get(PDFName.of('ImageMask')) || d.get(PDFName.of('Mask')) || d.get(PDFName.of('Decode'))) return null;
    let filtro = context.lookup(d.get(PDFName.of('Filter')));
    if (filtro instanceof PDFArray) filtro = filtro.size() === 1 ? context.lookup(filtro.get(0)) : null;
    filtro = nombreDe(filtro);
    // el espacio de color: gris, RGB o una paleta de ellos
    let cs = context.lookup(d.get(PDFName.of('ColorSpace')));
    let comps = 0, paleta = null;
    const compsDe = (x) => {
      const n = nombreDe(x);
      if (n === 'DeviceGray' || n === 'CalGray') return 1;
      if (n === 'DeviceRGB' || n === 'CalRGB') return 3;
      if (x instanceof PDFArray) {
        const t = nombreDe(context.lookup(x.get(0)));
        if (t === 'CalGray') return 1;
        if (t === 'CalRGB') return 3;
        if (t === 'ICCBased') { const icc = context.lookup(x.get(1)); const k = icc instanceof PDFStream ? numeroDe(context, icc.dict.get(PDFName.of('N'))) : 0; return k === 1 || k === 3 ? k : 0; }
      }
      return 0;
    };
    if (cs instanceof PDFArray && nombreDe(context.lookup(cs.get(0))) === 'Indexed') {
      const base = compsDe(context.lookup(cs.get(1)));
      const tabla = context.lookup(cs.get(3));
      let t = null;
      if (tabla instanceof PDFStream) { try { t = bytesDeFlujo(tabla); } catch (e) { t = null; } }
      else if (tabla && typeof tabla.asBytes === 'function') t = tabla.asBytes();
      if (!base || !t) return null;
      paleta = { base, t }; comps = 1;
    } else comps = compsDe(cs);
    if (!comps) return null;

    const lienzo = document.createElement('canvas');
    lienzo.width = W; lienzo.height = H;
    const ctx = lienzo.getContext('2d');
    if (filtro === 'DCTDecode') {
      if (paleta) return null;
      const bmp = await createImageBitmap(new Blob([obj.contents], { type: 'image/jpeg' }));
      if (bmp.width !== W || bmp.height !== H) { bmp.close(); return null; }
      ctx.drawImage(bmp, 0, 0); bmp.close();
      return lienzo;
    }
    if (filtro !== 'FlateDecode') return null;
    if (numeroDe(context, d.get(PDFName.of('BitsPerComponent'))) !== 8) return null;
    let datos = decodePDFRawStream(obj).decode();
    const parms = context.lookup(d.get(PDFName.of('DecodeParms')));
    const pred = parms instanceof PDFDict ? numeroDe(context, parms.get(PDFName.of('Predictor'))) || 1 : 1;
    if (pred >= 10) datos = sinPredictor(datos, comps, W);
    else if (pred !== 1) return null;
    if (datos.length < W * H * comps) return null;
    const img = ctx.createImageData(W, H), px = img.data;
    for (let k = 0, j = 0; k < W * H; k++, j += 4) {
      if (paleta) {
        const e = datos[k] * paleta.base;
        if (paleta.base === 1) px[j] = px[j + 1] = px[j + 2] = paleta.t[e];
        else { px[j] = paleta.t[e]; px[j + 1] = paleta.t[e + 1]; px[j + 2] = paleta.t[e + 2]; }
      } else if (comps === 1) px[j] = px[j + 1] = px[j + 2] = datos[k];
      else { px[j] = datos[k * 3]; px[j + 1] = datos[k * 3 + 1]; px[j + 2] = datos[k * 3 + 2]; }
      px[j + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return lienzo;
  }

  const CLAVES_QUE_CAMBIAN = new Set(['Filter', 'DecodeParms', 'Length', 'Width', 'Height', 'ColorSpace', 'BitsPerComponent', 'Decode', 'Type', 'Subtype']);

  /** Achica las imágenes que se dibujan en estas hojas. Devuelve cuántas. */
  /** Achica una imagen (`u`: su referencia y a qué tamaño se ve). true si se
   *  cambió; si no se sabe leer, lo que pesa (número); si no, false. */
  async function achicarImagen(salida, u, comp) {
    const ctx = salida.context;
    {
      const obj = ctx.lookup(u.ref);
      if (!(obj instanceof PDFRawStream) || obj.contents.length < 12 * 1024) return false;
      let lienzo = null;
      try { lienzo = await imagenALienzo(ctx, obj); } catch (e) { lienzo = null; }
      if (!lienzo) return obj.contents.length;   // no se sabe leer: lo que pesa, para decirlo
      const W = lienzo.width, H = lienzo.height;
      // a la resolución a la que se ve en la hoja, nunca más grande que la original
      const ppp = comp.ppp;
      const quiere = Math.max((u.w / 72) * ppp / W, (u.h / 72) * ppp / H);
      const k = Math.min(1, quiere > 0 ? quiere : 1);
      const nw = Math.max(1, Math.round(W * k)), nh = Math.max(1, Math.round(H * k));
      const chico = document.createElement('canvas');
      chico.width = nw; chico.height = nh;
      const c2 = chico.getContext('2d', { willReadFrequently: !!(comp.bn || comp.limpiar) });
      c2.fillStyle = '#fff'; c2.fillRect(0, 0, nw, nh);
      c2.imageSmoothingQuality = 'high';
      c2.drawImage(lienzo, 0, 0, nw, nh);
      lienzo.width = lienzo.height = 0;
      let nuevo = null;
      if (comp.bn && typeof CompressionStream === 'function') {
        const pppImg = u.w > 0 ? nw / (u.w / 72) : ppp;
        const bits = aBlancoYNegro(c2.getImageData(0, 0, nw, nh).data, nw, nh, pppImg);
        if (bits) nuevo = { datos: await desinflar(bits), dic: { ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'FlateDecode' } };
      }
      if (!nuevo) {
        // una foto de verdad: en JPEG. En «Blanco y negro», como las hojas
        // que son fotos, a 150 ppp para que no pese más que en «Ligero».
        let fuente = chico;
        if (comp.bn) {
          const k2 = Math.min(1, 150 / ppp);
          fuente = document.createElement('canvas');
          fuente.width = Math.max(1, Math.round(nw * k2)); fuente.height = Math.max(1, Math.round(nh * k2));
          const c3 = fuente.getContext('2d');
          c3.imageSmoothingQuality = 'high';
          c3.drawImage(chico, 0, 0, fuente.width, fuente.height);
        }
        // el escaneo que va debajo de un texto buscable también es papel: se limpia igual
        if (comp.limpiar && fuente === chico) limpiarLienzo(c2, nw, nh, u.w > 0 ? nw / (u.w / 72) : ppp);
        nuevo = { datos: await G.lienzoAJpeg(fuente, comp.calidad || 0.7), W: fuente.width, H: fuente.height,
          dic: { ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' } };
        if (fuente !== chico) fuente.width = fuente.height = 0;
      }
      chico.width = chico.height = 0;
      // solo si de verdad pesa menos
      if (nuevo.datos.length >= obj.contents.length * 0.85) return false;
      const dic = ctx.obj(Object.assign({ Type: 'XObject', Subtype: 'Image', Width: nuevo.W || nw, Height: nuevo.H || nh, Length: nuevo.datos.length }, nuevo.dic));
      for (const [clave, valor] of obj.dict.entries()) if (!CLAVES_QUE_CAMBIAN.has(nombreDe(clave))) dic.set(clave, valor);
      ctx.assign(u.ref, PDFRawStream.of(dic, nuevo.datos));
      return true;
    }
  }

  /* ---------- lo repetido, una sola vez ----------
     Al unir PDF de varios archivos, cada uno trae sus letras y sus logos:
     la misma letra puede ir guardada diez veces. Se deja una y las demás
     apuntan a ella («deduplicar», lo llaman los compresores). */
  function juntarRepetidos(salida) {
    const ctx = salida.context;
    const huella = (b) => { let h = 2166136261; for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 16777619); } return h >>> 0; };
    const iguales = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
    const primero = new Map(), cambio = new Map();
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream) || obj.contents.length < 512) continue;
      const clave = obj.dict.toString() + '|' + obj.contents.length + '|' + huella(obj.contents);
      const ya = primero.get(clave);
      if (ya && iguales(ctx.lookup(ya).contents, obj.contents)) cambio.set(ref.toString(), ya);
      else if (!ya) primero.set(clave, ref);
    }
    if (!cambio.size) return 0;
    const cambiar = (v) => {
      if (v instanceof PDFRef) return cambio.get(v.toString()) || null;
      if (v instanceof PDFDict) { for (const [k, x] of v.entries()) { const n = cambiar(x); if (n) v.set(k, n); } }
      else if (v instanceof PDFArray) { for (let i = 0; i < v.size(); i++) { const n = cambiar(v.get(i)); if (n) v.set(i, n); } }
      else if (v instanceof PDFStream) cambiar(v.dict);
      return null;
    };
    for (const [, obj] of ctx.enumerateIndirectObjects()) cambiar(obj);
    for (const r of cambio.keys()) {
      const [num, gen] = r.split(' ');
      ctx.delete(PDFRef.of(parseInt(num, 10), parseInt(gen, 10)));
    }
    return cambio.size;
  }

  /**
   * Construye un PDF con las páginas indicadas (array del estado).
   * total/inicio permiten foliar bien aunque se exporte un trozo.
   */
  /**
   * Deja que el navegador pinte antes de seguir. Armar un PDF ocupa el hilo
   * de la pantalla: sin este respiro, la capa de «Armando el PDF…» y su
   * avance no llegaban a verse, y parecía que Pdflash se había colgado hasta
   * que salía la descarga. Con la pestaña en segundo plano no hay cuadros que
   * pintar, así que no se espera más de 60 ms.
   */
  G.respiro = () => new Promise((listo) => {
    // Con la pestaña escondida (otra ventana u otro programa delante) no hay
    // nada que pintar, y Chrome estira los relojes: uno por segundo, y pasados
    // cinco minutos, uno por MINUTO. Armar un PDF se quedaba parado hasta
    // volver. Un mensaje entre dos puertos no lo frena nadie.
    if (document.hidden) { pasarTurno().then(listo); return; }
    let hecho = false;
    const fin = () => { if (!hecho) { hecho = true; document.removeEventListener('visibilitychange', fin); listo(); } };
    requestAnimationFrame(() => setTimeout(fin, 0));
    setTimeout(fin, 60);
    // si se esconde mientras espera, no se queda esperando un reloj frenado
    document.addEventListener('visibilitychange', fin);
  });

  /** Deja pasar lo que está en cola (clics, mensajes) sin reloj de por medio. */
  function pasarTurno() {
    return new Promise((listo) => {
      const canal = new MessageChannel();
      canal.port1.onmessage = () => { canal.port1.close(); listo(); };
      canal.port2.postMessage(0);
    });
  }
  G.pasarTurno = pasarTurno;

  /* =========================================================
     TRABAJO LARGO CON LA PESTAÑA ESCONDIDA
     Mientras Pdflash trabaja (abrir, revisar, leer escaneos, armar el PDF)
     se queda con un «candado» del navegador: Chrome no congela una pestaña
     que lo tiene, y así sigue aunque esté detrás de otra ventana. Y el
     título de la pestaña lo dice: ⏳ mientras trabaja, ✓ cuando terminó,
     hasta que se vuelve a ella.
     ========================================================= */
  let ocupados = 0;
  let soltarCandado = null;
  let pidiendoCandado = false;
  let terminoEscondida = false;
  function pedirCandado() {
    if (soltarCandado || pidiendoCandado || !navigator.locks || !navigator.locks.request) return;
    pidiendoCandado = true;
    navigator.locks.request('pdflash-trabajando', () => new Promise((soltar) => {
      pidiendoCandado = false;
      // si ya terminó mientras se pedía, se suelta en el acto
      if (!ocupados) { soltar(); return; }
      soltarCandado = soltar;
    })).catch(() => { pidiendoCandado = false; });
  }
  /** Empieza (true) o termina (false) un trabajo largo. Se pueden anidar. */
  G.ocupado = function (si) {
    const antes = ocupados;
    ocupados = Math.max(0, ocupados + (si ? 1 : -1));
    if (ocupados && !antes) { pedirCandado(); terminoEscondida = false; }
    if (!ocupados && antes) {
      if (soltarCandado) { soltarCandado(); soltarCandado = null; }
      if (document.hidden) terminoEscondida = true;
    }
    if (G.pintarTitulo) G.pintarTitulo();
  };
  /** ¿Hay un trabajo largo en marcha (abrir, leer escaneos, armar un PDF…)? */
  G.trabajando = () => ocupados > 0;
  /** Lo que va delante del título de la pestaña mientras no se mira. */
  G.marcaTitulo = () => (!document.hidden ? '' : ocupados ? '⏳ ' : terminoEscondida ? '✓ ' : '');
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) terminoEscondida = false;
    if (G.pintarTitulo) G.pintarTitulo();
  });

  /* =========================================================
     EDITAR DE RAÍZ · quitar un texto del propio PDF
     Corregir un texto tapándolo con un parche deja la palabra vieja debajo:
     se ve bien, pero sigue en el archivo. Cuando la hoja trae texto de
     verdad, aquí se entra en su contenido —las órdenes con que el PDF dibuja
     la hoja— y se quitan las que escriben ese texto. Lo demás queda tal
     cual, byte por byte: las rayas de la tabla, las imágenes, el resto del
     texto.

     Para saber qué orden escribe qué, se sigue el contenido como lo haría un
     lector de PDF: dónde está la pluma (las matrices), con qué letra y a qué
     tamaño, y cuánto avanza cada palabra (los anchos de la letra). Una orden
     se quita si cae dentro del recuadro pedido. Y solo se hace cuando es
     seguro: si no se puede saber dónde cae un texto, o quitarlo movería de
     sitio al que viene detrás, ese recuadro se deja sin tocar y quien llama
     lo tapa con el parche de siempre.
     ========================================================= */

  /** Parte el contenido en órdenes, cada una con sus operandos y el trozo de bytes que ocupa. */
  function ordenesConSitio(b) {
    const n = b.length, salida = [];
    let i = 0, args = [], ini = -1;
    const palabra = () => { const a = i; while (i < n && !BLANCOS.has(b[i]) && !DELIM.has(b[i])) i++; return String.fromCharCode.apply(null, b.subarray(a, i)); };
    const cadena = () => {            // ( … ) con sus escapes
      const r = []; let prof = 1; i++;
      while (i < n && prof) {
        let c = b[i++];
        if (c === 92) {
          c = b[i++];
          if (c === 110) r.push(10); else if (c === 114) r.push(13); else if (c === 116) r.push(9);
          else if (c === 98) r.push(8); else if (c === 102) r.push(12);
          else if (c >= 48 && c <= 55) {
            let v = c - 48;
            for (let k = 0; k < 2 && b[i] >= 48 && b[i] <= 55; k++) v = v * 8 + (b[i++] - 48);
            r.push(v & 255);
          } else if (c === 13) { if (b[i] === 10) i++; } else if (c === 10) { /* renglón partido */ } else r.push(c);
        } else if (c === 40) { prof++; r.push(c); } else if (c === 41) { prof--; if (prof) r.push(c); } else r.push(c);
      }
      return { t: 's', v: r };
    };
    const hexa = () => {
      const r = []; let medio = -1; i++;
      while (i < n && b[i] !== 62) {
        const c = b[i++];
        const v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
        if (v < 0) continue;
        if (medio < 0) medio = v; else { r.push(medio * 16 + v); medio = -1; }
      }
      if (medio >= 0) r.push(medio * 16);
      i++;
      return { t: 's', v: r };
    };
    const valor = () => {             // un operando (o null si lo que viene es otra cosa)
      const c = b[i];
      if (c === 40) return cadena();
      if (c === 60 && b[i + 1] !== 60) return hexa();
      if (c === 60) {                 // << … >>: no hace falta leerlo, solo saltarlo
        let prof = 0;
        while (i < n) {
          if (b[i] === 60 && b[i + 1] === 60) { prof++; i += 2; }
          else if (b[i] === 62 && b[i + 1] === 62) { prof--; i += 2; if (!prof) break; }
          else if (b[i] === 40) cadena(); else i++;
        }
        return { t: 'd' };
      }
      if (c === 91) {
        const v = []; i++;
        while (i < n && b[i] !== 93) {
          if (BLANCOS.has(b[i])) { i++; continue; }
          const x = valor();
          if (x) v.push(x); else i++;
        }
        i++;
        return { t: 'a', v };
      }
      if (c === 47) { i++; return { t: 'n', v: palabra() }; }
      const a = i, p = palabra();
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(p)) return { t: 'x', v: parseFloat(p) };
      i = a;
      return null;
    };
    while (i < n) {
      const c = b[i];
      if (BLANCOS.has(c)) { i++; continue; }
      if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; }
      const a = i, v = valor();
      if (v) { if (ini < 0) ini = a; args.push(v); continue; }
      const p = palabra();
      if (!p) { i++; continue; }
      if (p === 'BI') {
        while (i < n && !(BLANCOS.has(b[i]) && b[i + 1] === 69 && b[i + 2] === 73 && (i + 3 >= n || BLANCOS.has(b[i + 3]) || DELIM.has(b[i + 3])))) i++;
        i = Math.min(n, i + 3);
        args = []; ini = -1;
        continue;
      }
      salida.push({ op: p, args, ini: ini < 0 ? a : ini, fin: i });
      args = []; ini = -1;
    }
    return salida;
  }

  /** Los anchos de una letra del PDF: `ancho(codigo)` en milésimas, y de cuántos bytes es cada letra. */
  function anchosDeLetra(context, dic) {
    try {
      const nombre = (k) => { const v = dic.lookup(PDFName.of(k)); return v ? String(v.toString()).replace(/^\//, '') : ''; };
      const numero = (d, k, def) => { const v = d.lookup(PDFName.of(k)); return v && typeof v.asNumber === 'function' ? v.asNumber() : def; };
      const tipo = nombre('Subtype');
      if (tipo === 'Type0') {
        if (!/^Identity-[HV]$/.test(nombre('Encoding'))) return null;
        const hijos = dic.lookup(PDFName.of('DescendantFonts'));
        const hijo = hijos && context.lookup(hijos.get(0));
        if (!hijo) return null;
        const dw = numero(hijo, 'DW', 1000), mapa = new Map();
        const W = hijo.lookup(PDFName.of('W'));
        if (W) {
          const v = W.asArray().map((x) => context.lookup(x));
          for (let k = 0; k < v.length;) {
            const c = v[k].asNumber();
            if (v[k + 1] && typeof v[k + 1].asArray === 'function') {
              v[k + 1].asArray().forEach((w, j) => mapa.set(c + j, context.lookup(w).asNumber()));
              k += 2;
            } else {
              const hasta = v[k + 1].asNumber(), w = v[k + 2].asNumber();
              for (let j = c; j <= hasta && j - c < 70000; j++) mapa.set(j, w);
              k += 3;
            }
          }
        }
        return { bytes: 2, ancho: (c) => (mapa.has(c) ? mapa.get(c) : dw) };
      }
      if (tipo !== 'TrueType' && tipo !== 'Type1' && tipo !== 'MMType1') return null;   // Type3 y rarezas
      const W = dic.lookup(PDFName.of('Widths'));
      if (!W) return null;                     // una de las catorce de siempre, sin tabla de anchos
      const primero = numero(dic, 'FirstChar', 0);
      const v = W.asArray().map((x) => context.lookup(x).asNumber());
      const desc = dic.lookup(PDFName.of('FontDescriptor'));
      const falta = desc ? numero(desc, 'MissingWidth', 0) : 0;
      return { bytes: 1, ancho: (c) => (c >= primero && c - primero < v.length ? v[c - primero] : falta) };
    } catch (e) { return null; }
  }

  /**
   * Cambia el contenido de una hoja por otro y tira el viejo. Sin tirarlo, lo
   * quitado seguiría guardado dentro del archivo (sin verse, pero ahí) y el
   * PDF pesaría el doble. Un contenido que también use otra hoja no se tira.
   */
  function ponerContenido(salida, pag, nuevo) {
    const context = salida.context;
    const viejo = pag.node.get(PDFName.of('Contents'));
    const refs = viejo instanceof PDFRef ? [viejo] : [];
    const dentro = context.lookup(viejo);
    if (dentro instanceof PDFArray) dentro.asArray().forEach((r) => { if (r instanceof PDFRef) refs.push(r); });
    pag.node.set(PDFName.of('Contents'), context.register(context.flateStream(nuevo)));
    if (!refs.length) return;
    const enUso = new Set();
    salida.getPages().forEach((otra) => {
      if (otra.node === pag.node) return;
      const c = otra.node.get(PDFName.of('Contents'));
      if (c instanceof PDFRef) enUso.add(c.toString());
      const d = context.lookup(c);
      if (d instanceof PDFArray) d.asArray().forEach((r) => { if (r instanceof PDFRef) enUso.add(r.toString()); });
    });
    refs.forEach((r) => { if (!enUso.has(r.toString())) context.delete(r); });
  }

  /**
   * Quita de la hoja el texto que cae en cada recuadro (`cajas`: {x0,y0,x1,y1}
   * en puntos del PDF). Devuelve, por recuadro, si se pudo.
   */
  function quitarTextoDeRaiz(salida, pag, cajas) {
    const hecho = cajas.map(() => false);
    try {
      const context = salida.context;
      const cont = pag.node.Contents();
      if (!cont) return hecho;
      const flujos = cont instanceof PDFArray ? cont.asArray().map((r) => context.lookup(r)) : [cont];
      const trozos = flujos.map(bytesDeFlujo);
      const total = trozos.reduce((s, t) => s + t.length + 1, 0);
      const b = new Uint8Array(total);
      let o = 0;
      trozos.forEach((t) => { b.set(t, o); o += t.length; b[o++] = 10; });

      const recursos = pag.node.Resources();
      const letras = recursos && recursos.lookup(PDFName.of('Font'));
      const cacheLetras = new Map();
      const letraDe = (nombre) => {
        if (!cacheLetras.has(nombre)) {
          let r = null;
          try { const d = letras && letras.lookup(PDFName.of(nombre)); r = d ? anchosDeLetra(context, d) : null; } catch (e) { r = null; }
          cacheLetras.set(nombre, r);
        }
        return cacheLetras.get(nombre);
      };

      // 1. seguir el contenido y apuntar dónde cae cada texto
      const ordenes = ordenesConSitio(b);
      const ID = [1, 0, 0, 1, 0, 0];
      let ctm = ID, pila = [], tm = ID, tlm = ID, sabe = true;
      let letra = null, tfs = 0, tc = 0, tw = 0, th = 1, tl = 0;
      const num = (a, k) => (a[k] && a[k].t === 'x' ? a[k].v : 0);
      const textos = [];                 // cada orden que escribe: dónde empieza y dónde acaba
      let bloque = 0;
      const avanceDe = (items) => {      // cuánto avanza la pluma, en unidades del texto
        if (!letra || !tfs) return null;
        let w = 0;
        for (const it of items) {
          if (it.t === 'x') { w -= (it.v / 1000) * tfs * th; continue; }
          if (it.t !== 's') continue;
          const v = it.v;
          for (let k = 0; k + letra.bytes <= v.length; k += letra.bytes) {
            const c = letra.bytes === 2 ? v[k] * 256 + v[k + 1] : v[k];
            w += ((letra.ancho(c) / 1000) * tfs + tc + (letra.bytes === 1 && c === 32 ? tw : 0)) * th;
          }
        }
        return w;
      };
      const escribir = (orden, items, previo) => {
        const adv = avanceDe(items);
        const m = porMatriz(tm, ctm);
        const t = { orden, bloque, previo, sabe, adv, tfs, th, x0: m[4], y0: m[5], x1: m[4], y1: m[5], alto: Math.abs(tfs) * Math.hypot(m[2], m[3]) };
        if (adv != null) {
          t.x1 = adv * m[0] + m[4]; t.y1 = adv * m[1] + m[5];
          tm = porMatriz([1, 0, 0, 1, adv, 0], tm);
        } else sabe = false;             // sin anchos no se sabe dónde queda la pluma
        textos.push(t);
      };
      const linea = (tx, ty) => { tlm = porMatriz([1, 0, 0, 1, tx, ty], tlm); tm = tlm; sabe = true; };
      for (const d of ordenes) {
        const a = d.args;
        switch (d.op) {
          case 'q': pila.push(ctm); break;
          case 'Q': if (pila.length) ctm = pila.pop(); break;
          case 'cm': ctm = porMatriz([0, 1, 2, 3, 4, 5].map((k) => num(a, k)), ctm); break;
          case 'BT': tm = tlm = ID; sabe = true; bloque++; break;
          case 'Tf': letra = a[0] && a[0].t === 'n' ? letraDe(a[0].v.replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))) : null; tfs = num(a, 1); break;
          case 'Tc': tc = num(a, 0); break;
          case 'Tw': tw = num(a, 0); break;
          case 'Tz': th = num(a, 0) / 100; break;
          case 'TL': tl = num(a, 0); break;
          case 'Td': linea(num(a, 0), num(a, 1)); break;
          case 'TD': tl = -num(a, 1); linea(num(a, 0), num(a, 1)); break;
          case 'Tm': tm = tlm = [0, 1, 2, 3, 4, 5].map((k) => num(a, k)); sabe = true; break;
          case 'T*': linea(0, -tl); break;
          case 'Tj': escribir(d, a.filter((x) => x.t === 's'), ''); break;
          case 'TJ': escribir(d, a[0] && a[0].t === 'a' ? a[0].v : [], ''); break;
          case "'": linea(0, -tl); escribir(d, a.filter((x) => x.t === 's'), 'T* '); break;
          case '"': tw = num(a, 0); tc = num(a, 1); linea(0, -tl);
            escribir(d, a.filter((x) => x.t === 's'), `${num(a, 0)} Tw ${num(a, 1)} Tc T* `); break;
          default: break;
        }
      }

      // 2. qué se quita: lo que cae dentro de cada recuadro, y solo si es seguro
      const quitar = new Set();
      cajas.forEach((c, ci) => {
        const margen = 0.6;
        const dentro = (x, y) => x >= c.x0 - margen && x <= c.x1 + margen && y >= c.y0 - margen && y <= c.y1 + margen;
        const mias = [];
        let seguro = true;
        textos.forEach((t, k) => {
          const mx = (t.x0 + t.x1) / 2, my = (t.y0 + t.y1) / 2;
          if (!t.sabe) {
            // no se sabe dónde cae: si pudiera ser de aquí (mismo bloque que algo de aquí), no se toca nada
            return;
          }
          if (dentro(mx, my)) {
            // sin anchos, quitarlo movería al texto que venga pegado detrás
            const sig = textos[k + 1];
            if (t.adv == null && sig && sig.bloque === t.bloque && !sig.sabe) seguro = false;
            mias.push(t);
          } else if (t.adv != null) {
            // un texto largo que solo pasa en parte por el recuadro: no se puede cortar por la mitad
            const a0 = Math.max(Math.min(t.x0, t.x1), c.x0), a1 = Math.min(Math.max(t.x0, t.x1), c.x1);
            const enY = my >= c.y0 - margen && my <= c.y1 + margen;
            if (enY && a1 - a0 > Math.max(1.5, (c.x1 - c.x0) * 0.2) && Math.abs(t.y1 - t.y0) < 1) seguro = false;
          }
        });
        // un texto del mismo bloque cuya posición no se sabe podría estar aquí también
        if (mias.some((t) => textos.some((u) => !u.sabe && u.bloque === t.bloque))) seguro = false;
        if (!seguro || !mias.length) return;
        mias.forEach((t) => quitar.add(t));
        hecho[ci] = true;
      });
      if (!quitar.size) return hecho;

      // 3. el contenido de nuevo, igual que estaba menos esas órdenes
      const partes = [];
      let desde = 0;
      const texto = (s) => Uint8Array.from(s, (ch) => ch.charCodeAt(0));
      textos.filter((t) => quitar.has(t)).sort((p, q) => p.orden.ini - q.orden.ini).forEach((t) => {
        partes.push(b.subarray(desde, t.orden.ini));
        // la pluma avanza lo mismo que avanzaba, pero sin escribir: lo de detrás no se mueve
        let pone = t.previo;
        if (t.adv != null && t.tfs && t.th) pone += `[${(-(t.adv / (t.tfs * t.th)) * 1000).toFixed(3)}] TJ`;
        partes.push(texto(pone + ' '));
        desde = t.orden.fin;
      });
      partes.push(b.subarray(desde));
      const largo = partes.reduce((s, p) => s + p.length, 0);
      const nuevo = new Uint8Array(largo);
      o = 0;
      partes.forEach((p) => { nuevo.set(p, o); o += p.length; });
      ponerContenido(salida, pag, nuevo);
      return hecho;
    } catch (e) {
      console.warn('No se pudo quitar el texto de raíz; se tapa con un parche', e);
      return cajas.map(() => false);
    }
  }

  /* ---------- quitar de raíz unas letras dibujadas ----------
     Un PDF puede traer el texto «hecho curvas»: cada letra es un dibujo
     relleno, no una letra. Se ve igual, pero no hay texto que quitar. Lo que
     sí hay son las órdenes que dibujan cada una, y se quitan esas: el
     contorno de cada letra que cae dentro del recuadro corregido. Las rayas
     de la tabla, el fondo de la celda y todo lo demás quedan como estaban.

     Solo se da por hecho (y entonces no hace falta el parche) si en ese
     recuadro no queda nada más: una foto, un formulario, un dibujo que solo
     pasa en parte. Y nunca se quita un dibujo claro: suele ser el parche
     blanco con que otro programa tapó lo de debajo, y quitarlo lo
     destaparía.                                                           */

  /** `cajas`: {x0,y0,x1,y1} en puntos del PDF. Devuelve, por recuadro, si quedó limpio. */
  function quitarDibujoDeRaiz(salida, pag, cajas) {
    const hecho = cajas.map(() => false);
    try {
      const context = salida.context;
      const cont = pag.node.Contents();
      if (!cont) return hecho;
      const flujos = cont instanceof PDFArray ? cont.asArray().map((r) => context.lookup(r)) : [cont];
      const trozos = flujos.map(bytesDeFlujo);
      const b = new Uint8Array(trozos.reduce((s, t) => s + t.length + 1, 0));
      let o = 0;
      trozos.forEach((t) => { b.set(t, o); o += t.length; b[o++] = 10; });
      const recursos = pag.node.Resources();
      const xo = recursos ? context.lookup(recursos.get(PDFName.of('XObject'))) : null;

      const ordenes = ordenesConSitio(b);
      const ID = [1, 0, 0, 1, 0, 0];
      // lo claro que es un color (0 negro, 1 blanco); null si no se sabe (un motivo, un degradado)
      const claro = (a) => {
        const v = a.filter((x) => x.t === 'x').map((x) => x.v);
        if (v.length !== a.length || !v.length) return null;
        if (v.length === 1) return v[0];
        if (v.length === 3) return 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2];
        if (v.length === 4) return 1 - Math.min(1, 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2] + v[3]);
        return null;
      };
      let e = { ctm: ID, relleno: 0, trazo: 0 };
      const pila = [];
      let camino = null;
      const quitar = [], dudas = cajas.map(() => false), quitados = cajas.map(() => 0);
      const punto = (x, y) => {
        const px = x * e.ctm[0] + y * e.ctm[2] + e.ctm[4], py = x * e.ctm[1] + y * e.ctm[3] + e.ctm[5];
        if (px < camino.x0) camino.x0 = px; if (px > camino.x1) camino.x1 = px;
        if (py < camino.y0) camino.y0 = py; if (py > camino.y1) camino.y1 = py;
      };
      const abrir = (d) => { if (!camino) camino = { ini: d.ini, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, recorte: false }; };
      const num = (a, k) => (a[k] && a[k].t === 'x' ? a[k].v : 0);
      const toca = (q, c, m) => q.x1 > c.x0 + m && q.x0 < c.x1 - m && q.y1 > c.y0 + m && q.y0 < c.y1 - m;
      const cuadro = (m) => {                       // el cuadrado de lado 1, llevado a su sitio
        const ps = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]]);
        return { x0: Math.min(...ps.map((p) => p[0])), x1: Math.max(...ps.map((p) => p[0])), y0: Math.min(...ps.map((p) => p[1])), y1: Math.max(...ps.map((p) => p[1])) };
      };
      for (const d of ordenes) {
        const a = d.args;
        switch (d.op) {
          case 'q': pila.push(Object.assign({}, e)); break;
          case 'Q': if (pila.length) e = pila.pop(); break;
          case 'cm': e.ctm = porMatriz([0, 1, 2, 3, 4, 5].map((k) => num(a, k)), e.ctm); break;
          case 'g': case 'rg': case 'k': case 'sc': case 'scn': e.relleno = claro(a); break;
          case 'G': case 'RG': case 'K': case 'SC': case 'SCN': e.trazo = claro(a); break;
          case 'cs': e.relleno = 0; break;
          case 'CS': e.trazo = 0; break;
          case 'm': case 'l': abrir(d); punto(num(a, 0), num(a, 1)); break;
          case 'c': abrir(d); punto(num(a, 0), num(a, 1)); punto(num(a, 2), num(a, 3)); punto(num(a, 4), num(a, 5)); break;
          case 'v': case 'y': abrir(d); punto(num(a, 0), num(a, 1)); punto(num(a, 2), num(a, 3)); break;
          case 're': {
            abrir(d);
            const x = num(a, 0), y = num(a, 1), w = num(a, 2), h = num(a, 3);
            punto(x, y); punto(x + w, y); punto(x, y + h); punto(x + w, y + h);
            break;
          }
          case 'h': abrir(d); break;
          case 'W': case 'W*': if (camino) camino.recorte = true; break;
          case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'S': case 's': case 'n': {
            const q = camino;
            camino = null;
            if (!q || d.op === 'n' || !(q.x1 >= q.x0)) break;
            const conRelleno = !/^[Ss]$/.test(d.op), conTrazo = /^[BbSs]/.test(d.op);
            const tono = Math.max(conRelleno ? (e.relleno == null ? 2 : e.relleno) : 0, conTrazo ? (e.trazo == null ? 2 : e.trazo) : 0);
            const an = q.x1 - q.x0, al = q.y1 - q.y0, cx = (q.x0 + q.x1) / 2, cy = (q.y0 + q.y1) / 2;
            let mio = -1;
            cajas.forEach((c, ci) => {
              const m = Math.max(0.8, (c.y1 - c.y0) * 0.15);
              const dentro = cx >= c.x0 && cx <= c.x1 && cy >= c.y0 && cy <= c.y1 &&
                q.x0 >= c.x0 - m && q.x1 <= c.x1 + m && q.y0 >= c.y0 - m && q.y1 <= c.y1 + m;
              if (dentro && !q.recorte && tono < 0.85) { if (mio < 0) mio = ci; return; }
              if (!toca(q, c, 0.4)) return;
              // lo que pasa por el recuadro sin ser suyo: el fondo de la celda o una raya no estorban
              const fondo = q.x0 <= c.x0 && q.x1 >= c.x1 && q.y0 <= c.y0 && q.y1 >= c.y1;
              const raya = Math.min(an, al) < 1.5 && Math.max(an, al) > Math.max(c.x1 - c.x0, c.y1 - c.y0);
              if (!fondo && !raya && !(dentro && tono >= 0.85)) dudas[ci] = true;
            });
            if (mio >= 0) { quitar.push({ ini: q.ini, fin: d.fin }); quitados[mio]++; }
            break;
          }
          case 'Do': {
            // una foto o un formulario encima del recuadro: lo que lleve dentro no se puede quitar aquí
            let caja = null;
            try {
              const obj = xo instanceof PDFDict && a[0] && a[0].t === 'n' ? context.lookup(xo.get(PDFName.of(a[0].v))) : null;
              if (obj instanceof PDFStream && obj.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')) caja = cuadro(e.ctm);
              else if (obj instanceof PDFStream) {
                // un formulario: lo que ocupa es su caja, llevada a su sitio por su matriz y la de la hoja
                const lista = (k) => { const v = context.lookup(obj.dict.get(PDFName.of(k))); return v instanceof PDFArray ? v.asArray().map((x) => { const y = context.lookup(x); return y instanceof PDFNumber ? y.asNumber() : 0; }) : null; };
                const bb = lista('BBox'), mat = lista('Matrix');
                if (bb && bb.length === 4) {
                  const m = porMatriz(mat && mat.length === 6 ? mat : ID, e.ctm);
                  caja = cuadro(porMatriz([bb[2] - bb[0], 0, 0, bb[3] - bb[1], bb[0], bb[1]], m));
                }
              }
            } catch (err) { caja = null; }
            cajas.forEach((c, ci) => { if (!caja || toca(caja, c, 0.4)) dudas[ci] = true; });
            break;
          }
          case 'sh': cajas.forEach((c, ci) => { dudas[ci] = true; }); break;
          default: break;
        }
      }
      if (!quitar.length) return hecho;
      const partes = [];
      let desde = 0;
      quitar.sort((p, q) => p.ini - q.ini).forEach((t) => {
        if (t.ini < desde) return;
        partes.push(b.subarray(desde, t.ini));
        desde = t.fin;
      });
      partes.push(b.subarray(desde));
      const nuevo = new Uint8Array(partes.reduce((s, p) => s + p.length + 1, 0));
      o = 0;
      partes.forEach((p) => { nuevo.set(p, o); o += p.length; nuevo[o++] = 32; });
      ponerContenido(salida, pag, nuevo);
      return cajas.map((c, ci) => quitados[ci] > 0 && !dudas[ci]);
    } catch (e) {
      console.warn('No se pudieron quitar las letras dibujadas; se tapan con un parche', e);
      return cajas.map(() => false);
    }
  }

  /* Las letras con las que se escribe el texto corregido o añadido: las catorce
     que todo lector de PDF trae, así no hay que meter ninguna en el archivo.
     Orden: normal, negrita, cursiva, negrita cursiva. */
  G.FUENTES_TEXTO = {
    sans: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
    serif: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
    mono: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
    // el visto y la equis
    signos: ['ZapfDingbats', 'ZapfDingbats', 'ZapfDingbats', 'ZapfDingbats'],
  };
  /** Los signos que esas letras saben escribir (los del español y de Europa occidental). */
  const SIGNOS_DE_MAS = new Set(Array.from('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ').map((c) => c.codePointAt(0)));
  G.seEscribe = (c) => {
    const n = c.codePointAt(0);
    return (n >= 32 && n <= 126) || (n >= 160 && n <= 255) || SIGNOS_DE_MAS.has(n);
  };

  /* ---------- texto invisible sobre una hoja escaneada ----------
     Lo que leyó el lector de escaneos se escribe encima de la foto, palabra
     por palabra y en su sitio, pero sin tinta (modo «invisible» del PDF): la
     hoja se ve igual y ya se puede buscar, marcar y copiar, aquí y en
     cualquier otro programa.

     La lectura viene en fracciones de la hoja «como se leyó»: con el giro de
     la hoja, más el giro de más que hizo falta si estaba de cabeza
     (`girada`), y enderezada unos grados si estaba torcida (`torcida`). Se
     deshace todo eso para que cada palabra caiga sobre la suya.            */
  function capaDeTexto(pag, lec, fnt, clave, W, H, OX, OY, R) {
    const Rv = G.norm(R + (lec.girada || 0));
    const vis = G.cajaVisible(W, H, Rv);
    const th = ((lec.torcida || 0) * Math.PI) / 180, co = Math.cos(th), si = Math.sin(th);
    const cx = vis.w / 2, cy = vis.h / 2;
    // hacia dónde corre el renglón en el PDF, donde los giros van contra el reloj
    const al = ((Rv + (lec.torcida || 0)) * Math.PI) / 180, ca = Math.cos(al), sa = Math.sin(al);
    const letras = capaDeTexto.letras || (capaDeTexto.letras = new Set(fnt.getCharacterSet()));
    const ops = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible)];
    let n = 0, tamPuesto = 0;
    (lec.lineas || []).forEach((l) => (l.palabras || []).forEach((w) => {
      // la fuente no tiene todos los signos: los que no tiene no se escriben
      const t = Array.from(String(w.t || '')).filter((c) => letras.has(c.codePointAt(0))).join('').trim();
      if (!t) return;
      const an = (w.x1 - w.x0) * vis.w, alto = (w.y1 - w.y0) * vis.h;
      if (!(an > 0.5) || !(alto > 0.5)) return;
      const tam = Math.round(Math.min(Math.max(alto * 0.8, 3), 96) * 10) / 10;
      const natural = fnt.widthOfTextAtSize(t, tam);
      if (!natural) return;
      // la palabra, estirada o encogida hasta ocupar justo su ancho en el papel
      const ancho = Math.min(Math.max((an / natural) * 100, 10), 1000);
      // pie de la letra, en la hoja enderezada; de ahí a la hoja como es
      const dx = w.x0 * vis.w - cx, dy = w.y1 * vis.h - alto * 0.2 - cy;
      const p = G.aPuntoPdf(cx + dx * co + dy * si, cy - dx * si + dy * co, W, H, Rv);
      if (tam !== tamPuesto) { ops.push(setFontAndSize(clave, tam)); tamPuesto = tam; }
      ops.push(setCharacterSqueeze(Math.round(ancho * 10) / 10),
        setTextMatrix(ca, sa, -sa, ca, p.x + OX, p.y + OY),
        showText(fnt.encodeText(t + ' ')));
      n++;
    }));
    if (!n) return 0;
    ops.push(endText(), popGraphicsState());
    pag.pushOperators(...ops);
    return n;
  }

  G.construirPdf = async function (paginas, opciones) {
    // Mientras se arma, el lector es solo para esto: las miniaturas esperan.
    // Antes competían por él y armar un PDF largo se quedaba parado en
    // «Armando el PDF…» mientras se dibujaban las hojas de detrás.
    G.pausarMiniaturas(true);
    try {
      try {
        return await armarPdf(paginas, opciones);
      } catch (e) {
        // Algún PDF de origen está dañado por dentro y no se deja copiar tal
        // cual (el armado fallaba entero con un mensaje incomprensible). Se
        // averigua cuál y se vuelve a armar con sus hojas como imagen: el
        // lector de pdf.js sí sabe dibujarlas.
        const ya = (opciones && opciones.comoImagen) || [];
        const malas = await fuentesQueNoSeCopian(paginas, ya);
        if (!malas.length) throw e;
        console.warn('Estos PDF no se dejan copiar tal cual; sus hojas van como imagen:', malas, e);
        return await armarPdf(paginas, Object.assign({}, opciones, { comoImagen: ya.concat(malas) }));
      }
    } finally {
      G.pausarMiniaturas(false);
    }
  };

  /** Los PDF de origen de esas hojas que no se pueden copiar tal cual a otro PDF. */
  async function fuentesQueNoSeCopian(paginas, ya) {
    const porFuente = new Map();
    paginas.forEach((p) => {
      if (ya.includes(p.fuenteId)) return;
      if (!porFuente.has(p.fuenteId)) porFuente.set(p.fuenteId, new Set());
      porFuente.get(p.fuenteId).add(p.indice);
    });
    const malas = [];
    for (const [id, indices] of porFuente) {
      try {
        const prueba = await PDFDocument.create();
        const copiadas = await prueba.copyPages(await docPdfLib(id), [...indices]);
        copiadas.forEach((pg) => { prueba.addPage(pg); pg.getSize(); pg.node.Resources(); });
        await prueba.save({ useObjectStreams: false });
      } catch (e) {
        malas.push(id);
      }
    }
    return malas;
  }

  // cómo se dibuja como imagen una hoja que no se puede copiar, cuando no se pidió aligerar
  const COMO_IMAGEN = { ppp: 200, calidad: 0.88 };

  async function armarPdf(paginas, opciones) {
    opciones = opciones || {};
    const salida = await PDFDocument.create();
    const comp = opciones.comprimir || null;
    const aviso = opciones.alProgresar || function () {};
    // cada mensaje de avance se pinta de verdad, y sin frenar: un respiro cada 150 ms como mucho
    let ultimoRespiro = 0;
    const avisar = async (texto) => {
      aviso(texto);
      if (performance.now() - ultimoRespiro > 150) { await G.respiro(); ultimoRespiro = performance.now(); }
    };
    await avisar(paginas.length === 1 ? 'Armando la hoja…' : `Armando el PDF: ${paginas.length} hojas…`);

    // 1a. decidir qué hoja se copia tal cual y cuál se vuelve a dibujar más
    //     liviana. Las que llevan texto de verdad se copian siempre en el
    //     modo ligero: rasterizarlas dejaría el texto sin poder seleccionar.
    //     Las que tienen texto se copian y luego se les achican las
    //     imágenes (1d); en «Mínimo» también se redibujan, salvo las que
    //     pesan por sus imágenes —un escaneo con texto buscable, una ficha
    //     con fotos—, que así conservan su texto.
    //     Se miran de ocho en ocho y se dice por cuál va: de una en una,
    //     con un expediente largo, se quedaba en «Armando el PDF…» sin
    //     decir nada.
    //
    //     Las hojas de un PDF PROTEGIDO (cifrado, como suelen venir los
    //     certificados) no se pueden copiar: pdf-lib no sabe descifrarlas, y
    //     salían en blanco o el armado fallaba entero («Expected instance of
    //     e, but got instance of undefined»). El lector de pdf.js sí las
    //     descifra para dibujarlas, así que van como imagen, igual que un
    //     escaneo aligerado. Lo mismo con un PDF que no se deja leer.
    const comoImagen = new Set((opciones && opciones.comoImagen) || []);
    const cifradas = new Set();
    for (const id of new Set(paginas.map((p) => p.fuenteId))) {
      if (comoImagen.has(id)) continue;
      try {
        if ((await docPdfLib(id)).isEncrypted) { comoImagen.add(id); cifradas.add(id); }
      } catch (e) { comoImagen.add(id); }
    }
    const aligerar = new Set();
    const forzadas = new Set();
    paginas.forEach((p, i) => { if (comoImagen.has(p.fuenteId)) { aligerar.add(i); forzadas.add(i); } });
    if (comp) {
      const LOTE = 8;
      for (let desde = 0; desde < paginas.length; desde += LOTE) {
        if (paginas.length > LOTE) await avisar(`Viendo qué hojas son escaneos: ${desde} de ${paginas.length}…`);
        const hasta = Math.min(paginas.length, desde + LOTE);
        const lote = [];
        for (let i = desde; i < hasta; i++) {
          if (forzadas.has(i)) continue;
          lote.push((async () => {
            if (!(await G.tieneTexto(paginas[i]))) return true;
            return !!comp.tambienConTexto && (await pesoImagenes(paginas[i]).catch(() => 0)) <= PESO_ESCANEO;
          })().then((si) => { if (si) aligerar.add(i); }));
        }
        await Promise.all(lote);
      }
    }

    /** Qué documentos fueron como imagen y por qué, para decirlo al terminar. */
    const resumenComoImagen = () => {
      const r = { cifradas: [], danadas: [], hojas: forzadas.size };
      comoImagen.forEach((id) => {
        if (!paginas.some((p) => p.fuenteId === id)) return;
        const nombre = (G.estado.fuentes.get(id) || {}).nombre || 'un documento';
        (cifradas.has(id) ? r.cifradas : r.danadas).push(nombre);
      });
      return r;
    };

    // 1b. copiar del origen las que no se aligeran, agrupando por documento
    const porFuente = new Map();
    paginas.forEach((p, i) => {
      if (aligerar.has(i)) return;
      if (!porFuente.has(p.fuenteId)) porFuente.set(p.fuenteId, []);
      porFuente.get(p.fuenteId).push({ indice: p.indice, destino: i });
    });
    const copiadas = new Array(paginas.length);
    let copiadasYa = 0;
    const porCopiar = paginas.length - aligerar.size;
    for (const [fuenteId, items] of porFuente) {
      const f = G.estado.fuentes.get(fuenteId);
      if (porCopiar > 1) {
        await avisar(`Copiando las hojas: ${copiadasYa} de ${porCopiar}`
          + (f ? ` · «${f.nombre}»` : '') + '…');
      }
      const src = await docPdfLib(fuenteId);
      const paginasCopiadas = await salida.copyPages(src, items.map((it) => it.indice));
      items.forEach((it, k) => { copiadas[it.destino] = paginasCopiadas[k]; });
      copiadasYa += items.length;
    }

    // 1c. armar el documento EN ORDEN: cada hoja, copiada o redibujada. El
    //     avance cuenta TODAS las hojas: las escaneadas se redibujan y a las
    //     de texto se les achican las imágenes, cada una en su turno.
    const porAligerar = aligerar.size;
    const tal = paginas.length - porAligerar;
    // a qué tamaño se ve cada imagen, contando todas las hojas donde aparece
    const usos = comp ? medirImagenes(salida.context, paginas.map((_, i) => copiadas[i]).filter(Boolean)) : new Map();
    const hechasImg = new Set();
    let imagenesAchicadas = 0;
    const sinSaber = { n: 0, peso: 0 };   // imágenes que no se saben leer
    let sinAligerar = 0;                    // escaneos que el lector no pudo dibujar: van tal cual
    let perdidas = 0;                       // hojas que no se pudieron ni copiar ni dibujar
    for (let i = 0; i < paginas.length; i++) {
      if (comp && paginas.length > 3) await avisar(`Comprimiendo hoja ${i + 1} de ${paginas.length}…`);
      else if (forzadas.has(i)) await avisar(`Pasando a imagen las hojas protegidas: ${i + 1} de ${paginas.length}…`);
      if (!aligerar.has(i)) {
        salida.addPage(copiadas[i]);
        if (comp) {
          for (const clave of medirImagenes(salida.context, [copiadas[i]]).keys()) {
            if (hechasImg.has(clave) || !usos.has(clave)) continue;
            hechasImg.add(clave);
            const r = await achicarImagen(salida, usos.get(clave), comp);
            if (r === true) imagenesAchicadas++;
            else if (typeof r === 'number') { sinSaber.n++; sinSaber.peso += r; }
          }
        }
        continue;
      }
      // sin aligerar, a 200 ppp; al rehacerlo «sin mejora», con el ajuste que se había pedido
      const aj = comp || opciones.ajusteImagen || COMO_IMAGEN;
      let bn = null;
      if (aj.bn) {
        try { bn = await hojaEnUnBit(paginas[i], aj.ppp); }
        catch (e) { bn = null; }
      }
      if (bn) {
        const hoja = salida.addPage([bn.ancho, bn.alto]);
        dibujarUnBit(salida, hoja, bn);
        continue;
      }
      // Sin blanco y negro, o con él pero siendo la hoja una foto de verdad:
      // por el camino de siempre. A un bit una foto se destroza, así que se
      // guarda en JPEG, a algo menos de resolución para que no se dispare.
      let jpeg = null;
      try {
        jpeg = aj.bn
          ? await hojaEnJpeg(paginas[i], 150, 0.7)
          : await hojaEnJpeg(paginas[i], aj.ppp, aj.calidad,
            // el papel se limpia solo en los escaneos: una hoja protegida que
            // va como imagen pero es de texto ya trae el papel blanco, y sus
            // grises claros (una tabla sombreada) se perderían
            !!aj.limpiar && (!forzadas.has(i) || !(await G.tieneTexto(paginas[i]))));
      } catch (e) {
        // El lector no la pudo dibujar (o no a tiempo): va tal cual, como
        // estaba en su archivo. Mejor una hoja sin aligerar que un PDF que
        // no sale nunca.
        console.warn('La hoja ' + (i + 1) + ' no se pudo aligerar; va como estaba', e);
        try {
          if (forzadas.has(i)) throw new Error('no se puede copiar');
          const [comoEstaba] = await salida.copyPages(await docPdfLib(paginas[i].fuenteId), [paginas[i].indice]);
          salida.addPage(comoEstaba);
          sinAligerar++;
        } catch (e2) {
          // ni copiarla ni dibujarla: una hoja que lo dice, en su sitio, y el resto sale
          const meta = ((G.estado.fuentes.get(paginas[i].fuenteId) || {}).paginas || [])[paginas[i].indice] || {};
          const hoja = salida.addPage([meta.w || 595.28, meta.h || 841.89]);
          hoja.drawText('Esta hoja no se pudo copiar de su archivo original.', { x: 50, y: (meta.h || 841.89) / 2, size: 14 });
          perdidas++;
        }
        continue;
      }
      const img = await salida.embedJpg(jpeg.bytes);
      const hoja = salida.addPage([jpeg.ancho, jpeg.alto]);
      hoja.drawImage(img, { x: 0, y: 0, width: jpeg.ancho, height: jpeg.alto });
    }


    // 1d. lo repetido entre archivos, una sola vez
    if (comp) juntarRepetidos(salida);

    // 2. recursos compartidos
    const imgsFirma = new Map();
    let fuenteTexto = null, fuenteTextoNegrita = null;
    const pedirFuente = async (negrita) => {
      if (negrita) {
        if (!fuenteTextoNegrita) fuenteTextoNegrita = await salida.embedFont(StandardFonts.HelveticaBold);
        return fuenteTextoNegrita;
      }
      if (!fuenteTexto) fuenteTexto = await salida.embedFont(StandardFonts.Helvetica);
      return fuenteTexto;
    };
    // el texto que se corrige o se añade en «Editar texto»: la letra más parecida de las del PDF
    const fuentesEdicion = new Map();
    let conMotor = false;
    // Qué se va a escribir con cada letra propia, en todo el documento: así va al PDF solo
    // con el dibujo de esas letras, y no con el medio mega de la letra entera.
    const textosDeLetra = new Map();
    paginas.forEach((p) => (p.sellos || []).forEach((s) => {
      if (s.rol !== 'texto' || s.img || !G.esLetraPropia || !G.esLetraPropia(s.familia) || !String(s.texto || '').trim()) return;
      const k = s.familia + ':' + (s.negrita ? 1 : 0) + (s.cursiva ? 2 : 0);
      textosDeLetra.set(k, (textosDeLetra.get(k) || '') + String(s.texto).replace(/\s+/g, ' ') + ' ');
    }));
    const pedirFuenteEdicion = async (sello) => {
      // Una letra propia (Carlito, la gemela de Calibri) se mete en el PDF, solo con las
      // letras que se usen. Si no se puede cargar, se escribe con la de fábrica.
      if (G.esLetraPropia && G.esLetraPropia(sello.familia)) {
        const k = sello.familia + ':' + (sello.negrita ? 1 : 0) + (sello.cursiva ? 2 : 0);
        if (!fuentesEdicion.has(k)) {
          let f = null;
          try {
            const motor = await G.motorDeLetras();
            if (!conMotor) { salida.registerFontkit(motor); conMotor = true; }
            const entera = await G.bytesDeLetra(sello.familia, !!sello.negrita, !!sello.cursiva);
            // los glifos que salen al componer esos textos (con sus ligaduras), no letra por letra
            const glifos = new Set();
            motor.create(entera).layout(textosDeLetra.get(k) || String(sello.texto || '')).glyphs.forEach((g) => glifos.add(g.id));
            f = await salida.embedFont(G.adelgazarLetra(entera, glifos));
          } catch (e) {
            console.warn('No se pudo poner la letra ' + sello.familia + ' en el PDF; va con la de fábrica.', e);
          }
          fuentesEdicion.set(k, f);
        }
        if (fuentesEdicion.get(k)) return fuentesEdicion.get(k);
      }
      const nombre = (G.FUENTES_TEXTO[sello.familia] || G.FUENTES_TEXTO.sans)[(sello.negrita ? 1 : 0) + (sello.cursiva ? 2 : 0)];
      if (!fuentesEdicion.has(nombre)) fuentesEdicion.set(nombre, await salida.embedFont(StandardFonts[nombre]));
      return fuentesEdicion.get(nombre);
    };
    const pedirFirma = async (firmaId) => {
      if (imgsFirma.has(firmaId)) return imgsFirma.get(firmaId);
      const firma = G.estado.firmas.find((f) => f.id === firmaId);
      if (!firma) return null;
      const bin = G.dataUrlABytes(firma.dataUrl);
      const img = await salida.embedPng(bin);
      imgsFirma.set(firmaId, img);
      return img;
    };

    const totalFolio = opciones.totalFolio || paginas.length;

    // 3. giro y sellos
    for (let i = 0; i < paginas.length; i++) {
      if (paginas.length > 10 && i % 10 === 0) await avisar(`Poniendo folios y firmas: hoja ${i + 1} de ${paginas.length}…`);
      const est = paginas[i];
      const pag = salida.getPage(i);
      const R = G.norm(est.giro);
      pag.setRotation(degrees(R));

      const caja = pag.getCropBox ? pag.getCropBox() : { x: 0, y: 0, width: pag.getWidth(), height: pag.getHeight() };
      const W = caja.width, H = caja.height, OX = caja.x, OY = caja.y;
      const vis = G.cajaVisible(W, H, R);

      // Enderezar una hoja torcida: se gira lo que ya traía la hoja, y nada
      // más. Los folios y las firmas se ponen después, derechos. En el PDF el
      // giro va contra el reloj, porque ahí el eje «y» sube.
      if (est.enderezo) {
        const r = (-est.enderezo * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
        const cx = OX + W / 2, cy = OY + H / 2;
        pag.node.normalize();
        const antes = salida.context.register(pag.createContentStream(pushGraphicsState(),
          concatTransformationMatrix(co, si, -si, co, cx - co * cx + si * cy, cy - si * cx - co * cy)));
        const despues = salida.context.register(pag.createContentStream(popGraphicsState()));
        pag.node.wrapContentStreams(antes, despues);
      }

      const dibujaEn = (px, py) => {
        const p = G.aPuntoPdf(px, py, W, H, R);
        return { x: p.x + OX, y: p.y + OY };
      };

      // Los textos corregidos se quitan de raíz del contenido de la hoja cuando
      // se puede (una hoja con texto de verdad, copiada tal cual); los que no,
      // se tapan con su parche. `sinParche` son los que ya no lo necesitan.
      const sinParche = new Set();
      const deRaiz = aligerar.has(i) ? [] : est.sellos.filter((s) => s.rol === 'texto' && s.quita && s.tapa);
      if (deRaiz.length) {
        const cajas = deRaiz.map((s) => {
          const R0 = G.norm(s.giroAl == null ? R : s.giroAl), v0 = G.cajaVisible(W, H, R0), q = s.quita;
          const a = G.aPuntoPdf(q.x * v0.w, q.y * v0.h, W, H, R0), b = G.aPuntoPdf((q.x + q.w) * v0.w, (q.y + q.h) * v0.h, W, H, R0);
          return { x0: Math.min(a.x, b.x) + OX, x1: Math.max(a.x, b.x) + OX, y0: Math.min(a.y, b.y) + OY, y1: Math.max(a.y, b.y) + OY };
        });
        quitarTextoDeRaiz(salida, pag, cajas).forEach((ok, k) => { if (ok) sinParche.add(deRaiz[k]); });
        if (opciones.alQuitarDeRaiz) opciones.alQuitarDeRaiz(i, deRaiz.length, sinParche.size);
      }

      // y las letras dibujadas (hechas curvas) que se corrigieron: se quitan sus trazos
      const dibujos = aligerar.has(i) ? [] : est.sellos.filter((s) => s.rol === 'texto' && s.dibujo && s.tapa);
      if (dibujos.length) {
        const cajas = dibujos.map((s) => {
          const R0 = G.norm(s.giroAl == null ? R : s.giroAl), v0 = G.cajaVisible(W, H, R0), q = s.dibujo;
          const a = G.aPuntoPdf(q.x * v0.w, q.y * v0.h, W, H, R0), b = G.aPuntoPdf((q.x + q.w) * v0.w, (q.y + q.h) * v0.h, W, H, R0);
          return { x0: Math.min(a.x, b.x) + OX, x1: Math.max(a.x, b.x) + OX, y0: Math.min(a.y, b.y) + OY, y1: Math.max(a.y, b.y) + OY };
        });
        quitarDibujoDeRaiz(salida, pag, cajas).forEach((ok, k) => { if (ok) sinParche.add(dibujos[k]); });
        if (opciones.alQuitarDeRaiz) opciones.alQuitarDeRaiz(i, dibujos.length, dibujos.filter((s) => sinParche.has(s)).length);
      }

      // lo leído de un escaneo, como texto invisible encima («Hacer buscables»)
      const leido = opciones.capaTexto && opciones.capaTexto[i];
      if (leido) {
        const fnt = await pedirFuente(false);
        capaDeTexto(pag, leido, fnt, pag.node.newFontDictionary('PdflashLeido', fnt.ref), W, H, OX, OY, R);
      }

      for (const sello of est.sellos) {
        if (sello.rol === 'firma') {
          const img = await pedirFirma(sello.firmaId);
          if (!img) continue;
          const sw = sello.fw * vis.w;
          const sh = sw * (img.height / img.width);
          const sx = sello.fx * vis.w;
          const sy = sello.fy * vis.h;
          const ancla = dibujaEn(sx, sy + sh);   // esquina inferior izquierda vista
          pag.drawImage(img, {
            x: ancla.x, y: ancla.y, width: sw, height: sh,
            rotate: degrees(R + (sello.giro || 0)),
            opacity: sello.opacidad == null ? 1 : sello.opacidad,
          });
        } else if (sello.rol === 'texto') {
          // Texto corregido o añadido. Va pegado a lo que trae la hoja, no a cómo
          // se mire: se guardó con el giro que tenía la hoja entonces (giroAl),
          // y con ese se pone, aunque después se haya girado.
          const R0 = G.norm(sello.giroAl == null ? R : sello.giroAl);
          const v0 = G.cajaVisible(W, H, R0);
          const en0 = (fx, fy) => {
            const p = G.aPuntoPdf(fx * v0.w, fy * v0.h, W, H, R0);
            return { x: p.x + OX, y: p.y + OY };
          };
          if (/^(trazo|linea|rect|elipse)$/.test(sello.tipo || '')) {
            // formas y dibujo a mano: trazos de verdad, en su sitio del papel
            const col = G.aColorPdf(sello.color || '#d0021b'), g = sello.grosor || 2;
            if (sello.tipo === 'trazo') {
              const ps = (sello.puntos || []).map(([fx, fy]) => en0(fx, fy));
              if (ps.length > 1) {
                pag.pushOperators(pushGraphicsState(), setStrokingColor(col), setLineWidth(g),
                  setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round),
                  moveTo(ps[0].x, ps[0].y), ...ps.slice(1).map((q) => lineTo(q.x, q.y)), stroke(), popGraphicsState());
              }
            } else if (sello.tipo === 'linea') {
              pag.drawLine({ start: en0(sello.a.x, sello.a.y), end: en0(sello.b.x, sello.b.y), thickness: g, color: col, lineCap: LineCapStyle.Round });
            } else {
              const p = en0(sello.a.x, sello.a.y), q = en0(sello.b.x, sello.b.y);
              const op = { borderColor: col, borderWidth: g, borderOpacity: 1 };
              if (sello.relleno) { op.color = col; op.opacity = 0.18; }
              if (sello.tipo === 'rect') {
                pag.drawRectangle(Object.assign(op, { x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(p.x - q.x), height: Math.abs(p.y - q.y) }));
              } else {
                pag.drawEllipse(Object.assign(op, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, xScale: Math.abs(p.x - q.x) / 2, yScale: Math.abs(p.y - q.y) / 2 }));
              }
            }
            continue;
          }
          if (sello.img && sello.cajaImg) {
            // un renglón de escaneo rehecho con su propia letra: se pone la foto, en su sitio
            const q = sello.cajaImg;
            const foto = await salida.embedPng(G.dataUrlABytes(sello.img));
            const ancla = en0(q.x, q.y + q.h);
            pag.drawImage(foto, { x: ancla.x, y: ancla.y, width: q.w * v0.w, height: q.h * v0.h, rotate: degrees(R0) });
            continue;
          }
          const t = sinParche.has(sello) ? null : sello.tapa;
          if (t) {
            // el parche del color del papel que tapa lo que había escrito
            const a = en0(t.x, t.y), b = en0(t.x + t.w, t.y + t.h);
            pag.drawRectangle({
              x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
              width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y),
              color: G.aColorPdf(t.color || '#ffffff'), borderWidth: 0,
              // el resaltador deja ver lo que hay debajo, como el de verdad
              opacity: t.opacidad == null ? 1 : t.opacidad,
              blendMode: t.opacidad == null ? undefined : PDFLib.BlendMode.Multiply,
            });
          }
          const fnt = await pedirFuenteEdicion(sello);
          const letras = new Set(fnt.getCharacterSet());
          const texto = Array.from(String(sello.texto || '').replace(/\s+/g, ' '))
            .filter((c) => letras.has(c.codePointAt(0))).join('');
          if (texto.trim()) {
            const p = en0(sello.x, sello.y);
            const estira = sello.estira && Math.abs(sello.estira - 1) > 0.005 ? sello.estira : 1;
            if (estira === 1) {
              pag.drawText(texto, {
                x: p.x, y: p.y, size: sello.tam || 11, font: fnt,
                color: G.aColorPdf(sello.color || '#111111'), rotate: degrees(R0),
              });
            } else {
              // más estrecha o más ancha que la letra de fábrica, para ocupar lo que ocupaba el original
              const rad = (R0 * Math.PI) / 180, co = Math.cos(rad), si = Math.sin(rad);
              pag.pushOperators(pushGraphicsState(), setFillingColor(G.aColorPdf(sello.color || '#111111')),
                beginText(), setFontAndSize(pag.node.newFontDictionary('PdflashT', fnt.ref), sello.tam || 11),
                setCharacterSqueeze(Math.round(estira * 1000) / 10), setTextMatrix(co, si, -si, co, p.x, p.y),
                showText(fnt.encodeText(texto)), endText(), popGraphicsState());
            }
          }
        } else if (sello.rol === 'folio' || sello.rol === 'marca') {
          const esFolio = sello.rol === 'folio';
          // El número de folio lo decide el taller (respeta el sentido elegido y
          // se mantiene aunque se exporte solo un trozo del expediente).
          const numero = opciones.numeros && opciones.numeros[i] != null
            ? opciones.numeros[i]
            : (sello.inicio == null ? 1 : sello.inicio) + (opciones.baseIndices ? opciones.baseIndices[i] : i);
          const texto = esFolio
            ? String(sello.plantilla || '{n}')
                .replace(/\{n\}/g, String(numero))
                .replace(/\{t\}/g, String(totalFolio))
            : String(sello.texto || '');
          if (!texto) continue;
          const fnt = await pedirFuente(!!sello.negrita || esFolio);
          const tam = sello.tam || 11;
          const anchoTxt = fnt.widthOfTextAtSize(texto, tam);
          const altoTxt = fnt.heightAtSize(tam);
          const margen = G.mm(sello.margen == null ? 12 : sello.margen);
          const ancla = G.puntoPorCodigo(sello.pos || 'ad', vis, margen);
          // esquina inferior-izquierda del texto en coordenadas vistas
          let tx = ancla.x;
          if (ancla.alineaH === 'c') tx -= anchoTxt / 2;
          else if (ancla.alineaH === 'd') tx -= anchoTxt;
          let tyBase = ancla.y;              // y "vista" del punto de anclaje
          if (ancla.alineaV === 'a') tyBase += altoTxt;
          else if (ancla.alineaV === 'c') tyBase += altoTxt / 2;
          const giroExtra = sello.giro || 0;
          let punto;
          if (giroExtra) {
            // giramos alrededor del centro del texto para que quede centrado
            const cx = tx + anchoTxt / 2, cy = tyBase - altoTxt / 2;
            const rad = (giroExtra * Math.PI) / 180;
            const dx = -anchoTxt / 2, dy = altoTxt / 2;
            const rx = dx * Math.cos(rad) + dy * Math.sin(rad);
            const ry = -dx * Math.sin(rad) + dy * Math.cos(rad);
            punto = dibujaEn(cx + rx, cy + ry);
          } else {
            punto = dibujaEn(tx, tyBase);
          }
          pag.drawText(texto, {
            x: punto.x, y: punto.y, size: tam, font: fnt,
            color: G.aColorPdf(sello.color || '#111111'),
            rotate: degrees(R + giroExtra),
            opacity: sello.opacidad == null ? 1 : sello.opacidad,
          });
        }
      }
    }

    if (opciones.titulo) salida.setTitle(opciones.titulo);
    if (opciones.autor) salida.setAuthor(opciones.autor);
    salida.setProducer('Pdflash · taller de PDF');
    salida.setCreator('Pdflash');
    await avisar('Escribiendo el PDF…');
    const bytes = await salida.save({ useObjectStreams: true });

    // Lo que pesaban esas hojas en los archivos que abriste, para poder decir
    // si aligerar sirvió de algo.
    const antes = paginas.reduce((n, p) => {
      const f = G.estado.fuentes.get(p.fuenteId);
      if (!f || !f.bytes || !f.paginas.length) return n;
      return n + f.bytes.length / f.paginas.length;
    }, 0);

    // Si el archivo ya venía bien comprimido, aligerarlo puede engordarlo.
    // En ese caso se rehace sin tocar nada: nunca se entrega algo peor.
    if (comp && antes && bytes.length >= antes) {
      const limpio = await armarPdf(paginas, Object.assign({}, opciones, {
        comprimir: null, informe: null, ajusteImagen: comp,
      }));
      if (opciones.informe) {
        opciones.informe({
          aligeradas: 0, intactas: paginas.length, sinMejora: true, sinSaber, comp: true,
          comoImagen: resumenComoImagen(), perdidas,
          antes: Math.round(antes), despues: limpio.length,
        });
      }
      return limpio;
    }

    if (opciones.informe) {
      opciones.informe({
        aligeradas: porAligerar - sinAligerar - forzadas.size, intactas: tal, imagenes: imagenesAchicadas, sinSaber, sinAligerar,
        sinMejora: false, antes: Math.round(antes), despues: bytes.length, comp: !!comp,
        comoImagen: resumenComoImagen(), perdidas,
      });
    }
    return bytes;
  }

  /* ---------- ayudas de binarios ---------- */
  G.dataUrlABytes = function (dataUrl) {
    const base64 = String(dataUrl).split(',')[1] || '';
    const bin = atob(base64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };

  /* Cuando Pdflash corre publicada como página de Claude, el marco no deja que
     la página descargue por su cuenta: hay que pedirle al visor que guarde el
     archivo. En local no existe esa capacidad y usamos el enlace de siempre. */
  let capDescargas;   // undefined = sin consultar · null = no disponible

  async function capacidadDescargas() {
    if (capDescargas !== undefined) return capDescargas;
    try {
      // Si la página la abrió el visor de Claude, él guarda el archivo. Pero
      // `window.claude` también puede ponerlo otra cosa (una extensión del
      // navegador) que nunca contesta: la descarga se quedaba esperando para
      // siempre en «Escribiendo el PDF…». Si no contesta en 3 s, no hay visor.
      capDescargas = (window.claude && typeof window.claude.use === 'function')
        ? (await G.conTope(Promise.resolve(window.claude.use('downloads')), G.topesEntrega.visor)) || null
        : null;
    } catch (e) { capDescargas = null; }
    return capDescargas;
  }
  // cuánto se espera a cada paso de la entrega; las pruebas los bajan
  G.topesEntrega = { visor: 3000, permiso: 60000, escribir: 30000, guardarVisor: 120000 };

  /**
   * Entrega un archivo al usuario.
   * Orden: carpeta vinculada · visor que lo aloja · descarga normal.
   * @returns {{estado:'carpeta'|'guardado'|'cancelado', nombre:string}}
   */
  /**
   * @param {{aDescargas?:boolean}} [opciones] aDescargas fuerza la carpeta de
   *   Descargas aunque haya una vinculada: sirve para lo suelto y rápido, que
   *   no tiene por qué acabar mezclado con el expediente terminado.
   */
  G.guardarArchivo = async function (bytes, nombre, tipo, opciones) {
    const o = opciones || {};
    // Cada paso tiene un tiempo máximo: si alguno no contesta, el archivo
    // sale por la descarga de siempre en vez de quedarse esperando.
    if (!o.aDescargas && G.carpeta && G.carpeta.actual()) {
      const permiso = await G.conTope(G.carpeta.permiso(true), G.topesEntrega.permiso).catch(() => 'tarde');
      if (permiso === 'granted') {
        try {
          const final = await G.conTope(G.carpeta.escribir(nombre, bytes), G.topesEntrega.escribir);
          return { estado: 'carpeta', nombre: final };
        } catch (e) {
          console.error(e);
          // Escribir en la carpeta vinculada podía no terminar nunca (una
          // carpeta de red o de OneDrive, o el antivirus revisando el archivo
          // al cerrarlo): «Exportar» se quedaba colgado mientras «Extraer»,
          // que va a Descargas, funcionaba. Pasado el tope, va a Descargas.
          G.aviso(e && e.message === 'tarde'
            ? `La carpeta «${G.carpeta.nombre()}» no terminó de guardar en ${Math.round(G.topesEntrega.escribir / 1000)} s, así que el PDF se descargó en Descargas. `
              + 'Si es una carpeta de red o de OneDrive, prueba con una de tu disco. Si más tarde el archivo aparece también allí, es el mismo.'
            : 'No se pudo escribir en la carpeta vinculada; va a Descargas.', 'error');
        }
      } else {
        G.aviso(`La carpeta «${G.carpeta.nombre()}» no dio permiso para escribir; el PDF va a Descargas. `
          + 'Al exportar otra vez, el navegador te lo vuelve a preguntar.');
      }
    }
    const cap = await capacidadDescargas();
    if (cap) {
      try {
        await G.conTope(Promise.resolve(cap.save({ filename: nombre, data: bytes })), G.topesEntrega.guardarVisor);
        return { estado: 'guardado', nombre };
      } catch (e) {
        if (e && e.code === 'declined') return { estado: 'cancelado', nombre };
        // cualquier otro problema: intentamos por la vía normal
      }
    }
    G.descargar(bytes, nombre, tipo);
    return { estado: 'guardado', nombre };
  };

  /**
   * Pide el permiso de la carpeta vinculada AHORA, mientras dura el clic de
   * «Exportar»: el navegador solo deja preguntarlo justo después de un clic.
   * Pedido al final, tras medio minuto armando el PDF, fallaba en silencio y
   * el archivo acababa en Descargas sin decir por qué.
   */
  G.prepararCarpeta = async function () {
    if (!G.carpeta || !G.carpeta.actual()) return;
    try { await G.conTope(G.carpeta.permiso(true), G.topesEntrega.permiso); } catch (e) { /* se vuelve a mirar al guardar */ }
  };

  /**
   * Entrega varios archivos. Con el visor de Claude los guarda uno a uno
   * (no admite ZIP); en local los junta en un único ZIP.
   * @param {{nombre:string, bytes:Uint8Array}[]} archivos
   */
  G.entregarVarios = async function (archivos, nombreZip, alProgresar) {
    if (archivos.length === 1) {
      const r = await G.guardarArchivo(archivos[0].bytes, archivos[0].nombre);
      return r.estado === 'cancelado' ? 0 : 1;
    }
    // con carpeta vinculada no hay diálogos: se escriben todos ahí
    if (G.carpeta && G.carpeta.actual() && (await G.carpeta.permiso(true)) === 'granted') {
      let n = 0;
      for (let i = 0; i < archivos.length; i++) {
        if (alProgresar) alProgresar(i, archivos.length);
        try { await G.carpeta.escribir(archivos[i].nombre, archivos[i].bytes); n++; }
        catch (e) { console.error(e); break; }
      }
      if (n === archivos.length) return n;
      G.aviso('Algunos archivos no se pudieron escribir en la carpeta.', 'error');
    }
    const cap = await capacidadDescargas();
    if (cap) {
      let n = 0;
      for (let i = 0; i < archivos.length; i++) {
        if (alProgresar) alProgresar(i, archivos.length);
        try {
          await cap.save({ filename: archivos[i].nombre, data: archivos[i].bytes });
          n++;
        } catch (e) {
          if (e && e.code === 'declined') break;
          throw e;
        }
      }
      return n;
    }
    const zip = new JSZip();
    archivos.forEach((a) => zip.file(a.nombre, a.bytes));
    const blob = await zip.generateAsync({ type: 'blob' });
    G.descargar(blob, nombreZip, 'application/zip');
    return archivos.length;
  };

  G.descargar = function (bytes, nombre, tipo) {
    const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: tipo || 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  G.nombreSeguro = function (s, porDefecto) {
    const limpio = String(s || '').trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ');
    return limpio || porDefecto || 'documento';
  };

  /* ---------- almacenamiento de firmas ---------- */
  // con cuentas, cada una tiene su cajón (cuentas.js pone el sufijo)
  const CLAVE = 'grapa.firmas.v1' + (G.sufijoDatos || '');
  G.almacen = {
    leer() {
      try {
        const txt = localStorage.getItem(CLAVE);
        return txt ? JSON.parse(txt) : [];
      } catch (e) { return []; }
    },
    escribir(firmas) {
      try {
        localStorage.setItem(CLAVE, JSON.stringify(firmas));
        return true;
      } catch (e) { return false; }
    },
  };
})();
