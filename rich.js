// Boutons cliquables, carrousel de cartes et collecte d images depuis le web.
export const richStats = { buttons: 0, buttonFails: 0, carousels: 0, carouselFails: 0, singleCards: 0, lastQuery: null, lastMode: null, lastCards: 0, history: [] };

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

// ---------- une carte avec gros bouton lien ----------
export async function sendCardButton(sock, jid, card, quoted) {
  try {
    await sock.sendMessage(jid, {
      interactive: {
        header: { title: String(card.title || '').slice(0, 60), image: card.buf, hasMediaAttachment: true },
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

// ---------- carrousel ----------
export async function sendCarousel(sock, jid, opts) {
  const o = opts || {};
  const cards = (o.cards || []).filter(function (c) { return c && c.buf; }).slice(0, 8);
  if (!cards.length) return false;
  const proto_cards = cards.map(function (c) {
    const b = c.url
      ? [{ type: 'cta_url', text: String(c.buttonText || 'Regarder').slice(0, 20), url: c.url, merchantUrl: c.url }]
      : [{ type: 'quick_reply', id: String(c.id || 'card'), text: String(c.buttonText || 'Voir').slice(0, 20) }];
    return {
      header: { title: String(c.title || '').slice(0, 60), image: c.buf, hasMediaAttachment: true },
      body: { text: String(c.text || '').slice(0, 160) },
      footer: { text: String(c.footer || 'Kybra').slice(0, 60) },
      nativeFlowMessage: { messageVersion: 1, buttons: b },
    };
  });
  // 1) API native Baileys v7 : sendMessage({ interactive: { carousel } })
  try {
    const opt = {};
    if (o.quoted) opt.quoted = o.quoted;
    await sock.sendMessage(jid, {
      interactive: {
        body: String(o.intro || 'Balaie pour voir').slice(0, 300),
        footer: String(o.footer || 'Kybra').slice(0, 60),
        carousel: {
          cards: cards.map(function (c) {
            return {
              header: { title: String(c.title || '').slice(0, 60), image: c.buf },
              body: String(c.text || '').slice(0, 160),
              footer: 'Kybra',
              buttons: [{ type: 'cta_url', text: String(c.buttonText || 'Regarder').slice(0, 20), url: c.url, merchantUrl: c.url }],
            };
          }),
          messageVersion: 1,
        },
      },
    }, opt);
    richStats.carousels++;
    return true;
  } catch (e) {
    note('carrousel API echec ' + e.message);
  }
  // 2) Proto brut (viewOnceMessage) avec relayMessage
  try {
    const mod = await import('baileys');
    const proto = mod.proto || (mod.default && mod.default.proto);
    const gen = mod.generateWAMessageFromContent || (mod.default && mod.default.generateWAMessageFromContent);
    if (proto && gen) {
      const msg = gen(jid, {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
            interactiveMessage: proto.Message.InteractiveMessage.fromObject({
              body: { text: String(o.intro || 'Balaie pour voir').slice(0, 300) },
              footer: { text: String(o.footer || 'Kybra').slice(0, 60) },
              carouselMessage: { cards: proto_cards, messageVersion: 1 },
            }),
          },
        },
      }, { userJid: sock.user && sock.user.id });
      await sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
      richStats.carousels++;
      return true;
    }
  } catch (e) {
    note('carrousel proto echec ' + e.message);
  }
  // 3) Repli : une image par carte avec legende
  try {
    for (const c of cards) {
      const caption = '*' + String(c.title || '').slice(0, 90) + '*' + (c.text ? '\n' + String(c.text).slice(0, 180) : '') + (c.url ? '\n' + c.url : '');
      await sock.sendMessage(jid, { image: c.buf, caption }, o.quoted ? { quoted: o.quoted } : undefined);
    }
    richStats.carouselFails++;
    return true;
  } catch (e) {
    note('carrousel repli echec ' + e.message);
    return false;
  }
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
  if (ready.length === 1) {
    const c = ready[0];
    const ok1 = await sendCardButton(sock, jid, c, quoted);
    if (ok1) { richStats.lastMode = 'carte'; return true; }
  }
  const isVideo = ready.some(function (c) { return /youtube\.com|youtu\.be/i.test(c.url || ''); });
  const intro = isVideo ? '🎬 *Vidéos trouvées* — balaie pour voir' : '🖼️ *Voici ce que j\'ai trouvé* — balaie pour voir';
  const ok = await sendCarousel(sock, jid, { intro, cards: ready, footer: 'Kybra · ' + ready.length + ' cartes', quoted });
  if (ok) { richStats.lastMode = 'carrousel'; return true; }
  richStats.lastMode = 'echec';
  return false;
}
