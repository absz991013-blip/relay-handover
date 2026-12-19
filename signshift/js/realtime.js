// realtime.js — one live Sign-Speak session over WebRTC, as the API docs describe it
// (docs.sign-speak.com/guides/realtime).
//
// Flow: our server-side key is never in the page — the page asks the API for a one-session
// client secret with its key, then opens the call straight from the browser with that secret.
// Media goes over WebRTC tracks; JSON events go both ways on the `sign-speak-events` data
// channel (`slr.start`, `slr.stop`, `slr.transcript.delta`, `slr.transcript.done`, ...).

import { SignSpeakError, uuid } from './api.js';

const PREVIEW_KEYS = ['continuous', 'eagerness', 'sign_activity_detection', 'hotsign'];

function stripPreview(config) {
  const out = JSON.parse(JSON.stringify(config));
  if (out.slr) {
    for (const k of PREVIEW_KEYS) delete out.slr[k];
  }
  return out;
}

export class RealtimeSession {
  /**
   * @param {object} opts
   * @param {import('./api.js').SignSpeakClient} opts.client
   * @param {object} opts.config   RealtimeSessionConfig ({modalities, slr:{...}, asr:{...}})
   * @param {string|null} opts.beta  Value for the Sign-Speak-Beta header, e.g. 'slr-continuous'
   * @param {(state: string, detail?: any) => void} opts.onState
   * @param {(event: object) => void} opts.onEvent
   */
  constructor({ client, config, beta = null, onState, onEvent }) {
    this.client = client;
    this.config = config;
    this.beta = beta;
    this.onState = onState;
    this.onEvent = onEvent;
    this.pc = null;
    this.dc = null;
    this.stream = null;
    this.callUrl = null;
    this.clientSecret = null;
    this.pending = [];
    this.state = 'idle';
    this.betaUsed = null;
    this.session = null;
    this.usageSeconds = 0;
  }

  _setState(state, detail) {
    this.state = state;
    if (this.onState) this.onState(state, detail);
  }

  _emit(ev) {
    if (this.onEvent) this.onEvent(ev);
  }

  /** Mint the session secret, open the camera and attach the call. Resolves when the SDP answer is set. */
  async start({ videoEl } = {}) {
    this._setState('minting');
    let mint;
    try {
      mint = await this.client.mintClientSecret(this.config, this.beta);
      this.betaUsed = this.beta;
    } catch (err) {
      // A preview header this account cannot use yet — fall back to the plain config once.
      if (this.beta && err instanceof SignSpeakError && (err.status === 400 || err.status === 403)) {
        mint = await this.client.mintClientSecret(stripPreview(this.config), null);
        this.betaUsed = null;
        this._emit({ type: 'note', note: 'beta_unavailable', detail: err.code });
      } else {
        throw err;
      }
    }
    this.clientSecret = mint.client_secret.value;
    this.session = mint.session || this.config;

    const wantMic = (this.config.modalities || []).includes('asr');
    this._setState('camera');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: wantMic ? { echoCancellation: true, noiseSuppression: true } : false,
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } },
    });
    if (videoEl) {
      videoEl.srcObject = this.stream;
      videoEl.muted = true;
      videoEl.playsInline = true;
      try { await videoEl.play(); } catch { /* autoplay is best-effort */ }
    }

    const iceServers = (mint.ice_servers && mint.ice_servers.length)
      ? mint.ice_servers
      : [{ urls: 'stun:stun.cloudflare.com:3478' }];
    this.pc = new RTCPeerConnection({ iceServers });
    this.dc = this.pc.createDataChannel('sign-speak-events');
    this.dc.onmessage = (e) => this._onMessage(e.data);
    this.dc.onclose = () => { if (this.state !== 'closed' && this.state !== 'ended') this._setState('channel_closed'); };

    // The server reads the first media section as audio and the second as video.
    if (wantMic) {
      this.stream.getAudioTracks().forEach((t) => this.pc.addTrack(t, this.stream));
    } else {
      this.pc.addTransceiver('audio');
    }
    this.stream.getVideoTracks().forEach((t) => this.pc.addTrack(t, this.stream));

    this.pc.onicecandidate = ({ candidate }) => {
      this.pending.push(candidate);
      if (this.callUrl) this._trickle();
    };
    this.pc.onconnectionstatechange = () => {
      if (this.pc && (this.pc.connectionState === 'failed' || this.pc.connectionState === 'disconnected')) {
        this._setState('connection_' + this.pc.connectionState);
      }
    };

    await this.pc.setLocalDescription(await this.pc.createOffer());
    this._setState('calling');
    const res = await fetch(`${this.client.base}/realtime/calls`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.clientSecret}`, 'Content-Type': 'application/sdp' },
      body: this.pc.localDescription.sdp,
    });
    if (res.status !== 201) {
      let payload = null;
      try { payload = await res.json(); } catch { /* ignore */ }
      throw new SignSpeakError(res.status, payload, res.headers);
    }
    const loc = res.headers.get('Location');
    this.callUrl = new URL(loc, this.client.base).toString();
    await this.pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
    this._trickle();
    this._setState('waiting');
  }

  _trickle() {
    if (!this.pending.length || !this.callUrl) return;
    const byMid = new Map();
    let done = false;
    for (const c of this.pending.splice(0)) {
      if (!c || !c.candidate) { done = true; continue; }
      if (!byMid.has(c.sdpMid)) byMid.set(c.sdpMid, []);
      byMid.get(c.sdpMid).push(`a=${c.candidate}`);
    }
    const lines = [];
    for (const [mid, candidates] of byMid) {
      const kind = this.pc.getTransceivers().find((t) => t.mid === mid)?.receiver.track?.kind || 'audio';
      lines.push(`m=${kind} 9 UDP/TLS/RTP/SAVPF 0`, `a=mid:${mid}`, ...candidates);
    }
    if (done) lines.push('a=end-of-candidates');
    if (!lines.length) return;
    fetch(this.callUrl, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${this.clientSecret}`, 'Content-Type': 'application/trickle-ice-sdpfrag' },
      body: lines.join('\r\n') + '\r\n',
    }).catch(() => {});
  }

  _onMessage(raw) {
    let ev;
    try { ev = JSON.parse(raw); } catch { return; }
    if (ev.type === 'session.waiting') this._setState('waiting', ev.queue_position);
    if (ev.type === 'session.admitted') this._setState('admitted', ev.session);
    if (ev.type === 'session.ended') this._setState('ended', ev.reason);
    if (ev.type === 'usage.update' && ev.usage) this.usageSeconds = ev.usage.input_seconds || this.usageSeconds;
    if (ev.type === 'error') {
      const fatal = ev.fatal === true || (ev.error && ev.error.fatal === true);
      if (fatal) this._setState('error', ev);
    }
    this._emit(ev);
  }

  _send(event) {
    if (!this.dc || this.dc.readyState !== 'open') throw new Error('Live session is not ready yet.');
    this.dc.send(JSON.stringify({ event_id: uuid(), ...event }));
  }

  startSigning(prerollFrames) {
    const ev = { type: 'slr.start' };
    if (prerollFrames) ev.preroll_frames = prerollFrames;
    this._send(ev);
  }

  stopSigning() {
    this._send({ type: 'slr.stop' });
  }

  asrMute() { this._send({ type: 'asr.mute' }); }
  asrUnmute() { this._send({ type: 'asr.unmute' }); }
  renderAvatar(text) { this._send({ type: 'slg.render', text }); }

  async hangup() {
    const wasOpen = this.callUrl && this.clientSecret;
    try {
      if (wasOpen) {
        await fetch(this.callUrl, { method: 'DELETE', headers: { Authorization: `Bearer ${this.clientSecret}` } });
      }
    } catch { /* the call may already be gone */ }
    try { if (this.dc) this.dc.close(); } catch { /* ignore */ }
    try { if (this.pc) this.pc.close(); } catch { /* ignore */ }
    try { if (this.stream) this.stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    this.callUrl = null;
    this._setState('closed');
  }
}
