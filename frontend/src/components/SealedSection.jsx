// components/SealedSection.jsx — Sealed product table for a set
//
// Rendered below the main card table and the Alternates table. Sealed items
// (boxes, ETBs, blisters, cases) come from TCGTracking automatically and live
// in their own table, so they never affect completion stats. Owned is a plain
// count with +/- buttons since you can own several of the same product.
//
// compact (phones): tighter cells and no Total column (the heading has the
// total), so the table fits without scrolling sideways.

import { formatPrice } from '../rarity.js';

export default function SealedSection({ products, onOwnedChange, compact = false }) {
  if (products.length === 0) return null;

  const th = compact ? { ...thStyle, padding: '8px 4px', fontSize: '0.62rem', letterSpacing: '0.02em' } : thStyle;
  const td = compact ? { ...tdStyle, padding: '6px 4px', fontSize: '0.82rem' } : tdStyle;

  const totalValue = products.reduce(
    (sum, p) => sum + (p.market_price ? parseFloat(p.market_price) * p.owned : 0), 0
  );

  return (
    <div style={{ marginTop: 'var(--space-6)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', marginBottom: 'var(--space-3)' }}>
        <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
        <span style={{
          fontSize: '1.1rem', fontFamily: 'var(--font-display)', fontWeight: 700,
          color: 'var(--text-secondary)', whiteSpace: 'nowrap',
        }}>
          Sealed Product
          {totalValue > 0 && (
            <span style={{ marginLeft: 'var(--space-3)', fontSize: '0.85rem', color: 'var(--success)' }}>
              {formatPrice(totalValue)}
            </span>
          )}
        </span>
        <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
      </div>

      <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border)' }}>
                <th style={th} />
                <th style={th}>Name</th>
                <th style={th}>Owned</th>
                <th style={{ ...th, textAlign: 'right', ...(compact ? { paddingRight: 8 } : null) }}>Price</th>
                {!compact && <th style={{ ...th, textAlign: 'right' }}>Total</th>}
              </tr>
            </thead>
            <tbody>
              {products.map((p, idx) => {
                const rowTotal = p.market_price && p.owned >= 1 ? parseFloat(p.market_price) * p.owned : null;
                return (
                  <tr
                    key={p.id}
                    style={{
                      background: p.owned >= 1 ? 'var(--bg-elevated)' : (idx % 2 === 1 ? 'var(--bg-elevated)' : 'transparent'),
                      borderBottom: '1px solid var(--border)',
                    }}
                  >
                    <td style={{ ...td, width: compact ? 48 : 56, ...(compact ? { paddingLeft: 8 } : null) }}>
                      {p.image_url && (
                        <img
                          src={p.image_url}
                          alt=""
                          loading="lazy"
                          style={{ width: 40, height: 40, objectFit: 'contain', display: 'block' }}
                        />
                      )}
                    </td>
                    <td style={{ ...td, fontWeight: 600 }}>{p.name}</td>
                    <td style={td}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 2 : 6 }}>
                        <button
                          className="btn btn-ghost btn-sm"
                          disabled={p.owned === 0}
                          onClick={() => onOwnedChange(p.id, p.owned - 1)}
                          style={{ padding: '0 8px' }}
                        >
                          −
                        </button>
                        <span style={{ minWidth: 24, textAlign: 'center', fontFamily: 'var(--font-display)', fontWeight: 700 }}>
                          {p.owned}
                        </span>
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => onOwnedChange(p.id, p.owned + 1)}
                          style={{ padding: '0 8px' }}
                        >
                          +
                        </button>
                      </div>
                    </td>
                    <td style={{ ...td, textAlign: 'right', fontFamily: 'var(--font-display)', whiteSpace: 'nowrap', ...(compact ? { paddingRight: 8 } : null) }}>
                      <span style={{ color: p.market_price ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                        {formatPrice(p.market_price)}
                      </span>
                    </td>
                    {!compact && (
                      <td style={{ ...td, textAlign: 'right', fontFamily: 'var(--font-display)' }}>
                        <span style={{ color: rowTotal ? 'var(--success)' : 'var(--text-muted)' }}>
                          {formatPrice(rowTotal)}
                        </span>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const thStyle = {
  padding: '10px 12px',
  textAlign: 'left',
  fontSize: '0.72rem',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  color: 'var(--text-secondary)',
  whiteSpace: 'nowrap',
  fontFamily: 'var(--font-display)',
};

const tdStyle = {
  padding: '8px 12px',
  fontSize: '0.85rem',
  verticalAlign: 'middle',
};
