/* ============================================================
   디지털자산 투자자 연합회 — 관리자 페이지
   ============================================================ */
'use strict';

const CONFIG = {
  SUPABASE_URL: 'https://jcuuvazpexyinjjruplc.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_mRNYq6Yq9UaYT3bydRhG1w_6wswYTd4',
  ORG_NAME: '디지털자산 투자자 연합회',
  BUCKET: 'dai-applications'
};

const STATUS_LABEL = {
  applied: '신청',
  approved: '승인',
  rejected: '거절',
  withdrawn: '탈퇴'
};

const state = {
  client: null,
  email: '',
  rows: [],
  busy: false
};

const $ = (sel) => document.querySelector(sel);

/* ── 날짜/문자 도우미 ─────────────────────────────────────── */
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

function formatKstDateTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const p = kstParts(d);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

function formatBirth(value) {
  const s = String(value || '').slice(0, 10);
  return s.replace(/-/g, '.');
}

function compactDate(date = new Date()) {
  return kstDateString(date).replace(/-/g, '');
}

function safeFilename(name) {
  return String(name || '신청인').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').slice(0, 40) || '신청인';
}

function csvCell(value) {
  let s = String(value == null ? '' : value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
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

/* ── 메시지/화면 ─────────────────────────────────────────── */
function setMsg(elementId, kind, message) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.className = 'admin-msg' + (message ? ` show ${kind}` : '');
  el.textContent = message || '';
}

function showLoginMsg(kind, message) { setMsg('login-msg', kind, message); }
function showAdminMsg(kind, message) { setMsg('admin-msg', kind, message); }

function showOnly(viewId) {
  ['login-view', 'denied-view', 'admin-view'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.hidden = id !== viewId;
  });
}

function showLogin() {
  showOnly('login-view');
  showEmailStep();
  showLoginMsg('', '');
}

function showEmailStep() {
  $('#email-form').hidden = false;
  $('#code-form').hidden = true;
  $('#email').disabled = false;
  $('#send-code-btn').disabled = false;
  $('#send-code-btn').textContent = '로그인 코드 받기';
  $('#code').value = '';
}

function showCodeStep(email) {
  $('#email-form').hidden = true;
  $('#code-form').hidden = false;
  $('#code-email').textContent = `${email} 주소로 보낸 6자리 코드를 입력해 주세요.`;
  $('#code').value = '';
  $('#code').focus();
}

function showDenied(email) {
  showOnly('denied-view');
  const el = $('#denied-email');
  if (el) el.textContent = email || '';
}

/* ── 인증 ─────────────────────────────────────────────────── */
async function sendCode(email) {
  const { error } = await state.client.auth.signInWithOtp({
    email,
    options: {
      // 관리자 명단(dai_admins)에 있는 이메일만 실제 권한을 얻는다.
      shouldCreateUser: false
    }
  });
  if (error) throw error;
}

async function verifyCode(email, token) {
  const { data, error } = await state.client.auth.verifyOtp({
    email,
    token,
    type: 'email'
  });
  if (error) throw error;
  return data;
}

async function afterLogin(email) {
  state.email = email || '';

  let isAdmin = false;
  try {
    const { data, error } = await state.client.rpc('is_dai_admin');
    if (error) throw error;
    isAdmin = data === true;
  } catch (err) {
    console.error('[admin] admin check failed:', err && err.message ? err.message : err);
    await state.client.auth.signOut().catch(() => {});
    showLogin();
    showLoginMsg('error', '관리자 권한을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    return;
  }

  if (!isAdmin) {
    await state.client.auth.signOut().catch(() => {});
    showDenied(state.email);
    return;
  }

  showOnly('admin-view');
  try {
    await loadMembers();
  } catch (err) {
    console.error('[admin] load failed:', err && err.message ? err.message : err);
    showAdminMsg('error', '신청 목록을 불러오지 못했습니다. 새로고침을 눌러 다시 시도해 주세요.');
  }
}

async function logout() {
  if (state.client) {
    try { await state.client.auth.signOut(); } catch (_) { /* noop */ }
  }
  state.email = '';
  state.rows = [];
  showLogin();
}

/* ── 회원 데이터 ──────────────────────────────────────────── */
async function loadMembers() {
  showAdminMsg('', '');
  const { data, error } = await state.client
    .from('dai_members')
    .select('id,created_at,name,birth,phone,email,address,status,approved_at,pdf_path,signed_at')
    .order('created_at', { ascending: true })
    .limit(1000);

  if (error) throw error;

  state.rows = (data || []).map((row, index) => ({ ...row, _no: index + 1 }));
  renderAll();
}

function rosterRows() {
  return state.rows.filter((row) => row.status !== 'rejected' && row.status !== 'withdrawn');
}

function renderAll() {
  renderStats();
  renderTable();
}

function renderStats() {
  const today = kstDateString(new Date());
  const total = state.rows.length;
  const todayCount = state.rows.filter((row) => {
    const d = new Date(row.created_at);
    return !Number.isNaN(d.getTime()) && kstDateString(d) === today;
  }).length;
  const approved = state.rows.filter((row) => row.status === 'approved').length;

  $('#stat-total').textContent = String(total);
  $('#stat-today').textContent = String(todayCount);
  $('#stat-approved').textContent = String(approved);
}

function makeCell(text, className) {
  const td = document.createElement('td');
  if (className) td.className = className;
  td.textContent = text == null ? '' : String(text);
  return td;
}

function makeButton(label, className, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = className;
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  return btn;
}

function renderTable() {
  const tbody = $('#member-rows');
  if (!tbody) return;
  tbody.textContent = '';

  if (!state.rows.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 10;
    td.className = 'empty';
    td.textContent = '아직 신청이 없습니다.';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  const display = state.rows.slice().reverse();
  display.forEach((row) => {
    const tr = document.createElement('tr');

    tr.appendChild(makeCell(row._no, 'mono'));
    tr.appendChild(makeCell(formatKstDateTime(row.created_at), 'mono'));
    tr.appendChild(makeCell(row.name));
    tr.appendChild(makeCell(formatBirth(row.birth), 'mono'));
    tr.appendChild(makeCell(row.phone, 'mono'));
    tr.appendChild(makeCell(row.email));
    const addr = makeCell(row.address, 'addr');
    addr.title = row.address || '';
    tr.appendChild(addr);

    const statusTd = document.createElement('td');
    const badge = document.createElement('span');
    badge.className = `badge ${row.status || 'applied'}`;
    badge.textContent = STATUS_LABEL[row.status] || row.status || '신청';
    statusTd.appendChild(badge);
    tr.appendChild(statusTd);

    const pdfTd = document.createElement('td');
    pdfTd.appendChild(makeButton('PDF', 'btn btn-ghost btn-small', () => openPdf(row)));
    tr.appendChild(pdfTd);

    const approveTd = document.createElement('td');
    if (row.status === 'approved') {
      const done = document.createElement('span');
      done.className = 'field-hint';
      done.textContent = '승인됨';
      approveTd.appendChild(done);
    } else {
      approveTd.appendChild(makeButton('승인', 'btn btn-primary btn-small', () => approveMember(row)));
    }
    tr.appendChild(approveTd);

    tbody.appendChild(tr);
  });
}

/* ── 개별 PDF (60초 서명 URL) ─────────────────────────────── */
async function openPdf(row) {
  if (!row.pdf_path) {
    showAdminMsg('error', 'PDF 경로가 없습니다.');
    return;
  }
  const win = window.open('about:blank', '_blank');
  try {
    const { data, error } = await state.client.storage
      .from(CONFIG.BUCKET)
      .createSignedUrl(row.pdf_path, 60);
    if (error) throw error;
    if (!data || !data.signedUrl) throw new Error('signed url missing');

    if (win) {
      win.opener = null;
      win.location.replace(data.signedUrl);
    } else {
      window.location.href = data.signedUrl;
    }
  } catch (err) {
    if (win) win.close();
    console.error('[admin] signed url failed:', err && err.message ? err.message : err);
    showAdminMsg('error', 'PDF를 열지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
}

/* ── 승인 ─────────────────────────────────────────────────── */
async function approveMember(row) {
  if (!window.confirm(`${row.name} 님을 승인 처리할까요?`)) return;
  try {
    const approvedAt = new Date().toISOString();
    const { error } = await state.client
      .from('dai_members')
      .update({ status: 'approved', approved_at: approvedAt })
      .eq('id', row.id);
    if (error) throw error;

    row.status = 'approved';
    row.approved_at = approvedAt;
    renderAll();
    showAdminMsg('ok', `${row.name} 님을 승인했습니다.`);
  } catch (err) {
    console.error('[admin] approve failed:', err && err.message ? err.message : err);
    showAdminMsg('error', '승인 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.');
  }
}

/* ── CSV ──────────────────────────────────────────────────── */
function exportCsv() {
  const list = rosterRows();
  if (!list.length) {
    showAdminMsg('info', '내려받을 회원명부가 없습니다.');
    return;
  }

  const header = ['번호', '성명', '주소', '연락처', '가입일', '회원 구분(정회원)', '비고'];
  const lines = [header.join(',')];

  list.forEach((row) => {
    lines.push([
      row._no,
      row.name,
      row.address,
      row.phone,
      kstDateString(new Date(row.created_at)),
      '정회원',
      row.status === 'approved' ? '' : '승인 대기'
    ].map(csvCell).join(','));
  });

  const csv = '﻿' + lines.join('\r\n') + '\r\n';
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `회원명부_${compactDate()}.csv`);
  showAdminMsg('ok', `회원명부 ${list.length}건을 CSV로 내려받았습니다.`);
}

/* ── 인쇄용 회원명부 (A4) ─────────────────────────────────── */
function printRoster() {
  const list = rosterRows();
  if (!list.length) {
    showAdminMsg('info', '인쇄할 회원명부가 없습니다.');
    return;
  }

  const win = window.open('', '_blank');
  if (!win) {
    showAdminMsg('error', '팝업이 차단되었습니다. 브라우저에서 이 사이트의 팝업을 허용해 주세요.');
    return;
  }

  const doc = win.document;
  doc.open();
  doc.write('<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"></head><body></body></html>');
  doc.close();

  doc.title = `${CONFIG.ORG_NAME} 회원명부`;

  const style = doc.createElement('style');
  style.textContent = `
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #111; font-family: -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif; }
    h1 { margin: 0 0 4px; font-size: 18pt; text-align: center; }
    .meta { margin: 0 0 14px; text-align: center; color: #555; font-size: 9.5pt; }
    table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
    th, td { border: 1px solid #666; padding: 5px 6px; text-align: left; vertical-align: top; }
    th { background: #eef2f6; font-weight: 700; }
    td.num, td.date { white-space: nowrap; }
    td.addr { word-break: keep-all; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
  `;
  doc.head.appendChild(style);

  const h1 = doc.createElement('h1');
  h1.textContent = `${CONFIG.ORG_NAME} 회원명부`;
  doc.body.appendChild(h1);

  const meta = doc.createElement('p');
  meta.className = 'meta';
  meta.textContent = `출력일 ${kstDateString(new Date())} · 총 ${list.length}명`;
  doc.body.appendChild(meta);

  const table = doc.createElement('table');
  const thead = doc.createElement('thead');
  const headRow = doc.createElement('tr');
  ['번호', '성명', '생년월일', '연락처', '주소', '가입일'].forEach((label) => {
    const th = doc.createElement('th');
    th.textContent = label;
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = doc.createElement('tbody');
  list.forEach((row) => {
    const tr = doc.createElement('tr');
    const values = [
      [row._no, 'num'],
      [row.name, ''],
      [formatBirth(row.birth), 'date'],
      [row.phone, ''],
      [row.address, 'addr'],
      [kstDateString(new Date(row.created_at)), 'date']
    ];
    values.forEach(([value, className]) => {
      const td = doc.createElement('td');
      if (className) td.className = className;
      td.textContent = String(value == null ? '' : value);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  doc.body.appendChild(table);

  win.focus();
  window.setTimeout(() => {
    try { win.print(); } catch (_) { /* noop */ }
  }, 250);
}

/* ── PDF 전체 ZIP ─────────────────────────────────────────── */
async function downloadAllPdfs() {
  if (state.busy) return;
  const list = rosterRows();
  if (!list.length) {
    showAdminMsg('info', '내려받을 PDF가 없습니다.');
    return;
  }
  if (!window.JSZip) {
    showAdminMsg('error', 'ZIP 라이브러리를 불러오지 못했습니다. 네트워크를 확인해 주세요.');
    return;
  }

  state.busy = true;
  const btn = $('#zip-btn');
  const progress = $('#zip-progress');
  const progressText = $('#zip-progress-text');
  btn.disabled = true;
  progress.classList.add('show');

  let done = 0;
  let failed = 0;

  try {
    const zip = new window.JSZip();
    for (const row of list) {
      progressText.textContent = `PDF 준비 중… ${done}/${list.length}`;
      try {
        const { data, error } = await state.client.storage
          .from(CONFIG.BUCKET)
          .download(row.pdf_path);
        if (error) throw error;
        if (data) zip.file(`${row._no}_${safeFilename(row.name)}.pdf`, data);
        else throw new Error('empty download');
      } catch (err) {
        failed += 1;
        console.error('[admin] pdf download failed:', err && err.message ? err.message : err);
      }
      done += 1;
      progressText.textContent = `PDF 준비 중… ${done}/${list.length}`;
    }

    progressText.textContent = 'ZIP 파일을 만드는 중…';
    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    downloadBlob(blob, `가입신청서_${compactDate()}.zip`);

    if (failed) {
      showAdminMsg('info', `${list.length - failed}건을 ZIP으로 내려받았습니다. ${failed}건은 PDF를 받지 못해 제외했습니다.`);
    } else {
      showAdminMsg('ok', `${list.length}건의 PDF를 ZIP으로 내려받았습니다.`);
    }
  } catch (err) {
    console.error('[admin] zip failed:', err && err.message ? err.message : err);
    showAdminMsg('error', 'ZIP 파일을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.');
  } finally {
    state.busy = false;
    btn.disabled = false;
    progress.classList.remove('show');
    progressText.textContent = '';
  }
}

/* ── 이벤트 바인딩 ───────────────────────────────────────── */
function bindEvents() {
  $('#email-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = ($('#email').value || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      showLoginMsg('error', '이메일 주소를 올바르게 입력해 주세요.');
      $('#email').focus();
      return;
    }

    const btn = $('#send-code-btn');
    btn.disabled = true;
    btn.textContent = '전송 중…';
    showLoginMsg('', '');
    try {
      await sendCode(email);
      state.email = email;
      showCodeStep(email);
      showLoginMsg('ok', '로그인 코드를 보냈습니다. 이메일을 확인해 주세요.');
    } catch (err) {
      console.error('[admin] otp send failed:', err && err.message ? err.message : err);
      showLoginMsg('error', '로그인 코드를 보내지 못했습니다. 잠시 후 다시 시도해 주세요.');
      btn.disabled = false;
      btn.textContent = '로그인 코드 받기';
    }
  });

  $('#code-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = ($('#code').value || '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      showLoginMsg('error', '6자리 코드를 입력해 주세요.');
      $('#code').focus();
      return;
    }

    const btn = $('#verify-code-btn');
    btn.disabled = true;
    btn.textContent = '확인 중…';
    showLoginMsg('', '');
    try {
      await verifyCode(state.email, code);
      await afterLogin(state.email);
    } catch (err) {
      console.error('[admin] otp verify failed:', err && err.message ? err.message : err);
      showLoginMsg('error', '코드가 올바르지 않거나 만료되었습니다. 다시 시도해 주세요.');
    } finally {
      btn.disabled = false;
      btn.textContent = '로그인';
    }
  });

  $('#code').addEventListener('input', () => {
    const el = $('#code');
    el.value = el.value.replace(/\D/g, '').slice(0, 6);
  });

  $('#resend-btn').addEventListener('click', async () => {
    const btn = $('#resend-btn');
    btn.disabled = true;
    showLoginMsg('', '');
    try {
      await sendCode(state.email);
      showLoginMsg('ok', '로그인 코드를 다시 보냈습니다.');
    } catch (err) {
      console.error('[admin] otp resend failed:', err && err.message ? err.message : err);
      showLoginMsg('error', '코드를 다시 보내지 못했습니다. 잠시 후 시도해 주세요.');
    } finally {
      btn.disabled = false;
    }
  });

  $('#back-btn').addEventListener('click', () => {
    showEmailStep();
    showLoginMsg('', '');
    $('#email').focus();
  });

  $('#logout-btn').addEventListener('click', logout);
  $('#denied-logout').addEventListener('click', logout);
  $('#refresh-btn').addEventListener('click', async () => {
    try {
      await loadMembers();
      showAdminMsg('ok', '최신 목록을 불러왔습니다.');
    } catch (err) {
      console.error('[admin] refresh failed:', err && err.message ? err.message : err);
      showAdminMsg('error', '목록을 불러오지 못했습니다.');
    }
  });

  $('#csv-btn').addEventListener('click', exportCsv);
  $('#print-btn').addEventListener('click', printRoster);
  $('#zip-btn').addEventListener('click', downloadAllPdfs);
}

/* ── 시작 ─────────────────────────────────────────────────── */
async function boot() {
  document.querySelectorAll('[data-org-name]').forEach((el) => {
    el.textContent = CONFIG.ORG_NAME;
  });
  document.title = `관리자 · ${CONFIG.ORG_NAME}`;

  showOnly('login-view');
  bindEvents();

  if (!isConfigReady()) {
    showLoginMsg('error', '서버 설정이 아직 완료되지 않았습니다. app.js·admin.js 상단 CONFIG를 확인해 주세요.');
    $('#send-code-btn').disabled = true;
    return;
  }
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    showLoginMsg('error', '로그인 라이브러리를 불러오지 못했습니다. 네트워크를 확인해 주세요.');
    $('#send-code-btn').disabled = true;
    return;
  }

  state.client = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);

  try {
    const { data } = await state.client.auth.getSession();
    const session = data && data.session;
    if (session && session.user && session.user.email) {
      await afterLogin(session.user.email);
    } else {
      showLogin();
    }
  } catch (err) {
    console.error('[admin] session check failed:', err && err.message ? err.message : err);
    showLogin();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
