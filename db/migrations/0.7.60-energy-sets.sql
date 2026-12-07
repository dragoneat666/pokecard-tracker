-- Migration for v0.7.60: energies sets (like SVE / MEE, but made by you).
--
-- TCGplayer lists some sets' basic energies without a card number (Sword &
-- Shield 2020, Brilliant Stars 2022, SM 2017, Team Up 2019), so the importer
-- never brought them in. A set made with "Energies for series" set collects
-- the series' unnumbered basic energies instead (utils/energySets.js).
--
-- sets.energy_series: the series whose unnumbered energies this set holds
--   (one energies set per series).
-- cards.source_tcg_id: the TCGTracking set a card's prices come from, when it
--   isn't the set the card is in (an energy in "SWSH Energies" is priced from
--   Brilliant Stars).
--
-- Safe to run twice.

BEGIN;

ALTER TABLE sets  ADD COLUMN IF NOT EXISTS energy_series TEXT;
ALTER TABLE cards ADD COLUMN IF NOT EXISTS source_tcg_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sets_energy_series ON sets(energy_series) WHERE energy_series IS NOT NULL;

COMMIT;
