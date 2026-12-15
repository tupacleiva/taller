/**
 * Taller · Gestión — backend en Google Apps Script
 * Pegar en: Google Sheet > Extensiones > Apps Script > Code.gs
 * 1) Cambiar el PIN de abajo.
 * 2) Ejecutar la función setup() una vez (crea las pestañas y la carpeta de fotos en Drive).
 * 3) Implementar > Nueva implementación > Aplicación web
 *    Ejecutar como: Yo · Quién tiene acceso: Cualquier usuario
 *
 * Si ya lo tenías instalado y estás actualizando: pegar este archivo completo (conservando tu PIN),
 * ejecutar setup() otra vez (pide permiso para Drive) y publicar con
 * Implementar > Administrar implementaciones > ✏️ > Versión: Nueva versión.
 */

const PIN = 'CAMBIA-ESTE-PIN';

// Carpeta de Google Drive donde se guardan las fotos (una subcarpeta por patente)
const CARPETA_FOTOS = 'Taller - Fotos';

const SHEETS = {
  Clientes:  ['id', 'nombre', 'telefono', 'email', 'notas', 'creado', 'actualizado'],
  Vehiculos: ['id', 'patente', 'cliente_id', 'marca', 'modelo', 'anio', 'motor', 'vin', 'km', 'notas', 'creado', 'actualizado'],
  Ordenes:   ['id', 'numero', 'fecha', 'vehiculo_id', 'cliente_id', 'patente', 'km', 'falla', 'diagnostico', 'estado',
              'items', 'mano_obra', 'descuento', 'iva', 'total', 'prox_km', 'prox_fecha', 'entrega', 'notas', 'creado', 'actualizado'],
  Pagos:     ['id', 'orden_id', 'fecha', 'monto', 'medio', 'nota', 'creado'],
  // Una fila por foto. El archivo está en Drive (archivo_id); "mini" es la miniatura que muestra la app.
  Fotos:     ['id', 'orden_id', 'patente', 'archivo_id', 'url', 'mini', 'creado'],
  Config:    ['clave', 'valor']
};

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach(crearHoja_);
  carpeta_();   // crea la carpeta de fotos y hace que Google pida el permiso de Drive
  const def = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);
}

function crearHoja_(name) {
  const ss = SpreadsheetApp.getActive();
  const headers = SHEETS[name];
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  // Todo como texto plano: evita que Sheets convierta teléfonos, patentes o fechas
  sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sh.setFrozenRows(1);
  if (name === 'Fotos') sh.getRange(1, 1, sh.getMaxRows(), headers.length).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  return sh;
}

/* ---------- HTTP ---------- */

// doGet se mantiene solo para las apps ya instaladas (envían el PIN en la URL).
// Las versiones nuevas leen por POST: 'leerTodo', 'leerFoto', 'leerMinis'.
function doGet(e) {
  try {
    checkPin_(e.parameter.token);
    if (e.parameter.action === 'foto') return json_({ ok: true, data: leerFoto_(e.parameter.id) });
    if (e.parameter.action === 'minis') return json_({ ok: true, data: minis_(e.parameter.orden) });
    return json_({ ok: true, data: readAll_() });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const body = JSON.parse(e.postData.contents || '{}');
    checkPin_(body.token);
    // Lecturas: no toman el bloqueo de escritura
    if (body.action === 'leerTodo') return json_({ ok: true, data: readAll_() });
    if (body.action === 'leerFoto') return json_({ ok: true, data: leerFoto_(body.id) });
    if (body.action === 'leerMinis') return json_({ ok: true, data: minis_(body.orden) });
    lock.waitLock(20000);
    const cache = {};
    if (body.action === 'foto') return json_({ ok: true, row: guardarFoto_(body.foto || {}, cache) });
    const results = (body.ops || []).map(function (op) { return apply_(op, cache); });
    return json_({ ok: true, results: results });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

/* ---------- Lógica ---------- */

function checkPin_(token) {
  if (PIN === 'CAMBIA-ESTE-PIN') throw new Error('Configura el PIN en Code.gs');
  if (String(token || '') !== PIN) throw new Error('PIN incorrecto');
}

function sheet_(name) {
  if (!SHEETS[name]) throw new Error('Hoja no permitida: ' + name);
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (sh) return sh;
  if (name === 'Fotos') return crearHoja_(name);   // planillas creadas antes de que existieran las fotos
  throw new Error('Falta la hoja ' + name + ' (ejecuta setup)');
}

function values_(name, cache) {
  if (!cache[name]) cache[name] = sheet_(name).getDataRange().getValues();
  return cache[name];
}

function cell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return v === null || v === undefined ? '' : String(v);
}

function readAll_() {
  const out = {};
  const cache = {};
  ['Clientes', 'Vehiculos', 'Ordenes', 'Pagos', 'Fotos'].forEach(function (name) {
    const v = values_(name, cache);
    const h = SHEETS[name];
    out[name] = v.slice(1).filter(function (r) { return r[0] !== ''; }).map(function (r) {
      const o = {};
      // Las miniaturas pesan: se piden aparte, por orden (action=minis)
      h.forEach(function (k, i) { if (k !== 'mini') o[k] = cell_(r[i]); });
      return o;
    });
  });
  out.Config = {};
  values_('Config', cache).slice(1).forEach(function (r) { if (r[0] !== '') out.Config[r[0]] = cell_(r[1]); });
  return out;
}

function apply_(op, cache) {
  if (op.op === 'upsert') {
    // BREAKING CHANGE: las filas de Fotos solo se crean al subir la foto (guardarFoto_).
    // Un 'upsert' sobre Fotos se rechaza; el 'delete' sigue permitido.
    if (op.sheet === 'Fotos') throw new Error('Las fotos solo se crean al subirlas');
    return { sheet: op.sheet, row: upsert_(op.sheet, op.row || {}, cache) };
  }
  if (op.op === 'delete') { remove_(op.sheet, op.id, cache); return { sheet: op.sheet, deleted: op.id }; }
  if (op.op === 'config') {
    Object.keys(op.row || {}).forEach(function (k) { upsert_('Config', { clave: k, valor: op.row[k] }, cache); });
    return { config: true };
  }
  throw new Error('Operación desconocida');
}

function upsert_(name, row, cache) {
  const sh = sheet_(name);
  const h = SHEETS[name];
  const data = values_(name, cache);
  const key = String(row[h[0]] || '');
  if (!key) throw new Error('Fila sin ' + h[0]);

  let idx = -1;
  for (let i = 1; i < data.length; i++) if (String(data[i][0]) === key) { idx = i; break; }

  const now = new Date().toISOString();
  if (h.indexOf('actualizado') >= 0) row.actualizado = now;
  if (h.indexOf('creado') >= 0 && idx < 0 && !row.creado) row.creado = now;

  // Número de orden correlativo y único
  if (name === 'Ordenes') {
    const ni = h.indexOf('numero');
    if (idx >= 0 && (row.numero === undefined || row.numero === '')) row.numero = cell_(data[idx][ni]);
    const others = data.slice(1).filter(function (r, i) { return i + 1 !== idx; });
    const dup = row.numero && others.some(function (r) { return String(r[ni]) === String(row.numero); });
    if (!row.numero || dup) {
      row.numero = String(others.reduce(function (m, r) { return Math.max(m, Number(r[ni]) || 0); }, 0) + 1);
    }
  }

  const vals = h.map(function (k, i) {
    if (row[k] === undefined || row[k] === null) return idx >= 0 ? cell_(data[idx][i]) : '';
    return String(row[k]);
  });

  if (idx < 0) {
    data.push(vals);
    const r = data.length;
    if (r > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 200);
    sh.getRange(r, 1, 1, h.length).setNumberFormat('@').setValues([vals]);
  } else {
    data[idx] = vals;
    sh.getRange(idx + 1, 1, 1, h.length).setValues([vals]);
  }
  const o = {};
  h.forEach(function (k, i) { o[k] = vals[i]; });
  return o;
}

function remove_(name, id, cache) {
  const data = values_(name, cache);
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      if (name === 'Fotos') {
        // A la papelera de Drive: se puede recuperar durante 30 días
        try { DriveApp.getFileById(String(data[i][SHEETS.Fotos.indexOf('archivo_id')])).setTrashed(true); } catch (x) {}
      }
      sheet_(name).deleteRow(i + 1);
      data.splice(i, 1);
      return;
    }
  }
}

/* ---------- Fotos (Google Drive) ---------- */

function carpeta_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('CARPETA_FOTOS_ID');
  if (id) {
    try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (x) {}
  }
  const it = DriveApp.getFoldersByName(CARPETA_FOTOS);
  let f = null;
  while (it.hasNext() && !f) { const c = it.next(); if (!c.isTrashed()) f = c; }
  if (!f) f = DriveApp.createFolder(CARPETA_FOTOS);
  props.setProperty('CARPETA_FOTOS_ID', f.getId());
  return f;
}

function filaFoto_(id, cache) {
  const data = values_('Fotos', cache);
  for (let i = 1; i < data.length; i++) if (String(data[i][0]) === String(id)) return data[i];
  return null;
}

function sinMini_(row) {
  const o = {};
  SHEETS.Fotos.forEach(function (k, i) { if (k !== 'mini') o[k] = cell_(Array.isArray(row) ? row[i] : row[k]); });
  return o;
}

// f = { id, orden_id, patente, numero, creado, data: 'data:image/jpeg;base64,…', mini: 'data:image/jpeg;base64,…' }
function guardarFoto_(f, cache) {
  if (!f.id || !f.orden_id) throw new Error('Foto sin id u orden');
  const ya = filaFoto_(f.id, cache);
  if (ya) return sinMini_(ya);   // reintento de una subida que sí había llegado

  const b64 = String(f.data || '').replace(/^data:image\/jpeg;base64,/, '');
  if (!b64) throw new Error('Foto vacía');
  if (b64.length > 8000000) throw new Error('Foto demasiado grande');
  const mini = String(f.mini || '');

  const pat = String(f.patente || '').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'SIN-PATENTE';
  const raiz = carpeta_();
  const it = raiz.getFoldersByName(pat);
  const dir = it.hasNext() ? it.next() : raiz.createFolder(pat);
  const cuando = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HHmmss');
  const nombre = pat + (f.numero ? '_orden' + String(f.numero).replace(/\D/g, '') : '') + '_' + cuando + '.jpg';
  const file = dir.createFile(Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', nombre));

  return sinMini_(upsert_('Fotos', {
    id: String(f.id), orden_id: String(f.orden_id), patente: pat, archivo_id: file.getId(), url: file.getUrl(),
    // Una celda de Sheets admite 50.000 caracteres
    mini: /^data:image\/jpeg;base64,/.test(mini) && mini.length < 45000 ? mini : '',
    creado: f.creado ? String(f.creado) : ''
  }, cache));
}

function leerFoto_(id) {
  const row = filaFoto_(id, {});
  if (!row) throw new Error('Foto no encontrada');
  const blob = DriveApp.getFileById(String(row[SHEETS.Fotos.indexOf('archivo_id')])).getBlob();
  return 'data:image/jpeg;base64,' + Utilities.base64Encode(blob.getBytes());
}

function minis_(ordenId) {
  const h = SHEETS.Fotos, oi = h.indexOf('orden_id'), mi = h.indexOf('mini');
  return values_('Fotos', {}).slice(1)
    .filter(function (r) { return String(r[oi]) === String(ordenId); })
    .map(function (r) { return { id: String(r[0]), mini: String(r[mi] || '') }; });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
