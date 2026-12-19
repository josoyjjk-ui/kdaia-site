/* ============================================================
   디지털자산 투자자 협회 — 회원가입 신청 페이지
   정적 사이트 / 빌드 도구 없음
   ============================================================ */
'use strict';

/* ── 공통 설정 (배포 시 플레이스홀더 치환) ─────────────────── */
const CONFIG = {
  SUPABASE_URL: 'https://jcuuvazpexyinjjruplc.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_mRNYq6Yq9UaYT3bydRhG1w_6wswYTd4',
  ORG_NAME: '디지털자산 투자자 협회',
  BUCKET: 'dai-applications',
  TEMPLATE_URL: 'form-template.pdf',
  FONT_REGULAR_URL: 'fonts/NanumGothic-Regular.ttf',
  FONT_BOLD_URL: 'fonts/NanumGothic-Bold.ttf'
};

/* ── PDF 레이아웃 (좌표는 모두 '페이지 위에서부터' pt) ─────── */
const LAYOUT = {
  PAGE_WIDTH: 612,
  PAGE_HEIGHT: 792,

  VALUE_X: 178,                 // 값 칸 x 시작
  VALUE_RIGHT: 552.6,           // 값 열 오른쪽 끝
  NAME_SIZE: 10,
  ADDRESS_MIN_SIZE: 7,

  ROWS: {
    name:    { top: 141.0, bottom: 161.2 },
    birth:   { top: 161.2, bottom: 200.9 },
    address: { top: 200.9, bottom: 220.9 },
    phone:   { top: 220.9, bottom: 241.1 },
    email:   { top: 241.1, bottom: 261.3 },
    date:    { top: 281.3, bottom: 301.5 }
  },

  DATE_MASK: { x1: 175, x2: 400, inset: 1 },

  SIGN_1: { x1: 90.5, x2: 138.0, underlineTop: 399.5, stampX1: 144.0, stampX2: 191.0, stampTop: 390.5, stampBottom: 401.0 },
  SIGN_2: { x1: 81.0, x2: 128.0, underlineTop: 666.0, stampX1: 137.0, stampX2: 184.0, stampTop: 657.0, stampBottom: 667.5 },
  SIGNATURE_HEIGHT: 24,
  SIGNATURE_GAP: 2,             // 밑줄에서 서명 바닥까지
  SIGN_NAME_GAP: 2.5,           // 밑줄에서 성명 baseline까지

  PRIVACY_CHECK: { x1: 57.5, x2: 66, top: 635, bottom: 644 },

  FOOTER_TOP: 760,
  FOOTER_SIZE: 7,

  COLORS: {
    text: [0.07, 0.09, 0.11],
    navy: [30 / 255, 58 / 255, 95 / 255],
    gray: [0.42, 0.45, 0.48],
    white: [1, 1, 1]
  }
};

/* ── 작은 도우미들 ─────────────────────────────────────────── */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const FIELD_MAP = {
  name: { input: '#name', error: 'err-name' },
  birth: { input: '#birth', error: 'err-birth' },
  address: { input: '#address', error: 'err-address' },
  phone: { input: '#phone', error: 'err-phone' },
  email: { input: '#email', error: 'err-email' },
  terms: { input: '#agree-terms', error: 'err-terms' },
  privacy: { input: null, error: 'err-privacy' },
  signature: { input: '#sig-canvas', error: 'err-signature' }
};

const FIELD_LABELS = {
  name: '성명',
  birth: '생년월일',
  address: '주소',
  phone: '연락처',
  email: '이메일',
  terms: '회칙 동의',
  privacy: '개인정보 동의',
  signature: '전자서명'
};

const state = {
  submitting: false,
  privacyDisagree: false,
  triedSubmit: false,
  pdfUrl: null,
  data: null
};

function fieldTarget(key) {
  if (key === 'privacy') return document.querySelector('#privacy-agree');
  if (key === 'signature') return document.querySelector('#sig-pad');
  return FIELD_MAP[key]?.input ? document.querySelector(FIELD_MAP[key].input) : null;
}

function setFieldError(key, message) {
  const map = FIELD_MAP[key];
  if (!map) return;
  const errEl = document.getElementById(map.error);
  if (errEl) {
    errEl.textContent = message || '';
    errEl.classList.toggle('show', Boolean(message));
  }
  if (key === 'privacy') {
    document.querySelector('.radio-row')?.classList.toggle('invalid', Boolean(message));
  }
  if (map.input) {
    const input = document.querySelector(map.input);
    if (input) {
      if (message) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
  }
}

function clearAllErrors() {
  Object.keys(FIELD_MAP).forEach((key) => setFieldError(key, ''));
}

function setStatus(kind, message) {
  const el = $('#submit-status');
  if (!el) return;
  el.className = 'submit-status' + (message ? ' show ' + kind : '');
  el.textContent = message || '';
}

function showErrorSummary(errors) {
  const el = $('#error-summary');
  if (!el) return;
  el.textContent = '';
  if (!errors || !errors.length) {
    el.className = 'submit-status';
    return;
  }
  el.className = 'submit-status show error';

  const title = document.createElement('div');
  title.textContent = `아래 항목을 확인해 주세요 (${errors.length}건)`;
  el.appendChild(title);

  const list = document.createElement('ul');
  errors.forEach(([key, message]) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'err-jump';
    btn.textContent = `${FIELD_LABELS[key] || key} — ${message}`;
    btn.addEventListener('click', () => {
      const target = fieldTarget(key);
      if (!target) return;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (target.focus && target.tagName !== 'CANVAS') {
        try { target.focus({ preventScroll: true }); } catch (_) { /* noop */ }
      }
    });
    li.appendChild(btn);
    list.appendChild(li);
  });
  el.appendChild(list);
}

function syncSubmitEnabled() {
  const btn = $('#submit-btn');
  if (!btn) return;
  btn.disabled = state.submitting || state.privacyDisagree;
  btn.textContent = state.submitting ? '제출 중…' : '가입 신청서 제출';
}

function setSubmitting(value) {
  state.submitting = value;
  syncSubmitEnabled();
  $('#apply-form')?.setAttribute('aria-busy', value ? 'true' : 'false');
}

function kstParts(date) {
  const parts = {};
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  fmt.formatToParts(date).forEach((p) => {
    if (p.type !== 'literal') parts[p.type] = p.value;
  });
  if (parts.hour === '24') parts.hour = '00';
  return parts;
}

function kstDateString(date) {
  const p = kstParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}

function kstStamp(date) {
  const p = kstParts(date);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

function koreanDate(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''));
  if (!m) return String(isoDate || '');
  return `${Number(m[1])}년 ${Number(m[2])}월 ${Number(m[3])}일`;
}

function koreanToday(date = new Date()) {
  const p = kstParts(date);
  return `${Number(p.year)}년 ${Number(p.month)}월 ${Number(p.day)}일`;
}

function safeFilename(name) {
  return String(name || '신청인').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').slice(0, 40) || '신청인';
}

function isConfigReady() {
  return Boolean(
    CONFIG.SUPABASE_URL &&
    CONFIG.SUPABASE_ANON_KEY &&
    !CONFIG.SUPABASE_URL.startsWith('__') &&
    !CONFIG.SUPABASE_ANON_KEY.startsWith('__') &&
    /^https?:\/\//i.test(CONFIG.SUPABASE_URL)
  );
}

/* ── 전자서명 패드 ─────────────────────────────────────────── */
const SignaturePad = (() => {
  let canvas = null;
  let ctx = null;
  let pad = null;
  let dpr = 1;
  let cssW = 0;
  let cssH = 0;
  let strokes = [];        // [{ points: [{x:0..1, y:0..1}] }]
  let current = null;
  let drawing = false;
  let onChange = () => {};
  let resizeObserver = null;

  function init(options = {}) {
    canvas = $('#sig-canvas');
    pad = $('#sig-pad');
    if (!canvas || !pad) return;
    ctx = canvas.getContext('2d');
    onChange = options.onChange || (() => {});

    resize();
    if ('ResizeObserver' in window) {
      resizeObserver = new ResizeObserver(() => {
        const rect = canvas.getBoundingClientRect();
        if (Math.abs(rect.width - cssW) > 1 || Math.abs(rect.height - cssH) > 1) {
          resize();
        }
      });
      resizeObserver.observe(canvas);
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', (e) => {
      if (drawing && e.pointerType === 'mouse' && !(e.buttons & 1)) onPointerUp(e);
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function resize() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    cssW = Math.max(1, rect.width);
    cssH = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111111';
    ctx.fillStyle = '#111111';
    redraw();
  }

  function drawStroke(stroke) {
    const pts = stroke.points;
    if (!pts.length) return;
    if (pts.length === 1) {
      const p = pts[0];
      ctx.beginPath();
      ctx.arc(p.x * cssW, p.y * cssH, 1.3, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0].x * cssW, pts[0].y * cssH);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const p = pts[i];
      const next = pts[i + 1];
      const mx = ((p.x + next.x) / 2) * cssW;
      const my = ((p.y + next.y) / 2) * cssH;
      ctx.quadraticCurveTo(p.x * cssW, p.y * cssH, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x * cssW, last.y * cssH);
    ctx.stroke();
  }

  function redraw() {
    if (!ctx) return;
    ctx.clearRect(0, 0, cssW, cssH);
    strokes.forEach(drawStroke);
    if (current) drawStroke(current);
    updatePlaceholder();
  }

  function updatePlaceholder() {
    if (!pad) return;
    pad.classList.toggle('has-ink', !isEmpty());
  }

  function pointFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / Math.max(1, rect.width);
    const y = (event.clientY - rect.top) / Math.max(1, rect.height);
    return {
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y))
    };
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(event.pointerId); } catch (_) { /* noop */ }
    }
    drawing = true;
    current = { points: [pointFromEvent(event)] };
    strokes.push(current);
    redraw();
    onChange();
  }

  function onPointerMove(event) {
    if (!drawing || !current) return;
    event.preventDefault();
    const p = pointFromEvent(event);
    const prev = current.points[current.points.length - 1];
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    if (dx * dx + dy * dy < 0.000004) return;
    current.points.push(p);
    redraw();
  }

  function onPointerUp(event) {
    if (!drawing) return;
    drawing = false;
    current = null;
    redraw();
    onChange();
    if (event && canvas.hasPointerCapture && canvas.hasPointerCapture(event.pointerId)) {
      try { canvas.releasePointerCapture(event.pointerId); } catch (_) { /* noop */ }
    }
  }

  function clear() {
    strokes = [];
    current = null;
    drawing = false;
    redraw();
    onChange();
  }

  function isEmpty() {
    return strokes.length === 0;
  }

  /* 잉크 영역만 잘라 투명 PNG 바이트로 반환 */
  function toPngBytes() {
    return new Promise((resolve, reject) => {
      if (!canvas || !ctx) return resolve(null);
      const w = canvas.width;
      const h = canvas.height;
      if (!w || !h) return resolve(null);

      let imageData;
      try {
        imageData = ctx.getImageData(0, 0, w, h);
      } catch (err) {
        return reject(err);
      }

      const data = imageData.data;
      let minX = w;
      let minY = h;
      let maxX = -1;
      let maxY = -1;

      for (let y = 0; y < h; y += 1) {
        const row = y * w * 4;
        for (let x = 0; x < w; x += 1) {
          if (data[row + x * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      if (maxX < 0 || maxY < 0) return resolve(null);

      const padding = Math.round(6 * dpr);
      minX = Math.max(0, minX - padding);
      minY = Math.max(0, minY - padding);
      maxX = Math.min(w - 1, maxX + padding);
      maxY = Math.min(h - 1, maxY + padding);

      const cropW = maxX - minX + 1;
      const cropH = maxY - minY + 1;

      const out = document.createElement('canvas');
      out.width = cropW;
      out.height = cropH;
      const octx = out.getContext('2d');
      octx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

      out.toBlob((blob) => {
        if (!blob) return resolve(null);
        blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf))).catch(reject);
      }, 'image/png');
    });
  }

  return { init, clear, isEmpty, toPngBytes };
})();

/* ── PDF 생성 ─────────────────────────────────────────────── */
async function fetchBytes(url) {
  const res = await fetch(url, { cache: 'force-cache' });
  if (!res.ok) throw new Error(`리소스를 불러오지 못했습니다: ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

function textBaseline(font, size, centerY) {
  const ascent = Number(font.ascent);
  const descent = Number(font.descent);
  let shift;
  if (Number.isFinite(ascent) && Number.isFinite(descent) && (ascent || descent)) {
    shift = ((ascent + descent) / 2000) * size;
  } else {
    shift = size * 0.35;
  }
  return centerY - shift;
}

function fitFontSize(font, text, preferred, maxWidth, minSize) {
  let size = preferred;
  while (size > minSize && font.widthOfTextAtSize(text, size) > maxWidth) {
    size -= 0.25;
  }
  return Math.max(minSize, size);
}

function splitTwoLines(font, text, size, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    let best = null;
    for (let i = 1; i < words.length; i += 1) {
      const a = words.slice(0, i).join(' ');
      const b = words.slice(i).join(' ');
      const wa = font.widthOfTextAtSize(a, size);
      const wb = font.widthOfTextAtSize(b, size);
      if (wa <= maxWidth && wb <= maxWidth) {
        const diff = Math.abs(wa - wb);
        if (!best || diff < best.diff) best = { a, b, diff };
      }
    }
    if (best) return [best.a, best.b];
  }

  let cut = text.length;
  while (cut > 1 && font.widthOfTextAtSize(text.slice(0, cut), size) > maxWidth) cut -= 1;
  return [text.slice(0, cut), text.slice(cut)];
}

function drawValue(page, font, text, row, options = {}) {
  const size = options.size || LAYOUT.NAME_SIZE;
  const minSize = options.minSize || size;
  const maxWidth = LAYOUT.VALUE_RIGHT - LAYOUT.VALUE_X;
  const centerY = LAYOUT.PAGE_HEIGHT - (row.top + row.bottom) / 2;
  const value = String(text == null ? '' : text);
  const color = options.color || window.PDFLib.rgb(...LAYOUT.COLORS.text);

  const fitted = fitFontSize(font, value, size, maxWidth, minSize);
  if (font.widthOfTextAtSize(value, fitted) <= maxWidth) {
    page.drawText(value, {
      x: LAYOUT.VALUE_X,
      y: textBaseline(font, fitted, centerY),
      size: fitted,
      font,
      color
    });
    return;
  }

  const lines = splitTwoLines(font, value, minSize, maxWidth);
  const lineHeight = minSize * 1.15;
  const total = lineHeight * lines.length;
  lines.forEach((line, index) => {
    let content = line;
    if (font.widthOfTextAtSize(content, minSize) > maxWidth) {
      while (content.length > 1 && font.widthOfTextAtSize(content + '…', minSize) > maxWidth) {
        content = content.slice(0, -1);
      }
      content += '…';
    }
    const lineCenter = centerY + total / 2 - lineHeight * (index + 0.5);
    page.drawText(content, {
      x: LAYOUT.VALUE_X,
      y: textBaseline(font, minSize, lineCenter),
      size: minSize,
      font,
      color
    });
  });
}

async function drawSignatureBlock(pdfDoc, page, font, block, name, pngBytes) {
  const underlineY = LAYOUT.PAGE_HEIGHT - block.underlineTop;
  const centerX = (block.x1 + block.x2) / 2;

  const nameWidth = font.widthOfTextAtSize(name, LAYOUT.NAME_SIZE);
  page.drawText(name, {
    x: centerX - nameWidth / 2,
    y: underlineY + LAYOUT.SIGN_NAME_GAP,
    size: LAYOUT.NAME_SIZE,
    font,
    color: window.PDFLib.rgb(...LAYOUT.COLORS.text)
  });

  if (!pngBytes) return;
  /* 서명 이미지는 "(서명/날인)" 표기 위에 도장처럼 겹쳐 찍는다 */
  const image = await pdfDoc.embedPng(pngBytes);
  const ratio = image.width / image.height;
  const maxW = (block.stampX2 - block.stampX1) + 16;
  let height = LAYOUT.SIGNATURE_HEIGHT;
  let width = height * ratio;
  if (width > maxW) { width = maxW; height = width / ratio; }
  const cx = (block.stampX1 + block.stampX2) / 2;
  const cy = LAYOUT.PAGE_HEIGHT - (block.stampTop + block.stampBottom) / 2;
  page.drawImage(image, { x: cx - width / 2, y: cy - height / 2, width, height });
}

function drawPrivacyCheck(page) {
  const { x1, x2, top, bottom } = LAYOUT.PRIVACY_CHECK;
  const y = (topPt) => LAYOUT.PAGE_HEIGHT - topPt;
  const color = window.PDFLib.rgb(...LAYOUT.COLORS.navy);
  const height = bottom - top;
  const width = x2 - x1;

  const start = { x: x1 + width * 0.14, y: y(top + height * 0.53) };
  const elbow = { x: x1 + width * 0.43, y: y(top + height * 0.88) };
  const end = { x: x1 + width * 0.90, y: y(top + height * 0.15) };

  page.drawLine({ start, end: elbow, thickness: 1.5, color });
  page.drawLine({ start: elbow, end, thickness: 1.5, color });
}

async function buildPdf({ id, name, birth, address, phone, email, signaturePng, signedAt }) {
  if (!window.PDFLib || !window.fontkit) {
    throw new Error('PDF 라이브러리를 불러오지 못했습니다. 네트워크를 확인해 주세요.');
  }

  const [templateBytes, fontBytes] = await Promise.all([
    fetchBytes(CONFIG.TEMPLATE_URL),
    fetchBytes(CONFIG.FONT_REGULAR_URL)
  ]);

  const { PDFDocument, rgb } = window.PDFLib;
  const pdfDoc = await PDFDocument.load(templateBytes, { ignoreEncryption: true });
  pdfDoc.registerFontkit(window.fontkit);

  const font = await pdfDoc.embedFont(fontBytes, { subset: false });
  const page = pdfDoc.getPage(0);

  const color = rgb(...LAYOUT.COLORS.text);
  const rows = LAYOUT.ROWS;

  drawValue(page, font, name, rows.name, { size: LAYOUT.NAME_SIZE, color });
  drawValue(page, font, koreanDate(birth), rows.birth, { size: LAYOUT.NAME_SIZE, color });
  drawValue(page, font, address, rows.address, {
    size: LAYOUT.NAME_SIZE,
    minSize: LAYOUT.ADDRESS_MIN_SIZE,
    color
  });
  drawValue(page, font, phone, rows.phone, { size: LAYOUT.NAME_SIZE, color });
  drawValue(page, font, email, rows.email, { size: LAYOUT.NAME_SIZE, color });

  /* 신청일: 템플릿에 인쇄된 날짜를 흰 사각형으로 가린 뒤 제출일(KST) 기입 */
  const dateRow = rows.date;
  const mask = LAYOUT.DATE_MASK;
  page.drawRectangle({
    x: mask.x1,
    y: LAYOUT.PAGE_HEIGHT - (dateRow.bottom - mask.inset),
    width: mask.x2 - mask.x1,
    height: (dateRow.bottom - dateRow.top) - mask.inset * 2,
    color: rgb(...LAYOUT.COLORS.white)
  });
  drawValue(page, font, koreanToday(signedAt), dateRow, { size: LAYOUT.NAME_SIZE, color });

  await drawSignatureBlock(pdfDoc, page, font, LAYOUT.SIGN_1, name, signaturePng);
  drawPrivacyCheck(page);
  await drawSignatureBlock(pdfDoc, page, font, LAYOUT.SIGN_2, name, signaturePng);

  /* 하단 전자서명 기록 */
  page.drawText(
    `전자서명 제출 · ${kstStamp(signedAt)} KST · 문서ID ${id}`,
    {
      x: 40,
      y: LAYOUT.PAGE_HEIGHT - LAYOUT.FOOTER_TOP,
      size: LAYOUT.FOOTER_SIZE,
      font,
      color: rgb(...LAYOUT.COLORS.gray)
    }
  );

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return new Blob([bytes], { type: 'application/pdf' });
}

/* ── SHA-256 ──────────────────────────────────────────────── */
async function sha256Hex(bytes) {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error('이 브라우저에서는 보안 해시를 사용할 수 없습니다.');
  }
  const digest = await window.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/* ── Supabase ─────────────────────────────────────────────── */
let supabaseClient = null;

function getSupabase() {
  if (supabaseClient) return supabaseClient;
  if (!isConfigReady()) {
    throw new Error('CONFIG_NOT_READY');
  }
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    throw new Error('SUPABASE_LIB_MISSING');
  }
  supabaseClient = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
  return supabaseClient;
}

/* ── 입력 검증 ────────────────────────────────────────────── */
function readForm() {
  return {
    name: ($('#name')?.value || '').trim(),
    birth: ($('#birth')?.value || '').trim(),
    address: ($('#address')?.value || '').trim(),
    phone: ($('#phone')?.value || '').trim(),
    email: ($('#email')?.value || '').trim(),
    terms: Boolean($('#agree-terms')?.checked),
    privacy: document.querySelector('input[name="privacy"]:checked')?.value || '',
    signatureEmpty: SignaturePad.isEmpty()
  };
}

function validate(data, options = {}) {
  const silent = Boolean(options.silent);
  clearAllErrors();
  const errors = [];

  if (!data.name) errors.push(['name', '성명을 입력해 주세요.']);
  else if (data.name.length > 50) errors.push(['name', '성명은 50자 이내로 입력해 주세요.']);

  if (!data.birth) {
    errors.push(['birth', '생년월일을 선택해 주세요.']);
  } else {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data.birth);
    const parsed = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
    if (!m || !parsed || Number.isNaN(parsed.getTime())) {
      errors.push(['birth', '생년월일을 올바르게 입력해 주세요.']);
    } else if (Number(m[1]) < 1900) {
      errors.push(['birth', '생년월일을 올바르게 입력해 주세요.']);
    } else if (data.birth > kstDateString(new Date())) {
      errors.push(['birth', '생년월일은 오늘 이후일 수 없습니다.']);
    }
  }

  if (!data.address) errors.push(['address', '주소를 입력해 주세요.']);
  else if (data.address.length > 200) errors.push(['address', '주소는 200자 이내로 입력해 주세요.']);

  if (!data.phone) errors.push(['phone', '연락처를 입력해 주세요.']);
  else if (!/^010-\d{4}-\d{4}$/.test(data.phone)) {
    errors.push(['phone', '연락처를 010-0000-0000 형식으로 입력해 주세요.']);
  }

  if (!data.email) errors.push(['email', '이메일을 입력해 주세요.']);
  else if (data.email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email)) {
    errors.push(['email', '이메일 주소를 올바르게 입력해 주세요.']);
  }

  if (!data.terms) errors.push(['terms', '회칙에 동의해 주세요.']);

  if (!data.privacy) errors.push(['privacy', '개인정보 수집·이용 동의를 선택해 주세요.']);
  else if (data.privacy !== 'agree') {
    errors.push(['privacy', '개인정보 수집·이용에 동의하지 않으면 가입 신청을 할 수 없습니다.']);
  }

  if (data.signatureEmpty) errors.push(['signature', '서명을 입력해 주세요.']);

  errors.forEach(([key, message]) => setFieldError(key, message));
  showErrorSummary(errors);

  if (errors.length && !silent) {
    const target = fieldTarget(errors[0][0]);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (target.focus && target.tagName !== 'CANVAS') {
        try { target.focus({ preventScroll: true }); } catch (_) { /* noop */ }
      }
    }
  }

  return errors.length === 0;
}

function revalidateIfNeeded() {
  if (state.submitting) return;
  if (!state.triedSubmit) return;
  validate(readForm(), { silent: true });
}

/* ── 제출 ─────────────────────────────────────────────────── */
async function handleSubmit(event) {
  event.preventDefault();
  if (state.submitting) return;

  setStatus('', '');
  state.triedSubmit = true;
  const data = readForm();
  if (!validate(data)) return;

  if (!isConfigReady()) {
    setStatus('error', '서버 설정이 아직 완료되지 않았습니다. 운영진에게 문의해 주세요.');
    return;
  }

  setSubmitting(true);
  const signedAt = new Date();
  let id = '';

  try {
    id = (window.crypto && window.crypto.randomUUID)
      ? window.crypto.randomUUID()
      : fallbackUuid();

    setStatus('info', '전자서명을 포함한 가입신청서를 만들고 있습니다…');
    const signaturePng = await SignaturePad.toPngBytes();
    if (!signaturePng) {
      setFieldError('signature', '서명을 입력해 주세요.');
      setStatus('error', '서명을 확인한 뒤 다시 제출해 주세요.');
      return;
    }

    const pdfBlob = await buildPdf({
      id,
      name: data.name,
      birth: data.birth,
      address: data.address,
      phone: data.phone,
      email: data.email,
      signaturePng,
      signedAt
    });

    const pdfBytes = new Uint8Array(await pdfBlob.arrayBuffer());
    const pdfSha256 = await sha256Hex(pdfBytes);

    setStatus('info', '신청서를 안전하게 전송하고 있습니다…');
    const supabase = getSupabase();
    const pdfPath = `${id}.pdf`;

    const { error: uploadError } = await supabase.storage
      .from(CONFIG.BUCKET)
      .upload(pdfPath, pdfBlob, {
        contentType: 'application/pdf',
        upsert: false,
        cacheControl: '3600'
      });

    if (uploadError) throw uploadError;

    const { error: insertError } = await supabase.from('dai_members').insert({
      id,
      name: data.name,
      birth: data.birth,
      address: data.address,
      phone: data.phone,
      email: data.email,
      agreed_terms: true,
      agreed_privacy: true,
      signed_at: signedAt.toISOString(),
      pdf_path: pdfPath,
      pdf_sha256: pdfSha256,
      user_agent: (navigator.userAgent || '').slice(0, 500),
      status: 'applied'
    });

    if (insertError) {
      if (insertError.code === '23505' || /duplicate|unique/i.test(insertError.message || '')) {
        const dup = new Error('DUPLICATE_PHONE');
        dup.isDuplicate = true;
        throw dup;
      }
      throw insertError;
    }

    state.data = { ...data, id };
    showSuccess(id, pdfBlob, data.name);
  } catch (err) {
    console.error('[apply] submit failed:', err && err.message ? err.message : err);
    if (err && err.isDuplicate) setFieldError('phone', '이미 같은 연락처로 신청되어 있습니다.');
    setStatus('error', friendlyError(err));
  } finally {
    setSubmitting(false);
  }
}

function friendlyError(err) {
  const message = String((err && err.message) || err || '');
  if (err && err.isDuplicate) return '이미 같은 연락처로 신청되어 있습니다.';
  if (message === 'CONFIG_NOT_READY') {
    return '서버 설정이 아직 완료되지 않았습니다. 운영진에게 문의해 주세요.';
  }
  if (message === 'SUPABASE_LIB_MISSING') {
    return '접수 시스템을 불러오지 못했습니다. 네트워크를 확인한 뒤 다시 시도해 주세요.';
  }
  if (/fetch|network|Failed to fetch|Load failed|timeout/i.test(message)) {
    return '네트워크 오류로 접수가 되지 않았습니다. 연결을 확인한 뒤 다시 시도해 주세요.';
  }
  if (/row-level security|permission|not authorized|JWT/i.test(message)) {
    return '접수 권한을 확인하지 못했습니다. 잠시 후 다시 시도하거나 운영진에게 문의해 주세요.';
  }
  return '신청서 처리 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.';
}

function fallbackUuid() {
  if (window.crypto && window.crypto.getRandomValues) {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function showSuccess(id, pdfBlob, name) {
  const form = $('#apply-form');
  const view = $('#success-view');
  const link = $('#download-btn');
  const docId = $('#doc-id');

  if (state.pdfUrl) URL.revokeObjectURL(state.pdfUrl);
  state.pdfUrl = URL.createObjectURL(pdfBlob);

  if (link) {
    link.href = state.pdfUrl;
    link.download = `가입신청서_${safeFilename(name)}.pdf`;
  }
  if (docId) docId.textContent = `문서ID ${id}`;
  if (form) form.hidden = true;
  if (view) view.hidden = false;
  setStatus('', '');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ── 전화번호 자동 하이픈 ─────────────────────────────────── */
function formatPhone(value) {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 11);
  if (!digits) return '';
  if (digits.length < 4) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  if (digits.length <= 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
}

/* ── 초기화 ───────────────────────────────────────────────── */
function init() {
  $$('[data-org-name]').forEach((el) => { el.textContent = CONFIG.ORG_NAME; });
  document.title = `회원가입 신청 · ${CONFIG.ORG_NAME}`;

  const form = $('#apply-form');
  if (form) form.hidden = false;

  const birth = $('#birth');
  if (birth) birth.max = kstDateString(new Date());

  SignaturePad.init({
    onChange: () => {
      if ($('#sig-pad')?.classList.contains('has-ink')) setFieldError('signature', '');
      revalidateIfNeeded();
    }
  });

  const phone = $('#phone');
  if (phone) {
    phone.addEventListener('input', () => {
      const pos = phone.selectionStart;
      const before = phone.value;
      const formatted = formatPhone(before);
      phone.value = formatted;
      if (pos != null && before.length === formatted.length) {
        phone.setSelectionRange(pos, pos);
      }
    });
    phone.addEventListener('paste', () => {
      window.setTimeout(() => { phone.value = formatPhone(phone.value); }, 0);
    });
  }

  const privacyRadios = $$('input[name="privacy"]');
  privacyRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      const disagree = radio.value === 'disagree' && radio.checked;
      state.privacyDisagree = disagree;
      const notice = $('#privacy-decline-notice');
      if (notice) notice.hidden = !disagree;
      setFieldError('privacy', '');
      syncSubmitEnabled();
    });
  });

  ['name', 'birth', 'address', 'phone', 'email'].forEach((key) => {
    const input = document.querySelector(FIELD_MAP[key].input);
    if (input) input.addEventListener('input', () => setFieldError(key, ''));
  });
  $('#agree-terms')?.addEventListener('change', () => setFieldError('terms', ''));
  $('#sig-clear')?.addEventListener('click', () => SignaturePad.clear());

  form?.addEventListener('submit', handleSubmit);
  form?.addEventListener('input', revalidateIfNeeded);
  form?.addEventListener('change', revalidateIfNeeded);

  window.addEventListener('beforeunload', () => {
    if (state.pdfUrl) URL.revokeObjectURL(state.pdfUrl);
  });

  syncSubmitEnabled();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
