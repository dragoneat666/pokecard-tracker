// utils/energySets.js — Energies sets (like SVE / MEE, but made by you)
//
// TCGplayer lists some sets' basic energies with no card number (Sword &
// Shield 2020, Brilliant Stars 2022, SM 2017, Team Up 2019), so the normal
// import skips them. A set with energy_series set ("SWSH Energies" for
// "Sword & Shield") collects those energies from every set in the series
// instead: they live only in the energies set, numbered 001, 002, ... in
// release order (Grass, Fire, Water, Lightning, Psychic, Fighting, Darkness,
// Metal, Fairy within a year, the order SVE uses), and keep their
// tcgtracking_id plus source_tcg_id so the price refresh can price them from
// the set they came from.

import { query } from '../db.js';
import { tcgtrackingFetch } from './tcgtracking.js';
import { refreshPricesForSet } from '../jobs/priceSync.js';

export const ENERGY_ORDER = ['Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal', 'Fairy'];

// Where a basic energy's type sits in ENERGY_ORDER ("Fire Energy (2022
// Unnumbered)" -> 1), or -1 for anything else.
export function energyRank(name) {
  const first = String(name || '').trim().split(/\s+/)[0]?.toLowerCase();
  return ENERGY_ORDER.findIndex(t => t.toLowerCase() === first);
}

// A basic energy TCGplayer lists without a card number.
export function isUnnumberedEnergy(p) {
  return p.number === null
    && p.rarity !== 'Code Card'
    && /\bEnergy\b/i.test(p.name || '')
    && !/code card/i.test(p.name || '')
    && energyRank(p.name) !== -1;
}

// The unnumbered basic energies in one TCGTracking set. Pass the set's
// product list when it's already fetched. The set's sealed list is checked
// too (it's the authoritative list of non-cards), only when there's a match.
export async function unnumberedEnergiesIn(tcgSetId, products = null) {
  if (!products) products = (await tcgtrackingFetch(`/sets/${tcgSetId}`)).products || [];
  const found = products.filter(isUnnumberedEnergy);
  if (found.length === 0) return [];
  const sealed = await tcgtrackingFetch(`/sets/${tcgSetId}/sealed`);
  const sealedIds = new Set((sealed.products || []).map(p => p.id));
  return found.filter(p => !sealedIds.has(p.id));
}

// The energies set for a series, or null.
export async function energySetFor(series) {
  if (!series) return null;
  const { rows } = await query('SELECT * FROM sets WHERE energy_series = $1', [series]);
  return rows[0] || null;
}

// Puts energies into the energies set. A card that's already somewhere else
// (same tcgtracking_id) is moved here, keeping your boxes. The number is a
// placeholder until renumberEnergySet. has_reverse_holo starts blank and the
// price refresh marks the ones TCGplayer has a Reverse Holofoil price for.
async function placeEnergies(energySetId, tcgSetId, products) {
  for (const p of products) {
    await query(`
      INSERT INTO cards (set_id, tcgtracking_id, card_number, name, pokemon_type, rarity, image_url, source_tcg_id)
      VALUES ($1, $2, '000', $3, 'Basic Energy', $4, $5, $6)
      ON CONFLICT (tcgtracking_id) WHERE tcgtracking_id IS NOT NULL DO UPDATE SET
        set_id        = EXCLUDED.set_id,
        is_alternate  = false,
        name          = EXCLUDED.name,
        pokemon_type  = CASE WHEN cards.type_manual THEN cards.pokemon_type ELSE EXCLUDED.pokemon_type END,
        rarity        = EXCLUDED.rarity,
        image_url     = EXCLUDED.image_url,
        source_tcg_id = EXCLUDED.source_tcg_id
    `, [energySetId, p.id, p.name, p.rarity || null, p.image_url || null, String(tcgSetId)]);
  }
}

// Numbers the energies 001, 002, ... by the release date of the set they came
// from, then type order; sets the card count, and the release date (the
// first source set's) unless one is already there.
async function renumberEnergySet(energySetId) {
  const { rows } = await query(`
    SELECT c.id, c.name, s.id AS source_set_id, s.release_date
    FROM cards c
    LEFT JOIN sets s ON s.tcg_id = c.source_tcg_id
    WHERE c.set_id = $1 AND c.source_tcg_id IS NOT NULL AND c.is_alternate = false
  `, [energySetId]);

  const time = d => (d ? new Date(d).getTime() : Infinity);
  rows.sort((a, b) =>
    (time(a.release_date) - time(b.release_date))
    || ((a.source_set_id ?? 0) - (b.source_set_id ?? 0))
    || (energyRank(a.name) - energyRank(b.name))
    || a.name.localeCompare(b.name)
  );

  for (let i = 0; i < rows.length; i++) {
    await query('UPDATE cards SET card_number = $1 WHERE id = $2', [String(i + 1).padStart(3, '0'), rows[i].id]);
  }

  const first = rows.find(r => r.release_date)?.release_date || null;
  await query(`
    UPDATE sets SET
      total_cards  = (SELECT COUNT(*) FROM cards WHERE set_id = $1 AND is_alternate = false),
      release_date = COALESCE(release_date, $2::date)
    WHERE id = $1
  `, [energySetId, first]);
}

// Looks through every set in the energies set's series for unnumbered basic
// energies and brings them in. Safe to run again (only new ones are added;
// the numbering is redone). Takes a request or two per set in the series.
export async function fillEnergySet(energySetId) {
  const { rows: setRows } = await query('SELECT * FROM sets WHERE id = $1', [energySetId]);
  const energySet = setRows[0];
  if (!energySet) throw Object.assign(new Error('Set not found'), { status: 404 });
  if (!energySet.energy_series) throw Object.assign(new Error('This is not an energies set'), { status: 400 });

  const { rows: sources } = await query(`
    SELECT id, name, tcg_id FROM sets
    WHERE series = $1 AND id <> $2 AND energy_series IS NULL AND tcg_id ~ '^[0-9]+$'
    ORDER BY release_date NULLS LAST, id
  `, [energySet.energy_series, energySet.id]);

  console.log(`⚡ Looking for unnumbered energies in ${sources.length} ${energySet.energy_series} sets for "${energySet.name}"`);

  const from = [];
  const failed = [];
  for (const source of sources) {
    try {
      const found = await unnumberedEnergiesIn(source.tcg_id);
      if (found.length > 0) {
        await placeEnergies(energySet.id, source.tcg_id, found);
        from.push({ set: source.name, cards: found.length });
      }
    } catch (err) {
      console.error(`   ${source.name}: ${err.message}`);
      failed.push(source.name);
    }
  }

  await renumberEnergySet(energySet.id);
  const cards = from.reduce((n, f) => n + f.cards, 0);
  console.log(`   ✅ ${cards} energies from ${from.length} sets`);

  try {
    await refreshPricesForSet(energySet.id);
  } catch (err) {
    console.error(`   Energy prices failed (non-fatal): ${err.message}`);
  }

  query('REFRESH MATERIALIZED VIEW CONCURRENTLY set_summary_cache').catch(err =>
    console.error('Cache refresh failed:', err.message)
  );

  return { cards, from, setsSearched: sources.length, failed };
}

// For the set import: when the series has an energies set, a set's
// unnumbered energies go there. Returns how many were placed.
export async function placeEnergiesFromImport(series, tcgSetId, products) {
  const energySet = await energySetFor(series);
  if (!energySet) return 0;
  const found = await unnumberedEnergiesIn(tcgSetId, products);
  if (found.length === 0) return 0;
  await placeEnergies(energySet.id, tcgSetId, found);
  await renumberEnergySet(energySet.id);
  refreshPricesForSet(energySet.id).catch(err =>
    console.error(`Energy prices failed for ${energySet.name}:`, err.message)
  );
  console.log(`   ⚡ ${found.length} unnumbered energies placed in "${energySet.name}"`);
  return found.length;
}
