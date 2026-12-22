/* ===========================================================
   Pdflash · configuración de cuentas (Supabase)

   Con los dos campos vacíos, Pdflash funciona como siempre: sin
   cuentas, sin inicio de sesión y sin conexión.

   Al rellenarlos, pide iniciar sesión y aplica los permisos que el
   administrador da a cada cuenta. Ambos datos están en Supabase ▸
   Project Settings ▸ API (o «Connect»):
     · supabaseUrl  → Project URL      (https://xxxx.supabase.co)
     · supabaseKey  → anon / publishable key

   La clave «anon» es pública por diseño: puede ir en la página. Lo que
   protege los datos son las reglas de supabase/esquema.sql. NUNCA pongas
   aquí la «service_role» / secret key.
   =========================================================== */
window.GRAPA_CONFIG = {
  supabaseUrl: 'https://quflydquskpfnsauemsi.supabase.co',
  supabaseKey: 'sb_publishable_2ciRVwG702SWZeTZMy2mzg__ma8IBld',
  // Días que se puede seguir trabajando sin internet con los últimos
  // permisos comprobados. Pasado ese plazo, pide conectarse.
  diasSinConexion: 7,

  // ---- Google Drive (assets/drive.js) ----
  // ID de cliente OAuth, de Google Cloud ▸ Credenciales (termina en
  // .apps.googleusercontent.com). Es público, puede ir en la página; el
  // «secreto del cliente» NO hace falta y no va aquí. Vacío = sin Drive.
  googleClientId: '336672885067-ki4qa38ao3ee94td3jajik4aunge9q5l.apps.googleusercontent.com',
  // Cómo se llama en Drive la carpeta que tiene dentro los expedientes.
  driveCarpeta: 'COTIZACIONES',
};
