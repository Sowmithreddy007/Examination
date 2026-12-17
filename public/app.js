/* 60-Day Exam Marathon CBT — Student Exam Hall + 4-Digit PIN Coach Panel */

const LETTERS = ['A', 'B', 'C', 'D'];

const state = {
  papers: [],
  selectedPaperSummary: null,
  activePaper: null,
  attemptId: null,
  examRunning: false,
  examPausedByViolation: false,
  currentIdx: 0,
  activeSubject: 'All',
  responses: {},     // { [qNo]: { selected: number|null, marked: bool, guessed: bool, visited: bool } }
  timeSpent: {},     // { [qNo]: seconds }
  remainingSec: 0,
  timerInterval: null,
  violationCount: 0,
  maxViolations: 3,
  lastViolationAt: 0,
  submitting: false,
  adminPin: sessionStorage.getItem('coach_pin') || '',
  adminCurrentDetail: null,
  adminFilter: 'all',
};

const $ = (id) => document.getElementById(id);

function showView(viewId) {
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  $(viewId).classList.add('active');
}

function renderMath(el) {
  if (window.renderMathInElement && el) {
    window.renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false },
        { left: '\\[', right: '\\]', display: true },
      ],
      throwOnError: false,
    });
  }
}

function formatMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatISTTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function updateLiveClock() {
  const el = $('live-ist-clock');
  if (!el) return;
  const now = new Date();
  el.textContent =
    now.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }) + ' IST';
}
setInterval(updateLiveClock, 1000);
updateLiveClock();

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

/* ==================== 1. HOME / SCHEDULE ==================== */
async function loadPapers() {
  const container = $('papers-list');
  try {
    const data = await apiFetch('/api/papers');
    state.papers = data.papers || [];
    state.maxViolations = data.maxViolations || 3;

    if (!state.papers.length) {
      container.innerHTML = '<div class="loading-box">No papers scheduled yet.</div>';
      return;
    }

    container.innerHTML = state.papers
      .map((p) => {
        const subjStr = Object.entries(p.subjects || {})
          .map(([k, v]) => `${k[0]}:${v}`)
          .join(' · ');
        const chapters = Object.values(p.chapters || {}).flat();
        const badge =
          p.attemptsCount > 0
            ? `<span class="pill pill-green">Completed (${p.attemptsCount}x · Best ${p.bestScore}/${p.totalQuestions})</span>`
            : `<span class="pill">Scheduled</span>`;
        return `
          <div class="paper-card">
            <div>
              <div class="tag-row">
                <span class="pill pill-dark">DAY ${String(p.day).padStart(2, '0')}</span>
                <span class="pill">${p.examType}</span>
                ${badge}
              </div>
              <h2>${escapeHtml(p.title)}</h2>
              <div class="paper-meta">
                <span>${p.durationMinutes} min</span>
                <span>${p.totalQuestions} Qs (${subjStr})</span>
              </div>
              <div class="chapter-chips">
                ${chapters.map((c) => `<span>${escapeHtml(c)}</span>`).join('')}
              </div>
            </div>
            <button class="btn btn-primary" data-start-paper="${p.id}">Open Exam Briefing →</button>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-start-paper]').forEach((btn) => {
      btn.addEventListener('click', () => openBriefing(btn.dataset.startPaper));
    });
  } catch (err) {
    container.innerHTML = `<div class="loading-box">Failed to load papers: ${escapeHtml(err.message)}</div>`;
  }
}

/* ==================== 2. PRE-EXAM BRIEFING ==================== */
function openBriefing(paperId) {
  const p = state.papers.find((x) => x.id === paperId);
  if (!p) return;
  state.selectedPaperSummary = p;

  $('brief-day-tag').textContent = `DAY ${String(p.day).padStart(2, '0')}`;
  $('brief-type-tag').textContent = p.examType;
  $('brief-shift-tag').textContent = p.shiftRecommended || '09:00 / 14:00';
  $('brief-title').textContent = p.title;

  const negLabel = p.marking?.wrong ? `${p.marking.wrong}` : 'No Negative';
  $('brief-meta').innerHTML = `
    <div class="meta-box"><span class="lbl">Duration</span><span class="val">${p.durationMinutes} min</span></div>
    <div class="meta-box"><span class="lbl">Questions</span><span class="val">${p.totalQuestions}</span></div>
    <div class="meta-box"><span class="lbl">Marking</span><span class="val">+${p.marking?.correct ?? 1} / ${negLabel}</span></div>
    <div class="meta-box"><span class="lbl">Max Strikes</span><span class="val">${state.maxViolations}</span></div>
  `;

  $('input-student-name').value = localStorage.getItem('marathon_student_name') || '';
  showView('view-briefing');
}

$('btn-briefing-back').addEventListener('click', () => showView('view-home'));

$('btn-begin-exam').addEventListener('click', async () => {
  const name = $('input-student-name').value.trim();
  if (!name) {
    $('input-student-name').focus();
    alert('Please enter your name before starting.');
    return;
  }
  localStorage.setItem('marathon_student_name', name);

  const btn = $('btn-begin-exam');
  btn.disabled = true;
  btn.textContent = 'Entering Fullscreen & Loading Paper…';

  try {
    // Mandatory fullscreen request directly in click gesture
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    }
  } catch {
    btn.disabled = false;
    btn.textContent = 'Enter Fullscreen & Start Exam';
    alert('Fullscreen permission is mandatory to start this exam. Please allow fullscreen and try again.');
    return;
  }

  try {
    const [{ paper }, startRes] = await Promise.all([
      apiFetch(`/api/papers/${encodeURIComponent(state.selectedPaperSummary.id)}`),
      apiFetch('/api/attempts/start', {
        method: 'POST',
        body: JSON.stringify({
          paperId: state.selectedPaperSummary.id,
          studentName: name,
        }),
      }),
    ]);

    initExamSession(paper, startRes);
  } catch (err) {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    alert(`Could not start exam: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Enter Fullscreen & Start Exam';
  }
});

/* ==================== 3. EXAM HALL ENGINE ==================== */
function initExamSession(paper, startRes) {
  state.activePaper = paper;
  state.attemptId = startRes.attemptId;
  state.maxViolations = startRes.maxViolations || 3;
  state.violationCount = 0;
  state.lastViolationAt = 0;
  state.submitting = false;
  state.examPausedByViolation = false;
  state.currentIdx = 0;
  state.responses = {};
  state.timeSpent = {};

  for (const q of paper.questions) {
    state.responses[q.qNo] = { selected: null, marked: false, guessed: false, visited: false };
    state.timeSpent[q.qNo] = 0;
  }

  state.remainingSec = (paper.durationMinutes || 60) * 60;
  state.examRunning = true;

  $('exam-paper-title').textContent = `Day ${paper.day} · ${paper.examType}`;
  updateStrikeBadge();
  buildSubjectTabs();
  selectQuestion(0);
  showView('view-exam');

  clearInterval(state.timerInterval);
  state.timerInterval = setInterval(onExamTick, 1000);
  attachIntegrityGuards();
}

function onExamTick() {
  if (!state.examRunning || state.submitting) return;
  state.remainingSec -= 1;

  // Per-question stopwatch (only ticks while not blocked by violation overlay)
  if (!state.examPausedByViolation && state.activePaper) {
    const q = state.activePaper.questions[state.currentIdx];
    if (q) {
      state.timeSpent[q.qNo] = (state.timeSpent[q.qNo] || 0) + 1;
      $('q-stopwatch').textContent = formatMMSS(state.timeSpent[q.qNo]);
    }
  }

  const timerEl = $('exam-timer');
  timerEl.textContent = formatMMSS(state.remainingSec);
  timerEl.classList.toggle('low', state.remainingSec <= 300);

  if (state.remainingSec <= 0) {
    submitExam('time-expired');
  }
}

function buildSubjectTabs() {
  const subjects = [...new Set(state.activePaper.questions.map((q) => q.subject))];
  state.activeSubject = subjects[0];
  const wrap = $('exam-subject-tabs');
  wrap.innerHTML = subjects
    .map((s) => `<button class="subj-tab ${s === state.activeSubject ? 'active' : ''}" data-subj="${s}">${s}</button>`)
    .join('');

  wrap.querySelectorAll('.subj-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeSubject = btn.dataset.subj;
      const firstIdx = state.activePaper.questions.findIndex((q) => q.subject === state.activeSubject);
      if (firstIdx !== -1) selectQuestion(firstIdx);
    });
  });
}

function selectQuestion(idx) {
  const qs = state.activePaper.questions;
  if (idx < 0 || idx >= qs.length) return;
  state.currentIdx = idx;
  const q = qs[idx];
  state.activeSubject = q.subject;
  state.responses[q.qNo].visited = true;

  // Highlight subject tab
  document.querySelectorAll('.subj-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.subj === q.subject);
  });

  $('q-number-label').textContent = `Question ${q.qNo} of ${qs.length}`;
  $('q-chapter-label').textContent = `${q.subject} · ${q.chapter}`;
  $('q-stopwatch').textContent = formatMMSS(state.timeSpent[q.qNo] || 0);

  const stemEl = $('q-stem');
  stemEl.innerHTML = q.text;
  renderMath(stemEl);

  const resp = state.responses[q.qNo];
  const optsEl = $('q-options');
  optsEl.innerHTML = q.options
    .map(
      (opt, i) => `
      <button class="option-btn ${resp.selected === i ? 'selected' : ''}" data-opt="${i}">
        <span class="opt-key">${LETTERS[i]}</span>
        <span class="opt-text">${opt}</span>
      </button>
    `
    )
    .join('');
  renderMath(optsEl);

  optsEl.querySelectorAll('.option-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const optIdx = Number(btn.dataset.opt);
      state.responses[q.qNo].selected = optIdx;
      selectQuestion(state.currentIdx);
    });
  });

  // Update action buttons
  const markBtn = $('btn-mark-review');
  markBtn.classList.toggle('active', resp.marked);
  markBtn.textContent = resp.marked ? 'Marked ★' : 'Mark for Review';

  const guessBtn = $('btn-toggle-guess');
  guessBtn.classList.toggle('active', resp.guessed);
  guessBtn.textContent = resp.guessed ? 'Tag: Guess' : 'Tag: Sure';

  $('btn-prev').disabled = idx === 0;
  $('btn-save-next').textContent = idx === qs.length - 1 ? 'Save' : 'Save & Next →';

  renderPalette();
}

function renderPalette() {
  const qs = state.activePaper.questions;
  $('palette-subject-name').textContent = state.activeSubject;

  const filtered = qs
    .map((q, idx) => ({ q, idx }))
    .filter(({ q }) => q.subject === state.activeSubject);

  const grid = $('palette-grid');
  grid.innerHTML = filtered
    .map(({ q, idx }) => {
      const r = state.responses[q.qNo];
      let cls = '';
      if (r.marked) cls = 'marked';
      else if (r.selected !== null) cls = 'answered';
      else if (r.visited) cls = 'unanswered';
      if (idx === state.currentIdx) cls += ' current';
      if (r.guessed && r.selected !== null) cls += ' guessed';
      return `<button class="pal-btn ${cls}" data-qidx="${idx}">${q.qNo}</button>`;
    })
    .join('');

  grid.querySelectorAll('.pal-btn').forEach((btn) => {
    btn.addEventListener('click', () => selectQuestion(Number(btn.dataset.qidx)));
  });

  // Global counts
  let answered = 0, marked = 0, unanswered = 0, notvisited = 0;
  for (const q of qs) {
    const r = state.responses[q.qNo];
    if (r.marked) marked += 1;
    else if (r.selected !== null) answered += 1;
    else if (r.visited) unanswered += 1;
    else notvisited += 1;
  }
  $('cnt-answered').textContent = answered;
  $('cnt-marked').textContent = marked;
  $('cnt-unanswered').textContent = unanswered;
  $('cnt-notvisited').textContent = notvisited;
}

$('btn-prev').addEventListener('click', () => selectQuestion(state.currentIdx - 1));
$('btn-save-next').addEventListener('click', () => {
  if (state.currentIdx < state.activePaper.questions.length - 1) {
    selectQuestion(state.currentIdx + 1);
  } else {
    renderPalette();
  }
});
$('btn-clear').addEventListener('click', () => {
  const q = state.activePaper.questions[state.currentIdx];
  state.responses[q.qNo].selected = null;
  state.responses[q.qNo].guessed = false;
  selectQuestion(state.currentIdx);
});
$('btn-mark-review').addEventListener('click', () => {
  const q = state.activePaper.questions[state.currentIdx];
  state.responses[q.qNo].marked = !state.responses[q.qNo].marked;
  selectQuestion(state.currentIdx);
});
$('btn-toggle-guess').addEventListener('click', () => {
  const q = state.activePaper.questions[state.currentIdx];
  state.responses[q.qNo].guessed = !state.responses[q.qNo].guessed;
  selectQuestion(state.currentIdx);
});

/* ==================== INTEGRITY & LOCK GUARDS ==================== */
function updateStrikeBadge() {
  const badge = $('exam-strike-badge');
  badge.textContent = `Strikes: ${state.violationCount} / ${state.maxViolations}`;
  badge.classList.toggle('warn', state.violationCount > 0);
}

async function triggerViolation(type, detail) {
  if (!state.examRunning || state.submitting) return;

  // Debounce within 1200ms so a single Alt+Tab doesn't fire both blur + visibilitychange
  const now = Date.now();
  if (now - state.lastViolationAt < 1200) return;
  state.lastViolationAt = now;

  state.examPausedByViolation = true;
  state.violationCount += 1;
  updateStrikeBadge();

  const qNo = state.activePaper?.questions[state.currentIdx]?.qNo || null;

  // Log immediately to backend
  let shouldAutoSubmit = state.violationCount >= state.maxViolations;
  try {
    const res = await apiFetch(`/api/attempts/${encodeURIComponent(state.attemptId)}/violation`, {
      method: 'POST',
      body: JSON.stringify({ type, detail, questionNo: qNo }),
    });
    state.violationCount = res.violationCount;
    shouldAutoSubmit = Boolean(res.shouldAutoSubmit);
    updateStrikeBadge();
  } catch (err) {
    console.error('Violation log failed:', err);
  }

  if (shouldAutoSubmit) {
    $('violation-overlay').classList.add('hidden');
    await submitExam('max-violations');
    return;
  }

  $('overlay-strike-pill').textContent = `STRIKE ${state.violationCount} OF ${state.maxViolations}`;
  $('overlay-reason').textContent = `${detail} This incident has been timestamped and logged to the Coach Panel.`;
  $('violation-overlay').classList.remove('hidden');
}

function onVisibilityChange() {
  if (document.hidden) {
    triggerViolation('tab-switch', 'You switched browser tabs or minimized the exam window.');
  }
}
function onWindowBlur() {
  triggerViolation('window-blur', 'Exam window lost focus (switched application or clicked outside).');
}
function onFullscreenChange() {
  if (state.examRunning && !state.submitting && !document.fullscreenElement) {
    triggerViolation('fullscreen-exit', 'You exited fullscreen mode during the active exam.');
  }
}
function blockEvent(e) {
  if (state.examRunning) e.preventDefault();
}
function onKeyDown(e) {
  if (!state.examRunning) return;
  // Block DevTools / Copy / Paste / Print / View-Source
  const ctrl = e.ctrlKey || e.metaKey;
  if (
    e.key === 'F12' ||
    (ctrl && ['c', 'v', 'x', 'u', 'p', 's'].includes(e.key.toLowerCase())) ||
    (ctrl && e.shiftKey && ['i', 'j', 'c'].includes(e.key.toLowerCase()))
  ) {
    e.preventDefault();
    return;
  }
  if (state.examPausedByViolation) return;
  if (e.key === 'ArrowRight') selectQuestion(state.currentIdx + 1);
  if (e.key === 'ArrowLeft') selectQuestion(state.currentIdx - 1);
}

function attachIntegrityGuards() {
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('contextmenu', blockEvent);
  document.addEventListener('copy', blockEvent);
  document.addEventListener('cut', blockEvent);
  document.addEventListener('paste', blockEvent);
  document.addEventListener('keydown', onKeyDown);
}

function detachIntegrityGuards() {
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('blur', onWindowBlur);
  document.removeEventListener('fullscreenchange', onFullscreenChange);
  document.removeEventListener('contextmenu', blockEvent);
  document.removeEventListener('copy', blockEvent);
  document.removeEventListener('cut', blockEvent);
  document.removeEventListener('paste', blockEvent);
  document.removeEventListener('keydown', onKeyDown);
}

$('btn-resume-fullscreen').addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    }
    state.examPausedByViolation = false;
    $('violation-overlay').classList.add('hidden');
  } catch {
    alert('Please allow fullscreen to resume your exam.');
  }
});

/* ==================== SUBMIT FLOW ==================== */
$('btn-submit-exam').addEventListener('click', () => {
  const qs = state.activePaper.questions;
  let answered = 0;
  for (const q of qs) if (state.responses[q.qNo].selected !== null) answered += 1;
  $('submit-summary-stats').innerHTML = `
    <div class="meta-box"><span class="lbl">Answered</span><span class="val">${answered}</span></div>
    <div class="meta-box"><span class="lbl">Unattempted</span><span class="val">${qs.length - answered}</span></div>
    <div class="meta-box"><span class="lbl">Time Left</span><span class="val">${formatMMSS(state.remainingSec)}</span></div>
  `;
  $('submit-modal').classList.remove('hidden');
});

$('btn-cancel-submit').addEventListener('click', () => $('submit-modal').classList.add('hidden'));
$('btn-confirm-submit').addEventListener('click', () => {
  $('submit-modal').classList.add('hidden');
  submitExam(null);
});

async function submitExam(autoSubmitReason) {
  if (state.submitting) return;
  state.submitting = true;
  state.examRunning = false;
  clearInterval(state.timerInterval);
  detachIntegrityGuards();

  try {
    const result = await apiFetch(`/api/attempts/${encodeURIComponent(state.attemptId)}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        responses: state.responses,
        timeSpent: state.timeSpent,
        autoSubmitReason,
      }),
    });

    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }

    renderStudentResult(result);
  } catch (err) {
    alert(`Submission error: ${err.message}. Please retry.`);
    state.submitting = false;
  }
}

function renderStudentResult(res) {
  const banner = $('res-autosubmit-banner');
  if (res.autoSubmitReason === 'max-violations') {
    banner.textContent = 'Auto-submitted: Maximum integrity strikes (3/3) reached.';
    banner.classList.remove('hidden');
  } else if (res.autoSubmitReason === 'time-expired') {
    banner.textContent = 'Time expired — exam was automatically submitted.';
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }

  $('res-paper-title').textContent = res.paperTitle || state.activePaper?.title || 'Exam Result';
  $('res-score').textContent = res.score;
  $('res-max').textContent = res.maxScore;
  $('res-time').textContent = `Time taken: ${formatMMSS(res.timeTakenSec)}`;
  $('res-right').textContent = res.rightCount;
  $('res-wrong').textContent = res.wrongCount;
  $('res-unattempted').textContent = res.unattemptedCount;
  $('res-violations').textContent = res.violationCount;

  const tbody = $('res-subject-table').querySelector('tbody');
  tbody.innerHTML = Object.entries(res.subjectSummary || {})
    .map(
      ([subj, st]) => `
      <tr>
        <td><strong>${escapeHtml(subj)}</strong></td>
        <td style="color:var(--green);font-weight:700">${st.right}</td>
        <td style="color:var(--red);font-weight:700">${st.wrong}</td>
        <td>${st.unattempted}</td>
      </tr>
    `
    )
    .join('');

  $('res-outcomes-grid').innerHTML = (res.questionOutcomes || [])
    .map((o) => `<div class="out-cell ${o.status}" title="Q${o.qNo}: ${o.status}">${o.qNo}</div>`)
    .join('');

  showView('view-result');
  loadPapers();
}

$('btn-result-home').addEventListener('click', () => showView('view-home'));

/* ==================== 5. ADMIN / COACH PANEL ==================== */
$('btn-open-admin').addEventListener('click', () => {
  showView('view-admin');
  if (state.adminPin) {
    loadAdminDashboard();
  } else {
    $('admin-pin-gate').classList.remove('hidden');
    $('admin-dashboard').classList.add('hidden');
    $('input-admin-pin').focus();
  }
});

$('btn-admin-back').addEventListener('click', () => showView('view-home'));

$('btn-admin-lock').addEventListener('click', () => {
  state.adminPin = '';
  sessionStorage.removeItem('coach_pin');
  $('admin-pin-gate').classList.remove('hidden');
  $('admin-dashboard').classList.add('hidden');
  $('btn-admin-refresh').classList.add('hidden');
  $('btn-admin-lock').classList.add('hidden');
  $('input-admin-pin').value = '';
});

$('btn-admin-refresh').addEventListener('click', () => loadAdminDashboard());

$('admin-pin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = $('input-admin-pin').value.trim();
  $('admin-pin-error').classList.add('hidden');
  try {
    await apiFetch('/api/admin/auth', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    });
    state.adminPin = pin;
    sessionStorage.setItem('coach_pin', pin);
    loadAdminDashboard();
  } catch {
    $('admin-pin-error').classList.remove('hidden');
    $('input-admin-pin').select();
  }
});

async function loadAdminDashboard() {
  try {
    const data = await apiFetch('/api/admin/attempts', {
      headers: { 'x-admin-pin': state.adminPin },
    });
    $('admin-pin-gate').classList.add('hidden');
    $('admin-dashboard').classList.remove('hidden');
    $('admin-list-view').classList.remove('hidden');
    $('admin-detail-view').classList.add('hidden');
    $('btn-admin-refresh').classList.remove('hidden');
    $('btn-admin-lock').classList.remove('hidden');
    $('admin-storage-badge').textContent = data.storage === 'supabase' ? 'SUPABASE POSTGRES' : 'LOCAL PREVIEW DB';

    const rows = data.attempts || [];
    $('admin-attempts-count').textContent = `${rows.length} attempt${rows.length === 1 ? '' : 's'}`;

    const tbody = $('admin-attempts-table').querySelector('tbody');
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="muted" style="text-align:center;padding:24px">No attempts recorded yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows
      .map((a) => {
        const strikeCls = a.violation_count > 0 ? 'pill-red' : 'pill-green';
        const statusTag = a.status === 'in_progress' ? '<span class="pill pill-amber">In Progress</span>' : '';
        return `
          <tr>
            <td><strong>Day ${a.day_number}</strong> · ${escapeHtml(a.paper_title)} ${statusTag}</td>
            <td>${escapeHtml(a.student_name)}</td>
            <td class="small">${escapeHtml(a.shift_label)}<br><span class="muted">${formatISTTime(a.started_at)}</span></td>
            <td class="mono"><strong>${a.score}/${a.max_score}</strong><br><span class="muted small">${a.right_count}R · ${a.wrong_count}W</span></td>
            <td class="mono">${a.true_score} / <span style="color:var(--amber)">${a.lucky_score}</span></td>
            <td class="mono">${a.simulated_mains_score}</td>
            <td><span class="pill ${strikeCls}">${a.violation_count}</span></td>
            <td>
              <button class="btn btn-ghost small" data-view-attempt="${a.id}">Report</button>
              <button class="btn btn-ghost small" data-del-attempt="${a.id}" style="color:var(--red)">Del</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-view-attempt]').forEach((b) => {
      b.addEventListener('click', () => openAttemptDetail(b.dataset.viewAttempt));
    });
    tbody.querySelectorAll('[data-del-attempt]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!confirm('Delete this attempt permanently?')) return;
        await apiFetch(`/api/admin/attempts/${encodeURIComponent(b.dataset.delAttempt)}`, {
          method: 'DELETE',
          headers: { 'x-admin-pin': state.adminPin },
        });
        loadAdminDashboard();
      });
    });
  } catch (err) {
    if (err.message.includes('PIN')) {
      $('btn-admin-lock').click();
    } else {
      alert(err.message);
    }
  }
}

$('btn-detail-back').addEventListener('click', () => {
  $('admin-detail-view').classList.add('hidden');
  $('admin-list-view').classList.remove('hidden');
});

async function openAttemptDetail(attemptId) {
  const data = await apiFetch(`/api/admin/attempts/${encodeURIComponent(attemptId)}`, {
    headers: { 'x-admin-pin': state.adminPin },
  });
  state.adminCurrentDetail = data;
  state.adminFilter = 'all';

  const a = data.attempt;
  const attempted = a.rightCount + a.wrongCount;
  const acc = attempted > 0 ? Math.round((a.rightCount / attempted) * 100) : 0;

  $('admin-detail-header').innerHTML = `
    <div class="tag-row">
      <span class="pill pill-dark">DAY ${String(a.dayNumber).padStart(2, '0')}</span>
      <span class="pill">${escapeHtml(a.studentName)}</span>
      <span class="pill">${escapeHtml(a.shiftLabel)}</span>
      <span class="pill">${formatISTTime(a.startedAt)}</span>
      ${a.autoSubmitReason ? `<span class="pill pill-red">Auto-submit: ${escapeHtml(a.autoSubmitReason)}</span>` : ''}
    </div>
    <h2 style="margin:6px 0 14px">${escapeHtml(a.paperTitle)}</h2>
    <div class="kpi-row" style="margin-bottom:0">
      <div class="kpi"><span class="kpi-val">${a.score}/${a.maxScore}</span><span class="kpi-lbl">EAMCET Score</span></div>
      <div class="kpi kpi-green"><span class="kpi-val">${acc}%</span><span class="kpi-lbl">Accuracy (${a.rightCount}R/${a.wrongCount}W)</span></div>
      <div class="kpi"><span class="kpi-val">${a.trueScore} / ${a.luckyScore}</span><span class="kpi-lbl">True / Guessed</span></div>
      <div class="kpi"><span class="kpi-val">${a.simulatedMainsScore}</span><span class="kpi-lbl">Sim Mains (+4/-1)</span></div>
      <div class="kpi"><span class="kpi-val">${formatMMSS(a.timeTakenSec)}</span><span class="kpi-lbl">Time Taken</span></div>
      <div class="kpi ${a.violationCount > 0 ? 'kpi-red' : ''}"><span class="kpi-val">${a.violationCount}</span><span class="kpi-lbl">Strikes</span></div>
    </div>
  `;

  // Level 0 vs Level 1
  const lvls = data.analytics?.levelStats || {};
  $('admin-level-stats').innerHTML = [0, 1, 2]
    .filter((l) => lvls[l]?.total > 0)
    .map((l) => {
      const st = lvls[l];
      const pct = Math.round((st.right / st.total) * 100);
      return `
        <div class="level-bar-row">
          <div style="display:flex;justify-content:space-between;font-size:0.88rem">
            <strong>Level ${l} ${l === 0 ? '(Confidence Base)' : '(Reality Check)'}</strong>
            <span class="mono">${st.right}/${st.total} (${pct}%) · ${st.wrong}W · ${st.unattempted}S</span>
          </div>
          <div class="level-bar-track"><div class="level-bar-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    })
    .join('') || '<p class="muted">No level telemetry.</p>';

  // Violations
  const vList = data.violations || [];
  $('admin-violation-log').innerHTML = vList.length
    ? vList
        .map(
          (v, idx) => `
          <div style="padding:8px 0;border-bottom:1px solid var(--line);font-size:0.85rem">
            <span class="pill pill-red">Strike ${idx + 1}</span>
            <strong>${escapeHtml(v.type)}</strong> on Q${v.question_no || '?'}
            <span class="muted">(${formatISTTime(v.occurred_at)})</span>
          </div>
        `
        )
        .join('')
    : '<p class="muted">Zero integrity violations recorded.</p>';

  // Chapters
  const chapBody = $('admin-chapter-table').querySelector('tbody');
  chapBody.innerHTML = Object.entries(data.analytics?.chapterStats || {})
    .map(([ch, st]) => {
      const avg = st.total ? Math.round(st.timeSec / st.total) : 0;
      return `
        <tr>
          <td><strong>${escapeHtml(ch)}</strong> <span class="muted small">(${st.subject[0]})</span></td>
          <td style="color:var(--green);font-weight:700">${st.right}</td>
          <td style="color:var(--red);font-weight:700">${st.wrong}</td>
          <td>${st.unattempted}</td>
          <td class="mono">${avg}s</td>
        </tr>
      `;
    })
    .join('');

  // Time sinks
  const sinkBody = $('admin-timesinks-table').querySelector('tbody');
  sinkBody.innerHTML = (data.analytics?.timeSinks || [])
    .map(
      (t) => `
      <tr>
        <td class="mono"><strong>Q${t.qNo}</strong></td>
        <td>${escapeHtml(t.chapter)}</td>
        <td class="mono">L${t.level}</td>
        <td><span class="pill ${t.status === 'wrong' ? 'pill-red' : ''}">${t.status}</span></td>
        <td class="mono">${formatMMSS(t.timeSpentSec)}</td>
      </tr>
    `
    )
    .join('') || '<tr><td colspan="5" class="muted">No missed questions.</td></tr>';

  // Filters
  $('admin-review-filters').querySelectorAll('.pill-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.filter === 'all');
    btn.onclick = () => {
      state.adminFilter = btn.dataset.filter;
      $('admin-review-filters').querySelectorAll('.pill-btn').forEach((x) => x.classList.toggle('active', x === btn));
      renderAdminReviewList();
    };
  });

  renderAdminReviewList();
  $('admin-list-view').classList.add('hidden');
  $('admin-detail-view').classList.remove('hidden');
}

function renderAdminReviewList() {
  const items = state.adminCurrentDetail?.items || [];
  const f = state.adminFilter;
  const filtered = items.filter((it) => {
    if (f === 'wrong') return it.status === 'wrong';
    if (f === 'guessed') return it.guessed;
    if (f === 'unattempted') return it.status === 'unattempted';
    if (f === 'level1') return it.level >= 1;
    return true;
  });

  const wrap = $('admin-questions-review');
  if (!filtered.length) {
    wrap.innerHTML = '<p class="muted">No questions match this filter.</p>';
    return;
  }

  wrap.innerHTML = filtered
    .map((it) => {
      const selStr = it.selected !== null ? `${LETTERS[it.selected]} (${it.options[it.selected]})` : 'Unattempted';
      const corStr = `${LETTERS[it.correctAnswer]} (${it.options[it.correctAnswer]})`;
      return `
        <div class="review-item ${it.status}">
          <div class="review-meta">
            <div class="tag-row" style="margin:0">
              <span class="pill pill-dark">Q${it.qNo}</span>
              <span class="pill">${escapeHtml(it.subject)} · ${escapeHtml(it.chapter)}</span>
              <span class="pill">L${it.level}</span>
              ${it.guessed ? '<span class="pill pill-amber">Guessed</span>' : ''}
            </div>
            <span class="mono small muted">Time: ${formatMMSS(it.timeSpentSec)}</span>
          </div>
          <div style="margin-bottom:8px">${it.text}</div>
          <div class="small">
            <strong>Student:</strong> <span style="color:${it.status === 'right' ? 'var(--green)' : 'var(--red)'}">${selStr}</span>
            &nbsp;|&nbsp;
            <strong>Correct:</strong> <span style="color:var(--green)">${corStr}</span>
          </div>
          <div class="review-solution">
            ${it.formula ? `<div><strong>Formula:</strong> ${it.formula}</div>` : ''}
            <div><strong>Solution:</strong> ${it.solution}</div>
          </div>
        </div>
      `;
    })
    .join('');

  renderMath(wrap);
}

$('btn-copy-wrong-solutions').addEventListener('click', async () => {
  const d = state.adminCurrentDetail;
  if (!d) return;
  const missed = (d.items || []).filter((i) => i.status !== 'right');
  const lines = [
    `${d.attempt.paperTitle} — Missed & Skipped Review (${d.attempt.studentName})`,
    `Score: ${d.attempt.score}/${d.attempt.maxScore} | Right: ${d.attempt.rightCount} | Wrong: ${d.attempt.wrongCount} | Skipped: ${d.attempt.unattemptedCount}`,
    '',
    ...missed.map((i) => {
      const sel = i.selected !== null ? LETTERS[i.selected] : 'Skipped';
      return `Q${i.qNo} [${i.chapter}]: Yours=${sel}, Correct=${LETTERS[i.correctAnswer]}\nFormula: ${i.formula}\nSolution: ${i.solution}\n`;
    }),
  ];
  try {
    await navigator.clipboard.writeText(lines.join('\n'));
    const btn = $('btn-copy-wrong-solutions');
    btn.textContent = 'Copied to Clipboard ✓';
    setTimeout(() => (btn.textContent = 'Copy Wrong Solutions (Share)'), 2000);
  } catch {
    alert('Could not copy automatically.');
  }
});

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Boot
loadPapers();
