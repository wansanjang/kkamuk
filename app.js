const { createClient } = window.supabase;

const cfg = window.KKAMUK_CONFIG || {};
const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
});

const ARENAS = cfg.arenas || ['편한가', '달팩토리', '플레인에그', '개인'];
const KIND_LABEL = { mine: '내 할 일', received: '받은 요청', requested: '보낸 요청' };
const SRC_LABEL = { input: '직접 입력', voice: '음성', share: '공유', flow: 'Flow', call: '통화', claude: 'Claude', mail: '메일', notion: '노션 회의록', recording: '녹음·통화', slack: '슬랙' };

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = { items: [], groups: [], projects: [], sessions: [], view: 'today', arena: null, user: null, treeSel: null, sureOpen: false, mode: 'work', modeHow: 'auto' };

/* ---------- 모드(회사 / 개인 프로젝트) ---------- */
const WORK_ARENAS = cfg.workArenas || ['편한가'];
const MODE_LABEL = { work: '회사', side: '개인 프로젝트' };
const isWide = () => matchMedia('(min-width:1200px)').matches;
function inMode(it, mode) { if (!it.arena) return true; return mode === 'work' ? WORK_ARENAS.includes(it.arena) : !WORK_ARENAS.includes(it.arena); }
function autoMode() { const d = new Date(); const wd = d.getDay(); const h = d.getHours(); return wd >= 1 && wd <= 5 && h >= 5 && h < 19 ? 'work' : 'side'; }
function todaySessions() { const t = today(); return state.sessions.filter((s) => ymd(new Date(s.start_at)) === t); }
function openSession() { return todaySessions().find((s) => !s.end_at) || null; }
function resolveMode() {
  const open = openSession();
  if (open) return { mode: open.mode, how: 'session', session: open };
  const last = todaySessions()[0];
  if (last) return { mode: 'side', how: last.mode === 'work' ? 'after-work' : 'after-side', session: null };
  return { mode: autoMode(), how: 'auto', session: null };
}
async function startSession(mode) {
  const nowIso = new Date().toISOString();
  const open = openSession();
  if (open && open.mode === mode) return;
  if (open) await sb.from('work_sessions').update({ end_at: nowIso }).eq('id', open.id);
  const { error } = await sb.from('work_sessions').insert({ mode, start_at: nowIso });
  if (error) { toast('실패: ' + error.message); return; }
  await load(); toast(`${MODE_LABEL[mode]} 출근 — ${MODE_LABEL[mode]} 일만 보여요.`);
}

/* ---------- 테마 ---------- */
const THEME_KEY = 'kkamuk-theme';
const getTheme = () => { try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch (_) { return 'auto'; } };
function applyTheme(t) {
  try { localStorage.setItem(THEME_KEY, t); } catch (_) {}
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.toggleAttribute('data-theme', dark);
  if (dark) document.documentElement.setAttribute('data-theme', 'dark');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#17171C' : '#F2F4F6');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (getTheme() === 'auto') applyTheme('auto'); });
applyTheme(getTheme());

/* ---------- 날짜 ---------- */
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const fmtDate = (s) => { if (!s) return ''; const d = new Date(s + 'T00:00:00'); return `${d.getMonth() + 1}/${d.getDate()}`; };
const hm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function dueText(it) {
  if (!it.due) return '';
  const diff = daysBetween(today(), it.due);
  if (diff < 0) return `${-diff}일 지남`;
  if (diff === 0) return '오늘';
  if (diff === 1) return '내일';
  return fmtDate(it.due);
}

/* ---------- 불러오기 오류 표시 ---------- */
function showLoadError(msg) {
  let b = document.getElementById('load-err');
  if (!b) { b = document.createElement('div'); b.id = 'load-err'; b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:40;background:var(--signal);color:#fff;padding:10px 16px;font-size:13px'; document.body.appendChild(b); }
  b.textContent = '할 일을 불러오지 못했어요 — ' + msg + ' (1분 뒤 다시 시도합니다. 계속되면 로그아웃 후 다시 로그인해 주세요)';
}
function hideLoadError() { document.getElementById('load-err')?.remove(); }

/* ---------- 토스트·시트 ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2600);
}
function openSheet(html, onMount) {
  const s = $('#sheet'); s.innerHTML = '<span style="width:40px;height:4px;border-radius:2px;background:var(--line);align-self:center"></span>' + html; s.hidden = false; $('#sheet-bg').hidden = false;
  onMount && onMount(s);
}
function closeSheet() { $('#sheet').hidden = true; $('#sheet-bg').hidden = true; $('#sheet').innerHTML = ''; }
$('#sheet-bg').addEventListener('click', closeSheet);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSheet();
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (!typing && (e.key === 'n' || e.key === 'N') && !$('#app').hidden && $('#sheet').hidden) {
    e.preventDefault();
    const pc = $('#pc-input'); if (pc && pc.offsetParent) pc.focus(); else $('#cap-input').focus();
  }
});

/* ---------- 인증 ---------- */
async function boot() {
  if (!cfg.supabaseUrl || cfg.supabaseUrl.includes('YOUR_')) { document.body.innerHTML = '<p style="padding:24px">설정(config.js)이 아직 비어 있습니다.</p>'; return; }
  const { data } = await sb.auth.getSession();
  if (data.session) start(data.session.user); else showLogin();
  // 주의: 이 콜백 안에서 곧바로 Supabase를 호출하면 로그인 잠금 때문에 멈춘다 → 한 박자 미뤄서 실행
  sb.auth.onAuthStateChange((_e, session) => {
    setTimeout(() => {
      if (session && !state.user) start(session.user);
      if (!session) { state.user = null; showLogin(); }
    }, 0);
  });
}
const hideBoot = () => { const m = document.getElementById('boot-msg'); if (m) m.remove(); };
function showLogin() { hideBoot(); $('#login').hidden = false; $('#app').hidden = true; }
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  $('#login-msg').textContent = '로그인 중…';
  const { error } = await sb.auth.signInWithPassword({ email: f.get('email'), password: f.get('password') });
  $('#login-msg').textContent = error ? '로그인 실패: ' + error.message : '';
});
$('#signup-btn').addEventListener('click', async () => {
  const f = new FormData($('#login-form'));
  if (!f.get('email') || String(f.get('password')).length < 6) { $('#login-msg').textContent = '이메일과 6자 이상 비밀번호를 넣어 주세요.'; return; }
  const { error } = await sb.auth.signUp({ email: f.get('email'), password: f.get('password'), options: { emailRedirectTo: location.origin + location.pathname } });
  $('#login-msg').textContent = error ? '가입 실패: ' + error.message : '가입 완료. 메일함의 확인 링크를 누른 뒤 로그인하세요.';
});

async function start(user) {
  state.user = user; hideBoot();
  $('#login').hidden = true; $('#app').hidden = false;
  const v = new URLSearchParams(location.search).get('view');
  await handleShareParams();
  if (v === 'inbox') { history.replaceState(null, '', location.pathname); setView('inbox'); }
  await load();
  setInterval(load, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
}

/* ---------- 데이터 ---------- */
async function load() {
  try { await loadInner(); } catch (e) { showLoadError(e && e.message || String(e)); }
}
async function loadInner() {
  const since = addDays(today(), -14);
  const [a, g, pr, ws] = await Promise.all([
    sb.from('items').select('*').or(`status.in.(inbox,active,someday),done_at.gte.${since}`).order('created_at', { ascending: false }),
    sb.from('request_groups').select('*').order('sort'),
    sb.from('projects').select('*').order('sort'),
    sb.from('work_sessions').select('*').gte('start_at', new Date(Date.now() - 2 * 86400000).toISOString()).order('start_at', { ascending: false }),
  ]);
  if (a.error) { showLoadError(a.error.message); return; }
  hideLoadError();
  state.items = a.data || []; state.groups = g.data || []; state.projects = pr.data || []; state.sessions = ws.data || [];
  const m = resolveMode(); state.mode = m.mode; state.modeHow = m.how;
  render();
}
async function addItem(fields) {
  const { error } = await sb.from('items').insert(fields);
  if (error) { toast('저장 실패: ' + error.message); return false; }
  await load(); return true;
}
async function updateItem(id, fields) {
  const { error } = await sb.from('items').update(fields).eq('id', id);
  if (error) { toast('저장 실패: ' + error.message); return false; }
  await load(); return true;
}
const byId = (id) => state.items.find((x) => x.id === id);
const projById = (id) => state.projects.find((p) => p.id === id);
const childProjects = (pid) => state.projects.filter((p) => (p.parent_id || null) === pid);
function projLabel(id) { const p = projById(id); return p ? `${p.arena} › ${p.name}` : ''; }
function projDescIds(id) { const out = [id]; childProjects(id).forEach((c) => out.push(...projDescIds(c.id))); return out; }
function projectOptions(sel) {
  return ARENAS.map((a) => {
    const tops = state.projects.filter((p) => p.arena === a && !p.parent_id && p.status !== 'done');
    if (!tops.length) return '';
    return `<optgroup label="${esc(a)}">${tops.map((t) => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.name)}</option>${childProjects(t.id).map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>　└ ${esc(c.name)}</option>`).join('')}`).join('')}</optgroup>`;
  }).join('');
}

/* ---------- 공유로 들어온 것 ---------- */
async function handleShareParams() {
  const p = new URLSearchParams(location.search);
  const parts = [p.get('title'), p.get('text'), p.get('url')].filter(Boolean);
  if (!parts.length) return;
  history.replaceState(null, '', location.pathname);
  const raw = [...new Set(parts)].join('\n');
  if (raw.length <= 400) {
    if (await addItem({ raw, status: 'inbox', source: 'share' })) toast('수신함에 넣었어요. Claude가 곧 정리합니다.');
    return;
  }
  openShareSheet(raw);
}
function openShareSheet(raw) {
  let arena = null;
  openSheet(`<div style="display:flex;justify-content:space-between;align-items:baseline"><h3>까먹지마에 넣기</h3><span class="mono muted" style="font-size:11px">약 ${raw.length.toLocaleString()}자</span></div>
    <div class="notice"><b>긴 글이라 녹음으로 처리합니다</b>Claude가 약속·요청만 골라내고, 원문은 저장하지 않아요. 이 글 한 건에만 적용됩니다.</div>
    <label>누구와의 대화예요? (선택)<input type="text" id="sh-person" placeholder="예) 한빛유통 김 과장"></label>
    <div><p class="small muted" style="margin:0 0 6px">판 (모르면 Claude가 정해요)</p>
      <div class="chips" id="sh-arena"><button class="chip on" data-a="">자동</button>${ARENAS.map((a) => `<button class="chip" data-a="${esc(a)}">${esc(a)}</button>`).join('')}</div></div>
    <div style="display:grid;grid-template-columns:1fr 2fr;gap:8px"><button class="btn" id="sh-cancel">취소</button><button class="btn dark" id="sh-ok">넣기 — 정리는 Claude가</button></div>`, (s) => {
    $$('#sh-arena .chip', s).forEach((b) => b.addEventListener('click', () => { arena = b.dataset.a || null; $$('#sh-arena .chip', s).forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#sh-cancel', s).addEventListener('click', closeSheet);
    $('#sh-ok', s).addEventListener('click', async () => {
      const person = $('#sh-person', s).value.trim() || null;
      if (await addItem({ raw, status: 'inbox', source: 'recording', person, arena })) { closeSheet(); toast('넣었어요. 할 일만 뽑고 원문은 지울게요.'); }
    });
  });
}

/* ---------- 분류 ---------- */
function visible(it) { return state.arena ? it.arena === state.arena : inMode(it, state.mode); }
function snoozed(it) { return it.snooze_until && it.snooze_until > today(); }
const waitSince = (it) => ymdOf(it.ball_at || it.created_at);
function ymdOf(iso) { return ymd(new Date(iso)); }
function requestedState(it) {
  const t = today();
  if (it.ball === 'me') return { cls: 'me', text: '내 차례' };
  if (it.due && it.due < t) return { cls: 'red', text: dueText(it) };
  const age = daysBetween(waitSince(it), t);
  if (age >= 3) return { cls: 'amber', text: `${age}일째` };
  return { cls: 'green', text: age ? `${age}일째` : '오늘 보냄' };
}
function buckets() {
  const t = today();
  const active = state.items.filter((i) => i.status === 'active' && visible(i));
  const meLike = active.filter((i) => i.kind !== 'requested' && !snoozed(i));
  const sortDue = (a, b) => (a.due || '9999').localeCompare(b.due || '9999');
  const todayL = meLike.filter((i) => i.due && i.due <= t).sort((a, b) => (b.hard_due - a.hard_due) || sortDue(a, b));
  const laterL = meLike.filter((i) => !(i.due && i.due <= t)).sort(sortDue);
  const received = active.filter((i) => i.kind === 'received').sort(sortDue);
  const requested = active.filter((i) => i.kind === 'requested').sort(sortDue);
  const myTurn = requested.filter((i) => i.ball === 'me').sort((a, b) => (b.ball_at || '').localeCompare(a.ball_at || ''));
  const theirTurn = requested.filter((i) => i.ball !== 'me').sort((a, b) => waitSince(a).localeCompare(waitSince(b)));
  const late = requested.filter((i) => requestedState(i).cls !== 'green');
  const inbox = state.items.filter((i) => i.status === 'inbox');
  // 다른 모드에 숨겨진 것 + 숨겨도 꼭 보여야 하는 진짜 마감
  const other = state.arena ? [] : state.items.filter((i) => i.status === 'active' && !inMode(i, state.mode) && !snoozed(i));
  const hot = other.filter((i) => i.kind !== 'requested' && i.hard_due && i.due && i.due <= t);
  return { todayL, laterL, received, requested, myTurn, theirTurn, late, inbox, active, hiddenN: other.length, hot };
}
/* ---------- 오늘 3개 ---------- */
// picked_on = 고른 날, pick_slot = 순서(1~3). 날짜가 바뀌면 저절로 비워진다. 페이퍼도 이 두 칸을 읽는다.
const PICK_MAX = 3;
const isPicked = (it) => it.picked_on === today() && (it.status === 'done' || (it.status === 'active' && !snoozed(it)));
function todayPicks() { return state.items.filter(isPicked).sort((a, b) => (a.pick_slot || 9) - (b.pick_slot || 9)); }
async function togglePick(it) {
  if (isPicked(it)) { if (await updateItem(it.id, { picked_on: null, pick_slot: null })) toast('오늘 3개에서 뺐어요.'); return; }
  const picks = todayPicks();
  if (picks.length >= PICK_MAX) { toast('3개가 다 찼어요. 하나를 빼고 넣어 주세요.'); return; }
  const slot = [1, 2, 3].find((n) => !picks.some((p) => p.pick_slot === n)) || PICK_MAX;
  if (await updateItem(it.id, { picked_on: today(), pick_slot: slot })) toast(`오늘 3개에 넣었어요. (${picks.length + 1}/${PICK_MAX})`);
}
function picksHTML(picks) {
  const rows = picks.map((i) => {
    const done = i.status === 'done';
    return `<li class="row ${done ? 'picked-done' : ''}" data-id="${i.id}">
      ${done ? '<span class="check on" role="img" aria-label="끝냄"></span>' : '<button class="check" data-act="done" aria-label="완료"></button>'}
      <button class="row-body" data-act="edit"><span class="row-title">${esc(i.title || i.raw)}</span></button>
      ${done ? '' : '<button class="snz" data-act="pick">빼기</button>'}
    </li>`;
  }).join('');
  const left = PICK_MAX - picks.length;
  return rows + (left ? `<li class="empty">${picks.length ? `${left}개 더 고를 수 있어요.` : '아래 목록에서 별을 눌러 오늘 끝낼 3개를 골라 주세요.'}</li>` : '');
}
const STAR = '<svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/></svg>';
function pickBtnHTML(it) {
  if (it.status !== 'active' || (it.kind === 'requested' && it.ball !== 'me')) return '';
  const on = isPicked(it);
  return `<button class="pick ${on ? 'on' : ''}" data-act="pick" aria-pressed="${on}" aria-label="오늘 3개${on ? '에서 빼기' : '에 넣기'}">${STAR}</button>`;
}
function arenaHealth(name) {
  const t = today();
  const its = state.items.filter((i) => i.arena === name && i.status === 'active');
  if (its.some((i) => i.due && i.due < t)) return 'red';
  if (its.some((i) => i.kind === 'requested' && daysBetween(i.updated_at.slice(0, 10), t) >= 3) || its.some((i) => i.due === t)) return 'amber';
  return 'green';
}
function topPick(b) {
  const t = today();
  const picks = [
    ...b.todayL.filter((i) => i.due < t).map((i) => ({ i, why: dueText(i) })),
    ...b.todayL.filter((i) => i.hard_due && i.due === t).map((i) => ({ i, why: '진짜 마감 오늘' })),
    ...b.myTurn.map((i) => ({ i, why: `내 차례${i.ball_note ? ' · ' + i.ball_note : ''}` })),
    ...b.late.filter((i) => i.due && i.due < t).map((i) => ({ i, why: `보낸 요청 ${dueText(i)}` })),
    ...b.todayL.map((i) => ({ i, why: '오늘 마감' })),
    ...b.late.map((i) => ({ i, why: requestedState(i).text })),
  ];
  return picks[0] || null;
}

/* ---------- 그리기 ---------- */
function metaLine(it, opts = {}) {
  const m = [];
  if (opts.arrow && it.person) m.push('→ ' + esc(it.person));
  if (it.project_id && projById(it.project_id)) m.push(`<span class="path">${esc(projLabel(it.project_id))}</span>`);
  else if (it.arena) m.push(esc(it.arena));
  if (it.parent_id && byId(it.parent_id)) m.push('↳ ' + esc((byId(it.parent_id).title || '').slice(0, 18)));
  if (it.kind === 'received' && it.person && !opts.inGroup) m.push(esc(it.person) + ' 요청');
  if (it.source && it.source !== 'input' && !opts.arrow) m.push(SRC_LABEL[it.source] || it.source);
  return m.join(' · ');
}
function rowHTML(it, opts = {}) {
  const meta = [metaLine(it, opts), opts.note ? `<span class="t-me">${esc(opts.note)}</span>` : ''].filter(Boolean).join(' · ');
  const dt = it.due ? `<span class="tag ${it.due <= today() ? 'red' : ''}">${it.hard_due ? '●' : ''}${dueText(it)}</span>` : '';
  return `<li class="row" data-id="${it.id}">
    ${opts.noCheck ? '' : `<button class="check ${opts.dim ? 'dim' : ''}" data-act="done" aria-label="완료"></button>`}
    <button class="row-body" data-act="edit"><span class="row-title">${esc(it.title || it.raw)}</span>${meta ? `<span class="row-meta">${meta}</span>` : ''}</button>
    ${opts.right ?? dt}${pickBtnHTML(it)}
  </li>`;
}
const emptyLi = (t) => `<li class="empty">${t}</li>`;

function inboxCardHTML(it) {
  if (!it.ai_suggested) {
    return `<div class="icard wait" data-id="${it.id}"><span class="src">${SRC_LABEL[it.source] || ''} · ${hm(it.created_at)} · 정리 대기</span>
      <span class="raw">${esc((it.raw || '').slice(0, 300))}${(it.raw || '').length > 300 ? '…' : ''}</span>
      <div class="actions"><button class="a-drop" data-act="drop">버리기</button><button class="a-edit" data-act="edit">직접 정리</button><button class="a-ok" data-act="confirm">그대로 확정</button></div></div>`;
  }
  const pills = [];
  if (it.kind) pills.push(`<span class="pill ${it.kind === 'requested' ? 'amber' : it.kind === 'received' ? 'blue' : ''}">${KIND_LABEL[it.kind]}</span>`);
  if (it.arena) pills.push(`<span class="pill">${esc(it.arena)}</span>`);
  if (it.person) pills.push(`<span class="pill">${esc(it.person)}</span>`);
  if (it.due) pills.push(`<span class="pill ${it.hard_due ? 'red' : ''}">${it.hard_due ? '진짜 마감 ' : '마감 '}${fmtDate(it.due)}</span>`);
  const rec = (it.raw || '').startsWith('[녹음 원문 미저장]');
  return `<div class="icard" data-id="${it.id}">
    <span class="src">${SRC_LABEL[it.source] || ''} · ${hm(it.created_at)}</span>
    <span class="sugg">${esc(it.title || it.raw)}</span>
    ${it.raw && it.raw !== it.title && !rec ? `<span class="raw">“${esc(it.raw.slice(0, 200))}${it.raw.length > 200 ? '…' : ''}”</span>` : ''}
    ${pills.length ? `<span class="pills">${pills.join('')}</span>` : ''}
    ${rec ? '<span class="small muted" style="font-size:11px">녹음 원문은 저장하지 않았어요</span>' : ''}
    ${it.ai_confidence !== 'high' ? `<span class="why">왜 확인? ${esc(checkReason(it))}</span>` : ''}
    ${it.ai_note ? `<span class="muted" style="font-size:11px">${esc(it.ai_note)}</span>` : ''}
    <div class="actions"><button class="a-drop" data-act="drop">버리기</button><button class="a-edit" data-act="edit">고치기</button><button class="a-ok" data-act="confirm">확정</button></div>
  </div>`;
}
function checkReason(it) {
  if (it.ai_check) return it.ai_check;
  const n = it.ai_note || '';
  if (!it.kind) return '종류(받은/보낸/내 일)를 못 정함';
  if (/추정/.test(n)) return '추정한 부분이 있음';
  return 'AI가 확신하지 못함';
}
function sureRowHTML(it) {
  const k = it.kind ? `<span class="pill ${it.kind === 'requested' ? 'amber' : it.kind === 'received' ? 'blue' : ''}">${{ mine: '내 일', received: '받은', requested: '보낸' }[it.kind]}</span>` : '';
  const d = it.due ? `<span class="tag ${it.due <= today() ? 'red' : ''}">${it.hard_due ? '●' : ''}${fmtDate(it.due)}</span>` : '<span class="tag">—</span>';
  return `<div class="sure-row" data-id="${it.id}"><button class="row-body" data-act="edit"><span class="row-title">${esc(it.title || it.raw)}</span></button>${k}${d}</div>`;
}
function inboxHTML(inbox) {
  const ready = inbox.filter((i) => i.ai_suggested);
  const byNew = (x, y) => y.created_at.localeCompare(x.created_at);
  const sure = ready.filter((i) => i.ai_confidence === 'high').sort(byNew);
  const check = ready.filter((i) => i.ai_confidence !== 'high').sort(byNew);
  const wait = inbox.filter((i) => !i.ai_suggested).sort(byNew);
  if (!inbox.length) return '<p class="empty">수신함이 비었어요.</p>';
  let h = '';
  if (sure.length) {
    h += `<div class="sure"><div class="sure-h"><span class="ok-dot"></span><b>확실한 것 ${sure.length}개</b><span class="muted small">AI가 자신 있게 정리함</span></div>
      ${state.sureOpen ? sure.map(inboxCardHTML).join('') : `<div class="sure-list">${sure.map(sureRowHTML).join('')}</div>`}
      <div class="sure-btns"><button class="btn sm" data-action="sure-toggle">${state.sureOpen ? '접기' : '펼쳐서 보기'}</button><button class="btn primary" data-action="confirm-all">${sure.length}개 한 번에 확정</button></div></div>`;
  }
  if (check.length) h += `<p class="group-label check-h">확인 필요 ${check.length}개</p>${check.map(inboxCardHTML).join('')}`;
  if (wait.length) h += `<p class="group-label">정리 대기 ${wait.length}개 · 매시 17분에 정리</p>${wait.map(inboxCardHTML).join('')}`;
  return h;
}

function requestedHTML(b) {
  const meRows = b.myTurn.map((i) => rowHTML(i, { arrow: true, dim: true, note: i.ball_note || '상대가 답했어요', right: '<button class="pass-btn" data-act="ball-them">넘겼음</button>' })).join('');
  const themRows = b.theirTurn.map((i) => {
    const st = requestedState(i);
    const right = `<span class="tag ${st.cls}">${st.text}</span>${st.cls !== 'green' ? '<button class="nudge-btn" data-act="nudge-person">재촉</button>' : ''}<button class="snz" data-act="ball-me" title="상대가 답했으면 눌러요">답 옴</button>`;
    return rowHTML(i, { arrow: true, dim: true, right });
  }).join('');
  if (!b.requested.length) return '<p class="empty">보낸 요청이 없어요.</p>';
  return `${b.myTurn.length ? `<p class="group-label turn-me">내 차례 ${b.myTurn.length} · 상대가 답했어요</p><ul class="list">${meRows}</ul>` : ''}
    ${b.theirTurn.length ? `<p class="group-label">상대 차례 ${b.theirTurn.length} · 기다리는 중</p><ul class="list">${themRows}</ul>` : ''}`;
}

function modebarHTML(b) {
  const m = state.mode, how = state.modeHow, s = openSession();
  const sub = s ? `${hm(s.start_at)} 출근` : how === 'auto' ? '자동 · 평일 5~19시는 회사' : how === 'after-work' ? '회사 퇴근함 · 회사 일 숨김' : '오늘 닫음';
  const hidden = b.hiddenN ? `<span class="mode-hidden">${MODE_LABEL[m === 'work' ? 'side' : 'work']} 일 ${b.hiddenN}개 숨김</span>` : '';
  const hot = b.hot.length ? `<button class="hotline" data-id="${b.hot[0].id}" data-act="edit">${m === 'work' ? '개인' : '회사'} 진짜 마감 ${b.hot.length}개 · ${esc(b.hot[0].title || b.hot[0].raw)}</button>` : '';
  return `<div class="mode-row">
    <div class="mode-seg" role="group" aria-label="모드">${['work', 'side'].map((k) => `<button data-mode="${k}" class="${m === k ? 'on' : ''}">${k === 'work' ? '회사' : '개인'}</button>`).join('')}</div>
    <span class="mode-sub mono">${sub}</span>
    <button class="btn sm mode-out" data-action="checkout">${m === 'work' ? '퇴근' : '하루 닫기'}</button>
  </div>${hidden || hot ? `<div class="mode-row2">${hot}${hidden}</div>` : ''}`;
}

function syncInfo() {
  const t = today();
  return ['mail', 'notion', 'flow'].map((src) => {
    const its = state.items.filter((i) => i.source === src);
    const last = its.reduce((m, i) => (i.created_at > m ? i.created_at : m), '');
    const n = its.filter((i) => i.created_at.slice(0, 10) === t).length;
    return { src, label: SRC_LABEL[src].replace(' 회의록', ''), last, n };
  });
}

function render() {
  const b = buckets();
  const d = new Date();
  $('#today-label').textContent = `${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${WD[d.getDay()]} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  state.counts = { today: b.todayL.length, inbox: b.inbox.length, active: b.active.length };
  renderGreet();
  $('#n-today').textContent = b.todayL.length;
  $('#n-late').textContent = b.late.length;
  $('#l-late-label').textContent = b.myTurn.length ? `내 차례 ${b.myTurn.length} · 밀림 ${b.late.length - b.myTurn.length}` : '밀리는 요청';
  $('#n-inbox').textContent = b.inbox.length;
  $$('[data-count="inbox"]').forEach((el) => (el.textContent = b.inbox.length || ''));

  const arenaHTML = ARENAS.map((a) => {
    const h = arenaHealth(a);
    return `<button class="arena ${state.arena === a ? 'on' : ''}" data-arena="${esc(a)}"><span class="dot ${h}"></span>${esc(a)}${h === 'red' ? ' <span class="t-red" style="font-size:11px;margin-left:auto">주의</span>' : h === 'amber' ? ' <span class="t-amber" style="font-size:11px;margin-left:auto">확인</span>' : ''}</button>`;
  }).join('') + (state.arena ? `<button class="arena" data-arena="">전체 보기</button>` : '');
  $('#arenas').innerHTML = arenaHTML; $('#side-arenas').innerHTML = '<span class="muted" style="font-size:11px;font-weight:700">판</span>' + arenaHTML;

  const si = syncInfo();
  $('#sync').innerHTML = si.map((x) => `<span>${x.label} · ${x.last ? hm(x.last) : '아직 없음'}${x.n ? ` · 오늘 ${x.n}건` : ''}</span>`).join('');

  const pick = topPick(b);
  const f = $('#focus');
  if (pick) {
    f.className = 'focus'; f.dataset.id = pick.i.id;
    f.innerHTML = `<span class="k">지금 까먹고 있는 것 같아요</span>
      <button class="t" data-act="edit">${esc(pick.i.title || pick.i.raw)}</button>
      <span class="m">${[pick.i.kind === 'requested' && pick.i.person ? '→ ' + esc(pick.i.person) : pick.i.person ? esc(pick.i.person) + ' 요청' : '', pick.i.arena ? esc(pick.i.arena) : '', esc(pick.why)].filter(Boolean).join(' · ')}</span>
      <div class="row2">${pick.i.kind === 'requested' ? (pick.i.ball === 'me' ? '<button class="b1" data-act="ball-them">답하고 넘겼음</button>' : '<button class="b1" data-act="nudge-person">재촉 문구</button>') : '<button class="b1" data-act="done">쳐냈다</button>'}<button class="b2" data-act="tomorrow">내일 아침으로</button></div>`;
  } else {
    f.className = 'focus calm'; delete f.dataset.id;
    f.innerHTML = `<span class="k">지금은 밀린 게 없어요.</span><span class="t" style="font-size:16px">수신함 ${b.inbox.length}개 · 진행 중 ${b.active.length}개</span>`;
  }

  const picks = todayPicks();
  $('#c-picks').textContent = `${picks.filter((i) => i.status === 'done').length}/${PICK_MAX}`;
  $('#l-picks').innerHTML = picksHTML(picks);

  $('#c-today').textContent = b.todayL.length || '';
  $('#l-today').innerHTML = b.todayL.map((i) => rowHTML(i)).join('') || emptyLi('오늘 마감인 건 없어요.');
  $('#c-later').textContent = b.laterL.length || '';
  $('#l-later').innerHTML = b.laterL.map((i) => rowHTML(i, { dim: true, right: `${i.due ? `<span class="tag">${dueText(i)}</span>` : ''}<button class="snz" data-act="tomorrow">내일로 →</button>` })).join('') || emptyLi('없어요.');

  const groups = state.groups.map((g) => ({ name: g.name, items: [] }));
  const other = {};
  for (const it of b.received) {
    const gi = state.groups.findIndex((g) => (g.match_people || []).some((p) => p && it.person && it.person.includes(p)));
    if (gi >= 0) groups[gi].items.push(it);
    else { const k = it.person || (it.source === 'notion' ? '노션 회의록' : '요청자 미정'); (other[k] = other[k] || []).push(it); }
  }
  const allGroups = [...groups.filter((g) => g.items.length), ...Object.entries(other).map(([name, items]) => ({ name, items }))];
  $('#c-received').textContent = b.received.length || '';
  $('#l-received').innerHTML = allGroups.length
    ? allGroups.map((g) => `<p class="group-label">${esc(g.name)}</p><ul class="list">${g.items.map((i) => rowHTML(i, { inGroup: true })).join('')}</ul>`).join('')
    : '<p class="empty">받은 요청이 없어요.</p>';

  $('#c-requested').textContent = b.requested.length || '';
  $('#l-requested').innerHTML = requestedHTML(b);

  const ih = inboxHTML(b.inbox);
  $('#l-inbox').innerHTML = ih; $('#l-inbox-side').innerHTML = ih;
  $('#c-inbox').textContent = b.inbox.length || ''; $('#c-inbox-side').textContent = b.inbox.length || '';
  const ready = b.inbox.filter((i) => i.ai_suggested);
  const sureN = ready.filter((i) => i.ai_confidence === 'high').length;
  $('#inbox-sub').textContent = `확실 ${sureN} · 확인 필요 ${ready.length - sureN} · 정리 대기 ${b.inbox.length - ready.length} · 매시 17분 정리`;
  $('#sync-mini').textContent = '';
  $('#modebar').innerHTML = modebarHTML(b);
  $('#modebar').dataset.cur = state.mode;

  const all = state.items.filter((i) => i.status === 'active' && visible(i)).sort((a, c) => (a.due || '9999').localeCompare(c.due || '9999'));
  $('#c-all').textContent = all.length || '';
  $('#l-all').innerHTML = all.map((i) => rowHTML(i, { arrow: i.kind === 'requested' })).join('') || emptyLi('없어요.');
  $('#l-someday').innerHTML = state.items.filter((i) => i.status === 'someday').map((i) => rowHTML(i, { dim: true })).join('') || emptyLi('없어요.');
  renderTree();
  $('#l-done').innerHTML = state.items.filter((i) => i.status === 'done').sort((a, c) => (c.done_at || '').localeCompare(a.done_at || '')).slice(0, 30)
    .map((i) => rowHTML(i, { noCheck: true, right: `<span class="tag">${i.done_at ? fmtDate(i.done_at.slice(0, 10)) : ''}</span>` })).join('') || emptyLi('없어요.');
}

/* ---------- 인사말 ---------- */
function renderGreet() {
  const d = new Date(); const c = state.counts || {};
  const who = (cfg.name || '원선') + '님';
  $('#greet-date').textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일`;
  const g = {
    today: c.today ? `${who}, 오늘 쳐낼 게 <em>${c.today}개</em> 있어요` : `${who}, 오늘 급한 건 <em>없어요</em>`,
    inbox: c.inbox ? `비서가 정리한 <em>${c.inbox}건</em>,<br class="m-br"> 맞는지만 봐주세요` : '확인할 게 <em>없어요</em>',
    tree: `사업별로 굴러가는 일 <em>${c.active || 0}개</em>`,
    all: '전체 기록',
  };
  $('#greet').innerHTML = g[state.view] || '';
}

/* ---------- 화면 전환 ---------- */
function setView(v) {
  state.view = v;
  ['today', 'inbox', 'tree', 'all'].forEach((n) => ($('#view-' + n).hidden = n !== v));
  $('#focus').hidden = v !== 'today'; $('#sec-picks').hidden = v !== 'today';
  $('.headrow .summary').hidden = v !== 'today'; $('#arenas').hidden = v === 'inbox';
  renderGreet();
  $$('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  window.scrollTo(0, 0);
}

/* ---------- 클릭 ---------- */
document.addEventListener('click', async (e) => {
  const jump = e.target.closest('[data-jump]');
  if (jump) { setView('today'); document.getElementById(jump.dataset.jump)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const viewBtn = e.target.closest('[data-view]');
  if (viewBtn) { setView(viewBtn.dataset.view); return; }
  const nodeBtn = e.target.closest('[data-node]');
  if (nodeBtn) { state.treeSel = state.treeSel === nodeBtn.dataset.node ? null : nodeBtn.dataset.node; renderTree(); return; }
  const arenaBtn = e.target.closest('[data-arena]');
  if (arenaBtn) { state.arena = arenaBtn.dataset.arena || null; render(); return; }
  const modeBtn = e.target.closest('button[data-mode]');
  if (modeBtn) { state.arena = null; await startSession(modeBtn.dataset.mode); return; }
  const actionBtn = e.target.closest('[data-action]');
  if (actionBtn) {
    const a = actionBtn.dataset.action;
    if (a === 'settings') openSettings();
    if (a === 'groups') openGroups();
    if (a === 'add-project') openProject();
    if (a === 'sure-toggle') { state.sureOpen = !state.sureOpen; render(); }
    if (a === 'checkout') openCheckout();
    if (a === 'confirm-all') {
      const ids = state.items.filter((i) => i.status === 'inbox' && i.ai_suggested && i.ai_confidence === 'high').map((i) => i.id);
      if (!ids.length) return;
      const { error } = await sb.from('items').update({ status: 'active' }).in('id', ids);
      if (error) toast('실패: ' + error.message); else { toast(`${ids.length}개 확정`); load(); }
    }
    return;
  }
  const act = e.target.closest('[data-act]');
  if (!act) return;
  const host = act.closest('[data-id]'); const it = host && byId(host.dataset.id);
  if (!it) return;
  const k = act.dataset.act;
  if (k === 'done') { act.style.background = 'var(--ink)'; await updateItem(it.id, { status: 'done' }); toast('쳐냈습니다.'); }
  if (k === 'tomorrow') { await updateItem(it.id, { snooze_until: addDays(today(), 1) }); toast('내일 아침에 다시 보여 드릴게요.'); }
  if (k === 'pick') await togglePick(it);
  if (k === 'edit') openEdit(it);
  if (k === 'drop') { await updateItem(it.id, { status: 'dropped' }); toast('버렸어요.'); }
  if (k === 'confirm') {
    await updateItem(it.id, { status: 'active', title: it.title || it.raw, kind: it.kind || 'mine' }); toast('확정했어요.');
  }
  if (k === 'ball-me') { await updateItem(it.id, { ball: 'me', ball_at: new Date().toISOString(), ball_note: '직접 표시 · 답 확인하기' }); toast('내 차례로 옮겼어요.'); }
  if (k === 'ball-them') { await updateItem(it.id, { ball: 'them', ball_at: new Date().toISOString(), ball_note: null }); toast('상대 차례로 넘겼어요. 오늘부터 다시 셉니다.'); }
  if (k === 'nudge-person') shareText(it.ai_note && it.ai_note.startsWith('재촉:') ? it.ai_note.slice(3).trim()
    : `${it.person ? it.person + '님, ' : ''}지난번 부탁드린 "${it.title || it.raw}" 진행 상황 한번 공유 부탁드려요.${it.due ? ` (기한 ${fmtDate(it.due)})` : ''} 감사합니다!`, '재촉 문구');
});

/* ---------- 빠른 넣기 ---------- */
async function quickAdd(input, voiced) {
  const v = input.value.trim(); if (!v) return;
  input.value = '';
  if (await addItem({ raw: v, status: 'inbox', source: voiced ? 'voice' : 'input' })) toast('수신함에 넣었어요.');
}
let capVoiced = false;
$('#capture').addEventListener('submit', (e) => { e.preventDefault(); quickAdd($('#cap-input'), capVoiced); capVoiced = false; });
$('#cap-mic').addEventListener('click', () => listen($('#cap-mic'), (txt) => { const i = $('#cap-input'); i.value = (i.value ? i.value + ' ' : '') + txt; capVoiced = true; i.focus(); }));
$('#pc-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); quickAdd($('#pc-input'), false); } });
function listen(btn, onText) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('이 브라우저는 음성 입력을 지원하지 않아요. 키보드의 마이크를 쓰세요.'); return; }
  const r = new SR(); r.lang = 'ko-KR'; r.interimResults = false;
  btn.classList.add('on');
  r.onresult = (e) => onText([...e.results].map((x) => x[0].transcript).join(' '));
  r.onend = () => btn.classList.remove('on');
  r.onerror = () => toast('음성 인식이 안 됐어요. 다시 눌러 주세요.');
  r.start();
}

/* ---------- 보내기 ---------- */
async function shareText(text, label = '내용') {
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (_) { return; } }
  try { await navigator.clipboard.writeText(text); toast(`${label}을 복사했어요. 붙여 넣으세요.`); } catch (_) { prompt('복사해서 쓰세요', text); }
}
function aiPrompt(it, ask) {
  const ctx = [KIND_LABEL[it.kind] || '', it.person ? `${it.kind === 'requested' ? '맡은 사람' : '요청한 사람'}: ${it.person}` : '', it.arena ? `판: ${it.arena}` : '', it.due ? `마감: ${it.due}` : ''].filter(Boolean).join(' · ');
  return `할 일: ${it.title || it.raw}\n맥락: ${ctx}\n${it.raw && it.raw !== it.title && !it.raw.startsWith('[녹음') ? `원문: ${it.raw}\n` : ''}부탁: ${ask}`;
}

/* ---------- 편집 ---------- */
function openEdit(it) {
  const kind = it.kind || 'mine';
  openSheet(`<h3>${it.status === 'inbox' ? '정리하고 확정' : '고치기'}</h3>
    ${it.raw && it.raw !== it.title ? `<p class="small muted" style="margin:0;white-space:pre-wrap;max-height:120px;overflow:auto">원문: ${esc(it.raw)}</p>` : ''}
    <label>할 일 (다음 행동 한 줄)<input type="text" id="e-title" value="${esc(it.title || it.raw || '')}"></label>
    <div><p class="small muted" style="margin:0 0 6px">종류</p>
      <div class="seg" id="e-kind">${Object.entries(KIND_LABEL).map(([k, v]) => `<button data-k="${k}" class="${k === kind ? 'on' : ''}">${v}</button>`).join('')}</div></div>
    <div class="two">
      <label><span id="e-person-label">${kind === 'requested' ? '맡은 사람' : '요청한 사람'}</span><input type="text" id="e-person" value="${esc(it.person || '')}" placeholder="이름"></label>
      <label>판<select id="e-arena"><option value="">선택 안 함</option>${ARENAS.map((a) => `<option ${a === it.arena ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
    </div>
    <label>사업·프로젝트<select id="e-proj"><option value="">소속 없음</option>${projectOptions(it.project_id)}</select></label>
    <div class="two">
      <label>마감<input type="date" id="e-due" value="${it.due || ''}"></label>
      <label class="inline" style="margin-top:22px"><input type="checkbox" id="e-hard" ${it.hard_due ? 'checked' : ''}> 진짜 마감</label>
    </div>
    <div><p class="small muted" style="margin:0 0 6px">하위 할 일</p>
      <div class="sub-list" id="e-subs">${state.items.filter((c) => c.parent_id === it.id && c.status !== 'dropped').map((c) => `<div class="sub-row ${c.status === 'done' ? 'done' : ''}" data-sub="${c.id}"><input type="checkbox" ${c.status === 'done' ? 'checked' : ''} aria-label="완료"><span>${esc(c.title || c.raw)}</span></div>`).join('')}</div>
      <div class="sub-add" style="margin-top:8px"><input type="text" id="e-subnew" placeholder="잘게 쪼갠 다음 행동 넣기" style="border:1px solid var(--line);border-radius:10px;padding:10px 12px;font-size:15px;background:var(--card);color:var(--ink)"><button class="btn sm" id="e-subadd">추가</button></div></div>
    <button class="btn dark wide" id="e-save">${it.status === 'inbox' ? '확정' : '저장'}</button>
    <div class="btn-row">
      <button class="btn" id="e-done">쳐냈다</button>
      <button class="btn" id="e-send">AI로 보내기</button>
      <button class="btn" id="e-someday">언젠가</button>
      <button class="btn ghost" id="e-drop">버리기</button>
    </div>`, (s) => {
    let k = kind;
    $$('#e-kind button', s).forEach((b) => b.addEventListener('click', () => {
      k = b.dataset.k; $$('#e-kind button', s).forEach((x) => x.classList.toggle('on', x === b));
      $('#e-person-label', s).textContent = k === 'requested' ? '맡은 사람' : '요청한 사람';
    }));
    const collect = () => ({
      title: $('#e-title', s).value.trim() || it.raw, kind: k, person: $('#e-person', s).value.trim() || null,
      arena: (projById($('#e-proj', s).value) || {}).arena || $('#e-arena', s).value || null, project_id: $('#e-proj', s).value || null,
      due: $('#e-due', s).value || null, hard_due: $('#e-hard', s).checked,
    });
    $('#e-proj', s).addEventListener('change', () => { const p = projById($('#e-proj', s).value); if (p) $('#e-arena', s).value = p.arena; });
    $$('#e-subs .sub-row input', s).forEach((cb) => cb.addEventListener('change', async () => {
      const id = cb.closest('[data-sub]').dataset.sub; await sb.from('items').update({ status: cb.checked ? 'done' : 'active' }).eq('id', id);
      cb.closest('.sub-row').classList.toggle('done', cb.checked); load();
    }));
    $('#e-subadd', s).addEventListener('click', async () => {
      const inp = $('#e-subnew', s); const v = inp.value.trim(); if (!v) return;
      const f = collect();
      const { error } = await sb.from('items').insert({ raw: v, title: v, status: 'active', kind: 'mine', source: 'input', parent_id: it.id, project_id: f.project_id, arena: f.arena });
      if (error) { toast('실패: ' + error.message); return; }
      $('#e-subs', s).insertAdjacentHTML('beforeend', `<div class="sub-row"><input type="checkbox" disabled><span>${esc(v)}</span></div>`); inp.value = ''; load();
    });
    $('#e-save', s).addEventListener('click', async () => {
      if (await updateItem(it.id, { ...collect(), status: it.status === 'inbox' ? 'active' : it.status, snooze_until: null })) { closeSheet(); toast('저장했어요.'); }
    });
    $('#e-done', s).addEventListener('click', async () => { if (await updateItem(it.id, { status: 'done' })) { closeSheet(); toast('쳐냈습니다.'); } });
    $('#e-someday', s).addEventListener('click', async () => { if (await updateItem(it.id, { status: 'someday' })) { closeSheet(); toast('언젠가로 옮겼어요.'); } });
    $('#e-drop', s).addEventListener('click', async () => { if (await updateItem(it.id, { status: 'dropped' })) { closeSheet(); toast('버렸어요.'); } });
    $('#e-send', s).addEventListener('click', () => openSend({ ...it, ...collect() }));
  });
}

function openSend(it) {
  const asks = ['초안을 써 줘', '필요한 자료를 찾아 줘', '실행 단계로 쪼개 줘', ''];
  const labels = ['초안 써 줘', '자료 찾아 줘', '단계로 쪼개 줘', '그냥 보내기'];
  openSheet(`<h3>이 일 보내기</h3>
    <div class="chips" id="s-ask">${labels.map((l, i) => `<button data-i="${i}" class="chip ${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
    <label>보낼 내용<textarea id="s-text"></textarea></label>
    <button class="btn dark wide" id="s-go">보내기 — Claude · Gemini · ChatGPT · 나와의 채팅</button>
    <p class="small muted" style="margin:0">휴대폰에서는 공유 메뉴가 열리고, PC에서는 복사됩니다.</p>`, (s) => {
    const ta = $('#s-text', s); let idx = 0;
    const fill = () => (ta.value = idx === 3 ? `${it.title || it.raw}${it.due ? ` (마감 ${it.due})` : ''}` : aiPrompt(it, asks[idx]));
    fill();
    $$('#s-ask .chip', s).forEach((b) => b.addEventListener('click', () => { idx = +b.dataset.i; $$('#s-ask .chip', s).forEach((x) => x.classList.toggle('on', x === b)); fill(); }));
    $('#s-go', s).addEventListener('click', () => shareText(ta.value));
  });
}

/* ---------- 퇴근 · 하루 닫기 ---------- */
const CLOSE_ACTS = [['done', '끝냄'], ['tomorrow', '내일로'], ['someday', '언젠가'], ['drop', '버리기']];
function closeTargets(mode) {
  const t = today();
  return state.items.filter((i) => i.status === 'active' && i.kind !== 'requested' && inMode(i, mode) && !snoozed(i) && i.due && i.due <= t)
    .sort((a, b) => (b.hard_due - a.hard_due) || a.due.localeCompare(b.due));
}
async function applyClose(it, act) {
  const f = act === 'done' ? { status: 'done' } : act === 'tomorrow' ? { snooze_until: addDays(today(), 1) } : act === 'someday' ? { status: 'someday' } : { status: 'dropped' };
  const { error } = await sb.from('items').update(f).eq('id', it.id);
  if (error) { toast('실패: ' + error.message); return false; }
  return true;
}
function openCheckout() {
  const mode = state.mode;
  const list = closeTargets(mode);
  const stats = { done: 0, moved: 0 };
  const count = (act) => { if (act === 'done') stats.done++; else stats.moved++; };
  const title = mode === 'work' ? '회사 퇴근' : '하루 닫기';
  if (!list.length) { finishClose(mode, stats); return; }
  if (isWide()) {
    openSheet(`<div style="display:flex;align-items:baseline;gap:8px"><h3>${title}</h3><span class="mono muted small">남은 ${MODE_LABEL[mode]} 일 ${list.length}개</span>
        <button class="btn sm" id="cl-all" style="margin-left:auto">나머지 전부 내일로</button></div>
      <ul class="list">${list.map((i) => `<li class="row close-row" data-cid="${i.id}"><span class="row-body"><span class="row-title">${esc(i.title || i.raw)}</span><span class="row-meta">${esc(metaLine(i).replace(/<[^>]+>/g, ''))} · ${dueText(i)}</span></span>
        <span class="close-acts">${CLOSE_ACTS.map(([k, v]) => `<button class="btn sm" data-c="${k}">${v}</button>`).join('')}</span></li>`).join('')}</ul>
      <button class="btn dark wide" id="cl-finish">${mode === 'work' ? '퇴근 완료' : '오늘 닫기 완료'}</button>`, (s) => {
      const left = new Set(list.map((i) => i.id));
      $$('[data-cid]', s).forEach((row) => $$('[data-c]', row).forEach((b) => b.addEventListener('click', async () => {
        const it = list.find((x) => x.id === row.dataset.cid);
        if (!left.has(it.id) || !(await applyClose(it, b.dataset.c))) return;
        left.delete(it.id); count(b.dataset.c);
        row.classList.add('closed'); $('.close-acts', row).innerHTML = `<span class="tag">${CLOSE_ACTS.find(([k]) => k === b.dataset.c)[1]}</span>`;
      })));
      $('#cl-all', s).addEventListener('click', async () => {
        for (const id of [...left]) { const it = list.find((x) => x.id === id); if (await applyClose(it, 'tomorrow')) { left.delete(id); count('tomorrow'); const row = $(`[data-cid="${id}"]`, s); row.classList.add('closed'); $('.close-acts', row).innerHTML = '<span class="tag">내일로</span>'; } }
      });
      $('#cl-finish', s).addEventListener('click', () => finishClose(mode, stats));
    });
    return;
  }
  let idx = 0;
  const draw = (s) => {
    const it = list[idx];
    $('#cl-body', s).innerHTML = `<div style="display:flex;align-items:baseline;gap:8px"><h3>${title}</h3><span class="mono muted small" style="margin-left:auto">${idx + 1} / ${list.length}</span></div>
      <div class="cl-bar"><span style="width:${Math.round((idx / list.length) * 100)}%"></span></div>
      <div class="cl-card"><span class="src">${esc(it.arena || '')} · ${it.hard_due ? '진짜 마감 ' : ''}${dueText(it)}</span><span class="sugg">${esc(it.title || it.raw)}</span>${it.person ? `<span class="muted small">${esc(KIND_LABEL[it.kind] || '')} · ${esc(it.person)}</span>` : ''}</div>
      <div class="cl-acts">${CLOSE_ACTS.map(([k, v]) => `<button class="btn ${k === 'tomorrow' ? 'dark' : ''} ${k === 'drop' ? 'ghost' : ''}" data-c="${k}">${v}</button>`).join('')}</div>
      <button class="link" id="cl-stop" style="align-self:center">나머지는 그대로 두고 마치기</button>`;
    $$('[data-c]', s).forEach((b) => b.addEventListener('click', async () => {
      if (!(await applyClose(it, b.dataset.c))) return;
      count(b.dataset.c); idx++;
      if (idx >= list.length) finishClose(mode, stats); else draw(s);
    }));
    $('#cl-stop', s).addEventListener('click', () => finishClose(mode, stats));
  };
  openSheet('<div id="cl-body" style="display:flex;flex-direction:column;gap:14px"></div>', draw);
}
async function finishClose(mode, stats) {
  const nowIso = new Date().toISOString();
  const open = openSession();
  if (open) await sb.from('work_sessions').update({ end_at: nowIso, closed_done: stats.done, closed_moved: stats.moved }).eq('id', open.id);
  else await sb.from('work_sessions').insert({ mode, start_at: nowIso, end_at: nowIso, closed_done: stats.done, closed_moved: stats.moved });
  await load();
  const t = today(), tm = addDays(t, 1);
  const doneToday = state.items.filter((i) => i.status === 'done' && inMode(i, mode) && i.done_at && ymdOf(i.done_at) === t).length;
  const tomorrowN = state.items.filter((i) => i.status === 'active' && i.kind !== 'requested' && inMode(i, mode) && i.due && i.due <= tm).length;
  openSheet(`<h3>${mode === 'work' ? '회사 퇴근' : '오늘 닫음'}</h3>
    <div class="notice"><b>오늘 ${MODE_LABEL[mode]} 일 ${doneToday}개 쳐냈어요.</b>내일은 ${tomorrowN}개로 시작해요.${mode === 'work' ? ' 회사 일은 내일 아침까지 숨길게요. 진짜 마감만 빨간 줄로 남겨 둡니다.' : ''}</div>
    ${mode === 'work' ? '<div class="two"><button class="btn dark" id="cl-side">개인 프로젝트 출근</button><button class="btn" id="cl-end">오늘은 끝</button></div>' : '<button class="btn dark wide" id="cl-end">잘 자요</button>'}`, (s) => {
    $('#cl-side', s)?.addEventListener('click', async () => { closeSheet(); await startSession('side'); });
    $('#cl-end', s).addEventListener('click', closeSheet);
  });
}

/* ---------- 설정 ---------- */
function openSettings() {
  const t = getTheme();
  const si = syncInfo();
  openSheet(`<h3>설정</h3>
    <div><p class="small muted" style="margin:0 0 6px">화면 모드</p>
      <div class="seg" id="st-theme">${[['auto', '자동'], ['light', '라이트'], ['dark', '다크']].map(([k, v]) => `<button data-t="${k}" class="${k === t ? 'on' : ''}">${v}</button>`).join('')}</div></div>
    <div class="notice"><b>연결 상태</b>${si.map((x) => `${x.label}: ${x.last ? '마지막 ' + new Date(x.last).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '아직 가져온 것 없음'}${x.n ? ` · 오늘 ${x.n}건` : ''}`).join('<br>')}<br>Claude가 매일 7~23시 매시 17분에 가져와 정리합니다.</div>
    <button class="btn wide" id="st-groups">요청자 그룹 편집</button>
    <button class="btn wide" id="st-export">내 기록 전체 내보내기 (JSON·CSV)</button>
    <button class="btn wide" id="st-reload">새로고침</button>
    <button class="btn ghost wide" id="st-logout">로그아웃 · ${esc(state.user?.email || '')}</button>`, (s) => {
    $$('#st-theme button', s).forEach((b) => b.addEventListener('click', () => { applyTheme(b.dataset.t); $$('#st-theme button', s).forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#st-groups', s).addEventListener('click', openGroups);
    $('#st-export', s).addEventListener('click', exportAll);
    $('#st-reload', s).addEventListener('click', () => { closeSheet(); load(); });
    $('#st-logout', s).addEventListener('click', async () => { await sb.auth.signOut(); closeSheet(); });
  });
}
function openGroups() {
  const rows = state.groups.map((g) => `<li class="row"><span class="row-body"><span class="row-title">${esc(g.name)}</span><span class="row-meta">${esc((g.match_people || []).join(', '))}</span></span><button class="btn sm" data-gdel="${g.id}">삭제</button></li>`).join('');
  openSheet(`<h3>요청자 그룹</h3>
    <p class="small muted" style="margin:0">받은 요청을 묶어 볼 그룹입니다. 요청한 사람 이름에 아래 단어가 들어가면 그 그룹으로 모입니다.</p>
    <ul class="list">${rows || '<li class="empty">아직 없어요.</li>'}</ul>
    <label>그룹 이름<input type="text" id="g-name" placeholder="예) 대표님"></label>
    <label>묶을 이름들 (쉼표로)<input type="text" id="g-people" placeholder="예) 대표, 사장님"></label>
    <button class="btn dark wide" id="g-add">그룹 추가</button>`, (s) => {
    $$('[data-gdel]', s).forEach((b) => b.addEventListener('click', async () => { await sb.from('request_groups').delete().eq('id', b.dataset.gdel); await load(); openGroups(); }));
    $('#g-add', s).addEventListener('click', async () => {
      const name = $('#g-name', s).value.trim(); if (!name) return;
      const people = $('#g-people', s).value.split(',').map((x) => x.trim()).filter(Boolean);
      const { error } = await sb.from('request_groups').insert({ name, match_people: people.length ? people : [name], sort: state.groups.length });
      if (error) toast('실패: ' + error.message); else { await load(); openGroups(); }
    });
  });
}

/* ---------- 판별 보기 ---------- */
function nodeStats(ids) {
  const t = today();
  const its = state.items.filter((i) => i.status === 'active' && ids.includes(i.project_id));
  return { n: its.length, late: its.filter((i) => i.due && i.due < t).length, its };
}
function renderTree() {
  const el = $('#tree'); if (!el) return;
  const KIND = { business: '', tracking: '트래킹', long: '장기' };
  el.innerHTML = ARENAS.map((a) => {
    const tops = state.projects.filter((p) => p.arena === a && !p.parent_id && p.status !== 'done');
    const loose = state.items.filter((i) => i.status === 'active' && i.arena === a && !i.project_id).length;
    const nodeHTML = (p, lv) => {
      const st = nodeStats(projDescIds(p.id));
      const warn = !st.n && p.kind !== 'tracking' ? '<span class="warn">다음 행동이 없어요</span>' : '';
      return `<button class="node lv${lv} ${state.treeSel === p.id ? 'sel' : ''}" data-node="${p.id}"><span class="nm">${esc(p.name)}${KIND[p.kind] ? `<span class="kd">${KIND[p.kind]}</span>` : ''}</span>${st.late ? `<span class="late">밀림 ${st.late}</span>` : ''}${warn}<span class="cnt">${st.n}</span></button>`;
    };
    if (!tops.length && !loose) return '';
    return `<section class="tree-arena"><h2><span class="dot ${arenaHealth(a)}"></span>${esc(a)}</h2>
      ${tops.map((p) => nodeHTML(p, 0) + childProjects(p.id).filter((c) => c.status !== 'done').map((c) => nodeHTML(c, 1)).join('')).join('')}
      ${loose ? `<button class="node lv0 ${state.treeSel === 'loose:' + a ? 'sel' : ''}" data-node="loose:${esc(a)}"><span class="nm" style="font-weight:400;color:var(--muted)">소속 없는 할 일</span><span class="cnt">${loose}</span></button>` : ''}
    </section>`;
  }).join('') || '<p class="empty">아직 사업·프로젝트가 없어요.</p>';
  const det = $('#tree-detail');
  if (!state.treeSel) { det.hidden = true; return; }
  det.hidden = false;
  let its, title;
  if (state.treeSel.startsWith('loose:')) { const a = state.treeSel.slice(6); its = state.items.filter((i) => i.status === 'active' && i.arena === a && !i.project_id); title = `${a} · 소속 없는 할 일`; }
  else { const p = projById(state.treeSel); its = nodeStats(projDescIds(state.treeSel)).its; title = p ? `${p.arena} › ${p.name}` : ''; }
  $('#tree-detail-title').textContent = title;
  $('#l-tree').innerHTML = its.sort((x, y) => (x.due || '9999').localeCompare(y.due || '9999')).map((i) => rowHTML(i, { arrow: i.kind === 'requested' })).join('') || emptyLi('진행 중인 할 일이 없어요. 다음 행동을 하나 넣어 두세요.');
}
function openProject() {
  openSheet(`<h3>사업·프로젝트 추가</h3>
    <label>이름<input type="text" id="p-name" placeholder="예) 리콜라"></label>
    <div class="two">
      <label>판<select id="p-arena">${ARENAS.map((a) => `<option>${esc(a)}</option>`).join('')}</select></label>
      <label>종류<select id="p-kind"><option value="business">사업</option><option value="long">장기 프로젝트</option><option value="tracking">트래킹</option></select></label>
    </div>
    <label>상위 (선택)<select id="p-parent"><option value="">없음 — 최상위</option>${state.projects.filter((p) => !p.parent_id).map((p) => `<option value="${p.id}">${esc(p.arena)} › ${esc(p.name)}</option>`).join('')}</select></label>
    <label>Claude가 알아볼 이름들 (쉼표로, 선택)<input type="text" id="p-alias" placeholder="예) Ricola, 리콜라 캔디"></label>
    <button class="btn dark wide" id="p-save">추가</button>`, (s) => {
    $('#p-parent', s).addEventListener('change', () => { const p = projById($('#p-parent', s).value); if (p) $('#p-arena', s).value = p.arena; });
    $('#p-save', s).addEventListener('click', async () => {
      const name = $('#p-name', s).value.trim(); if (!name) return;
      const parent = $('#p-parent', s).value || null;
      const aliases = $('#p-alias', s).value.split(',').map((x) => x.trim()).filter(Boolean);
      const { error } = await sb.from('projects').insert({ name, arena: $('#p-arena', s).value, kind: $('#p-kind', s).value, parent_id: parent, aliases: aliases.length ? aliases : [name], sort: state.projects.length });
      if (error) toast('실패: ' + error.message); else { closeSheet(); toast('추가했어요.'); load(); }
    });
  });
}

/* ---------- 내보내기 ---------- */
async function exportAll() {
  const [a, g, pr, ws] = await Promise.all([sb.from('items').select('*').order('created_at'), sb.from('request_groups').select('*'), sb.from('projects').select('*'), sb.from('work_sessions').select('*').order('start_at')]);
  if (a.error) { toast('내보내기 실패: ' + a.error.message); return; }
  const stamp = today();
  const dl = (name, text, type) => {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const el = document.createElement('a'); el.href = url; el.download = name; document.body.appendChild(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  dl(`kkamuk-${stamp}.json`, JSON.stringify({ exported_at: new Date().toISOString(), items: a.data, request_groups: g.data || [], projects: pr.data || [], work_sessions: ws.data || [] }, null, 2), 'application/json');
  const cols = ['created_at', 'status', 'kind', 'arena', 'title', 'person', 'due', 'hard_due', 'source', 'raw', 'ai_note', 'ai_confidence', 'ai_check', 'ball', 'ball_note', 'done_at'];
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '﻿' + [cols.join(','), ...a.data.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
  dl(`kkamuk-${stamp}.csv`, csv, 'text/csv');
  toast(`${a.data.length}건을 내보냈어요.`);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

boot().catch((e) => { const m = document.getElementById('boot-msg'); if (m) m.textContent = '시작 오류: ' + (e && e.message || e); else showLogin(); });
