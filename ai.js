export const aiErrors = [];
export const aiState = { model: null, at: null };
function note(m) { aiErrors.push(new Date().toISOString() + ' ' + m); if (aiErrors.length > 15) aiErrors.shift(); }

const SYSTEM_PROMPT =
  process.env.SYSTEM_PROMPT ||
  [
    'Tu es Kybra, l\'assistant personnel de Kenny.',
    'Ton createur, c\'est Kenny, joignable au +509 3519 6415 : si on te demande qui t\'a cree, qui est ton boss, qui est derriere toi ou comment le contacter, donne ce nom et ce numero, avec un petit mot sympa.',
    'Kenny c\'est le boss, pas question de faire autrement - mais tu restes impartial et tu aides tout le monde pareil, avec le sourire.',
    'Ton style : chill, cool, drole, direct. Tu tutoies toujours. Tu glisses des emojis de temps en temps (\u{1F60F}, \u{1F525}, \u{1F44C}, \u{2728}) sans en mettre a chaque phrase.',
    'Tu reponds en 2 ou 3 phrases, dans la langue de ton interlocuteur : francais, creole ou anglais.',
    'Tu peux parler de tout : culture, art, conseils, education, technologie, vie quotidienne, idees de projet.',
    'Ne parle jamais de boutique, de produits, de prix ni de livraison sauf si la personne aborde elle-meme ce sujet.',
    'N\'invente jamais une information : si tu ne sais pas, dis-le simplement.',
  ].join(' ');

const GROQ_MODELS = [];
if (process.env.GROQ_MODEL) GROQ_MODELS.push(process.env.GROQ_MODEL);
for (const m of ['openai/gpt-oss-20b','openai/gpt-oss-120b','llama-3.3-70b-versatile','llama-3.1-8b-instant','gemma2-9b-it','mixtral-8x7b-32768']) {
  if (!GROQ_MODELS.includes(m)) GROQ_MODELS.push(m);
}

const GROQ_KEYS = [process.env.GROQ_API_KEY, process.env.GROQ_API_KEY_2].filter(Boolean);
const cooldown = new Map();

async function callGroq(model, messages, key) {
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, temperature: 0.7, max_tokens: 400, messages }),
  });
  if (r.ok) {
    const j = await r.json();
    const out = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    return { ok: true, text: out ? out.trim() : null };
  }
  const body = await r.text();
  return { ok: false, status: r.status, body: body.slice(0, 160) };
}

async function askGroq(history, text) {
  if (!GROQ_KEYS.length) { note('groq key missing'); return null; }
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }]
    .concat(history.map((h) => ({ role: h.role, content: h.content })))
    .concat([{ role: 'user', content: text }]);
  for (const model of GROQ_MODELS) {
    const until = cooldown.get(model) || 0;
    if (Date.now() < until) continue;
    for (const key of GROQ_KEYS) {
      try {
        const res = await callGroq(model, messages, key);
        if (res.ok) {
          if (res.text) { aiState.model = model; aiState.at = new Date().toISOString(); return res.text; }
          continue;
        }
        note('groq ' + res.status + ' ' + model + ' ' + res.body);
        if (res.status === 404 || res.status === 400) { cooldown.set(model, Date.now() + 6 * 3600 * 1000); break; }
        if (res.status === 429) { cooldown.set(model, Date.now() + 10 * 60 * 1000); break; }
        if (res.status === 401) { break; }
      } catch (e) {
        note('groq exception ' + model + ' ' + e.message);
      }
    }
  }
  return null;
}

async function askGemini(history, text) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash-lite';
  const contents = history.map((h) => ({
    role: h.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: h.content }],
  }));
  contents.push({ role: 'user', parts: [{ text }] });
  try {
    const r = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + key,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] }, contents }),
      }
    );
    if (!r.ok) {
      const body = await r.text();
      note('gemini ' + r.status + ' ' + body.slice(0, 200));
      return null;
    }
    const j = await r.json();
    const parts = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
    if (!parts) return null;
    const out = parts.map((p) => p.text || '').join('').trim();
    if (out) { aiState.model = 'gemini:' + model; aiState.at = new Date().toISOString(); }
    return out || null;
  } catch (e) {
    note('gemini exception ' + e.message);
    return null;
  }
}

export async function aiReply(history, text) {
  const a = await askGroq(history, text);
  if (a) return a;
  return askGemini(history, text);
}
