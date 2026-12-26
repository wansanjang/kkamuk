// 거치대 모드 — 책상 위에 세워 두고 멀리서 보는 화면. 읽기 전용이라 잘못 건드려도 데이터는 바뀌지 않는다.
// 계산은 이 파일, 데이터와 분류는 app.js가 맡는다. app.js가 필요한 함수들을 deps로 넘긴다.
const ON_KEY = 'kkamuk-stand';
const COVER_KEY = 'kkamuk-stand-cover';
const REVEAL_MS = 2 * 60000;   // 이름 보기는 2분 뒤 저절로 다시 가려진다
const STALE_DATA_MS = 3 * 60000;
const STALE_SYNC_DAYS = 1;

const get = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const set = (k, v) => { try { v ? localStorage.setItem(k, '1') : localStorage.removeItem(k); } catch (_) {} };

export const isStandOn = () => get(ON_KEY) === '1';

/* ---------- 이름 가리기 ---------- */
const TITLES = new Set(['대표', '대표님', '사장', '사장님', '부사장', '전무', '상무', '이사', '본부장', '실장', '팀장', '부장', '차장', '과장', '대리', '주임', '사원', '매니저', '님', '선생님', '원장', '교수', '팀', '그룹', '담당', '담당자', '외', '및']);
const JOBS = /(부사장|대표|사장|전무|상무|이사|본부장|실장|팀장|부장|차장|과장|대리|주임|사원|매니저)?님?$/;

// 요청자·담당자 칸에 적힌 이름들에서 제목 속에 나올 만한 조각을 뽑는다
export function nameTokens(people, keep = []) {
  const skip = new Set([...TITLES, ...keep]);
  const out = new Set();
  for (const p of people) {
    for (const w of String(p || '').split(/[\s,·/()[\]<>&+]+/)) {
      for (const t of [w, w.replace(JOBS, '')]) {
        if (t.length < 2 || skip.has(t)) continue;
        out.add(t);
        if (/^[가-힣]{3}$/.test(t) && !skip.has(t.slice(1))) out.add(t.slice(1)); // 성 뺀 이름
      }
    }
  }
  return [...out].sort((a, b) => b.length - a.length);
}
export function maskText(text, tokens) {
  let s = String(text ?? '');
  for (const t of tokens) s = s.split(t).join('○○');
  return s.replace(/○○(\s*○○)+/g, '○○');
}

/* ---------- 화면 ---------- */
export function createStand(deps) {
  const { state, load, buckets, esc, dueText, requestedState, syncInfo, today, daysBetween, ymdOf, isWork, groupOf, arenas, setTheme } = deps;
  const root = document.getElementById('stand');
  const $ = (s) => root.querySelector(s);
  let revealed = false, revealTimer = null, lock = null, wanted = false, clockTimer = null, openedOn = today();

  /* 화면 꺼짐 방지 */
  async function keepAwake() {
    if (!wanted || lock || document.hidden || !navigator.wakeLock) { drawStatus(); return; }
    try {
      const l = await navigator.wakeLock.request('screen');
      if (!wanted) { l.release(); return; }
      lock = l;
      l.addEventListener('release', () => { if (lock === l) lock = null; drawStatus(); });
    } catch (_) { /* 절전 모드 등 — 화면을 한 번 누르면 다시 시도한다 */ }
    drawStatus();
  }

  function drawClock() {
    const d = new Date();
    $('#st-time').textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    $('#st-date').textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 ${'일월화수목금토'[d.getDay()]}요일`;
    // 하루에 한 번 다시 열어 새 버전을 받는다
    if (today() !== openedOn && d.getHours() >= 5 && navigator.onLine) { openedOn = today(); location.reload(); return; }
    drawStatus();
  }

  function drawStatus() {
    if (root.hidden) return;
    const warn = [];
    if (state.loadedAt && Date.now() - state.loadedAt > STALE_DATA_MS) {
      const d = new Date(state.loadedAt);
      warn.push(`연결이 끊겼어요 · ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')} 기준 화면`);
    }
    const last = syncInfo().reduce((m, x) => (x.last > m ? x.last : m), '');
    if (state.loadedAt && !last) warn.push('호빵이가 최근에 물어온 것이 없어요');
    else if (last && daysBetween(ymdOf(last), today()) > STALE_SYNC_DAYS) {
      const d = new Date(last);
      warn.push(`호빵이가 ${d.getMonth() + 1}/${d.getDate()} 이후로 물어온 게 없어요`);
    }
    $('#st-warn').textContent = warn.join(' · ');
    $('#st-awake').textContent = lock ? '화면 계속 켜 둠' : '화면이 꺼질 수 있어요 · 아이패드 자동 잠금을 "안 함"으로';
  }

  function render() {
    if (root.hidden) return;
    const covered = get(COVER_KEY) === '1';
    root.classList.toggle('covered', covered);
    $('#st-cover').textContent = covered ? '다시 보기' : '전부 가리기';
    $('#st-cover').setAttribute('aria-pressed', covered);
    $('#st-names').textContent = revealed ? '이름 가리기' : '이름 보기';
    $('#st-names').setAttribute('aria-pressed', revealed);
    $('#st-names').hidden = covered;

    const b = buckets(() => true);
    const tokens = revealed ? [] : nameTokens(state.items.map((i) => i.person), arenas);
    const mask = (t) => maskText(t, tokens);
    const title = (i) => {
      if (!revealed && !isWork(i)) return '개인 프로젝트 일';
      return mask(i.title || String(i.raw || '').split('\n')[0].slice(0, 60));
    };
    const who = (i) => {
      if (!i.person) return '';
      if (revealed) return i.person;
      return isWork(i) ? groupOf(i) || '' : '';
    };
    const row = (i, tag, cls, note) => {
      const w = who(i);
      const meta = [i.arena && (revealed || isWork(i)) ? i.arena : '', w ? (i.kind === 'requested' ? '→ ' + w : w + ' 요청') : '', note || ''].filter(Boolean).join(' · ');
      return `<li><div class="st-b"><span class="st-t">${esc(title(i))}</span>${meta ? `<span class="st-m">${esc(meta)}</span>` : ''}</div>${tag ? `<span class="tag ${cls}">${esc(tag)}</span>` : ''}</li>`;
    };

    const waiting = b.theirTurn.filter((i) => requestedState(i).cls !== 'green');
    $('#st-n-today').textContent = b.todayL.length;
    $('#st-n-me').textContent = b.myTurn.length;
    $('#st-n-wait').textContent = waiting.length;
    $('#st-n-inbox').textContent = b.inbox.length;

    const fill = (id, rows, empty) => { const ul = $(id); ul.innerHTML = covered ? '' : rows.join('') || `<li class="st-empty">${empty}</li>`; };
    fill('#st-l-today', b.todayL.map((i) => row(i, (i.hard_due ? '●' : '') + dueText(i), 'red')), '순대가 다 먹어치웠어요');
    fill('#st-l-me', b.myTurn.map((i) => row(i, '내 차례', 'me', isWork(i) || revealed ? mask(i.ball_note || '') : '')), '답할 것이 없어요');
    fill('#st-l-wait', waiting.map((i) => { const s = requestedState(i); return row(i, s.text, s.cls); }), '오래 기다리는 요청이 없어요');
    fit();
    drawStatus();
  }

  // 스크롤 없이 보이는 만큼만 남기고 나머지는 "외 n개"로 줄인다
  function fit() {
    for (const ul of root.querySelectorAll('.st-list')) {
      const more = ul.nextElementSibling;
      const rows = [...ul.children];
      rows.forEach((r) => (r.hidden = false));
      more.textContent = '';
      let n = rows.length;
      while (n > 1 && ul.scrollHeight > ul.clientHeight + 1) {
        rows[--n].hidden = true;
        more.textContent = `외 ${rows.length - n}개`; // 이 줄이 차지하는 높이까지 넣고 다시 잰다
      }
    }
  }

  function setRevealed(v) {
    revealed = v; clearTimeout(revealTimer);
    if (v) revealTimer = setTimeout(() => setRevealed(false), REVEAL_MS);
    render();
  }

  function open() {
    set(ON_KEY, true);
    root.hidden = false; document.documentElement.classList.add('standing');
    wanted = true; keepAwake();
    clearInterval(clockTimer); clockTimer = setInterval(drawClock, 5000);
    drawClock(); render();
  }
  function hide() {
    root.hidden = true; document.documentElement.classList.remove('standing');
    clearInterval(clockTimer); clearTimeout(revealTimer); revealed = false;
    wanted = false; if (lock) { lock.release(); lock = null; }
  }
  function exit() { set(ON_KEY, false); hide(); }

  $('#st-names').addEventListener('click', () => setRevealed(!revealed));
  $('#st-cover').addEventListener('click', () => { set(COVER_KEY, get(COVER_KEY) !== '1'); setRevealed(false); });
  $('#st-theme').addEventListener('click', () => setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));
  $('#st-exit').addEventListener('click', exit);
  root.addEventListener('click', keepAwake);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(); });
  addEventListener('resize', () => { if (!root.hidden) fit(); });
  addEventListener('online', () => { if (!root.hidden) load(); });
  document.fonts?.ready.then(() => { if (!root.hidden) fit(); });

  return { open, hide, render };
}
