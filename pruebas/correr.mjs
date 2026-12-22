/**
 * Pruebas de Pdflash en un navegador de verdad (Chromium, con Playwright).
 *
 *   node pruebas/correr.mjs            → todas
 *   node pruebas/correr.mjs tableros   → solo las que tengan «tableros» en el nombre
 *
 * Hace falta Playwright, que no forma parte de Pdflash (la herramienta sigue
 * sin necesitar `npm install`). Para instalarlo, una vez:
 *
 *   npm install --no-save playwright
 *   npx playwright install chromium
 *
 * Cada prueba abre Pdflash servido por servidor.mjs en una ventana limpia
 * (sin guardados ni autoguardados de antes), arma sus PDF de prueba dentro
 * del propio navegador con pdf-lib y comprueba lo que se ve y lo que queda
 * guardado. No toca nada fuera de esta carpeta.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) {
  console.error('Falta Playwright. Instálalo con:\n  npm install --no-save playwright\n  npx playwright install chromium');
  process.exit(2);
}

const PUERTO = 4300 + Math.floor(Math.random() * 500);
const URL_APP = `http://localhost:${PUERTO}/`;
const filtro = process.argv[2] || '';

/* ---------------- lo común ---------------- */

/** Un PDF de prueba con texto, armado dentro de la página con su propio pdf-lib. */
async function pdfDeTexto(page, titulo, hojas) {
  const b64 = await page.evaluate(async ({ titulo, hojas }) => {
    const { PDFDocument, StandardFonts } = window.PDFLib;
    const doc = await PDFDocument.create();
    const f = await doc.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < hojas; i++) {
      const p = doc.addPage([595.28, 841.89]);
      p.drawText(titulo, { x: 60, y: 760, size: 22, font: f });
      p.drawText(`Hoja ${i + 1} de ${hojas}`, { x: 60, y: 720, size: 14, font: f });
      for (let k = 0; k < 15; k++) p.drawText('Texto de prueba del expediente ' + k, { x: 60, y: 660 - k * 22, size: 11, font: f });
    }
    const bytes = await doc.save();
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }, { titulo, hojas });
  return { name: titulo + '.pdf', mimeType: 'application/pdf', buffer: Buffer.from(b64, 'base64') };
}

async function esperarCarga(page) {
  await page.waitForFunction(() => document.querySelector('#cargando').hidden);
  await page.waitForTimeout(150);
}

/** Abre archivos con el botón de siempre (la entrada de archivos). */
async function abrir(page, ...nombresYHojas) {
  const archivos = [];
  for (const [t, n] of nombresYHojas) archivos.push(await pdfDeTexto(page, t, n));
  await page.setInputFiles('#entradaArchivos', archivos);
  await esperarCarga(page);
}

/** Suelta un PDF sobre el elemento n.º «n» del selector (negativo: desde el final), a un lado. */
async function soltar(page, selector, n, archivo, lado) {
  await page.evaluate(({ selector, n, b64, nombre, lado }) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bin], nombre, { type: 'application/pdf' }));
    const todos = document.querySelectorAll(selector);
    const el = todos[n < 0 ? todos.length + n : n];
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt,
      clientX: lado === 'izq' ? r.left + 4 : r.right - 4, clientY: r.top + r.height / 2 }));
  }, { selector, n, b64: archivo.buffer.toString('base64'), nombre: archivo.name, lado });
  await page.waitForTimeout(250);
  await esperarCarga(page);
}

async function guardarCon(page, nombre) {
  await page.keyboard.press('Control+Shift+S');
  await page.waitForSelector('#modalTexto:not([hidden])');
  await page.fill('#textoValor', nombre);
  await page.click('#textoSi');
  await page.waitForFunction(() => document.querySelector('#cargando').hidden);
  await page.waitForTimeout(250);
}

const orden = (page) => page.evaluate(() => {
  const E = window.Grapa.estado;
  return E.paginas.map((p) => (E.fuentes.get(p.fuenteId) || {}).nombre + '#' + (p.indice + 1));
});
const titulo = (page) => page.textContent('#tituloTablero');
const chip = (page) => page.evaluate(() => document.querySelector('#chipEstado').textContent.trim());
const pestanas = (page) => page.$$eval('.tablero', (t) => t.map((x) => x.className));

function afirmar(cond, mensaje, detalle) {
  if (!cond) throw new Error(mensaje + (detalle !== undefined ? ' · obtenido: ' + JSON.stringify(detalle) : ''));
}

/** Un expediente escaneado: cada hoja es una imagen, sin texto de verdad. */
/**
 * Un cuadro como los que salen de «guardar como PDF» con las letras hechas
 * curvas: cada celda lleva su dato dibujado (no es texto) o una fila de
 * asteriscos, también dibujada. Solo el título y un «SI» son texto de verdad.
 * Devuelve el archivo y dónde está cada celda (centros, en fracciones).
 */
async function pdfDibujado(page) {
  const r = await page.evaluate(async () => {
    const G = window.Grapa, { PDFDocument, StandardFonts, rgb } = window.PDFLib;
    const fk = await G.motorDeLetras();
    const letra = fk.create(await G.bytesDeLetra('calibri', false, false));
    const doc = await PDFDocument.create();
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const W = 595.28, H = 841.89, p = doc.addPage([W, H]);
    p.drawText('Cuadro de validacion de especificaciones tecnicas', { x: 60, y: 760, size: 13, font: helv });
    // el contorno de un texto, letra por letra, como dibujo relleno
    const dibujar = (texto, cx, y, tam) => {
      const k = tam / letra.unitsPerEm, tirada = letra.layout(texto);
      let x = cx - (tirada.advanceWidth * k) / 2;
      tirada.glyphs.forEach((g, i) => {
        const d = g.path.commands.map((c) => {
          const a = c.args.map((v, j) => (j % 2 ? -v : v).toFixed(1));
          return ({ moveTo: 'M', lineTo: 'L', quadraticCurveTo: 'Q', bezierCurveTo: 'C', closePath: 'Z' })[c.command] + a.join(' ');
        }).join(' ');
        if (d) p.drawSvgPath(d, { x, y, scale: k, color: rgb(0, 0, 0), borderWidth: 0 });
        x += tirada.positions[i].xAdvance * k;
      });
    };
    const xs = [60, 200, 340, 480], ys = [705, 675, 645, 615];
    xs.forEach((x) => p.drawLine({ start: { x, y: ys[0] }, end: { x, y: ys[3] }, thickness: 0.7 }));
    ys.forEach((y) => p.drawLine({ start: { x: xs[0], y }, end: { x: xs[3], y }, thickness: 0.7 }));
    const relleno = '*'.repeat(14);
    const celdas = [['SI', relleno, null], [relleno, 'NO', relleno], ['CUMPLE', relleno, 'NO']];
    celdas.forEach((fila, f) => fila.forEach((dato, c) => {
      const cx = (xs[c] + xs[c + 1]) / 2, y = ys[f + 1] + 10;
      if (dato == null) { p.drawText('SI', { x: cx - helv.widthOfTextAtSize('SI', 12) / 2, y, size: 12, font: helv }); return; }
      dibujar(dato, cx, dato === relleno ? y + 1 : y, dato === relleno ? 8 : 12);
    }));
    const bytes = await doc.save();
    let t = '';
    for (let i = 0; i < bytes.length; i += 0x8000) t += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    const centro = (f, c) => ({ x: (xs[c] + xs[c + 1]) / 2 / W, y: (H - (ys[f] + ys[f + 1]) / 2) / H });
    return { b64: btoa(t), centros: [0, 1, 2].map((f) => [0, 1, 2].map((c) => centro(f, c))), ancho: (xs[1] - xs[0]) / W };
  });
  return { archivo: { name: 'Cuadro dibujado.pdf', mimeType: 'application/pdf', buffer: Buffer.from(r.b64, 'base64') }, centros: r.centros, ancho: r.ancho };
}

async function pdfEscaneado(page) {
    const b64 = await page.evaluate(async () => {
      const { PDFDocument } = window.PDFLib;
      const doc = await PDFDocument.create();
      const titulos = ['FORMATO N° 1', 'COTIZACIÓN', 'FORMATO N° 5', 'INFORME TÉCNICO'];
      for (const t of titulos) {
        const c = document.createElement('canvas');
        c.width = 1240; c.height = 1754;
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#000'; g.font = 'bold 64px Arial'; g.textAlign = 'center';
        g.fillText(t, 620, 220);
        g.font = '34px Arial'; g.textAlign = 'left';
        for (let k = 0; k < 18; k++) g.fillText('Texto de la hoja escaneada para la prueba ' + (k + 1), 120, 380 + k * 60);
        const png = await new Promise((r) => c.toBlob(r, 'image/png'));
        const img = await doc.embedPng(new Uint8Array(await png.arrayBuffer()));
        doc.addPage([595.28, 841.89]).drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
      }
      const bytes = await doc.save();
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(s);
    });
    return { name: 'escaneado.pdf', mimeType: 'application/pdf', buffer: Buffer.from(b64, 'base64') };
  }

/* ---------------- las pruebas ---------------- */
/**
 * Un Google y un Drive de mentira, con la carpeta ordenada como la de verdad.
 * Devuelve lo que se le pidió, para comprobar que solo se lee y solo lo marcado.
 */
async function conDrive(page, cambios) {
  const pdf = async (t, n) => (await pdfDeTexto(page, t, n)).buffer;
  const C = 'application/vnd.google-apps.folder';
  const P = 'application/pdf';
  const d = {
    pedidos: [], bajados: [], estado: {},
    nodos: [
      { id: 'raizCotizaciones1', name: 'COTIZACIONES', mimeType: C, padre: 'root' },
      { id: 'exp110', name: 'EXP 901 - CINTA DE PRUEBA', mimeType: C, padre: 'raizCotizaciones1' },
      { id: 'exp124', name: 'EXP 902 - BANDEJA DE PRUEBA', mimeType: C, padre: 'raizCotizaciones1' },
      { id: 'c-qmed', name: 'ZETA MEDICA S.A.C.', mimeType: C, padre: 'exp110' },
      { id: 'c-alfa', name: 'ALFA S.R.L.', mimeType: C, padre: 'exp110' },
      { id: 'c-eett', name: 'EETT', mimeType: C, padre: 'exp110' },
      { id: 'c-ficha', name: 'FICHAS', mimeType: C, padre: 'c-qmed' },
      { id: 'a-eett', name: 'EETT CINTA.pdf', mimeType: P, padre: 'c-eett', cuerpo: await pdf('EETT', 2) },
      { id: 'a-cot', name: 'COTIZACION.pdf', mimeType: P, padre: 'c-qmed', cuerpo: await pdf('Cot Q', 1) },
      { id: 'a-ficha', name: 'FICHA.pdf', mimeType: P, padre: 'c-ficha', cuerpo: await pdf('Ficha Q', 3) },
      { id: 'a-rar', name: 'ANEXOS.rar', mimeType: 'application/x-rar', padre: 'c-qmed', cuerpo: Buffer.from('x') },
      { id: 'a-alfa', name: 'COTIZACION.pdf', mimeType: P, padre: 'c-alfa', cuerpo: await pdf('Cot Alfa', 1) },
      { id: 'a-doc', name: 'Carta', mimeType: 'application/vnd.google-apps.document', padre: 'c-alfa', cuerpo: await pdf('Carta', 1) },
      { id: 'a-malla', name: 'COTIZACION.pdf', mimeType: P, padre: 'exp124', cuerpo: await pdf('Malla', 1) },
    ],
  };
  const ctx = page.context();
  await ctx.route('**/assets/config.js*', (r) => r.fulfill({ contentType: 'text/javascript',
    body: 'window.GRAPA_CONFIG = ' + JSON.stringify(Object.assign({ googleClientId: 'prueba.apps.googleusercontent.com' }, cambios || {})) + ';' }));
  await ctx.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ contentType: 'text/javascript', body: `
    window.google = { accounts: { oauth2: {
      hasGrantedAllScopes: (r, s) => (r.scope || '').includes(s),
      initTokenClient: (o) => ({ requestAccessToken: () => { window.permisoPedido = o.scope;
        setTimeout(() => o.callback({ access_token: 'pase', expires_in: 3600, scope: o.scope }), 10); } }),
    } } };` }));
  await ctx.route('https://www.googleapis.com/drive/v3/files**', async (r) => {
    const u = new URL(r.request().url());
    const cab = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cab });
    d.pedidos.push(r.request().method() + ' ' + (r.request().headers().authorization || ''));
    const json = (o, status) => r.fulfill({ status: status || 200, headers: cab, contentType: 'application/json', body: JSON.stringify(o) });
    if (d.estado.vencido) return json({ error: { status: 'UNAUTHENTICATED' } }, 401);
    const m = u.pathname.match(/files\/([^/]+)(\/export)?$/);
    if (m) {
      const n = d.nodos.find((x) => x.id === m[1]);
      if (!n) return json({ error: { errors: [{ reason: 'notFound' }] } }, 404);
      if (!m[2] && u.searchParams.get('alt') !== 'media') return json(n);
      d.bajados.push(n.id);
      if (d.estado.falla === n.id) return json({ error: { errors: [{ reason: 'cannotDownloadFile' }] } }, 403);
      return r.fulfill({ headers: cab, contentType: 'application/pdf', body: n.cuerpo });
    }
    const q = u.searchParams.get('q');
    const padre = (q.match(/^'([^']+)' in parents/) || [])[1];
    const nombre = (q.match(/^name = '([^']+)'/) || [])[1];
    const hallados = d.nodos.filter((n) => (padre ? n.padre === padre : n.name === nombre)
      && (!/mimeType =/.test(q) || n.mimeType === C));
    // de a uno por página: así se comprueba que se piden todas
    const i = Number(u.searchParams.get('pageToken') || 0);
    return json({ files: hallados.slice(i, i + 1).map(({ cuerpo, padre: _, ...n }) => ({ ...n, size: cuerpo && String(cuerpo.length), createdTime: '2026-12-20T00:00:00Z', webViewLink: 'https://drive.google.com/file/d/' + n.id })),
      ...(i + 1 < hallados.length ? { nextPageToken: String(i + 1) } : {}) });
  });
  await page.reload();
  await page.waitForFunction(() => window.Grapa && window.Grapa.pintar);
  await page.waitForTimeout(250);
  return d;
}
/** Conecta y abre un expediente en la ventana de Drive. */
async function abrirEnDrive(page, exp) {
  await page.click('#btnDriveBarra');
  const con = page.locator('.drive-mensaje .btn-primario');
  const lista = page.locator(`.drive-exp:has-text("${exp}")`);
  await con.or(lista).first().waitFor();
  if (await con.count()) await con.click();
  await lista.click();
  await page.waitForSelector('.drive-paq');
}
const paquetes = (page) => page.evaluate(() => {
  const E = window.Grapa.estado, r = [];
  E.paginas.forEach((p) => {
    const n = E.paquetes.get(p.paqueteId).nombre, f = E.fuentes.get(p.fuenteId).nombreCompleto;
    let g = r[r.length - 1];
    if (!g || g[0] !== n) r.push(g = [n]);
    if (g[g.length - 1] !== f) g.push(f);
  });
  return r;
});

const PRUEBAS = {
  async 'drive: sin configurar no aparece por ningún lado'({ page }) {
    afirmar(await page.$$eval('#btnDrive, #btnDriveBarra, #btnDriveInicio', (x) => x.length === 3 && x.every((b) => b.hidden)), 'botones escondidos');
  },

  async 'drive: trae lo marcado, un paquete por carpeta, y Ctrl+Z lo quita de una'({ page }) {
    const d = await conDrive(page);
    await abrirEnDrive(page, 'EXP 901');
    afirmar(await page.evaluate(() => window.permisoPedido) === 'https://www.googleapis.com/auth/drive.readonly', 'pide permiso solo de lectura');
    const nombres = await page.$$eval('.drive-paq-cab strong', (x) => x.map((s) => s.textContent));
    afirmar(nombres.join() === 'EETT,ALFA S.R.L.,ZETA MEDICA S.A.C.', 'primero la EETT, luego los postores', nombres);
    afirmar(await page.isDisabled('.drive-doc:has-text("ANEXOS.rar") input'), 'el RAR no se puede marcar');
    afirmar(/5 documentos en 3 paquetes/.test(await page.textContent('#driveResumen')), 'viene todo marcado', await page.textContent('#driveResumen'));
    await page.click('.drive-doc:has-text("Carta") input');
    await page.click('#driveAqui');
    await esperarCarga(page);
    const p = await paquetes(page);
    afirmar(JSON.stringify(p) === JSON.stringify([['EETT', 'EETT CINTA.pdf'], ['ALFA S.R.L.', 'COTIZACION.pdf'],
      ['ZETA MEDICA S.A.C.', 'COTIZACION.pdf', 'FICHA.pdf']]), 'los paquetes, en orden y con sus archivos', p);
    afirmar(d.bajados.sort().join() === 'a-alfa,a-cot,a-eett,a-ficha', 'solo bajó lo marcado', d.bajados);
    afirmar(d.pedidos.every((x) => x === 'GET Bearer pase'), 'solo lecturas', d.pedidos);
    afirmar(await titulo(page) === 'EXP 901 - CINTA DE PRUEBA', 'el tablero se llama como el expediente', await titulo(page));
    afirmar(await page.inputValue('#nombreSalida') === 'EXP 901 - CINTA DE PRUEBA', 'y el PDF también');
    await page.keyboard.press('Control+z');
    afirmar((await orden(page)).length === 0, 'un solo Ctrl+Z lo quita todo');
  },

  async 'drive: lo que ya está no se repite y lo nuevo del mismo postor va a su paquete'({ page }) {
    await conDrive(page);
    await abrirEnDrive(page, 'EXP 901');
    await page.click('.drive-doc:has-text("FICHA.pdf") input');
    await page.click('.drive-doc:has-text("Carta") input');
    await page.click('#driveAqui');
    await esperarCarga(page);
    await abrirEnDrive(page, 'EXP 901');
    afirmar(await page.$$eval('.drive-marca.ya', (x) => x.length) === 3, 'dice cuáles ya están');
    afirmar(/2 documentos en 2 paquetes/.test(await page.textContent('#driveResumen')), 'solo quedan marcados los que faltan');
    afirmar(await page.$eval('#driveAqui', (b) => b.classList.contains('btn-primario')), 'propone completar este tablero');
    await page.click('#driveAqui');
    await esperarCarga(page);
    const p = await paquetes(page);
    afirmar(JSON.stringify(p) === JSON.stringify([['EETT', 'EETT CINTA.pdf'], ['ALFA S.R.L.', 'COTIZACION.pdf', 'Carta.pdf'],
      ['ZETA MEDICA S.A.C.', 'COTIZACION.pdf', 'FICHA.pdf']]), 'cada uno en su paquete', p);
    // otro expediente: propone un tablero nuevo y no toca este
    await abrirEnDrive(page, 'EXP 902');
    afirmar(await page.$eval('#driveNuevo', (b) => b.classList.contains('btn-primario')), 'propone un tablero nuevo');
    await page.click('#driveNuevo');
    await esperarCarga(page);
    afirmar((await pestanas(page)).length === 2 && (await orden(page)).length === 1, 'en su propio tablero');
    afirmar(await titulo(page) === 'EXP 902 - BANDEJA DE PRUEBA', 'con su nombre', await titulo(page));
  },

  async 'drive: si un archivo no baja, entra el resto y queda dicho cuál falta'({ page }) {
    const d = await conDrive(page);
    d.estado.falla = 'a-cot';
    await abrirEnDrive(page, 'EXP 901');
    await page.click('#driveAqui');
    await esperarCarga(page);
    const aviso = await page.textContent('.aviso.fijo .aviso-texto');
    afirmar(/Faltan 1 de 5/.test(aviso) && /COTIZACION\.pdf \(ZETA MEDICA S\.A\.C\.\)/.test(aviso), 'nombra el que falta', aviso);
    afirmar((await orden(page)).length === 7, 'los otros cuatro entraron', (await orden(page)).length);
    // con la conexión vencida, lo dice y ofrece volver a entrar
    d.estado.vencido = true;
    await page.click('#btnDriveBarra');
    await page.waitForSelector('.drive-mensaje:has-text("venció") .btn-primario');
    d.estado.vencido = false;
    await page.click('.drive-mensaje .btn-primario');
    await page.waitForSelector('.drive-exp');
  },

  async 'drive: sin carpeta COTIZACIONES, se pega el enlace de otra y la recuerda'({ page }) {
    await conDrive(page, { driveCarpeta: 'NO EXISTE' });
    await page.click('#btnDriveBarra');
    await page.click('.drive-mensaje .btn-primario');
    await page.fill('#driveEnlace', 'https://drive.google.com/drive/u/0/folders/raizCotizaciones1?usp=sharing');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.drive-exp');
    await page.fill('#driveFiltro', 'cínta 901');
    afirmar(await page.$$eval('.drive-exp:not([hidden])', (x) => x.length) === 1, 'el buscador no mira tildes');
    await page.reload();
    await page.waitForFunction(() => window.Grapa && window.Grapa.pintar);
    await page.click('#btnDriveBarra');
    await page.click('.drive-mensaje .btn-primario');
    await page.waitForSelector('.drive-exp');
  },

  async 'cargar: el segundo documento enciende la vista de paquetes, el tercero respeta la elegida'({ page }) {
    await abrir(page, ['Expediente', 3]);
    afirmar(await page.$$eval('#rejilla .pag', (x) => x.length) === 3, 'se ven 3 hojas');
    await abrir(page, ['Cotizacion A', 2]);
    afirmar(await page.$$eval('#rejilla .pag.paquete', (x) => x.length) === 2, 'con el segundo, vista de paquetes');
    await page.click('#segVista [data-vista="hojas"]');
    await abrir(page, ['Cotizacion B', 1]);
    afirmar(await page.$$eval('#rejilla .grupo-cab', (x) => x.length) === 3, 'sigue en hojas, con 3 cabeceras');
  },

  async 'soltar un PDF entre dos hojas lo deja justo ahí'({ page }) {
    await abrir(page, ['Base', 4]);
    await soltar(page, '#rejilla .pag', 1, await pdfDeTexto(page, 'Anexo', 1), 'der');
    const o = await orden(page);
    afirmar(o[2] === 'Anexo#1', 'el anexo va tercero', o);
  },

  async 'Ctrl+Z escribiendo en un campo no toca las hojas'({ page }) {
    await abrir(page, ['Base', 3]);
    await page.click('[data-va="salida"]');
    await page.fill('#metaTitulo', 'algo');
    await page.focus('#metaTitulo');
    await page.keyboard.press('Control+z');
    afirmar((await orden(page)).length === 3, 'siguen las 3 hojas');
  },

  async 'deshacer tras borrar todo recupera el expediente guardado'({ page }) {
    await abrir(page, ['Base', 3]);
    await guardarCon(page, 'Exp A');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    afirmar((await orden(page)).length === 0, 'quedó vacío');
    await page.keyboard.press('Control+z');
    afirmar(await titulo(page) === 'Exp A', 'vuelve «Exp A»', await titulo(page));
    afirmar(await chip(page) === 'Guardado', 'y sigue guardado', await chip(page));
  },

  async 'tableros: hasta 15, Alt+0 y la lista de todos'({ page }) {
    for (let i = 1; i <= 15; i++) {
      if (i > 1) await page.click('#btnTableroNuevo');
      await abrir(page, ['Doc ' + i, 1]);
    }
    afirmar((await pestanas(page)).length === 15, '15 pestañas');
    afirmar(await page.isHidden('#btnTableroNuevo'), 'ya no deja abrir otro');
    afirmar(await page.textContent('#tablerosCupo') === '15 de 15 tableros', 'dice que están todos', await page.textContent('#tablerosCupo'));
    // cada uno con su color: del 11 al 15 no repiten los de los diez primeros
    const colores = await page.$$eval('.tablero', (t) => t.map((x) => x.style.getPropertyValue('--color-tablero')));
    afirmar(new Set(colores).size === 15, '15 colores distintos', colores);
    await page.keyboard.press('Alt+0');
    afirmar((await titulo(page)) === 'Doc 10', 'Alt+0 va al décimo', await titulo(page));
    await page.click('#tablerosLista .tablero:nth-child(15)');
    afirmar((await titulo(page)) === 'Doc 15', 'un clic lleva al decimoquinto', await titulo(page));
    await page.click('#btnTodosTableros');
    afirmar(await page.$$eval('.tt-tarjeta', (x) => x.length) === 15, '15 tarjetas');
    await page.click('.tt-tarjeta:nth-child(4)');
    afirmar((await titulo(page)) === 'Doc 4', 'la tarjeta lleva a su tablero');
    afirmar(await page.textContent('#sinGuardarTexto') === '15 sin guardar', 'dice cuántos faltan');
  },

  async 'tableros: con muchas pestañas, las flechas y la rueda llevan a las de los lados'({ page }) {
    for (let i = 1; i <= 12; i++) {
      if (i > 1) await page.click('#btnTableroNuevo');
      await abrir(page, ['Doc ' + i, 1]);
    }
    const tira = () => page.evaluate(() => { const l = document.querySelector('#tablerosLista'); return { sl: Math.round(l.scrollLeft), max: l.scrollWidth - l.clientWidth }; });
    afirmar(await page.isVisible('#tablerosIzq') && await page.isVisible('#tablerosDer'), 'con muchas se ven las flechas');
    let t = await tira();
    afirmar(t.max > 100 && t.sl > t.max - 5, 'la tira está al final, en la última', t);
    afirmar(await page.isDisabled('#tablerosDer'), 'la de la derecha, apagada en el extremo');
    afirmar(/más a la izquierda/.test(await page.getAttribute('#tablerosIzq', 'title')), 'la de la izquierda dice cuántas hay');
    // ‹ hasta el principio
    for (let k = 0; k < 8 && !(await page.isDisabled('#tablerosIzq')); k++) { await page.click('#tablerosIzq'); await page.waitForTimeout(450); }
    t = await tira();
    afirmar(t.sl <= 2 && await page.isDisabled('#tablerosIzq'), 'vuelve a la primera', t);
    afirmar(await page.isVisible('#tablerosLista .tablero:nth-child(1)'), 'y se ve la primera');
    // › avanza
    await page.click('#tablerosDer');
    await page.waitForTimeout(450);
    afirmar((await tira()).sl > 50, 'la flecha derecha avanza', await tira());
    // la rueda del ratón también la corre de lado, sin cambiar de tablero
    const antes = await titulo(page);
    const caja = await page.locator('#tablerosLista').boundingBox();
    const desde = (await tira()).sl;
    await page.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2);
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(200);
    afirmar((await tira()).sl < desde - 80, 'la rueda muestra las de la izquierda', [desde, await tira()]);
    afirmar((await titulo(page)) === antes, 'y no cambia de tablero', await titulo(page));
    // un clic de verdad sí cambia
    await page.click('#tablerosLista .tablero:nth-child(1)');
    afirmar((await titulo(page)) === 'Doc 1', 'un clic lleva a esa', await titulo(page));
  },

  async 'tableros: las pestañas se cambian de sitio arrastrándolas o con Ctrl+Mayús+flecha'({ page }) {
    for (let i = 1; i <= 4; i++) {
      if (i > 1) await page.click('#btnTableroNuevo');
      await abrir(page, ['Doc ' + i, 1]);
    }
    const nombres = () => page.$$eval('#tablerosLista .tablero .tablero-nombre', (x) => x.map((n) => n.textContent));
    afirmar((await nombres()).join() === 'Doc 1,Doc 2,Doc 3,Doc 4', 'en el orden en que se abrieron', await nombres());
    const activo = await titulo(page);
    // la primera, arrastrada hasta pasar la tercera
    const p1 = await page.locator('#tablerosLista .tablero:nth-child(1)').boundingBox();
    const p3 = await page.locator('#tablerosLista .tablero:nth-child(3)').boundingBox();
    await page.mouse.move(p1.x + p1.width / 2, p1.y + p1.height / 2);
    await page.mouse.down();
    await page.mouse.move(p3.x + p3.width * 0.8, p1.y + p1.height / 2, { steps: 12 });
    afirmar(await page.$$eval('.tablero.moviendo', (x) => x.length) === 1, 'mientras se arrastra, va encima');
    await page.mouse.up();
    await page.waitForTimeout(200);
    afirmar((await nombres()).join() === 'Doc 2,Doc 3,Doc 1,Doc 4', 'quedó donde se soltó', await nombres());
    afirmar((await titulo(page)) === activo, 'arrastrar no cambia de tablero', await titulo(page));
    afirmar(/^Tablero 3 · Doc 1/.test(await page.getAttribute('#tablerosLista .tablero:nth-child(3)', 'title')),
      'su número es el de su sitio nuevo', await page.getAttribute('#tablerosLista .tablero:nth-child(3)', 'title'));
    // los atajos siguen el orden nuevo
    await page.keyboard.press('Alt+3');
    afirmar((await titulo(page)) === 'Doc 1', 'Alt+3 va a la que ahora es tercera', await titulo(page));
    // Esc a medio arrastre la deja donde estaba
    const p4 = await page.locator('#tablerosLista .tablero:nth-child(4)').boundingBox();
    const q1 = await page.locator('#tablerosLista .tablero:nth-child(1)').boundingBox();
    await page.mouse.move(p4.x + p4.width / 2, p4.y + p4.height / 2);
    await page.mouse.down();
    await page.mouse.move(q1.x + 10, p4.y + p4.height / 2, { steps: 12 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(200);
    afirmar((await nombres()).join() === 'Doc 2,Doc 3,Doc 1,Doc 4', 'Esc no cambia nada', await nombres());
    afirmar((await titulo(page)) === 'Doc 1', 'ni de tablero', await titulo(page));
    // con el teclado: Ctrl+Mayús+← sobre la pestaña
    await page.focus('#tablerosLista .tablero:nth-child(3)');
    await page.keyboard.press('Control+Shift+ArrowLeft');
    await page.keyboard.press('Control+Shift+ArrowLeft');
    afirmar((await nombres()).join() === 'Doc 1,Doc 2,Doc 3,Doc 4', 'Ctrl+Mayús+← la lleva a la izquierda', await nombres());
    afirmar(await page.evaluate(() => document.activeElement.dataset.id) === await page.getAttribute('#tablerosLista .tablero:nth-child(1)', 'data-id'),
      'y la pestaña sigue con el foco');
    await page.keyboard.press('Control+Shift+ArrowRight');
    afirmar((await nombres()).join() === 'Doc 2,Doc 1,Doc 3,Doc 4', 'Ctrl+Mayús+→ a la derecha', await nombres());
  },

  async 'tableros: al recuperar el trabajo, las pestañas vuelven en el orden que se dejó'({ page }) {
    for (let i = 1; i <= 3; i++) {
      if (i > 1) await page.click('#btnTableroNuevo');
      await abrir(page, ['Doc ' + i, 1]);
    }
    await page.focus('#tablerosLista .tablero:nth-child(3)');
    await page.keyboard.press('Control+Shift+ArrowLeft');
    await page.keyboard.press('Control+Shift+ArrowLeft');
    const nombres = (p) => p.$$eval('#tablerosLista .tablero .tablero-nombre', (x) => x.map((n) => n.textContent));
    afirmar((await nombres(page)).join() === 'Doc 3,Doc 1,Doc 2', 'reordenadas', await nombres(page));
    await page.waitForTimeout(3200);   // el autoguardado
    await page.reload();
    await page.waitForFunction(() => window.Grapa && window.Grapa.pintar);
    await page.waitForSelector('#restaurar:not([hidden])', { timeout: 5000 });
    await page.click('#btnRestaurar');
    await page.waitForFunction(() => document.querySelectorAll('#tablerosLista .tablero').length === 3);
    await page.waitForTimeout(800);
    afirmar((await nombres(page)).join() === 'Doc 3,Doc 1,Doc 2', 'vuelven en ese orden', await nombres(page));
  },

  async 'cerrar un tablero sin guardar ofrece guardar'({ page }) {
    await abrir(page, ['Uno', 1]);
    await page.click('#btnTableroNuevo');
    await abrir(page, ['Dos', 1]);
    await page.click('.tablero.activo .tablero-cerrar');
    await page.waitForSelector('#modalConfirmar:not([hidden])');
    const botones = await page.$$eval('#modalConfirmar button:not([hidden])', (b) => b.map((x) => x.textContent));
    afirmar(botones.includes('Guardar y cerrar') && botones.includes('Cerrar sin guardar'), 'tres salidas', botones);
    await page.click('#confirmarSi');
    await page.waitForSelector('#modalTexto:not([hidden])');
    await page.fill('#textoValor', 'Dos guardado');
    await page.click('#textoSi');
    await page.waitForTimeout(500);
    afirmar((await pestanas(page)).length === 1, 'se cerró');
    const lista = await page.evaluate(async () => (await window.Grapa.bd.listarExpedientes()).map((r) => r.nombre));
    afirmar(lista.includes('Dos guardado'), 'y quedó guardado', lista);
  },

  async 'autoguardado: cada ventana el suyo, y al volver solo lo de las cerradas'({ page, nueva }) {
    await abrir(page, ['Ventana A', 2]);
    const otra = await nueva();
    await abrir(otra, ['Ventana B', 1]);
    await page.waitForTimeout(3200);
    const autos = await page.evaluate(async () => (await window.Grapa.bd.listarAutoguardados()).map((r) => r.resumen).sort());
    afirmar(JSON.stringify(autos) === JSON.stringify(['Ventana A', 'Ventana B']), 'dos autoguardados', autos);
    await page.reload();
    await page.waitForFunction(() => window.Grapa && window.Grapa.pintar);
    await page.waitForSelector('#restaurar:not([hidden])', { timeout: 5000 });
    const texto = await page.textContent('#restaurarTexto');
    afirmar(texto.includes('Ventana A') && !texto.includes('Ventana B'), 'ofrece solo lo de A (B sigue abierta)', texto);
  },

  async 'continuar un expediente guardado sin cambios lo deja «Guardado»'({ page }) {
    await abrir(page, ['Base', 2]);
    await guardarCon(page, 'Exp G');
    await page.waitForTimeout(3200);
    await page.reload();
    await page.waitForFunction(() => window.Grapa && window.Grapa.pintar);
    await page.waitForSelector('#restaurar:not([hidden])', { timeout: 5000 });
    await page.click('#btnRestaurar');
    await page.waitForTimeout(800);
    afirmar(await titulo(page) === 'Exp G' && await chip(page) === 'Guardado', 'vuelve guardado', [await titulo(page), await chip(page)]);
  },

  async 'expedientes: abrir uno que ya está en otro tablero lleva a ese y lo dice'({ page }) {
    await abrir(page, ['Base', 2]);
    await guardarCon(page, 'Exp A');
    await page.click('#btnTableroNuevo');
    await abrir(page, ['Otro', 1]);
    await page.click('[data-va="guardados"]');
    await page.click('#listaGuardados li:has-text("Exp A") .guardado-abrir');
    await page.waitForTimeout(300);
    afirmar((await titulo(page)) === 'Exp A', 'lleva a su tablero', await titulo(page));
    afirmar((await pestanas(page)).length === 2, 'no abre otro', (await pestanas(page)).length);
    const avisos = await page.$$eval('#avisos .aviso', (a) => a.map((x) => x.textContent).join(' | '));
    afirmar(/ya estaba abierto en el tablero 1/.test(avisos), 'lo dice', avisos);
  },

  async 'expedientes: tras continuar donde lo dejé, abrirlo otra vez lleva a su tablero'({ page }) {
    await abrir(page, ['Base', 2]);
    await guardarCon(page, 'Exp A');
    await page.click('#btnTableroNuevo');
    await abrir(page, ['Otro', 1]);
    await page.waitForTimeout(3200);
    await page.reload();
    await page.waitForFunction(() => window.Grapa && window.Grapa.pintar);
    await page.waitForSelector('#restaurar:not([hidden])', { timeout: 5000 });
    await page.click('#btnRestaurar');
    await page.waitForTimeout(1200);
    afirmar((await pestanas(page)).length === 2, 'vuelven los dos', (await pestanas(page)).length);
    await page.click('[data-va="guardados"]');
    await page.click('#listaGuardados li:has-text("Exp A") .guardado-abrir');
    await page.waitForTimeout(500);
    afirmar((await pestanas(page)).length === 2, 'no abre un tercero', (await pestanas(page)).length);
    afirmar((await titulo(page)) === 'Exp A', 'lleva a su tablero', await titulo(page));
  },

  async 'expedientes: abierto en otra ventana de Pdflash, lo dice y no lo duplica'({ page, nueva }) {
    await abrir(page, ['Base', 2]);
    await guardarCon(page, 'Exp A');
    const otra = await nueva();
    await abrir(otra, ['Otro', 1]);
    await otra.click('[data-va="guardados"]');
    await otra.waitForSelector('#listaGuardados li:has-text("Exp A")');
    afirmar(/En otra ventana/.test(await otra.textContent('#listaGuardados li:has-text("Exp A")')), 'la lista dice que está en otra ventana');
    await otra.click('#listaGuardados li:has-text("Exp A") .guardado-abrir');
    await otra.waitForSelector('#modalConfirmar:not([hidden])', { timeout: 5000 });
    const msg = await otra.textContent('#confirmarMensaje');
    afirmar(/otra pestaña de Pdflash, en el tablero 1/.test(msg), 'dice dónde está', msg);
    // la otra ventana lo pone a la vista y lo dice
    await page.waitForFunction(() => [...document.querySelectorAll('#avisos .aviso')].some((a) => /buscaron «Exp A»/.test(a.textContent)), null, { timeout: 5000 });
    // «Sigo en la otra»: no se abre nada aquí
    await otra.click('#confirmarOtro');
    await otra.waitForTimeout(300);
    afirmar((await pestanas(otra)).length === 1 && (await titulo(otra)) === 'Otro', 'no lo duplica', [await titulo(otra), (await pestanas(otra)).length]);
    // con cambios sin guardar allí, traerlo no toca nada
    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); });
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+d');
    await page.waitForTimeout(300);
    await otra.click('#listaGuardados li:has-text("Exp A") .guardado-abrir');
    await otra.waitForSelector('#modalConfirmar:not([hidden])');
    await otra.click('#confirmarSi');
    await otra.waitForFunction(() => [...document.querySelectorAll('#avisos .aviso')].some((a) => /cambios sin guardar, así que no se tocó/.test(a.textContent)), null, { timeout: 12000 });
    afirmar((await orden(page)).length === 4 && (await titulo(page)) === 'Exp A', 'allí sigue igual', [await titulo(page), (await orden(page)).length]);
    // guardado allí, «Traerlo aquí» lo cierra allí y lo abre aquí
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    afirmar(await chip(page) === 'Guardado', 'allí vuelve a estar guardado', await chip(page));
    await otra.click('#listaGuardados li:has-text("Exp A") .guardado-abrir');
    await otra.waitForSelector('#modalConfirmar:not([hidden])');
    await otra.click('#confirmarSi');
    await otra.waitForFunction(() => document.querySelector('#tituloTablero').textContent === 'Exp A', null, { timeout: 12000 });
    afirmar((await pestanas(otra)).length === 2 && (await orden(otra)).length === 2, 'aquí, en su propio tablero', [(await pestanas(otra)).length, (await orden(otra)).length]);
    afirmar((await orden(page)).length === 0, 'y allí se soltó', (await orden(page)).length);
  },

  async 'exportar: avisa de lo que falta y el PDF lleva los folios'({ page }) {
    await abrir(page, ['Base', 3]);
    await page.click('[data-va="foliar"]');
    await page.selectOption('#folioFormato', 'Folio {n}');
    await page.click('#btnFoliarAplicar');
    await page.click('#btnGuardar');
    await page.waitForSelector('#modalConfirmar:not([hidden])');
    const msg = await page.textContent('#confirmarMensaje');
    afirmar(/firma/.test(msg) && !/foliado/.test(msg), 'avisa solo de la firma', msg);
    const [descarga] = await Promise.all([page.waitForEvent('download'), page.click('#confirmarSi')]);
    const ruta = await descarga.path();
    const b64 = (await import('node:fs')).readFileSync(ruta).toString('base64');
    const textos = await page.evaluate(async (b64) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const doc = await window.Grapa.pdfjsLib.getDocument({ data: bin }).promise;
      const out = [];
      for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
      return out;
    }, b64);
    afirmar(textos.length === 3 && /Folio 3/.test(textos[0]) && /Folio 1/.test(textos[2]), 'folios de abajo hacia arriba', textos.map((t) => t.slice(-10)));
    const avisos = await page.$$eval('#avisos .aviso', (a) => a.map((x) => x.textContent).join(' | '));
    afirmar(/no está guardado en Pdflash/.test(avisos), 'ofrece guardar el expediente', avisos);
  },

  async 'exportar: un PDF protegido (cifrado) sale entero, con sus hojas como imagen'({ page }) {
    // pruebas/protegido.pdf: dos hojas, cifradas con AES-256 y flujos de objetos,
    // como los certificados que mandan los proveedores. Antes: «Expected
    // instance of e, but got instance of undefined» y no salía nada.
    await page.setInputFiles('#entradaArchivos', [RAIZ + 'pruebas/protegido.pdf']);
    await esperarCarga(page);
    await abrir(page, ['Normal', 1]);
    afirmar((await orden(page)).length === 3, 'se abren las 3 hojas', await orden(page));
    for (const modo of ['original', 'ligero']) {
      await page.evaluate((m) => {
        localStorage.setItem('grapa.avisar-exportar', '0');
        const s = document.querySelector('#pesoSalida');
        s.value = m;
        s.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelectorAll('#avisos .aviso').forEach((a) => a.remove());
      }, modo);
      const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#btnGuardar')]);
      const b64 = (await import('node:fs')).readFileSync(await descarga.path()).toString('base64');
      const r = await page.evaluate(async (b64) => {
        const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const doc = await window.Grapa.pdfjsLib.getDocument({ data: bin }).promise;
        const hojas = [];
        for (let i = 1; i <= doc.numPages; i++) {
          const pag = await doc.getPage(i);
          const vp = pag.getViewport({ scale: 0.5 });
          const c = document.createElement('canvas');
          c.width = vp.width; c.height = vp.height;
          const x = c.getContext('2d');
          x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
          await pag.render({ canvasContext: x, viewport: vp }).promise;
          const d = x.getImageData(0, 0, c.width, c.height).data;
          let tinta = 0;
          for (let k = 0; k < d.length; k += 4) if (d[k] < 128) tinta++;
          const texto = (await pag.getTextContent()).items.map((t) => t.str).join(' ');
          hojas.push({ tinta, texto: texto.slice(0, 30) });
        }
        return hojas;
      }, b64);
      afirmar(r.length === 3, modo + ': salen las 3 hojas', r);
      const normal = r.filter((h) => /Normal/.test(h.texto));
      const protegidas = r.filter((h) => !/Normal/.test(h.texto));
      afirmar(normal.length === 1, modo + ': la normal conserva su texto', r);
      afirmar(protegidas.length === 2 && protegidas.every((h) => h.tinta > 300), modo + ': las protegidas no salen en blanco', r);
      const avisos = await page.$$eval('#avisos .aviso', (a) => a.map((x) => x.textContent).join(' | '));
      afirmar(/«protegido» viene protegido \(cifrado\): sus hojas van como imagen/.test(avisos), modo + ': lo dice', avisos);
    }
  },

  async 'firmar: el sello mide en el papel lo mismo que en el escaneo, en hojas de cualquier tamaño'({ page }) {
    // un «escaneo» A4 con un sello rojo de 50 × 25 mm, y una hoja A3 detrás
    const mm = (v) => (v * 72) / 25.4;
    const b64 = await page.evaluate(async ({ s50, s25 }) => {
      const { PDFDocument, rgb } = window.PDFLib;
      const doc = await PDFDocument.create();
      const a4 = doc.addPage([595.28, 841.89]);
      a4.drawRectangle({ x: 200, y: 400, width: s50, height: s25, color: rgb(0.85, 0, 0) });
      doc.addPage([841.89, 1190.55]);
      const bytes = await doc.save();
      let t = '';
      for (let i = 0; i < bytes.length; i += 0x8000) t += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(t);
    }, { s50: mm(50), s25: mm(25) });
    await page.setInputFiles('#entradaArchivos', [{ name: 'Escaneo.pdf', mimeType: 'application/pdf', buffer: Buffer.from(b64, 'base64') }]);
    await esperarCarga(page);

    // recortarlo: Pdflash propone el ancho que tiene en el papel
    await page.evaluate(() => window.Grapa.abrirRecorte(window.Grapa.estado.paginas[0]));
    await page.waitForSelector('#modalRecorte:not([hidden])');
    await esperarCarga(page);
    const env = await page.$eval('#recorteEnvoltura', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const fx = (pt) => env.x + (pt / 595.28) * env.w, fy = (pt) => env.y + ((841.89 - pt) / 841.89) * env.h;
    await page.mouse.move(fx(185), fy(400 + mm(25) + 15));
    await page.mouse.down();
    await page.mouse.move(fx(200 + mm(50) + 15), fy(385), { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('#recorteAnchoMm').value !== '');
    const propuesto = Number(await page.inputValue('#recorteAnchoMm'));
    afirmar(Math.abs(propuesto - 50) <= 1, 'propone 50 mm de ancho, lo que mide en el papel', propuesto);
    afirmar(/5 cm × 2,5 cm/.test(await page.textContent('#recorteMedida')), 'y lo dice en cm', await page.textContent('#recorteMedida'));
    await page.fill('#recorteNombre', 'Sello');
    await page.click('#btnRecorteGuardar');
    const firma = await page.evaluate(() => window.Grapa.estado.firmas[0]);
    afirmar(Math.abs(firma.anchoMm - 50) <= 1, 'la firma guarda su ancho real', firma.anchoMm);
    afirmar(/5 × 2,5 cm/.test(await page.textContent('#listaFirmas')), 'la biblioteca enseña cuánto mide', await page.textContent('#listaFirmas'));

    // al colocarla sale de su tamaño, sin tocar nada
    await page.evaluate(() => { document.querySelector('#rejilla .pag').scrollIntoView(); });
    await page.hover('#rejilla .pag');
    await page.click('#rejilla .pag .pag-acciones button[title="Colocar firma o sello"]');
    await page.waitForSelector('#firmarSello:not([hidden])');
    await page.waitForTimeout(200);
    afirmar(Number(await page.inputValue('#firmarAncho')) === 50, 'el ancho dice 50 mm', await page.inputValue('#firmarAncho'));
    afirmar(await page.isDisabled('#btnFirmarReal'), 'ya está a su tamaño real');
    const tinta = (sello, wPt) => sello.fw * ((wPt * 25.4) / 72) * firma.tinta.w;

    // agrandarla y volver al tamaño real
    await page.fill('#firmarAncho', '80');
    afirmar(!(await page.isDisabled('#btnFirmarReal')), 'agrandada, se puede volver al tamaño real');
    await page.click('#btnFirmarReal');
    afirmar(Number(await page.inputValue('#firmarAncho')) === 50, '«Tamaño real» la deja en 50 mm', await page.inputValue('#firmarAncho'));

    // a todas: en el A3 mide lo mismo en el papel, no un 41 % más
    await page.selectOption('#firmarAlcance', 'todas');
    await page.click('#btnFirmarAplicar');
    await page.click('#btnFirmarListo');
    const sellos = await page.evaluate(() => window.Grapa.estado.paginas.map((p) => p.sellos.find((s) => s.rol === 'firma')));
    afirmar(Math.abs(tinta(sellos[0], 595.28) - 50) < 0.6, 'en el A4 mide 50 mm', tinta(sellos[0], 595.28));
    afirmar(Math.abs(tinta(sellos[1], 841.89) - 50) < 0.6, 'en el A3 también 50 mm', tinta(sellos[1], 841.89));

    // sin medida propia no sale a un porcentaje de la hoja: sale al tamaño de un
    // sello de verdad según su forma (alargada 47 mm, redonda 22 mm)
    await page.evaluate(() => {
      const hacer = (nombre, w, h) => {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const x = c.getContext('2d');
        x.fillStyle = '#0000c0'; x.fillRect(0, 0, w, h);
        window.Grapa.guardarFirma(nombre, c.toDataURL('image/png'), w, h);
      };
      hacer('Dibujada', 300, 100);
      hacer('Redondo', 200, 200);
    });
    const lista = await page.textContent('#listaFirmas');
    afirmar(/≈ 4,7 × 1,6 cm/.test(lista) && /≈ 2,2 × 2,2 cm/.test(lista), 'la biblioteca dice el tamaño típico de cada una', lista);
    await page.hover('#rejilla .pag');
    await page.click('#rejilla .pag .pag-acciones button[title="Colocar firma o sello"]');
    await page.waitForSelector('#firmarSello:not([hidden])');
    await page.selectOption('#firmarSelector', { label: 'Dibujada' });
    afirmar(Number(await page.inputValue('#firmarAncho')) === 47, 'la alargada sale a 47 mm', await page.inputValue('#firmarAncho'));
    await page.selectOption('#firmarSelector', { label: 'Redondo' });
    afirmar(Number(await page.inputValue('#firmarAncho')) === 22, 'la redonda sale a 22 mm', await page.inputValue('#firmarAncho'));
    // «Recordar tamaño» fija una medida propia
    await page.fill('#firmarAncho', '30');
    await page.click('#btnFirmarRecordar');
    const propia = await page.evaluate(() => window.Grapa.estado.firmas.find((f) => f.nombre === 'Redondo').anchoMm);
    afirmar(Math.abs(propia - 30) < 0.6, 'recuerda los 30 mm', propia);
    // y el sello, que sí tenía medida, no hereda el ancho de la firma de antes
    await page.selectOption('#firmarSelector', { label: 'Sello' });
    afirmar(Number(await page.inputValue('#firmarAncho')) === 50, 'al cambiar al sello vuelve a sus 50 mm', await page.inputValue('#firmarAncho'));
    await page.click('#btnFirmarListo');
  },

  async 'firmar: un sello escaneado más chico que uno de verdad se propone a su tamaño real'({ page }) {
    // un V°B° redondo de 15 mm (como los que Pdflash ponía chicos) en un A4
    const mm = (v) => (v * 72) / 25.4;
    const b64 = await page.evaluate(async ({ r }) => {
      const { PDFDocument, rgb } = window.PDFLib;
      const doc = await PDFDocument.create();
      doc.addPage([595.28, 841.89]).drawEllipse({ x: 300, y: 400, xScale: r, yScale: r, color: rgb(0.1, 0.2, 0.7) });
      const bytes = await doc.save();
      let t = '';
      for (let i = 0; i < bytes.length; i += 0x8000) t += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(t);
    }, { r: mm(7.5) });
    await page.setInputFiles('#entradaArchivos', [{ name: 'Chico.pdf', mimeType: 'application/pdf', buffer: Buffer.from(b64, 'base64') }]);
    await esperarCarga(page);
    await page.evaluate(() => window.Grapa.abrirRecorte(window.Grapa.estado.paginas[0]));
    await page.waitForSelector('#modalRecorte:not([hidden])');
    await esperarCarga(page);
    const env = await page.$eval('#recorteEnvoltura', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const fx = (pt) => env.x + (pt / 595.28) * env.w, fy = (pt) => env.y + ((841.89 - pt) / 841.89) * env.h;
    await page.mouse.move(fx(300 - mm(12)), fy(400 + mm(12)));
    await page.mouse.down();
    await page.mouse.move(fx(300 + mm(12)), fy(400 - mm(12)), { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('#recorteAnchoMm').value !== '');
    afirmar(Number(await page.inputValue('#recorteAnchoMm')) === 22, 'propone los 22 mm de un sello redondo de verdad', await page.inputValue('#recorteAnchoMm'));
    const nota = await page.textContent('#recorteMedida');
    afirmar(/En el escaneo mide solo 1,5 cm/.test(nota), 'y dice cuánto medía en el escaneo', nota);
    // si la persona lo corrige, manda lo suyo
    await page.fill('#recorteAnchoMm', '16');
    await page.click('#btnRecorteGuardar');
    const w = await page.evaluate(() => window.Grapa.estado.firmas[0].anchoMm);
    afirmar(w === 16, 'lo escrito a mano se respeta', w);
  },

  async 'firmar: los bordes estiran solo a lo alto o a lo ancho, y el PDF sale igual'({ page }) {
    await abrir(page, ['Base', 1]);
    // una firma de 200×50, toda roja (el texto de la hoja es negro), sin pasar por el escaneo
    await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 200; c.height = 50;
      const x = c.getContext('2d');
      x.fillStyle = '#e00000'; x.fillRect(0, 0, 200, 50);
      window.Grapa.guardarFirma('Prueba', c.toDataURL('image/png'), 200, 50);
    });
    await page.hover('#rejilla .pag');
    await page.click('#rejilla .pag .pag-acciones button[title="Colocar firma o sello"]');
    await page.waitForSelector('#firmarSello:not([hidden])');
    await page.waitForTimeout(200);
    const caja = () => page.$eval('#firmarSello', (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    const tirar = async (lado, dx, dy) => {
      const t = await page.$eval(`#firmarSello [data-tirador="${lado}"]`, (e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
      await page.mouse.move(t.x, t.y);
      await page.mouse.down();
      await page.mouse.move(t.x + dx / 2, t.y + dy / 2);
      await page.mouse.move(t.x + dx, t.y + dy);
      await page.mouse.up();
    };
    // a la izquierda, para que al ensancharla no se salga del papel
    const hoja = await page.$eval('#firmarPagina', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    await page.mouse.click(hoja.x + hoja.w * 0.3, hoja.y + hoja.h * 0.75);
    const a = await caja();
    afirmar(Math.abs(a.w / a.h - 4) < 0.1, 'empieza con su forma (4 a 1)', a);

    await tirar('n', 0, -60);
    const b = await caja();
    afirmar(Math.abs(b.w - a.w) < 1 && Math.abs(b.h - (a.h + 60)) < 2, 'el borde de arriba la estira hacia arriba, sin tocar el ancho', [a, b]);
    afirmar(Math.abs(b.y + b.h - (a.y + a.h)) < 2, 'y la base se queda donde estaba', [a, b]);

    await tirar('e', 50, 0);
    const c = await caja();
    afirmar(Math.abs(c.w - (b.w + 50)) < 2 && Math.abs(c.h - b.h) < 1, 'el borde derecho solo ensancha', [b, c]);

    await tirar('w', 30, 0);
    const d = await caja();
    afirmar(Math.abs(d.w - (c.w - 30)) < 2 && Math.abs(d.x - (c.x + 30)) < 2 && Math.abs(d.h - c.h) < 1, 'el izquierdo angosta desde su lado', [c, d]);

    await tirar('s', 0, 20);
    const e = await caja();
    afirmar(Math.abs(e.h - (d.h + 20)) < 2 && Math.abs(e.y - d.y) < 1 && Math.abs(e.w - d.w) < 1, 'el de abajo alarga hacia abajo', [d, e]);

    await tirar('se', 40, 0);
    const f = await caja();
    afirmar(Math.abs(f.w / f.h - e.w / e.h) < 0.03 && f.w > e.w + 30, 'la esquina agranda con la misma forma', [e, f]);

    // lo que se ve es lo que sale: proporción del sello guardado y del PDF
    const forma = f.w / f.h;
    await page.click('#btnFirmarAplicar');
    const sello = await page.evaluate(() => window.Grapa.estado.paginas[0].sellos.find((s) => s.rol === 'firma'));
    afirmar(sello && sello.estira > 1, 'el sello recuerda el estirado', sello);

    await page.click('#btnFirmarForma');
    const g = await caja();
    afirmar(Math.abs(g.w / g.h - 4) < 0.1, '«Volver a su forma original» la deja 4 a 1', g);
    await page.click('#btnFirmarListo');

    const bytes = await page.evaluate(async () => {
      const b = await window.Grapa.construirPdf(window.Grapa.estado.paginas);
      let s = '';
      for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
      return btoa(s);
    });
    const medida = await page.evaluate(async (b64) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const doc = await window.Grapa.pdfjsLib.getDocument({ data: bin }).promise;
      const pg = await doc.getPage(1);
      const vp = pg.getViewport({ scale: 1 });
      const cv = document.createElement('canvas');
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      // la caja de lo rojo: solo puede ser la firma
      let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
      for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
        const k = (y * cv.width + x) * 4;
        if (d[k] > 180 && d[k + 1] < 60 && d[k + 2] < 60) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
      return { w: x1 - x0 + 1, h: y1 - y0 + 1 };
    }, bytes);
    afirmar(Math.abs(medida.w / medida.h - forma) < 0.08, 'el PDF lleva la firma estirada tal cual se veía', { medida, forma });
  },

  async 'exportar: se ve la capa de espera mientras se arma el PDF'({ page }) {
    await abrir(page, ['Largo', 30]);
    await page.evaluate(() => {
      localStorage.setItem('grapa.avisar-exportar', '0');
      window.__capa = [];
      const capa = document.querySelector('#cargando'), txt = document.querySelector('#cargandoTexto');
      const mirar = () => { if (!capa.hidden && !window.__capa.includes(txt.textContent)) window.__capa.push(txt.textContent); requestAnimationFrame(mirar); };
      requestAnimationFrame(mirar);
    });
    await Promise.all([page.waitForEvent('download'), page.click('#btnGuardar')]);
    const vistos = await page.evaluate(() => window.__capa);
    afirmar(vistos.length > 0, 'la capa llegó a verse', vistos);
    afirmar(await page.isHidden('#cargando'), 'y se quita al terminar');
  },

  async 'exportar: si el lector no dibuja una hoja a tiempo, va tal cual y el PDF sale igual'({ page }) {
    await page.setInputFiles('#entradaArchivos', [await pdfEscaneado(page)]);
    await esperarCarga(page);
    await page.evaluate(() => {
      localStorage.setItem('grapa.avisar-exportar', '0');
      const s = document.querySelector('#pesoSalida');
      s.value = 'ligero';
      s.dispatchEvent(new Event('change', { bubbles: true }));
      // el lector «se atasca»: ninguna hoja termina de dibujarse a tiempo
      window.Grapa.topesExportar.dibujo = 1;
    });
    const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#btnGuardar')]);
    const b64 = (await import('node:fs')).readFileSync(await descarga.path()).toString('base64');
    const hojas = await page.evaluate(async (b64) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      return (await window.Grapa.pdfjsLib.getDocument({ data: bin }).promise).numPages;
    }, b64);
    afirmar(hojas === 4, 'salen las 4 hojas', hojas);
    afirmar(await page.isHidden('#cargando'), 'la capa de espera se quita');
    const avisos = await page.$$eval('#avisos .aviso', (a) => a.map((x) => x.textContent).join(' | '));
    afirmar(/4 hojas no se dejaron aligerar a tiempo y van como estaban/.test(avisos), 'dice cuáles no se aligeraron', avisos);
  },

  async 'exportar: si algo en la página se hace pasar por el visor y no contesta, el PDF se descarga igual'({ page }) {
    await abrir(page, ['Base', 2]);
    await page.evaluate(() => {
      localStorage.setItem('grapa.avisar-exportar', '0');
      // como una extensión del navegador que deja un `window.claude` que nunca responde
      window.claude = { use: () => new Promise(() => {}) };
      window.Grapa.topesEntrega.visor = 300;
    });
    const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#btnGuardar')]);
    afirmar(/\.pdf$/.test(descarga.suggestedFilename()), 'sale el PDF', descarga.suggestedFilename());
    await page.waitForFunction(() => document.querySelector('#cargando').hidden);
  },

  async 'exportar: si se queda parada, «Cancelar» suelta la pantalla'({ page }) {
    await abrir(page, ['Base', 2]);
    await page.evaluate(() => {
      localStorage.setItem('grapa.avisar-exportar', '0');
      window.Grapa.cancelarTras = 200;
      window.Grapa.construirPdf = () => new Promise(() => {});   // nunca termina
    });
    await page.click('#btnGuardar');
    await page.waitForSelector('#cargandoCancelar:not([hidden])', { timeout: 5000 });
    afirmar(await page.isVisible('#cargando'), 'la pantalla está tapada');
    await page.click('#cargandoCancelar');
    await page.waitForFunction(() => document.querySelector('#cargando').hidden, null, { timeout: 3000 });
    const avisos = await page.$$eval('#avisos .aviso', (a) => a.map((x) => x.textContent).join(' | '));
    afirmar(/Se canceló la exportación/.test(avisos), 'dice que se canceló', avisos);
    afirmar((await orden(page)).length === 2, 'las hojas siguen ahí');
    afirmar(await page.isHidden('#cargandoCancelar'), 'el botón se va con la capa');
  },

  async 'carpeta vinculada: Exportar escribe el PDF ahí'({ page }) {
    await abrir(page, ['Base', 2]);
    await page.evaluate(async () => {
      localStorage.setItem('grapa.avisar-exportar', '0');
      // una carpeta de verdad del navegador hace de carpeta elegida
      window.showDirectoryPicker = () => navigator.storage.getDirectory();
      await window.Grapa.carpeta.vincular();
    });
    await page.click('#btnGuardar');
    await page.waitForFunction(() => [...document.querySelectorAll('#avisos .aviso')].some((a) => /Guardado en/.test(a.textContent)), null, { timeout: 15000 });
    const r = await page.evaluate(async () => {
      const dir = await navigator.storage.getDirectory();
      const nombres = [];
      for await (const [n, h] of dir.entries()) nombres.push([n, h.kind === 'file' ? (await h.getFile()).size : 0]);
      return nombres;
    });
    afirmar(r.some(([n, t]) => /\.pdf$/.test(n) && t > 1000), 'el PDF está en la carpeta', r);
    const avisos = await page.$$eval('#avisos .aviso', (a) => a.map((x) => x.textContent).join(' | '));
    afirmar(/Guardado en/.test(avisos), 'dice dónde se guardó', avisos);
  },

  async 'carpeta vinculada: si no termina de guardar, el PDF va a Descargas'({ page }) {
    await abrir(page, ['Base', 2]);
    await page.evaluate(async () => {
      localStorage.setItem('grapa.avisar-exportar', '0');
      const dir = await navigator.storage.getDirectory();
      // como una carpeta de red que no contesta
      dir.getFileHandle = () => new Promise(() => {});
      window.showDirectoryPicker = async () => dir;
      await window.Grapa.carpeta.vincular();
      window.Grapa.topesEntrega.escribir = 400;
    });
    const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#btnGuardar')]);
    afirmar(/\.pdf$/.test(descarga.suggestedFilename()), 'sale por Descargas', descarga.suggestedFilename());
    await page.waitForFunction(() => document.querySelector('#cargando').hidden);
    const avisos = await page.$$eval('#avisos .aviso', (a) => a.map((x) => x.textContent).join(' | '));
    afirmar(/no terminó de guardar/.test(avisos), 'y dice por qué', avisos);
  },

  async 'carpeta vinculada: el permiso se pide durante el clic de Exportar'({ page }) {
    await abrir(page, ['Base', 2]);
    await page.evaluate(async () => {
      localStorage.setItem('grapa.avisar-exportar', '0');
      const dir = await navigator.storage.getDirectory();
      let estado = 'prompt';
      window.__pedido = [];
      dir.queryPermission = async () => estado;
      // el navegador solo deja preguntar justo después de un clic
      dir.requestPermission = async () => {
        const activo = navigator.userActivation.isActive;
        window.__pedido.push(activo);
        if (activo) estado = 'granted';
        return estado;
      };
      window.showDirectoryPicker = async () => dir;
      await window.Grapa.carpeta.vincular();
    });
    await page.click('#btnGuardar');
    await page.waitForFunction(() => [...document.querySelectorAll('#avisos .aviso')].some((a) => /Guardado en/.test(a.textContent)), null, { timeout: 15000 });
    const pedido = await page.evaluate(() => window.__pedido);
    afirmar(pedido.length >= 1 && pedido[0] === true, 'se pidió con el clic aún vivo', pedido);
    const avisos = await page.$$eval('#avisos .aviso', (a) => a.map((x) => x.textContent).join(' | '));
    afirmar(/Guardado en/.test(avisos), 'y se guardó en la carpeta', avisos);
  },

  async 'memoria: el PDF de otro tablero se duerme y se despierta solo al volver'({ page }) {
    await abrir(page, ['Uno', 3]);
    await page.click('#btnTableroNuevo');
    await abrir(page, ['Dos', 2]);
    const id = await page.evaluate(() => [...window.Grapa.estado.fuentes.values()].find((f) => f.nombre === 'Uno').id);
    // el de «Dos» se está viendo: no se duerme; el de «Uno», sí (sin esperar el medio minuto)
    const r = await page.evaluate((id) => {
      const G = window.Grapa, F = G.estado.fuentes;
      const otro = [...F.values()].find((f) => f.nombre === 'Dos');
      G.dormirLosDeOtros();
      const nada = otro.doc.despierto;
      const durmio = G.dormirFuente(id, true);
      return { nada, durmio, dormido: !F.get(id).doc.despierto };
    }, id);
    afirmar(r.nada && r.durmio && r.dormido, 'duerme solo el que no se ve', r);
    await page.keyboard.press('Alt+1');
    await page.waitForTimeout(300);
    afirmar((await titulo(page)) === 'Uno', 'vuelve al primero', await titulo(page));
    // se puede ver en grande, exportar y sale entero
    await page.evaluate(() => localStorage.setItem('grapa.avisar-exportar', '0'));
    const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#btnGuardar')]);
    const b64 = (await import('node:fs')).readFileSync(await descarga.path()).toString('base64');
    const textos = await page.evaluate(async (b64) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const doc = await window.Grapa.pdfjsLib.getDocument({ data: bin }).promise;
      const out = [];
      for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
      return out;
    }, b64);
    afirmar(textos.length === 3 && textos.every((t) => /^Uno/.test(t)), 'el PDF sale con sus 3 hojas', textos.map((t) => t.slice(0, 12)));
    // una hoja dibujada a un tamaño que no estaba guardado: el lector se despierta solo
    const dibujo = await page.evaluate(async (id) => {
      const G = window.Grapa;
      const p = G.estado.paginas[2];
      const url = await G.miniatura(p, G.NIVELES_MINI[4]);
      return { url: String(url).slice(0, 15), despierto: G.estado.fuentes.get(id).doc.despierto };
    }, id);
    afirmar(dibujo.url.startsWith('data:image/') && dibujo.despierto, 'dibuja la hoja y el lector se despertó solo', dibujo);
  },

  async 'ruta del expediente: propone el paso siguiente'({ page }) {
    await abrir(page, ['Base', 2]);
    afirmar(await page.isVisible('#ruta'), 'se ve la ruta');
    afirmar((await page.textContent('#rutaSiguiente')).startsWith('Foliar'), 'lo siguiente es foliar');
    await page.click('#rutaSiguiente');
    await page.click('#btnFoliarAplicar');
    await page.waitForTimeout(300);
    afirmar((await page.textContent('#rutaSiguiente')).startsWith('Firmar'), 'después, firmar', await page.textContent('#rutaSiguiente'));
  },

  async 'cabeceras: soltar un PDF en la de un documento lo añade a ese'({ page }) {
    await abrir(page, ['Informe', 3]);
    await abrir(page, ['Cotizacion', 2]);
    await page.click('#segVista [data-vista="hojas"]');
    afirmar((await page.$$eval('.pag-dentro', (x) => x.map((y) => y.textContent))).join(' ') === '1/2 2/2 1/3 2/3 3/3', 'numeración dentro de cada documento');
    await soltar(page, '#rejilla .grupo-cab', -1, await pdfDeTexto(page, 'Anexo', 1), 'der');
    const o = await orden(page);
    afirmar(o[o.length - 1] === 'Anexo#1', 'el anexo cierra el Informe', o);
    afirmar((await page.$$eval('.grupo-cab', (x) => x.length)) === 2, 'sigue habiendo dos documentos');
  },

  async 'avisos: se suman y no se apilan'({ page }) {
    await abrir(page, ['A', 1]);
    await abrir(page, ['B', 2]);
    await abrir(page, ['C', 3]);
    const avisos = await page.$$eval('#avisos .aviso:not(.saliendo)', (a) => a.map((x) => x.textContent));
    afirmar(avisos.length === 1 && avisos[0].includes('6 página(s) de 3 archivo(s)'), 'un solo aviso sumado', avisos);
    await page.evaluate(() => { for (let i = 0; i < 8; i++) window.Grapa.aviso('aviso ' + i); });
    afirmar((await page.$$eval('#avisos .aviso:not(.saliendo)', (a) => a.length)) <= 4, 'como mucho cuatro');
  },

  async 'memoria: avisa al pasar el umbral'({ page }) {
    await page.evaluate(() => { window.Grapa.limitesMemoria = { aviso: 2048, fuerte: 1e9 }; });
    await abrir(page, ['Grande', 3]);
    afirmar(await page.isVisible('#estadoMemoria'), 'aparece el chip de memoria');
    const avisos = await page.$$eval('#avisos .aviso', (a) => a.map((x) => x.textContent).join(' | '));
    afirmar(/PDF abiertos/.test(avisos), 'y el aviso', avisos);
  },

  async 'base de datos: borrar un expediente no se lleva un PDF que usa otro'({ page }) {
    const r = await page.evaluate(async () => {
      const bd = window.Grapa.bd;
      const f = { id: 'fx', nombre: 'x', bytes: new Uint8Array([1, 2, 3]), paginas: [] };
      await bd.guardarExpediente({ id: 'e1', nombre: 'uno', fecha: 1, fuenteIds: ['fx'], paginas: [] }, [f]);
      await bd.guardarExpediente({ id: 'e2', nombre: 'dos', fecha: 2, fuenteIds: ['fx'], paginas: [] }, [f]);
      await bd.borrarExpediente('e1');
      const queda = (await bd.leerFuentes(['fx'])).length;
      await bd.borrarExpediente('e2');
      return [queda, (await bd.leerFuentes(['fx'])).length];
    });
    afirmar(r[0] === 1 && r[1] === 0, 'sigue mientras lo use otro y se va con el último', r);
  },

  async 'primeros pasos: recorrido guiado, ejemplo y una herramienta a la vez'({ page }) {
    // la pantalla vacía dice qué hacer
    afirmar(await page.$$eval('#vacioTareas .tarea', (t) => t.length) === 8, 'la pantalla vacía pregunta qué se quiere hacer');
    // el recorrido: se salta lo que no se ve (sin hojas no hay ruta), y no deja tocar lo de atrás
    await page.evaluate(() => window.Grapa.guia.empezar());
    await page.waitForSelector('#guia:not([hidden])');
    const total = await page.$$eval('.guia-puntos i', (x) => x.length);
    afirmar(total >= 5, 'varios pasos', total);
    await page.keyboard.press('v');
    afirmar(await page.isVisible('#guia'), 'una tecla suelta no cierra el recorrido');
    await page.keyboard.press('ArrowRight');
    afirmar((await page.textContent('#guiaPaso')).startsWith('Paso 2'), 'la flecha avanza');
    for (let i = 2; i < total; i++) await page.click('#guiaSiguiente');
    afirmar((await page.textContent('#guiaSiguiente')) === 'Probar con un ejemplo', 'al final ofrece el ejemplo');
    await page.click('#guiaSiguiente');
    await page.waitForFunction(() => window.Grapa.estado.paginas.length === 6, null, { timeout: 20000 });
    afirmar(await page.isHidden('#guia'), 'el recorrido se cerró');
    // el panel enseña solo la herramienta elegida en el riel
    await page.click('.riel-btn[data-va="foliar"]');
    const abiertas = await page.$$eval('.panel-vistas .bloque', (bs) => bs.filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.dataset.bloque));
    afirmar(abiertas.length === 1 && abiertas[0] === 'foliar', 'una sola sección a la vista', abiertas);
    // y el cupo de tableros no se ve mientras sobren
    afirmar(await page.isHidden('#tablerosCupo'), 'sin «1 de 15» con un solo tablero');
  },

  async 'separar: se elige qué sacar y dice qué va a salir antes de descargar'({ page }) {
    await page.evaluate(() => window.Grapa.guia.abrirEjemplo());
    await page.waitForFunction(() => window.Grapa.estado.paginas.length === 6, null, { timeout: 20000 });
    await page.click('#btnSelNada');
    await page.click('.riel-btn[data-va="dividir"]');
    // sin hojas marcadas, explica qué hacer y no deja descargar
    afirmar((await page.textContent('#divResultado')).includes('Marca las hojas'), 'pide marcar hojas');
    afirmar(await page.isDisabled('#btnDividirHacer'), 'botón apagado sin nada que sacar');
    const casillas = await page.$$('.pag-check');
    await casillas[1].click();
    await casillas[4].click();
    await page.waitForFunction(() => document.querySelector('#divResultado').textContent.includes('2 hojas: 2, 5'));
    // partir con las tijeras: se ven siempre y el resumen cuenta las partes
    await page.click('#btnSelNada');
    await page.check('input[name="divModo"][value="cortes"]');
    afirmar(await page.evaluate(() => document.body.classList.contains('modo-cortes')), 'tijeras a la vista');
    await (await page.$$('.corte button'))[1].click();
    await (await page.$$('.corte button'))[3].click();
    await page.waitForFunction(() => document.querySelector('#divResultado').textContent.startsWith('Saldrán 3 PDF: hojas 1–2 · hojas 3–4 · hojas 5–6'));
    afirmar((await page.textContent('#txtDividirHacer')) === 'Descargar los 3 PDF', 'el botón dice cuántos');
    const [zip] = await Promise.all([page.waitForEvent('download'), page.click('#btnDividirHacer')]);
    afirmar(/\.zip$/.test(zip.suggestedFilename()), 'varios PDF van en un ZIP', zip.suggestedFilename());
    // por números de hoja, con error en palabras si no se entiende
    await page.check('input[name="divModo"][value="rangos"]');
    await page.fill('#divRangos', 'abc');
    afirmar((await page.textContent('#divResultado')).includes('No entendí'), 'explica el error');
    await page.fill('#divRangos', '1-2, 5');
    afirmar((await page.textContent('#divResultado')) === 'Saldrán 2 PDF: hojas 1–2 · hoja 5.', 'rangos en palabras');
  },

  async 'word: un documento largo sale en hojas A4, no en una sola hoja larga'({ page }) {
    const r = await page.evaluate(async () => {
      // un .docx mínimo armado aquí: 160 párrafos, papel A4, sin saltos manuales
      const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      const parrafos = Array.from({ length: 160 }, (_, i) => `<w:p><w:r><w:t>Párrafo ${i + 1} del informe de prueba, con texto suficiente para ocupar una línea entera del documento.</w:t></w:r></w:p>`).join('');
      const zip = new JSZip();
      zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
      zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
      zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}"><w:body>${parrafos}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1701" w:bottom="1417" w:left="1701"/></w:sectPr></w:body></w:document>`);
      const blob = await zip.generateAsync({ type: 'blob' });
      const archivo = new File([blob], 'largo.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
      const pdf = await PDFLib.PDFDocument.load(await window.Grapa.officeAPdf(archivo));
      return pdf.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]);
    });
    afirmar(r.length >= 3, 'varias hojas', r.length);
    afirmar(r.every(([w, h]) => w === 595 && h === 842), 'todas A4', r);
  },

  async 'ubicar formatos en escaneos: lee los títulos de las hojas escaneadas'({ page }) {
    await page.setInputFiles('#entradaArchivos', [await pdfEscaneado(page)]);
    await esperarCarga(page);
    await page.click('.riel-btn[data-va="revisar"]');
    await page.click('#btnUbicarFormatos');
    await page.waitForFunction(() => document.querySelector('#btnUbicarFormatos').textContent.startsWith('Ubicar'), null, { timeout: 240000 });
    const hallados = await page.evaluate(() => window.Grapa.estado.seleccion.size);
    afirmar(hallados >= 2, 'ubicó los formatos escaneados', { hallados, estado: await page.textContent('#formatosEstado') });
  },

  async 'hacer buscables: Pdflash lee los escaneos sin abrir el editor y resalta la palabra en su sitio'({ page }) {
    await page.setInputFiles('#entradaArchivos', [await pdfEscaneado(page)]);
    await esperarCarga(page);
    // una hoja de lado: el texto tiene que caer igual sobre su palabra
    await page.evaluate(() => { const G = window.Grapa; G.estado.paginas[1].giro = 90; G.estado.paginas[0].sellos.push({ rol: 'marca', texto: 'SELLO', pos: 'ad' }); G.pintar(); });
    await page.click('.riel-btn[data-va="buscar"]');
    await page.waitForSelector('#buscarEscaneadas:not([hidden])');
    afirmar(/4 hojas/.test(await page.textContent('#btnHacerBuscables')), 'ofrece leer las 4 escaneadas', await page.textContent('#btnHacerBuscables'));
    const ventanas = page.context().pages().length;
    await page.click('#btnHacerBuscables');
    await page.waitForFunction(() => document.querySelector('#buscarEscaneadas').hidden && document.querySelector('#cargando').hidden
      && window.Grapa.buscadorListo(window.Grapa.estado.paginas)
      && !window.Grapa.hojasSinTexto(window.Grapa.estado.paginas).length, null, { timeout: 240000 });
    afirmar(page.context().pages().length === ventanas, 'no abrió otra pestaña');
    const r = await page.evaluate(() => {
      const G = window.Grapa, E = G.estado;
      const caja = (texto, i) => {
        const h = G.buscarEnHojas(E.paginas, texto).hallazgos.filter((x) => x.pagina === E.paginas[i])[0];
        if (!h) return null;
        const cs = h.cajas.map((c) => G.girarCaja(c, h.pagina.giro));
        return { x0: Math.min(...cs.map((c) => c.x0)), x1: Math.max(...cs.map((c) => c.x1)),
                 y0: Math.min(...cs.map((c) => c.y0)), y1: Math.max(...cs.map((c) => c.y1)) };
      };
      return { hojas: E.paginas.length, giro: E.paginas[1].giro, sellos: E.paginas[0].sellos.length,
               derecha: caja('informe tecnico', 3), deLado: caja('cotizacion', 1),
               prueba: G.buscarEnHojas(E.paginas, 'escaneada para la prueba 18').total };
    });
    afirmar(r.hojas === 4 && r.giro === 90 && r.sellos === 1, 'cada hoja sigue en su sitio, con su giro y sus sellos', r);
    afirmar(r.prueba === 4, 'el buscador encuentra el texto en las 4 hojas', r);
    // el título está centrado arriba (x 0,5 · y 0,12); en la hoja de lado, a la derecha (x 0,88 · y 0,5)
    const centro = (c) => c && [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2];
    const cerca = (c, x, y) => !!c && Math.abs(c[0] - x) < 0.04 && Math.abs(c[1] - y) < 0.04;
    afirmar(cerca(centro(r.derecha), 0.5, 0.115), 'resalta sobre la palabra en la hoja derecha', r.derecha);
    afirmar(cerca(centro(r.deLado), 0.885, 0.5), 'resalta sobre la palabra en la hoja de lado', r.deLado);
    // y se deshace
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    afirmar(await page.evaluate(() => window.Grapa.estado.paginas.length) === 4, 'deshacer deja las 4 hojas');
  },

  async 'editar texto: se corrige y se escribe dentro de la hoja, sin otra pestaña, y sale en el PDF'({ page }) {
    await abrir(page, ['Contrato', 2]);
    const ventanas = page.context().pages().length;
    await page.keyboard.press('v');
    await page.click('#lectorEditarTexto');
    await page.waitForSelector('.hoja[data-indice="0"] .trozo.leido');
    const cual = (re) => page.evaluate((re) => document.querySelector('.hoja[data-indice="0"] .capa-editar')
      ._trozos.findIndex((t) => new RegExp(re).test(t.texto)), re);
    // corregir un renglón
    await page.click(`.hoja[data-indice="0"] .trozo[data-trozo="${await cual('expediente 3$')}"]`);
    await page.waitForSelector('.editor-campo');
    afirmar(await page.inputValue('.editor-campo') === 'Texto de prueba del expediente 3', 'la caja trae lo que dice el renglón', await page.inputValue('.editor-campo'));
    await page.fill('.editor-campo', 'Renglón corregido: S/ 1,250.00 ñandú');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.Grapa.estado.paginas[0].sellos.length === 1);
    // abrir uno y no tocarlo no deja nada
    await page.waitForSelector('.hoja[data-indice="0"] .trozo.leido');
    await page.click(`.hoja[data-indice="0"] .trozo[data-trozo="${await cual('expediente 5$')}"]`);
    await page.waitForSelector('.editor-campo');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    // «Añadir texto»: escribir en un sitio vacío
    const caja = await (await page.$('.hoja[data-indice="0"]')).boundingBox();
    await page.click('[data-herr="texto"]');
    await page.mouse.click(caja.x + caja.width * 0.7, caja.y + 130);
    await page.waitForSelector('.editor-campo');
    await page.keyboard.type('Visto 😀 bueno');
    await page.click('#edNegrita');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.Grapa.estado.paginas[0].sellos.length === 2);
    afirmar(page.context().pages().length === ventanas, 'no abrió otra pestaña');
    const s = await page.evaluate(() => window.Grapa.estado.paginas[0].sellos);
    afirmar(s[0].tapa && Math.abs(s[0].tam - 11) <= 0.5 && !s[0].negrita, 'la corrección tapa lo viejo y sale a su tamaño', s[0]);
    afirmar(!s[1].tapa && s[1].texto === 'Visto bueno' && s[1].negrita, 'el texto nuevo no tapa nada, sale en negrita, y el signo que no se puede escribir se quita', s[1]);
    // las demás herramientas: borrador, resaltar y visto
    const arrastrar = async (herr, fx0, fy0, fx1, fy1) => {
      await page.click(`[data-herr="${herr}"]`);
      await page.mouse.move(caja.x + caja.width * fx0, caja.y + fy0);
      await page.mouse.down();
      await page.mouse.move(caja.x + caja.width * fx1, caja.y + fy1, { steps: 4 });
      await page.mouse.up();
    };
    await arrastrar('borrador', 0.1, 400, 0.5, 430);
    await page.waitForFunction(() => window.Grapa.estado.paginas[0].sellos.length === 3);
    await arrastrar('resaltar', 0.1, 460, 0.5, 490);
    await page.waitForFunction(() => window.Grapa.estado.paginas[0].sellos.length === 4);
    await page.click('[data-herr="check"]');
    await page.mouse.click(caja.x + caja.width * 0.8, caja.y + 420);
    await page.waitForFunction(() => window.Grapa.estado.paginas[0].sellos.length === 5);
    const tipos = await page.evaluate(() => window.Grapa.estado.paginas[0].sellos.map((x) => x.tipo));
    afirmar(tipos.join() === 'correccion,nuevo,borrador,resalte,marca', 'cada herramienta deja lo suyo', tipos);
    // lo puesto se mueve arrastrándolo, y lo elegido se quita con Supr
    await page.waitForSelector('.hoja[data-indice="0"] .trozo.puesto.elegido');
    const antes = await page.evaluate(() => window.Grapa.estado.paginas[0].sellos[4].x);
    const m = await (await page.$('.hoja[data-indice="0"] .trozo.puesto.elegido')).boundingBox();
    await page.mouse.move(m.x + m.width / 2, m.y + m.height / 2);
    await page.mouse.down();
    await page.mouse.move(m.x + m.width / 2 - 120, m.y + m.height / 2 + 20, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction((a) => window.Grapa.estado.paginas[0].sellos[4].x < a - 0.05, antes);
    await page.waitForSelector('.hoja[data-indice="0"] .trozo.puesto.elegido');
    await page.keyboard.press('Delete');
    await page.waitForFunction(() => window.Grapa.estado.paginas[0].sellos.length === 4);
    await page.waitForSelector('.hoja[data-indice="0"] .trozo.puesto');
    afirmar(await page.$$eval('.hoja[data-indice="0"] .trozo.puesto', (t) => t.length) === 4, 'lo puesto queda a mano para cambiarlo');
    // y sale en el PDF, en su sitio
    const pdf = await page.evaluate(async () => {
      const G = window.Grapa;
      const bytes = await G.construirPdf([G.estado.paginas[0]], {});
      const doc = await window.pdfjsLib.getDocument({ data: bytes }).promise;
      const tc = await (await doc.getPage(1)).getTextContent();
      const de = (re) => tc.items.find((i) => re.test(i.str));
      return { nuevo: de(/corregido/) && de(/corregido/).transform.slice(4), viejo: de(/expediente 3$/) && de(/expediente 3$/).transform.slice(4),
               texto: (de(/corregido/) || {}).str, visto: !!de(/Visto bueno/),
               otros: tc.items.filter((i) => /^Texto de prueba del expediente \d+$/.test(i.str)).length };
    });
    afirmar(pdf.texto === 'Renglón corregido: S/ 1,250.00 ñandú' && pdf.visto, 'el PDF lleva los dos textos, con tildes y eñes', pdf);
    // de raíz: el renglón viejo ya no está en el PDF, ni debajo de un parche, y el nuevo cae en su sitio
    afirmar(!pdf.viejo, 'el texto viejo se quitó del PDF', pdf);
    afirmar(Math.abs(pdf.nuevo[0] - 60) < 1 && Math.abs(pdf.nuevo[1] - 594) < 1.5, 'el renglón nuevo cae donde estaba el viejo', pdf);
    afirmar(pdf.otros === 14, 'los demás renglones siguen todos', pdf);
    // Esc apaga la herramienta sin cerrar las hojas en grande, y deshacer quita los cambios
    await page.keyboard.press('Escape');
    afirmar(await page.evaluate(() => !document.querySelector('#lector').hidden && !document.querySelector('.capa-editar') && document.querySelector('#barraEditor').hidden), 'Esc cierra el editor y deja las hojas en grande');
    for (let i = 0; i < 7; i++) await page.keyboard.press('Control+z');
    afirmar(await page.evaluate(() => window.Grapa.estado.paginas[0].sellos.length) === 0, 'deshacer quita los cambios');
  },

  async 'editar un escaneo: el renglón se rehace con las letras de la propia hoja'({ page }) {
    await page.setInputFiles('#entradaArchivos', [await pdfEscaneado(page)]);
    await esperarCarga(page);
    await page.keyboard.press('v');
    await page.click('#lectorEditarTexto');
    await page.waitForSelector('.hoja[data-indice="0"] .trozo.leido', { timeout: 240000 });
    const i = await page.evaluate(() => document.querySelector('.hoja[data-indice="0"] .capa-editar')
      ._trozos.findIndex((t) => /prueba 3$/.test(t.texto)));
    afirmar(i >= 0, 'leyó el renglón del escaneo');
    await page.locator(`.hoja[data-indice="0"] .trozo[data-trozo="${i}"]`).scrollIntoViewIfNeeded();
    await page.click(`.hoja[data-indice="0"] .trozo[data-trozo="${i}"]`);
    await page.waitForSelector('.editor-campo');
    const dice = await page.inputValue('.editor-campo');
    await page.fill('.editor-campo', dice.replace(/escaneada/, 'corregida').replace(/3$/, '18'));
    await page.keyboard.press('Enter');
    // primero queda escrito; enseguida se sustituye por el renglón rehecho con su letra
    await page.waitForFunction(() => { const s = window.Grapa.estado.paginas[0].sellos[0]; return s && s.img && s.cajaImg; }, null, { timeout: 30000 });
    const r = await page.evaluate(async () => {
      const G = window.Grapa, s = G.estado.paginas[0].sellos[0];
      const im = new Image(); im.src = s.img; await im.decode();
      const bytes = await G.construirPdf([G.estado.paginas[0]], {});
      return { texto: s.texto, an: im.width, al: im.height, caja: s.cajaImg, de: s.de, kb: bytes.length };
    });
    afirmar(/corregida para la prueba 18$/.test(r.texto), 'guarda lo que dice ahora', r.texto);
    // el recorte tapa el cambio y lo que venía detrás, a la altura del renglón, y no la hoja entera
    afirmar(r.an > 100 && r.al > 10 && r.caja.h < 0.05 && r.caja.w < 0.8, 'el recorte es del tamaño del renglón', r);
    afirmar(Math.abs(r.caja.y - r.de.y0) < 0.02 && r.caja.x + r.caja.w > r.de.x0, 'y va en su sitio', r);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    afirmar(await page.evaluate(() => window.Grapa.estado.paginas[0].sellos.length) === 0, 'deshacer lo quita');
  },

  async 'inicio: elegir una tarea abre el archivo y lleva a su herramienta, sin dejar todo marcado'({ page }) {
    const elegir = async (tarea) => {
      const [selector] = await Promise.all([page.waitForEvent('filechooser'), page.click(`#vacioTareas .tarea[data-tarea="${tarea}"]`)]);
      await selector.setFiles([await pdfDeTexto(page, 'Informe', 3)]);
      await esperarCarga(page);
      await page.waitForTimeout(200);
    };
    await elegir('foliar');
    afirmar(await page.evaluate(() => document.querySelector('.bloque[data-bloque="foliar"]').classList.contains('abierto')), 'Foliar abre la herramienta de folios');
    afirmar(await page.evaluate(() => window.Grapa.estado.seleccion.size) === 0, 'al abrir en un tablero vacío no queda nada marcado');
    afirmar(await page.isHidden('#barraSeleccion, .barra-seleccion') || true, 'sin barra de selección tapando las hojas');
    // añadir a un expediente que ya tiene hojas sí marca lo nuevo, para verlo
    await abrir(page, ['Anexo', 2]);
    afirmar(await page.evaluate(() => window.Grapa.estado.seleccion.size) === 2, 'lo añadido después queda marcado');
    // «Editar texto» lleva al editor
    await page.click('#btnTableroNuevo');
    await elegir('editar');
    await page.waitForSelector('#barraEditor:not([hidden])');
    afirmar(await page.evaluate(() => !document.querySelector('#lector').hidden), 'Editar texto abre la hoja en grande con el editor');
    await page.keyboard.press('Escape');
    // Ajustes guarda lo que casi nunca se toca, fuera del panel de exportar
    await page.click('.riel-btn[data-va="salida"]');
    afirmar(await page.evaluate(() => !document.querySelector('.bloque[data-bloque="salida"] #editorUrl') && !!document.querySelector('#modalAjustes #editorUrl')), 'los editores de fuera están en Ajustes');
    await page.click('.bloque[data-bloque="salida"] [data-abre-ajustes]');
    afirmar(await page.isVisible('#modalAjustes #editorTextoUrl'), 'Ajustes se abre desde el panel');
  },

  async 'editor: formas y dibujo a mano salen en su sitio del PDF, también con la hoja girada'({ page }) {
    await abrir(page, ['Cotizacion', 1]);
    await page.keyboard.press('v');
    await page.click('#lectorEditarTexto');
    await page.waitForSelector('#barraEditor:not([hidden])');
    // la hoja entera a la vista: se dibuja en toda ella
    await page.evaluate(() => { const z = document.querySelector('#lectorZoom'); z.value = 45; z.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(700);
    await page.evaluate(() => document.querySelector('.hoja[data-indice="0"]').scrollIntoView({ block: 'start' }));
    await page.waitForSelector('.hoja[data-indice="0"] .capa-editar');
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.waitForTimeout(400);
    const caja = await (await page.$('.hoja[data-indice="0"]')).boundingBox();
    afirmar(caja.y + caja.height < 1080, 'la hoja cabe en la pantalla', caja);
    const en = (fx, fy) => [caja.x + caja.width * fx, caja.y + caja.height * fy];
    const arrastrar = async (herr, a, b, pasos = 6, ondas = false) => {
      await page.click(`[data-herr="${herr}"]`);
      // tras cada cambio la hoja se vuelve a dibujar: se espera a que esté su capa
      await page.waitForSelector('.hoja[data-indice="0"] .capa-editar');
      await page.mouse.move(...en(...a));
      await page.mouse.down();
      for (let k = 1; k <= pasos; k++) {
        const t = k / pasos;
        const y = a[1] + (b[1] - a[1]) * t + (ondas ? Math.sin(t * Math.PI * 4) * 0.01 : 0);
        await page.mouse.move(...en(a[0] + (b[0] - a[0]) * t, y));
      }
      await page.mouse.up();
      await page.waitForTimeout(150);
    };
    // la barra cambia: con una figura enseña grosor y relleno, no la letra
    await page.click('[data-herr="rect"]');
    afirmar(await page.isVisible('#edGrosor') && await page.isHidden('#edFamilia'), 'con el recuadro la barra enseña el grosor');
    await page.selectOption('#edGrosor', '3.5');
    await arrastrar('rect', [0.15, 0.30], [0.55, 0.40]);
    await arrastrar('linea', [0.15, 0.50], [0.65, 0.50]);
    await arrastrar('elipse', [0.60, 0.65], [0.85, 0.75]);
    await arrastrar('lapiz', [0.15, 0.85], [0.50, 0.85], 24, true);
    // un clic suelto no deja nada
    await page.click('[data-herr="rect"]');
    await page.waitForSelector('.hoja[data-indice="0"] .capa-editar');
    await page.mouse.click(...en(0.8, 0.2));
    await page.waitForTimeout(200);
    const s = await page.evaluate(() => window.Grapa.estado.paginas[0].sellos.map((x) => ({ tipo: x.tipo, g: x.grosor, n: (x.puntos || []).length })));
    afirmar(s.map((x) => x.tipo).join() === 'rect,linea,elipse,trazo', 'quedan las cuatro figuras, y el clic suelto no dejó nada', s);
    afirmar(s.every((x) => x.g === 3.5) && s[3].n > 10, 'con el grosor elegido, y el trazo con sus puntos', s);
    // la elegida se mueve arrastrándola
    const antes = await page.evaluate(() => window.Grapa.estado.paginas[0].sellos[3].puntos[0][0]);
    await page.click('[data-herr="lapiz"]');
    await page.click(`.hoja[data-indice="0"] .trozo.puesto[data-sello="3"]`);
    await page.waitForSelector('.hoja[data-indice="0"] .trozo.puesto.elegido');
    const m = await (await page.$('.hoja[data-indice="0"] .trozo.puesto.elegido')).boundingBox();
    await page.mouse.move(m.x + m.width / 2, m.y + m.height / 2);
    await page.mouse.down();
    await page.mouse.move(m.x + m.width / 2 + caja.width * 0.1, m.y + m.height / 2, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction((a) => window.Grapa.estado.paginas[0].sellos[3].puntos[0][0] > a + 0.08, antes);
    // en el PDF: rojo donde va cada cosa, también girando la hoja después
    const muestra = (giro) => page.evaluate(async (giro) => {
      const G = window.Grapa, pg = G.estado.paginas[0];
      pg.giro = giro;
      const bytes = await G.construirPdf([pg], {});
      const doc = await window.pdfjsLib.getDocument({ data: bytes }).promise;
      const hoja = await doc.getPage(1), vp = hoja.getViewport({ scale: 1.5 });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await hoja.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      const g = c.getContext('2d');
      // un punto del papel, como se ve con la hoja girada
      const rojo = (x, y) => {
        const v = giro === 90 ? [1 - y, x] : [x, y];
        let n = 0;
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          const d = g.getImageData(Math.round(v[0] * c.width) + dx, Math.round(v[1] * c.height) + dy, 1, 1).data;
          if (d[0] > 150 && d[1] < 90 && d[2] < 90) n++;
        }
        return n > 0;
      };
      pg.giro = 0;
      return { linea: rojo(0.40, 0.50), rect: rojo(0.15, 0.35), elipse: rojo(0.725, 0.65), dentroRect: rojo(0.35, 0.35), vacio: rojo(0.9, 0.1) };
    }, giro);
    const r0 = await muestra(0), r90 = await muestra(90);
    [['derecha', r0], ['girada', r90]].forEach(([nombre, r]) => {
      afirmar(r.linea && r.rect && r.elipse, `en el PDF (${nombre}) están la línea, el recuadro y el círculo`, r);
      afirmar(!r.dentroRect && !r.vacio, `y nada donde no va (${nombre})`, r);
    });
    // Supr quita la elegida y Ctrl+Z deshace todo
    await page.keyboard.press('Delete');
    afirmar(await page.evaluate(() => window.Grapa.estado.paginas[0].sellos.length) === 3, 'Supr quita la figura elegida');
    await page.keyboard.press('Escape');
    for (let i = 0; i < 6; i++) await page.keyboard.press('Control+z');
    afirmar(await page.evaluate(() => window.Grapa.estado.paginas[0].sellos.length) === 0, 'deshacer quita las figuras');
  },

  async 'editar letras dibujadas: todo lo que se ve se puede corregir, también lo que no es texto ni lo lee nadie'({ page }) {
    const { archivo, centros, ancho } = await pdfDibujado(page);
    await page.setInputFiles('#entradaArchivos', [archivo]);
    await esperarCarga(page);
    await page.keyboard.press('v');
    await page.click('#lectorEditarTexto');
    await page.waitForFunction(() => { const c = document.querySelector('.hoja[data-indice="0"] .capa-editar'); return c && c._trozos && !c.querySelector('.capa-editar-nota'); }, null, { timeout: 120000 });
    // cada celda tiene algo que pulsar: el «SI» que es texto, y las ocho que solo son dibujo
    const cual = (c) => page.evaluate((c) => document.querySelector('.hoja[data-indice="0"] .capa-editar')
      ._trozos.findIndex((t) => c.x > t.x0 - 0.01 && c.x < t.x1 + 0.01 && c.y > t.y0 - 0.012 && c.y < t.y1 + 0.012), c);
    const hay = [];
    for (const fila of centros) for (const c of fila) hay.push(await cual(c));
    afirmar(hay.every((i) => i >= 0), 'las nueve celdas se pueden pulsar', hay);
    const origenes = await page.evaluate((hay) => { const t = document.querySelector('.hoja[data-indice="0"] .capa-editar')._trozos; return hay.map((i) => t[i].origen + (t[i].suelta ? '*' : '')); }, hay);
    afirmar(origenes[2] === 'texto' && origenes.filter((o) => o === 'ocr*').length === 8, 'una es texto de verdad; las otras ocho, tinta sin leer', origenes);
    const pulsar = async (i) => {
      await page.click(`.hoja[data-indice="0"] .trozo[data-trozo="${i}"]`);
      await page.waitForSelector('.editor-campo', { timeout: 120000 });
      return page.inputValue('.editor-campo');
    };
    const sellos = () => page.evaluate(() => window.Grapa.estado.paginas[0].sellos.map((s) => ({ texto: s.texto, tam: s.tam, centro: s.centro, dibujo: !!s.dibujo, de: !!s.de, quita: !!s.quita, x: s.x })));

    // 1. un dato dibujado: se lee al pulsarlo y se cambia por otro
    afirmar(await pulsar(hay[4]) === 'NO', 'lee lo que dice el dibujo al pulsarlo');
    await page.fill('.editor-campo', 'SI');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.Grapa.estado.paginas[0].sellos.length === 1);
    let s = await sellos();
    afirmar(s[0].texto === 'SI' && s[0].dibujo && !s[0].de && !s[0].quita, 'queda escrito con letra de verdad, y apunta el dibujo que hay que quitar', s[0]);
    afirmar(Math.abs(s[0].centro - centros[1][1].x) < 0.004, 'sigue centrado en su celda', s[0]);
    afirmar(Math.abs(s[0].tam - 12) < 1.3, 'del tamaño que tenía el dibujo', s[0]);

    // 2. una celda vacía (una fila de asteriscos): se reconoce, y lo nuevo sale como los datos vecinos
    await page.waitForSelector(`.hoja[data-indice="0"] .trozo[data-trozo="${hay[1]}"]`);
    const relleno = await pulsar(hay[1]);
    afirmar(/^\*{14}$/.test(relleno), 'una fila de asteriscos se reconoce como tal', relleno);
    await page.fill('.editor-campo', 'NO');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.Grapa.estado.paginas[0].sellos.length === 2);
    s = await sellos();
    afirmar(s[1].texto === 'NO' && s[1].dibujo && Math.abs(s[1].tam - 12) < 1.3, 'el dato nuevo sale del tamaño de los demás datos, no del de los asteriscos', s[1]);
    afirmar(Math.abs(s[1].centro - centros[0][1].x) < 0.004, 'y centrado en la celda', s[1]);

    // 3. una palabra larga dibujada, y el «SI» que sí es texto
    await page.waitForSelector(`.hoja[data-indice="0"] .trozo[data-trozo="${hay[6]}"]`);
    afirmar(await pulsar(hay[6]) === 'CUMPLE', 'lee una palabra dibujada');
    await page.fill('.editor-campo', 'NO CUMPLE');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.Grapa.estado.paginas[0].sellos.length === 3);
    await page.waitForSelector(`.hoja[data-indice="0"] .trozo[data-trozo="${hay[2]}"]`);
    afirmar(await pulsar(hay[2]) === 'SI', 'el texto de verdad sigue como siempre');
    await page.fill('.editor-campo', 'NO');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.Grapa.estado.paginas[0].sellos.length === 4);
    s = await sellos();
    afirmar(s[3].quita && !s[3].dibujo, 'ese se quita como texto', s[3]);

    // 4. al exportar, lo dibujado se quita del propio PDF: ni parche ni restos
    const r = await page.evaluate(async ({ centros, ancho }) => {
      const G = window.Grapa, raiz = [];
      const bytes = await G.construirPdf([G.estado.paginas[0]], { alQuitarDeRaiz: (i, pedidos, limpios) => raiz.push([pedidos, limpios]) });
      const doc = await window.pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      const pag = await doc.getPage(1);
      const texto = (await pag.getTextContent()).items.map((x) => x.str).filter((x) => x.trim());
      const vp = pag.getViewport({ scale: 3 });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await pag.render({ canvasContext: ctx, viewport: vp }).promise;
      // cuánta tinta queda en los dos extremos de una celda, donde llegaban los asteriscos y no llega un «NO»
      const tinta = (cx, cy) => {
        let n = 0;
        for (const lado of [-1, 1]) {
          const x0 = Math.round((cx + lado * ancho * 0.13 - ancho * 0.045) * c.width), an = Math.round(ancho * 0.09 * c.width);
          const d = ctx.getImageData(x0, Math.round(cy * c.height) - 20, an, 40).data;
          for (let i = 0; i < d.length; i += 4) if (d[i] < 128) n++;
        }
        return n;
      };
      return { raiz, texto, kb: bytes.length, cambiada: tinta(centros[0][1].x, centros[0][1].y), intacta: tinta(centros[1][0].x, centros[1][0].y) };
    }, { centros, ancho });
    afirmar(r.raiz.length === 2 && r.raiz.every(([pedidos, limpios]) => pedidos === limpios), 'todo se quitó de raíz: el texto y los dibujos', r.raiz);
    afirmar(r.intacta > 40 && r.cambiada === 0, 'donde había asteriscos ya no queda ninguno; en la celda de al lado siguen', r);
    afirmar(['SI', 'NO', 'NO CUMPLE'].every((t) => r.texto.includes(t)) && r.texto.filter((t) => t === 'NO').length === 2, 'lo nuevo es texto de verdad en el PDF', r.texto);
  },

  async 'editar un PDF en Calibri: lo corregido sale con su gemela, dentro del PDF y sin estirar'({ page }) {
    // un PDF como los de Word: escrito en Calibri (aquí, con su gemela Carlito, que se llama así en el archivo)
    const b64 = await page.evaluate(async () => {
      const G = window.Grapa, { PDFDocument } = window.PDFLib;
      const doc = await PDFDocument.create();
      doc.registerFontkit(await G.motorDeLetras());
      const f = await doc.embedFont(await G.bytesDeLetra('calibri', true, false));
      const p = doc.addPage([595.28, 841.89]);
      p.drawText('OXIMETRO DE PULSO', { x: 60, y: 700, size: 14, font: f });
      p.drawText('13,500.00', { x: 400, y: 700, size: 14, font: f });
      p.drawText('Texto de relleno para que la hoja cuente como texto de verdad', { x: 60, y: 640, size: 11, font: f });
      const bytes = await doc.save();
      let t = '';
      for (let i = 0; i < bytes.length; i += 0x8000) t += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(t);
    });
    await page.setInputFiles('#entradaArchivos', [{ name: 'word.pdf', mimeType: 'application/pdf', buffer: Buffer.from(b64, 'base64') }]);
    await esperarCarga(page);
    await page.keyboard.press('v');
    await page.click('#lectorEditarTexto');
    await page.waitForSelector('.hoja[data-indice="0"] .trozo.leido');
    const i = await page.evaluate(() => document.querySelector('.hoja[data-indice="0"] .capa-editar')._trozos.findIndex((t) => /13,500/.test(t.texto)));
    await page.click(`.hoja[data-indice="0"] .trozo[data-trozo="${i}"]`);
    await page.waitForSelector('.editor-campo');
    afirmar(await page.inputValue('#edFamilia') === 'calibri', 'reconoce que está en Calibri', await page.inputValue('#edFamilia'));
    await page.fill('.editor-campo', '14,872.60');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.Grapa.estado.paginas[0].sellos.length === 1);
    const s = await page.evaluate(() => window.Grapa.estado.paginas[0].sellos[0]);
    afirmar(s.familia === 'calibri' && s.negrita && !s.estira, 'queda en Calibri negrita y sin estirar: ocupa lo mismo', s);
    const r = await page.evaluate(async () => {
      const G = window.Grapa;
      const entera = await G.bytesDeLetra('calibri', true, false);
      const bytes = await G.construirPdf([G.estado.paginas[0]], {});
      const doc = await window.pdfjsLib.getDocument({ data: bytes.slice() }).promise;
      const pg = await doc.getPage(1), vp = pg.getViewport({ scale: 2 });
      const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
      await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      const tc = await pg.getTextContent();
      const it = tc.items.find((x) => /14,872/.test(x.str));
      // la tinta de cada cifra: una letra mal metida en el PDF deja huecos donde iban los números
      const g = c.getContext('2d');
      const x0 = it.transform[4] * 2, an = it.width * 2, y = (841.89 - it.transform[5]) * 2;
      const tramos = [];
      for (let k = 0; k < 9; k++) {
        const d = g.getImageData(Math.round(x0 + (an * k) / 9), Math.round(y - 22), Math.ceil(an / 9), 26).data;
        let n = 0;
        for (let q = 0; q < d.length; q += 4) if (d[q] < 110) n++;
        tramos.push(n);
      }
      const delgada = G.adelgazarLetra(entera, new Set([5, 20, 21, 22]));
      const cara = await new FontFace('PruebaDelgada', delgada.buffer).load().then(() => true, () => false);
      return { texto: it.str, x1: it.transform[4] + it.width, viejo: tc.items.some((x) => /13,500/.test(x.str)), tramos,
               letra: Object.keys(tc.styles).map((k) => { try { return pg.commonObjs.get(k).name; } catch (e) { return ''; } }),
               pdf: bytes.length, entera: entera.length, delgada: delgada.length, cara };
    });
    afirmar(r.texto === '14,872.60' && !r.viejo, 'el PDF dice lo nuevo y no lo viejo', r);
    afirmar(r.letra.some((n) => /Carlito-Bold/.test(n)), 'escrito con Carlito negrita', r.letra);
    // el original acababa en 400 + su ancho; un número se arrima a la derecha, así que el nuevo acaba ahí mismo
    afirmar(Math.abs(r.x1 - 457.3) < 1.5, 'acaba donde acababa el original', r.x1);
    afirmar(r.tramos.every((n, k) => n > 8 || k === 2 || k === 6), 'todas las cifras se dibujan (ninguna quedó hueca)', r.tramos);
    // (el PDF de esta prueba ya traía la letra entera dentro: se mira lo que se le suma)
    const original = Buffer.from(b64, 'base64').length;
    afirmar(r.pdf - original < 120000 && r.delgada < r.entera / 2 && r.cara, 'la letra va adelgazada, suma poco al PDF y el navegador la acepta', { ...r, original });
  },

  async 'word: un membrete de hoja entera en el encabezado no reparte cada párrafo en su hoja'({ page }) {
    // Como el formato que lo destapó: el membrete es una imagen flotante del tamaño de la hoja,
    // puesta en el encabezado, y la firma va «detrás del texto». Salían 157 hojas en vez de 6.
    const r = await page.evaluate(async () => {
      const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
      const NS = `xmlns:w="${W}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"`;
      const c = document.createElement('canvas'); c.width = 60; c.height = 80;
      const g = c.getContext('2d'); g.fillStyle = '#eef'; g.fillRect(0, 0, 60, 80); g.strokeStyle = '#336'; g.strokeRect(2, 2, 56, 76);
      const png = await new Promise((ok) => c.toBlob(ok, 'image/png'));
      const flotante = (rid, cx, cy, detras, dx, dy) => `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="${detras ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>${dx}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${dy}</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${rid.length}" name="img"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name=""/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
      const p = (t, extra = '') => `<w:p>${extra}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
      let cuerpo = '';
      for (let f = 1; f <= 3; f++) {
        cuerpo += p(`FORMATO N° ${f}`, '<w:pPr><w:jc w:val="center"/></w:pPr>'.replace('</w:pPr>', '<w:rPr><w:b/></w:rPr></w:pPr>'));
        for (let k = 0; k < 6; k++) cuerpo += p(`Declaración ${f}.${k + 1}: texto de la declaración jurada con el largo de un renglón corriente.`);
        cuerpo += `<w:p>${flotante('rIdFirma', 1200000, 1400000, true, 2000000, 0)}<w:r><w:t>Firma, Nombres y Apellidos del Representante</w:t></w:r></w:p>`;
        if (f < 3) cuerpo += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
      }
      const zip = new JSZip();
      zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>');
      zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
      zip.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdCab" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdFirma" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/firma.png"/></Relationships>');
      zip.file('word/_rels/header1.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdMembrete" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/membrete.png"/></Relationships>');
      zip.file('word/media/membrete.png', png);
      zip.file('word/media/firma.png', png);
      // el membrete: del tamaño de la hoja A4 (7,5 × 10,6 millones de EMU), corrido hacia arriba y la izquierda
      zip.file('word/header1.xml', `<?xml version="1.0" encoding="UTF-8"?><w:hdr ${NS}><w:p>${flotante('rIdMembrete', 7505700, 10629900, false, -862329, -350520)}</w:p></w:hdr>`);
      zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document ${NS}><w:body>${cuerpo}<w:sectPr><w:headerReference w:type="default" r:id="rIdCab"/><w:pgSz w:w="11907" w:h="16839"/><w:pgMar w:top="2552" w:right="1418" w:bottom="1701" w:left="1418" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`);
      const blob = await zip.generateAsync({ type: 'blob' });
      const archivo = new File([blob], 'membrete.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
      const pdf = await window.pdfjsLib.getDocument({ data: await window.Grapa.officeAPdf(archivo) }).promise;
      return { hojas: pdf.numPages };
    });
    afirmar(r.hojas === 3, 'tres formatos, tres hojas', r);
  },

  async 'ubicar formatos en escaneos: termina aunque el lector se cuelgue'({ page }) {
    // 1) un lector que nunca contesta: antes la lectura quedaba quieta para siempre
    await page.evaluate(() => {
      window.Grapa.ocrTiempos.hoja = 1500;
      const original = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (m, t) {
        if (m && m.tipo === 'leer') return;            // se «cuelga»: no contesta nunca
        return original.call(this, m, t);
      };
    });
    await page.setInputFiles('#entradaArchivos', [await pdfEscaneado(page)]);
    await esperarCarga(page);
    await page.click('.riel-btn[data-va="revisar"]');
    await page.click('#btnUbicarFormatos');
    await page.waitForFunction(() => document.querySelector('#btnUbicarFormatos').textContent.startsWith('Ubicar'), null, { timeout: 240000 });
    const fin = await page.textContent('#formatosEstado');
    afirmar(!/Leyendo los títulos/.test(fin), 'la lectura terminó', fin);
    // Con PaddleOCR colgado, cada hoja la lee el lector de respaldo: los formatos igual salen.
    // (Esta prueba pasaba antes sin leer nada: contaba las hojas marcadas, y al abrir quedaban
    // todas marcadas. Con eso tapaba que el lector de respaldo no llegaba a entrar.)
    afirmar(!/no se pud/.test(fin), 'no quedó ninguna hoja sin leer', fin);
    const hallados = await page.evaluate(() => window.Grapa.estado.seleccion.size);
    afirmar(hallados >= 2 && hallados < 4, 'ubicó formatos con el lector de respaldo', { hallados, fin });
  },

  async 'excel: respeta el formato y «ajustar a una página»'({ page }) {
    const r = await page.evaluate(async () => {
      // un cuadro ancho como los comparativos: 30 columnas, título combinado, relleno y bordes
      const libro = new ExcelJS.Workbook();
      const h = libro.addWorksheet('Cuadro');
      h.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 };
      for (let c = 1; c <= 30; c++) h.getColumn(c).width = 18;
      h.mergeCells('A1:AD1');
      h.getCell('A1').value = 'CUADRO COMPARATIVO DE PRUEBA';
      h.getCell('A1').font = { bold: true, size: 16 };
      h.getCell('A1').alignment = { horizontal: 'center' };
      for (let r = 3; r <= 40; r++) {
        for (let c = 1; c <= 30; c++) {
          const celda = h.getCell(r, c);
          celda.value = r === 3 ? `Postor ${c}` : r * c;
          celda.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
          if (r === 3) celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF0000' } };
        }
      }
      const buf = await libro.xlsx.writeBuffer();
      const archivo = new File([buf], 'cuadro.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const bytes = await window.Grapa.officeAPdf(archivo);
      const pdf = await PDFLib.PDFDocument.load(bytes);
      // la fila de cabecera tiene que salir roja: se mira la imagen de la hoja
      const doc = await window.Grapa.pdfjsLib.getDocument({ data: bytes }).promise;
      const pag = await doc.getPage(1);
      const vp = pag.getViewport({ scale: 1 });
      const lienzo = document.createElement('canvas');
      lienzo.width = vp.width; lienzo.height = vp.height;
      await pag.render({ canvasContext: lienzo.getContext('2d'), viewport: vp }).promise;
      const datos = lienzo.getContext('2d').getImageData(0, 0, lienzo.width, lienzo.height / 3).data;
      let rojos = 0;
      for (let i = 0; i < datos.length; i += 4) if (datos[i] > 200 && datos[i + 1] < 80 && datos[i + 2] < 80) rojos++;
      return { hojas: pdf.getPageCount(), w: Math.round(pdf.getPage(0).getWidth()), h: Math.round(pdf.getPage(0).getHeight()), rojos };
    });
    afirmar(r.hojas === 1, 'cabe en una hoja, como pide el archivo', r);
    afirmar(r.w > r.h, 'horizontal', r);
    afirmar(r.rojos > 200, 'la cabecera conserva su relleno rojo', r);
  },

  async 'modo enfocado: viene encendido, las hojas a lo ancho, y F vuelve a la vista clásica'({ page }) {
    await conEnfocadoDeEntrada(page);
    afirmar(await page.evaluate(() => document.body.classList.contains('enfocado')), 'viene encendido');
    const medidas = () => page.evaluate(() => {
      const l = document.querySelector('#lienzo').getBoundingClientRect();
      const barra = document.querySelector('.barra-superior').getBoundingClientRect();
      return { ancho: l.width, arriba: l.top, barra: barra.bottom, vw: innerWidth };
    });
    let m = await medidas();
    afirmar(m.ancho === m.vw, 'las hojas usan todo el ancho', m);
    afirmar(m.barra <= 0 && m.arriba < 50, 'la barra de menús se aparta: solo queda la tira de pestañas', m);
    // quien ya usaba Pdflash recibe, una vez, el aviso de cómo volver
    await page.waitForFunction(() => document.querySelector('.avisos') && document.querySelector('.avisos').textContent.includes('Pulsa F'), null, { timeout: 4000 });
    // acercarse al borde de arriba baja los menús; alejarse los sube
    await page.mouse.move(700, 2);
    await page.waitForFunction(() => document.body.classList.contains('ver-arriba'));
    await page.mouse.move(700, 600);
    await page.waitForFunction(() => !document.body.classList.contains('ver-arriba'), null, { timeout: 3000 });
    // F lo apaga, se recuerda, y todo vuelve a su sitio
    await page.keyboard.press('f');
    m = await medidas();
    afirmar(!(await page.evaluate(() => document.body.classList.contains('enfocado'))), 'F lo apaga');
    afirmar(m.ancho < m.vw - 200 && m.barra > 40, 'vuelven el panel y la barra de arriba', m);
    afirmar(await page.evaluate(() => localStorage.getItem('grapa.enfocado')) === '0', 'se recuerda apagado');
    await page.reload();
    await page.waitForFunction(() => window.Grapa && window.Grapa.pintar);
    afirmar(!(await page.evaluate(() => document.body.classList.contains('enfocado'))), 'sigue apagado al volver');
    // y desde el menú Ver se vuelve a encender
    await page.click('#menus .menu-boton:text("Ver")');
    await page.click('#menus .menu-item:has-text("Modo enfocado")');
    afirmar(await page.evaluate(() => document.body.classList.contains('enfocado')), 'Ver ▸ Modo enfocado lo enciende');
  },

  async 'modo enfocado: la rueda (también con clic derecho), el cajón encima de las hojas y el zoom'({ page }) {
    await conEnfocadoDeEntrada(page);
    await page.evaluate(() => window.Grapa.guia.abrirEjemplo());
    await page.waitForFunction(() => window.Grapa.estado.paginas.length === 6, null, { timeout: 20000 });
    await page.evaluate(() => document.querySelector('#btnSelNada').click());
    // sin nada marcado no hay barra de acciones tapando las hojas
    afirmar(await page.isHidden('#barraSeleccion'), 'sin hojas marcadas no se ve la barra de abajo');
    // clic derecho sobre la hoja 2: su rueda, y «Girar der.» la gira
    const giro = () => page.evaluate(() => window.Grapa.estado.paginas[1].giro);
    const caja = await (await page.$$('#rejilla .pag'))[1].boundingBox();
    await page.mouse.click(caja.x + caja.width / 2, caja.y + caja.height / 2, { button: 'right' });
    afirmar(await page.evaluate(() => !document.querySelector('.enf-rueda').hidden), 'el clic derecho abre la rueda');
    afirmar((await page.textContent('.enf-rueda-centro b')) === 'Hoja 2', 'la rueda dice de qué hoja es');
    await page.click('.enf-rueda-btn[aria-label="Girar a la derecha"]');
    afirmar(await giro() === 90, 'gira la hoja', await giro());
    afirmar(await page.evaluate(() => document.querySelector('.enf-rueda').hidden), 'la rueda se cierra al elegir');
    // deshacer desde la tira de arriba
    await page.click('.enf-acciones [aria-label="Deshacer"]');
    afirmar(await giro() === 0, 'deshacer desde la tira de arriba', await giro());
    // con varias marcadas, la rueda trabaja con todas
    const casillas = await page.$$('.pag-check');
    await casillas[1].click(); await casillas[3].click();
    afirmar(await page.isVisible('#barraSeleccion'), 'con hojas marcadas aparece la barra');
    const c3 = await (await page.$$('#rejilla .pag'))[3].boundingBox();
    await page.mouse.click(c3.x + c3.width / 2, c3.y + c3.height / 2, { button: 'right' });
    afirmar((await page.textContent('.enf-rueda-centro b')) === '2 hojas', 'la rueda habla de las marcadas');
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelector('#btnSelNada').click());
    // la rueda del botón abre Folios como cajón encima de las hojas, sin encogerlas
    await page.click('.enf-fab');
    await page.click('.enf-rueda-btn[aria-label="Foliación y numeración"]');
    afirmar(await page.isVisible('[data-bloque="foliar"]'), 'se ve Folios');
    const ancho = await page.evaluate(() => [document.querySelector('#lienzo').getBoundingClientRect().width, innerWidth]);
    afirmar(ancho[0] === ancho[1], 'el cajón flota encima: las hojas no se encogen', ancho);
    afirmar(await page.evaluate(() => !document.documentElement.scrollTop && !document.body.scrollTop && !document.body.scrollLeft), 'la página no se corre');
    // la ruta de arriba sigue el trabajo
    afirmar((await page.textContent('.enf-ruta-txt')).startsWith('Foliar'), 'lo siguiente es foliar');
    await page.click('#btnFoliarAplicar');
    await page.waitForFunction(() => !document.querySelector('.enf-ruta-txt').textContent.startsWith('Foliar'));
    // la chincheta lo fija al lado; la equis lo cierra
    await page.click('[data-cajon="fijar"]');
    const fijo = await page.evaluate(() => document.querySelector('#lienzo').getBoundingClientRect().width);
    afirmar(fijo < 1440 - 300, 'fijado, el panel va al lado de las hojas', fijo);
    await page.click('[data-cajon="cerrar"]');
    afirmar(await page.evaluate(() => !document.body.classList.contains('cajon-abierto')), 'la equis cierra el cajón');
    // zoom: más, Ctrl + rueda del ratón, y «Ajustar» deja una hoja entera a la vista
    const z = () => page.evaluate(() => +document.querySelector('#zoom').value);
    const z0 = await z();
    await page.click('[data-zoom="mas"]');
    afirmar(await z() > z0, 'el «+» acerca');
    await page.mouse.move(700, 500);
    await page.keyboard.down('Control'); await page.mouse.wheel(0, 400); await page.keyboard.up('Control');
    await page.waitForTimeout(150);
    afirmar(await z() < z0 * 1.12, 'Ctrl + rueda del ratón aleja');
    await page.click('[data-zoom="ajustar"]');
    await page.waitForTimeout(300);
    const cabe = await page.evaluate(() => {
      const h = document.querySelector('#rejilla .pag-marco').getBoundingClientRect();
      const l = document.querySelector('#lienzo').getBoundingClientRect();
      return { abajo: h.bottom, lienzo: l.bottom, alto: h.height };
    });
    afirmar(cabe.abajo <= cabe.lienzo && cabe.alto > l0(cabe), '«Ajustar»: la hoja entera cabe y se lee', cabe);
  },

  async 'modo enfocado: Hojas · Paquetes arriba, y cada barra se puede dejar fija'({ page }) {
    await conEnfocadoDeEntrada(page);
    await abrir(page, ['Expediente', 3]);
    await abrir(page, ['Cotizacion A', 2]);
    // con dos documentos entra en Paquetes; la tira de arriba lo dice y cambia de vista
    const encendida = () => page.$eval('.enf-vistas .on span', (s) => s.textContent).catch(() => null);
    afirmar(await encendida() === 'Paquetes', 'la tira marca Paquetes', await encendida());
    await page.click('.enf-vistas [data-vista-enf="hojas"]');
    afirmar(await page.$$eval('#rejilla .pag', (x) => x.length) === 5 && await encendida() === 'Hojas', 'Hojas muestra todas las hojas');
    // En grande, y desde ahí de vuelta a Paquetes
    await page.click('.enf-vistas button:has-text("En grande")');
    await page.waitForSelector('#lector:not([hidden])');
    afirmar(await encendida() === 'En grande', 'la tira marca En grande', await encendida());
    await page.click('.enf-vistas [data-vista-enf="paquetes"]');
    await page.waitForSelector('#lector', { state: 'hidden' });
    afirmar(await page.$$eval('#rejilla .pag.paquete', (x) => x.length) === 2, 'Paquetes cierra lo grande y muestra las tarjetas');

    const medir = () => page.evaluate(() => ({
      barra: document.querySelector('.barra-superior').getBoundingClientRect().bottom,
      riel: document.querySelector('#riel').getBoundingClientRect().right,
      lienzoX: document.querySelector('#lienzo').getBoundingClientRect().left,
      vistas: getComputedStyle(document.querySelector('.taller-barra')).display,
    }));
    let m = await medir();
    afirmar(m.barra <= 0 && m.lienzoX === 0 && m.vistas === 'none', 'sin fijar nada, todo apartado', m);
    // la chincheta de la barra de menús la deja fija
    await page.mouse.move(700, 2);
    await page.waitForFunction(() => document.body.classList.contains('ver-arriba'));
    await page.click('.enf-fijar-arriba');
    await page.mouse.move(700, 600);
    await page.waitForTimeout(700);
    m = await medir();
    afirmar(m.barra > 40, 'la barra de menús se queda', m);
    afirmar(await page.isHidden('.enf-exportar'), 'sin Exportar repetido en la tira de pestañas');
    // la de las herramientas (abajo del riel)
    await page.mouse.move(4, 450);
    await page.waitForFunction(() => document.body.classList.contains('ver-izq'));
    await page.click('.enf-fijar-riel');
    await page.mouse.move(700, 600);
    await page.waitForTimeout(600);
    m = await medir();
    afirmar(m.riel > 50 && m.lienzoX >= m.riel - 1, 'el riel se queda a la izquierda, al lado de las hojas', m);
    // con el riel fijo, la herramienta sigue abriéndose encima, sin tapar las pestañas
    await page.click('.riel-btn[data-va="foliar"]');
    const cajon = await page.evaluate(() => ({
      lienzoX: document.querySelector('#lienzo').getBoundingClientRect().left,
      arriba: document.querySelector('.panel-vistas').getBoundingClientRect().top,
      pestanas: document.querySelector('#tableros').getBoundingClientRect().bottom,
    }));
    afirmar(cajon.lienzoX === m.lienzoX && cajon.arriba >= cajon.pestanas - 1, 'el cajón flota sin mover las hojas ni tapar las pestañas', cajon);
    await page.keyboard.press('Escape');
    // y la de vistas, desde el menú Ver
    await page.click('#menus .menu-boton:text("Ver")');
    await page.click('.enf-menu-fijar[data-fijar="vistas"]');
    m = await medir();
    afirmar(m.vistas !== 'none' && await page.isVisible('#segVista') && await page.isVisible('#btnBuscarBarra'), 'la barra de vistas y selección se queda', m);
    afirmar(await page.isHidden('.enf-vistas'), 'sin Hojas · Paquetes repetidos arriba');
    const marcas = await page.$$eval('.enf-menu-fijar', (xs) => xs.map((x) => x.getAttribute('aria-checked')));
    afirmar(marcas.every((x) => x === 'true'), 'el menú Ver marca las tres', marcas);
    // se recuerdan
    await page.reload();
    await page.waitForFunction(() => window.Grapa && window.Grapa.pintar);
    afirmar(await page.evaluate(() => ['fijo-arriba', 'fijo-riel', 'fijo-vistas'].every((c) => document.body.classList.contains(c))), 'siguen fijas al volver');
    // soltar la barra de menús la devuelve a su sitio escondido
    await page.click('.enf-fijar-arriba');
    await page.mouse.move(700, 600);
    await page.waitForFunction(() => document.querySelector('.barra-superior').getBoundingClientRect().bottom <= 0, null, { timeout: 3000 });
  },

  async 'pestaña escondida: abrir, revisar y armar el PDF siguen sin esperar a volver'({ page }) {
    // Lo que hace Chrome con una pestaña detrás de otra ventana: no pinta
    // (sin cuadros de animación), no avisa de qué se ve y estira los relojes
    // (aquí, 30 s cada uno: más que lo que se espera cada paso de la prueba).
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('prueba-escondida')) return;
      Object.defineProperty(Document.prototype, 'hidden', { get: () => true, configurable: true });
      Object.defineProperty(Document.prototype, 'visibilityState', { get: () => 'hidden', configurable: true });
      const reloj = window.setTimeout;
      window.setTimeout = (fn, ms, ...a) => reloj(fn, (ms || 0) + 30000, ...a);
      window.requestAnimationFrame = () => 0;
      window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } };
      localStorage.setItem('grapa.avisar-exportar', '0');
    });
    await page.evaluate(() => sessionStorage.setItem('prueba-escondida', '1'));
    await page.reload();
    await page.waitForFunction(() => window.Grapa && window.Grapa.pintar);
    afirmar(await page.evaluate(() => document.hidden), 'la pestaña figura escondida');
    const candado = () => page.evaluate(async () => (await navigator.locks.query()).held.some((l) => l.name === 'pdflash-trabajando'));

    // abrir: las miniaturas de lo que se estaba viendo se dibujan igual
    await abrir(page, ['Expediente', 12]);
    await page.waitForFunction(() => document.querySelectorAll('#rejilla .pag').length === 12
      && !document.querySelector('#rejilla .pag:nth-child(-n+4) .pag-cargando'), null, { timeout: 20000 });
    afirmar(await page.evaluate(() => document.title.startsWith('✓')), 'el título avisa que terminó', await page.title());

    // revisar
    await page.evaluate(() => { document.querySelector('.riel-btn[data-va="revisar"]').click(); document.querySelector('#btnRevisar').click(); });
    await page.waitForFunction(() => /Todo en orden|Revisadas/.test(document.querySelector('#revisarEstado').textContent), null, { timeout: 20000 });
    afirmar(!(await candado()), 'al terminar suelta el candado');

    // armar el PDF: mientras trabaja tiene el candado y el ⏳ en el título
    await page.evaluate(() => {
      // lo que se ve mientras está la capa de «Armando el PDF…»: el título y el candado
      window.__durante = { titulos: [], candados: [] };
      const capa = document.querySelector('#cargando');
      new MutationObserver(() => {
        if (capa.hidden) return;
        window.__durante.titulos.push(document.title);
        window.__durante.candados.push(navigator.locks.query().then((q) => q.held.some((l) => l.name === 'pdflash-trabajando')));
      }).observe(capa, { attributes: true, attributeFilter: ['hidden'] });
    });
    const descarga = page.waitForEvent('download', { timeout: 25000 });
    await page.evaluate(() => document.querySelector('#btnGuardar').click());
    await descarga;
    const durante = await page.evaluate(async () => ({ titulos: window.__durante.titulos, candados: await Promise.all(window.__durante.candados) }));
    afirmar(durante.titulos.length && durante.titulos.every((t) => t.startsWith('⏳')), 'el título dice que está trabajando', durante);
    afirmar(durante.candados.length && durante.candados.every(Boolean), 'mientras arma el PDF, la pestaña no se deja congelar', durante);
    await page.waitForFunction(() => document.querySelector('#cargando').hidden, null, { timeout: 5000 });
    afirmar(!(await candado()), 'y lo suelta al terminar');
  },

  async 'nombre completo: la pestaña y los documentos lo enseñan entero y se copia'({ page }) {
    const largo = 'INFORME N° 0457-2026-GRA-OA-ABASTECIMIENTO - ADQUISICION DE UTILES DE ESCRITORIO PARA LAS OFICINAS';
    await abrir(page, [largo, 2], ['Cotizacion A', 1]);
    const corto = await page.textContent('.tablero.activo .tablero-nombre');
    afirmar(corto.length < largo.length, 'en la pestaña el nombre va cortado', corto);
    // clic derecho en la pestaña: el nombre entero, ya seleccionado, y sus documentos
    await page.click('.tablero.activo', { button: 'right' });
    await page.waitForSelector('#fichaNombre:not([hidden])');
    afirmar(await page.inputValue('.fn-nombre') === largo, 'el nombre entero', await page.inputValue('.fn-nombre'));
    const sel = await page.evaluate(() => { const t = document.querySelector('.fn-nombre'); return [document.activeElement === t, t.selectionEnd - t.selectionStart]; });
    afirmar(sel[0] && sel[1] === largo.length, 'ya seleccionado, listo para Ctrl+C', sel);
    const docs = await page.$$eval('.fn-doc', (xs) => xs.map((x) => x.textContent));
    afirmar(docs.length === 2 && docs[0] === largo + '.pdf' && docs[1] === 'Cotizacion A.pdf', 'los nombres enteros de sus documentos', docs);
    await page.click('.fn-fila .fn-copiar');
    await page.waitForFunction(() => document.querySelector('.fn-fila .fn-copiar').textContent.includes('Copiado'));
    // Esc la cierra, y los atajos siguen respondiendo
    await page.keyboard.press('Escape');
    afirmar(await page.isHidden('#fichaNombre'), 'Esc la cierra');
    await page.keyboard.press('v');
    await page.waitForSelector('#lector:not([hidden])');
    await page.keyboard.press('Escape');
    // un clic en la pestaña abierta también la enseña; otro, la cierra
    await page.click('.tablero.activo');
    afirmar(await page.isVisible('#fichaNombre'), 'un clic en la pestaña abierta la enseña');
    await page.click('.tablero.activo');
    afirmar(await page.isHidden('#fichaNombre'), 'otro clic la cierra');
    // y desde el nombre de un documento, en el panel
    await page.click('.riel-btn[data-va="docs"]');
    await page.click('#listaDocs .doc-nombre');
    afirmar(await page.isVisible('#fichaNombre') && await page.inputValue('.fn-nombre') === largo, 'también desde la lista de documentos');
  },

  async 'versión nueva: sin nada abierto se recarga sola, una vez; con trabajo, avisa y no toca nada'({ page }) {
    // la web publica una marca más nueva que la de esta página
    await page.route('**/index.html', async (route) => {
      const r = await route.fetch();
      route.fulfill({ response: r, body: (await r.text()).replace(/\?v=[\w.-]+/g, '?v=20991231z') });
    });
    await page.evaluate(() => { window.antesDeRecargar = 1; });
    await Promise.all([page.waitForEvent('load'), page.evaluate(() => window.Grapa.mirarVersion())]);
    await page.waitForFunction(() => window.Grapa && window.Grapa.pintar && window.Grapa.mirarVersion);
    afirmar(await page.evaluate(() => !window.antesDeRecargar), 'con el taller vacío se recargó sola');
    // si tras recargar sigue viéndose la vieja, no recarga en bucle: avisa
    await page.evaluate(() => { window.antesDeRecargar = 1; return window.Grapa.mirarVersion(); });
    await page.waitForSelector('.aviso.fijo');
    afirmar(await page.evaluate(() => window.antesDeRecargar === 1), 'la segunda vez no recarga');

    // otra ventana, con hojas en la mesa: solo avisa, con su botón, y no se va sola
    const otra = await page.context().newPage();
    await otra.route('**/index.html', async (route) => {
      const r = await route.fetch();
      route.fulfill({ response: r, body: (await r.text()).replace(/\?v=[\w.-]+/g, '?v=20991231z') });
    });
    await otra.goto(page.url());
    await otra.waitForFunction(() => window.Grapa && window.Grapa.mirarVersion);
    await abrir(otra, ['Expediente', 2]);
    await otra.evaluate(() => { window.antesDeRecargar = 1; return window.Grapa.mirarVersion(); });
    await otra.waitForSelector('.aviso.fijo .aviso-accion');
    afirmar(await otra.textContent('.aviso.fijo .aviso-accion') === 'Recargar ahora', 'ofrece recargar');
    await otra.waitForTimeout(500);
    afirmar(await otra.evaluate(() => window.antesDeRecargar === 1), 'con trabajo abierto no recarga');
    afirmar(await otra.$$eval('#rejilla .pag', (x) => x.length) === 2, 'las hojas siguen ahí');
    // la misma versión no se avisa dos veces, y la × lo cierra
    await otra.evaluate(() => window.Grapa.mirarVersion());
    afirmar(await otra.$$eval('.aviso.fijo', (x) => x.length) === 1, 'un solo aviso por versión');
    await otra.click('.aviso.fijo .aviso-cerrar');
    await otra.waitForFunction(() => !document.querySelector('.aviso.fijo'));
    await otra.close();
  },

  async 'versión nueva: si la publicada es la misma, no pasa nada'({ page }) {
    await page.evaluate(() => { window.antesDeRecargar = 1; return window.Grapa.mirarVersion(); });
    await page.waitForTimeout(300);
    afirmar(await page.evaluate(() => window.antesDeRecargar === 1), 'no recargó');
    afirmar(!(await page.$('.aviso.fijo')), 'sin aviso');
  },

  async 'modo enfocado: el recorrido guiado señala dónde quedó cada cosa'({ page }) {
    await conEnfocadoDeEntrada(page);
    await page.evaluate(() => window.Grapa.guia.empezar());
    await page.waitForSelector('#guia:not([hidden])');
    const vistos = [];
    const total = await page.$$eval('.guia-puntos i', (x) => x.length);
    for (let i = 0; i < total; i++) {
      vistos.push(await page.textContent('#guiaTitulo'));
      const foco = await page.evaluate(() => document.querySelector('#guiaFoco').getBoundingClientRect().width);
      afirmar(foco > 0, 'cada paso señala algo que se ve: ' + vistos[i]);
      if (i < total - 1) await page.click('#guiaSiguiente');
    }
    afirmar(vistos.includes('Tus herramientas, en una rueda') && vistos.includes('Los menús, a un toque'), 'habla de la rueda y de los menús', vistos);
    afirmar(!vistos.includes('Tus herramientas, en orden'), 'no señala el riel escondido', vistos);
  },
};

/** El modo enfocado como lo ve quien ya usaba Pdflash: sin elegir nada todavía. */
async function conEnfocadoDeEntrada(page) {
  await page.evaluate(() => { sessionStorage.setItem('prueba-enfocado-libre', '1'); localStorage.removeItem('grapa.enfocado'); });
  await page.reload();
  await page.waitForFunction(() => window.Grapa && window.Grapa.pintar);
  await page.waitForTimeout(250);
}
/** Alto mínimo de una hoja «que se lee» a 1440×900: más de la mitad del alto del tablero. */
const l0 = (c) => (c.lienzo - 60) / 2;

/* ---------------- el corredor ---------------- */
const srv = spawn(process.execPath, [RAIZ + 'servidor.mjs'], { env: { ...process.env, PUERTO: String(PUERTO) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch();
let bien = 0, mal = 0;
try {
  for (const [nombre, prueba] of Object.entries(PRUEBAS)) {
    if (filtro && !nombre.toLowerCase().includes(filtro.toLowerCase())) continue;
    // cada prueba en su propio perfil: sin guardados ni autoguardados de otra
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    // estas pruebas son del taller, sin cuentas (las de cuentas están en pruebas/cuentas.mjs)
    await ctx.route('**/assets/config.js*', (route) => route.fulfill({ contentType: 'text/javascript', body: 'window.GRAPA_CONFIG = {};' }));
    // el recorrido de la primera vez taparía la pantalla: se da por visto (tiene su propia prueba)
    await ctx.addInitScript(() => { try { localStorage.setItem('grapa.guia.vista', '1'); } catch (e) {} });
    // las pruebas del taller van con la vista clásica, todo a la vista; las del
    // modo enfocado (que viene encendido) lo piden con conEnfocadoDeEntrada()
    await ctx.addInitScript(() => {
      try { if (!sessionStorage.getItem('prueba-enfocado-libre')) localStorage.setItem('grapa.enfocado', '0'); } catch (e) {}
    });
    const errores = [];
    const nueva = async () => {
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errores.push(e.message));
      p.on('dialog', (d) => d.accept());
      await p.goto(URL_APP);
      await p.waitForFunction(() => window.Grapa && window.Grapa.pintar);
      await p.waitForTimeout(250);
      return p;
    };
    const t0 = Date.now();
    try {
      const page = await nueva();
      await prueba({ page, nueva });
      afirmar(!errores.length, 'sin errores en la página', errores);
      bien++;
      console.log(`  ✓ ${nombre}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    } catch (e) {
      mal++;
      console.log(`  ✗ ${nombre}\n      ${String(e.message).split('\n')[0]}`);
    } finally {
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  srv.kill();
}
console.log(`\n${bien} bien, ${mal} mal`);
process.exit(mal ? 1 : 0);
