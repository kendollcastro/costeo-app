/**
 * Respaldo diario de SiwaFood en Google Drive.
 * Va en un proyecto de Apps Script NUEVO, con la cuenta de quien guarda el respaldo:
 * trae salarios y cuentas bancarias, así que la carpeta no se comparte.
 *
 * Propiedades del script (Configuración del proyecto):
 *   SUPABASE_URL   dirección del proyecto de Supabase (https://….supabase.co)
 *   CLAVE_PUBLICA  clave "anon" de Supabase
 *   RESPALDO_TOKEN la crea prepararRespaldo(); la misma va en los secretos de Supabase
 *
 * 1. Correr prepararRespaldo() y copiar la clave que muestra.
 * 2. Ponerla en Supabase, en los secretos de Edge Functions, como RESPALDO_TOKEN.
 * 3. Correr hacerRespaldo() una vez. Después corre solo, todos los días a las 3 a. m.
 */
var CARPETA = 'Respaldo SiwaFood';
var DIAS_QUE_SE_GUARDAN = 30;
var ZONA = 'America/Costa_Rica';

function prepararRespaldo() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('RESPALDO_TOKEN')) props.setProperty('RESPALDO_TOKEN', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'hacerRespaldo') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('hacerRespaldo').timeBased().everyDays(1).atHour(3).inTimezone(ZONA).create();
  carpeta_('Datos'); carpeta_('Archivos');
  console.log('Clave para Supabase (secreto RESPALDO_TOKEN): ' + props.getProperty('RESPALDO_TOKEN'));
}

function hacerRespaldo() {
  var candado = LockService.getScriptLock();
  if (!candado.tryLock(1000)) return;
  var inicio = Date.now();
  var run = { made_at: new Date().toISOString(), tables: 0, rows: 0, bytes: 0, files: 0, files_missing: 0, error: '' };
  try {
    var bytes = pedir_({ action: 'datos' }).getContent();
    // Se abre antes de guardarlo: un archivo dañado no cuenta como respaldo.
    var datos = JSON.parse(Utilities.ungzip(Utilities.newBlob(bytes, 'application/x-gzip')).getDataAsString('UTF-8'));
    var tablas = Object.keys(datos.tables || {});
    var filas = tablas.reduce(function (suma, t) { return suma + datos.tables[t].length; }, 0);
    if (datos.format !== 1 || tablas.length === 0 || filas !== datos.row_count) throw new Error('El respaldo llegó incompleto');
    run.made_at = datos.made_at; run.tables = tablas.length; run.rows = filas; run.bytes = bytes.length;

    var hoy = Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd');
    var destino = carpeta_('Datos');
    var nombre = 'SiwaFood ' + hoy + '.json.gz';
    var anteriores = archivos_(destino, nombre);
    destino.createFile(Utilities.newBlob(bytes, 'application/gzip', nombre));
    anteriores.forEach(function (f) { f.setTrashed(true); });

    var faltan = copiarArchivos_(datos.files || [], inicio);
    run.files = (datos.files || []).length - faltan; run.files_missing = faltan;
    limpiar_(destino);
  } catch (err) {
    console.error(err);
    run.error = String(err && err.message || err).slice(0, 300);
  }
  try { pedir_({ action: 'listo', run: run }); } catch (err) { run.error = run.error || 'No se pudo anotar en la app'; }
  candado.releaseLock();
  if (run.error) {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'SiwaFood: falló el respaldo', 'El respaldo de hoy no se completó.\n\nMotivo: ' + run.error + '\n\nLos respaldos anteriores siguen en la carpeta "' + CARPETA + '".');
    throw new Error(run.error);
  }
  console.log('Respaldo listo: ' + run.tables + ' tablas, ' + run.rows + ' filas, ' + run.files + ' archivos' + (run.files_missing ? '; faltan ' + run.files_missing + ' para la próxima corrida' : ''));
}

/** Comprobantes y facturas: solo los que no están. Lo que se borre en la app se queda aquí. */
function copiarArchivos_(lista, inicio) {
  var destino = carpeta_('Archivos');
  var tengo = {};
  for (var it = destino.getFiles(); it.hasNext();) tengo[it.next().getName()] = true;
  var faltan = 0;
  lista.forEach(function (a) {
    var nombre = a.bucket + '__' + a.path.replace(/\//g, '__');
    if (tengo[nombre]) return;
    // Apps Script corta a los 6 minutos: lo que no alcance sigue mañana.
    if (Date.now() - inicio > 240000) { faltan++; return; }
    try { destino.createFile(pedir_({ action: 'archivo', bucket: a.bucket, path: a.path }).getBlob().setName(nombre)); }
    catch (err) { console.error(nombre, err); faltan++; }
  });
  return faltan;
}

/** Guarda los últimos días y el primero de cada mes. Solo toca los archivos que hizo este script. */
function limpiar_(destino) {
  var fechas = [];
  for (var it = destino.getFiles(); it.hasNext();) {
    var f = it.next(), m = /^SiwaFood (\d{4}-\d{2}-\d{2})\.json\.gz$/.exec(f.getName());
    if (m) fechas.push({ dia: m[1], archivo: f });
  }
  sobran_(fechas.map(function (x) { return x.dia; }), DIAS_QUE_SE_GUARDAN).forEach(function (dia) {
    fechas.forEach(function (x) { if (x.dia === dia) x.archivo.setTrashed(true); });
  });
}

function sobran_(dias, guardar) {
  var orden = dias.slice().sort(), primeros = {};
  orden.forEach(function (d) { if (!primeros[d.slice(0, 7)]) primeros[d.slice(0, 7)] = d; });
  return orden.slice(0, Math.max(orden.length - guardar, 0)).filter(function (d) { return primeros[d.slice(0, 7)] !== d; });
}

function pedir_(cuerpo) {
  var p = PropertiesService.getScriptProperties();
  var url = (p.getProperty('SUPABASE_URL') || '').replace(/\/+$/, ''), publica = p.getProperty('CLAVE_PUBLICA') || '';
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) || !publica) throw new Error('Faltan SUPABASE_URL o CLAVE_PUBLICA en las propiedades del script');
  var r = UrlFetchApp.fetch(url + '/functions/v1/respaldo', {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(cuerpo), muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + publica, apikey: publica, 'x-respaldo-token': p.getProperty('RESPALDO_TOKEN') || '' }
  });
  if (r.getResponseCode() === 403) throw new Error('La clave no coincide con RESPALDO_TOKEN de Supabase');
  if (r.getResponseCode() !== 200) throw new Error('Supabase respondió ' + r.getResponseCode());
  return r;
}

function carpeta_(nombre) {
  var p = PropertiesService.getScriptProperties(), clave = 'CARPETA_' + nombre, id = p.getProperty(clave);
  if (id) { try { var c = DriveApp.getFolderById(id); if (!c.isTrashed()) return c; } catch (err) { console.error(err); } }
  var raices = DriveApp.getRootFolder().getFoldersByName(CARPETA);
  var raiz = raices.hasNext() ? raices.next() : DriveApp.createFolder(CARPETA);
  var hijas = raiz.getFoldersByName(nombre);
  var hija = hijas.hasNext() ? hijas.next() : raiz.createFolder(nombre);
  p.setProperty(clave, hija.getId());
  return hija;
}

function archivos_(destino, nombre) {
  var lista = [];
  for (var it = destino.getFilesByName(nombre); it.hasNext();) lista.push(it.next());
  return lista;
}
