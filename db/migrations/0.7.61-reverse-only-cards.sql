-- Migration for v0.7.61: reverse-holo-only cards, and prices for cards
-- copied from another set.
--
-- cards.reverse_only: TCGplayer lists the card only as a reverse holo (a
--   "Reverse Holofoil" price and no regular one): Ascended Heroes' Poke Ball /
--   Energy Symbol pattern cards, the 30th Celebration deck reverse holos, ...
--   The set page shows its one box under Reverse Holo. Owning it is still
--   cards.owned (so nothing you ticked moves), and its price is stored as the
--   market price so it counts in the set's value. The price refresh keeps the
--   flag up to date (jobs/priceSync.js).
-- cards.price_product_id: the TCGplayer product a card is priced from when it
--   has no tcgtracking_id of its own: a card copied in with Set Tools ->
--   Import Card (Deck Exclusives, MCAP, ...). Until now those kept the price
--   they were copied with forever.
--
-- Safe to run twice.

BEGIN;

ALTER TABLE cards ADD COLUMN IF NOT EXISTS reverse_only BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE cards ADD COLUMN IF NOT EXISTS price_product_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_cards_price_product_id ON cards(price_product_id) WHERE price_product_id IS NOT NULL;

-- Reverse-only today: a reverse holo price and no market price, outside the
-- 1st edition sets (where the second price is the 1st edition one). A card
-- with a separate reverse holo ticked is left alone, so no tick disappears.
-- has_reverse_holo is cleared so the master set doesn't count it twice.
UPDATE cards c SET reverse_only = true, has_reverse_holo = NULL
FROM current_prices cp, sets s
WHERE cp.card_id = c.id AND s.id = c.set_id
  AND cp.reverse_holo_price IS NOT NULL AND cp.market_price IS NULL
  AND s.variant_type <> 'first_edition'
  AND NOT c.reverse_only
  AND NOT EXISTS (SELECT 1 FROM reverse_holos rh WHERE rh.card_id = c.id AND rh.owned > 0);

-- Their price history: the reverse holo price is the card's price.
UPDATE prices p SET market_price = p.reverse_holo_price, reverse_holo_price = NULL
FROM cards c
WHERE c.id = p.card_id AND c.reverse_only
  AND p.market_price IS NULL AND p.reverse_holo_price IS NOT NULL;

-- Copied cards: the TCGplayer product is in the picture's address
-- (.../product/729932_200w.jpg).
UPDATE cards SET price_product_id = substring(image_url FROM '/product/([0-9]+)_')::INTEGER
WHERE tcgtracking_id IS NULL AND price_product_id IS NULL
  AND image_url ~ '/product/[0-9]+_';

COMMIT;

REFRESH MATERIALIZED VIEW set_summary_cache;
