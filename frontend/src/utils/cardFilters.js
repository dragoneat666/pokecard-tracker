// utils/cardFilters.js — Shared card filtering
//
// The set page and the export builder both filter cards with these, so the
// quick filters (Missing Regular, Missing Reverse, ...) always mean the same
// thing in both places.

import { countsAsRegular } from '../rarity.js';

// Whether a card has a reverse holo (or 1st edition) version in this set.
export function hasVariant(card, variantType) {
  return variantType === 'first_edition' ? card.has_first_edition : card.has_reverse_holo;
}

// A card TCGplayer lists only as a reverse holo (cards.reverse_only): in a
// set with a Reverse Holo column its one box sits there, though owning it is
// still `owned`, so it counts as a missing reverse, not a missing regular.
export function showsAsReverseOnly(card, variantType) {
  return !!card.reverse_only && variantType === 'reverse_holo';
}

// rarityRules: the Regular / Full Art choices from the Admin page, sent along
// with the set (GET /api/sets/:id -> rarityRules).
export function matchesQuickFilter(card, quickFilter, variantType, rarityRules) {
  const variant = hasVariant(card, variantType);
  const reverseOnly = showsAsReverseOnly(card, variantType);
  switch (quickFilter) {
    case 'missing_regular': return card.owned === 0 && !reverseOnly && countsAsRegular(card.rarity, rarityRules);
    case 'missing_fullart': return card.owned === 0 && !reverseOnly && !countsAsRegular(card.rarity, rarityRules);
    case 'missing_reverse': return (!!variant && card.reverse_owned === 0) || (reverseOnly && card.owned === 0);
    case 'missing_all':     return card.owned === 0 || (!!variant && card.reverse_owned === 0);
    case 'owned':           return card.owned >= 1 || card.reverse_owned >= 1;
    default:                return true;
  }
}

export function matchesSearch(card, search) {
  if (!search) return true;
  const q = search.toLowerCase();
  return card.name.toLowerCase().includes(q) ||
    card.card_number.includes(search) ||
    card.pokemon_type?.toLowerCase().includes(q) ||
    card.rarity?.toLowerCase().includes(q) ||
    card.storage?.toLowerCase().includes(q);
}
