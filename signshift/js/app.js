// app.js — SignShift single-page app (no framework, no build step).
//
// Views: board · sign · bridge · about. Everything the page knows about a shift lives in
// localStorage (store.js); the only network calls go to api.sign-speak.com (api.js / realtime.js).

import { SignSpeakClient, SignSpeakError, errorText } from './api.js';
import { RealtimeSession } from './realtime.js';
import { SAMPLE_CLIPS, SCRIPTED_LATENCY_MS, SAMPLE_BRIEF_ASL } from './fixtures.js';
import {
  loadSettings, saveSettings, loadLedger, saveLedger, resetLedger, clearLedger,
  loadAslCache, saveAslCache, hashText,
} from './store.js';
import {
  rankItems, firstTenMinutes, readiness, briefText, readbackMatch, structureNote,
  SEVERITY_LABEL, STATUS_LABEL,
} from './parse.js';

const CFG = window.SIGNSHIFT_CONFIG || {};
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
function fmtTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return dateFmt.format(d).replace(',', ' ·');
}

const state = {
  settings: loadSettings(),
  ledger: loadLedger(),
  aslCache: loadAslCache(),
  view: 'board',
  sign: null,
  bridge: null,
  readback: null,
  dialogItemId: null,
  brief: { jobId: null, url: null, busy: false, error: '', status: '' },
};

function freshSign() {
  return {
    live: null, liveStatus: 'idle', liveDetail: '', signing: false,
    interim: '', final: '', meta: null, parsed: null,
    busy: false, stage: '', error: '', sampleId: SAMPLE_CLIPS[0].id, author: '',
  };
}
function freshBridge() {
  return {
    live: null, status: 'idle', detail: '', signing: false,
    slrInterim: '', slrFinal: '', asrInterim: '', asrFinal: '',
    error: '', busy: false, avatarUrl: '', avatarStatus: '', audioUrl: '',
  };
}
state.sign = freshSign();
state.bridge = freshBridge();
state.readback = { live: null, status: 'idle', interim: '', final: '', match: null, error: '', busy: false };

// ---- API access -----------------------------------------------------------------------

function effectiveKey() {
  return String(state.settings.apiKey || CFG.apiKey || '').trim();
}
function keyIsLive() {
  return effectiveKey().length > 0;
}
function client() {
  return new SignSpeakClient({ apiKey: effectiveKey(), base: CFG.apiBase });
}
function keyKind() {
  const k = effectiveKey();
  if (!k) return 'none';
  if (k.startsWith('s8k_pk_')) return 'publishable';
  if (k.startsWith('s8k_sk_')) return 'secret';
  if (k.startsWith('s8k_cs_')) return 'client-secret';
  return 'unknown';
}

// ---- Small shared UI ------------------------------------------------------------------

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function showError(msg) {
  const box = $('#global-error');
  $('#global-error-text').textContent = msg;
  box.hidden = false;
}

function hideError() {
  $('#global-error').hidden = true;
}

function sourceLabel(source) {
  if (!source) return 'Note';
  switch (source.kind) {
    case 'live': return 'IRIS 5 · live';
    case 'batch': return 'IRIS 5 · clip';
    case 'sample': return 'SAMPLE';
    case 'typed': return 'Typed note';
    default: return String(source.kind || 'Note');
  }
}

function ringSvg(score) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(100, score)) / 100 * c;
  const color = score >= 80 ? '#3ddc97' : score >= 50 ? '#ffd166' : '#ff6b4a';
  return `<div class="ring" role="img" aria-label="Readiness ${score} out of 100">
    <svg width="62" height="62" viewBox="0 0 62 62" aria-hidden="true">
      <circle cx="31" cy="31" r="${r}" fill="none" stroke="#26395a" stroke-width="7"/>
      <circle cx="31" cy="31" r="${r}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${filled.toFixed(1)} ${c.toFixed(1)}"/>
    </svg>
    <span class="num">${score}</span>
  </div>`;
}

function readinessWords(score) {
  if (score >= 80) return 'Clean handover';
  if (score >= 50) return 'Open items to clear';
  return 'Safety items open — brief first';
}

// ---- Header / navigation ---------------------------------------------------------------

function renderHeader() {
  $('#shift-chip').textContent = `${state.ledger.shiftName} · Shift ${state.ledger.currentShift}`;
  const pill = $('#api-pill');
  if (keyIsLive()) {
    pill.textContent = `● IRIS 5 connected${keyKind() === 'publishable' ? ' · demo key' : ''}`;
    pill.className = 'pill live';
  } else {
    pill.textContent = '○ Sample mode — no key';
    pill.className = 'pill sample';
  }
  const open = state.ledger.entries.filter((e) => e.status !== 'fixed').length;
  const tab = $('#tab-board');
  tab.innerHTML = `Handover board <span class="count" aria-label="${open} open">${open}</span>`;
}

function showView(view, { updateHash = true } = {}) {
  if (!['board', 'sign', 'bridge', 'about'].includes(view)) view = 'board';
  // Leaving a view hangs up its live session (no idle realtime connections).
  if (state.view === 'sign' && view !== 'sign' && state.sign.live) hangupSign();
  if (state.view === 'bridge' && view !== 'bridge' && state.bridge.live) hangupBridge();
  state.view = view;
  for (const v of ['board', 'sign', 'bridge', 'about']) {
    const sec = $(`#view-${v}`);
    if (sec) sec.hidden = v !== view;
    const tab = $(`#tab-${v}`);
    if (tab) tab.setAttribute('aria-selected', v === view ? 'true' : 'false');
  }
  if (updateHash && location.hash !== `#${view}`) history.replaceState(null, '', `#${view}`);
  renderHeader();
  if (view === 'board') renderBoard();
  if (view === 'sign') renderSign();
  if (view === 'bridge') renderBridge();
  window.scrollTo(0, 0);
}

function refresh() {
  renderHeader();
  if (state.view === 'board') renderBoard();
  if (state.view === 'sign') renderSign();
  if (state.view === 'bridge') renderBridge();
}

// ---- Board ------------------------------------------------------------------------------

function itemCard(e, rank) {
  const sev = e.severity || 'info';
  const st = e.status || 'open';
  const carried = Math.max(0, state.ledger.currentShift - (e.enteredShift ?? state.ledger.currentShift));
  const src = e.source || {};
  const conf = src.confidence != null ? `<span>confidence ${Number(src.confidence).toFixed(2)}</span>` : '';
  const ackChip = e.ack ? `<span class="chip ack">✓ Read back ${esc(e.ack.by || '')} · ${fmtTime(e.ack.at)}</span>` : '';
  return `<article class="item sev-${sev} ${st === 'fixed' ? 'is-fixed' : ''}" data-id="${esc(e.id)}">
    ${rank ? `<span class="rank" aria-label="Rank ${rank}">#${rank}</span>` : ''}
    <div class="chips">
      <span class="chip sev-${sev}">${SEVERITY_LABEL[sev] || sev}</span>
      <span class="chip eq">${esc(e.equipment || 'General floor')}</span>
      <span class="chip status-${st}">${STATUS_LABEL[st] || st}${carried > 0 ? ` · carried ${carried} shift${carried > 1 ? 's' : ''}` : ''}</span>
      <span class="chip src">${esc(sourceLabel(src))}${src.model && src.kind !== 'sample' ? ` · ${esc(src.model)}` : ''}</span>
      ${ackChip}
    </div>
    <h3>${esc(e.title || e.text)}</h3>
    <p class="quote">${esc(e.text)}</p>
    <div class="meta">
      <span>${esc(e.author || 'Signed on the floor')}</span>
      <span>${fmtTime(e.createdAt)}</span>
      ${conf}
      <span class="score">risk ${e.score ?? ''}</span>
    </div>
    <div class="item-actions">
      <button class="btn small" type="button" data-action="play-asl" data-id="${esc(e.id)}">▶ Play in ASL</button>
      <button class="btn small" type="button" data-action="open-item" data-id="${esc(e.id)}">Details</button>
      ${sev === 'safety' && st !== 'fixed' ? `<button class="btn small go" type="button" data-action="readback" data-id="${esc(e.id)}">✓ Read-back</button>` : ''}
    </div>
  </article>`;
}

function renderBoard() {
  const el = $('#view-board');
  const entries = state.ledger.entries;
  const top = firstTenMinutes(entries, state.ledger.currentShift, 4);
  const topIds = new Set(top.map((e) => e.id));
  const rest = rankItems(entries, state.ledger.currentShift).filter((e) => !topIds.has(e.id));
  const fixed = entries.filter((e) => e.status === 'fixed').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const score = readiness(entries);
  const b = state.brief;

  el.innerHTML = `
    <div class="hero">
      <div>
        <p class="eyebrow">Shift handover · ${esc(state.ledger.shiftName)}</p>
        <h1>First 10 minutes</h1>
        <p class="lede">What the incoming shift must know before touching the line. Signed by the last shift, ranked by risk, playable in ASL.</p>
      </div>
      <div class="readiness">
        ${ringSvg(score)}
        <div class="lbl"><strong>Shift readiness</strong>${readinessWords(score)}</div>
      </div>
    </div>

    <div class="actions-row">
      <button class="btn primary big" type="button" data-action="go-sign">🤟 Sign a handover note</button>
      <button class="btn big" type="button" data-action="play-brief" ${b.busy ? 'disabled' : ''}>${b.busy ? 'Generating ASL brief…' : '▶ Handover brief in ASL'}</button>
    </div>

    <div id="brief-panel" aria-live="polite">
      ${b.url ? `<div class="card">
          <div class="chips" style="margin-bottom:8px"><span class="chip sev-info">ASL brief</span><span class="chip src">avatar · ${esc(state.settings.avatar)} · slg.3</span></div>
          <video class="avatar-video" controls playsinline src="${esc(b.url)}"></video>
          <p class="muted" style="margin-top:10px">${esc(briefText(firstTenMinutes(entries, state.ledger.currentShift, 4)))}</p>
        </div>` : ''}
      ${b.error ? `<div class="banner error" role="alert"><span>${esc(b.error)}</span></div>` : ''}
      ${b.status && b.busy ? `<p class="source-meta">${esc(b.status)}</p>` : ''}
    </div>

    ${top.length
      ? `<ol class="top-list">${top.map((e, i) => `<li>${itemCard(e, i + 1)}</li>`).join('')}</ol>`
      : `<div class="empty"><p><strong>The board is clear.</strong></p><p>No open items. Press “Sign a handover note” to add the first one.</p></div>`}

    ${rest.length ? `<div class="section-head"><h2>Carried over</h2><span class="hint">${rest.length} more open item${rest.length > 1 ? 's' : ''}</span></div>
      <ul class="all-list">${rest.map((e) => `<li>${itemCard(e)}</li>`).join('')}</ul>` : ''}

    ${fixed.length ? `<details style="margin-top:22px"><summary class="muted">Fixed this shift · ${fixed.length}</summary>
      <ul class="all-list" style="margin-top:12px">${fixed.map((e) => `<li>${itemCard(e)}</li>`).join('')}</ul></details>` : ''}

    <p class="fineprint" style="margin-top:26px">${keyIsLive()
      ? 'Live: Sign-Speak IRIS 5 connected. Your ledger stays in this browser.'
      : 'Sample mode: the board is sample data and no API key is connected. Open Settings to add a Sign-Speak key — or try the scripted sample in “Sign a note”.'}</p>
  `;
}

// ---- Avatar video (ASL generation) ------------------------------------------------------

async function ensureAsl(text, { force = false, onProgress } = {}) {
  const c = client();
  if (!c.hasKey) throw new Error('No Sign-Speak key is configured. Add one in Settings to generate ASL video.');
  const cacheKey = hashText(`${text}|${state.settings.avatar}`);
  let jobId = force ? null : (state.aslCache[cacheKey] && state.aslCache[cacheKey].jobId) || null;

  if (jobId) {
    try {
      const g = await c.getGeneration(jobId);
      if (g.status === 'completed' && g.output && g.output.url) return { jobId, url: g.output.url, reused: true };
      if (g.status === 'queued' || g.status === 'in_progress') {
        const done = await c.waitGeneration(jobId, { onTick: onProgress });
        return { jobId: done.id, url: done.output.url, reused: true };
      }
    } catch (err) {
      if (!(err instanceof SignSpeakError && (err.status === 404 || err.status === 410))) throw err;
      jobId = null;
    }
  }
  onProgress && onProgress({ status: 'creating' });
  const created = await c.createGeneration({
    model: CFG.slgModel || 'slg.3.md',
    text,
    avatar: state.settings.avatar,
    background: 'solid',
    backgroundColor: '#0B1220',
  });
  const done = await c.waitGeneration(created.id, { onTick: onProgress });
  state.aslCache[cacheKey] = { jobId: done.id, text, at: Date.now() };
  saveAslCache(state.aslCache);
  return { jobId: done.id, url: done.output.url };
}

async function playBriefAsl() {
  const top = firstTenMinutes(state.ledger.entries, state.ledger.currentShift, 4);
  const text = briefText(top);
  // The sample shift's brief already has a real slg.3 job (publishable demo key) — reuse it.
  if (SAMPLE_BRIEF_ASL && SAMPLE_BRIEF_ASL.text === text && state.settings.avatar === SAMPLE_BRIEF_ASL.avatar) {
    const briefKey = hashText(`${text}|${state.settings.avatar}`);
    if (!state.aslCache[briefKey]) {
      state.aslCache[briefKey] = { jobId: SAMPLE_BRIEF_ASL.jobId, text, at: Date.now() };
      saveAslCache(state.aslCache);
    }
  }
  if (!keyIsLive()) {
    state.brief.error = 'ASL videos come from Sign-Speak’s avatar API (/sign/generations). Connect a key in Settings first.';
    renderBoard();
    return;
  }
  state.brief = { jobId: null, url: null, busy: true, error: '', status: 'Sending the brief to the avatar…' };
  renderBoard();
  try {
    const res = await ensureAsl(text, {
      onProgress: (g) => {
        state.brief.status = g && g.status ? `Avatar job: ${g.status}…` : 'Avatar job queued…';
        const p = $('#brief-panel');
        if (p) p.innerHTML = `<p class="source-meta">${esc(state.brief.status)}</p>`;
      },
    });
    state.brief = { jobId: res.jobId, url: res.url, busy: false, error: '', status: '' };
    // Remember the job on nothing: the brief is derived, so the cache key is the text.
  } catch (err) {
    state.brief = { jobId: null, url: null, busy: false, error: errorText(err), status: '' };
  }
  renderBoard();
}

// ---- Item dialog (ASL playback + read-back) ---------------------------------------------

function findEntry(id) {
  return state.ledger.entries.find((e) => e.id === id) || null;
}

function openItem(id, { autoplayAsl = false } = {}) {
  const e = findEntry(id);
  if (!e) return;
  state.dialogItemId = id;
  state.readback = { live: null, status: 'idle', interim: '', final: '', match: null, error: '', busy: false };
  const dlg = $('#item-dialog');
  const sev = e.severity || 'info';
  const st = e.status || 'open';
  const carried = Math.max(0, state.ledger.currentShift - (e.enteredShift ?? state.ledger.currentShift));
  const src = e.source || {};

  dlg.innerHTML = `<div class="dialog-body">
    <div class="dialog-head">
      <h2 id="item-dialog-title">${esc(e.title)}</h2>
      <button class="btn ghost small" type="button" data-action="close-item" aria-label="Close">✕</button>
    </div>
    <div class="chips" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
      <span class="chip sev-${sev}">${SEVERITY_LABEL[sev] || sev}</span>
      <span class="chip eq">${esc(e.equipment)}</span>
      <span class="chip status-${st}">${STATUS_LABEL[st] || st}${carried > 0 ? ` · carried ${carried} shift${carried > 1 ? 's' : ''}` : ''}</span>
      <span class="chip src">${esc(sourceLabel(src))}${src.model ? ` · ${esc(src.model)}` : ''}${src.confidence != null ? ` · confidence ${Number(src.confidence).toFixed(2)}` : ''}</span>
    </div>
    <p class="quote muted">“${esc(e.text)}”</p>
    <p class="meta muted" style="font-size:.85rem">${esc(e.author || 'Signed on the floor')} · ${fmtTime(e.createdAt)} · risk ${e.score ?? ''}${src.seconds != null ? ` · ${Number(src.seconds).toFixed(1)} s processed` : ''}</p>

    <div class="ack-panel">
      <h3>Read it in ASL</h3>
      <video id="item-video" class="avatar-video" controls playsinline hidden></video>
      <p id="item-asl-status" class="source-meta" role="status" aria-live="polite"></p>
      <button class="btn" type="button" data-action="gen-asl" data-id="${esc(e.id)}">▶ Play this item in ASL</button>
    </div>

    ${sev === 'safety' && st !== 'fixed' ? readbackMarkup(e) : ''}

    <details style="margin-top:16px">
      <summary class="muted">Edit this item</summary>
      <div class="chip-editor">
        <label>Equipment <input id="dlg-equipment" type="text" value="${esc(e.equipment)}"></label>
        <label>Type <select id="dlg-severity">${['safety', 'quality', 'info'].map((s) => `<option value="${s}" ${s === sev ? 'selected' : ''}>${SEVERITY_LABEL[s]}</option>`).join('')}</select></label>
        <label>Status <select id="dlg-status">${['open', 'watching', 'fixed'].map((s) => `<option value="${s}" ${s === st ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}</select></label>
        <label class="full">Title <input id="dlg-title" type="text" value="${esc(e.title)}"></label>
      </div>
      <div class="row">
        <button class="btn small" type="button" data-action="save-item-edit" data-id="${esc(e.id)}">Save changes</button>
        ${st !== 'fixed' ? `<button class="btn small" type="button" data-action="mark-fixed" data-id="${esc(e.id)}">Mark fixed</button>` : ''}
        <button class="btn small danger" type="button" data-action="delete-item" data-id="${esc(e.id)}">Delete</button>
      </div>
    </details>
  </div>`;

  if (!dlg.open) dlg.showModal();
  if (autoplayAsl) generateItemAsl(e.id);
}

function readbackMarkup(e) {
  if (e.ack) {
    return `<div class="ack-panel">
      <h3>Read-back</h3>
      <p><span class="chip ack">✓ Read back by ${esc(e.ack.by)} · ${fmtTime(e.ack.at)}</span></p>
      <p class="muted">“${esc(e.ack.transcript)}”</p>
      <p class="source-meta">key signs matched: ${esc((e.ack.matched || []).join(', ') || '—')}${e.ack.mode === 'scripted' ? ' · scripted sample' : ''}</p>
    </div>`;
  }
  return `<div class="ack-panel" id="readback-panel">
    <h3>Read-back — prove you got it</h3>
    <p class="muted">Watch the ASL video if it helps, then sign this item back in your own words. IRIS 5 writes down what you signed; SignShift checks the key signs and records the acknowledgement.</p>
    <label class="field"><span>Your name (recorded with the acknowledgement)</span>
      <input id="rb-name" type="text" value="${esc(state.settings.operatorName || '')}" placeholder="e.g. Sam T." />
    </label>
    <div class="capture-controls">
      <button class="btn go" type="button" data-action="rb-start" data-id="${esc(e.id)}" ${state.readback.busy ? 'disabled' : ''}>🤟 Start read-back</button>
      <button class="btn" type="button" data-action="rb-stop" data-id="${esc(e.id)}" disabled>■ Done signing</button>
      ${!keyIsLive() ? `<button class="btn ghost" type="button" data-action="rb-scripted" data-id="${esc(e.id)}">Use scripted read-back (no key)</button>` : ''}
    </div>
    <div class="video-wrap" id="rb-video-wrap" hidden style="max-width:360px;margin-top:10px">
      <video id="rb-video" class="mirror" autoplay muted playsinline></video>
      <span id="rb-video-status" class="video-status">idle</span>
    </div>
    <div class="transcript-box" aria-live="polite" style="margin-top:10px">
      <div id="rb-interim" class="transcript-interim"></div>
      <div id="rb-final" class="transcript-final"><span class="transcript-empty">Nothing read back yet.</span></div>
    </div>
    <div id="rb-result"></div>
    <p id="rb-error" class="source-meta" role="alert" style="color:#ffb4b4"></p>
  </div>`;
}

async function generateItemAsl(id) {
  const e = findEntry(id);
  if (!e) return;
  const status = $('#item-asl-status');
  const video = $('#item-video');
  if (!status) return;
  if (!keyIsLive()) {
    status.textContent = 'ASL video is generated by Sign-Speak’s avatar API. Connect a key in Settings to play it.';
    return;
  }
  status.textContent = 'Sending to the avatar…';
  try {
    // An item may already carry a job id created for it (for the demo data, pre-generated).
    let res;
    if (e.asl && e.asl.jobId && e.asl.text === e.text) {
      const c = client();
      try {
        let g = await c.getGeneration(e.asl.jobId);
        if (g.status === 'completed' && g.output && g.output.url) {
          res = { jobId: g.id, url: g.output.url };
        } else if (g.status === 'queued' || g.status === 'in_progress') {
          const done = await c.waitGeneration(e.asl.jobId, { onTick: (gg) => { status.textContent = `Avatar job: ${gg.status}…`; } });
          res = { jobId: done.id, url: done.output.url };
        }
      } catch (err) {
        if (!(err instanceof SignSpeakError && err.status === 404)) throw err;
      }
    }
    if (!res) {
      res = await ensureAsl(e.text, { onProgress: (g) => { status.textContent = g && g.status ? `Avatar job: ${g.status}…` : 'Avatar job queued…'; } });
      e.asl = { jobId: res.jobId, text: e.text };
      saveLedger(state.ledger);
    }
    video.src = res.url;
    video.hidden = false;
    status.textContent = `ASL avatar · ${state.settings.avatar} · slg.3 · job ${res.jobId}`;
    try { await video.play(); } catch { /* user can press play */ }
  } catch (err) {
    status.textContent = `Avatar failed: ${errorText(err)}`;
  }
}

// ---- Read-back live session -------------------------------------------------------------

function slrConfig(modalities = ['slr']) {
  const slr = {
    model: state.settings.model || 'iris.5.glance',
    fps: 30,
    interim: { model: state.settings.interimModel || 'iris.5.glimpse', rate_hz: 3 },
  };
  if (state.settings.continuous) slr.continuous = true;
  const cfg = { modalities, slr };
  if (modalities.includes('asr')) cfg.asr = {};
  return cfg;
}
function betaHeader() {
  return state.settings.continuous ? 'slr-continuous' : null;
}
function deltaText(ev) {
  if (Array.isArray(ev.segments) && ev.segments.length) return ev.segments.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
  return ev.text || '';
}

async function startReadback(id) {
  const e = findEntry(id);
  if (!e) return;
  if (!keyIsLive()) { toast('Add a Sign-Speak key in Settings to run a live read-back.'); return; }
  state.readback.busy = true;
  state.readback.error = '';
  state.readback.final = '';
  state.readback.interim = '';
  state.readback.match = null;
  const wrap = $('#rb-video-wrap');
  const video = $('#rb-video');
  const statusEl = $('#rb-video-status');
  if (wrap) wrap.hidden = false;
  const setStatus = (t, cls = '') => { if (statusEl) { statusEl.textContent = t; statusEl.className = `video-status ${cls}`; } };
  setStatus('connecting…');

  const session = new RealtimeSession({
    client: client(),
    config: slrConfig(['slr']),
    beta: betaHeader(),
    onState: (s, detail) => {
      setStatus(s === 'admitted' ? 'live' : s, s === 'admitted' ? 'live' : '');
      if (s === 'admitted') {
        try { session.startSigning(); state.readback.status = 'signing'; } catch { /* ignore */ }
        const stopBtn = $('[data-action="rb-stop"]'); if (stopBtn) stopBtn.disabled = false;
        const startBtn = $('[data-action="rb-start"]'); if (startBtn) startBtn.disabled = true;
      }
      if (s === 'error') { state.readback.error = 'Live session error'; }
    },
    onEvent: (ev) => {
      if (ev.type === 'slr.transcript.delta') {
        state.readback.interim = deltaText(ev);
        const el = $('#rb-interim'); if (el) el.textContent = state.readback.interim;
      }
      if (ev.type === 'slr.transcript.done') {
        state.readback.final = ev.text || '';
        state.readback.interim = '';
        state.readback.match = readbackMatch(e, state.readback.final);
        state.readback.status = 'done';
        state.readback.busy = false;
        const stopBtn = $('[data-action="rb-stop"]'); if (stopBtn) stopBtn.disabled = true;
        const startBtn = $('[data-action="rb-start"]'); if (startBtn) startBtn.disabled = false;
        const fi = $('#rb-final'); if (fi) fi.textContent = state.readback.final;
        const it = $('#rb-interim'); if (it) it.textContent = '';
        renderReadbackResult(e);
      }
      if (ev.type === 'error' && ev.error) {
        state.readback.error = `${ev.error.code || 'error'} — ${ev.error.message || ''}`;
        const el = $('#rb-error'); if (el) el.textContent = state.readback.error;
      }
    },
  });
  state.readback.live = session;
  try {
    await session.start({ videoEl: video });
  } catch (err) {
    state.readback.error = errorText(err);
    setStatus('error');
    state.readback.busy = false;
    const startBtn = $('[data-action="rb-start"]'); if (startBtn) startBtn.disabled = false;
    const el = $('#rb-error'); if (el) el.textContent = state.readback.error;
  }
}

function renderReadbackResult(e) {
  const box = $('#rb-result');
  if (!box) return;
  const m = state.readback.match;
  if (!m) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="match-list" aria-label="Key signs matched">
      ${m.matched.map((k) => `<span class="chip ok">✓ ${esc(k)}</span>`).join('')}
      ${m.missing.map((k) => `<span class="chip no">· ${esc(k)}</span>`).join('')}
    </div>
    <p class="source-meta">${m.matched.length} of ${m.matched.length + m.missing.length} key signs heard (${Math.round(m.ratio * 100)}%).</p>
    <button class="btn ${m.ok ? 'go' : ''}" type="button" data-action="rb-confirm" data-id="${esc(e.id)}" ${m.ok ? '' : 'disabled'}>${m.ok ? '✓ Confirm — I understood this item' : 'Not enough key signs — sign it again'}</button>`;
  try { box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { /* ignore */ }
}

async function stopReadback() {
  const s = state.readback.live;
  if (!s) return;
  const stopBtn = $('[data-action="rb-stop"]'); if (stopBtn) stopBtn.disabled = true;
  try { s.stopSigning(); } catch { /* ignore */ }
  const st = $('#rb-video-status'); if (st) { st.textContent = 'reading…'; st.className = 'video-status'; }
}

function confirmReadback(id) {
  const e = findEntry(id);
  const m = state.readback.match;
  if (!e || !m) return;
  const name = ($('#rb-name') && $('#rb-name').value.trim()) || 'Incoming shift';
  state.settings.operatorName = name;
  saveSettings(state.settings);
  e.ack = {
    by: name,
    at: new Date().toISOString(),
    transcript: state.readback.final,
    matched: m.matched,
    missing: m.missing,
    ratio: m.ratio,
    mode: state.readback.mode || 'live',
  };
  saveLedger(state.ledger);
  if (state.readback.live) { state.readback.live.hangup(); state.readback.live = null; }
  toast(`Read-back recorded for “${e.title}”`);
  const dlg = $('#item-dialog');
  if (dlg.open) { dlg.close(); openItem(id); } else refresh();
}

function scriptedReadback(id) {
  const e = findEntry(id);
  if (!e) return;
  // A scripted read-back just to show the check without an API key; clearly labelled.
  state.readback.final = e.text.replace(/\b(do not|maintenance|tagged|signs off)\b/gi, (m) => m);
  state.readback.match = readbackMatch(e, state.readback.final);
  state.readback.mode = 'scripted';
  const fi = $('#rb-final'); if (fi) fi.textContent = state.readback.final;
  renderReadbackResult(e);
}

// ---- Sign view ---------------------------------------------------------------------------

function renderSign() {
  const el = $('#view-sign');
  const s = state.sign;
  const live = s.liveStatus;
  const statusClass = live === 'admitted' ? 'live' : (live === 'ended' || live === 'closed' ? '' : '');
  const statusText = ({
    idle: 'idle', minting: 'connecting…', camera: 'camera…', calling: 'opening call…',
    waiting: 'waiting for a worker…', admitted: s.signing ? '● signing — live' : 'live — ready',
    ended: 'session ended', error: 'error', closed: 'closed', channel_closed: 'channel closed',
  })[live] || live;

  el.innerHTML = `
    <p class="eyebrow">Sign a note</p>
    <h1>Sign it. IRIS 5 writes it. The board ranks it.</h1>
    <p class="lede">Sign in ASL to the camera for a live IRIS 5 session, or translate a clip. SignShift turns the English into a handover item, then the next shift can read it back in ASL.</p>

    <div class="sign-grid">
      <div class="card">
        <h2>1 · Capture</h2>
        <div class="video-wrap">
          <video id="sign-video" class="mirror" autoplay muted playsinline></video>
          ${s.live ? '' : `<div id="sign-video-placeholder" class="placeholder"><span>Camera is off.<br>Press <strong>Start signing</strong> to open a live Sign-Speak session.<br><small>The video goes only to Sign-Speak for recognition.</small></span></div>`}
          <span id="sign-video-status" class="video-status ${live === 'admitted' ? 'live' : ''}">${esc(statusText)}</span>
        </div>
        <div class="capture-controls">
          <button class="btn primary" type="button" data-action="live-start" ${s.live || s.busy ? 'disabled' : ''}>● Start signing — live IRIS 5</button>
          <button class="btn" type="button" data-action="live-stop" ${live !== 'admitted' || !s.signing ? 'disabled' : ''}>■ Done signing</button>
          <button class="btn ghost" type="button" data-action="live-hangup" ${!s.live ? 'disabled' : ''}>Hang up</button>
        </div>

        <div class="divider">or translate a clip (batch IRIS 5)</div>
        <div class="row">
          <label class="sr-only" for="sample-select">Sample clip</label>
          <select id="sample-select">
            ${SAMPLE_CLIPS.map((c) => `<option value="${esc(c.id)}" ${c.id === s.sampleId ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
          </select>
          <button class="btn" type="button" data-action="sample-run" ${s.busy ? 'disabled' : ''}>Run sample clip</button>
        </div>
        <div class="row">
          <label class="sr-only" for="clip-file">Upload a clip</label>
          <input type="file" id="clip-file" accept="video/*" />
          <button class="btn" type="button" data-action="upload-run" ${s.busy ? 'disabled' : ''}>Translate uploaded clip</button>
        </div>
        <details>
          <summary class="muted">Type a note instead (hearing colleague, or fallback)</summary>
          <textarea id="typed-text" placeholder="e.g. Press 4 light curtain fault. The guard is off and lockout is applied."></textarea>
          <button class="btn" type="button" data-action="use-typed">Use this text</button>
        </details>
      </div>

      <div>
        <div class="card">
          <h2>2 · What IRIS 5 heard</h2>
          <div class="transcript-box" aria-live="polite" aria-atomic="true">
            <div id="sign-interim" class="transcript-interim">${esc(s.interim)}</div>
            <div id="sign-final" class="transcript-final">${s.final ? esc(s.final) : '<span class="transcript-empty">Waiting for a signing or a clip…</span>'}</div>
          </div>
          <div id="sign-meta" class="source-meta">${esc(signMetaText(s))}</div>
          ${s.error ? `<div class="banner error" role="alert"><span>${esc(s.error)}</span></div>` : ''}
        </div>

        <div class="card">
          <h2>3 · Structure the handover</h2>
          <div id="sign-structure">${signStructureMarkup(s)}</div>
        </div>
      </div>
    </div>
  `;

  // Wire the sample select without a full re-render.
  const sel = $('#sample-select');
  if (sel) sel.addEventListener('change', () => { state.sign.sampleId = sel.value; });
  const video = $('#sign-video');
  if (video && s.live && s.live.stream) { video.srcObject = s.live.stream; video.play().catch(() => {}); }
}

function signMetaText(s) {
  if (!s.meta) return s.stage ? `IRIS 5 · ${s.stage}…` : '';
  const m = s.meta;
  const bits = [];
  if (m.kind === 'live') bits.push('live session', m.model || '', m.confidence != null ? `confidence ${Number(m.confidence).toFixed(2)}` : '', m.seconds != null ? `${Number(m.seconds).toFixed(1)} s billed` : '');
  else if (m.kind === 'batch') bits.push('batch', m.model || '', m.confidence != null ? `confidence ${Number(m.confidence).toFixed(2)}` : '', m.seconds != null ? `${Number(m.seconds).toFixed(1)} s billed` : '');
  else if (m.kind === 'sample') bits.push('scripted sample — no API call');
  else if (m.kind === 'typed') bits.push('typed text — no recognition');
  return bits.filter(Boolean).join(' · ');
}

function signStructureMarkup(s) {
  if (!s.final) return '<p class="muted">The structurer runs as soon as there is text: equipment, type (Safety · Quality · Info) and status (Open · Watching · Fixed).</p>';
  const p = s.parsed || structureNote(s.final);
  if (!s.parsed) s.parsed = p;
  return `
    <p class="preview-title">${esc(p.title)}</p>
    <div class="chip-editor">
      <label>Equipment <input id="ed-equipment" type="text" value="${esc(p.equipment)}"></label>
      <label>Type
        <select id="ed-severity">
          ${['safety', 'quality', 'info'].map((x) => `<option value="${x}" ${x === p.severity ? 'selected' : ''}>${SEVERITY_LABEL[x]}</option>`).join('')}
        </select>
      </label>
      <label>Status
        <select id="ed-status">
          ${['open', 'watching', 'fixed'].map((x) => `<option value="${x}" ${x === p.status ? 'selected' : ''}>${STATUS_LABEL[x]}</option>`).join('')}
        </select>
      </label>
      <label class="full">Title <input id="ed-title" type="text" value="${esc(p.title)}"></label>
    </div>
    <label class="field"><span>Who signed it?</span>
      <input id="ed-author" type="text" value="${esc(s.author || state.settings.operatorName || '')}" placeholder="e.g. Dana R. · Night shift" />
    </label>
    <button class="btn primary big" type="button" data-action="add-entry">＋ Add to handover board</button>
    <span class="fineprint"> · edits are saved with the item</span>
  `;
}

function updateSignTranscript() {
  const s = state.sign;
  const it = $('#sign-interim'); if (it) it.textContent = s.interim;
  const fi = $('#sign-final'); if (fi) fi.innerHTML = s.final ? esc(s.final) : '<span class="transcript-empty">Waiting for a signing or a clip…</span>';
  const mt = $('#sign-meta'); if (mt) mt.textContent = signMetaText(s);
  const st = $('#sign-video-status');
  if (st) {
    const live = s.liveStatus;
    st.textContent = ({ idle: 'idle', minting: 'connecting…', camera: 'camera…', calling: 'opening call…', waiting: 'waiting for a worker…', admitted: s.signing ? '● signing — live' : 'live — ready', ended: 'session ended', error: 'error', closed: 'closed', channel_closed: 'channel closed' })[live] || live;
    st.className = `video-status ${live === 'admitted' ? 'live' : ''}`;
  }
}

function setSignFinal(text, meta) {
  state.sign.final = text;
  state.sign.interim = '';
  state.sign.meta = meta;
  state.sign.parsed = structureNote(text);
  state.sign.error = '';
  renderSign();
}

// ---- Live sign capture --------------------------------------------------------------------

async function startSignLive() {
  const s = state.sign;
  s.error = '';
  if (s.live) return;
  if (!keyIsLive()) { toast('Add a Sign-Speak key in Settings to open a live session.'); return; }
  state.sign = { ...s, liveStatus: 'minting', signing: false, stage: '' };
  renderSign();
  const video = $('#sign-video');

  const session = new RealtimeSession({
    client: client(),
    config: slrConfig(['slr']),
    beta: betaHeader(),
    onState: (st, detail) => {
      state.sign.liveStatus = st;
      if (st === 'waiting' && detail != null) state.sign.liveDetail = detail;
      if (st === 'admitted') {
        try { session.startSigning(); state.sign.signing = true; } catch { /* ignore */ }
      }
      if (st === 'error') {
        state.sign.error = detail && detail.error ? `${detail.error.code || 'error'} — ${detail.error.message || ''}` : 'Live session error';
        const old = state.sign.live;
        state.sign.live = null;
        state.sign.liveStatus = 'error';
        if (old) { try { old.hangup(); } catch { /* ignore */ } }
        if (state.view === 'sign') renderSign();
        return;
      }
      if ((st === 'ended' || st === 'closed' || st === 'channel_closed') && state.sign.live) {
        const old = state.sign.live;
        state.sign.live = null;
        try { old.hangup(); } catch { /* ignore */ }
      }
      if (state.view === 'sign') {
        updateSignTranscript();
        // Buttons depend on state: cheap targeted sync.
        const bs = $('[data-action="live-stop"]');
        const bh = $('[data-action="live-hangup"]');
        const bl = $('[data-action="live-start"]');
        if (bs) bs.disabled = !(state.sign.liveStatus === 'admitted' && state.sign.signing);
        if (bh) bh.disabled = !state.sign.live;
        if (bl) bl.disabled = !!state.sign.live || state.sign.busy;
      }
    },
    onEvent: (ev) => {
      switch (ev.type) {
        case 'slr.started':
          state.sign.signing = true; break;
        case 'slr.transcript.delta':
          state.sign.interim = deltaText(ev); break;
        case 'slr.transcript.done': {
          state.sign.signing = false;
          const seconds = session.usageSeconds || null;
          setSignFinal(ev.text || '', { kind: 'live', model: ev.model || state.settings.model, confidence: ev.confidence, seconds, jobId: null });
          // One utterance per live session here: hang up so no idle WebRTC connection stays open.
          setTimeout(() => { if (state.sign.live === session) hangupSign(); }, 60);
          return;
        }
        case 'usage.update':
          if (ev.usage) state.sign.liveSeconds = ev.usage.input_seconds;
          break;
        case 'note':
          if (ev.note === 'beta_unavailable') {
            toast('Continuous preview was not accepted — running standard recognition.');
            state.settings.continuous = false; saveSettings(state.settings);
          }
          break;
        case 'error':
          if (ev.error) state.sign.error = `${ev.error.code || 'error'} — ${ev.error.message || ''}`;
          break;
        default: break;
      }
      if (state.view === 'sign') {
        updateSignTranscript();
        const bs = $('[data-action="live-stop"]');
        const bl = $('[data-action="live-start"]');
        if (bs) bs.disabled = !(state.sign.liveStatus === 'admitted' && state.sign.signing);
        if (bl) bl.disabled = !!state.sign.live || state.sign.busy;
      }
    },
  });
  state.sign.live = session;
  try {
    await session.start({ videoEl: video });
    const ph = $('#sign-video-placeholder'); if (ph) ph.hidden = true;
  } catch (err) {
    state.sign.error = errorText(err);
    state.sign.liveStatus = 'error';
    state.sign.live = null;
    try { await session.hangup(); } catch { /* ignore */ }
    if (state.view === 'sign') renderSign();
  }
}

function stopSignLive() {
  const s = state.sign;
  if (!s.live || !s.signing) return;
  try { s.live.stopSigning(); } catch (err) { state.sign.error = errorText(err); }
  s.signing = false;
}

async function hangupSign() {
  const s = state.sign;
  const old = s.live;
  state.sign.live = null;
  state.sign.liveStatus = 'idle';
  state.sign.signing = false;
  if (old) { try { await old.hangup(); } catch { /* ignore */ } }
  if (state.view === 'sign') renderSign();
}

// ---- Batch sample / upload ----------------------------------------------------------------

async function runSampleClip() {
  const clip = SAMPLE_CLIPS.find((c) => c.id === state.sign.sampleId) || SAMPLE_CLIPS[0];
  if (state.sign.busy) return;
  await runBatch({
    kind: clip.kind === 'fixture' ? 'fixture' : 'url',
    clip,
  });
}

async function runUploadClip() {
  const input = $('#clip-file');
  const file = input && input.files && input.files[0];
  if (!file) { toast('Choose a video file first.'); return; }
  if (state.sign.busy) return;
  await runBatch({ kind: 'blob', blob: file, filename: file.name, model: state.settings.model });
}

async function runBatch({ kind, clip, blob, filename, model }) {
  const s = state.sign;
  s.busy = true; s.error = ''; s.stage = ''; s.interim = ''; s.final = ''; s.meta = null; s.parsed = null;
  renderSign();

  try {
    if (kind === 'fixture') {
      s.stage = 'scripted sample';
      updateSignTranscript();
      await sleep(SCRIPTED_LATENCY_MS);
      s.busy = false; s.stage = '';
      setSignFinal(clip.text, { kind: 'sample' });
      return;
    }
    if (!keyIsLive()) {
      s.busy = false; s.stage = '';
      s.error = 'No Sign-Speak key is connected. The scripted sample works without a key; add a key in Settings to run a real clip through IRIS 5.';
      renderSign();
      return;
    }
    const c = client();
    const onStage = (st) => {
      const label = (st === 'waiting' || st === 'queued' || st === 'in_progress' || st === 'translating') ? 'IRIS 5 is reading the clip'
        : st === 'uploading' ? 'Uploading the clip to Sign-Speak' : st;
      state.sign.stage = label;
      if (state.view === 'sign') { const mt = $('#sign-meta'); if (mt) mt.textContent = signMetaText(state.sign); }
    };
    let tr;
    if (kind === 'url') {
      const url = new URL(clip.file, CFG.assetBase).toString();
      tr = await c.translateClip({ url, model: clip.model || state.settings.model || 'iris.5.glance', hint: clip.hint, onStage });
    } else {
      tr = await c.translateClip({ blob, filename: filename || 'clip.mp4', model: model || state.settings.model, onStage });
    }
    state.sign.busy = false; state.sign.stage = '';
    const seconds = tr.usage && tr.usage.input_seconds != null ? tr.usage.input_seconds : null;
    setSignFinal(tr.text || '', { kind: 'batch', model: tr.model || state.settings.model, confidence: tr.confidence, seconds, jobId: tr.id });
  } catch (err) {
    state.sign.busy = false; state.sign.stage = '';
    state.sign.error = errorText(err);
    renderSign();
  }
}

function useTypedText() {
  const ta = $('#typed-text');
  const text = ta ? ta.value.trim() : '';
  if (!text) { toast('Type a sentence first.'); return; }
  setSignFinal(text, { kind: 'typed' });
}

function addEntryFromSign() {
  const s = state.sign;
  if (!s.final) return;
  const p = s.parsed || structureNote(s.final);
  const title = ($('#ed-title') && $('#ed-title').value.trim()) || p.title;
  const equipment = ($('#ed-equipment') && $('#ed-equipment').value.trim()) || p.equipment;
  const severity = ($('#ed-severity') && $('#ed-severity').value) || p.severity;
  const status = ($('#ed-status') && $('#ed-status').value) || p.status;
  const author = ($('#ed-author') && $('#ed-author').value.trim()) || 'Signed on the floor';
  s.author = author;
  const entry = {
    id: `e-${Date.now().toString(36)}-${Math.floor(Math.random() * 900 + 100)}`,
    text: s.final,
    title, equipment, severity, status,
    edited: { title, equipment, severity, status },
    author,
    createdAt: new Date().toISOString(),
    enteredShift: state.ledger.currentShift,
    source: s.meta || { kind: 'typed' },
    ack: null,
    asl: null,
  };
  state.ledger.entries.push(entry);
  saveLedger(state.ledger);
  toast('Added to the handover board');
  state.sign = freshSign();
  showView('board');
}

// ---- Live bridge ---------------------------------------------------------------------------

function renderBridge() {
  const el = $('#view-bridge');
  const b = state.bridge;
  const live = b.status;
  const statusText = ({ idle: 'idle', minting: 'connecting…', camera: 'camera…', calling: 'opening call…', waiting: 'waiting for a worker…', admitted: b.signing ? '● signing — live' : 'live — ready', ended: 'session ended', error: 'error', closed: 'closed', channel_closed: 'channel closed' })[live] || live;

  el.innerHTML = `
    <p class="eyebrow">Live bridge</p>
    <h1>One table. Two languages.</h1>
    <p class="lede">Put the tablet between you. The Deaf worker signs — the English appears for the supervisor, and <strong>Speak it</strong> gives those words a voice. The supervisor speaks — captions appear for the Deaf worker, and <strong>Show it in ASL</strong> signs it back.</p>

    ${!keyIsLive() ? '<div class="banner error" role="status"><span>Live bridge needs a Sign-Speak key (Settings). It uses one WebRTC session with the <code>slr</code> and <code>asr</code> modalities.</span></div>' : ''}

    <div class="bridge-grid" style="margin-top:16px">
      <div class="card">
        <h2>🤟 Deaf worker signs</h2>
        <div class="video-wrap">
          <video id="bridge-video" class="mirror" autoplay muted playsinline></video>
          ${b.live ? '' : '<div id="bridge-placeholder" class="placeholder"><span>Camera is off.</span></div>'}
          <span id="bridge-video-status" class="video-status ${live === 'admitted' ? 'live' : ''}">${esc(statusText)}</span>
        </div>
        <div class="capture-controls">
          <button class="btn primary" type="button" data-action="bridge-start" ${b.live || b.busy ? 'disabled' : ''}>● Start live bridge</button>
          <button class="btn" type="button" data-action="bridge-sign" ${live !== 'admitted' || b.signing ? 'disabled' : ''}>🤟 Start signing</button>
          <button class="btn" type="button" data-action="bridge-sign-stop" ${live !== 'admitted' || !b.signing ? 'disabled' : ''}>■ Done signing</button>
          <button class="btn ghost" type="button" data-action="bridge-hangup" ${!b.live ? 'disabled' : ''}>Hang up</button>
        </div>
        <div class="transcript-box" aria-live="polite" style="margin-top:10px">
          <div id="bridge-slr-interim" class="transcript-interim">${esc(b.slrInterim)}</div>
          <div id="bridge-slr-final" class="transcript-final">${b.slrFinal ? esc(b.slrFinal) : '<span class="transcript-empty">Signed words appear here.</span>'}</div>
        </div>
        <div class="capture-controls">
          <button class="btn" type="button" data-action="bridge-speak" ${b.slrFinal ? '' : 'disabled'}>🔊 Speak it (TTS)</button>
        </div>
        <audio id="bridge-audio" controls hidden></audio>
      </div>

      <div class="card">
        <h2>🗣 Supervisor speaks</h2>
        <div class="transcript-box" aria-live="polite">
          <div id="bridge-asr-interim" class="transcript-interim">${esc(b.asrInterim)}</div>
          <div id="bridge-asr-final" class="transcript-final">${b.asrFinal ? esc(b.asrFinal) : '<span class="transcript-empty">Spoken words appear here.</span>'}</div>
        </div>
        <div class="capture-controls">
          <button class="btn" type="button" data-action="bridge-signit" ${b.asrFinal ? '' : 'disabled'}>🤟 Show it in ASL</button>
        </div>
        ${b.avatarUrl ? `<video class="avatar-video" style="margin-top:10px" controls autoplay playsinline src="${esc(b.avatarUrl)}"></video>` : ''}
        ${b.avatarStatus ? `<p class="source-meta" id="bridge-avatar-status">${esc(b.avatarStatus)}</p>` : ''}
        ${b.error ? `<div class="banner error" role="alert"><span>${esc(b.error)}</span></div>` : ''}
      </div>
    </div>
  `;
}

async function startBridge() {
  const b = state.bridge;
  if (!keyIsLive()) { toast('Add a Sign-Speak key in Settings to open a live bridge.'); return; }
  if (b.live) return;
  state.bridge.status = 'minting';
  state.bridge.error = '';
  renderBridge();
  const video = $('#bridge-video');
  const useAsr = state.settings.asr !== false;
  const modalities = useAsr ? ['slr', 'asr'] : ['slr'];

  const session = new RealtimeSession({
    client: client(),
    config: slrConfig(modalities),
    beta: betaHeader(),
    onState: (st, detail) => {
      state.bridge.status = st;
      if (st === 'admitted') {
        // In the bridge, signing is started by the worker's button, so the supervisor can talk freely.
      }
      if (st === 'error') state.bridge.error = detail && detail.error ? `${detail.error.code || 'error'} — ${detail.error.message || ''}` : 'Live session error';
      if ((st === 'ended' || st === 'closed' || st === 'channel_closed') && state.bridge.live) {
        const old = state.bridge.live;
        state.bridge.live = null;
        try { old.hangup(); } catch { /* ignore */ }
      }
      if (state.view === 'bridge') updateBridgeLiveBits();
    },
    onEvent: (ev) => {
      switch (ev.type) {
        case 'slr.transcript.delta': state.bridge.slrInterim = deltaText(ev); break;
        case 'slr.transcript.done': state.bridge.slrInterim = ''; state.bridge.slrFinal = ev.text || ''; state.bridge.signing = false; break;
        case 'slr.stopped': state.bridge.signing = false; break;
        case 'asr.transcript.delta': state.bridge.asrInterim = ev.text || ''; break;
        case 'asr.transcript.done': state.bridge.asrInterim = ''; state.bridge.asrFinal = ev.text || ''; break;
        case 'error': if (ev.error) state.bridge.error = `${ev.error.code || 'error'} — ${ev.error.message || ''}`; break;
        default: break;
      }
      if (state.view === 'bridge') updateBridgeLiveBits();
    },
  });
  state.bridge.live = session;
  try {
    await session.start({ videoEl: video });
    const ph = $('#bridge-placeholder'); if (ph) ph.hidden = true;
  } catch (err) {
    state.bridge.error = errorText(err);
    state.bridge.status = 'error';
    state.bridge.live = null;
    try { await session.hangup(); } catch { /* ignore */ }
    if (state.view === 'bridge') renderBridge();
  }
}

function updateBridgeLiveBits() {
  const b = state.bridge;
  const set = (id, text, escIt = true) => { const el = $(id); if (el) el.innerHTML = text; };
  const st = $('#bridge-video-status');
  if (st) {
    const live = b.status;
    st.textContent = ({ idle: 'idle', minting: 'connecting…', camera: 'camera…', calling: 'opening call…', waiting: 'waiting for a worker…', admitted: b.signing ? '● signing — live' : 'live — ready', ended: 'session ended', error: 'error', closed: 'closed', channel_closed: 'channel closed' })[live] || live;
    st.className = `video-status ${live === 'admitted' ? 'live' : ''}`;
  }
  set('#bridge-slr-interim', esc(b.slrInterim));
  set('#bridge-slr-final', b.slrFinal ? esc(b.slrFinal) : '<span class="transcript-empty">Signed words appear here.</span>');
  set('#bridge-asr-interim', esc(b.asrInterim));
  set('#bridge-asr-final', b.asrFinal ? esc(b.asrFinal) : '<span class="transcript-empty">Spoken words appear here.</span>');
  const speak = $('[data-action="bridge-speak"]'); if (speak) speak.disabled = !b.slrFinal;
  const signit = $('[data-action="bridge-signit"]'); if (signit) signit.disabled = !b.asrFinal;
  const start = $('[data-action="bridge-start"]'); if (start) start.disabled = !!b.live || b.busy;
  const s1 = $('[data-action="bridge-sign"]'); if (s1) s1.disabled = !(b.status === 'admitted' && !b.signing);
  const s2 = $('[data-action="bridge-sign-stop"]'); if (s2) s2.disabled = !(b.status === 'admitted' && b.signing);
  const hg = $('[data-action="bridge-hangup"]'); if (hg) hg.disabled = !b.live;
  const video = $('#bridge-video');
  if (video && b.live && b.live.stream && video.srcObject !== b.live.stream) { video.srcObject = b.live.stream; video.play().catch(() => {}); }
}

function bridgeStartSigning() {
  try { state.bridge.live.startSigning(); state.bridge.signing = true; updateBridgeLiveBits(); } catch (err) { state.bridge.error = errorText(err); }
}
function bridgeStopSigning() {
  try { state.bridge.live.stopSigning(); } catch (err) { state.bridge.error = errorText(err); }
  state.bridge.signing = false; updateBridgeLiveBits();
}
async function hangupBridge() {
  const old = state.bridge.live;
  state.bridge.live = null;
  state.bridge.status = 'idle';
  state.bridge.signing = false;
  if (old) { try { await old.hangup(); } catch { /* ignore */ } }
  if (state.view === 'bridge') renderBridge();
}

async function bridgeSpeak() {
  const text = state.bridge.slrFinal;
  if (!text) return;
  if (!keyIsLive()) { toast('TTS needs a Sign-Speak key.'); return; }
  try {
    state.bridge.error = '';
    const blob = await client().speech(text, { voice: state.settings.voice });
    const url = URL.createObjectURL(blob);
    state.bridge.audioUrl = url;
    const audio = $('#bridge-audio');
    if (audio) { audio.src = url; audio.hidden = false; await audio.play().catch(() => {}); }
    toast('Speaking the signed text…');
  } catch (err) {
    state.bridge.error = `TTS failed: ${errorText(err)}`;
    renderBridge();
  }
}

async function bridgeSignIt() {
  const text = state.bridge.asrFinal;
  if (!text) return;
  if (!keyIsLive()) { toast('The ASL avatar needs a Sign-Speak key.'); return; }
  state.bridge.avatarStatus = 'Sending to the avatar…';
  state.bridge.avatarUrl = '';
  renderBridge();
  try {
    const res = await ensureAsl(text, {
      onProgress: (g) => {
        state.bridge.avatarStatus = g && g.status ? `Avatar job: ${g.status}…` : 'Avatar job queued…';
        const s = $('#bridge-avatar-status'); if (s) s.textContent = state.bridge.avatarStatus;
      },
    });
    state.bridge.avatarUrl = res.url;
    state.bridge.avatarStatus = `ASL avatar · ${state.settings.avatar}`;
  } catch (err) {
    state.bridge.avatarStatus = `Avatar failed: ${errorText(err)}`;
  }
  renderBridge();
}

// ---- Settings dialog ------------------------------------------------------------------------

function openSettings() {
  const dlg = $('#settings-dialog');
  const s = state.settings;
  $('#set-key').value = s.apiKey || '';
  $('#set-model').value = s.model || 'iris.5.glance';
  $('#set-interim').value = s.interimModel || 'iris.5.glimpse';
  $('#set-avatar').value = s.avatar || 'v2-subject-1';
  $('#set-voice').value = s.voice || 'default-male';
  $('#set-continuous').checked = !!s.continuous;
  $('#set-asr').checked = s.asr !== false;
  $('#settings-status').textContent = keyIsLive() ? `Active key: ${keyKind()} · ${effectiveKey().slice(0, 10)}…` : 'No key yet — sample mode.';
  if (!dlg.open) dlg.showModal();
}

function saveSettingsFromForm() {
  const s = state.settings;
  s.apiKey = $('#set-key').value.trim();
  s.model = $('#set-model').value;
  s.interimModel = $('#set-interim').value;
  s.avatar = $('#set-avatar').value;
  s.voice = $('#set-voice').value;
  s.continuous = $('#set-continuous').checked;
  s.asr = $('#set-asr').checked;
  saveSettings(s);
  $('#settings-dialog').close();
  refresh();
  toast('Settings saved');
}

async function testKey() {
  const st = $('#settings-status');
  const keyInput = $('#set-key').value.trim();
  st.textContent = 'Testing…';
  try {
    const c = new SignSpeakClient({ apiKey: keyInput || effectiveKey(), base: CFG.apiBase });
    const models = await c.listModels();
    const arr = Array.isArray(models) ? models : (models.data || models.models || []);
    st.textContent = `✓ Key works — ${arr.length} model${arr.length === 1 ? '' : 's'} available${arr.length ? `: ${arr.slice(0, 4).map((m) => m.id || m.name || m).join(', ')}${arr.length > 4 ? ', …' : ''}` : ''}`;
  } catch (err) {
    st.textContent = `✗ ${errorText(err)}`;
  }
}

async function showUsage() {
  const st = $('#settings-status');
  st.textContent = 'Reading usage…';
  try {
    const keyInput = $('#set-key').value.trim();
    const c = new SignSpeakClient({ apiKey: keyInput || effectiveKey(), base: CFG.apiBase });
    const u = await c.getUsage();
    st.textContent = `Usage: ${JSON.stringify(u).slice(0, 480)}`;
  } catch (err) {
    st.textContent = `Usage: ${errorText(err)} (publishable keys cannot call /usage — that is expected)`;
  }
}

// ---- Event wiring ---------------------------------------------------------------------------

function bindEvents() {
  document.addEventListener('click', (ev) => {
    const tab = ev.target.closest('.tab');
    if (tab) { showView(tab.dataset.view); return; }
    const el = ev.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    const id = el.dataset.id;
    switch (action) {
      case 'go-board': ev.preventDefault(); showView('board'); break;
      case 'go-sign': showView('sign'); break;
      case 'open-settings': openSettings(); break;
      case 'dismiss-error': hideError(); break;
      case 'next-shift': nextShift(); break;

      case 'play-brief': playBriefAsl(); break;
      case 'play-asl': openItem(id, { autoplayAsl: true }); break;
      case 'open-item': openItem(id); break;
      case 'readback': openItem(id, { autoplayAsl: false }); break;
      case 'close-item': $('#item-dialog').close(); break;
      case 'gen-asl': generateItemAsl(id); break;
      case 'save-item-edit': saveItemEdit(id); break;
      case 'mark-fixed': markFixed(id); break;
      case 'delete-item': deleteItem(id); break;

      case 'rb-start': startReadback(id); break;
      case 'rb-stop': stopReadback(); break;
      case 'rb-confirm': confirmReadback(id); break;
      case 'rb-scripted': scriptedReadback(id); break;

      case 'live-start': startSignLive(); break;
      case 'live-stop': stopSignLive(); break;
      case 'live-hangup': hangupSign(); break;
      case 'sample-run': runSampleClip(); break;
      case 'upload-run': runUploadClip(); break;
      case 'use-typed': useTypedText(); break;
      case 'add-entry': addEntryFromSign(); break;

      case 'bridge-start': startBridge(); break;
      case 'bridge-sign': bridgeStartSigning(); break;
      case 'bridge-sign-stop': bridgeStopSigning(); break;
      case 'bridge-hangup': hangupBridge(); break;
      case 'bridge-speak': bridgeSpeak(); break;
      case 'bridge-signit': bridgeSignIt(); break;

      case 'save-settings': saveSettingsFromForm(); break;
      case 'test-key': testKey(); break;
      case 'show-usage': showUsage(); break;
      case 'reset-sample': {
        state.ledger = resetLedger();
        $('#settings-dialog').close();
        refresh();
        toast('Sample shift restored');
        break;
      }
      case 'clear-all': {
        state.ledger = clearLedger();
        $('#settings-dialog').close();
        refresh();
        toast('Board cleared');
        break;
      }
      default: break;
    }
  });

  // Tab keyboard navigation (left/right arrows).
  document.querySelector('.tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const tabs = $$('.tab');
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    showView(next.dataset.view);
  });

  window.addEventListener('hashchange', () => {
    const v = location.hash.replace('#', '');
    if (v && v !== state.view) showView(v, { updateHash: false });
  });

  // Close dialog on backdrop click.
  for (const dlg of $$('dialog')) {
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => {
      if (dlg.id === 'item-dialog' && state.readback.live) {
        try { state.readback.live.hangup(); } catch { /* ignore */ }
        state.readback.live = null;
      }
      if (dlg.id === 'item-dialog') refresh();
    });
  }
}

function nextShift() {
  state.ledger.currentShift += 1;
  saveLedger(state.ledger);
  refresh();
  toast(`Shift ${state.ledger.currentShift} started — every open item is carried over`);
}

function saveItemEdit(id) {
  const e = findEntry(id);
  if (!e) return;
  const title = $('#dlg-title').value.trim();
  const equipment = $('#dlg-equipment').value.trim();
  const severity = $('#dlg-severity').value;
  const status = $('#dlg-status').value;
  e.edited = { title, equipment, severity, status };
  Object.assign(e, { title, equipment, severity, status });
  saveLedger(state.ledger);
  toast('Item updated');
  $('#item-dialog').close();
  openItem(id);
  refresh();
}

function markFixed(id) {
  const e = findEntry(id);
  if (!e) return;
  e.status = 'fixed';
  e.edited = { ...(e.edited || {}), status: 'fixed' };
  saveLedger(state.ledger);
  $('#item-dialog').close();
  refresh();
  toast('Marked fixed — it leaves the open board');
}

function deleteItem(id) {
  const i = state.ledger.entries.findIndex((e) => e.id === id);
  if (i < 0) return;
  state.ledger.entries.splice(i, 1);
  saveLedger(state.ledger);
  $('#item-dialog').close();
  refresh();
  toast('Item deleted');
}

// ---- Boot ------------------------------------------------------------------------------------

function boot() {
  // Stale live sessions must never survive a reload.
  state.sign = freshSign();
  state.bridge = freshBridge();
  bindEvents();
  const initial = location.hash.replace('#', '') || 'board';
  showView(initial, { updateHash: false });
  if (state.view === 'board') renderBoard();
  if (keyIsLive() && keyKind() === 'secret') {
    showError('This demo page has a secret key configured. The Sign-Speak docs say secret keys must stay on a server — use a publishable key (s8k_pk_…) in a browser page.');
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
