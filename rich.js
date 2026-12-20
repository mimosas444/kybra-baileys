// Boutons cliquables, carrousel de cartes et collecte d images depuis le web.
export const richStats = { buttons: 0, buttonFails: 0, carousels: 0, carouselFails: 0, singleCards: 0, rawCarousels: 0, rawFails: 0, lastQuery: null, lastMode: null, lastCards: 0, history: [] };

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
export async function sendButtons(sock, jid, opts) {
  const o = opts || {};
  const list = (o.buttons || []).slice(0, 10);
  if (!list.length) return false;
  const native = list.map(function (b) {
    if (b.url) return { type: 'cta_url', text: String(b.text || 'Ouvrir').slice(0, 20), url: String(b.url), merchantUrl: String(b.url) };
    return { type: 'quick_reply', id: String(b.id || ('b' + Math.random().toString(36).slice(2, 7))), text: String(b.text || 'OK').slice(0, 20) };
  });
  try {
    await sock.sendMessage(jid, {
      interactive: {
        header: o.title ? { title: String(o.title).slice(0, 60) } : undefined,
        body: String(o.body || '').slice(0, 1000),
        footer: String(o.footer || 'Kybra').slice(0, 60),
        nativeFlow: { buttons: native, messageVersion: 1 },
      },
    }, o.quoted ? { quoted: o.quoted } : undefined);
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
  const parts = html.split('"videoRenderer":{').slice(1);
  const out = [];
  const seen = new Set();
  for (const p of parts) {
    if (out.length >= (limit || 6)) break;
    const chunk = p.slice(0, 14000);
    const vid = (chunk.match(/"videoId":"([\w-]{11})"/) || [])[1];
    if (!vid || seen.has(vid)) continue;
    seen.add(vid);
    const title = decodeEntities(jstr((chunk.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1] || '')).trim();
    if (!title) continue;
    const owner = decodeEntities(jstr((chunk.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1] || '')).trim();
    const dur = (chunk.match(/"lengthText":\{[^}]*"simpleText":"([^"]+)"/) || [])[1] || '';
    const views = (chunk.match(/"viewCountText":\{"simpleText":"([^"]+)"/) || [])[1] || '';
    out.push({
      title,
      text: [owner, dur, views].filter(Boolean).join(' · ').slice(0, 150) || 'Vidéo YouTube',
      url: 'https://www.youtube.com/watch?v=' + vid,
      image: 'https://i.ytimg.com/vi/' + vid + '/hqdefault.jpg',
      buttonText: 'Regarder',
    });
  }
  return out;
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

// ---------- DuckDuckGo (resultats + og:image) ----------
async function ddgResults(query, limit) {
  const html = await getText('https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(query), 12000);
  if (!html) return [];
  const out = [];
  const seen = new Set();
  const re = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < (limit || 5)) {
    const u = decodeEntities(m[1]);
    if (/duckduckgo\.com/i.test(u) || seen.has(u)) continue;
    const t = stripTags(m[2]);
    if (!t || t.length < 4) continue;
    seen.add(u);
    out.push({ url: u, title: t.slice(0, 100) });
  }
  return out;
}

// ---------- collecte selon la demande ----------
export async function collectCards(rawQuery) {
  let q = String(rawQuery || '').trim();
  if (!q) return [];
  q = q.replace(/^\[\[carousel:/i, '').replace(/\]\]$/, '').trim();
  const urls = q.match(/https?:\/\/[^\s<>"']+/g) || [];
  if (urls.length) {
    const u = urls[0];
    if (/youtube\.com|youtu\.be/i.test(u)) {
      let cards = await ytFromUrl(u);
      if (cards.length < 4) {
        const more = await ytSearch((cards[0] && cards[0].title) || q.replace(u, '').trim() || 'vidéo', 5);
        for (const c of more) if (c.url !== u && !cards.some(function (x) { return x.url === c.url; })) cards.push(c);
      }
      return cards.slice(0, 6);
    }
    const pc = await pageCards(u);
    if (pc.length) return pc;
  }
  const wantsVideo = /(youtube|vid[eé]o|vid[eé]os|clip|clips|film|films|musique|chanson|regarder|regarde|reportage|bande[- ]annonce|trailer)/i.test(q);
  if (wantsVideo) {
    const yt = await ytSearch(q.replace(/^(cherche|trouve|montre[- ]moi|envoie[- ]moi|je veux voir|des|les|du|de la)\s+/i, '').trim(), 6);
    if (yt.length) return yt;
  }
  let cards = await wikiCards(q, 4);
  if (cards.length < 3) {
    const dd = await ddgResults(q, 5);
    for (const r of dd.slice(0, 4)) {
      if (cards.some(function (c) { return c.url === r.url; })) continue;
      const img = await ogImageOnly(r.url);
      if (!img) continue;
      let host = '';
      try { host = new URL(r.url).hostname.replace(/^www\./, ''); } catch (e) {}
      cards.push({ title: r.title, text: host || 'Site web', url: r.url, image: img, buttonText: 'Ouvrir' });
      if (cards.length >= 5) break;
    }
  }
  if (cards.length < 2) {
    const yt = await ytSearch(q, 4);
    for (const c of yt) if (!cards.some(function (x) { return x.url === c.url; })) cards.push(c);
  }
  const uniq = [];
  const seen = new Set();
  for (const c of cards) { if (!c.url || seen.has(c.url)) continue; seen.add(c.url); uniq.push(c); }
  return uniq.slice(0, 6);
}

// ---------- envoi complet a partir d une requete ----------
export async function sendCarouselForQuery(sock, jid, query, quoted) {
  richStats.lastQuery = String(query || '').slice(0, 120);
  const cards = await collectCards(query);
  if (!cards.length) { note('aucune carte pour ' + String(query).slice(0, 60)); richStats.lastMode = 'empty'; return false; }
  const withImg = await Promise.all(cards.map(async function (c) {
    const img = await fetchImage(c.image);
    if (!img) return null;
    return Object.assign({}, c, { buf: img.buf, mime: img.type });
  }));
  const ready = withImg.filter(Boolean).slice(0, 6);
  richStats.lastCards = ready.length;
  if (!ready.length) { richStats.lastMode = 'no-image'; return false; }
  const isVideo = ready.some(function (c) { return /youtube\.com|youtu\.be/i.test(c.url || ''); });
  const intro = isVideo ? '🎬 *Vidéos trouvées*' : '🖼️ *Voici ce que j\'ai trouvé*';
  const ok = await sendCarousel(sock, jid, { intro, cards: ready, footer: 'Kybra · ' + ready.length + ' cartes', quoted });
  if (ok) { richStats.lastMode = 'carrousel-natif'; return true; }
  richStats.lastMode = 'echec';
  return false;
}
