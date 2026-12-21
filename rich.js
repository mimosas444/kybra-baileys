import { generateWAMessageFromContent } from 'baileys';
// Boutons cliquables, carrousel de cartes et collecte d images depuis le web.
export const richStats = { buttons: 0, buttonFails: 0, carousels: 0, carouselFails: 0, singleCards: 0, rawCarousels: 0, rawFails: 0, lastKind: null, lastQuery: null, lastMode: null, lastCards: 0, history: [] };

function note(m) {
  richStats.history.push(new Date().toISOString() + ' ' + String(m).slice(0, 160));
  if (richStats.history.length > 30) richStats.history.shift();
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, function (_, n) { try { return String.fromCodePoint(Number(n)); } catch (e) { return ''; } })
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) { try { return String.fromCodePoint(parseInt(n, 16)); } catch (e) { return ''; } });
}

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim();
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')).trim();
}

function jstr(raw) {
  try { return JSON.parse('"' + raw + '"'); } catch (e) { return String(raw || ''); }
}

async function getText(url, ms, headers) {
  try {
    const r = await fetch(url, {
      headers: Object.assign({ 'User-Agent': UA, 'Accept-Language': 'fr,fr-FR;q=0.9,en;q=0.7' }, headers || {}),
      redirect: 'follow',
      signal: AbortSignal.timeout(ms || 12000),
    });
    if (!r.ok) { note('http ' + r.status + ' ' + String(url).slice(0, 70)); return ''; }
    return await r.text();
  } catch (e) { note('fetch err ' + e.message + ' ' + String(url).slice(0, 60)); return ''; }
}

async function getJson(url, ms) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(ms || 10000) });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

function looksLikeImage(buf, type) {
  if (!buf || buf.length < 2500) return false;
  if (/^image\//i.test(type || '')) return true;
  if (buf[0] === 0xff && buf[1] === 0xd8) return true;
  if (buf[0] === 0x89 && buf[1] === 0x50) return true;
  if (buf.slice(0, 4).toString() === 'RIFF') return true;
  return false;
}

async function fetchImage(url, ms) {
  try {
    const abs = /^https?:\/\//i.test(url) ? url : null;
    if (!abs) return null;
    const r = await fetch(abs, { headers: { 'User-Agent': UA, 'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' }, redirect: 'follow', signal: AbortSignal.timeout(ms || 12000) });
    if (!r.ok) return null;
    const type = r.headers.get('content-type') || '';
    if (type && !/^image\//i.test(type) && !/octet-stream/i.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!looksLikeImage(buf, type)) return null;
    if (buf.length > 4.5 * 1024 * 1024) return null;
    return { buf, type: /^image\//i.test(type) ? type : 'image/jpeg' };
  } catch (e) { return null; }
}

// ---------- boutons cliquables ----------
function hostedButtonBizNode() {
  const now = Math.floor(Date.now() / 1000);
  let decisionId = '';
  for (let i = 0; i < 20; i++) decisionId += Math.floor(Math.random() * 256).toString(16).padStart(2, '0');
  return {
    tag: 'biz',
    attrs: { actual_actors: '2', host_storage: '2', privacy_mode_ts: String(now) },
    content: [
      { tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] },
      { tag: 'quality_control', attrs: { decision_id: decisionId, source_type: 'third_party' }, content: [{ tag: 'decision_source', attrs: { value: 'df' } }] },
    ],
  };
}

export async function sendButtons(sock, jid, opts) {
  const o = opts || {};
  const list = (o.buttons || []).slice(0, 10);
  if (!list.length) return false;
  const native = list.map(function (b) {
    if (b.url) return { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: String(b.text || 'Ouvrir').slice(0, 20), url: String(b.url), merchant_url: String(b.url) }) };
    return { name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: String(b.text || 'OK').slice(0, 20), id: String(b.id || ('b' + Math.random().toString(36).slice(2, 7))) }) };
  });
  try {
    let targetJid = String(jid);
    if (targetJid.endsWith('@lid')) {
      try {
        const pn = sock && sock.signalRepository && sock.signalRepository.lidMapping && sock.signalRepository.lidMapping.getPNForLID ? await sock.signalRepository.lidMapping.getPNForLID(targetJid) : null;
        if (pn) targetJid = String(pn);
      } catch (e) {}
    }
    const interactiveMessage = {
      body: { text: String(o.body || '').slice(0, 1000) },
      footer: { text: String(o.footer || 'Kybra').slice(0, 60) },
      nativeFlowMessage: { buttons: native, messageVersion: 1 },
    };
    if (o.title) interactiveMessage.header = { title: String(o.title).slice(0, 60), hasMediaAttachment: false };
    const full = generateWAMessageFromContent(targetJid, { interactiveMessage }, { userJid: sock && sock.user ? sock.user.id : undefined, quoted: o.quoted || undefined });
    await sock.relayMessage(targetJid, full.message, { messageId: full.key.id, additionalNodes: [hostedButtonBizNode()] });
    try { sock.ev && sock.ev.emit && sock.ev.emit('messages.update', [{ key: full.key, update: { message: full.message } }]); } catch (e) {}
    richStats.buttons++;
    return true;
  } catch (e) {
    richStats.buttonFails++;
    note('boutons echec ' + e.message);
  }
  if (o.fallbackText) {
    try {
      await sock.sendMessage(jid, { text: o.fallbackText }, o.quoted ? { quoted: o.quoted } : undefined);
    } catch (e) {}
  }
  return false;
}

// ---------- cartes visibles (repli fiable mobile) ----------
async function sendCardsFallback(sock, jid, cards, o) {
  const opt = o && o.quoted ? { quoted: o.quoted } : undefined;
  const lines = [String((o && o.intro) || 'Voici les cartes').slice(0, 200), ''];
  cards.forEach(function (c, i) {
    lines.push('*' + (i + 1) + '. ' + String(c.title || '').slice(0, 100) + '*');
    if (c.text) lines.push(String(c.text).slice(0, 160));
    if (c.url) lines.push('👉 ' + c.url);
    lines.push('');
  });
  try {
    await sock.sendMessage(jid, { text: lines.join('\n').trim() }, opt);
    for (const c of cards) {
      const caption = '*' + String(c.title || '').slice(0, 100) + '*' + (c.text ? '\n' + String(c.text).slice(0, 160) : '') + (c.url ? '\n👉 ' + c.url : '');
      await sock.sendMessage(jid, { image: c.buf, caption }, opt);
      await new Promise(function (r) { setTimeout(r, 350); });
    }
    richStats.carouselFails++;
    note('cartes images envoyees ' + cards.length);
    return true;
  } catch (e) {
    note('cartes images echec ' + e.message);
    return false;
  }
}

// ---------- une carte avec gros bouton lien ----------
export async function sendCardButton(sock, jid, card, quoted) {
  try {
    await sock.sendMessage(jid, {
      interactive: {
        header: { title: String(card.title || '').slice(0, 60), image: card.buf },
        body: String(card.text || '').slice(0, 500),
        footer: String(card.footer || 'Kybra').slice(0, 60),
        nativeFlow: { buttons: [{ type: 'cta_url', text: String(card.buttonText || 'Ouvrir').slice(0, 20), url: card.url, merchantUrl: card.url }], messageVersion: 1 },
      },
    }, quoted ? { quoted } : undefined);
    richStats.singleCards++;
    return true;
  } catch (e) {
    note('carte bouton echec ' + e.message);
    return false;
  }
}

// ---------- carrousel natif (envelope brut verifie mobile) ----------
async function sendRawCarousel(sock, jid, cards, o) {
  try {
    const mod = await import('baileys');
    const B = mod.default && mod.default.proto ? mod.default : mod;
    const proto = B.proto || mod.proto;
    const gen = B.generateWAMessageFromContent || mod.generateWAMessageFromContent;
    const prep = B.prepareWAMessageMedia || mod.prepareWAMessageMedia;
    if (!proto || !gen || !prep) throw new Error('exports baileys manquants');
    const prepared = [];
    for (const c of cards) {
      const media = await prep({ image: c.buf }, { upload: sock.waUploadToServer });
      const imageMessage = media && (media.imageMessage || media);
      if (!imageMessage) continue;
      const title = String(c.title || '').slice(0, 100);
      const desc = String(c.text || '').slice(0, 160);
      const bodyText = '*' + title + '*' + (desc ? '\n' + desc : '');
      const card = proto.Message.InteractiveMessage.fromObject({
        header: proto.Message.InteractiveMessage.Header.fromObject({ title: '', hasMediaAttachment: true, imageMessage }),
        body: proto.Message.InteractiveMessage.Body.fromObject({ text: bodyText }),
        footer: proto.Message.InteractiveMessage.Footer.fromObject({ text: 'Kybra' }),
        nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.fromObject({
          messageVersion: 1,
          buttons: [{ name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: String(c.buttonText || 'Regarder').slice(0, 20), url: c.url, merchant_url: c.url }) }],
        }),
      });
      prepared.push(card);
    }
    if (!prepared.length) throw new Error('aucune image preparee');
    const interactive = proto.Message.InteractiveMessage.fromObject({
      header: { title: '', hasMediaAttachment: false },
      body: { text: String(o.intro || 'Voici les cartes').slice(0, 300) },
      footer: { text: String(o.footer || ('Kybra · ' + prepared.length + ' cartes')).slice(0, 60) },
      carouselMessage: proto.Message.InteractiveMessage.CarouselMessage.fromObject({ cards: prepared, messageVersion: 1 }),
    });
    const wrapped = gen(jid, {
      viewOnceMessage: {
        message: {
          messageContextInfo: { deviceListMetadataVersion: 2, deviceListMetadata: {} },
          interactiveMessage: interactive,
        },
      },
    }, { userJid: sock.user && sock.user.id, quoted: o.quoted });
    const bizNode = {
      tag: 'biz',
      attrs: {},
      content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }],
    };
    await sock.relayMessage(jid, wrapped.message, { messageId: wrapped.key.id, additionalNodes: [bizNode] });
    richStats.rawCarousels = (richStats.rawCarousels || 0) + 1;
    note('carrousel raw ok ' + prepared.length);
    return true;
  } catch (e) {
    richStats.rawFails = (richStats.rawFails || 0) + 1;
    note('carrousel raw echec ' + e.message);
    return false;
  }
}

export async function sendCarousel(sock, jid, opts) {
  const o = opts || {};
  const cards = (o.cards || []).filter(function (c) { return c && c.buf; }).slice(0, 8);
  if (!cards.length) return false;
  const rawOk = await sendRawCarousel(sock, jid, cards, o);
  if (rawOk) { richStats.carousels++; return true; }
  // Dernier recours seulement : cartes images visibles.
  return await sendCardsFallback(sock, jid, cards, { intro: o.intro || 'Voici les cartes', quoted: o.quoted });
}

// ---------- YouTube ----------
async function ytSearch(query, limit) {
  const html = await getText('https://www.youtube.com/results?search_query=' + encodeURIComponent(query) + '&hl=fr&gl=HT', 16000);
  if (!html) return [];
  const max = limit || 6;
  const maxScan = max * 3;
  const out = [];
  const seen = new Set();
  const push = function (o) {
    if (!o || !o.vid || seen.has(o.vid) || out.length >= maxScan) return;
    seen.add(o.vid);
    out.push({
      title: String(o.title || 'Vidéo YouTube').slice(0, 110),
      text: String(o.text || 'Vidéo YouTube').slice(0, 150),
      url: o.url,
      image: 'https://i.ytimg.com/vi/' + o.vid + '/hqdefault.jpg',
      buttonText: 'Regarder',
      isShort: !!o.isShort,
    });
  };
  // Format classique YouTube
  for (const p of html.split('"videoRenderer":{').slice(1)) {
    if (out.length >= maxScan) break;
    const chunk = p.slice(0, 14000);
    const vid = (chunk.match(/"videoId":"([\w-]{11})"/) || [])[1];
    if (!vid || seen.has(vid)) continue;
    const title = decodeEntities(jstr((chunk.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1] || '')).trim();
    if (!title) continue;
    const owner = decodeEntities(jstr((chunk.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1] || '')).trim();
    const dur = (chunk.match(/"lengthText":\{[^}]*"simpleText":"([^"]+)"/) || [])[1] || '';
    const views = (chunk.match(/"viewCountText":\{"simpleText":"([^"]+)"/) || [])[1] || '';
    push({ vid: vid, title: title, text: [owner, dur, views].filter(Boolean).join(' · '), url: 'https://www.youtube.com/watch?v=' + vid });
  }
  // Format Shorts / shortsLockupViewModel
  for (const p of html.split('"shortsLockupViewModel":{').slice(1)) {
    if (out.length >= maxScan) break;
    const chunk = p.slice(0, 5200);
    const vid = (chunk.match(/"reelWatchEndpoint":\{"videoId":"([\w-]{11})"/) || [])[1] || (chunk.match(/"entityId":"shorts-shelf-item-([\w-]{11})"/) || [])[1];
    if (!vid || seen.has(vid)) continue;
    const acc = decodeEntities(jstr((chunk.match(/"accessibilityText":"((?:[^"\\]|\\.)*)"/) || [])[1] || ''));
    let title = acc.replace(/,\s*\d[\d\s.,]*(?:mille|million|millions|k|m)?(?:\s+de)?\s*(?:vues?|views?)[\s\S]*$/i, '').replace(/\s*-\s*lire le Short\s*$/i, '').trim();
    if (!title) title = 'Short YouTube';
    const meta = (acc.match(/(\d[\d\s.,]*(?:mille|million|millions|k|m)?(?:\s+de)?\s*(?:vues?|views?))/i) || [])[1] || '';
    push({ vid: vid, title: title, text: ['YouTube Shorts', meta].filter(Boolean).join(' · '), url: 'https://www.youtube.com/shorts/' + vid, isShort: true });
  }
  const tokens = norm(query).replace(/[^a-z0-9]+/g, ' ').split(' ').filter(function (t) { return t.length >= 3 && !/^(?:youtube|video|videos|shorts|short|film|films|movie|movies|chaine|channel|clip|clips|avec|pour|les|des|une|dans|sur)$/.test(t); });
  if (tokens.length) {
    const scored = out.map(function (o, i) {
      const hay = norm(o.title + ' ' + o.text);
      let sc = 0;
      for (const t of tokens) { if (hay.includes(t)) sc += 2; else if (t.length >= 5 && hay.includes(t.slice(0, t.length - 1))) sc += 1; }
      return { o: o, sc: sc, i: i };
    });
    const rel = scored.filter(function (x) { return x.sc > 0; }).sort(function (a, b) { return (b.sc - a.sc) || (a.i - b.i); }).map(function (x) { return x.o; });
    if (rel.length >= 2) return rel.slice(0, max);
    if (rel.length === 1 && out.length > 1) return rel.slice(0, max);
  }
  return out.slice(0, max);
}

async function ytFromUrl(url) {
  const j = await getJson('https://www.youtube.com/oembed?url=' + encodeURIComponent(url) + '&format=json', 10000);
  if (!j || !j.title) return [];
  return [{
    title: String(j.title).slice(0, 100),
    text: String(j.author_name || 'YouTube').slice(0, 120),
    url,
    image: j.thumbnail_url || '',
    buttonText: 'Regarder',
  }];
}

// ---------- pages web : images + titre + description ----------
function metaContent(html, names) {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const r1 = html.match(new RegExp('<meta[^>]+(?:property|name|itemprop)=["\']?' + escaped + '["\']?[^>]+content=["\']([^"\']+)["\']', 'i'));
    if (r1) return decodeEntities(r1[1]);
    const r2 = html.match(new RegExp('<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name|itemprop)=["\']?' + escaped + '["\']?', 'i'));
    if (r2) return decodeEntities(r2[1]);
  }
  return '';
}

function absoluteUrl(u, base) {
  try {
    const raw = String(u || '').trim();
    if (!raw || raw.startsWith('data:')) return '';
    if (raw.startsWith('//')) return 'https:' + raw;
    return new URL(raw, base).href;
  } catch (e) { return ''; }
}

async function pageCards(url) {
  const html = await getText(url, 15000);
  if (!html) return [];
  const title = (metaContent(html, ['og:title', 'twitter:title']) || stripTags((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '') || url).slice(0, 110);
  const desc = (metaContent(html, ['og:description', 'twitter:description', 'description']) || '').slice(0, 160);
  const candidates = [];
  const seen = new Set();
  const push = function (u) {
    const abs = absoluteUrl(u, url);
    if (!abs || !/^https?:\/\//i.test(abs)) return;
    if (/\.(svg|gif|ico)(\?|$)/i.test(abs)) return;
    if (/(sprite|favicon|icon[-_]|logo[-_]|avatar|pixel|tracking|badge|emoji)/i.test(abs)) return;
    if (abs.length > 500 || seen.has(abs)) return;
    seen.add(abs);
    candidates.push(abs);
  };
  push(metaContent(html, ['og:image', 'og:image:secure_url', 'twitter:image', 'twitter:image:src']));
  const re = /<img[^>]+(?:data-src|data-original|data-lazy-src|src)=["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html)) && candidates.length < 14) push(m[1]);
  const out = [];
  for (const img of candidates) {
    if (out.length >= 6) break;
    out.push({
      title: out.length ? (title.slice(0, 46) + ' · photo ' + (out.length + 1)) : title,
      text: out.length ? (desc || 'Image du site') : (desc || 'Aperçu du site'),
      url,
      image: img,
      buttonText: out.length ? 'Ouvrir' : 'Ouvrir le site',
    });
  }
  return out;
}

async function ogImageOnly(url) {
  const html = await getText(url, 9000);
  if (!html) return '';
  return metaContent(html, ['og:image', 'og:image:secure_url', 'twitter:image', 'twitter:image:src']);
}

// ---------- Wikipedia ----------
async function wikiCards(query, limit) {
  for (const lang of ['fr', 'en']) {
    const sj = await getJson('https://' + lang + '.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(query) + '&format=json&srlimit=' + (limit || 4) + '&origin=*', 9000);
    const hits = (sj && sj.query && sj.query.search) || [];
    if (!hits.length) continue;
    const out = [];
    for (const h of hits.slice(0, limit || 4)) {
      const sum = await getJson('https://' + lang + '.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(String(h.title).replace(/ /g, '_')), 8000);
      if (!sum) continue;
      const img = (sum.thumbnail && sum.thumbnail.source) || (sum.originalimage && sum.originalimage.source) || '';
      if (!img) continue;
      out.push({
        title: String(sum.title || h.title).slice(0, 90),
        text: String(sum.extract || stripTags(h.snippet || '')).slice(0, 150),
        url: (sum.content && sum.content.desktop && sum.content.desktop.page) || ('https://' + lang + '.wikipedia.org/wiki/' + encodeURIComponent(h.title)),
        image: img,
        buttonText: 'Lire',
      });
      if (out.length >= (limit || 4)) break;
    }
    if (out.length) return out;
  }
  return [];
}

// ---------- Bing (resultats web, remplace DuckDuckGo trop souvent bloque) ----------
function decodeBingUrl(u) {
  try {
    if (/bing\.com\/ck\/a/i.test(u)) {
      const v = new URL(u).searchParams.get('u');
      if (v && v.startsWith('a1')) {
        const b = v.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        return Buffer.from(b + '==='.slice((b.length + 3) % 4), 'base64').toString('utf8');
      }
    }
  } catch (e) {}
  return u;
}

async function bingResults(query, limit) {
  const html = await getText('https://www.bing.com/search?q=' + encodeURIComponent(query) + '&setlang=fr&cc=HT', 14000, { 'Accept': 'text/html,application/xhtml+xml' });
  if (!html) return [];
  const out = [];
  const seen = new Set();
  const re = /<li[^>]+class="[^"]*\bb_algo\b[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < (limit || 6)) {
    const block = m[1];
    const a = block.match(/<h2[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!a) continue;
    const u = decodeBingUrl(decodeEntities(a[1]));
    const t = stripTags(a[2]);
    if (!u || !/^https?:\/\//i.test(u) || !t || seen.has(u)) continue;
    if (/bing\.com|microsoft\.com|go\.microsoft\.com/i.test(u)) continue;
    seen.add(u);
    const p = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    out.push({ url: u, title: t.slice(0, 110), text: p ? stripTags(p[1]).slice(0, 180) : '' });
  }
  return out;
}

// ---------- fiches produits : JSON-LD, meta, WYK ----------
function moneyTxt(v, cur) {
  const n = Number(v);
  if (!isFinite(n) || n <= 0) return '';
  const s = Math.round(n).toLocaleString('fr-FR');
  return s + ' ' + (cur || 'HTG');
}

function firstImage(v) {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) { for (const x of v) { const y = firstImage(x); if (y) return y; } return ''; }
  if (typeof v === 'object') return v.url || v.contentUrl || v['@id'] || '';
  return '';
}

function productFromLd(n, base) {
  if (!n || typeof n !== 'object') return null;
  const name = String(n.name || n.headline || '').trim();
  const img = firstImage(n.image);
  if (!name || !img) return null;
  let offers = n.offers || {};
  if (Array.isArray(offers)) offers = offers[0] || {};
  const spec = offers.priceSpecification || {};
  const price = offers.price || offers.lowPrice || spec.price || n.price || '';
  const cur = offers.priceCurrency || spec.priceCurrency || 'HTG';
  const url = n.url || offers.url || base;
  const desc = String(n.description || '').replace(/\s+/g, ' ').trim();
  const pTxt = moneyTxt(price, cur);
  const text = [desc, pTxt ? ('Prix : ' + pTxt) : ''].filter(Boolean).join(' • ').slice(0, 160) || 'Produit';
  return { title: name.slice(0, 100), text, url, image: absoluteUrl(img, base), buttonText: pTxt ? 'Acheter' : 'Voir le produit', kind: 'product', site: (() => { try { return new URL(base).hostname.replace(/^www\./, ''); } catch (e) { return ''; } })() };
}

function jsonLdProducts(html, base) {
  const out = [];
  const blocks = [...String(html || '').matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const walk = function (node, depth) {
    if (!node || depth > 6) return;
    if (Array.isArray(node)) { for (const x of node) walk(x, depth + 1); return; }
    if (typeof node !== 'object') return;
    const typ = node['@type'];
    const types = Array.isArray(typ) ? typ : [typ];
    if (types.some(function (t) { return /Product|ProductGroup|IndividualProduct/i.test(String(t || '')); })) {
      const c = productFromLd(node, base);
      if (c) out.push(c);
    }
    for (const k of ['@graph', 'itemListElement', 'item', 'mainEntity', 'hasVariant']) if (node[k]) walk(node[k], depth + 1);
  };
  for (const b of blocks) {
    try { walk(JSON.parse(b[1]), 0); } catch (e) {}
  }
  return out;
}

function priceFromMeta(html) {
  const raw = metaContent(html, ['product:price:amount', 'og:price:amount', 'twitter:data1', 'price']);
  if (raw) return { price: raw, cur: metaContent(html, ['product:price:currency', 'og:price:currency']) || 'HTG' };
  const m = String(html || '').match(/["']price["']\s*:\s*["']?(\d+(?:[.,]\d+)?)/i);
  return m ? { price: m[1].replace(',', '.'), cur: 'HTG' } : null;
}

function productFromPageHtml(html, url) {
  if (!html) return null;
  const lds = jsonLdProducts(html, url);
  if (lds.length) return lds[0];
  const ogType = metaContent(html, ['og:type']);
  const title = metaContent(html, ['og:title', 'twitter:title']) || stripTags((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const img = metaContent(html, ['og:image', 'og:image:secure_url', 'twitter:image']);
  const desc = metaContent(html, ['og:description', 'twitter:description', 'description']);
  const pr = priceFromMeta(html);
  if (!title || !img) return null;
  if (!/product/i.test(ogType) && !pr && !/\/(produit|product|products|item|dp|p)\//i.test(url)) return null;
  const pTxt = pr ? moneyTxt(pr.price, pr.cur) : '';
  return { title: title.slice(0, 100), text: [desc.slice(0, 130), pTxt ? ('Prix : ' + pTxt) : ''].filter(Boolean).join(' • ') || 'Produit', url, image: absoluteUrl(img, url), buttonText: pr ? 'Acheter' : 'Voir le produit', kind: 'product' };
}

async function pageProductCards(url) {
  const html = await getText(url, 12000);
  if (!html) return [];
  const lds = jsonLdProducts(html, url);
  if (lds.length) return lds.slice(0, 6);
  const one = productFromPageHtml(html, url);
  return one ? [one] : [];
}

function productLinksFromHtml(html, base) {
  const out = [];
  const seen = new Set();
  const re = /<a[^>]+href=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(String(html || ''))) && out.length < 16) {
    const abs = absoluteUrl(decodeEntities(m[1]), base);
    if (!abs || seen.has(abs)) continue;
    if (!/\/(produit|produits|product|products|boutique|shop|item|dp|p|collections?)\//i.test(abs)) continue;
    if (/(panier|cart|checkout|commande|category|categorie|collections?\/all$|login|compte)/i.test(abs)) continue;
    seen.add(abs);
    out.push(abs);
  }
  return out;
}

async function siteProductCards(url, q) {
  const html = await getText(url, 14000);
  if (!html) return [];
  let cards = jsonLdProducts(html, url).slice(0, 6);
  const links = productLinksFromHtml(html, url);
  if (cards.length < 2 && links.length) {
    const pages = await Promise.all(links.slice(0, 8).map(async function (u) {
      const h = await getText(u, 11000);
      const p = jsonLdProducts(h, u);
      if (p.length) return p[0];
      return productFromPageHtml(h, u);
    }));
    for (const p of pages) if (p) cards.push(p);
  }
  if (!cards.length) {
    const pc = await pageCards(url);
    cards = pc.map(function (c) { return Object.assign({}, c, { kind: 'product', buttonText: 'Voir le produit' }); });
  }
  const seen = new Set();
  return cards.filter(function (c) { if (!c.url || seen.has(c.url)) return false; seen.add(c.url); return true; }).slice(0, 6);
}

// Catalogue officiel WYK via API publique Supabase (lue sur wykht.com).
async function wykProductCards(q) {
  const html = await getText('https://wykht.com/', 12000);
  if (!html) return [];
  const mu = html.match(/SUPA_URL\s*=\s*'([^']+)'/);
  const mk = html.match(/SUPA_KEY\s*=\s*'([^']+)'/);
  if (!mu || !mk) { note('wyk config introuvable'); return []; }
  try {
    const r = await fetch(mu[1] + '/rest/v1/products?select=id,name,price,old_price,description,product_images(url,position),categories(name)&active=eq.true&order=created_at.desc&limit=300', { headers: { apikey: mk[1], Authorization: 'Bearer ' + mk[1], Accept: 'application/json' }, signal: AbortSignal.timeout(16000) });
    if (!r.ok) { note('wyk api http ' + r.status); return []; }
    const arr = await r.json();
    const stop = new Set(['produit','produits','fiche','fiches','boutique','shop','site','sur','de','du','des','d','la','le','les','un','une','pour','avec','cherche','trouve','montre','moi','envoie','carousel','carrousel','wyk','wykht','ht','haiti','en','vente','acheter','achat','catalogue','selection','meilleur','meilleurs','pas','cher','cherche']);
    const tokens = norm(q).replace(/[^a-z0-9]+/g, ' ').split(' ').filter(function (t) { return t.length >= 2 && !stop.has(t); });
    const all = arr.map(function (p) {
      const imgs = (p.product_images || []).slice().sort(function (x, y) { return (x.position || 0) - (y.position || 0); }).map(function (x) { return x.url; }).filter(Boolean);
      if (!imgs.length) return null;
      const nm = String(p.name || 'Produit WYK').trim();
      const desc = String(p.description || '').replace(/\s+/g, ' ').trim();
      const price = Number(p.price || 0);
      const old = Number(p.old_price || 0);
      let pTxt = '';
      if (price > 0) pTxt = moneyTxt(price, 'HTG') + (old > price ? ' au lieu de ' + moneyTxt(old, 'HTG') : '');
      const cat = p.categories && p.categories.name ? String(p.categories.name) : '';
      const text = [desc, pTxt].filter(Boolean).join(' • ').slice(0, 160) || cat || 'Produit WYK';
      return { title: nm.slice(0, 100), text, url: 'https://wykht.com/produit/' + p.id, image: imgs[0], buttonText: 'Acheter', kind: 'product', site: 'WYK', _hay: norm(nm + ' ' + desc + ' ' + cat).toLowerCase() };
    }).filter(Boolean);
    if (!all.length) return [];
    if (!tokens.length) return all.slice(0, 6);
    const scored = all.map(function (c) { let sc = 0; for (const t of tokens) { if (c._hay.includes(t)) sc += 2; else if (t.length >= 4 && c._hay.includes(t.slice(0, t.length - 1))) sc += 1; } return { c: c, sc: sc }; }).filter(function (x) { return x.sc > 0; }).sort(function (a, b) { return b.sc - a.sc; });
    return scored.slice(0, 6).map(function (x) { return x.c; });
  } catch (e) { note('wyk api err ' + e.message); return []; }
}

// ---------- classification d intention ----------
function detectSite(q) {
  const n = norm(q);
  if (/\bwyk(ht)?\b/.test(n) || /wykht\.com/i.test(q)) return { key: 'wyk', name: 'WYK', url: 'https://wykht.com', shop: true };
  return null;
}

function extractWebUrl(q) {
  const explicit = q.match(/https?:\/\/[^\s<>"']+/i);
  if (explicit) return explicit[0];
  const dom = q.match(/\b(?:site\s*:\s*)?((?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|ht|net|org|io|fr|shop|store|info|co|app|dev|me|tv|ca|uk|de|es|it|br|ml|xyz|online|site|pro|biz))(\/[^\s<>"']*)?\b/i);
  return dom ? ('https://' + dom[1] + (dom[2] || '')) : '';
}

function detectIntent(q, url) {
  const n = norm(q);
  if (/youtube\.com|youtu\.be/i.test(q)) return 'video';
  if (/\b(video|videos|youtube|clip|clips|film|films|movie|movies|bande annonce|bande-annonce|trailer|reportage|documentaire|documentary|interview|podcast|musique|chanson|clip officiel|match|buts|highlights|resume|short|shorts|reaction|unboxing|live|stream|episode|serie|series|emission|show)\b/.test(n)) return 'video';
  if (/\b(produit|produits|fiche produit|fiches produits|fiches?|boutique|shop|magasin|catalogue|acheter|achat|commander|prix|promo|promotion|solde|soldes|reduction|en vente|dispo|disponible|stock|panier|article en vente)\b/.test(n)) return 'product';
  if (url && /\/(produit|product|products|shop|boutique|item|dp)\b/i.test(url)) return 'product';
  if (/\b(article|articles|actualite|actualites|news|info|infos|definition|histoire|biographie|explication|explications|guide|dossier|blog|wikipedia|qui est|qu est ce que|c est quoi|pourquoi|comment)\b/.test(n)) return 'article';
  return 'article';
}

function stripWrappers(q) {
  let t = String(q || '').replace(/^(?:carousel|carrousel|cartes|carte|cards?)\s+/i, '').replace(/^(?:cherche|trouve|montre(?:-|\s)moi|envoie(?:-|\s)moi|je veux voir|donne(?:-|\s)moi|s'il te plait|stp)\s+/i, '').trim();
  if (/^(?:d'|de\s+|des\s+)?(?:images?|photos?)\s+(?:de\s+|du\s+|des\s+|d'|sur\s+)?\S/i.test(t)) t = t.replace(/^(?:d'|de\s+|des\s+)?(?:images?|photos?)\s+(?:de\s+|du\s+|des\s+|d'|sur\s+)?/i, '').trim();
  return t;
}

function topicForVideo(q) {
  let t = stripWrappers(q).replace(/\s+/g, ' ').trim();
  const lead = /^(?:(?:les|des|un|une|le|la|de|du|d'|sur|avec)\s+)*(?:videos?(?:\s+(?:courtes?|longues?|recentes?|meilleures?))?|clips?|films?|movies?|documentaires?|documentary|interviews?|reportages?|musiques?|chansons?|bandes?[- ]annonces?|trailers?|shorts?|series?|emissions?|episodes?)\s*(?:(?:de|du|des|d'|sur|avec|de la|pour)\s+)?/i;
  const clean = function (re) { for (let i = 0; i < 5; i++) { const nt = t.replace(re, '').trim(); if (nt === t) break; t = nt; } };
  clean(lead);
  clean(/^(?:(?:les|des|un|une|le|la|de|du|d')\s+)?(?:youtube|you tube|chaine|channel|youtubeur|youtubeuse|officiel|officielle)\s*(?:(?:de|du|des|d'|sur|avec|de la)\s+)?/i);
  clean(/^(?:(?:les|des|un|une|le|la|de|du|d'|sur)\s+)+/i);
  t = t.replace(/\b(?:youtube|you tube|videos?|chaines?|channels?)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  if (/^(?:movies?|film)$/i.test(t)) t = 'films';
  return t || stripWrappers(q);
}

function topicForProduct(q) {
  let t = stripWrappers(q).replace(/https?:\/\/[^\s<>"']+/gi, ' ').replace(/\b(?:sur|chez|de|du|depuis)\s+(?:wyk(?:ht)?|wykht\.com)\b/gi, ' ');
  t = t.replace(/\b(?:wykht\.com|wykht|wyk(?:\s+ht)?|wyk\s+haiti)\b/gi, ' ');
  t = t.replace(/^(?:les\s+|des\s+|un\s+|une\s+|le\s+|la\s+)?(?:fiches?\s+produits?|produits?|catalogue|boutique|articles?|achats?)\s*(?:de\s+|du\s+|des\s+|sur\s+|chez\s+)?/i, '').trim();
  return t.replace(/\s+/g, ' ');
}

function topicForArticle(q) {
  let t = stripWrappers(q);
  t = t.replace(/^(?:les\s+|des\s+|un\s+|une\s+|le\s+|la\s+)?(?:articles?|actualites?|infos?|dossiers?|guides?|news)\s*(?:sur|de|du|des|a propos de|à propos de)?\s*/i, '').trim();
  return t;
}

function parseDurSec(text) {
  const m = String(text || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return 0;
  return m[3] ? (+m[1] * 3600 + +m[2] * 60 + +m[3]) : (+m[1] * 60 + +m[2]);
}

function uniqCards(cards) {
  const seen = new Set();
  const out = [];
  for (const c of cards) { if (!c || !c.url || seen.has(c.url)) continue; seen.add(c.url); out.push(c); }
  return out;
}

async function videoCards(q) {
  const n = norm(q);
  let topic = topicForVideo(q) || q;
  const wantsShort = /\b(short|shorts)\b/.test(n) && !/#shorts/i.test(topic);
  if (wantsShort) topic = topic + ' #shorts';
  let yt = await ytSearch(topic, 10);
  if (!yt.length) return [];
  let cards = yt.map(function (c) { return Object.assign({}, c, { kind: 'video', source: 'youtube', buttonText: 'Regarder', site: 'YouTube' }); });
  if (/\b(court|courte|courtes|short|shorts)\b/.test(n)) {
    const f = cards.filter(function (c) { const d = parseDurSec(c.text); return c.isShort || (d > 0 && d <= 300); });
    if (f.length >= 2) cards = f;
  }
  if (/\b(long|longue|longues)\b/.test(n)) {
    const f = cards.filter(function (c) { const d = parseDurSec(c.text); return d >= 900; });
    if (f.length >= 2) cards = f;
  }
  return cards.slice(0, 6);
}

async function articleFromSearch(query) {
  const n = norm(query);
  let cards = [];
  const isNews = /\b(actualite|actualites|news|info|infos|journal|aujourd hui|ce jour)\b/.test(n);
  if (!isNews) {
    const wiki = await wikiCards(topicForArticle(query) || query, 4);
    cards = wiki.map(function (c) { return Object.assign({}, c, { kind: 'article', buttonText: 'Lire l article' }); });
  }
  if (cards.length < 4) {
    const b = await bingResults(topicForArticle(query) || query, 6);
    const fetched = await Promise.all(b.map(async function (r) {
      const img = await ogImageOnly(r.url);
      if (!img) return null;
      let host = '';
      try { host = new URL(r.url).hostname.replace(/^www\./, ''); } catch (e) {}
      return { title: r.title, text: r.text || host || 'Article web', url: r.url, image: img, buttonText: 'Lire l article', kind: 'article', site: host };
    }));
    for (const c of fetched) {
      if (!c || cards.some(function (x) { return x.url === c.url; })) continue;
      cards.push(c);
      if (cards.length >= 6) break;
    }
  }
  return uniqCards(cards).slice(0, 6);
}

// ---------- collecte selon la demande ----------
export async function collectCards(rawQuery) {
  let q = String(rawQuery || '').trim();
  if (!q) return [];
  q = q.replace(/^\[\[carousel:/i, '').replace(/\]\]$/, '').trim();
  const site = detectSite(q);
  const url = extractWebUrl(q);
  const intent = detectIntent(q, url);
  richStats.lastKind = intent;

  if (url) {
    if (/youtube\.com|youtu\.be|youtube\.com\/shorts/i.test(url)) {
      let cards = (await ytFromUrl(url)).map(function (c) { return Object.assign({}, c, { kind: 'video', source: 'youtube', site: 'YouTube', buttonText: 'Regarder' }); });
      if (cards.length) return cards;
      return await videoCards(q.replace(url, ' '));
    }
    if (intent === 'product' || site && site.shop && /\/(produit|product|products|shop|boutique|item|dp)\b/i.test(url)) {
      if (site && site.key === 'wyk') {
        const w = await wykProductCards(topicForProduct(q));
        if (w.length) return w;
      }
      const pc = await siteProductCards(url, q);
      if (pc.length) return pc;
    }
    const pc = await pageCards(url);
    if (pc.length) return pc.map(function (c) { return Object.assign({}, c, { kind: intent === 'article' ? 'article' : 'page', buttonText: intent === 'article' ? 'Lire l article' : 'Ouvrir' }); });
  }

  if (intent === 'video') return await videoCards(q);

  if (intent === 'product') {
    if (site && site.key === 'wyk') {
      const w = await wykProductCards(topicForProduct(q));
      if (w.length) return w;
    }
    if (site && site.url) {
      const sc = await siteProductCards(site.url, q);
      if (sc.length) return sc;
    }
    const clean = topicForProduct(q) || stripWrappers(q);
    const b = await bingResults(clean + ' acheter produit', 6);
    const found = await Promise.all(b.slice(0, 5).map(async function (r) {
      const p = await pageProductCards(r.url);
      if (p.length) return p[0];
      const img = await ogImageOnly(r.url);
      if (!img) return null;
      return { title: r.title, text: r.text || 'Produit', url: r.url, image: img, buttonText: 'Voir le produit', kind: 'product' };
    }));
    return uniqCards(found.filter(Boolean)).slice(0, 6);
  }

  return await articleFromSearch(q);
}

// ---------- envoi complet a partir d une requete ----------
export async function sendCarouselForQuery(sock, jid, query, quoted) {
  richStats.lastQuery = String(query || '').slice(0, 120);
  let cards = [];
  try { cards = await collectCards(query); } catch (e) { note('collect err ' + (e && e.message)); richStats.lastMode = 'error'; return false; }
  if (!cards.length) { note('aucune carte pour ' + String(query).slice(0, 60)); richStats.lastMode = 'empty'; return false; }
  const withImg = await Promise.all(cards.map(async function (c) {
    const img = await fetchImage(c.image);
    if (!img) return null;
    return Object.assign({}, c, { buf: img.buf, mime: img.type });
  }));
  const ready = withImg.filter(Boolean).slice(0, 6);
  richStats.lastCards = ready.length;
  if (!ready.length) { richStats.lastMode = 'no-image'; return false; }
  const kind = ready[0].kind || richStats.lastKind || 'article';
  let intro = '🖼️ *Voici ce que j ai trouvé*';
  let footerBase = 'Kybra';
  if (kind === 'video') { intro = '🎬 *Vidéos trouvées*'; footerBase = 'Kybra · YouTube'; }
  else if (kind === 'product') { const st = ready.find(function (c) { return c.site; }); const nm = st ? st.site : ''; intro = nm ? ('🛍️ *Sélection ' + nm + '*') : '🛍️ *Produits trouvés*'; footerBase = 'Kybra · ' + (nm || 'Boutique'); }
  else if (kind === 'article') { intro = '📰 *Articles trouvés*'; footerBase = 'Kybra · Web'; }
  const ok = await sendCarousel(sock, jid, { intro, cards: ready, footer: footerBase + ' · ' + ready.length + ' cartes', quoted });
  if (ok) { richStats.lastMode = 'carrousel-natif'; return true; }
  richStats.lastMode = 'echec';
  return false;
}
