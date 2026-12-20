// Moteur vocal de Kybra : notes vocales gratuites et transcription des vocaux recus.
// Edge TTS (voix Microsoft gratuites, sans cle) en principal, Gemini TTS en secours.
import edgeTtsPkg from '@andresaya/edge-tts';
import { downloadMediaMessage } from 'baileys';
import { DAILY_VOICE_LIMIT, TZ_OFFSET_H } from './config.js';
import { getUsage, bumpUsage } from './store.js';

const { EdgeTTS } = edgeTtsPkg;

const vlog = [];
function vNote(m) {
  vlog.push(new Date().toISOString() + ' ' + String(m).slice(0, 160));
  if (vlog.length > 40) vlog.shift();
}
export function voiceDiag() { return vlog.slice(-12); }

const VOICE_EDGE = process.env.VOICE_EDGE_NAME || 'fr-FR-HenriNeural';
const VOICE_EDGE_BIS = process.env.VOICE_EDGE_NAME_2 || 'fr-FR-DeniseNeural';
const VOICE_GEMINI = process.env.VOICE_GEMINI_NAME || 'Puck';
const GEMINI_TTS_MODELS = Array.from(new Set([
  process.env.GEMINI_TTS_MODEL || '',
  'gemini-2.5-flash-preview-tts',
  'gemini-3.1-flash-tts-preview',
  'gemini-3.8-flash-tts',
].filter(Boolean)));
const GROQ_KEYS = [process.env.GROQ_API_KEY, process.env.GROQ_API_KEY_2].filter(Boolean);
const WHISPER_MODELS = ['whisper-large-v3-turbo', 'whisper-large-v3'];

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

// ---------- Edge TTS (gratuit, sans cle) ----------
async function ttsEdge(text, voice, format) {
  try {
    const tts = new EdgeTTS({ timeout: 20000 });
    const res = await tts.generate(text, voice, { outputFormat: format, rate: 6 });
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
            contents: [{ role: 'user', parts: [{ text: 'Lis ce texte avec un ton naturel et detendu, comme un pote sur WhatsApp : ' + text }] }],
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
  for (const voice of [VOICE_EDGE, VOICE_EDGE_BIS]) {
    if (!voice) continue;
    const buf = await ttsEdge(text, voice, 'ogg-24khz-16bit-mono-opus');
    if (buf && buf.slice(0, 4).toString() === 'OggS') {
      vNote('edge ogg ok ' + voice + ' ' + buf.length + 'o');
      return { buf, mime: 'audio/ogg; codecs=opus', ptt: true, provider: 'edge-ogg:' + voice };
    }
  }
  const g = await ttsGemini(text);
  if (g) { vNote('gemini ok ' + g.buf.length + 'o'); return { buf: g.buf, mime: g.mime, ptt: false, provider: 'gemini-tts' }; }
  const mp3 = await ttsEdge(text, VOICE_EDGE, 'audio-24khz-48kbitrate-mono-mp3');
  if (mp3) { vNote('edge mp3 ok ' + mp3.length + 'o'); return { buf: mp3, mime: 'audio/mpeg', ptt: false, provider: 'edge-mp3' }; }
  vNote('aucun moteur vocal disponible');
  return null;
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
  // animation WhatsApp "enregistrement d'audio..." pendant la creation du vocal
  try { await sock.sendPresenceUpdate('recording', jid); } catch (e) {}
  const out = await synthesizeVoice(text);
  if (!out) {
    vNote('echec vocal pour ' + userId);
    try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}
    return false;
  }
  try {
    await sock.sendMessage(jid, { audio: out.buf, mimetype: out.mime, ptt: out.ptt }, quoted ? { quoted } : undefined);
    try { await bumpUsage(day, userId, 'voices', 1); } catch (e) {}
    vNote('vocal envoye via ' + out.provider + ' pour ' + userId + ' (' + out.buf.length + 'o)');
    try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}
    return true;
  } catch (e) {
    vNote('envoi vocal echoue ' + e.message);
    try { await sock.sendPresenceUpdate('paused', jid); } catch (e) {}
    return false;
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
  if (!GROQ_KEYS.length) { vNote('whisper : aucune cle Groq'); return { error: 'no groq key' }; }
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
  for (const model of WHISPER_MODELS) {
    for (const key of GROQ_KEYS) {
      try {
        const form = new FormData();
        form.append('file', new Blob([buf], { type: mime }), 'vocal.ogg');
        form.append('model', model);
        form.append('response_format', 'json');
        form.append('temperature', '0');
        form.append('prompt', "Conversation WhatsApp en francais, creole haitien ou anglais. Kybra, Kenny, WebNote, rappel.");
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
  return { error: 'transcription impossible' };
}
