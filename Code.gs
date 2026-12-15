/**
 * Taller · Gestión — backend en Google Apps Script
 * Pegar en: Google Sheet > Extensiones > Apps Script > Code.gs
 * 1) Cambiar el PIN de abajo.
 * 2) Ejecutar la función setup() una vez (crea las pestañas).
 * 3) Implementar > Nueva implementación > Aplicación web
 *    Ejecutar como: Yo · Quién tiene acceso: Cualquier usuario
 */

const PIN = 'CAMBIA-ESTE-PIN';

const SHEETS = {
  Clientes:  ['id', 'nombre', 'telefono', 'email', 'notas', 'creado', 'actualizado'],
  Vehiculos: ['id', 'patente', 'cliente_id', 'marca', 'modelo', 'anio', 'motor', 'vin', 'km', 'notas', 'creado', 'actualizado'],
  Ordenes:   ['id', 'numero', 'fecha', 'vehiculo_id', 'cliente_id', 'patente', 'km', 'falla', 'diagnostico', 'estado',
              'items', 'mano_obra', 'descuento', 'iva', 'total', 'prox_km', 'prox_fecha', 'entrega', 'notas', 'creado', 'actualizado'],
  Pagos:     ['id', 'orden_id', 'fecha', 'monto', 'medio', 'nota', 'creado'],
  Config:    ['clave', 'valor']
};

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(SHEETS).forEach(function (name) {
    const headers = SHEETS[name];
    const sh = ss.getSheetByName(name) || ss.insertSheet(name);
    // Todo como texto plano: evita que Sheets convierta teléfonos, patentes o fechas
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  const def = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);
}

/* ---------- HTTP ---------- */

function doGet(e) {
  try {
    checkPin_(e.parameter.token);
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
    lock.waitLock(20000);
    const cache = {};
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
  if (!sh) throw new Error('Falta la hoja ' + name + ' (ejecuta setup)');
  return sh;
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
  ['Clientes', 'Vehiculos', 'Ordenes', 'Pagos'].forEach(function (name) {
    const v = values_(name, cache);
    const h = SHEETS[name];
    out[name] = v.slice(1).filter(function (r) { return r[0] !== ''; }).map(function (r) {
      const o = {};
      h.forEach(function (k, i) { o[k] = cell_(r[i]); });
      return o;
    });
  });
  out.Config = {};
  values_('Config', cache).slice(1).forEach(function (r) { if (r[0] !== '') out.Config[r[0]] = cell_(r[1]); });
  return out;
}

function apply_(op, cache) {
  if (op.op === 'upsert') return { sheet: op.sheet, row: upsert_(op.sheet, op.row || {}, cache) };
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
      sheet_(name).deleteRow(i + 1);
      data.splice(i, 1);
      return;
    }
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
