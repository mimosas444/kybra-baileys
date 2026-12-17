export const aiErrors = [];
function note(m) { aiErrors.push(new Date().toISOString() + ' ' + m); if (aiErrors.length > 15) aiErrors.shift(); }

const SYSTEM_PROMPT =
  process.env.SYSTEM_PROMPT ||
  "Tu es Kybra, un assistant personnel. Reponds dans la langue de ton interlocuteur (francais, creole ou anglais), en 2 ou 3 phrases, de facon claire et concrete. Tu reponds a tout : culture, conseils, education, technologie, vie quotidienne. Ne parle jamais de boutique, de produits, de prix ni de livraison sauf si la personne aborde elle-meme ce sujet. N'invente jamais une information ; si tu ne sais pas, dis-le simplement.";

async function askGroq(history, text) {
  const key = process.env.GROQ_API_KEY;
  if (!key) return null;
  const model = process.env.GROQ_MODEL || 'llama-3.1-8b-instant';
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }]
    .concat(history.map((h) => ({ role: h.role, content: h.content })))
    .concat([{ role: 'user', content: text }]);
  try {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, temperature: 0.6, max_tokens: 400, messages }),
    });
    if (!r.ok) {
      const body = await r.text();
      note('groq ' + r.status + ' ' + body.slice(0, 300));
      console.error('groq error', r.status);
      return null;
    }
    const j = await r.json();
    const out = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    return out ? out.trim() : null;
  } catch (e) {
    note('groq exception ' + e.message);
    console.error('groq failed', e.message);
    return null;
  }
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
      note('gemini ' + r.status + ' ' + body.slice(0, 300));
      console.error('gemini error', r.status);
      return null;
    }
    const j = await r.json();
    const parts = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
    if (!parts) return null;
    return parts.map((p) => p.text || '').join('').trim() || null;
  } catch (e) {
    console.error('gemini failed', e.message);
    return null;
  }
}

export async function aiReply(history, text) {
  const a = await askGroq(history, text);
  if (a) return a;
  return askGemini(history, text);
}
