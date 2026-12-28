/**
 * Puente entre la hoja "Origen – XML Facturas" y la app.
 * Va en el MISMO proyecto de Apps Script que ya saca los XML del correo.
 * La app lo llama cuando alguien toca "Traer facturas". Solo lee y responde.
 *
 * Propiedades del script (Configuración del proyecto):
 *   TOKEN_APP      clave larga inventada (32 caracteres o más). La misma va en Supabase.
 *   HOJA_ID        id de la hoja de XML.
 *   FUNCION_CORREO opcional: nombre de la función que revisa el correo, para
 *                  revisarlo en ese momento y no esperar a la próxima corrida.
 */
function doPost(e) {
  var props = PropertiesService.getScriptProperties();
  var responder = function (cuerpo) {
    return ContentService.createTextOutput(JSON.stringify(cuerpo)).setMimeType(ContentService.MimeType.JSON);
  };
  try {
    var pedido = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var clave = props.getProperty('TOKEN_APP') || '';
    if (clave.length < 32 || pedido.token !== clave) return responder({ ok: false, error: 'TOKEN' });

    var revisado = false;
    var funcion = props.getProperty('FUNCION_CORREO');
    if (funcion && typeof globalThis[funcion] === 'function') {
      try { globalThis[funcion](); revisado = true; } catch (err) { console.error(err); }
      SpreadsheetApp.flush();
    }

    var valores = SpreadsheetApp.openById(props.getProperty('HOJA_ID')).getSheetByName('Resumen').getDataRange().getValues();
    var titulos = valores.shift().map(String);
    var desde = new Date(Date.now() - Math.min(Number(pedido.days) || 60, 120) * 86400000);
    var columnas = ['Fecha', 'Tipo', 'Proveedor', 'Cédula proveedor', 'Clave', 'Condición', 'Plazo (días)', 'Moneda', 'Total', 'Receptor'];
    var filas = [];
    valores.forEach(function (fila) {
      var dato = {};
      columnas.forEach(function (c) {
        var i = titulos.indexOf(c);
        var v = i < 0 ? '' : fila[i];
        dato[c] = v instanceof Date ? Utilities.formatDate(v, 'America/Costa_Rica', 'yyyy-MM-dd') : v;
      });
      var p = String(dato['Fecha']).split('/');
      var f = p.length === 3 ? new Date(Number(p[2]), Number(p[1]) - 1, Number(p[0])) : new Date(dato['Fecha'] + 'T12:00:00');
      if (!isNaN(f.getTime()) && f >= desde) filas.push(dato);
    });
    return responder({ ok: true, rows: filas, mail_checked: revisado });
  } catch (err) {
    console.error(err);
    return responder({ ok: false, error: 'PUENTE' });
  }
}
