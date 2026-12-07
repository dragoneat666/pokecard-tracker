-- =============================================================================
-- init.sql — runs ONCE when the PostgreSQL container first boots
-- After that, changes here do nothing (the volume already exists)
-- To re-run: docker compose down -v && docker compose up  (DELETES ALL DATA)
-- =============================================================================


-- ─── SETS ────────────────────────────────────────────────────────────────────
-- One row per Pokemon TCG set (e.g. "Prismatic Evolutions", "Base Set")
CREATE TABLE sets (
  id            SERIAL PRIMARY KEY,       -- Auto-incrementing integer ID
  tcg_id        TEXT UNIQUE,              -- pokemontcg.io set ID e.g. "sv8pt5"
  name          TEXT NOT NULL,
  series        TEXT,                     -- "Scarlet & Violet", "XY", etc.
  total_cards   INT,                      -- Official printed total from the API
  release_date  DATE,
  logo_url      TEXT,                     -- URL to set logo image
  set_code      TEXT,
  symbol_url    TEXT,
  language      TEXT,
  set_type      TEXT NOT NULL DEFAULT 'Main',
  variant_type  TEXT NOT NULL DEFAULT 'reverse_holo',
  is_parent     BOOLEAN NOT NULL DEFAULT false,
  parent_set_id INT REFERENCES sets(id),
  date_manual BOOLEAN NOT NULL DEFAULT false,

  -- When set, this set's whole series sorts to the bottom of the dashboard
  -- instead of by release date — see frontend/src/utils/sortSets.js. Only
  -- one set per series needs this checked; the series counts as pinned if
  -- ANY of its member sets have it. Among pinned series, the one pinned
  -- longest ago sinks lowest.
  pinned_at     TIMESTAMPTZ,

  -- An energies set (like SVE, but made by you): the series whose basic
  -- energies TCGplayer lists without a number. They're collected here
  -- instead of in their own sets, see backend/src/utils/energySets.js.
  energy_series TEXT,

  created_at    TIMESTAMPTZ DEFAULT NOW() -- Timestamp with timezone
);


-- ─── CARDS ───────────────────────────────────────────────────────────────────
-- One row per card per set. Most data comes from pokemontcg.io on import.
CREATE TABLE cards (
  id            SERIAL PRIMARY KEY,
  set_id        INT NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  -- ON DELETE CASCADE: if you delete a set, all its cards are deleted too

  tcg_card_id   TEXT UNIQUE,             -- pokemontcg.io card ID e.g. "sv8pt5-45"
  card_number   TEXT NOT NULL,           -- "045" or "045/131" — display only
  name          TEXT NOT NULL,
  pokemon_type  TEXT,                    -- "Fire", "Water", "Colorless", etc.
  rarity        TEXT,                    -- "Common", "Rare Holo", "Special Illustration Rare"

  -- Storage location — where this card physically lives
  storage       TEXT DEFAULT 'binder'
                CHECK (storage IN ('binder', 'sleeve', 'toploader', 'safe')),

  -- Ownership: 0 = don't have it, 1 = have one, 2 = have two (rares only)
  -- SMALLINT = tiny integer (0-32767), CHECK enforces only 0/1/2 are valid
  owned         SMALLINT NOT NULL DEFAULT 0 CHECK (owned IN (0, 1, 2)),

  -- For the "set completion" stat: did you intentionally acquire a 2nd copy?
  -- This is separate from owned so we don't mess up owned=1 meaning "complete"
  has_extra     BOOLEAN NOT NULL DEFAULT FALSE,
  has_reverse_holo BOOLEAN,
  has_first_edition BOOLEAN,
  image_url     TEXT,
  tcgtracking_id INTEGER,
  stage            TEXT,
  -- Who drew the card, for the Card Browser. From TCGdex, or TCGTracking's
  -- "Artist" when TCGdex has none (backend/src/utils/cardDetails.js).
  -- illustrator_source: 'tcgdex' | 'tcgtracking' — a TCGdex name is never
  -- overwritten by TCGTracking.
  illustrator        TEXT,
  illustrator_source TEXT,
  -- The TCGTracking set this card is priced from, when it isn't the card's
  -- own set (an unnumbered energy moved into an energies set).
  source_tcg_id      TEXT,
  -- TCGplayer lists it only as a reverse holo (no regular price): its one box
  -- shows under Reverse Holo but is still `owned`; set by the price refresh.
  reverse_only       BOOLEAN NOT NULL DEFAULT false,
  -- For a card copied in from another set (Set Tools -> Import Card): the
  -- TCGplayer product it keeps getting its price from.
  price_product_id   INTEGER,

  condition     TEXT NOT NULL DEFAULT 'Near Mint'
                CHECK (condition IN ('Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged')),

  -- True for cards that don't belong in the official checklist — MCAP
  -- alternate art imports, manually moved misprints, etc. Displayed in a
  -- separate "Alternates" section below the main card table and any subsets.
  is_alternate  BOOLEAN NOT NULL DEFAULT false,
  type_manual   BOOLEAN NOT NULL DEFAULT false,

  -- Free-text context for alternate cards (e.g. "Cosmo Holo variant" or
  -- "1999 misprint") plus an optional reference link (typically Bulbapedia).
  -- Only ever shown/edited for is_alternate = true rows.
  notes         TEXT,
  notes_url     TEXT,

  -- Graded card tracking. is_graded flips the displayed/total price to use
  -- graded_price instead of market_price. graded_price is fetched on-demand
  -- from a rate-limited third-party API (see utils/rateLimiter.js) since
  -- TCGTracking and PokéWallet don't provide graded pricing.
  is_graded        BOOLEAN NOT NULL DEFAULT false,
  grading_company  TEXT,
  grade            TEXT,
  graded_price     NUMERIC(10, 2),

  created_at    TIMESTAMPTZ DEFAULT NOW()
);

-- Index speeds up "give me all cards for set X" queries
CREATE INDEX idx_cards_set_id ON cards(set_id);

-- Index speeds up card number numeric sort in set view query
CREATE INDEX idx_cards_number_numeric ON cards (
  (NULLIF(REGEXP_REPLACE(card_number, '[^0-9]', '', 'g'), ''))
);

CREATE UNIQUE INDEX idx_cards_tcgtracking_id ON cards(tcgtracking_id) WHERE tcgtracking_id IS NOT NULL;

-- Card Browser's Illustrator filter
CREATE INDEX idx_cards_illustrator ON cards(illustrator);
CREATE UNIQUE INDEX idx_sets_energy_series ON sets(energy_series) WHERE energy_series IS NOT NULL;
CREATE INDEX idx_cards_price_product_id ON cards(price_product_id) WHERE price_product_id IS NOT NULL;

-- ─── REVERSE HOLOS ───────────────────────────────────────────────────────────
-- Reverse holo is a parallel version of most cards in a set.
-- Stored separately because it has its own owned count and price.
-- UNIQUE on card_id means each card can only have one reverse holo row.
CREATE TABLE reverse_holos (
  id       SERIAL PRIMARY KEY,
  card_id  INT NOT NULL REFERENCES cards(id) ON DELETE CASCADE UNIQUE,
  owned    SMALLINT NOT NULL DEFAULT 0 CHECK (owned IN (0, 1, 2)),

  -- Graded tracking for the reverse holo / 1st edition slot, mirroring the
  -- same four fields on cards (which cover the Regular slot). A slot only
  -- counts toward owned/pricing totals once BOTH grading_company and grade
  -- are set — leaving either blank means this slot contributes nothing.
  is_graded        BOOLEAN NOT NULL DEFAULT false,
  grading_company  TEXT,
  grade            TEXT,
  graded_price     NUMERIC(10, 2)
);


-- ─── PRICES ──────────────────────────────────────────────────────────────────
-- We INSERT a new row every refresh instead of updating.
-- This gives us free price history — we can see what a card was worth over time.
-- To get "current price", we just query the most recent row for each card.
CREATE TABLE prices (
  id                  SERIAL PRIMARY KEY,
  card_id             INT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  fetched_at          TIMESTAMPTZ DEFAULT NOW(),
  market_price        NUMERIC(10, 2),  -- TCGPlayer market price
  low_price           NUMERIC(10, 2),  -- TCGPlayer low
  mid_price           NUMERIC(10, 2),  -- TCGPlayer mid
  holofoil_price      NUMERIC(10, 2),  -- For cards with a holo variant price
  reverse_holo_price  NUMERIC(10, 2)   -- Reverse holo market price
);

-- Index speeds up "latest price for card X" queries significantly
CREATE INDEX idx_prices_card_fetched ON prices(card_id, fetched_at DESC);


-- ─── HELPFUL VIEW ────────────────────────────────────────────────────────────
-- A VIEW is a saved query you can SELECT from like a table.
-- This gives us "current price per card" without repeating the logic everywhere.
-- It uses a "window function": for each card_id, number rows by fetched_at DESC,
-- then keep only row_number = 1 (the most recent).
-- Uses a LATERAL lookup per card (one index probe on idx_prices_card_fetched)
-- instead of DISTINCT ON over the whole table. DISTINCT ON can't be narrowed
-- to one set's cards, so it walked every price row (millions, since we keep
-- history) on every set page load.
CREATE VIEW current_prices AS
SELECT
  c.id AS card_id,
  p.market_price,
  p.low_price,
  p.mid_price,
  p.holofoil_price,
  p.reverse_holo_price,
  p.fetched_at
FROM cards c
JOIN LATERAL (
  SELECT market_price, low_price, mid_price, holofoil_price, reverse_holo_price, fetched_at
  FROM prices
  WHERE card_id = c.id
  ORDER BY fetched_at DESC
  LIMIT 1
) p ON true;

-- ─── SEALED PRODUCTS ─────────────────────────────────────────────────────────
-- Booster boxes, ETBs, blisters, cases, etc. Kept out of `cards` so they never
-- affect completion stats. Names/images come from TCGTracking's per-set
-- /sealed endpoint and are synced automatically on import and price refresh.
-- Prices live right on the row (no history) since they come from the same
-- /pricing call as cards. owned is a plain count — cases and multiples happen.
CREATE TABLE sealed_products (
  id               SERIAL PRIMARY KEY,
  set_id           INT NOT NULL REFERENCES sets(id) ON DELETE CASCADE,
  tcgtracking_id   INTEGER NOT NULL UNIQUE,
  name             TEXT NOT NULL,
  image_url        TEXT,
  owned            INT NOT NULL DEFAULT 0 CHECK (owned >= 0),
  market_price     NUMERIC(10, 2),
  low_price        NUMERIC(10, 2),
  price_updated_at TIMESTAMPTZ,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_sealed_products_set_id ON sealed_products(set_id);


-- ─── BULK TRACKER ────────────────────────────────────────────────────────────
-- Completely separate from the collection (no links to cards/sets). Each row
-- of bulk_snapshots is one TCGPlayer "My Pricing" CSV export, dated from its
-- filename. bulk_listing_rows keeps EVERY Pokemon row from every export,
-- including quantity 0, so comparing consecutive snapshots shows when
-- something was listed (0 -> 1+) or sold/pulled (1+ -> 0). Product details
-- are stored once in bulk_products so each snapshot only repeats the numbers.
CREATE TABLE bulk_snapshots (
  id              SERIAL PRIMARY KEY,
  snapshot_at     TIMESTAMP NOT NULL UNIQUE,   -- from the filename, local time
  source_filename TEXT NOT NULL,
  row_count       INT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE bulk_products (
  tcgplayer_id  INTEGER PRIMARY KEY,           -- same ID as cards.tcgtracking_id
  set_name      TEXT,
  product_name  TEXT NOT NULL,
  number        TEXT,
  rarity        TEXT,
  condition     TEXT
);

CREATE TABLE bulk_listing_rows (
  snapshot_id   INT NOT NULL REFERENCES bulk_snapshots(id) ON DELETE CASCADE,
  tcgplayer_id  INTEGER NOT NULL REFERENCES bulk_products(tcgplayer_id),
  quantity      INT NOT NULL DEFAULT 0,
  listed_price  NUMERIC(10, 2),                -- TCG Marketplace Price (yours)
  market_price  NUMERIC(10, 2),
  low_price     NUMERIC(10, 2),
  PRIMARY KEY (snapshot_id, tcgplayer_id)
);

CREATE INDEX idx_bulk_rows_product ON bulk_listing_rows(tcgplayer_id);


-- ─── TOPPS CHECKLISTS ────────────────────────────────────────────────────────
-- Old Topps Pokemon cards (1999-2000s) aren't in the card APIs, so they're
-- tracked by hand like a spreadsheet: a checklist (release) holds several
-- tables, each with its own named columns (printings: logo colors, foils,
-- diecuts, ...) and rows (cards). topps_cells has a row for every card/column
-- combination that EXISTS; no row means that printing doesn't exist for that
-- card (shown as a dash). owned is a simple have/need.
-- The same engine backs other hand-built checklists too: kind says which tab
-- a checklist belongs to.
CREATE TABLE topps_sets (
  id           SERIAL PRIMARY KEY,
  name         TEXT NOT NULL UNIQUE,
  kind         TEXT NOT NULL DEFAULT 'topps',  -- 'topps' or 'burger_king'
  logo_url     TEXT,                         -- set by hand in Edit; downloaded and stored locally
  release_date DATE,
  sort_order   INT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE topps_tables (
  id          SERIAL PRIMARY KEY,
  set_id      INT NOT NULL REFERENCES topps_sets(id) ON DELETE CASCADE,
  title       TEXT NOT NULL DEFAULT '',      -- empty = no heading (the main table)
  sort_order  INT NOT NULL DEFAULT 0
);

CREATE TABLE topps_variants (                -- a table's columns
  id          SERIAL PRIMARY KEY,
  table_id    INT NOT NULL REFERENCES topps_tables(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  sort_order  INT NOT NULL DEFAULT 0,
  UNIQUE (table_id, name)
);

CREATE TABLE topps_cards (                   -- a table's rows
  id          SERIAL PRIMARY KEY,
  table_id    INT NOT NULL REFERENCES topps_tables(id) ON DELETE CASCADE,
  number      TEXT NOT NULL,                 -- text: "TV1", "E6", "00", "TT3"...
  name        TEXT NOT NULL,
  sort_order  INT NOT NULL DEFAULT 0,
  image_url   TEXT,                          -- front picture (a copy stored on our server)
  back_image_url TEXT,                       -- back picture (a copy stored on our server)
  UNIQUE (table_id, number)
);

CREATE TABLE topps_cells (
  card_id     INT NOT NULL REFERENCES topps_cards(id) ON DELETE CASCADE,
  variant_id  INT NOT NULL REFERENCES topps_variants(id) ON DELETE CASCADE,
  owned       BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (card_id, variant_id)
);

CREATE INDEX idx_topps_tables_set ON topps_tables(set_id);
CREATE INDEX idx_topps_cards_table ON topps_cards(table_id);
CREATE INDEX idx_topps_cells_variant ON topps_cells(variant_id);


-- ─── COINS ───────────────────────────────────────────────────────────────────
-- TCG coins, grouped by generation and imported from Bulbapedia's coin pages.
-- Only North American coins are collected; the other regions are kept for
-- reference. number runs 1..N per generation and region, in release order (it's
-- what gets written on the coin sleeve). Every coin has at least one variety —
-- a have/need box; coins that came in several versions get one per version.
CREATE TABLE coin_generations (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,          -- "Generation I", as Bulbapedia heads it
  sort_order  INT NOT NULL DEFAULT 0
);

CREATE TABLE coins (
  id             SERIAL PRIMARY KEY,
  generation_id  INT NOT NULL REFERENCES coin_generations(id) ON DELETE CASCADE,
  region         TEXT NOT NULL,              -- "North America", "Japan", "South Korea"
  number         INT NOT NULL,
  name           TEXT NOT NULL,              -- "Silver Chansey"
  released_in    TEXT NOT NULL DEFAULT '',   -- the product it came in
  release_date   TEXT NOT NULL DEFAULT '',   -- as written: "January 9, 1999", "Autumn 1999"
  description    TEXT NOT NULL DEFAULT '',
  size           TEXT,                       -- "Regular", "Large", "Jumbo", "Metal"; read from the description on import, editable
  image_url      TEXT,                       -- front picture (a copy stored on our server)
  back_image_url TEXT,                       -- back picture (a copy stored on our server)
  source_key     TEXT,                       -- which Bulbapedia entry it came from; NULL if added by hand
  UNIQUE (generation_id, region, number),
  UNIQUE (generation_id, source_key)
);

CREATE TABLE coin_varieties (
  id          SERIAL PRIMARY KEY,
  coin_id     INT NOT NULL REFERENCES coins(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,                 -- "Regular", "Starlight Holo"...
  owned       BOOLEAN NOT NULL DEFAULT false,
  sort_order  INT NOT NULL DEFAULT 0,
  UNIQUE (coin_id, name)
);


-- ─── RARITY RULES ────────────────────────────────────────────────────────────
-- Whether a rarity counts as Regular or Full Art for the Missing Regular /
-- Missing Full Art filters. Only rarities changed on the Admin page get a row
-- (the rest use the built-in list in frontend/src/rarity.js). Kept apart from
-- cards so the card sync, which rewrites cards.rarity, never overwrites it.
CREATE TABLE rarity_rules (
  rarity     TEXT PRIMARY KEY,
  counts_as  TEXT NOT NULL CHECK (counts_as IN ('regular', 'full_art'))
);


-- ─── GRADING: SAVED COPIES ───────────────────────────────────────────────────
-- Copies of a card checked on the Grading tab, to compare two copies and pick
-- which to keep (see db/migrations/0.7.36-grading-copies.sql for the details).
-- Pictures are files in the grading volume; `images` only names them.
CREATE TABLE grading_copies (
  id             SERIAL PRIMARY KEY,
  card_id        INT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  slot           TEXT NOT NULL DEFAULT 'regular' CHECK (slot IN ('regular', 'reverse')),
  status         TEXT NOT NULL DEFAULT 'checked' CHECK (status IN ('checked', 'keep', 'sell')),
  label          TEXT,
  estimate       SMALLINT,
  estimate_low   SMALLINT,
  estimate_high  SMALLINT,
  result         JSONB NOT NULL DEFAULT '{}',
  images         JSONB NOT NULL DEFAULT '{}',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_grading_copies_card ON grading_copies(card_id, slot);


-- ─── API USAGE LOG ────────────────────────────────────────────────────────────
-- Tracks daily call counts for rate-limited third-party APIs (e.g. graded
-- pricing via RapidAPI/pokemon-api.com) so we never exceed free-tier limits
-- or rack up unexpected charges.
CREATE TABLE api_usage_log (
  id         SERIAL PRIMARY KEY,
  api_name   TEXT NOT NULL,
  call_date  DATE NOT NULL DEFAULT CURRENT_DATE,
  call_count INT NOT NULL DEFAULT 0,
  UNIQUE (api_name, call_date)
);


-- ─── DASHBOARD VIEW ──────────────────────────────────────────────────────────
-- This replaces your Table of Contents sheet.
-- Aggregates per-set stats in one query — no formula linking required.
CREATE VIEW set_summary AS
WITH set_denominators AS (
  SELECT
    set_id,
    MAX(NULLIF(REGEXP_REPLACE(SPLIT_PART(card_number, '/', 2), '[^0-9]', '', 'g'), '')::INTEGER) as printed_total
  FROM cards
  WHERE card_number LIKE '%/%'
    AND REGEXP_REPLACE(SPLIT_PART(card_number, '/', 2), '[^0-9]', '', 'g') != ''
    AND REGEXP_REPLACE(SPLIT_PART(card_number, '/', 2), '[A-Za-z]', '', 'g') = SPLIT_PART(card_number, '/', 2)
  GROUP BY set_id
),
set_family AS (
  SELECT id AS parent_id, id AS member_id FROM sets WHERE parent_set_id IS NULL
  UNION ALL
  SELECT parent_set_id AS parent_id, id AS member_id FROM sets WHERE parent_set_id IS NOT NULL
),
-- Computed separately (not joined row-by-row) so sealed rows can't multiply
-- the card rows and inflate the card counts/values below.
sealed_values AS (
  SELECT sf.parent_id, SUM(sp.market_price * sp.owned) AS sealed_value
  FROM set_family sf
  JOIN sealed_products sp ON sp.set_id = sf.member_id
  GROUP BY sf.parent_id
)
SELECT
  s.id, s.name, s.series, s.total_cards, s.release_date, s.logo_url,
  s.set_code, s.symbol_url, s.language, s.set_type, s.variant_type,
  s.is_parent, s.parent_set_id, s.pinned_at,
  COUNT(c.id) FILTER (WHERE c.owned >= 1) AS cards_owned,
  COUNT(c.id) AS cards_in_db,
  COUNT(c.id) FILTER (
    WHERE REGEXP_REPLACE(SPLIT_PART(c.card_number, '/', 1), '[^0-9]', '', 'g') != ''
      AND REGEXP_REPLACE(SPLIT_PART(c.card_number, '/', 1), '[A-Za-z]', '', 'g') = SPLIT_PART(c.card_number, '/', 1)
      AND NULLIF(REGEXP_REPLACE(SPLIT_PART(c.card_number, '/', 1), '[^0-9]', '', 'g'), '')::INTEGER
          <= COALESCE(sd.printed_total, s.total_cards, 9999)
  ) AS regular_cards,
  COUNT(c.id) FILTER (
    WHERE REGEXP_REPLACE(SPLIT_PART(c.card_number, '/', 1), '[A-Za-z]', '', 'g') != SPLIT_PART(c.card_number, '/', 1)
      OR (
        REGEXP_REPLACE(SPLIT_PART(c.card_number, '/', 1), '[^0-9]', '', 'g') != ''
        AND NULLIF(REGEXP_REPLACE(SPLIT_PART(c.card_number, '/', 1), '[^0-9]', '', 'g'), '')::INTEGER
            > COALESCE(sd.printed_total, s.total_cards, 9999)
      )
  ) AS secret_cards,
  COUNT(c.id) FILTER (
    WHERE c.has_reverse_holo = true OR c.has_first_edition = true
  ) AS reverse_holo_count,
  COUNT(c.id) + COUNT(c.id) FILTER (
    WHERE c.has_reverse_holo = true OR c.has_first_edition = true
  ) AS master_total,
  COUNT(c.id) FILTER (WHERE c.owned >= 1) +
  COUNT(rh.id) FILTER (WHERE rh.owned >= 1) AS master_owned,
  ROUND(
    COUNT(c.id) FILTER (WHERE c.owned >= 1)::NUMERIC
    / NULLIF(s.total_cards, 0) * 100
  , 1) AS completion_pct,
  -- Graded slots use the graded price, same CASE WHEN as routes/sets.js.
  -- Covers the set, its subsets and its alternates (all live in `cards`).
  COALESCE(SUM(CASE WHEN c.is_graded THEN c.graded_price ELSE cp.market_price END * c.owned) FILTER (WHERE c.owned >= 1), 0) AS total_value,
  COALESCE(SUM(CASE WHEN rh.is_graded THEN rh.graded_price ELSE cp.reverse_holo_price END * rh.owned) FILTER (WHERE rh.owned >= 1), 0) AS reverse_holo_value,
  COALESCE(sv.sealed_value, 0) AS sealed_value
FROM sets s
LEFT JOIN set_denominators sd ON sd.set_id = s.id
LEFT JOIN sealed_values sv ON sv.parent_id = s.id
LEFT JOIN set_family sf ON sf.parent_id = s.id
LEFT JOIN cards c ON c.set_id = sf.member_id
LEFT JOIN current_prices cp ON cp.card_id = c.id
LEFT JOIN reverse_holos rh ON rh.card_id = c.id
WHERE s.parent_set_id IS NULL
GROUP BY s.id, s.name, s.series, s.total_cards, s.release_date, s.logo_url,
         s.set_code, s.symbol_url, s.language, s.set_type, s.variant_type,
         s.is_parent, s.parent_set_id, s.pinned_at, sd.printed_total, sv.sealed_value
ORDER BY s.release_date DESC NULLS LAST;

-- ─── MATERIALIZED VIEW CACHE ──────────────────────────────────────────────────
-- Caches set_summary results for fast dashboard loads.
-- Refreshed automatically after imports, price updates, and card ownership changes.
CREATE MATERIALIZED VIEW set_summary_cache AS
SELECT * FROM set_summary;

CREATE UNIQUE INDEX idx_set_summary_cache_id ON set_summary_cache(id);

-- ─── SERIES MAP ───────────────────────────────────────────────────────────────
-- Maps set codes to series names. is_manual = true means a user set this
-- through the UI and it will never be overwritten by auto-detection on reimport.
CREATE TABLE IF NOT EXISTS series_map (
  set_code  TEXT PRIMARY KEY,
  series    TEXT NOT NULL,
  is_manual BOOLEAN NOT NULL DEFAULT false
);

-- Pre-populated known set codes. All is_manual = false so auto-detect can
-- still update them, but in practice these won't change.
INSERT INTO series_map (set_code, series) VALUES
  -- Original Series
  ('BS',    'Original Series'),
  ('BSS',   'Original Series'),
  ('BS2',   'Original Series'),
  ('JU',    'Original Series'),
  ('FO',    'Original Series'),
  ('TR',    'Original Series'),
  ('G1',    'Original Series'),
  ('G2',    'Original Series'),
  -- Neo Series
  ('N1',    'Neo Series'),
  ('N2',    'Neo Series'),
  ('N3',    'Neo Series'),
  ('N4',    'Neo Series'),
  -- Legendary Collection
  ('LC',    'Legendary Collection'),
  -- e-Card Series
  ('EX',    'e-Card Series'),
  ('AQ',    'e-Card Series'),
  ('SK',    'e-Card Series'),
  -- EX Series
  ('RS',    'EX Series'),
  ('SS',    'EX Series'),
  ('DR',    'EX Series'),
  ('MA',    'EX Series'),
  ('HL',    'EX Series'),
  ('RG',    'EX Series'),
  ('TRR',   'EX Series'),
  ('DX',    'EX Series'),
  ('EM',    'EX Series'),
  ('UF',    'EX Series'),
  ('DS',    'EX Series'),
  ('LM',    'EX Series'),
  ('HP',    'EX Series'),
  ('CG',    'EX Series'),
  ('DF',    'EX Series'),
  ('PK',    'EX Series'),
  -- Diamond & Pearl
  ('DP',    'Diamond & Pearl'),
  ('MT',    'Diamond & Pearl'),
  ('SW',    'Diamond & Pearl'),
  ('GE',    'Diamond & Pearl'),
  ('MD',    'Diamond & Pearl'),
  ('LA',    'Diamond & Pearl'),
  ('SF',    'Diamond & Pearl'),
  -- Platinum
  ('PL',    'Platinum'),
  ('RR',    'Platinum'),
  ('SV',    'Platinum'),
  ('AR',    'Platinum'),
  -- HeartGold & SoulSilver
  ('HS',    'HeartGold & SoulSilver'),
  ('UL',    'HeartGold & SoulSilver'),
  ('UD',    'HeartGold & SoulSilver'),
  ('TM',    'HeartGold & SoulSilver'),
  ('CL',    'HeartGold & SoulSilver'),
  -- Black & White
  ('BLW',   'Black & White'),
  ('EPO',   'Black & White'),
  ('NVI',   'Black & White'),
  ('NXD',   'Black & White'),
  ('DEX',   'Black & White'),
  ('DRX',   'Black & White'),
  ('DRV',   'Black & White'),
  ('BCR',   'Black & White'),
  ('PLS',   'Black & White'),
  ('PLF',   'Black & White'),
  ('PLB',   'Black & White'),
  ('LTR',   'Black & White'),
  -- XY
  ('KSS',   'XY'),
  ('XY',    'XY'),
  ('FLF',   'XY'),
  ('FFI',   'XY'),
  ('PHF',   'XY'),
  ('PRC',   'XY'),
  ('DCR',   'XY'),
  ('ROS',   'XY'),
  ('AOR',   'XY'),
  ('BKT',   'XY'),
  ('BKP',   'XY'),
  ('GEN',   'XY'),
  ('FCO',   'XY'),
  ('STS',   'XY'),
  ('EVO',   'XY'),
  -- Sun & Moon
  ('SUM',   'Sun & Moon'),
  ('GRI',   'Sun & Moon'),
  ('BUS',   'Sun & Moon'),
  ('SLG',   'Sun & Moon'),
  ('CIN',   'Sun & Moon'),
  ('UPR',   'Sun & Moon'),
  ('FLI',   'Sun & Moon'),
  ('CES',   'Sun & Moon'),
  ('DRM',   'Sun & Moon'),
  ('LOT',   'Sun & Moon'),
  ('TEU',   'Sun & Moon'),
  ('DET',   'Sun & Moon'),
  ('UNB',   'Sun & Moon'),
  ('UNM',   'Sun & Moon'),
  ('HIF',   'Sun & Moon'),
  ('CEC',   'Sun & Moon'),
  -- Sun & Moon Base Set (TCGTracking uses SM01 not SUM)
  ('SM01',  'Sun & Moon'),
  -- Sword & Shield
  ('SSH',   'Sword & Shield'),
  ('RCL',   'Sword & Shield'),
  ('DAA',   'Sword & Shield'),
  ('CPA',   'Sword & Shield'),
  ('VIV',   'Sword & Shield'),
  ('SHF',   'Sword & Shield'),
  ('BST',   'Sword & Shield'),
  ('CRE',   'Sword & Shield'),
  ('EVS',   'Sword & Shield'),
  ('CEL',   'Sword & Shield'),
  ('FST',   'Sword & Shield'),
  ('BRS',   'Sword & Shield'),
  ('ASR',   'Sword & Shield'),
  ('PGO',   'Sword & Shield'),
  ('LOR',   'Sword & Shield'),
  ('SIT',   'Sword & Shield'),
  ('CRZ',   'Sword & Shield'),
  -- Scarlet & Violet
  ('SVI',   'Scarlet & Violet'),
  ('PAL',   'Scarlet & Violet'),
  ('OBF',   'Scarlet & Violet'),
  ('MEW',   'Scarlet & Violet'),
  ('PAR',   'Scarlet & Violet'),
  ('PAF',   'Scarlet & Violet'),
  ('TEF',   'Scarlet & Violet'),
  ('TWM',   'Scarlet & Violet'),
  ('SFA',   'Scarlet & Violet'),
  ('SCR',   'Scarlet & Violet'),
  ('SSP',   'Scarlet & Violet'),
  ('PRE',   'Scarlet & Violet'),
  ('JTG',   'Scarlet & Violet'),
  ('DRI',   'Scarlet & Violet'),
  ('BLK',   'Scarlet & Violet'),
  ('WHT',   'Scarlet & Violet'),
  -- Mega Evolution
  ('MEG',   'Mega Evolution'),
  ('PFL',   'Mega Evolution'),
  ('ASC',   'Mega Evolution'),
  ('POR',   'Mega Evolution'),
  ('CRI',   'Mega Evolution'),
  ('PBL',   'Mega Evolution'),
  ('30C',   'Mega Evolution'),
  -- Promos
  ('WP',    'Promo'),
  ('NP',    'Promo'),
  ('DPP',   'Promo'),
  ('HSP',   'Promo'),
  ('BWP',   'Promo'),
  ('XYP',   'Promo'),
  ('SMP',   'Promo'),
  ('SWSH',  'Promo'),
  ('SVP',   'Promo'),
  ('MEP',   'Promo'),
  -- McDonald's
  ('M11',   'McDonald''s'),
  ('M12',   'McDonald''s'),
  ('M13',   'McDonald''s'),
  ('M14',   'McDonald''s'),
  ('M15',   'McDonald''s'),
  ('M16',   'McDonald''s'),
  ('M17',   'McDonald''s'),
  ('M18',   'McDonald''s'),
  ('M19',   'McDonald''s'),
  ('M21',   'McDonald''s'),
  ('M22',   'McDonald''s'),
  ('M23',   'McDonald''s'),
  ('M24',   'McDonald''s'),
  -- POP / Play! Prize Packs
  ('POP1',  'POP Series'),
  ('POP2',  'POP Series'),
  ('POP3',  'POP Series'),
  ('POP4',  'POP Series'),
  ('POP5',  'POP Series'),
  ('POP6',  'POP Series'),
  ('POP7',  'POP Series'),
  ('POP8',  'POP Series'),
  ('POP9',  'POP Series'),
  ('PPS1',  'Play! Prize Pack'),
  ('PPS2',  'Play! Prize Pack'),
  ('PPS3',  'Play! Prize Pack'),
  ('PPS4',  'Play! Prize Pack'),
  ('PPS5',  'Play! Prize Pack'),
  ('PPS6',  'Play! Prize Pack'),
  ('PPS7',  'Play! Prize Pack'),
  ('PPS8',  'Play! Prize Pack'),
  -- Miscellaneous
  ('SI',    'Miscellaneous'),
  ('RM',    'Miscellaneous'),
  ('FUT20', 'Miscellaneous'),
  ('CL',    'Miscellaneous')
ON CONFLICT (set_code) DO NOTHING;
