// jobs/priceSync.js
//
// Hybrid import using two APIs:
//   1. TCGTracking (primary)  — card list, has_reverse_holo, image_url, prices, symbol_url,
//                               type / stage when PokéWallet has none, illustrator when TCGdex has none
//   2. PokéWallet  (secondary) — pokemon_type, stage, tcg_card_id, set metadata
// plus TCGdex for illustrators — its name wins over TCGTracking's (utils/cardDetails.js).
//
// Import flow (per set):
//   Step 1: TCGTracking search  — find set ID and symbol URL
//   Step 2: TCGTracking cards   — full card list with reverse holo flags and images
//   Step 3: PokéWallet cards
//   Step 4: PokéWallet sets     — set metadata (release_date, set_code, language, series)
//   Step 5: Insert set into DB
//   Step 6: Insert cards merging both sources
//   Step 7: Kick off price refresh
//
// Price refresh flow (per set, 1 API call):
//   TCGTracking /sets/{id}/pricing — returns all prices keyed by TCGTracking product ID
//   (also fills a blank has_reverse_holo when a card has a Reverse Holofoil price)

import cron from 'node-cron';
import { query } from '../db.js';
import { downloadAndLocalizeImage } from '../utils/imageDownload.js';
import { getGradedPricesByTcgPlayerId } from '../utils/gradedPricing.js';
import { tcgtrackingFetch } from '../utils/tcgtracking.js';
import { readCardDetails, applyTcgdexIllustrators } from '../utils/cardDetails.js';
import { placeEnergiesFromImport } from '../utils/energySets.js';

const POKEWALLET_BASE  = 'https://api.pokewallet.io';
const API_KEY = process.env.TCG_API_KEY;

// ─── POKEWALLET FETCH ─────────────────────────────────────────────────────────
async function pokewalletFetch(path) {
  if (!API_KEY) throw new Error('TCG_API_KEY is not set');

  const url = `${POKEWALLET_BASE}${path}`;
  console.log(`📡 PokéWallet API: GET ${path}`);

  const response = await fetch(url, {
    headers: { 'X-API-Key': API_KEY, 'Accept': 'application/json' },
  });

  const remaining = response.headers.get('X-RateLimit-Remaining-Day');
  const limit     = response.headers.get('X-RateLimit-Limit-Day');
  if (remaining !== null) {
    console.log(`   Rate limit: ${remaining}/${limit} daily requests remaining`);
  }

  if (response.status === 429) throw new Error('PokéWallet rate limit exceeded');
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`PokéWallet API error ${response.status}: ${body}`);
  }
  return response.json();
}

// ─── DATE PARSER ─────────────────────────────────────────────────────────────
// PokéWallet returns dates like "22nd May, 2026" — convert to YYYY-MM-DD
function parsePokeWalletDate(dateStr) {
  if (!dateStr) return null;
  try {
    const cleaned = dateStr.replace(/(\d+)(st|nd|rd|th)/, '$1');
    const date = new Date(cleaned);
    if (isNaN(date.getTime())) return null;
    return date.toISOString().split('T')[0];
  } catch {
    return null;
  }
}

// ─── SERIES RESOLVER ─────────────────────────────────────────────────────────
// Checks series_map table first. If no entry exists, tries to auto-detect
// from the set name prefix (e.g. "ME04: Chaos Rising" → "ME" → "Mega Evolution").
// Saves the result to series_map so reimports never overwrite it.
const PREFIX_SERIES_MAP = {
  'XY':   'XY',
  'SM':   'Sun & Moon',
  'SWSH': 'Sword & Shield',
  'SV':   'Scarlet & Violet',
  'ME':   'Mega Evolution',
};

async function resolveSeriesForSet(setCode, setName) {
  if (!setCode) return null;

  // Step 1: existing table entry wins — never overwrite
  const existing = await query(
    'SELECT series FROM series_map WHERE set_code = $1',
    [setCode]
  );
  if (existing.rows.length > 0) return existing.rows[0].series;

  // Step 2: auto-detect from "XX##: Name" pattern
  let detectedSeries = null;
  if (setName?.includes(':')) {
    const prefix = setName.split(':')[0].match(/^[A-Z]+/)?.[0] || '';
    detectedSeries = PREFIX_SERIES_MAP[prefix] || null;
  }

  // Step 3: save result so reimports skip detection next time
  await query(
    `INSERT INTO series_map (set_code, series, is_manual)
     VALUES ($1, $2, false)
     ON CONFLICT (set_code) DO NOTHING`,
    [setCode, detectedSeries || 'Unknown']
  );

  return detectedSeries;
}

// ─── SEARCH SETS ──────────────────────────────────────────────────────────────
// Called from POST /api/sets/search-tcg
// Uses TCGTracking search which is fast and accurate
export async function searchSets(searchQuery) {
  const data = await tcgtrackingFetch(`/search?q=${encodeURIComponent(searchQuery)}`);
  const sets = data.sets || [];

  // Normalize to the shape the frontend expects
  return sets.map(s => ({
    set_id:       String(s.id),
    name:         s.name,
    set_code:     s.abbreviation,
    card_count:   s.product_count,
    release_date: s.published_on,
    symbol_url:   s.set_symbol_url,
  }));
}

// ─── IMPORT SET CARDS ─────────────────────────────────────────────────────────
export async function importSetCards(tcgSetId) {
  // ── Step 1: TCGTracking — full card list ───────────────────────────────────
  console.log(`\n📦 Starting import for set ${tcgSetId}`);
  console.log('   Step 1: Fetching cards from TCGTracking...');

  const tcgData = await tcgtrackingFetch(`/sets/${tcgSetId}`);

  // Some sets (Journey Together) list sealed product in the card list with
  // fake numbers like "TG12", so a null-number check isn't enough. The set's
  // /sealed endpoint is the authoritative list; code cards are digital codes.
  const sealedData = await tcgtrackingFetch(`/sets/${tcgSetId}/sealed`);
  const sealedIds = new Set((sealedData.products || []).map(p => p.id));
  const tcgCards = (tcgData.products || []).filter(p =>
    p.number !== null && p.rarity !== 'Code Card' && !sealedIds.has(p.id)
  );

  console.log(`   TCGTracking: ${tcgCards.length} cards found`);

  // Build a map of card_number → TCGTracking card data
  // This lets us look up by card number when merging with PokéWallet data
  const tcgMap = new Map();
  for (const card of tcgCards) {
    tcgMap.set(card.number, card);
  }

  // Also get TCGTracking search result for symbol URL
  const searchData = await tcgtrackingFetch(`/search?q=${encodeURIComponent(tcgData.set_name)}`);
  const tcgSet = searchData.sets?.find(s => String(s.id) === String(tcgSetId));
  const symbolUrl = tcgSet?.set_symbol_url || null;

  const logoUrl = null; // Logo set manually via Set Edit Modal

  // ── Step 2: PokéWallet — set metadata + card types/stages ─────────────────
  console.log('   Step 2: Fetching set metadata from PokéWallet...');

  let pokeSet = null;
  let pokeCardMap = new Map(); // card_number → { pokemon_type, stage, tcg_card_id }

  try {
    const allSets = await pokewalletFetch('/sets');
    const sets = Array.isArray(allSets) ? allSets : (allSets.data || []);
    pokeSet = sets.find(s => s.set_id === String(tcgSetId));

    if (pokeSet) {
      console.log(`   PokéWallet: Found set "${pokeSet.name}" (${pokeSet.set_code})`);

      // Paginate through cards to get type/stage data
      let page = 1;
      let hasMore = true;
      while (hasMore) {
        const cardsData = await pokewalletFetch(`/sets/${pokeSet.set_id}?page=${page}&limit=50`);
        const pageCards = Array.isArray(cardsData) ? cardsData : (cardsData.cards || []);

        for (const card of pageCards) {
          const num = card.card_info?.card_number || card.number || '';
          if (num) {
            pokeCardMap.set(num, {
              pokemon_type: card.card_info?.card_type || null,
              stage:        card.card_info?.stage || null,
              tcg_card_id:  card.id || null,
            });
          }
        }

        hasMore = pageCards.length === 50;
        page++;
      }
      console.log(`   PokéWallet: Got type/stage data for ${pokeCardMap.size} cards`);
    } else {
      console.log(`   PokéWallet: Set ${tcgSetId} not found — type/stage will be null`);
    }
  } catch (err) {
    console.error(`   PokéWallet fetch failed (non-fatal): ${err.message}`);
  }

  // ── Step 3: Insert set into DB ─────────────────────────────────────────────
  console.log('   Step 3: Inserting set into database...');

  const setResult = await query(`
    INSERT INTO sets (tcg_id, name, series, total_cards, release_date, logo_url, set_code, symbol_url, language, date_manual)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    ON CONFLICT (tcg_id) DO UPDATE SET
      name         = EXCLUDED.name,
      series       = EXCLUDED.series,
      total_cards  = EXCLUDED.total_cards,
      release_date = CASE WHEN sets.date_manual THEN sets.release_date ELSE EXCLUDED.release_date END,
      logo_url     = CASE WHEN sets.logo_url IS NULL THEN EXCLUDED.logo_url ELSE sets.logo_url END,
      set_code     = EXCLUDED.set_code,
      symbol_url   = CASE WHEN sets.symbol_url IS NULL THEN EXCLUDED.symbol_url ELSE sets.symbol_url END,
      language     = EXCLUDED.language
    RETURNING *
  `, [
    String(tcgSetId),
    tcgData.set_name,
    await resolveSeriesForSet(tcgSet?.abbreviation || pokeSet?.set_code, tcgData.set_name),
    tcgCards.length,
    tcgSet?.published_on || (pokeSet ? parsePokeWalletDate(pokeSet.release_date) : null),
    logoUrl,
    tcgSet?.abbreviation || pokeSet?.set_code || null,
    symbolUrl,
    pokeSet?.language || 'eng',
    false,
  ]);

  const set = setResult.rows[0];
  console.log(`   ✅ Set "${set.name}" saved (DB id: ${set.id})`);

  // Download and localize symbol_url if it's still a remote URL (first import only —
  // the CASE WHEN above already protects existing local values from being touched)
  if (set.symbol_url && !set.symbol_url.startsWith(process.env.BACKEND_PUBLIC_URL || 'http://100.92.56.206:14001')) {
    const localSymbolUrl = await downloadAndLocalizeImage(set.symbol_url, set.id, 'symbol');
    if (localSymbolUrl !== set.symbol_url) {
      await query('UPDATE sets SET symbol_url = $1 WHERE id = $2', [localSymbolUrl, set.id]);
      set.symbol_url = localSymbolUrl;
    }
  }

  // ── Step 4: Insert cards ───────────────────────────────────────────────────
  console.log('   Step 4: Inserting cards...');

  let inserted = 0;
  let skipped  = 0;

  for (const tcgCard of tcgCards) {
    const cardName = tcgCard.name;
    if (!cardName) { skipped++; continue; }

    // Look up PokéWallet data for this card number
    const pokeCard = pokeCardMap.get(tcgCard.number) || {};

    // Determine has_reverse_holo from cardtrader properties
    const hasReverseHolo = tcgCard.cardtrader?.[0]?.properties
      ?.some(p => p.name === 'pokemon_reverse') ?? null;

    const hasFirstEdition = tcgCard.cardtrader?.[0]?.properties
      ?.some(p => p.name === 'first_edition') ?? null;

    // Illustrator, plus type / stage when PokéWallet has none (utils/cardDetails.js).
    // A reimport never replaces an illustrator from TCGdex (Step 5 refreshes
    // those), and keeps the old one when TCGTracking has none.
    const details = readCardDetails(tcgCard);

    await query(`
      INSERT INTO cards (
        set_id, tcgtracking_id, card_number, name,
        pokemon_type, rarity, has_reverse_holo, has_first_edition, image_url, stage,
        illustrator, illustrator_source
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (tcgtracking_id) WHERE tcgtracking_id IS NOT NULL DO UPDATE SET
        card_number      = EXCLUDED.card_number,
        name             = EXCLUDED.name,
        pokemon_type     = CASE WHEN cards.type_manual THEN cards.pokemon_type ELSE EXCLUDED.pokemon_type END,
        rarity           = EXCLUDED.rarity,
        has_reverse_holo = CASE WHEN cards.reverse_only THEN NULL ELSE EXCLUDED.has_reverse_holo END,
        has_first_edition = EXCLUDED.has_first_edition,
        image_url        = EXCLUDED.image_url,
        stage            = EXCLUDED.stage,
        illustrator      = CASE WHEN cards.illustrator_source = 'tcgdex' OR EXCLUDED.illustrator IS NULL
                                THEN cards.illustrator ELSE EXCLUDED.illustrator END,
        illustrator_source = CASE WHEN cards.illustrator_source = 'tcgdex' OR EXCLUDED.illustrator IS NULL
                                THEN cards.illustrator_source ELSE EXCLUDED.illustrator_source END,
        tcgtracking_id   = EXCLUDED.tcgtracking_id
    `, [
      set.id,
      tcgCard.id,
      tcgCard.number,
      cardName,
      pokeCard.pokemon_type || details.cardType || null,
      tcgCard.rarity || null,
      hasReverseHolo,
      hasFirstEdition,
      tcgCard.image_url || null,
      pokeCard.stage || details.stage || null,
      details.illustrator,
      details.illustrator ? 'tcgtracking' : null,
    ]);
    inserted++;
  }

  console.log(`   ✅ Inserted/updated ${inserted} cards (${skipped} skipped) for ${set.name}`);

  // Basic energies TCGplayer lists without a number go to the series'
  // energies set, when there is one (utils/energySets.js). Non-fatal.
  try {
    await placeEnergiesFromImport(set.series, String(tcgSetId), tcgData.products || []);
  } catch (err) {
    console.error(`   Unnumbered energies failed for ${set.name} (non-fatal): ${err.message}`);
  }

  // ── Step 5: Illustrators from TCGdex (they win over TCGTracking's) ────────
  // In the background like the price refresh; a failure only leaves
  // TCGTracking's names (or blanks) until the next reimport / fill-in.
  applyTcgdexIllustrators(set.id).catch(err => {
    console.error(`TCGdex illustrators failed for ${set.name} (non-fatal):`, err.message);
  });

  // ── Step 6: Kick off price refresh ────────────────────────────────────────
  refreshPricesForSet(set.id).catch(err => {
    console.error(`Initial price fetch failed for ${set.name}:`, err.message);
  });

  query('REFRESH MATERIALIZED VIEW CONCURRENTLY set_summary_cache').catch(err =>
    console.error('Cache refresh failed:', err.message)
  );
  return set;
}

// ─── SYNC SEALED PRODUCTS ─────────────────────────────────────────────────────
// Upserts the set's sealed product (boxes, ETBs, blisters, ...) into
// sealed_products with current prices from the set's /pricing response.
// owned is never touched, so counts survive every sync.
async function syncSealedProducts(setId, tcgSetId, prices) {
  const sealedData = await tcgtrackingFetch(`/sets/${tcgSetId}/sealed`);
  const products = (sealedData.products || []).filter(p => p.rarity !== 'Code Card');

  for (const product of products) {
    const normal = prices[String(product.id)]?.tcg?.['Normal'] || {};
    await query(`
      INSERT INTO sealed_products (set_id, tcgtracking_id, name, image_url, market_price, low_price, price_updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, NOW())
      ON CONFLICT (tcgtracking_id) DO UPDATE SET
        set_id           = EXCLUDED.set_id,
        name             = EXCLUDED.name,
        image_url        = EXCLUDED.image_url,
        market_price     = EXCLUDED.market_price,
        low_price        = EXCLUDED.low_price,
        price_updated_at = NOW()
    `, [setId, product.id, product.name, product.image_url || null, normal.market ?? null, normal.low ?? null]);
  }

  console.log(`   ✅ Synced ${products.length} sealed products`);
}

// ─── REFRESH PRICES FOR SET ───────────────────────────────────────────────────
// One API call to TCGTracking gets all prices for the whole set.
export async function refreshPricesForSet(setId) {
  // Get the set's tcg_id (= TCGTracking set ID)
  const { rows: setRows } = await query(
    'SELECT tcg_id, name, variant_type FROM sets WHERE id = $1', [setId]
  );
  if (!setRows[0]) return;
  const { tcg_id, name: setName, variant_type } = setRows[0];

  // Cards priced from another set's list: the energies in an energies set
  // (utils/energySets.js) come from the sets TCGplayer lists them in.
  const { rows: sourceRows } = await query(`
    SELECT DISTINCT source_tcg_id FROM cards
    WHERE set_id = $1 AND source_tcg_id IS NOT NULL AND source_tcg_id IS DISTINCT FROM $2
  `, [setId, tcg_id]);

  if (!tcg_id && sourceRows.length === 0) {
    console.log(`   Set ${setId} has no tcg_id, skipping price refresh`);
    return;
  }

  console.log(`💰 Refreshing prices for: ${setName}`);

  // Fetch all prices for the set in one call (plus one per source set)
  const prices = {};
  if (tcg_id) {
    const priceData = await tcgtrackingFetch(`/sets/${tcg_id}/pricing`);
    Object.assign(prices, priceData.prices || {});
  }
  for (const { source_tcg_id } of sourceRows) {
    const sourceData = await tcgtrackingFetch(`/sets/${source_tcg_id}/pricing`);
    Object.assign(prices, sourceData.prices || {});
  }

  // The cards to price, each with the TCGplayer product its price is under:
  // this set's own cards (tcgtracking_id), plus cards anywhere that were
  // copied from one of this pricing list's products (price_product_id, set by
  // Set Tools -> Import Card). variant_type is the card's own set's.
  const productIds = Object.keys(prices).map(Number).filter(Number.isInteger);
  const { rows: cards } = await query(`
    SELECT c.id, c.name, c.tcgtracking_id AS product_id, c.reverse_only, c.has_reverse_holo, s.variant_type
    FROM cards c JOIN sets s ON s.id = c.set_id
    WHERE c.set_id = $1 AND c.tcgtracking_id IS NOT NULL
    UNION ALL
    SELECT c.id, c.name, c.price_product_id, c.reverse_only, c.has_reverse_holo, s.variant_type
    FROM cards c JOIN sets s ON s.id = c.set_id
    WHERE c.tcgtracking_id IS NULL AND c.price_product_id = ANY($2::int[])
  `, [setId, productIds]);

  // A set can hold only sealed product (My First Battle: TCGplayer lists its
  // cards without numbers, so none are imported) — still fetch the pricing
  // so the sealed sync below runs.
  if (cards.length === 0) {
    console.log(`   No TCGTracking-linked cards in set ${setId} — syncing sealed product only`);
  }

  // Reverse-only cards: TCGplayer lists them only as a reverse holo (a
  // "Reverse Holofoil" price and no regular one): Ascended Heroes' Poke Ball
  // pattern cards, the 30th Celebration deck reverse holos, ... They get one
  // box, under Reverse Holo, that is still `owned`, and their price is stored
  // as the market price so it counts in the set's value. has_reverse_holo is
  // cleared so the master set doesn't count them twice. A card you've ticked a
  // separate reverse holo for is left alone, so no tick ever disappears; one
  // that gets a regular price again goes back to normal.
  const REGULAR_PRICE_KEYS = ['Normal', 'Holofoil', '1st Edition Holofoil', 'Unlimited Holofoil', '1st Edition', 'Unlimited'];
  const tcgOf = card => prices[String(card.product_id)]?.tcg || null;
  const listedReverseOnly = card => {
    const tcg = tcgOf(card);
    return !!tcg && card.variant_type !== 'first_edition'
      && !!tcg['Reverse Holofoil'] && !REGULAR_PRICE_KEYS.some(k => tcg[k]);
  };
  const toReverseOnly = cards.filter(c => listedReverseOnly(c)).map(c => c.id);
  const toNormal = cards.filter(c => c.reverse_only && tcgOf(c) && !listedReverseOnly(c)).map(c => c.id);
  if (toReverseOnly.length > 0) {
    const { rows: marked } = await query(`
      UPDATE cards SET reverse_only = true, has_reverse_holo = NULL
      WHERE id = ANY($1::int[]) AND (NOT reverse_only OR has_reverse_holo IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM reverse_holos rh WHERE rh.card_id = cards.id AND rh.owned > 0)
      RETURNING id
    `, [toReverseOnly]);
    if (marked.length > 0) console.log(`   🔂 ${marked.length} cards are reverse holo only`);
  }
  if (toNormal.length > 0) {
    await query('UPDATE cards SET reverse_only = false WHERE id = ANY($1::int[])', [toNormal]);
    console.log(`   ${toNormal.length} cards are no longer reverse holo only`);
  }
  const { rows: flagRows } = await query(
    'SELECT id FROM cards WHERE id = ANY($1::int[]) AND reverse_only', [cards.map(c => c.id)]
  );
  const reverseOnlyNow = new Set(flagRows.map(r => r.id));

  let updated = 0;
  for (const card of cards) {
    const cardPrices = tcgOf(card) || {};

    const normalPrices            = cardPrices['Normal']                || {};
    const holofoilPrices          = cardPrices['Holofoil']              || {};
    const reverseHoloPrices       = cardPrices['Reverse Holofoil']      || {};
    const firstEditionHoloPrices  = cardPrices['1st Edition Holofoil']  || {};
    const unlimitedHoloPrices     = cardPrices['Unlimited Holofoil']    || {};
    const firstEditionPrices      = cardPrices['1st Edition']           || {};
    const unlimitedPrices         = cardPrices['Unlimited']             || {};

    let marketPrice        = normalPrices.market          || holofoilPrices.market         || unlimitedHoloPrices.market  || unlimitedPrices.market   || null;
    let lowPrice           = normalPrices.low             || holofoilPrices.low            || unlimitedHoloPrices.low     || unlimitedPrices.low      || null;
    const isFirstEdition = card.variant_type === 'first_edition';
    let reverseHoloPrice = isFirstEdition
      ? (firstEditionHoloPrices.market || firstEditionPrices.market || null)
      : (reverseHoloPrices.market || null);
    const holofoilPrice = isFirstEdition
      ? null
      : (firstEditionHoloPrices.market || firstEditionPrices.market || null);

    // A reverse-only card's one price is its price
    if (reverseOnlyNow.has(card.id) && !marketPrice) {
      marketPrice = reverseHoloPrices.market || null;
      lowPrice = reverseHoloPrices.low || null;
      reverseHoloPrice = null;
    }

    if (!marketPrice && !reverseHoloPrice) continue;

    await query(`
      INSERT INTO prices (card_id, market_price, low_price, reverse_holo_price, holofoil_price)
      VALUES ($1, $2, $3, $4, $5)
    `, [card.id, marketPrice, lowPrice, reverseHoloPrice, holofoilPrice]);

    updated++;
  }

  console.log(`   ✅ Updated prices for ${updated}/${cards.length} cards in ${setName}`);

  // Reverse holo flag from the prices, for cards CardTrader says nothing about.
  // CardTrader (in the card list) is where has_reverse_holo normally comes from,
  // but it lists a brand-new set late (Delta Reign: 13 of 162 products in its
  // first days), so every card was left blank and showed no Reverse Holo
  // checkbox. A TCGplayer "Reverse Holofoil" price means the card has one (on
  // Destined Rivals the two agree card for card). Only blanks are filled — a yes
  // or no from CardTrader is never changed. 1st edition sets show a 1st Edition
  // checkbox instead (has_first_edition), so they're left out, and so are
  // reverse-only cards (their one box is the reverse holo).
  {
    const reverseIds = cards
      .filter(card => card.variant_type !== 'first_edition' && !reverseOnlyNow.has(card.id) && tcgOf(card)?.['Reverse Holofoil'])
      .map(card => card.id);
    if (reverseIds.length > 0) {
      const { rowCount } = await query(`
        UPDATE cards SET has_reverse_holo = true
        WHERE id = ANY($1::int[]) AND has_reverse_holo IS NULL AND NOT reverse_only
      `, [reverseIds]);
      if (rowCount > 0) console.log(`   🔁 Marked ${rowCount} cards as having a reverse holo (from their TCGplayer price)`);
    }
  }

  // Sealed product rides along on the same pricing response. Non-fatal so a
  // sealed hiccup never blocks the graded pass below.
  try {
    if (tcg_id) await syncSealedProducts(setId, tcg_id, prices);
  } catch (err) {
    console.error(`   Sealed sync failed for ${setName} (non-fatal): ${err.message}`);
  }

  // ── Graded price refresh pass ─────────────────────────────────────────────
  // Walks any cards in this set marked is_graded and refreshes graded_price
  // from the rate-limited API. Stops silently (no error surfaced) the moment
  // the daily/per-minute limit is hit — remaining cards pick up on the next run.
  await refreshGradedPricesForSet(setId);

  query('REFRESH MATERIALIZED VIEW CONCURRENTLY set_summary_cache').catch(err =>
    console.error('Cache refresh failed:', err.message)
  );
}

// ─── REFRESH GRADED PRICES FOR SET ────────────────────────────────────────────
// Looks up eBay graded sale data for every is_graded card in this set and
// updates graded_price with the median price matching the card's stored
// grading_company + grade. Silently stops (no throw) once the rate limiter
// refuses further calls — this is expected/normal, not an error condition.
async function refreshGradedPricesForSet(setId) {
  const { rows: gradedCards } = await query(`
    SELECT id, name, card_number, tcgtracking_id, grading_company, grade
    FROM cards
    WHERE set_id = $1 AND is_graded = true AND tcgtracking_id IS NOT NULL
  `, [setId]);

  if (gradedCards.length === 0) return;

  console.log(`🏆 Refreshing graded prices for ${gradedCards.length} graded card(s)...`);

  let updated = 0;
  for (const card of gradedCards) {
    try {
      const result = await getGradedPricesByTcgPlayerId(card.tcgtracking_id);
      if (!result?.graded) continue;

      const companyKey = card.grading_company?.toLowerCase();
      const gradeInfo = result.graded[companyKey]?.[card.grade];
      if (!gradeInfo) continue;

      await query('UPDATE cards SET graded_price = $1 WHERE id = $2', [gradeInfo.median_price, card.id]);
      updated++;
    } catch (err) {
      // Rate limit hit (or any other failure) — stop the loop quietly.
      // Remaining graded cards will be picked up on the next scheduled run
      // or the next manual refresh.
      console.log(`   Graded price refresh stopped early: ${err.message}`);
      break;
    }
  }

  console.log(`   ✅ Updated graded prices for ${updated}/${gradedCards.length} cards`);
}

// ─── SCHEDULED AUTO-REFRESH ───────────────────────────────────────────────────
export function startPriceSync() {
  cron.schedule('0 3 * * *', async () => {
    console.log('🕐 Scheduled price sync starting...');

    // Plus sets whose cards are priced from other sets (energies sets)
    const { rows: sets } = await query(`
      SELECT id, name FROM sets
      WHERE tcg_id IS NOT NULL
         OR id IN (SELECT set_id FROM cards WHERE source_tcg_id IS NOT NULL)
    `);

    console.log(`   Refreshing prices for ${sets.length} sets`);

    for (const set of sets) {
      try {
        await refreshPricesForSet(set.id);
        await new Promise(resolve => setTimeout(resolve, 1000));
      } catch (err) {
        console.error(`   Skipping ${set.name} due to error:`, err.message);
      }
    }

    console.log('✅ Scheduled price sync complete');
  });

  console.log('⏰ Price sync scheduled for 3:00 AM daily');
}
