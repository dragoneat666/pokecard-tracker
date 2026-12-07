// components/CardRow.jsx — A single card row in the set table
//
// This component owns the checkbox UI logic:
//   - Common/Uncommon/Holo/Energy: one checkbox (owned = 0 or 1)
//   - Rare/Full Art/etc.:          two checkboxes (owned = 0, 1, or 2)
//   - Checking box 2 automatically checks box 1 first
//   - Unchecking box 1 clears both
//
// Graded cards render a 2nd <tr> below the main row, holding both the
// Regular and Reverse/1st-Edition graded slots side by side. Each slot
// only counts toward owned/pricing once BOTH company and grade are set.
//
// With 2 copies ticked, a small link opens the card on the Grading tab to
// compare them; once a copy has been picked to sell there, the link shows
// "1 to sell" instead (until the second box is unticked). After that (or
// with one copy checked on the Grading tab) it shows the estimated grade of
// the copy you have, e.g. "est 9", and still opens it there.
//
// The card's name opens its card page (pages/CardPage.jsx), which reuses the
// checkbox, graded slot and type pill below.
//
// A reverse-holo-only card (cards.reverse_only: TCGplayer lists it only as a
// reverse holo) shows its boxes and price in the Reverse Holo columns, with
// dashes under Regular. The boxes are still `owned`, so nothing ticked moves.
//
// compact (phones): only what fits across a phone without scrolling sideways:
// the number above the name, a short rarity, the boxes and the two prices.
// Type shows as the row colour; storage, condition and grading are changed
// on the card page instead (a graded copy shows as "PSA 10" by the number).

import { memo, useState } from 'react';
import { Link } from 'react-router-dom';
import { isCollectorRarity, rarityMeta, shortRarity, formatPrice } from '../rarity.js';
import HoverPreview from './HoverPreview.jsx';
import { showsAsReverseOnly } from '../utils/cardFilters.js';

const GRADE_OPTIONS = [
  '10', '9.5', '9', '8.5', '8', '7.5', '7', '6.5', '6', '5.5',
  '5', '4.5', '4', '3.5', '3', '2.5', '2', '1.5', '1',
];
const GRADING_COMPANIES = ['PSA', 'BGS', 'CGC', 'ACE', 'TAG'];

// memo() is a React optimization — this component only re-renders if its
// props actually changed. For a table with 200+ rows, this matters.
const CardRow = memo(function CardRow({
  card, zebra, variantType, showVariantCol, showNotesCol, colSpan, compact,
  onOwnedChange, onReverseOwnedChange, onStorageChange, onConditionChange,
  onGradedChange, onReverseGradedChange,
  onCheckGradedPrices, checkingGradedId,
  gradedResultsKey, gradedOptions, gradedError, onSelectGradedOption, onCloseGradedResults,
}) {
  const [hovered, setHovered] = useState(false);
  const [isGraded, setIsGraded] = useState(card.is_graded || card.reverse_is_graded);
  const collector = isCollectorRarity(card.rarity);
  const { color: rarityColor, label: rarityLabel } = rarityMeta(card.rarity);

  // ── Checkbox handlers ─────────────────────────────────────────────────────
  function handleBox1Click() {
    if (card.owned === 0) {
      onOwnedChange(card.id, 1);
    } else {
      onOwnedChange(card.id, 0);
    }
  }

  function handleBox2Click() {
    if (card.owned < 2) {
      onOwnedChange(card.id, 2);
    } else {
      onOwnedChange(card.id, 1);
    }
  }

  function handleReverseClick() {
    onReverseOwnedChange(card.id, card.reverse_owned >= 1 ? 0 : 1);
  }

  // ── Computed values ───────────────────────────────────────────────────────
  const totalValue = (card.is_graded ? card.graded_price : card.market_price) && card.owned >= 1
    ? parseFloat(card.is_graded ? card.graded_price : card.market_price) * card.owned
    : null;
  const revTotal = (card.reverse_is_graded ? card.reverse_graded_price : card.reverse_holo_price) && card.reverse_owned >= 1
    ? parseFloat(card.reverse_is_graded ? card.reverse_graded_price : card.reverse_holo_price) * card.reverse_owned
    : null;

  // Reverse holo only: the card's own boxes and price go under Reverse Holo
  const reverseOnly = showVariantCol && showsAsReverseOnly(card, variantType);
  const dash = <span style={{ color: 'var(--text-muted)' }}>—</span>;
  const ownBoxes = (gap, size) => (
    <div style={{ display: 'flex', gap, alignItems: 'center', flexWrap: compact ? 'wrap' : undefined }}>
      <Checkbox checked={card.owned >= 1} onClick={handleBox1Click} size={size}
        title={reverseOnly ? 'Own it (made only as a reverse holo)' : 'Own 1 copy'}
        color={reverseOnly ? 'var(--rarity-holo)' : undefined} />
      {collector && (
        <Checkbox checked={card.owned >= 2} onClick={handleBox2Click} title="Own 2nd copy" dim={card.owned < 1} size={size}
          color={reverseOnly ? 'var(--rarity-holo)' : undefined} />
      )}
      {(card.owned >= 2 || card.regular_estimate != null) && (
        <GradingLink card={card} toSell={card.owned >= 2 && card.regular_to_sell} estimate={card.regular_estimate} />
      )}
    </div>
  );

  const typeColor = getTypeColor(card);
  const rowBg = hovered
    ? 'var(--bg-elevated)'
    : typeColor
      ? (card.owned >= 1 ? typeColor + '35' : typeColor + '20')
      : (zebra ? 'var(--bg-elevated)' : 'transparent');

  const variantLabel = variantType === 'first_edition' ? '1st Edition' : 'Reverse Holo';

  function handleToggleGraded(e) {
    const wantsGraded = e.target.value === 'graded';
    setIsGraded(wantsGraded);
    // Turning OFF clears both slots entirely so nothing lingers half-set
    if (!wantsGraded) {
      onGradedChange(card.id, { grading_company: null, grade: null, graded_price: null });
      onReverseGradedChange(card.id, { grading_company: null, grade: null, graded_price: null });
    }
  }

  if (compact) {
    const regularPrice = card.is_graded ? card.graded_price : card.market_price;
    const reversePrice = card.reverse_is_graded ? card.reverse_graded_price : card.reverse_holo_price;
    const hasVariant = variantType === 'first_edition' ? card.has_first_edition : card.has_reverse_holo;
    const graded = [
      card.is_graded && `${card.grading_company} ${card.grade}`,
      card.reverse_is_graded && `${variantType === 'first_edition' ? '1st' : 'Rev'} ${card.reverse_grading_company} ${card.reverse_grade}`,
    ].filter(Boolean);
    return (
      <tr style={{ background: rowBg, borderBottom: '1px solid var(--border)' }}>
        {/* Number above the name */}
        <td style={{ ...tdCompact, paddingLeft: 8 }}>
          <div style={{ fontFamily: 'var(--font-display)', fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-secondary)', lineHeight: 1.3 }}>
            {card.card_number}
            {graded.map(g => <span key={g} style={{ color: 'var(--warning)' }}> · {g}</span>)}
          </div>
          <Link to={`/cards/${card.id}`} style={{ color: 'var(--text-primary)', textDecoration: 'none', fontWeight: 600, lineHeight: 1.25, display: 'block' }}>
            {card.name}
          </Link>
          {showNotesCol && card.notes && (
            card.notes_url
              ? <a href={card.notes_url} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.72rem', color: 'var(--accent)', textDecoration: 'underline' }}>{card.notes}</a>
              : <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{card.notes}</div>
          )}
        </td>

        {/* Short rarity */}
        <td style={tdCompact}>
          <span className="rarity-badge" title={card.rarity || ''} style={{
            background: rarityColor + '22', color: rarityColor, border: `1px solid ${rarityColor}44`,
            padding: '1px 4px', fontSize: '0.68rem',
          }}>
            {shortRarity(card.rarity)}
          </span>
        </td>

        {/* Own checkboxes */}
        <td style={tdCompact}>
          {reverseOnly ? dash : ownBoxes(5, 22)}
        </td>

        {/* Reverse holo / First edition checkbox */}
        {showVariantCol && (
          <td style={tdCompact}>
            {reverseOnly ? ownBoxes(5, 22) : hasVariant ? (
              <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                <Checkbox checked={card.reverse_owned >= 1} onClick={handleReverseClick} size={22}
                  title={variantType === 'first_edition' ? 'Own first edition' : 'Own reverse holo'} color="var(--rarity-holo)" />
                {card.reverse_owned >= 2 && card.reverse_to_sell
                  ? <GradingLink card={card} slot="reverse" toSell />
                  : card.reverse_estimate != null && <GradingLink card={card} slot="reverse" estimate={card.reverse_estimate} />}
              </div>
            ) : (
              <span style={{ color: 'var(--text-muted)' }}>—</span>
            )}
          </td>
        )}

        {/* Prices (the graded price for a graded slot) */}
        <td style={{ ...tdCompact, paddingRight: showVariantCol ? 4 : 8, textAlign: 'right', fontFamily: 'var(--font-display)', whiteSpace: 'nowrap' }}>
          {reverseOnly ? dash
            : <span style={{ color: regularPrice ? 'var(--text-primary)' : 'var(--text-muted)' }}>{formatPrice(regularPrice)}</span>}
        </td>
        {showVariantCol && (
          <td style={{ ...tdCompact, paddingRight: 8, textAlign: 'right', fontFamily: 'var(--font-display)', whiteSpace: 'nowrap' }}>
            {reverseOnly
              ? <span style={{ color: regularPrice ? 'var(--rarity-holo)' : 'var(--text-muted)' }}>{formatPrice(regularPrice)}</span>
              : <span style={{ color: reversePrice ? 'var(--rarity-holo)' : 'var(--text-muted)' }}>{formatPrice(reversePrice)}</span>}
          </td>
        )}
      </tr>
    );
  }

  return (
    <>
      <tr
        style={{
          background: rowBg,
          borderBottom: isGraded ? 'none' : '1px solid var(--border)',
          transition: 'background var(--transition)',
        }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        {/* Card number */}
        <td style={tdStyle}>
          <span style={{ color: 'var(--text-primary)', fontFamily: 'var(--font-display)', fontSize: '0.8rem', fontWeight: 700 }}>
            {card.card_number}
          </span>
        </td>

        {/* Name */}
        <td style={{ ...tdStyle, fontWeight: 600, whiteSpace: 'nowrap' }}>
          <HoverPreview imageUrl={card.image_url}>
            <Link to={`/cards/${card.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>{card.name}</Link>
          </HoverPreview>
        </td>

        {/* Type */}
        <td style={tdStyle}>
          {card.pokemon_type ? <TypePip type={card.pokemon_type} color={typeColor} /> : <span style={{ color: 'var(--text-muted)' }}>—</span>}
        </td>

        {/* Rarity badge */}
        <td style={tdStyle}>
          <span className="rarity-badge" style={{
            background: rarityColor + '22',
            color: rarityColor,
            border: `1px solid ${rarityColor}44`,
            fontWeight: 700,
          }}>
            {rarityLabel}
          </span>
        </td>

        {/* Own checkboxes */}
        <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
          {reverseOnly ? dash : ownBoxes(6)}
        </td>

        {/* Reverse holo / First edition checkbox */}
        {showVariantCol && (
          <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
            {reverseOnly ? ownBoxes(6) : (variantType === 'first_edition' ? card.has_first_edition : card.has_reverse_holo) ? (
              <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <Checkbox
                checked={card.reverse_owned >= 1}
                onClick={handleReverseClick}
                title={variantType === 'first_edition' ? 'Own first edition' : 'Own reverse holo'}
                color="var(--rarity-holo)"
              />
              {card.reverse_owned >= 2 && card.reverse_to_sell
                ? <GradingLink card={card} slot="reverse" toSell />
                : card.reverse_estimate != null && <GradingLink card={card} slot="reverse" estimate={card.reverse_estimate} />}
              </span>
            ) : (
              <span style={{ color: 'var(--text-muted)' }}>—</span>
            )}
          </td>
        )}

        {/* Storage dropdown */}
        <td style={tdStyle}>
          <select
            className="input"
            value={card.storage}
            onChange={e => onStorageChange(card.id, e.target.value)}
            style={{ padding: '3px 6px', fontSize: '0.78rem', width: 'auto', minWidth: 90 }}
          >
            <option value="binder">Binder</option>
            <option value="sleeve">Sleeve</option>
            <option value="toploader">Toploader</option>
            <option value="safe">Safe</option>
          </select>
        </td>

        {/* Condition */}
        <td style={tdStyle}>
          <select
            className="input"
            value={card.condition || 'Near Mint'}
            onChange={e => onConditionChange(card.id, e.target.value)}
            style={{ padding: '3px 6px', fontSize: '0.78rem', width: 'auto', minWidth: 70 }}
          >
            <option value="Near Mint">NM</option>
            <option value="Lightly Played">LP</option>
            <option value="Moderately Played">MP</option>
            <option value="Heavily Played">HP</option>
            <option value="Damaged">D</option>
          </select>
        </td>

        {/* Graded toggle — Ungraded/Graded only */}
        <td style={tdStyle}>
          <select
            className="input"
            value={isGraded ? 'graded' : 'ungraded'}
            onChange={handleToggleGraded}
            style={{ padding: '3px 6px', fontSize: '0.78rem', width: 'auto', minWidth: 90 }}
          >
            <option value="ungraded">Ungraded</option>
            <option value="graded">Graded</option>
          </select>
        </td>

        {/* Market price (or graded price if the Regular slot is graded) */}
        <td style={{ ...tdStyle, textAlign: 'right', fontFamily: 'var(--font-display)' }}>
          {reverseOnly ? dash : (
          <span style={{ color: (card.is_graded ? card.graded_price : card.market_price) ? 'var(--text-primary)' : 'var(--text-muted)' }}>
            {formatPrice(card.is_graded ? card.graded_price : card.market_price)}
          </span>
          )}
        </td>

        {/* Total value (price × owned) */}
        <td style={{ ...tdStyle, textAlign: 'right', fontFamily: 'var(--font-display)' }}>
          {reverseOnly ? dash : (
          <span style={{ color: totalValue ? 'var(--success)' : 'var(--text-muted)' }}>
            {formatPrice(totalValue)}
          </span>
          )}
        </td>

        {showVariantCol && (
          <>
            {/* Reverse holo / 1st edition price (or graded price if that slot is graded) */}
            <td style={{ ...tdStyle, textAlign: 'right', fontFamily: 'var(--font-display)' }}>
              {reverseOnly ? (
                <span style={{ color: (card.is_graded ? card.graded_price : card.market_price) ? 'var(--rarity-holo)' : 'var(--text-muted)' }}>
                  {formatPrice(card.is_graded ? card.graded_price : card.market_price)}
                </span>
              ) : (
              <span style={{ color: (card.reverse_is_graded ? card.reverse_graded_price : card.reverse_holo_price) ? 'var(--rarity-holo)' : 'var(--text-muted)' }}>
                {formatPrice(card.reverse_is_graded ? card.reverse_graded_price : card.reverse_holo_price)}
              </span>
              )}
            </td>

            {/* Reverse holo / 1st edition total */}
            <td style={{ ...tdStyle, textAlign: 'right', fontFamily: 'var(--font-display)' }}>
              <span style={{ color: (reverseOnly ? totalValue : revTotal) ? 'var(--rarity-holo)' : 'var(--text-muted)' }}>
                {formatPrice(reverseOnly ? totalValue : revTotal)}
              </span>
            </td>
          </>
        )}

        {/* Notes — alternates table only */}
        {showNotesCol && (
          <td style={{ ...tdStyle, maxWidth: 220 }}>
            {card.notes ? (
              card.notes_url ? (
                  <a
                  href={card.notes_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--accent)', textDecoration: 'underline', fontSize: '0.8rem' }}
                >
                  {card.notes}
                </a>
              ) : (
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{card.notes}</span>
              )
            ) : (
              <span style={{ color: 'var(--text-muted)' }}>—</span>
            )}
          </td>
        )}
      </tr>

      {/* ── Graded sub-row — same background as a normal row, no dimming ── */}
      {isGraded && (
        <tr style={{ background: rowBg, borderBottom: '1px solid var(--border)' }}>
          <td />
          <td colSpan={colSpan - 1} style={{ padding: '8px 12px 12px' }}>
            <div style={{ display: 'flex', gap: 'var(--space-5)', flexWrap: 'wrap' }}>
              <GradedSlot
                label="Regular"
                cardId={card.id}
                slotKey="regular"
                company={card.grading_company}
                grade={card.grade}
                price={card.graded_price}
                onChange={onGradedChange}
                onCheckPrices={onCheckGradedPrices}
                checking={checkingGradedId === `${card.id}-regular`}
                showResults={gradedResultsKey === `${card.id}-regular`}
                gradedOptions={gradedOptions}
                gradedError={gradedError}
                onSelectOption={onSelectGradedOption}
                onCloseResults={onCloseGradedResults}
              />
              <GradedSlot
                label={variantLabel}
                cardId={card.id}
                slotKey="reverse"
                company={card.reverse_grading_company}
                grade={card.reverse_grade}
                price={card.reverse_graded_price}
                onChange={onReverseGradedChange}
                onCheckPrices={onCheckGradedPrices}
                checking={checkingGradedId === `${card.id}-reverse`}
                showResults={gradedResultsKey === `${card.id}-reverse`}
                gradedOptions={gradedOptions}
                gradedError={gradedError}
                onSelectOption={onSelectGradedOption}
                onCloseResults={onCloseGradedResults}
              />
            </div>
          </td>
        </tr>
      )}
    </>
  );
});

export default CardRow;

// ── Graded Slot ───────────────────────────────────────────────────────────────
// One independent graded sub-section: company + grade + price + check-price.
// Used twice per graded card (Regular and Reverse/1st Edition).
export function GradedSlot({
  label, cardId, slotKey, company, grade, price,
  onChange, onCheckPrices, checking, showResults, gradedOptions, gradedError, onSelectOption, onCloseResults,
}) {
  return (
    <div style={{ position: 'relative' }}>
      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 700, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
        {label}
      </div>
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <select
          className="input"
          value={company || ''}
          onChange={e => onChange(cardId, { grading_company: e.target.value || null })}
          style={{ padding: '3px 4px', fontSize: '0.78rem', width: 'auto', minWidth: 64 }}
        >
          <option value="">—</option>
          {GRADING_COMPANIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select
          className="input"
          value={grade || ''}
          onChange={e => onChange(cardId, { grade: e.target.value || null })}
          style={{ padding: '3px 4px', fontSize: '0.78rem', width: 'auto', minWidth: 56 }}
          disabled={!company}
        >
          <option value="">—</option>
          {GRADE_OPTIONS.map(g => <option key={g} value={g}>{g}</option>)}
        </select>
        <input
          className="input"
          type="number"
          step="0.01"
          placeholder="$0.00"
          value={price ?? ''}
          onChange={e => onChange(cardId, { graded_price: e.target.value ? parseFloat(e.target.value) : null })}
          style={{ padding: '3px 4px', fontSize: '0.78rem', width: 76 }}
          disabled={!company}
        />
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => onCheckPrices(cardId, slotKey)}
          disabled={checking || !company}
          title="Check eBay graded sale prices"
          style={{ padding: '2px 6px', fontSize: '0.72rem' }}
        >
          {checking ? '…' : '🔍'}
        </button>
      </div>

      {showResults && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, zIndex: 20,
          marginTop: 4, padding: 'var(--space-2)',
          background: 'var(--bg-surface)', border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)', boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
          minWidth: 220, maxHeight: 240, overflowY: 'auto',
        }}>
          {gradedError ? (
            <div style={{ fontSize: '0.75rem', color: 'var(--danger)', padding: 4 }}>{gradedError}</div>
          ) : gradedOptions && gradedOptions.length > 0 ? (
            <>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: 4 }}>eBay sold prices:</div>
              {gradedOptions.map(opt => (
                <div
                  key={`${opt.company}-${opt.gradeNum}`}
                  onClick={() => onSelectOption(cardId, slotKey, opt)}
                  style={{
                    padding: '4px 6px', fontSize: '0.78rem', cursor: 'pointer',
                    borderRadius: 4, display: 'flex', justifyContent: 'space-between', gap: 8,
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-elevated)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <span><strong>{opt.company}</strong> {opt.gradeNum}</span>
                  <span>${opt.price.toFixed(2)} <span style={{ color: 'var(--text-muted)' }}>({opt.sampleSize})</span></span>
                </div>
              ))}
            </>
          ) : (
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', padding: 4 }}>
              No graded sales data found for this card.
            </div>
          )}
          <button
            className="btn btn-ghost btn-sm"
            onClick={onCloseResults}
            style={{ marginTop: 4, fontSize: '0.7rem', width: '100%' }}
          >
            Close
          </button>
        </div>
      )}
    </div>
  );
}

// ── Checkbox ─────────────────────────────────────────────────────────────────
// Opens the card on the Grading tab: "1 to sell" once a copy was picked to
// sell there, else the estimated grade of the copy you have, else a small
// scales icon to go and compare the copies.
function GradingLink({ card, slot = 'regular', toSell = false, estimate = null }) {
  const to = `/grading?card=${card.id}${slot === 'reverse' ? '&slot=reverse' : ''}`;
  if (toSell) {
    return (
      <Link to={to} title="You picked a copy to sell on the Grading tab. Untick the box once it's gone."
        style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--warning)', border: '1px solid var(--warning)', borderRadius: 4, padding: '0 4px', whiteSpace: 'nowrap', textDecoration: 'none' }}>
        1 to sell
      </Link>
    );
  }
  if (estimate != null) {
    return (
      <Link to={to} title="Estimated grade of your copy from the Grading tab (an estimate, not an official grade). Opens it there."
        style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--accent)', border: '1px solid var(--accent)', borderRadius: 4, padding: '0 4px', whiteSpace: 'nowrap', textDecoration: 'none' }}>
        est {estimate}
      </Link>
    );
  }
  return (
    <Link to={to} title={card.grading_copies ? 'See the saved copies on the Grading tab' : 'Compare your 2 copies on the Grading tab'}
      style={{ fontSize: '0.85rem', textDecoration: 'none', opacity: 0.75 }}>
      ⚖️
    </Link>
  );
}

export function Checkbox({ checked, onClick, title, dim = false, color = 'var(--success)', size = 18 }) {
  return (
    <div
      role="checkbox"
      aria-checked={checked}
      title={title}
      onClick={onClick}
      style={{
        width: size,
        height: size,
        borderRadius: 4,
        border: `2px solid ${checked ? color : 'rgba(255,255,255,0.5)'}`,
        background: checked ? color : 'transparent',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'all var(--transition)',
        opacity: dim ? 0.3 : 1,
        flexShrink: 0,
      }}
    >
      {checked && (
        <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
          <path d="M1 4L3.5 6.5L9 1" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      )}
    </div>
  );
}

// ── Type Pip ─────────────────────────────────────────────────────────────────
const TRAINER_TAN = '#F5DC93';

// PokéWallet returns granular subtype strings for non-Pokémon cards (Item,
// Supporter, Stadium, ...) rather than a single "Trainer", so each needs its
// own key or the row gets no color at all.
const TYPE_COLORS = {
  Fire:       '#F08030', Water:      '#6890F0', Grass:    '#78C850',
  Lightning:  '#F8D030', Psychic:    '#F85888', Fighting: '#C03028',
  Darkness:   '#705848', Metal:      '#B8B8D0', Dragon:   '#7038F8',
  Colorless:  '#A8A878', Fairy:      '#EE99AC', Trainer:    TRAINER_TAN,
  Item:       TRAINER_TAN, Supporter: TRAINER_TAN, Stadium: TRAINER_TAN,
  'Pokémon Tool': TRAINER_TAN,
};

const ELEMENTAL_TYPES = [
  'Fire', 'Water', 'Grass', 'Lightning', 'Psychic', 'Fighting',
  'Darkness', 'Metal', 'Dragon', 'Colorless', 'Fairy',
];

// Special Energy has no energy-type field in our data, so take the element
// from the card name (e.g. "Double Colorless Energy", "Darkness Energy") and
// fall back to tan when the name doesn't mention one (e.g. "Rainbow Energy").
export function getTypeColor(card) {
  const type = card.pokemon_type;
  if (!type) return null;
  if (type === 'Special Energy') {
    const element = ELEMENTAL_TYPES.find(t => card.name?.includes(t));
    return element ? TYPE_COLORS[element] : TRAINER_TAN;
  }
  return TYPE_COLORS[type] ||
    Object.entries(TYPE_COLORS).find(([key]) => type.includes(key))?.[1] || null;
}

export function TypePip({ type, color: colorProp }) {
  const color = colorProp || '#8b92b8';
  return (
    <span style={{
      display: 'inline-block',
      padding: '2px 8px',
      borderRadius: 99,
      fontSize: '0.75rem',
      fontWeight: 700,
      background: color + '40',
      color: color,
      border: `1px solid ${color}44`,
      fontFamily: 'var(--font-display)',
    }}>
      {type}
    </span>
  );
}

const tdStyle = {
  padding: '8px 12px',
  fontSize: '0.85rem',
  verticalAlign: 'middle',
};

// Phone rows: less room around each cell so the table fits the screen.
const tdCompact = {
  padding: '6px 4px',
  fontSize: '0.82rem',
  verticalAlign: 'middle',
};