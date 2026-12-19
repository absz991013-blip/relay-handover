// api.js — a small browser client for the Sign-Speak API (https://docs.sign-speak.com).
//
// Only the four things SignShift needs are here:
//   * files + /sign/translations   — a recorded ASL clip  -> English text   (IRIS 5)
//   * /sign/generations            — English text         -> ASL avatar video (slg)
//   * /audio/speech                — English text         -> spoken MP3      (TTS)
//   * /realtime/client_secrets     — a short-lived secret for a live IRIS 5 WebRTC session
// plus /models and /usage for the settings panel.
//
// Browser note: a static page must use a *publishable* key (s8k_pk_...). The Sign-Speak docs
// say publishable keys work on the same endpoints as secret keys except /usage, and that the
// API answers CORS requests from any origin. Never ship a secret key (s8k_sk_...) here.

export const DEFAULT_API_BASE = 'https://api.sign-speak.com/v1';

export class SignSpeakError extends Error {
  constructor(status, payload, headers) {
    const e = (payload && payload.error) || {};
    super(e.message || `Sign-Speak API returned HTTP ${status}`);
    this.name = 'SignSpeakError';
    this.status = status;
    this.code = e.code || `http_${status}`;
    this.type = e.type || '';
    this.param = e.param || null;
    this.requestId = (payload && payload.request_id) || (headers && headers.get && headers.get('request-id')) || '';
  }
  human() {
    const bits = [this.code];
    if (this.status) bits.push(`HTTP ${this.status}`);
    return `${bits.join(' · ')} — ${this.message}${this.requestId ? ` (request ${this.requestId})` : ''}`;
  }
}

export function uuid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class SignSpeakClient {
  constructor({ apiKey, base = DEFAULT_API_BASE } = {}) {
    this.apiKey = (apiKey || '').trim();
    this.base = base.replace(/\/$/, '');
  }

  get hasKey() {
    return this.apiKey.length > 0;
  }

  async request(path, { method = 'GET', headers = {}, json, body } = {}) {
    const h = { ...headers };
    if (this.apiKey) h.Authorization = `Bearer ${this.apiKey}`;
    let payload = body;
    if (json !== undefined) {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(json);
    }
    let res;
    try {
      res = await fetch(this.base + path, { method, headers: h, body: payload });
    } catch (err) {
      const e = new SignSpeakError(0, { error: { code: 'network_error', message: `Could not reach ${this.base}: ${err.message}` } });
      throw e;
    }
    if (!res.ok) {
      let p = null;
      try { p = await res.json(); } catch { /* not JSON */ }
      throw new SignSpeakError(res.status, p, res.headers);
    }
    return res;
  }

  async json(path, opts) {
    const res = await this.request(path, opts);
    return res.json();
  }

  // ---- Models / usage ---------------------------------------------------------------

  listModels(modality) {
    return this.json(`/models${modality ? `?modality=${encodeURIComponent(modality)}` : ''}`);
  }

  getUsage() {
    return this.json('/usage');
  }

  // ---- Files + translations (IRIS 5, batch) -----------------------------------------

  /** Upload a clip. Sign-Speak requires the `purpose` part to be sent before the `file` part. */
  async uploadFile(blob, filename = 'handover-clip.mp4') {
    const form = new FormData();
    form.append('purpose', 'input');
    form.append('file', blob, filename);
    return this.json('/files', { method: 'POST', body: form });
  }

  getFile(id) {
    return this.json(`/files/${encodeURIComponent(id)}`);
  }

  async waitFileReady(id, { interval = 1200, timeout = 120000, onTick } = {}) {
    const start = Date.now();
    for (;;) {
      const f = await this.getFile(id);
      if (f.status === 'ready') return f;
      if (f.status === 'rejected') {
        const msg = (f.error && f.error.message) || 'Sign-Speak rejected the file';
        throw new SignSpeakError(422, { error: { code: (f.error && f.error.code) || 'file_rejected', message: msg } });
      }
      if (Date.now() - start > timeout) throw new SignSpeakError(408, { error: { code: 'timeout', message: 'File is still processing; try again.' } });
      onTick && onTick(f);
      await sleep(interval);
    }
  }

  /** Translate an ASL video to English. `input` is {file_id}, {url} or {data, mime_type}. */
  async createTranslation({ model, input, hint, responseFormat = 'json' }) {
    const body = { model, input, response_format: responseFormat };
    if (hint) body.hint = hint;
    return this.json('/sign/translations', {
      method: 'POST',
      headers: { 'Idempotency-Key': uuid() },
      json: body,
    });
  }

  getTranslation(id) {
    return this.json(`/sign/translations/${encodeURIComponent(id)}`);
  }

  async waitTranslation(id, { interval = 1500, timeout = 240000, onTick } = {}) {
    const start = Date.now();
    for (;;) {
      const t = await this.getTranslation(id);
      onTick && onTick(t);
      if (t.status === 'completed') return t;
      if (t.status === 'failed' || t.status === 'canceled') {
        const msg = (t.error && t.error.message) || `Translation ${t.status}`;
        throw new SignSpeakError(500, { error: { code: (t.error && t.error.code) || t.status, message: msg } });
      }
      if (Date.now() - start > timeout) throw new SignSpeakError(408, { error: { code: 'timeout', message: 'Translation is taking longer than expected.' } });
      await sleep(interval);
    }
  }

  /** One call: upload (or take a URL) -> translate -> wait -> return the completed translation. */
  async translateClip({ blob, filename, url, model = 'iris.5.glance', hint, onStage }) {
    let input;
    if (blob) {
      onStage && onStage('uploading');
      const file = await this.uploadFile(blob, filename);
      const ready = await this.waitFileReady(file.id);
      input = { file_id: ready.id };
    } else {
      input = { url };
    }
    onStage && onStage('translating');
    const created = await this.createTranslation({ model, input, hint });
    onStage && onStage('waiting');
    return this.waitTranslation(created.id, { onTick: (t) => onStage && onStage(t.status, t) });
  }

  // ---- Sign language generation (avatar video) --------------------------------------

  async createGeneration({ model = 'slg.3.md', text, avatar = 'v2-subject-1', background = 'solid', backgroundColor = '#0B1220' }) {
    const body = { model, input: { text }, avatar };
    if (background && background !== 'original') {
      body.background = background;
      if (background === 'solid') body.background_color = backgroundColor;
    }
    return this.json('/sign/generations', {
      method: 'POST',
      headers: { 'Idempotency-Key': uuid() },
      json: body,
    });
  }

  getGeneration(id) {
    return this.json(`/sign/generations/${encodeURIComponent(id)}`);
  }

  async waitGeneration(id, { interval = 2000, timeout = 240000, onTick } = {}) {
    const start = Date.now();
    for (;;) {
      const g = await this.getGeneration(id);
      onTick && onTick(g);
      if (g.status === 'completed') return g;
      if (g.status === 'failed' || g.status === 'canceled') {
        const msg = (g.error && g.error.message) || `Generation ${g.status}`;
        throw new SignSpeakError(500, { error: { code: (g.error && g.error.code) || g.status, message: msg } });
      }
      if (Date.now() - start > timeout) throw new SignSpeakError(408, { error: { code: 'timeout', message: 'Avatar generation is taking longer than expected.' } });
      await sleep(interval);
    }
  }

  // ---- Text to speech -----------------------------------------------------------------

  async speech(text, { voice = 'default-male', language = 'en' } = {}) {
    const res = await this.request('/audio/speech', {
      method: 'POST',
      json: { input: text, voice, language },
    });
    return res.blob();
  }

  // ---- Real-time ----------------------------------------------------------------------

  /**
   * Mint a one-session client secret for WebRTC. `session` is the RealtimeSessionConfig
   * (modalities + slr / asr settings). Preview features need the Sign-Speak-Beta header.
   */
  async mintClientSecret(session, beta = null) {
    const headers = {};
    if (beta) headers['Sign-Speak-Beta'] = beta;
    return this.json('/realtime/client_secrets', { method: 'POST', headers, json: { session } });
  }
}

/** Pull a readable message out of anything thrown. */
export function errorText(err) {
  if (err instanceof SignSpeakError) return err.human();
  return err && err.message ? err.message : String(err);
}
