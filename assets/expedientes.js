/* ===========================================================
   Pdflash · guardado del trabajo y carpeta de salida
   Los expedientes a medio armar viven en la base de datos del
   navegador; nada se envía a ningún servidor.
   =========================================================== */
(function () {
  'use strict';
  const G = window.Grapa;

  // con cuentas, una base por cuenta (cuentas.js pone el sufijo)
  const NOMBRE_BD = 'grapa' + (G.sufijoDatos || '');
  const VERSION = 1;
  let promesaBd = null;

  /* =========================================================
     Avisos entre tableros y ventanas
     Todo lo guardado vive en una sola base del navegador, así que los tres
     tableros ven siempre lo mismo. Lo que sí hay que avisar es el CAMBIO:
     otra ventana de Pdflash abierta a la vez no sabe que aquí se guardó,
     se renombró o se borró un expediente. BroadcastChannel lo dice al
     instante; el evento «storage» sirve de respaldo donde no existe.
     ========================================================= */
  const ID_VENTANA = 'v' + Math.random().toString(36).slice(2, 10);
  const oyentes = [];
  let canal = null;
  try { if ('BroadcastChannel' in window) canal = new BroadcastChannel('pdflash-guardados'); } catch (e) { canal = null; }
  const vistos = new Set();

  function recibir(msg) {
    if (!msg || msg.de === ID_VENTANA || vistos.has(msg.n)) return;
    vistos.add(msg.n);
    if (vistos.size > 200) vistos.clear();
    oyentes.forEach((fn) => { try { fn(msg); } catch (e) { console.error(e); } });
  }
  if (canal) canal.onmessage = (ev) => recibir(ev.data);
  window.addEventListener('storage', (ev) => {
    if (ev.key !== 'pdflash.cambio' || !ev.newValue) return;
    try { recibir(JSON.parse(ev.newValue)); } catch (e) {}
  });

  /** Dice a las demás ventanas qué cambió. Los autoguardados no se avisan: son de cada tablero. */
  function avisarCambio(op, id, extra) {
    if (String(id).startsWith('__auto')) return;
    const msg = Object.assign({ op, id, de: ID_VENTANA, n: ID_VENTANA + ':' + Date.now() + ':' + Math.random().toString(36).slice(2, 6) }, extra || {});
    try { if (canal) canal.postMessage(msg); } catch (e) {}
    try { localStorage.setItem('pdflash.cambio', JSON.stringify(msg)); } catch (e) {}
  }

  /* =========================================================
     Cada ventana, su autoguardado
     Con dos ventanas de Pdflash abiertas a la vez, las dos escribían en el
     mismo autoguardado («__auto1») y la última pisaba a la otra: al volver,
     el trabajo de una había desaparecido. Ahora cada ventana firma los suyos
     con un número propio, nuevo en cada carga, y al arrancar solo se ofrece
     recuperar lo de las ventanas que ya no están abiertas.
     Para saber cuáles siguen vivas, cada una sostiene un cerrojo del
     navegador (Web Locks) mientras está abierta; donde no lo hay, deja un
     latido en localStorage cada 10 segundos.
     ========================================================= */
  const PREFIJO_CERROJO = 'pdflash-ventana:';
  const PREFIJO_LATIDO = 'pdflash.latido:';
  const idPropio = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const hayCerrojos = () => !!(navigator.locks && navigator.locks.request && navigator.locks.query);

  function latir() {
    try { localStorage.setItem(PREFIJO_LATIDO + idPropio, String(Date.now())); } catch (e) {}
  }
  const ventanaLista = (async () => {
    if (hayCerrojos()) {
      await new Promise((listo) => {
        try {
          // se queda con él mientras la pestaña viva: la promesa no se resuelve nunca
          navigator.locks.request(PREFIJO_CERROJO + idPropio, () => { listo(); return new Promise(() => {}); })
            .catch(() => listo());
        } catch (e) { listo(); }
      });
    }
    latir();
    setInterval(latir, 10000);
    window.addEventListener('pagehide', () => { try { localStorage.removeItem(PREFIJO_LATIDO + idPropio); } catch (e) {} });
    window.addEventListener('pageshow', (ev) => { if (ev.persisted) latir(); });
  })();

  /** Los números de las OTRAS ventanas de Pdflash que siguen abiertas. */
  async function ventanasVivas() {
    await ventanaLista;
    const vivas = new Set();
    let porCerrojo = false;
    if (hayCerrojos()) {
      try {
        const q = await navigator.locks.query();
        (q.held || []).concat(q.pending || []).forEach((c) => {
          if (c.name && c.name.startsWith(PREFIJO_CERROJO)) vivas.add(c.name.slice(PREFIJO_CERROJO.length));
        });
        porCerrojo = true;
      } catch (e) { /* sin consulta: se mira el latido */ }
    }
    try {
      const ahora = Date.now();
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(PREFIJO_LATIDO)) continue;
        const edad = ahora - Number(localStorage.getItem(k) || 0);
        if (edad > 86400000) { localStorage.removeItem(k); continue; }   // de otro día: se limpia
        if (!porCerrojo && edad < 30000) vivas.add(k.slice(PREFIJO_LATIDO.length));
      }
    } catch (e) {}
    vivas.delete(idPropio);
    return vivas;
  }

  G.ventana = { id: () => idPropio, lista: ventanaLista, vivas: ventanasVivas };

  function abrir() {
    if (promesaBd) return promesaBd;
    promesaBd = new Promise((ok, no) => {
      let pet;
      try { pet = indexedDB.open(NOMBRE_BD, VERSION); }
      catch (e) { no(e); return; }
      pet.onupgradeneeded = () => {
        const bd = pet.result;
        // expedientes: la disposición de páginas y sellos (ligero)
        if (!bd.objectStoreNames.contains('expedientes')) bd.createObjectStore('expedientes', { keyPath: 'id' });
        // fuentes: los PDF originales, compartidos entre expedientes (pesado)
        if (!bd.objectStoreNames.contains('fuentes')) bd.createObjectStore('fuentes', { keyPath: 'id' });
        // config: carpeta vinculada y demás preferencias
        if (!bd.objectStoreNames.contains('config')) bd.createObjectStore('config');
      };
      pet.onsuccess = () => ok(pet.result);
      pet.onerror = () => no(pet.error);
    });
    return promesaBd;
  }

  function pedir(peticion) {
    return new Promise((ok, no) => {
      peticion.onsuccess = () => ok(peticion.result);
      peticion.onerror = () => no(peticion.error);
    });
  }

  async function conTienda(nombres, modo, fn) {
    const bd = await abrir();
    const tx = bd.transaction(nombres, modo);
    // se escucha el final ANTES de empezar: si fn espera a sus propias
    // peticiones, la transacción puede terminar antes de que se mire
    const fin = new Promise((ok, no) => {
      tx.oncomplete = () => ok();
      tx.onerror = () => no(tx.error);
      tx.onabort = () => no(tx.error);
    });
    const tiendas = nombres.map((n) => tx.objectStore(n));
    let r;
    try { r = await fn.apply(null, tiendas); }
    catch (e) { try { tx.abort(); } catch (e2) {} fin.catch(() => {}); throw e; }
    await fin;
    return r;
  }

  G.bd = {
    disponible: async () => { try { await abrir(); return true; } catch (e) { return false; } },

    /** Registra quién quiere enterarse cuando OTRA ventana guarda, renombra o borra. */
    alCambiar(fn) { oyentes.push(fn); },

    /** Los autoguardados (uno por tablero), del más reciente al más antiguo. */
    async listarAutoguardados() {
      return conTienda(['expedientes'], 'readonly', async (exp) => {
        const todos = await pedir(exp.getAll());
        return todos.filter((r) => String(r.id).startsWith('__auto')).sort((a, b) => (b.fecha || 0) - (a.fecha || 0));
      });
    },

    /**
     * Guarda la disposición y, si hace falta, los PDF que aún no estén dentro.
     * Todo en UNA transacción: antes se miraba qué PDF había en una aparte, y
     * si entre medias otra ventana borraba un expediente y con él ese PDF, el
     * guardado quedaba apuntando a un archivo que ya no estaba (y al abrirlo
     * faltaban hojas). Dentro de la misma transacción nadie puede colarse.
     * Solo se espera a peticiones de la propia base, que no la cierran.
     */
    async guardarExpediente(registro, fuentes) {
      await conTienda(['expedientes', 'fuentes'], 'readwrite', async (exp, fue) => {
        const yaEstan = new Set(await pedir(fue.getAllKeys()));
        exp.put(registro);
        fuentes.forEach((f) => { if (!yaEstan.has(f.id)) fue.put(f); });
      });
      avisarCambio('guardar', registro.id, { nombre: registro.nombre });
    },

    listarExpedientes() {
      return conTienda(['expedientes'], 'readonly', async (exp) => {
        const todos = await pedir(exp.getAll());
        return todos
          .filter((r) => !String(r.id).startsWith('__auto'))   // un autoguardado por tablero
          .sort((a, b) => (b.fecha || 0) - (a.fecha || 0));
      });
    },

    leerExpediente(id) {
      return conTienda(['expedientes'], 'readonly', (exp) => pedir(exp.get(id)));
    },

    async leerFuentes(ids) {
      // todas las peticiones se lanzan de golpe para no dejar morir la transacción
      const leidas = await conTienda(['fuentes'], 'readonly',
        (fue) => Promise.all(ids.map((id) => pedir(fue.get(id)))));
      return leidas.filter(Boolean);
    },

    /**
     * Anota en qué pestaña va cada autoguardado ({id: posición}), sin tocar
     * nada más: al cambiar las pestañas de sitio, para volver en ese orden.
     */
    async posicionesAutoguardados(mapa) {
      await conTienda(['expedientes'], 'readwrite', async (exp) => {
        const regs = await Promise.all(Object.keys(mapa).map((id) => pedir(exp.get(id))));
        regs.forEach((r) => {
          if (r && r.posicion !== mapa[r.id]) { r.posicion = mapa[r.id]; exp.put(r); }
        });
      });
    },

    /** Le cambia el nombre sin tocar nada más de lo guardado. */
    async renombrarExpediente(id, nombre) {
      const reg = await conTienda(['expedientes'], 'readonly', (exp) => pedir(exp.get(id)));
      if (!reg) return null;
      reg.nombre = nombre;
      await conTienda(['expedientes'], 'readwrite', (exp) => { exp.put(reg); });
      avisarCambio('renombrar', id, { nombre });
      return reg;
    },

    /**
     * Borra el expediente y los PDF que ya no use ningún otro. También en una
     * sola transacción: hecho en cuatro pasos sueltos, un autoguardado de otra
     * ventana que llegara en medio podía perder el PDF que acababa de guardar.
     */
    async borrarExpediente(id) {
      await conTienda(['expedientes', 'fuentes'], 'readwrite', async (exp, fue) => {
        exp.delete(id);
        const quedan = await pedir(exp.getAll());
        const enUso = new Set();
        quedan.forEach((r) => (r.fuenteIds || []).forEach((f) => enUso.add(f)));
        const claves = await pedir(fue.getAllKeys());
        claves.forEach((k) => { if (!enUso.has(k)) fue.delete(k); });
      });
      avisarCambio('borrar', id);
    },

    async espacio() {
      try {
        const e = await navigator.storage.estimate();
        return { usado: e.usage || 0, total: e.quota || 0 };
      } catch (e) { return null; }
    },

    guardarConfig(clave, valor) {
      return conTienda(['config'], 'readwrite', (c) => {
        if (valor === null || valor === undefined) c.delete(clave); else c.put(valor, clave);
      });
    },
    leerConfig(clave) {
      return conTienda(['config'], 'readonly', (c) => pedir(c.get(clave)));
    },
  };

  /* =========================================================
     Carpeta de salida
     Chrome y Edge permiten que una página escriba en una carpeta
     que el usuario elige. Así el PDF terminado cae directo en la
     carpeta del expediente, sin pasar por Descargas.
     ========================================================= */
  let carpeta = null;

  G.carpeta = {
    // Dentro de un marco (por ejemplo, Pdflash abierto desde el enlace publicado)
    // el navegador no deja elegir carpetas: hace falta el archivo local.
    soportado: () => typeof window.showDirectoryPicker === 'function' && window.self === window.top,
    actual: () => carpeta,
    nombre: () => (carpeta ? carpeta.name : null),

    async vincular() {
      const dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'grapa-salida' });
      carpeta = dir;
      try { await G.bd.guardarConfig('carpeta', dir); } catch (e) {}
      return dir;
    },

    async desvincular() {
      carpeta = null;
      try { await G.bd.guardarConfig('carpeta', null); } catch (e) {}
    },

    /** Recupera la carpeta de la última vez, si el navegador la conserva. */
    async recuperar() {
      try {
        const h = await G.bd.leerConfig('carpeta');
        if (h && typeof h.getFileHandle === 'function') { carpeta = h; return h; }
      } catch (e) {}
      return null;
    },

    /** 'granted' | 'prompt' | 'denied' | 'sin-carpeta' */
    async permiso(pedirla) {
      if (!carpeta) return 'sin-carpeta';
      const opc = { mode: 'readwrite' };
      try {
        let p = await carpeta.queryPermission(opc);
        if (p !== 'granted' && pedirla) p = await carpeta.requestPermission(opc);
        return p;
      } catch (e) { return 'denied'; }
    },

    /** Busca un nombre libre para no pisar un archivo que ya esté ahí. */
    async nombreLibre(nombre) {
      const punto = nombre.lastIndexOf('.');
      const base = punto > 0 ? nombre.slice(0, punto) : nombre;
      const ext = punto > 0 ? nombre.slice(punto) : '';
      for (let i = 1; i < 100; i++) {
        const intento = i === 1 ? nombre : `${base} (${i})${ext}`;
        try {
          await carpeta.getFileHandle(intento);   // existe: probamos el siguiente
        } catch (e) {
          if (e && e.name === 'NotFoundError') return intento;
          throw e;
        }
      }
      return `${base} (${Date.now()})${ext}`;
    },

    async escribir(nombre, bytes) {
      const final = await G.carpeta.nombreLibre(nombre);
      const fh = await carpeta.getFileHandle(final, { create: true });
      const w = await fh.createWritable();
      await w.write(bytes);
      await w.close();
      return final;
    },
  };
})();
