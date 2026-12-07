// pages/CardPage.jsx — One card: everything kept for it, its price over time,
// and its grades (/cards/:id)
//
// Opened from a card's name on a set page, a picture in the Card Browser, the
// Reports lists and the card on the Grading tab. The ownership boxes,
// storage, condition and real grading change here just as on the set page
// (the same requests). The grades are the copies saved on the Grading tab:
// estimates from photos, not official grades. Checking, comparing and
// removing copies happens on the Grading tab.

import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../hooks/useToast.js';
import { isCollectorRarity, rarityMeta, formatPrice } from '../rarity.js';
import { Checkbox, GradedSlot, TypePip, getTypeColor } from '../components/CardRow.jsx';
import PriceChart from '../components/PriceChart.jsx';
import { CopyRow } from '../components/grading/CardCopies.jsx';
import { reverseName } from '../components/grading/CardPicker.jsx';
import { mergeSettings, labOverrides } from '../grading/config.js';

const STORAGE = [['binder', 'Binder'], ['sleeve', 'Sleeve'], ['toploader', 'Toploader'], ['safe', 'Safe']];
const CONDITIONS = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'];

export default function CardPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);      // { card, history }
  const [copies, setCopies] = useState(null);  // grading copies
  const [error, setError] = useState('');
  const { toast, showToast } = useToast();
  const settings = useRef(mergeSettings(labOverrides())).current;

  useEffect(() => {
    let live = true;
    setData(null); setCopies(null); setError('');
    api.cards.get(id).then(d => live && setData(d)).catch(err => live && setError(err.message));
    api.grading.card(id).then(d => live && setCopies(d.copies || [])).catch(() => live && setCopies([]));
    return () => { live = false; };
  }, [id]);

  // Changes the card on screen straight away, then saves; puts it back if
  // saving fails.
  const change = async (patch, save) => {
    const before = data.card;
    setData(d => ({ ...d, card: { ...d.card, ...patch } }));
    try {
      await save();
    } catch (err) {
      setData(d => ({ ...d, card: before }));
      showToast(`Couldn't save: ${err.message}`, 'error');
    }
  };

  if (error) {
    return (
      <div style={{ maxWidth: 1100, margin: '0 auto', display: 'grid', gap: 'var(--space-4)' }}>
        <div className="panel" style={{ color: 'var(--danger)' }}>Couldn't load this card: {error}</div>
      </div>
    );
  }
  if (!data) return <div style={{ maxWidth: 1100, margin: '0 auto', color: 'var(--text-muted)' }}>Loading…</div>;

  const { card, history } = data;
  const variant = card.has_first_edition || card.has_reverse_holo ? reverseName(card) : null;

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', display: 'grid', gap: 'var(--space-4)' }}>
      <div>
        <button className="btn btn-ghost btn-sm" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(`/sets/${card.set_id}`))}>← Back</button>
      </div>

      <section className="panel" style={{ display: 'grid', gap: 'var(--space-5)', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', alignItems: 'start' }}>
        <CardPicture card={card} />
        <div style={{ display: 'grid', gap: 'var(--space-4)', minWidth: 0 }}>
          <About card={card} variant={variant} />
          <Owned card={card} variant={variant} change={change} showToast={showToast} />
        </div>
      </section>

      <section className="panel" style={{ display: 'grid', gap: 'var(--space-3)' }}>
        <h2 style={h2}>Price</h2>
        <Prices card={card} variant={variant} />
        <PriceChart history={history} reverseLabel={variant} />
        {history.length > 0 && (
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
            One price a day from the tracker's price updates, since {new Date(history[0].day + 'T00:00:00Z').toLocaleDateString(undefined, { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })}.
          </p>
        )}
      </section>

      <Grades card={card} copies={copies} settings={settings} variant={variant} />

      {toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}
    </div>
  );
}

// The big picture (the stored one is small; the big one shows once loaded).
function CardPicture({ card }) {
  const [bigFailed, setBigFailed] = useState(false);
  if (!card.image_url) {
    return (
      <div style={{ aspectRatio: '63 / 88', maxWidth: 360, width: '100%', borderRadius: 'var(--radius-lg)', background: 'var(--bg-elevated)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        No picture
      </div>
    );
  }
  const big = !bigFailed && card.large_image_url && card.large_image_url !== card.image_url;
  return (
    <div style={{
      aspectRatio: '63 / 88', maxWidth: 360, width: '100%', justifySelf: 'center', borderRadius: 'var(--radius-lg)', overflow: 'hidden',
      backgroundColor: 'var(--bg-elevated)', backgroundImage: `url(${JSON.stringify(card.image_url)})`,
      backgroundSize: 'contain', backgroundPosition: 'center', backgroundRepeat: 'no-repeat',
    }}>
      {big && (
        <img src={card.large_image_url} alt={card.name} onError={() => setBigFailed(true)}
          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
      )}
    </div>
  );
}

// Name, set and everything else kept about the card itself.
function About({ card, variant }) {
  const { color: rarityColor, label: rarityLabel } = rarityMeta(card.rarity);
  const rows = [
    ['Set', (
      <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        {card.set_symbol_url && <img src={card.set_symbol_url} alt="" style={{ height: 18 }} />}
        <Link to={`/sets/${card.set_id}`}>{card.set_name}</Link>
        {card.parent_set_name && <span style={{ color: 'var(--text-muted)' }}>(part of <Link to={`/sets/${card.parent_set_id}`}>{card.parent_set_name}</Link>)</span>}
      </span>
    )],
    ['Number', card.card_number],
    ['Rarity', card.rarity && (
      <span className="rarity-badge" style={{ background: rarityColor + '22', color: rarityColor, border: `1px solid ${rarityColor}44`, fontWeight: 700 }}>{rarityLabel}</span>
    )],
    ['Type', card.pokemon_type && <TypePip type={card.pokemon_type} color={getTypeColor(card)} />],
    ['Stage', card.stage],
    ['Illustrator', card.illustrator],
    ['Released', card.release_date && new Date(card.release_date).toLocaleDateString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' })],
    ['Series', card.series],
    ['Also made as', variant],
    ['Made as', card.reverse_only && 'Reverse holo only'],
    ['Notes', card.notes && (card.notes_url
      ? <a href={card.notes_url} target="_blank" rel="noopener noreferrer">{card.notes}</a>
      : card.notes)],
    ['TCGplayer', card.tcgtracking_id && (
      <a href={`https://www.tcgplayer.com/product/${card.tcgtracking_id}`} target="_blank" rel="noopener noreferrer">See it on TCGplayer</a>
    )],
    ['In the tracker since', card.created_at && new Date(card.created_at).toLocaleDateString()],
  ].filter(([, v]) => v);
  return (
    <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
      <h1 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.6rem', lineHeight: 1.2 }}>{card.name}</h1>
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 16px', fontSize: '0.9rem' }}>
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt style={{ color: 'var(--text-muted)' }}>{k}</dt>
            <dd style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// What you have of it: the same boxes and choices as its row on the set page.
function Owned({ card, variant, change, showToast }) {
  const [graded, setGraded] = useState(!!(card.is_graded || card.reverse_is_graded));
  const [lookup, setLookup] = useState({ key: null, checking: false, options: null, error: null });
  const collector = isCollectorRarity(card.rarity);

  const setOwned = (owned) => change({ owned }, () => api.cards.setOwned(card.id, owned));
  const setReverseOwned = (owned) => change({ reverse_owned: owned }, () => api.cards.setReverseOwned(card.id, owned));

  // Real grading, as on the set page: a slot only counts as graded once it
  // has both a company and a grade.
  const setRegularGraded = (cardId, patch) => {
    const m = {
      grading_company: patch.grading_company !== undefined ? patch.grading_company : card.grading_company,
      grade: patch.grade !== undefined ? patch.grade : card.grade,
      graded_price: patch.graded_price !== undefined ? patch.graded_price : card.graded_price,
    };
    const is_graded = !!(m.grading_company && m.grade);
    change({ ...m, is_graded }, () => api.cards.setGraded(card.id, {
      is_graded, grading_company: m.grading_company || null, grade: m.grade || null, graded_price: m.graded_price || null,
    }));
  };
  const setReverseGraded = (cardId, patch) => {
    const m = {
      grading_company: patch.grading_company !== undefined ? patch.grading_company : card.reverse_grading_company,
      grade: patch.grade !== undefined ? patch.grade : card.reverse_grade,
      graded_price: patch.graded_price !== undefined ? patch.graded_price : card.reverse_graded_price,
    };
    const is_graded = !!(m.grading_company && m.grade);
    change({
      reverse_grading_company: m.grading_company, reverse_grade: m.grade, reverse_graded_price: m.graded_price, reverse_is_graded: is_graded,
    }, () => api.cards.setReverseGraded(card.id, {
      is_graded, grading_company: m.grading_company || null, grade: m.grade || null, graded_price: m.graded_price || null,
    }));
  };
  const toggleGraded = (e) => {
    const on = e.target.value === 'graded';
    setGraded(on);
    if (!on) {
      setRegularGraded(card.id, { grading_company: null, grade: null, graded_price: null });
      if (variant) setReverseGraded(card.id, { grading_company: null, grade: null, graded_price: null });
    }
  };

  // eBay graded sale prices (the 🔍 next to a graded slot), as on the set page
  const checkPrices = async (cardId, slotKey) => {
    setLookup({ key: slotKey, checking: true, options: null, error: null });
    try {
      setLookup({ key: slotKey, checking: false, options: flattenGraded(await api.cards.gradedPrices(card.id)), error: null });
    } catch (err) {
      setLookup({ key: slotKey, checking: false, options: null, error: err.message });
    }
  };
  const pickPrice = (cardId, slotKey, opt) => {
    const patch = { grading_company: opt.company, grade: opt.gradeNum, graded_price: opt.price };
    if (slotKey === 'reverse') setReverseGraded(card.id, patch); else setRegularGraded(card.id, patch);
    setLookup({ key: null, checking: false, options: null, error: null });
  };
  const closeLookup = () => setLookup({ key: null, checking: false, options: null, error: null });

  const price = card.is_graded ? card.graded_price : card.market_price;
  const revPrice = card.reverse_is_graded ? card.reverse_graded_price : card.reverse_holo_price;
  const slot = (key, label, company, grade, gp, onChange) => (
    <GradedSlot key={key} label={label} cardId={card.id} slotKey={key} company={company} grade={grade} price={gp}
      onChange={onChange} onCheckPrices={checkPrices} checking={lookup.checking && lookup.key === key}
      showResults={!lookup.checking && lookup.key === key} gradedOptions={lookup.options} gradedError={lookup.error}
      onSelectOption={pickPrice} onCloseResults={closeLookup} />
  );

  return (
    <div style={{ display: 'grid', gap: 'var(--space-3)', borderTop: '1px solid var(--border)', paddingTop: 'var(--space-4)' }}>
      <h2 style={h2}>Your copies</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '10px 16px', alignItems: 'center', fontSize: '0.9rem' }}>
        <span style={{ color: 'var(--text-muted)' }}>{card.reverse_only ? 'Reverse holo' : 'Regular'}</span>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Checkbox checked={card.owned >= 1} onClick={() => setOwned(card.owned === 0 ? 1 : 0)} title="Own 1 copy"
            color={card.reverse_only ? 'var(--rarity-holo)' : undefined} />
          {collector && <Checkbox checked={card.owned >= 2} onClick={() => setOwned(card.owned < 2 ? 2 : 1)} title="Own 2nd copy" dim={card.owned < 1} />}
          <span>{card.owned ? `You own ${card.owned}` : "You don't have it"}</span>
          {card.owned > 0 && price && <span style={{ color: 'var(--success)' }}>worth {formatPrice(parseFloat(price) * card.owned)}</span>}
        </span>
        {variant && (
          <>
            <span style={{ color: 'var(--text-muted)' }}>{variant}</span>
            <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <Checkbox checked={card.reverse_owned >= 1} onClick={() => setReverseOwned(card.reverse_owned >= 1 ? 0 : 1)} title={`Own ${variant.toLowerCase()}`} color="var(--rarity-holo)" />
              <span>{card.reverse_owned ? `You own ${card.reverse_owned}` : "You don't have it"}</span>
              {card.reverse_owned > 0 && revPrice && <span style={{ color: 'var(--rarity-holo)' }}>worth {formatPrice(parseFloat(revPrice) * card.reverse_owned)}</span>}
            </span>
          </>
        )}
        <span style={{ color: 'var(--text-muted)' }}>Kept in</span>
        <select className="input" value={card.storage} style={selectStyle}
          onChange={e => { const storage = e.target.value; change({ storage }, () => api.cards.setStorage(card.id, storage)); }}>
          {STORAGE.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
        <span style={{ color: 'var(--text-muted)' }}>Condition</span>
        <select className="input" value={card.condition || 'Near Mint'} style={selectStyle}
          onChange={e => { const condition = e.target.value; change({ condition }, () => api.cards.setCondition(card.id, condition)); }}>
          {CONDITIONS.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <span style={{ color: 'var(--text-muted)' }}>Graded</span>
        <select className="input" value={graded ? 'graded' : 'ungraded'} onChange={toggleGraded} style={selectStyle}>
          <option value="ungraded">Ungraded</option>
          <option value="graded">Graded (slabbed)</option>
        </select>
      </div>
      {graded && (
        <div style={{ display: 'flex', gap: 'var(--space-5)', flexWrap: 'wrap' }}>
          {slot('regular', 'Regular', card.grading_company, card.grade, card.graded_price, setRegularGraded)}
          {variant && slot('reverse', variant, card.reverse_grading_company, card.reverse_grade, card.reverse_graded_price, setReverseGraded)}
        </div>
      )}
      {card.has_extra && <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Marked as having an extra copy.</span>}
    </div>
  );
}

// Today's prices.
function Prices({ card, variant }) {
  const items = [
    ['Market', card.market_price],
    ['Low', card.low_price],
    ['Mid', card.mid_price],
    ...(variant ? [[variant, card.reverse_holo_price]] : []),
  ].filter(([, v]) => v !== null && v !== undefined);
  if (!items.length) return null;
  return (
    <div style={{ display: 'flex', gap: 'var(--space-5)', flexWrap: 'wrap', alignItems: 'baseline' }}>
      {items.map(([k, v]) => (
        <div key={k} style={{ display: 'grid', gap: 2 }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{k}</span>
          <b style={{ fontFamily: 'var(--font-display)', fontSize: k === 'Market' ? '1.5rem' : '1.1rem' }}>{formatPrice(v)}</b>
        </div>
      ))}
      {card.price_updated_at && (
        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>updated {new Date(card.price_updated_at).toLocaleDateString()}</span>
      )}
    </div>
  );
}

// The copies saved on the Grading tab, and what graded copies sell for.
function Grades({ card, copies, settings, variant }) {
  const [sales, setSales] = useState({ loading: false, options: null, error: null });
  const lookUp = async () => {
    setSales({ loading: true, options: null, error: null });
    try {
      setSales({ loading: false, options: flattenGraded(await api.cards.gradedPrices(card.id)), error: null });
    } catch (err) {
      setSales({ loading: false, options: null, error: err.message });
    }
  };
  const groups = [['regular', variant ? 'Regular' : null], ...(variant ? [['reverse', variant]] : [])]
    .map(([slot, title]) => [slot, title, (copies || []).filter(c => c.slot === slot)])
    .filter(([slot, , list]) => slot === 'regular' || list.length);

  return (
    <section className="panel" style={{ display: 'grid', gap: 'var(--space-3)' }}>
      <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'baseline', flexWrap: 'wrap' }}>
        <h2 style={h2}>Grades</h2>
        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>estimates from photos on the Grading tab, not official grades</span>
      </div>
      <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <Link className="btn btn-primary" to={`/grading?card=${card.id}`}>{copies?.length ? 'Open on the Grading tab' : 'Check a copy on the Grading tab'}</Link>
        {card.tcgtracking_id && (
          <button className="btn btn-ghost" onClick={lookUp} disabled={sales.loading}>
            {sales.loading ? 'Looking up…' : 'What graded copies sell for (eBay)'}
          </button>
        )}
      </div>
      {(sales.options || sales.error) && <GradedSales options={sales.options} error={sales.error} />}
      {copies === null
        ? <span style={{ color: 'var(--text-muted)' }}>Loading the copies…</span>
        : copies.length === 0
          ? <span style={{ color: 'var(--text-secondary)' }}>No copies checked yet.</span>
          : groups.map(([slot, title, list]) => (
            <div key={slot} style={{ display: 'grid', gap: 'var(--space-3)' }}>
              {title && <b>{title}</b>}
              {list.length === 0 && <span style={{ color: 'var(--text-secondary)' }}>No copies checked yet.</span>}
              {list.map((copy, n) => <CopyRow key={copy.id} copy={copy} n={n} settings={settings} />)}
            </div>
          ))}
    </section>
  );
}

// eBay sale prices by company and grade (median of the sales found).
function GradedSales({ options, error }) {
  if (error) return <div style={{ color: 'var(--danger)', fontSize: '0.9rem' }}>{error}</div>;
  if (!options.length) return <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>No graded sales found for this card.</div>;
  const companies = [...new Set(options.map(o => o.company))];
  return (
    <div style={{ display: 'flex', gap: 'var(--space-5)', flexWrap: 'wrap' }}>
      {companies.map(co => (
        <table key={co} style={{ fontSize: '0.85rem', borderCollapse: 'collapse' }}>
          <thead>
            <tr><th colSpan={3} style={{ textAlign: 'left', paddingBottom: 4 }}>{co}</th></tr>
          </thead>
          <tbody>
            {options.filter(o => o.company === co)
              .sort((a, b) => parseFloat(b.gradeNum) - parseFloat(a.gradeNum))
              .map(o => (
                <tr key={o.gradeNum}>
                  <td style={{ paddingRight: 10, color: 'var(--text-muted)' }}>{o.gradeNum}</td>
                  <td style={{ paddingRight: 10, textAlign: 'right', fontFamily: 'var(--font-display)' }}>{formatPrice(o.price)}</td>
                  <td style={{ color: 'var(--text-muted)' }}>{o.sampleSize} sold</td>
                </tr>
              ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

// GET /cards/:id/graded-prices as a flat list (as on the set page)
function flattenGraded(data) {
  if (!data?.found || !data.graded) return [];
  const flat = [];
  for (const [company, grades] of Object.entries(data.graded)) {
    for (const [gradeNum, info] of Object.entries(grades)) {
      flat.push({ company: company.toUpperCase(), gradeNum, price: info.median_price, sampleSize: info.sample_size });
    }
  }
  return flat;
}

const h2 = { margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.15rem' };
const selectStyle = { padding: '4px 8px', fontSize: '0.85rem', width: 'auto', minWidth: 140, justifySelf: 'start' };
