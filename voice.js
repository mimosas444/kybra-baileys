// Moteur vocal de Kybra : notes vocales gratuites et transcription des vocaux recus.
// Edge TTS (voix Microsoft gratuites, sans cle) en principal, Gemini TTS en secours.
import edgeTtsPkg from '@andresaya/edge-tts';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { downloadMediaMessage } from 'baileys';
import { DAILY_VOICE_LIMIT, TZ_OFFSET_H } from './config.js';
import { getUsage, bumpUsage, getKV } from './store.js';

const { EdgeTTS } = edgeTtsPkg;

const vlog = [];
function vNote(m) {
  vlog.push(new Date().toISOString() + ' ' + String(m).slice(0, 160));
  if (vlog.length > 40) vlog.shift();
}
export function voiceDiag() { return vlog.slice(-12); }

const _ENV_VOICE = process.env.VOICE_EDGE_NAME;
const _ENV_VOICE_BIS = process.env.VOICE_EDGE_NAME_2;
const _BAD_FR = /^fr-FR-(Henri|Denise|Eloise|RemyMultilingual|VivienneMultilingual)/i;
// Les voix fr-FR d'Edge retombent toutes sur Yves/Yvette (bug Microsoft dec. 2026) : on prend des voix fr-BE/fr-CH plus naturelles.
const VOICE_EDGE = (_ENV_VOICE && !_BAD_FR.test(_ENV_VOICE)) ? _ENV_VOICE : 'fr-BE-GerardNeural';
const VOICE_EDGE_BIS = (_ENV_VOICE_BIS && !_BAD_FR.test(_ENV_VOICE_BIS)) ? _ENV_VOICE_BIS : 'fr-CH-FabriceNeural';
const VOICE_GEMINI = process.env.VOICE_GEMINI_NAME || 'Puck';
const GEMINI_TTS_MODELS = Array.from(new Set([
  process.env.GEMINI_TTS_MODEL || '',
  'gemini-2.5-flash-preview-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-3.8-flash-tts',
].filter(Boolean)));
const GROQ_KEYS = [process.env.GROQ_API_KEY, process.env.GROQ_API_KEY_2].filter(Boolean);
const WHISPER_MODELS = ['whisper-large-v3-turbo', 'whisper-large-v3'];
async function cfCreds() {
  let acc = process.env.CLOUDFLARE_ACCOUNT_ID;
  let tok = process.env.CLOUDFLARE_API_TOKEN;
  if (!acc) { try { acc = await getKV('cf:account_id'); } catch (e) {} }
  if (!tok) { try { tok = await getKV('cf:api_token'); } catch (e) {} }
  if (acc && tok) { process.env.CLOUDFLARE_ACCOUNT_ID = acc; process.env.CLOUDFLARE_API_TOKEN = tok; }
  return { acc, tok };
}


async function kvCred(envName, kvKey) {
  let v = process.env[envName];
  if (!v) { try { v = await getKV(kvKey); } catch (e) {} }
  if (v) { process.env[envName] = v; return String(v); }
  return '';
}

function dgTranscript(j) {
  try {
    const ch = j && j.results && j.results.channels && j.results.channels[0];
    const alt = ch && ch.alternatives && ch.alternatives[0];
    let text = String((alt && alt.transcript) || '').trim();
    if (text && !/[.!?…]$/.test(text)) text += '.';
    return text;
  } catch (e) { return ''; }
}

// Deepgram Nova-3 : credit gratuit ~700 h, sans carte. Pas de creole dedie : mode multi fr/en.
async function dgTranscribe(buf, mime) {
  const key = await kvCred('DEEPGRAM_API_KEY', 'deepgram:api_key');
  if (!key) return { skip: true };
  const qs = new URLSearchParams({ model: 'nova-3', smart_format: 'true', punctuate: 'true', language: 'multi', mip_opt_out: 'true' });
  qs.append('language_hint', 'fr');
  qs.append('language_hint', 'en');
  const r = await fetch('https://api.deepgram.com/v1/listen?' + qs.toString(), {
    method: 'POST',
    headers: { Authorization: 'Token ' + key, 'Content-Type': mime || 'audio/ogg' },
    body: buf,
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) return { error: 'http ' + r.status };
  const j = await r.json();
  const text = dgTranscript(j);
  if (!text) return { error: 'vide' };
  const ch = j && j.results && j.results.channels && j.results.channels[0];
  const lang = (j && j.results && (j.results.languages || []).join(',')) || (ch && ch.detected_language) || '';
  return { text, lang };
}

// AssemblyAI : 185 h offertes, sans carte. Upload brut puis sondage du transcript.
async function aaiTranscribe(buf, mime) {
  const key = await kvCred('ASSEMBLYAI_API_KEY', 'assemblyai:api_key');
  if (!key) return { skip: true };
  const up = await fetch('https://api.assemblyai.com/v2/upload', {
    method: 'POST',
    headers: { authorization: key, 'Content-Type': 'application/octet-stream' },
    body: buf,
    signal: AbortSignal.timeout(60000),
  });
  if (!up.ok) return { error: 'upload http ' + up.status };
  const uj = await up.json();
  const audioUrl = uj && uj.upload_url;
  if (!audioUrl) return { error: 'upload url absent' };
  const cr = await fetch('https://api.assemblyai.com/v2/transcript', {
    method: 'POST',
    headers: { authorization: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ audio_url: audioUrl, language_detection: true, punctuate: true }),
    signal: AbortSignal.timeout(30000),
  });
  if (!cr.ok) return { error: 'create http ' + cr.status };
  const cj = await cr.json();
  const id = cj && cj.id;
  if (!id) return { error: 'id absent' };
  const deadline = Date.now() + 75000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    const pr = await fetch('https://api.assemblyai.com/v2/transcript/' + encodeURIComponent(id), {
      headers: { authorization: key },
      signal: AbortSignal.timeout(20000),
    });
    if (!pr.ok) return { error: 'poll http ' + pr.status };
    const pj = await pr.json();
    if (pj.status === 'completed') {
      const txt = String(pj.text || '').trim();
      return txt ? { text: txt, lang: pj.language_code || '' } : { error: 'vide' };
    }
    if (pj.status === 'error') return { error: 'api ' + String(pj.error || '').slice(0, 80) };
  }
  return { error: 'timeout' };
}


function cleanSpeech(text) {
  let s = String(text || '');
  try { s = s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, ' '); } catch (e) {}
  return s
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_~#\u0060>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 800);
}

// Detection rapide du creole haitien (pour choisir une vraie voix creole).
function looksCreole(text) {
  const t = String(text || '').toLowerCase();
  return /(bonjou|koman|mwen|nou|krey[oò]l|m[eè]si|tanpri|pral|pap|diri|manje|zanmi|tout moun|av[eè]k|epi|sispann|ou ye|mwen se|pa gen|m gen|ki jan|byen|zaf[eè]|pitit|fanmi|kay|soti|rive|ale|vini)/.test(t);
}

// ---------- MMS-TTS hat : vraie voix creole haitienne gratuite via Hugging Face Space ----------
async function ttsMmsCreole(text) {
  try {
    const r = await fetch('https://dpc-mmstts.hf.space/api/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [String(text).slice(0, 700), 'Haitian Creole (hat)'] }),
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok) { vNote('mms http ' + r.status); return null; }
    const j = await r.json();
    const d0 = Array.isArray(j.data) ? j.data[0] : null;
    const name = (d0 && (d0.name || d0.path || d0.url)) || (typeof d0 === 'string' ? d0 : '');
    if (!name) { vNote('mms sans fichier'); return null; }
    let url = String(name);
    if (!/^https?:/i.test(url)) url = 'https://dpc-mmstts.hf.space/file=' + (url.startsWith('/') ? url : '/' + url);
    const ares = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!ares.ok) { vNote('mms fichier http ' + ares.status); return null; }
    const buf = Buffer.from(await ares.arrayBuffer());
    if (buf.length < 800) { vNote('mms audio vide'); return null; }
    return { buf, mime: 'audio/wav' };
  } catch (e) { vNote('mms err ' + e.message); return null; }
}

// ---------- ffmpeg : conversion en OGG Opus pour les vraies notes vocales WhatsApp ----------
let _ffmpegPath;
async function ffmpegBin() {
  if (_ffmpegPath !== undefined) return _ffmpegPath;
  if (process.env.FFMPEG_PATH) { _ffmpegPath = process.env.FFMPEG_PATH; return _ffmpegPath; }
  try {
    const mod = await import('ffmpeg-static');
    const p = mod && (mod.default || mod);
    if (typeof p === 'string' && p && fs.existsSync(p)) { _ffmpegPath = p; return p; }
  } catch (e) {}
  for (const cand of ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/bin/ffmpeg']) {
    if (fs.existsSync(cand)) { _ffmpegPath = cand; return cand; }
  }
  _ffmpegPath = 'ffmpeg';
  return _ffmpegPath;
}

function runFfmpeg(bin, args, input) {
  return new Promise((resolve) => {
    let out = [];
    let err = '';
    let done = false;
    let timer = null;
    const finish = (val) => { if (done) return; done = true; if (timer) clearTimeout(timer); resolve(val); };
    let child;
    try { child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return resolve(null); }
    timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) {} finish(null); }, 25000);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => { err += d.toString(); if (err.length > 400) err = err.slice(-400); });
    child.on('error', () => finish(null));
    child.on('close', (code) => {
      const buf = Buffer.concat(out);
      if (code === 0 && buf.length > 800 && buf.slice(0, 4).toString() === 'OggS') return finish(buf);
      vNote('ffmpeg echec code ' + code + ' ' + err.slice(0, 120).replace(/\s+/g, ' '));
      finish(null);
    });
    try { child.stdin.on('error', () => {}); child.stdin.end(input); } catch (e) { finish(null); }
  });
}

async function toOggOpus(src) {
  const bin = await ffmpegBin();
  const common = ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-map_metadata', '-1', '-ac', '1', '-ar', '48000'];
  const tail = ['-b:a', '32k', '-application', 'voip', '-f', 'ogg', 'pipe:1'];
  let ogg = await runFfmpeg(bin, common.concat(['-c:a', 'libopus'], tail), src);
  if (ogg) return ogg;
  ogg = await runFfmpeg(bin, common.concat(['-c:a', 'opus', '-strict', '-2'], tail), src);
  return ogg || null;
}

// ---------- animation "enregistrement audio..." maintenue jusqu'a l'envoi ----------
function startRecording(sock, jid) {
  let stopped = false;
  let timer = null;
  let inflight = Promise.resolve();
  const ping = () => {
    if (stopped) return;
    inflight = (async () => {
      try { await sock.sendPresenceUpdate('recording', jid); } catch (e) {}
      if (!stopped) timer = setTimeout(ping, 3000);
    })();
  };
  ping();
  return async () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    try { await inflight; } catch (e) {}
    try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}
  };
}

// ---------- Edge TTS (gratuit, sans cle) ----------
async function ttsEdge(text, voice, format) {
  try {
    const tts = new EdgeTTS({ timeout: 20000 });
    const res = await tts.generate(text, voice, { outputFormat: format, rate: 0 });
    const buf = res && res.audio ? Buffer.from(res.audio) : null;
    if (!buf || buf.length < 600) { vNote('edge vide ' + format); return null; }
    return buf;
  } catch (e) {
    vNote('edge ' + voice + ' ' + format + ' : ' + e.message);
    return null;
  }
}

// ---------- Gemini TTS (cle Gemini deja en place) ----------
function wavFromPcm(pcm, sampleRate) {
  const rate = Number(sampleRate) || 24000;
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function ttsGemini(text) {
  const keys = [process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY_2].filter(Boolean);
  if (!keys.length) return null;
  for (const model of GEMINI_TTS_MODELS) {
    for (const key of keys) {
      try {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: (looksCreole(text) ? 'Lis ce texte en creole haitien, avec une voix naturelle, chaleureuse et detendue, comme un ami sur WhatsApp : ' : 'Lis ce texte avec une voix naturelle, chaleureuse et detendue, comme un ami sur WhatsApp : ') + text }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE_GEMINI } } },
            },
          }),
          signal: AbortSignal.timeout(30000),
        });
        if (!r.ok) { vNote('gemini ' + r.status + ' ' + model); continue; }
        const j = await r.json();
        const cand = (j.candidates || [])[0] || {};
        const part = ((cand.content || {}).parts || [])[0] || {};
        const inl = part.inlineData || part.inline_data;
        if (!inl || !inl.data) { vNote('gemini vide ' + model); continue; }
        const mime = String(inl.mimeType || inl.mime_type || 'audio/L16;rate=24000');
        const pcm = Buffer.from(inl.data, 'base64');
        if (pcm.length < 500) continue;
        const rate = Number((mime.match(/rate=(\d+)/) || [])[1] || 24000);
        return { buf: wavFromPcm(pcm, rate), mime: 'audio/wav' };
      } catch (e) { vNote('gemini err ' + e.message); }
    }
  }
  return null;
}

// ---------- synthese : Edge OGG Opus -> Gemini -> Edge MP3 ----------
export async function synthesizeVoice(rawText) {
  const text = cleanSpeech(rawText);
  if (!text) return null;
  let raw = null;
  let provider = '';
  let srcMime = '';
  // 0) Gemini TTS (voix naturelle) si la cle Gemini le permet
  if (!raw) {
    const g = await ttsGemini(text);
    if (g) { raw = g.buf; provider = 'gemini-tts'; srcMime = g.mime; }
  }
  // 1) Creole haitien authentique : MMS-TTS hat (gratuit, HF Space)
  if (!raw && looksCreole(text)) {
    const m = await ttsMmsCreole(text);
    if (m) { raw = m.buf; provider = 'mms-creole'; srcMime = m.mime; }
  }
  // 2) Edge TTS en MP3 haute qualite (voix fr-BE/fr-CH, les fr-FR etant degradees), puis OGG Opus
  if (!raw) {
    for (const voice of [VOICE_EDGE, VOICE_EDGE_BIS]) {
      if (!voice) continue;
      const buf = await ttsEdge(text, voice, 'audio-24khz-96kbitrate-mono-mp3');
      if (buf && buf.length > 800) { raw = buf; provider = 'edge-tts:' + voice; srcMime = 'audio/mpeg'; break; }
    }
  }
  // 3) Dernier recours Edge en WebM Opus
  if (!raw) {
    for (const voice of [VOICE_EDGE, VOICE_EDGE_BIS]) {
      if (!voice) continue;
      const buf = await ttsEdge(text, voice, 'webm-24khz-16bit-mono-opus');
      if (buf && buf.length > 800) { raw = buf; provider = 'edge-webm:' + voice; srcMime = 'audio/webm'; break; }
    }
  }
  if (!raw) { vNote('aucun moteur vocal disponible'); return null; }
  const ogg = await toOggOpus(raw);
  if (ogg) {
    vNote('ogg ok ' + ogg.length + 'o via ' + provider);
    return { buf: ogg, mime: 'audio/ogg; codecs=opus', ptt: true, provider: provider + '+ogg' };
  }
  vNote('vocal brut sans conversion ' + provider + ' ' + raw.length + 'o');
  return { buf: raw, mime: srcMime, ptt: false, provider };
}
// ---------- envoi d une note vocale avec quota quotidien ----------
export async function generateAndSendVoice(sock, jid, rawText, quoted) {
  const text = cleanSpeech(rawText);
  if (!text) return false;
  const isGroup = String(jid || '').endsWith('@g.us');
  const fromMsg = quoted && quoted.key ? quoted : null;
  const userId = (isGroup && fromMsg && (fromMsg.key.participant || fromMsg.key.senderPn || fromMsg.key.participantPn)) || jid;
  const day = new Date(Date.now() - TZ_OFFSET_H * 3600 * 1000).toISOString().slice(0, 10);
  let usage = { tokens: 0, images: 0, voices: 0 };
  try { usage = await getUsage(day, userId); } catch (e) {}
  if (Number(usage.voices || 0) >= DAILY_VOICE_LIMIT) {
    await sock.sendMessage(jid, { text: '🎙️ Tu as utilisé tes ' + DAILY_VOICE_LIMIT + ' notes vocales du jour. La limite se remet à zéro à minuit, on reprend demain.' }, quoted ? { quoted } : undefined).catch(() => {});
    vNote('quota vocal atteint ' + userId + ' ' + usage.voices);
    return true;
  }
  // animation WhatsApp "enregistrement d'audio..." maintenue jusqu'a l'envoi reel
  const stopRecording = startRecording(sock, jid);
  try {
    const out = await synthesizeVoice(text);
    if (!out) {
      vNote('echec vocal pour ' + userId);
      return false;
    }
    try {
      await sock.sendMessage(jid, { audio: out.buf, mimetype: out.mime, ptt: out.ptt }, quoted ? { quoted } : undefined);
      try { await bumpUsage(day, userId, 'voices', 1); } catch (e) {}
      vNote('vocal envoye via ' + out.provider + ' pour ' + userId + ' (' + out.buf.length + 'o)');
      return true;
    } catch (e) {
      vNote('envoi vocal echoue ' + e.message);
      return false;
    }
  } finally {
    await stopRecording();
  }
}
// ---------- ecoute des vocaux recus (Groq Whisper, gratuit) ----------
function unwrapVoice(msg) {
  let cur = (msg && msg.message) || {};
  for (let i = 0; i < 4; i++) {
    const inner =
      (cur.ephemeralMessage && cur.ephemeralMessage.message) ||
      (cur.viewOnceMessage && cur.viewOnceMessage.message) ||
      (cur.viewOnceMessageV2 && cur.viewOnceMessageV2.message) ||
      (cur.viewOnceMessageV2Extension && cur.viewOnceMessageV2Extension.message) ||
      (cur.documentWithCaptionMessage && cur.documentWithCaptionMessage.message) ||
      (cur.editedMessage && cur.editedMessage.message);
    if (!inner) break;
    cur = inner;
  }
  return cur;
}

export async function transcribeVoice(sock, msg) {
  const t0 = Date.now();
  const inner = unwrapVoice(msg);
  const am = (inner && inner.audioMessage) || {};
  const dur = Number(am.seconds) || 0;
  if (dur > 600) return { error: 'vocal trop long' };
  let buf = null;
  try {
    buf = await downloadMediaMessage(msg, 'buffer', {}, { logger: undefined, reuploadRequest: sock.updateMediaMessage });
  } catch (e) { vNote('whisper telechargement : ' + e.message); return { error: 'download: ' + e.message }; }
  if (!buf || buf.length < 100) return { error: 'audio vide' };
  if (buf.length > 24 * 1024 * 1024) return { error: 'vocal trop lourd' };
  const mime = String(am.mimetype || 'audio/ogg');
  const prompt = "Conversation WhatsApp en francais, creole haitien ou anglais. Kybra, Kenny, WebNote, rappel.";
  // 1) Groq Whisper (tres rapide, quota gratuit par jour)
  for (const model of WHISPER_MODELS) {
    for (const key of GROQ_KEYS) {
      try {
        const form = new FormData();
        form.append('file', new Blob([buf], { type: mime }), 'vocal.ogg');
        form.append('model', model);
        form.append('response_format', 'json');
        form.append('temperature', '0');
        form.append('prompt', prompt);
        const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + key },
          body: form,
          signal: AbortSignal.timeout(45000),
        });
        if (!r.ok) {
          vNote('whisper http ' + r.status + ' ' + model);
          if (r.status === 400 || r.status === 404) break;
          continue;
        }
        const j = await r.json();
        const text = String((j && j.text) || '').trim();
        if (text) { vNote('whisper ok ' + model + ' ' + (Date.now() - t0) + 'ms'); return { text, ms: Date.now() - t0, model }; }
      } catch (e) { vNote('whisper err ' + e.message); }
    }
  }
  // 2) Cloudflare Workers AI Whisper : ~214 minutes/jour avec le quota gratuit de neurones
  try {
    const { acc, tok } = await cfCreds();
    if (acc && tok) {
      const r = await fetch('https://api.cloudflare.com/client/v4/accounts/' + acc + '/ai/run/@cf/openai/whisper-large-v3-turbo', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify({ audio: buf.toString('base64'), task: 'transcribe', initial_prompt: prompt, vad_filter: true }),
        signal: AbortSignal.timeout(60000),
      });
      if (r.ok) {
        const j = await r.json();
        const text = String((j && j.result && j.result.text) || '').trim();
        if (text) { vNote('whisper ok cloudflare ' + (Date.now() - t0) + 'ms'); return { text, ms: Date.now() - t0, model: 'cloudflare-whisper' }; }
        vNote('whisper cloudflare vide');
      } else { vNote('whisper http ' + r.status + ' cloudflare'); }
    }
  } catch (e) { vNote('whisper err cloudflare ' + e.message); }
  // 3) OVH AI Endpoints Whisper : anonyme, 2 requetes/min, 10 Mo et 60 s max
  if (buf.length <= 10 * 1024 * 1024 && (!dur || dur <= 60)) {
    try {
      const form = new FormData();
      form.append('file', new Blob([buf], { type: mime }), 'vocal.ogg');
      form.append('model', 'whisper-large-v3');
      form.append('temperature', '0');
      form.append('response_format', 'json');
      form.append('prompt', prompt);
      const r = await fetch('https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/audio/transcriptions', {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: form,
        signal: AbortSignal.timeout(45000),
      });
      if (r.ok) {
        const j = await r.json();
        const text = String((j && j.text) || '').trim();
        if (text) { vNote('whisper ok ovh ' + (Date.now() - t0) + 'ms'); return { text, ms: Date.now() - t0, model: 'ovh-whisper' }; }
        vNote('whisper ovh vide');
      } else { vNote('whisper http ' + r.status + ' ovh'); }
    } catch (e) { vNote('whisper err ovh ' + e.message); }
  }
  // 4) Deepgram Nova-3 : ~700 h de credit gratuit, sans carte
  try {
    const dg = await dgTranscribe(buf, mime);
    if (dg && dg.text) { vNote('whisper ok deepgram ' + (Date.now() - t0) + 'ms' + (dg.lang ? ' ' + dg.lang : '')); return { text: dg.text, ms: Date.now() - t0, model: 'deepgram-nova3' }; }
    if (dg && dg.error) vNote('whisper deepgram ' + dg.error);
  } catch (e) { vNote('whisper err deepgram ' + e.message); }
  // 5) AssemblyAI : 185 h offertes, sans carte (upload + sondage)
  try {
    const aa = await aaiTranscribe(buf, mime);
    if (aa && aa.text) { vNote('whisper ok assemblyai ' + (Date.now() - t0) + 'ms' + (aa.lang ? ' ' + aa.lang : '')); return { text: aa.text, ms: Date.now() - t0, model: 'assemblyai' }; }
    if (aa && aa.error) vNote('whisper assemblyai ' + aa.error);
  } catch (e) { vNote('whisper err assemblyai ' + e.message); }
  return { error: 'transcription impossible' };
}
