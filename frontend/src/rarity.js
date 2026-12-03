// src/rarity.js — Shared rarity utilities
//
// Centralised here so the badge color logic and the
// "can this card have 2 copies" logic stay in sync.

// Rarities that only get 1 ownership checkbox
const BASIC_RARITIES = new Set([
  'Common',
  'Uncommon',
  'Rare',
  'Rare Holo',
  'Energy',
  'Trainer',
]);

export function isCollectorRarity(rarity) {
  if (!rarity) return false;
  return !BASIC_RARITIES.has(rarity);
}

// Whether a rarity counts as Regular for the Missing Regular / Missing Full
// Art filters. rules = the choices saved on the Admin page ({ rarity:
// 'regular' | 'full_art' }); rarities without one follow the list above.
// Only the filters use this; the 2nd ownership checkbox stays isCollectorRarity.
export function countsAsRegular(rarity, rules = {}) {
  const rule = rarity ? rules[rarity] : null;
  if (rule) return rule === 'regular';
  return !isCollectorRarity(rarity);
}

// Rarities that get a reverse holo version
const REVERSE_HOLO_RARITIES = new Set([
  'Common',
  'Uncommon',
  'Rare',
  'Rare Holo',
  'Trainer',
  'Trainer - Item',
  'Trainer - Supporter',
  'Trainer - Stadium',
]);

export function hasReverseHolo(rarity) {
  if (!rarity) return false;
  return REVERSE_HOLO_RARITIES.has(rarity);
}

// Returns a CSS class suffix and display label for a rarity string.
// Used by the RarityBadge component.
export function rarityMeta(rarity) {
  if (!rarity) return { color: 'var(--rarity-common)', label: '—' };

  const r = rarity.toLowerCase();

  if (r.includes('hyper') || r.includes('gold'))
    return { color: 'var(--rarity-secret)', label: rarity };
  if (r.includes('special illustration') || r.includes('sir'))
    return { color: 'var(--rarity-special)', label: rarity };
  if (r.includes('illustration rare') || r.includes('full art'))
    return { color: 'var(--rarity-ultra)', label: rarity };
  if (r.includes('ultra rare') || r.includes('ex') || r.includes('gx') || r.includes('vstar') || r.includes('vmax'))
    return { color: 'var(--rarity-ultra)', label: rarity };
  if (r.includes('rare holo') || r.includes('holo'))
    return { color: 'var(--rarity-holo)', label: rarity };
  if (r.includes('rare'))
    return { color: 'var(--rarity-rare)', label: rarity };
  if (r.includes('uncommon'))
    return { color: 'var(--rarity-uncommon)', label: rarity };

  return { color: 'var(--rarity-common)', label: rarity };
}

// A short name for a rarity, for the phone's set table (no room for
// "Special Illustration Rare" there). Rarities not listed use their initials.
const SHORT_RARITY = {
  'Common': 'C', 'Uncommon': 'U', 'Rare': 'R', 'Holo Rare': 'H', 'Rare Holo': 'H',
  'Double Rare': 'RR', 'Ultra Rare': 'UR', 'Illustration Rare': 'IR',
  'Special Illustration Rare': 'SIR', 'Hyper Rare': 'HR', 'Secret Rare': 'SR',
  'ACE SPEC Rare': 'ACE', 'Rare Ace': 'ACE', 'Rare BREAK': 'BRK', 'Promo': 'P',
  'Shiny Rare': 'S', 'Shiny Holo Rare': 'SH', 'Shiny Ultra Rare': 'SUR',
  'Radiant Rare': 'RAD', 'Rainbow Rare': 'RNB', 'Prism Rare': 'PS',
  'Pikachu Rare': 'PIKA', 'Code Card': 'CODE', 'Unconfirmed': '?',
};

export function shortRarity(rarity) {
  if (!rarity) return '—';
  if (SHORT_RARITY[rarity]) return SHORT_RARITY[rarity];
  return rarity.split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 4);
}

// Formats a price number as "$12.34" or "—" if null
export function formatPrice(value) {
  if (value === null || value === undefined) return '—';
  return `$${parseFloat(value).toFixed(2)}`;
}
