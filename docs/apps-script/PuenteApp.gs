/**
 * Puente entre el correo de facturas, la hoja "Origen – XML Facturas" y la app.
 * Va en un proyecto de Apps Script creado CON LA CUENTA DEL CORREO de facturas:
 * con otra cuenta no puede leer los PDF. Solo lee y responde, no cambia nada.
 *   - "Traer facturas": manda las filas nuevas de la hoja.
 *   - "Documento del pago": manda el PDF y el XML de las facturas que se piden.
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
    if (pedido.action === 'docs') return responder({ ok: true, docs: documentos_(pedido.keys, props.getProperty('HOJA_ID')) });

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

/** PDF y XML de cada clave de Hacienda (máximo 4 por pedido). */
function documentos_(claves, hojaId) {
  var pedidas = (Array.isArray(claves) ? claves : []).filter(function (c) { return /^\d{50}$/.test(c); }).slice(0, 4);
  var valores = SpreadsheetApp.openById(hojaId).getSheetByName('Resumen').getDataRange().getValues();
  var titulos = valores.shift().map(String);
  var col = function (nombre) { return titulos.indexOf(nombre); };
  return pedidas.map(function (clave) {
    var fila = valores.filter(function (f) { return String(f[col('Clave')]).replace(/\D/g, '') === clave; })[0];
    var limpio = function (nombre) { return fila && col(nombre) >= 0 ? String(fila[col(nombre)]).replace(/["\\]/g, ' ').trim() : ''; };
    var busquedas = ['"' + clave + '"'];
    if (limpio('Archivo')) busquedas.push('filename:"' + limpio('Archivo') + '"');
    if (limpio('Asunto del correo')) busquedas.push('subject:"' + limpio('Asunto del correo') + '"');
    var salida = { key: clave, pdf: null, xml: null };
    for (var i = 0; i < busquedas.length && !salida.pdf; i++) {
      GmailApp.search('in:anywhere has:attachment ' + busquedas[i], 0, 5).forEach(function (hilo) {
        hilo.getMessages().forEach(function (mensaje) {
          if (salida.pdf) return;
          var hallado = delMensaje_(mensaje, clave);
          if (hallado.xml) salida.xml = salida.xml || hallado.xml;
          if (hallado.pdf) salida.pdf = hallado.pdf;
        });
      });
    }
    return salida;
  });
}

/** Solo sirve el correo que trae el XML de ESA factura; de ahí sale su PDF. */
function delMensaje_(mensaje, clave) {
  var archivos = [];
  mensaje.getAttachments({ includeInlineImages: false }).forEach(function (adjunto) {
    var nombre = String(adjunto.getName() || '');
    if (/\.zip$/i.test(nombre)) {
      try { Utilities.unzip(adjunto.copyBlob().setContentType('application/zip')).forEach(function (b) { archivos.push(b); }); } catch (err) { console.error(err); }
    } else archivos.push(adjunto);
  });
  var facturas = archivos.filter(function (a) { return /\.xml$/i.test(a.getName()); }).map(function (a) {
    var texto = a.getDataAsString('UTF-8');
    var m = /<(?:\w+:)?Clave>\s*(\d{50})\s*</.exec(texto);
    return /<(?:\w+:)?(FacturaElectronica|TiqueteElectronico|NotaCreditoElectronica|NotaDebitoElectronica)[\s>]/.test(texto) && m ? { clave: m[1], archivo: a } : null;
  }).filter(Boolean);
  var propia = facturas.filter(function (f) { return f.clave === clave; })[0];
  if (!propia) return { pdf: null, xml: null };

  var pdfs = archivos.filter(function (a) { return /\.pdf$/i.test(a.getName()); });
  var base = function (a) { return String(a.getName()).replace(/\.[^.]+$/, '').toLowerCase(); };
  var consecutivo = clave.slice(21, 41);
  var pdf = pdfs.filter(function (a) { return base(a).indexOf(clave) >= 0 || base(a).indexOf(consecutivo) >= 0; })[0]
    || pdfs.filter(function (a) { return base(a) === base(propia.archivo); })[0]
    // Un solo PDF y una sola factura en el correo: no hay duda de cuál es.
    || (pdfs.length === 1 && facturas.length === 1 ? pdfs[0] : null);
  return { pdf: enBase64_(pdf), xml: enBase64_(propia.archivo) };
}

function enBase64_(archivo) {
  if (!archivo) return null;
  var bytes = archivo.getBytes();
  if (bytes.length > 10 * 1024 * 1024) return null;
  return { name: String(archivo.getName()).slice(0, 200), data: Utilities.base64Encode(bytes) };
}

/** Correla UNA vez desde el editor: pide los permisos y dice si encuentra facturas. */
function probarPuente() {
  var id = PropertiesService.getScriptProperties().getProperty('HOJA_ID');
  var valores = SpreadsheetApp.openById(id).getSheetByName('Resumen').getDataRange().getValues();
  var i = valores[0].map(String).indexOf('Clave');
  var claves = valores.slice(1, 5).map(function (f) { return String(f[i]).replace(/\D/g, ''); });
  documentos_(claves, id).forEach(function (d) {
    console.log(d.key.slice(21, 41) + ' · PDF: ' + (d.pdf ? 'sí' : 'no') + ' · XML: ' + (d.xml ? 'sí' : 'no'));
  });
}
