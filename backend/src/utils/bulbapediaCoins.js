// utils/bulbapediaCoins.js — Read the coin list from a Bulbapedia coin page
//
// Bulbapedia's "Coin (TCG)/Generations ..." pages list every coin as its own
// small box (a "roundy" table): the coin's picture, then Release date, Region
// and Release (the product it came in) rows, then a Description row. The boxes
// sit under one heading per generation ("Generation I"...), in release order.
//
// Coins have no names on the page, so one is made from the picture's file
// name: "Wizards_Silver_Chansey_Coin.png" -> "Silver Chansey" (the first part
// is a product code). A coin whose picture hasn't been uploaded yet still has
// its planned file name in the broken picture's upload link
// ("Special:Upload?wpDestFile=PBLBL_Gold_Tepig_Coin.png"), so that is used.
//
// extractCoins is pure (HTML in, data out) so it can be tested against a saved
// page without touching the network or the database.

import { pickImageUrl, textOf } from './bulbapediaPictures.js';

// "Wizards_Silver_Chansey_Coin.png" -> "Silver Chansey",
// "VS_Alto_Mare_LatiasLatios_Coin.png" -> "Alto Mare Latias Latios".
export function coinName(file) {
  const words = (file || '').replace(/\.[a-z]+$/i, '').split('_').filter(Boolean);
  if (words.length > 0 && /^coin$/i.test(words[words.length - 1])) words.pop();
  if (words.length > 2) words.shift();
  return words.join(' ').replace(/([a-z])([A-Z])/g, '$1 $2');
}

// The coin's size, from its description: "Large-sized, Green Mirror Holofoil..."
// -> "Large" (also "Jumbo sized"); "Metal Coin featuring..." -> "Metal".
// Descriptions that don't say (mostly older cardboard coins) are Regular.
// Migration 0.7.23 does the same for coins imported before sizes existed.
export function coinSize(description) {
  if (!description) return null;
  const sized = description.match(/\b([a-z]+)[- ]sized\b/i);
  if (sized) return sized[1][0].toUpperCase() + sized[1].slice(1).toLowerCase();
  if (/\bmetal coin\b/i.test(description)) return 'Metal';
  return 'Regular';
}

// The original file name behind a picture URL, thumbnail or not:
// ".../thumb/c/cb/SP_Silver_Chansey_Coin.png/120px-SP_Silver_Chansey_Coin.png" -> "SP_Silver_Chansey_Coin.png"
function fileOf(url) {
  const parts = url.split('/');
  const last = parts[parts.length - 1];
  const file = /^\d+px-/.test(last) ? parts[parts.length - 2] : last;
  try {
    return decodeURIComponent(file);
  } catch {
    return file;
  }
}

const cellText = html => textOf(html.replace(/<br\s*\/?>/gi, ' / '));

// The planned file name of a picture that isn't uploaded yet, from the broken
// picture's link: "...Special:Upload?wpDestFile=PBLBL_Gold_Tepig_Coin.png" -> "PBLBL_Gold_Tepig_Coin.png".
function missingFileOf(box) {
  const m = box.match(/wpDestFile=([^"&]+)/i);
  if (!m) return '';
  try {
    return decodeURIComponent(m[1]).replace(/ /g, '_');
  } catch {
    return m[1];
  }
}

// Returns [{ generation, region, releasedIn, releaseDate, description, size,
// imageUrl, file, name, key, oldKey }] in page order. key identifies the entry on later imports:
// boxes that look identical (same region, product, date and picture) get #2, #3.
// A coin with no picture is keyed by its planned file name, so its key stays the
// same once the picture is uploaded. oldKey is set on those: the key versions
// before 0.7.62 gave them (no file name at all), so coins imported back then can
// be found and given their name.
export function extractCoins(html) {
  const start = html.search(/class="[^"]*\bmw-parser-output\b/);
  const body = start >= 0 ? html.slice(start) : html;
  const coins = [];
  const seen = new Map();
  const seenOld = new Map();
  let generation = null;

  const re = /<h([23])\b[^>]*>([\s\S]*?)<\/h\1>|<table\b[^>]*\bclass="roundy"[^>]*>([\s\S]*?)<\/table>/gi;
  for (const m of body.matchAll(re)) {
    if (m[1]) {
      generation = textOf(m[2]).replace(/\[edit\]/gi, '').trim();
      continue;
    }
    const box = m[3];
    if (!generation || !/<b>\s*Release date\s*<\/b>/i.test(box)) continue;

    const field = label => {
      const f = box.match(new RegExp(`<b>\\s*${label}\\s*</b>\\s*</t[dh]>\\s*<t[dh][^>]*>([\\s\\S]*?)</t[dh]>`, 'i'));
      return f ? cellText(f[1]) : '';
    };
    const desc = box.match(/<b>\s*Description:?\s*<\/b>([\s\S]*?)<\/t[dh]>/i);
    const img = box.match(/<img\b[^>]*>/i);
    const imageUrl = img ? pickImageUrl(img[0]) : null;
    const file = imageUrl ? fileOf(imageUrl) : missingFileOf(box);

    const coin = {
      generation,
      region: field('Region') || 'Unknown',
      releasedIn: field('Release'),
      releaseDate: field('Release date'),
      description: desc ? cellText(desc[1]) : '',
      imageUrl,
      file,
      name: coinName(file) || 'Coin',
    };
    coin.size = coinSize(coin.description);
    const base = [coin.region, coin.releasedIn, coin.releaseDate, file].join('|');
    const n = (seen.get(`${generation}|${base}`) || 0) + 1;
    seen.set(`${generation}|${base}`, n);
    coin.key = n > 1 ? `${base}#${n}` : base;
    if (!imageUrl && file) {
      const old = [coin.region, coin.releasedIn, coin.releaseDate, ''].join('|');
      const k = (seenOld.get(`${generation}|${old}`) || 0) + 1;
      seenOld.set(`${generation}|${old}`, k);
      coin.oldKey = k > 1 ? `${old}#${k}` : old;
    }
    coins.push(coin);
  }
  return coins;
}
