// Order check-in — load a packing list, then scan each bag with the live camera.
// Everything runs in the browser; data is kept in this phone's localStorage.
(() => {
'use strict';
const $ = s => document.querySelector(s);
const LS = 'ordercheck.v1';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clean = v => String(v ?? '').replace(/[\x00-\x1f]/g, ' ').trim();
const norm = v => clean(v).toUpperCase().replace(/[‐-―]/g, '-').replace(/\s+/g, '');
const fmtT = t => t ? new Date(t).toLocaleString([], {month:'short', day:'numeric', hour:'2-digit', minute:'2-digit'}) : '';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };

// ---------------- state ----------------
let orders = [], cur = null, filter = 'all', openLine = null, adding = false;
try { orders = JSON.parse(localStorage.getItem(LS) || '[]'); } catch (e) {}
try { cur = localStorage.getItem(LS + '.cur'); } catch (e) {}
const order = () => orders.find(o => o.id === cur) || null;
function save(o) {
  if (o) o.u = Date.now();
  try { localStorage.setItem(LS, JSON.stringify(orders)); localStorage.setItem(LS + '.cur', cur || ''); }
  catch (e) { toast('Could not save on this phone (storage full?)'); }
}
function newOrder(name) {
  const o = {id: uid(), name: name || 'Order ' + today(), lines: [], extras: [], created: Date.now(), u: Date.now()};
  orders.push(o); cur = o.id; save(o); return o;
}
function stat(l) {
  if (l.rq == null) return 'pending';
  if (l.qty == null || l.qty === '' || l.rq === '') return 'ok';
  return Number(l.rq) === Number(l.qty) ? 'ok' : 'warn';
}

// ---------------- render ----------------
function render() {
  const o = order();
  $('#ordSel').innerHTML = orders.length
    ? [...orders].sort((a, b) => b.created - a.created).map(x => `<option value="${esc(x.id)}"${x.id === cur ? ' selected' : ''}>${esc(x.name)}</option>`).join('')
    : '<option>No orders yet</option>';
  const has = !!(o && o.lines.length);
  $('#loadSec').hidden = has && !adding;
  $('#loadDone').hidden = !(has && adding);
  $('#scanSec').hidden = !has || adding;
  $('#listSec').hidden = !has;
  $('#dock').hidden = !has;
  if (!has) return;
  const L = o.lines, done = L.filter(l => l.rq != null).length, issues = L.filter(l => stat(l) === 'warn').length;
  $('#tNum').innerHTML = `${done}<small>/${L.length}</small>`;
  $('#tLbl').textContent = (done === L.length ? (issues ? 'all in' : 'all received ✓') : 'received')
    + (issues ? ` · ${issues} qty issue${issues > 1 ? 's' : ''}` : '') + (o.extras.length ? ` · ${o.extras.length} not on list` : '');
  $('#tBar').style.width = (done / L.length * 100) + '%';
  const rows = L.map((l, i) => ({l, i, s: stat(l)})).filter(r => filter === 'all' || r.s === filter);
  let html = rows.length ? rows.map(({l, i, s}) => `<li class="ln" data-i="${i}">
    <span class="st ${s === 'ok' ? 'ok' : s === 'warn' ? 'warn' : ''}">${s === 'ok' ? '✓' : s === 'warn' ? '!' : esc(l.line ?? i + 1)}</span>
    <div><div class="pn">${esc(l.dk || l.mfg || '—')}</div><div class="ds">${esc([l.dk && l.mfg ? l.mfg : '', l.mfr, l.desc].filter(Boolean).join(' · '))}${l.at ? ` · ${esc(l.how)} ${fmtT(l.at)}` : ''}</div></div>
    <div class="qt">${l.rq != null ? esc(l.rq === '' ? '?' : l.rq) + ' / ' : ''}${esc(l.qty ?? '?')}<small>${l.rq != null ? 'got / list' : 'on list'}</small></div>
    ${openLine === i ? `<div class="ed"><label>Qty got <input type="number" inputmode="numeric" id="edq" value="${esc(l.rq ?? l.qty ?? '')}"></label><label>On list <input type="number" inputmode="numeric" id="edl" value="${esc(l.qty ?? '')}"></label><button data-a="mark">Mark received</button>${l.rq != null ? '<button data-a="reset">Not received</button>' : ''}<button data-a="rm">Remove line</button></div>` : ''}
  </li>`).join('') : '<li class="empty">Nothing here.</li>';
  if (o.extras.length && (filter === 'all' || filter === 'warn'))
    html += o.extras.map(x => `<li class="ln"><span class="st warn">?</span><div><div class="pn">${esc(x.v)}</div><div class="ds">Not on the packing list · ${fmtT(x.at)}</div></div><div class="qt">${esc(x.qty ?? '')}<small>scanned</small></div></li>`).join('');
  $('#lines').innerHTML = html;
}

// ---------------- packing list ----------------
function addLines(items, ordName) {
  let o = order();
  if (!o || (!adding && o.lines.length)) o = newOrder(ordName ? 'Order ' + ordName : null);
  const key = l => norm(l.mfg) || norm(l.dk);
  let n = 0, merged = 0;
  items.forEach(it => {
    const l = {line: it.line || null, dk: clean(it.dk), mfg: clean(it.mfg), mfr: clean(it.mfr), desc: clean(it.desc),
      qty: it.qty === '' || it.qty == null || isNaN(Number(it.qty)) ? null : Number(it.qty), rq: null, at: null, how: ''};
    if (!l.dk && !l.mfg) return;
    const ex = o.lines.find(x => (l.mfg && norm(x.mfg) === norm(l.mfg)) || (l.dk && norm(x.dk) === norm(l.dk)));
    if (ex) { // fill gaps (e.g. Data Matrix gave mfg+qty, PDF gave the Digi-Key number)
      ['dk', 'mfg', 'mfr', 'desc'].forEach(k => { if (!ex[k] && l[k]) ex[k] = l[k]; });
      if (ex.qty == null && l.qty != null) ex.qty = l.qty;
      merged++; return;
    }
    if (!l.line) l.line = o.lines.length + 1;
    o.lines.push(l); n++;
  });
  save(o); render();
  return {n, merged};
}
// "PART: x … MFG#: y … LOT QTY: n" (Digi-Key packing list text) or simple rows
function parseText(text) {
  const out = [], re = /PART:?\s*([A-Z0-9][\w\-.\/#]*)[\s\S]{0,120}?MFG#?:?\s*([A-Z0-9][\w\-.\/#]*)(?:[\s\S]{0,500}?LOT QTY:?\s*(\d+))?/gi;
  let m;
  while ((m = re.exec(text))) out.push({dk: m[1], mfg: m[2], qty: m[3] ? Number(m[3]) : null});
  if (out.length) return out;
  text.split(/\r?\n/).forEach(row => {
    const t = row.split(/[\t,;]+|\s{2,}/).map(clean).filter(Boolean);
    if (!t.length) return;
    const it = {dk: '', mfg: '', qty: null};
    t.forEach(x => {
      if (/-ND$/i.test(x)) it.dk = x;
      else if (/^\d{1,6}$/.test(x)) it.qty = Number(x);
      else if (!it.mfg && /\d/.test(x) && /^[\w\-.\/#+]+$/.test(x)) it.mfg = x;
      else it.desc = (it.desc ? it.desc + ' ' : '') + x;
    });
    if (it.dk || it.mfg) out.push(it);
  });
  return out;
}
function loadScript(src) { return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
async function pdfText(file) {
  if (!window.pdfjsLib) {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }
  const pdf = await pdfjsLib.getDocument({data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false}).promise;
  let t = '';
  for (let p = 1; p <= pdf.numPages; p++) {
    const c = await (await pdf.getPage(p)).getTextContent();
    t += c.items.map(i => i.str + (i.hasEOL ? '\n' : ' ')).join('') + '\n';
  }
  return t;
}
function sheetItems(buf) {
  const wb = XLSX.read(buf, {type: 'array'});
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header: 1, defval: ''});
  for (let r = 0; r < Math.min(rows.length, 20); r++) {
    const h = rows[r].map(x => String(x).toLowerCase().trim());
    const f = re => h.findIndex(x => re.test(x));
    const dk = f(/digi.?key|supplier.*(part|p\/n)|^part ?(number|no|#)?$/), mfg = f(/manufacturer.*(part|p\/n|number)|mfr.*(part|p\/n)|mfg/),
      desc = f(/desc/), mfr = f(/^manufacturer$|^mfr$/), qs = f(/shipped/), qty = qs >= 0 ? qs : f(/quantity|qty/), ln = f(/^(index|line|item|#)$/);
    if ((dk >= 0 || mfg >= 0) && qty >= 0)
      return rows.slice(r + 1).map(x => ({line: ln >= 0 ? x[ln] : null, dk: dk >= 0 ? x[dk] : '', mfg: mfg >= 0 ? x[mfg] : '', mfr: mfr >= 0 ? x[mfr] : '', desc: desc >= 0 ? x[desc] : '', qty: x[qty]}));
  }
  return parseText(XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]));
}
async function importFile(f) {
  const msg = t => $('#lmsg').textContent = t;
  try {
    msg('Reading ' + f.name + '…');
    const items = /\.pdf$/i.test(f.name) || f.type === 'application/pdf' ? parseText(await pdfText(f))
      : /\.(txt)$/i.test(f.name) ? parseText(await f.text()) : sheetItems(await f.arrayBuffer());
    const r = addLines(items);
    msg(r.n || r.merged ? `Loaded ${r.n} line${r.n === 1 ? '' : 's'}${r.merged ? `, updated ${r.merged}` : ''}. Check them below.` : 'No parts found in that file.');
  } catch (e) { msg('Could not read that file.'); }
}
$('#listFile').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f); });
$('#pasteT').addEventListener('click', () => { $('#pasteBox').hidden = !$('#pasteBox').hidden; });
$('#pasteGo').addEventListener('click', () => {
  const t = $('#pasteTxt').value; if (!t.trim()) return;
  const r = addLines(parseText(t));
  $('#lmsg').textContent = r.n || r.merged ? `Loaded ${r.n} lines.` : 'No parts found in that text.';
  if (r.n) $('#pasteTxt').value = '';
});
$('#addMore').addEventListener('click', () => { adding = true; render(); $('#lmsg').textContent = 'New lines will be added to this order.'; $('#loadSec').scrollIntoView({behavior: 'smooth'}); });
$('#loadDone').addEventListener('click', () => { adding = false; stopCam(); render(); });

// ---------------- reading codes ----------------
// ANSI MH10.8.2 2D labels (Digi-Key): [)>␞06␝P<part>␝1P<mfr part>␝…␝Q<qty>␞␄
function parseCode(raw) {
  // some readers show control characters as symbols: ␝ (GS) ␞ (RS) ␄ (EOT)
  raw = String(raw).replace(/\u241D/g, '\x1d').replace(/\u241E/g, '\x1e').replace(/\u2404/g, '\x04');
  const r = {pns: [], qty: null, dk: '', mfg: '', structured: false};
  raw = raw.trim();
  if (raw.startsWith('[)>')) {
    r.structured = true;
    raw.split('\x1d').forEach(p => {
      p = p.replace(/[\x1e\x04]/g, '');
      if (/^30P./.test(p)) { r.dk = p.slice(3); r.pns.push(r.dk); }
      else if (/^1P./.test(p)) { r.mfg = p.slice(2); r.pns.push(r.mfg); }
      else if (/^P./.test(p)) { const v = p.slice(1); if (/-ND$/i.test(v)) r.dk = v; r.pns.push(v); }
      else if (/^Q\d+$/.test(p)) r.qty = Number(p.slice(1));
    });
  } else r.pns.push(clean(raw));
  return r;
}
const looksLikePart = v => /[A-Z]/i.test(v) && v.length >= 3 && v.length <= 40;

// ---- list scanning (camera) ----
let pend = null; // 1D sequence on paper labels: PART (…-ND) → MFG# → QTY
function flushPend() { if (pend && (pend.dk || pend.mfg)) addLines([pend]); pend = null; }
function listCode(raw) {
  const c = parseCode(raw);
  if (c.structured) {
    if (!c.dk && !c.mfg) return null;
    flushPend();
    const r = addLines([{dk: c.dk, mfg: c.mfg, qty: c.qty}]);
    return {ok: true, text: r.n ? `Added ${c.mfg || c.dk}${c.qty != null ? ' × ' + c.qty : ''}` : `Already listed: ${c.mfg || c.dk}`};
  }
  const v = c.pns[0];
  if (/-ND$/i.test(v)) { flushPend(); pend = {dk: v}; return {ok: true, text: `Part ${v} — now its MFG# and QTY`}; }
  if (pend && /^\d{1,6}$/.test(v)) { pend.qty = Number(v); const t = pend.mfg || pend.dk; flushPend(); return {ok: true, text: `Added ${t} × ${v}`}; }
  if (pend && looksLikePart(v)) { pend.mfg = v; return {ok: true, text: `MFG# ${v}`}; }
  return null;
}

// ---- receiving ----
function findLine(pns) {
  const L = order().lines; let best = -1;
  pns.forEach(p => {
    const n = norm(p); if (!n) return;
    L.forEach((l, i) => {
      const d = norm(l.dk), m = norm(l.mfg);
      if (n === d || n === m || (d && n === d.replace(/-ND$/, ''))) {
        if (best < 0 || (L[best].rq != null && l.rq == null)) best = i;
      }
    });
  });
  return best;
}
function showRes(kind, title, sub, acts) {
  const r = $('#res'); r.className = kind; r.hidden = false;
  r.innerHTML = `<b>${esc(title)}</b><div class="sub">${esc(sub || '')}</div>${acts ? `<div class="acts">${acts}</div>` : ''}`;
}
let lastExtra = null;
function receive(i, qty, how) {
  const o = order(), l = o.lines[i];
  if (l.rq != null) {
    showRes('warn', `Already checked in: ${l.dk || l.mfg}`, `Received ${fmtT(l.at)} (${l.rq === '' ? '?' : l.rq} pcs). Tap the line to change it.`);
    return 'dup';
  }
  l.rq = qty != null ? qty : (l.qty ?? ''); l.at = Date.now(); l.how = how; l.qc = qty != null;
  save(o); openLine = null; render();
  const s = stat(l);
  showRes(s === 'ok' ? 'ok' : 'warn', s === 'ok' ? `✓ ${l.dk || l.mfg}` : `Qty mismatch: ${l.dk || l.mfg}`,
    `${[l.dk && l.mfg ? l.mfg : '', l.desc].filter(Boolean).join(' · ')} — got ${l.rq === '' ? '?' : l.rq}, list says ${l.qty ?? '?'}${qty == null ? ' (qty not on code — count it)' : ''}`,
    `<button data-r="undo" data-i="${i}">Undo</button>${s !== 'ok' || qty == null ? `<button data-r="edit" data-i="${i}">Fix qty</button>` : ''}`);
  const li = document.querySelector(`li.ln[data-i="${i}"]`);
  if (li) li.classList.add('flashrow');
  return s;
}
function unknown(pns, qty, how) {
  lastExtra = {v: pns.find(Boolean) || '?', qty, at: Date.now(), how};
  showRes('warn', 'Not on this packing list', `Read: ${pns.filter(Boolean).slice(0, 3).join(', ')}${qty != null ? ` · qty ${qty}` : ''}`,
    `<button data-r="extra">Log as extra item</button><button data-r="pick">Pick the line myself</button>`);
}
function itemCode(raw) {
  const c = parseCode(raw);
  const pns = c.pns.filter(Boolean);
  if (!c.structured && !pns.some(looksLikePart)) return null; // ignore order/box numbers
  const i = findLine(pns);
  if (i >= 0) { const s = receive(i, c.qty, 'camera'); return {ok: s === 'ok', text: s === 'dup' ? 'Already checked in' : s === 'ok' ? '✓ ' + (order().lines[i].mfg || order().lines[i].dk) : 'Qty mismatch!'}; }
  unknown(pns, c.qty, 'camera');
  return {ok: false, text: 'Not on list: ' + pns[0]};
}
$('#res').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const o = order(), i = Number(b.dataset.i);
  if (b.dataset.r === 'undo') { const l = o.lines[i]; l.rq = null; l.at = null; l.how = ''; save(o); render(); $('#res').hidden = true; seen.clear(); }
  if (b.dataset.r === 'edit') { openLine = i; filter = 'all'; syncChips(); render(); const q = $('#edq'); if (q) { q.scrollIntoView({block: 'center'}); q.focus(); q.select(); } }
  if (b.dataset.r === 'extra' && lastExtra) { o.extras.push(lastExtra); lastExtra = null; save(o); render(); showRes('', 'Logged as an extra item', 'It will be in the report under “Not on list”.'); }
  if (b.dataset.r === 'pick') { filter = 'pending'; syncChips(); render(); $('#res').hidden = true; $('#listSec').scrollIntoView({behavior: 'smooth'}); toast('Tap the matching line, then Mark received'); }
});
$('#manual').addEventListener('submit', e => {
  e.preventDefault(); const v = $('#code').value.trim(); if (!v) return; $('#code').value = '';
  const c = parseCode(v), i = findLine(c.pns);
  i >= 0 ? receive(i, c.qty, 'typed') : unknown(c.pns, c.qty, 'typed');
});

// ---------------- live camera ----------------
const cam = {stream: null, track: null, mode: null, det: null, t: null, busy: false, frame: 0, torch: false};
const seen = new Map(); // code → last time handled (stops repeats while the code stays in view)
let audio = null;
function beep(ok) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = ok ? 1320 : 420; o.type = ok ? 'sine' : 'square';
    g.gain.setValueAtTime(0.15, audio.currentTime); g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + (ok ? 0.12 : 0.3));
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.3);
  } catch (e) {}
  try { navigator.vibrate && navigator.vibrate(ok ? 60 : [80, 60, 80]); } catch (e) {}
}
function camFlash(kind, text) {
  const f = $('#camFlash'); f.className = 'flash ' + kind; $('#camHint').textContent = text || '';
  setTimeout(() => { f.className = 'flash'; }, 60);
}
async function startCam(mode) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('This browser cannot open the camera. Use Chrome or Safari over https.'); return; }
  if (cam.stream) stopCam();
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (e) {}
  try {
    cam.stream = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1080}}});
  } catch (e) { toast(e && e.name === 'NotAllowedError' ? 'Camera permission was refused — allow it in the browser settings.' : 'Could not open the camera.'); return; }
  cam.track = cam.stream.getVideoTracks()[0]; cam.mode = mode; seen.clear();
  try { const caps = cam.track.getCapabilities ? cam.track.getCapabilities() : {}; $('#torch').hidden = !caps.torch; if (caps.focusMode && caps.focusMode.includes('continuous')) cam.track.applyConstraints({advanced: [{focusMode: 'continuous'}]}).catch(() => {}); } catch (e) {}
  const v = $('#video'); v.srcObject = cam.stream; await v.play().catch(() => {});
  $('#camSec').hidden = false;
  $('#camMode').textContent = mode === 'list' ? 'Scanning the packing list' : 'Scanning items';
  $('#camHint').textContent = mode === 'list' ? 'Aim at each line’s square code' : 'Aim at the square code on the bag';
  cam.det = null;
  if ('BarcodeDetector' in window) {
    try { const f = await BarcodeDetector.getSupportedFormats(); if (f.includes('data_matrix')) cam.det = new BarcodeDetector({formats: f.filter(x => ['data_matrix', 'qr_code', 'code_128', 'code_39', 'pdf417'].includes(x))}); } catch (e) {}
  }
  window.scrollTo({top: 0, behavior: 'smooth'});
  loop();
}
function stopCam() {
  clearTimeout(cam.t); cam.t = null;
  if (cam.stream) cam.stream.getTracks().forEach(t => t.stop());
  cam.stream = null; cam.track = null; cam.mode = null; cam.torch = false;
  $('#camSec').hidden = true;
  if (pend) flushPend();
}
// zxing-cpp (WebAssembly) reader — works on every browser, including iPhone
let zxReady = null;
function zxInit() {
  if (zxReady || !window.ZXingWASM) return zxReady;
  const wasm = new URL('vendor/zxing_reader.wasm', location.href).href;
  zxReady = ZXingWASM.prepareZXingModule({overrides: {locateFile: (p, prefix) => p.endsWith('.wasm') ? wasm : prefix + p}, fireImmediately: true}).catch(() => null);
  return zxReady;
}
const cv = document.createElement('canvas'), cx = cv.getContext('2d', {willReadFrequently: true});
async function zxFrame(v) {
  if (!window.ZXingWASM || !v.videoWidth) return [];
  await zxInit();
  // centre crop (around the aim box), long side ~1000px
  const sw = v.videoWidth * 0.85, sh = v.videoHeight * 0.85, sx = (v.videoWidth - sw) / 2, sy = (v.videoHeight - sh) / 2;
  const k = Math.min(1, 1000 / Math.max(sw, sh));
  cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
  cx.drawImage(v, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  try {
    const r = await ZXingWASM.readBarcodes(cx.getImageData(0, 0, cv.width, cv.height),
      {formats: ['DataMatrix', 'QRCode', 'Code128', 'Code39', 'PDF417'], tryHarder: true, maxNumberOfSymbols: 4});
    return r.filter(x => x.isValid !== false && x.text).map(x => x.text);
  } catch (e) { return []; }
}
async function loop() {
  if (!cam.stream) return;
  const v = $('#video');
  let codes = [];
  if (v.readyState >= 2) {
    cam.frame++;
    if (cam.det) { try { codes = (await cam.det.detect(v)).map(b => b.rawValue); } catch (e) {} }
    // no built-in reader, or it saw nothing: try zxing-cpp (every frame without native, every 2nd with)
    if (!codes.length && (!cam.det || cam.frame % 2 === 0)) codes = await zxFrame(v);
  }
  const now = Date.now();
  for (const raw of codes) {
    if (!raw || (seen.has(raw) && now - seen.get(raw) < 5000)) { if (raw) seen.set(raw, now); continue; }
    seen.set(raw, now);
    const r = cam.mode === 'list' ? listCode(raw) : itemCode(raw);
    if (r) { beep(r.ok); camFlash(r.ok ? 'ok' : 'warn', r.text); }
  }
  cam.t = setTimeout(loop, 60);
}
$('#scanList').addEventListener('click', () => { adding = true; render(); startCam('list'); $('#loadDone').hidden = false; $('#lmsg').textContent = 'Each line is added as it is read.'; });
$('#scanItems').addEventListener('click', () => startCam('items'));
$('#camStop').addEventListener('click', () => { const wasList = cam.mode === 'list'; stopCam(); if (wasList) { adding = false; render(); } });
$('#torch').addEventListener('click', () => { if (!cam.track) return; cam.torch = !cam.torch; cam.track.applyConstraints({advanced: [{torch: cam.torch}]}).catch(() => toast('Light not available')); });
document.addEventListener('visibilitychange', () => { if (document.hidden && cam.stream) stopCam(); });

// ---------------- list interactions ----------------
function syncChips() { document.querySelectorAll('#chips button').forEach(b => b.setAttribute('aria-pressed', b.dataset.f === filter)); }
$('#chips').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; filter = b.dataset.f; syncChips(); render(); });
$('#lines').addEventListener('click', e => {
  const li = e.target.closest('li.ln'); if (!li || li.dataset.i == null) return;
  const i = Number(li.dataset.i), o = order(), l = o.lines[i], a = e.target.closest('button')?.dataset.a;
  if (e.target.closest('.ed') && !a) return;
  if (a === 'mark') {
    const q = $('#edq').value, ql = $('#edl').value;
    if (ql !== '') l.qty = Number(ql);
    l.rq = q === '' ? (l.qty ?? '') : Number(q); l.at = l.at || Date.now(); l.how = l.how || 'by hand'; l.qc = q !== '';
    openLine = null; save(o); render(); return;
  }
  if (a === 'reset') { l.rq = null; l.at = null; l.how = ''; openLine = null; save(o); render(); seen.clear(); return; }
  if (a === 'rm') { o.lines.splice(i, 1); openLine = null; save(o); render(); toast(`Removed ${l.dk || l.mfg}`, () => { o.lines.splice(i, 0, l); save(o); render(); }); return; }
  openLine = openLine === i ? null : i; render();
});

// ---------------- orders ----------------
$('#ordSel').addEventListener('change', e => { cur = e.target.value; openLine = null; adding = false; $('#res').hidden = true; stopCam(); save(); render(); });
$('#newOrd').addEventListener('click', () => { stopCam(); cur = null; adding = false; $('#res').hidden = true; $('#lmsg').textContent = ''; render(); });
let armed = null;
$('#del').addEventListener('click', () => {
  const o = order(); if (!o) return;
  if (!armed) { $('#del').textContent = 'Sure?'; armed = setTimeout(() => { armed = null; $('#del').textContent = 'Delete'; }, 4000); return; }
  clearTimeout(armed); armed = null; $('#del').textContent = 'Delete';
  stopCam(); orders = orders.filter(x => x !== o); cur = orders.length ? orders[orders.length - 1].id : null; save(); render();
  toast(`Deleted ${o.name}`, () => { orders.push(o); cur = o.id; save(o); render(); });
});

// ---------------- export ----------------
function report() {
  const o = order(), S = {ok: 'Received', warn: 'Qty mismatch', pending: 'MISSING'};
  const A = [['Line', 'Digi-Key P/N', 'Mfr P/N', 'Manufacturer', 'Description', 'Qty on list', 'Qty received', 'Status', 'Checked at', 'How'],
    ...o.lines.map((l, i) => [l.line ?? i + 1, l.dk, l.mfg, l.mfr, l.desc, l.qty ?? '', l.rq ?? '', S[stat(l)] + (l.rq != null && l.qc === false && stat(l) === 'ok' ? ' (qty not counted)' : ''), l.at ? new Date(l.at) : '', l.how])];
  const B = [['Code read', 'Qty', 'Scanned at', 'How'], ...o.extras.map(x => [x.v, x.qty ?? '', new Date(x.at), x.how])];
  return {A, B, o, base: (o.name + ' receiving ' + today()).replace(/[^\p{L}\p{N} ._-]/gu, '').trim()};
}
$('#xl').addEventListener('click', () => {
  if (!window.XLSX) { toast('Excel library still loading — try again'); return; }
  const {A, B, o, base} = report(), wb = XLSX.utils.book_new();
  const done = o.lines.filter(l => l.rq != null).length, bad = o.lines.filter(l => stat(l) === 'warn').length;
  const sum = XLSX.utils.aoa_to_sheet([['Order', o.name], ['Report date', new Date()], ['Lines on list', o.lines.length], ['Received', done], ['Missing', o.lines.length - done], ['Qty mismatches', bad], ['Not on list', o.extras.length]], {cellDates: true});
  sum['!cols'] = [{wch: 16}, {wch: 30}];
  const ws = XLSX.utils.aoa_to_sheet(A, {cellDates: true});
  ws['!cols'] = [{wch: 5}, {wch: 22}, {wch: 22}, {wch: 16}, {wch: 34}, {wch: 10}, {wch: 12}, {wch: 16}, {wch: 17}, {wch: 10}];
  XLSX.utils.book_append_sheet(wb, sum, 'Summary'); XLSX.utils.book_append_sheet(wb, ws, 'Lines');
  if (o.extras.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(B, {cellDates: true}), 'Not on list');
  XLSX.writeFile(wb, base + '.xlsx');
});
$('#csv').addEventListener('click', () => {
  const {A, base} = report();
  const txt = '﻿' + A.map(r => r.map(c => { const s = c instanceof Date ? fmtT(c) : String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], {type: 'text/csv'})); a.download = base + '.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

// ---------------- toast ----------------
let undoFn = null, tt = null;
function toast(m, undo) {
  $('#tmsg').textContent = m; $('#tbtn').hidden = !undo; undoFn = undo || null;
  $('#toast').style.display = 'flex'; clearTimeout(tt); tt = setTimeout(() => { $('#toast').style.display = 'none'; }, 5000);
}
$('#tbtn').addEventListener('click', () => { if (undoFn) undoFn(); $('#toast').style.display = 'none'; });

if (!order() && orders.length) cur = orders[orders.length - 1].id;
render();
zxInit();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
