// pages/SetView.jsx — Per-set card table
//
// This is where you spend most of your time — the spreadsheet replacement.
// Shows every card in a set as a row with:
//   - Card number, name, type, rarity
//   - 1 or 2 ownership checkboxes (based on rarity)
//   - Reverse holo checkbox
//   - Storage selector
//   - Prices (market, total)
//   - Refresh prices button
//
// On a phone (usePhone) the page is rearranged to fit without scrolling
// sideways: the set name between the two arrows, Set Tools by the breadcrumb,
// the totals 4 to a row, the quick filters behind a Filters button, and the
// shorter card table (see CardRow's compact rows).

import { useState, useEffect, useCallback, useRef, Fragment } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useToast } from '../hooks/useToast.js';
import { formatPrice } from '../rarity.js';
import CardRow from '../components/CardRow.jsx';
import SetStats from '../components/SetStats.jsx';
import { getAdjacentSets } from '../utils/sortSets.js';
import { sortCards } from '../utils/sortCards.js';
import { matchesQuickFilter, matchesSearch } from '../utils/cardFilters.js';
import SetToolsModal from '../components/SetToolsModal.jsx';
import SealedSection from '../components/SealedSection.jsx';
import { usePhone } from '../hooks/usePhone.js';

export default function SetView() {
  const { id }  = useParams();   // The set ID from the URL /sets/:id
  const navigate = useNavigate();

  const [setData, setSetData]   = useState(null);
  const [cards, setCards]       = useState([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch]     = useState('');
  const [sortCol, setSortCol]       = useState('number');
  const [sortDir, setSortDir]       = useState('asc');
  const [altSortCol, setAltSortCol] = useState('number');
  const [altSortDir, setAltSortDir] = useState('asc');
  const [quickFilter, setQuickFilter] = useState('all');
  const [childSets, setChildSets]     = useState([]);
  const [allSets, setAllSets] = useState([]);
  const [alternateCards, setAlternateCards] = useState([]);
  const [sealedProducts, setSealedProducts] = useState([]);
  const [rarityRules, setRarityRules] = useState({});
  const [showSetTools, setShowSetTools] = useState(false);
  const [checkingGradedId, setCheckingGradedId] = useState(null);   // "${cardId}-regular" | "${cardId}-reverse"
  const [gradedResultsKey, setGradedResultsKey] = useState(null);   // same composite format
  const [gradedOptions, setGradedOptions] = useState(null);
  const [gradedError, setGradedError] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersRef = useRef(null);
  const phone = usePhone();

  const { toast, showToast } = useToast();

  // The phone's Filters menu closes when you tap anywhere else.
  useEffect(() => {
    if (!filtersOpen) return undefined;
    const away = (e) => { if (!filtersRef.current?.contains(e.target)) setFiltersOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [filtersOpen]);

  // Load the set and all its cards
  const loadSet = useCallback(async () => {
    try {
      setLoading(true);
      const data = await api.sets.get(id);
      setSetData(data.set);
      setCards(data.cards);
      setChildSets(data.childSets || []);
      setAlternateCards(data.alternateCards || []);
      setSealedProducts(data.sealedProducts || []);
      setRarityRules(data.rarityRules || {});
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { loadSet(); }, [loadSet]);

  useEffect(() => {
  api.sets.list().then(setAllSets).catch(() => {});
}, []);

  // ── Ownership update ─────────────────────────────────────────────────────
  // Called by CardRow when a checkbox is clicked.
  // We update local state immediately (optimistic update) so the UI feels
  // instant, then fire the API call. If it fails, we revert.
  async function handleOwnedChange(cardId, newOwned) {
    const prev = cards;
    const prevChildSets = childSets;
    const prevAlternateCards = alternateCards;
    setCards(c => c.map(card =>
      card.id === cardId ? { ...card, owned: newOwned } : card
    ));
    setChildSets(cs => cs.map(({ set, cards }) => ({
      set,
      cards: cards.map(card => card.id === cardId ? { ...card, owned: newOwned } : card)
    })));
    setAlternateCards(ac => ac.map(card =>
      card.id === cardId ? { ...card, owned: newOwned } : card
    ));
    try {
      await api.cards.setOwned(cardId, newOwned);
    } catch (err) {
      setCards(prev);
      setChildSets(prevChildSets);
      setAlternateCards(prevAlternateCards);
      showToast(`Failed to update: ${err.message}`, 'error');
    }
  }

  async function handleReverseOwnedChange(cardId, newOwned) {
    const prev = cards;
    const prevChildSets = childSets;
    const prevAlternateCards = alternateCards;
    setCards(c => c.map(card =>
      card.id === cardId ? { ...card, reverse_owned: newOwned } : card
    ));
    setChildSets(cs => cs.map(({ set, cards }) => ({
      set,
      cards: cards.map(card => card.id === cardId ? { ...card, reverse_owned: newOwned } : card)
    })));
    setAlternateCards(ac => ac.map(card =>
      card.id === cardId ? { ...card, reverse_owned: newOwned } : card
    ));
    try {
      await api.cards.setReverseOwned(cardId, newOwned);
    } catch (err) {
      setCards(prev);
      setChildSets(prevChildSets);
      setAlternateCards(prevAlternateCards);
      showToast(`Failed to update: ${err.message}`, 'error');
    }
  }

  async function handleSealedOwnedChange(productId, newOwned) {
    const prev = sealedProducts;
    setSealedProducts(sp => sp.map(p =>
      p.id === productId ? { ...p, owned: newOwned } : p
    ));
    try {
      await api.sealed.setOwned(productId, newOwned);
    } catch (err) {
      setSealedProducts(prev);
      showToast(`Failed to update: ${err.message}`, 'error');
    }
  }

  async function handleStorageChange(cardId, storage) {
    const prev = cards;
    setCards(c => c.map(card =>
      card.id === cardId ? { ...card, storage } : card
    ));
    try {
      await api.cards.setStorage(cardId, storage);
    } catch (err) {
      setCards(prev);
      showToast(`Failed to update: ${err.message}`, 'error');
    }
  }

  async function handleConditionChange(cardId, condition) {
    const prev = cards;
    setCards(c => c.map(card =>
      card.id === cardId ? { ...card, condition } : card
    ));
    try {
      await api.cards.setCondition(cardId, condition);
    } catch (err) {
      setCards(prev);
      showToast(`Failed to update: ${err.message}`, 'error');
    }
  }

  // ── Graded card update (Regular slot) ─────────────────────────────────────
  // is_graded only flips to true once BOTH company and grade are set;
  // clearing either one flips it back to false (so price reverts to market).
  async function handleGradedChange(cardId, patch) {
    const prev = cards;
    const prevChildSets = childSets;
    const prevAlternateCards = alternateCards;

    function applyPatch(card) {
      if (card.id !== cardId) return card;
      const merged = { ...card, ...patch };
      const isGraded = !!(merged.grading_company && merged.grade);
      return { ...merged, is_graded: isGraded };
    }

    setCards(c => c.map(applyPatch));
    setChildSets(cs => cs.map(({ set, cards }) => ({ set, cards: cards.map(applyPatch) })));
    setAlternateCards(ac => ac.map(applyPatch));

    const allCards = [...cards, ...childSets.flatMap(cs => cs.cards), ...alternateCards];
    const target = allCards.find(c => c.id === cardId);
    const merged = { ...target, ...patch };
    const isGraded = !!(merged.grading_company && merged.grade);

    try {
      await api.cards.setGraded(cardId, {
        is_graded: isGraded,
        grading_company: merged.grading_company || null,
        grade: merged.grade || null,
        graded_price: merged.graded_price || null,
      });
    } catch (err) {
      setCards(prev);
      setChildSets(prevChildSets);
      setAlternateCards(prevAlternateCards);
      showToast(`Failed to update grading: ${err.message}`, 'error');
    }
  }

  // ── Graded card update (Reverse/1st Edition slot) ─────────────────────────
  // Same logic as above but writes to the reverse_holos row's graded fields.
  async function handleReverseGradedChange(cardId, patch) {
    const prev = cards;
    const prevChildSets = childSets;
    const prevAlternateCards = alternateCards;

    function applyPatch(card) {
      if (card.id !== cardId) return card;
      const mergedCompany = patch.grading_company !== undefined ? patch.grading_company : card.reverse_grading_company;
      const mergedGrade = patch.grade !== undefined ? patch.grade : card.reverse_grade;
      const mergedPrice = patch.graded_price !== undefined ? patch.graded_price : card.reverse_graded_price;
      const isGraded = !!(mergedCompany && mergedGrade);
      return {
        ...card,
        reverse_grading_company: mergedCompany,
        reverse_grade: mergedGrade,
        reverse_graded_price: mergedPrice,
        reverse_is_graded: isGraded,
      };
    }

    setCards(c => c.map(applyPatch));
    setChildSets(cs => cs.map(({ set, cards }) => ({ set, cards: cards.map(applyPatch) })));
    setAlternateCards(ac => ac.map(applyPatch));

    const allCards = [...cards, ...childSets.flatMap(cs => cs.cards), ...alternateCards];
    const target = allCards.find(c => c.id === cardId);
    const mergedCompany = patch.grading_company !== undefined ? patch.grading_company : target.reverse_grading_company;
    const mergedGrade = patch.grade !== undefined ? patch.grade : target.reverse_grade;
    const mergedPrice = patch.graded_price !== undefined ? patch.graded_price : target.reverse_graded_price;
    const isGraded = !!(mergedCompany && mergedGrade);

    try {
      await api.cards.setReverseGraded(cardId, {
        is_graded: isGraded,
        grading_company: mergedCompany || null,
        grade: mergedGrade || null,
        graded_price: mergedPrice || null,
      });
    } catch (err) {
      setCards(prev);
      setChildSets(prevChildSets);
      setAlternateCards(prevAlternateCards);
      showToast(`Failed to update reverse grading: ${err.message}`, 'error');
    }
  }

  // ── Graded price lookup (slot-aware: 'regular' or 'reverse') ──────────────
  async function handleCheckGradedPrices(cardId, slotKey) {
    const compositeKey = `${cardId}-${slotKey}`;
    setCheckingGradedId(compositeKey);
    setGradedResultsKey(compositeKey);
    setGradedOptions(null);
    setGradedError(null);
    try {
      const data = await api.cards.gradedPrices(cardId);
      if (!data.found || !data.graded) {
        setGradedOptions([]);
      } else {
        const flat = [];
        for (const [company, grades] of Object.entries(data.graded)) {
          for (const [gradeNum, info] of Object.entries(grades)) {
            flat.push({
              company: company.toUpperCase(),
              gradeNum,
              price: info.median_price,
              sampleSize: info.sample_size,
            });
          }
        }
        setGradedOptions(flat);
      }
    } catch (err) {
      setGradedError(err.message);
    } finally {
      setCheckingGradedId(null);
    }
  }

  function handleSelectGradedOption(cardId, slotKey, option) {
    const patch = {
      grading_company: option.company,
      grade: option.gradeNum,
      graded_price: option.price,
    };
    if (slotKey === 'reverse') {
      handleReverseGradedChange(cardId, patch);
    } else {
      handleGradedChange(cardId, patch);
    }
    setGradedResultsKey(null);
    setGradedOptions(null);
  }

  function handleCloseGradedResults() {
    setGradedResultsKey(null);
    setGradedOptions(null);
    setGradedError(null);
  }

  // ── Column sort ────────────────────────────────────────────────────────────
  // Clicking the same column again flips direction; clicking a new column
  // starts it at ascending.
  function handleSort(col) {
    if (sortCol === col) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
  }

  // Alternates table sorts independently from the main table above.
  function handleAltSort(col) {
    if (altSortCol === col) {
      setAltSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setAltSortCol(col);
      setAltSortDir('asc');
    }
  }

  // ── Price refresh ─────────────────────────────────────────────────────────
  async function handleRefreshPrices() {
    try {
      setRefreshing(true);
      await api.prices.refresh(id);
      showToast('Price refresh started — reload in a few seconds', 'success');
      // Wait 4 seconds then reload to pick up new prices
      setTimeout(loadSet, 4000);
    } catch (err) {
      showToast(`Refresh failed: ${err.message}`, 'error');
    } finally {
      setRefreshing(false);
    }
  }

  // ── Filtered card list ────────────────────────────────────────────────────
  const variantType = setData?.variant_type;
  const filteredCards = cards.filter(card =>
    matchesQuickFilter(card, quickFilter, variantType, rarityRules) && matchesSearch(card, search)
  );

  const sortedCards = sortCards(filteredCards, sortCol, sortDir);
  const sortedAlternateCards = sortCards(alternateCards, altSortCol, altSortDir);

  const { prev, next } = getAdjacentSets(allSets, id);

  const showVariantCol = setData?.variant_type !== 'none';
  const mainColumns = tableColumns({ compact: phone, variantType, showVariantCol });
  const altColumns = tableColumns({ compact: phone, variantType, showVariantCol, notes: true });

  const quickFilters = [
    { key: 'all',
      label: 'Clear' },
    { key: 'missing_regular',
      label: `Missing Regular (${cards.filter(c => matchesQuickFilter(c, 'missing_regular', variantType, rarityRules)).length})` },
    { key: 'missing_fullart',
      label: `Missing Full Art (${cards.filter(c => matchesQuickFilter(c, 'missing_fullart', variantType, rarityRules)).length})` },
    { key: 'missing_reverse',
      label: `Missing ${variantType === 'first_edition' ? 'First Edition' : 'Reverse'} (${cards.filter(c => matchesQuickFilter(c, 'missing_reverse', variantType)).length})` },
    { key: 'missing_all',
      label: `Missing All (${cards.filter(c => matchesQuickFilter(c, 'missing_all', variantType)).length})` },
  ];

  // ── Render ────────────────────────────────────────────────────────────────
  if (loading) return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--space-7)' }}>
      <span className="spinner" />
    </div>
  );

  if (error) return (
    <div className="panel" style={{ color: 'var(--danger)' }}>
      {error} — <button className="btn btn-ghost btn-sm" onClick={() => navigate('/')}>Go back</button>
    </div>
  );

  return (
    <div style={{ maxWidth: 1700, margin: '0 auto' }}>

      {phone ? (
        <>
          {/* ── Breadcrumb, with Set Tools at the end ── */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
            <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <span style={{ cursor: 'pointer', color: 'var(--accent)' }} onClick={() => navigate('/')}>Collection</span>
              {' / '}{setData?.name}
            </span>
            <button className="btn btn-ghost btn-sm" onClick={() => setShowSetTools(true)}>⚙ Set Tools</button>
          </div>

          {/* ── Header: arrows at the sides, the set in the middle ── */}
          <div style={{ display: 'grid', gridTemplateColumns: '44px minmax(0, 1fr) 44px', alignItems: 'center', gap: 'var(--space-2)', marginBottom: 'var(--space-3)' }}>
            <button className="btn btn-ghost" onClick={() => prev && navigate(`/sets/${prev.id}`)} disabled={!prev}
              title={prev ? prev.name : ''} aria-label={prev ? `Previous set: ${prev.name}` : 'No previous set'}
              style={{ height: 44, justifyContent: 'center', padding: 0, fontSize: '1.1rem', opacity: prev ? 1 : 0.3 }}>
              ←
            </button>
            <div style={{ textAlign: 'center', minWidth: 0 }}>
              <h1 style={{ fontSize: '1.35rem' }}>{setData?.name}</h1>
              <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                {setData?.series}{setData?.release_date ? ` · ${new Date(setData.release_date).getFullYear()}` : ''}
              </span>
            </div>
            <button className="btn btn-ghost" onClick={() => next && navigate(`/sets/${next.id}`)} disabled={!next}
              title={next ? next.name : ''} aria-label={next ? `Next set: ${next.name}` : 'No next set'}
              style={{ height: 44, justifyContent: 'center', padding: 0, fontSize: '1.1rem', opacity: next ? 1 : 0.3 }}>
              →
            </button>
          </div>
        </>
      ) : (
        <>
        {/* ── Breadcrumb ── */}
        <div style={{ marginBottom: 'var(--space-4)', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
          <span style={{ cursor: 'pointer', color: 'var(--accent)' }} onClick={() => navigate('/')}>
            Collection
          </span>
          {' / '}
          <span>{setData?.name}</span>
        </div>

        {/* ── Header ── */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 'var(--space-4)', flexWrap: 'wrap', gap: 'var(--space-5)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr 140px', alignItems: 'center', gap: 'var(--space-3)', flex: 1, minWidth: 0, maxWidth: 900 }}>
            {/* Prev arrow — fixed-width column, left aligned */}
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => prev && navigate(`/sets/${prev.id}`)}
              disabled={!prev}
              style={{
                opacity: prev ? 1 : 0.3,
                display: 'flex', alignItems: 'center', gap: 6,
                justifySelf: 'start', maxWidth: '100%', overflow: 'hidden',
              }}
            >
              <span style={{ flexShrink: 0 }}>←</span>
              {prev && (
                <span style={{ fontSize: '0.72rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {prev.name}
                </span>
              )}
            </button>

            {/* Set title — centered */}
            <div style={{ textAlign: 'center', minWidth: 0 }}>
              <h1 style={{ fontSize: '1.5rem' }}>{setData?.name}</h1>
              <span style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
                {setData?.series}{setData?.release_date ? ` · ${new Date(setData.release_date).getFullYear()}` : ''}
              </span>
            </div>

            {/* Next arrow — fixed-width column, right aligned */}
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => next && navigate(`/sets/${next.id}`)}
              disabled={!next}
              style={{
                opacity: next ? 1 : 0.3,
                display: 'flex', alignItems: 'center', gap: 6,
                justifySelf: 'end', maxWidth: '100%', overflow: 'hidden',
              }}
            >
              {next && (
                <span style={{ fontSize: '0.72rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {next.name}
                </span>
              )}
              <span style={{ flexShrink: 0 }}>→</span>
            </button>
          </div>

          <button
            className="btn btn-ghost"
            onClick={() => setShowSetTools(true)}
          >
            ⚙ Set Tools
          </button>
        </div>
        </>
      )}

      {/* ── Stats ── */}
      <SetStats cards={cards} childSets={childSets} alternateCards={alternateCards} sealedProducts={sealedProducts} compact={phone} />

      {/* ── Filters ── */}
      {phone ? (
        // Phones: the quick filters sit behind a Filters button (blue while one is on).
        <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', alignItems: 'center' }}>
          <div ref={filtersRef} style={{ position: 'relative', flexShrink: 0 }}>
            <button className={`btn ${quickFilter !== 'all' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setFiltersOpen(o => !o)} aria-expanded={filtersOpen}
              style={{ height: 38 }}>
              Filters {filtersOpen ? '▴' : '▾'}
            </button>
            {filtersOpen && (
              <div className="panel" style={{
                position: 'absolute', top: 'calc(100% + 4px)', left: 0, zIndex: 50,
                padding: 'var(--space-2)', display: 'grid', gap: 4, minWidth: 230,
                boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
              }}>
                {quickFilters.map(({ key, label }) => (
                  <button
                    key={key}
                    className={`btn ${quickFilter === key ? 'btn-primary' : 'btn-ghost'}`}
                    style={{ justifyContent: 'flex-start', border: 'none', padding: '10px 12px' }}
                    onClick={() => { setQuickFilter(key); setFiltersOpen(false); }}
                  >
                    {key === 'all' ? 'All cards' : label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <input
            className="input"
            placeholder="Search…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ flex: 1, minWidth: 0, height: 38 }}
          />
          <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
            {sortedCards.length === cards.length ? `${cards.length} cards` : `${sortedCards.length} of ${cards.length}`}
          </span>
        </div>
      ) : (
      <div style={{ display: 'flex', gap: 'var(--space-2)', marginBottom: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
        {quickFilters.map(({ key, label }) => (
          <button
            key={key}
            className={`btn btn-sm ${quickFilter === key ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setQuickFilter(key)}
          >
            {label}
          </button>
        ))}
        <input
          className="input"
          placeholder="Search name, number, type, rarity, storage…"
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{ width: 280 }}
        />
        <span style={{ marginLeft: 'auto', color: 'var(--text-muted)', fontSize: '0.8rem' }}>
          {sortedCards.length} card{sortedCards.length !== 1 ? 's' : ''}
        </span>
      </div>
      )}

      {/* ── Card Table ── */}
      <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <HeaderRow columns={mainColumns} compact={phone} sortCol={sortCol} sortDir={sortDir} onSort={handleSort} />
            </thead>
            <tbody>
              {sortedCards.map((card, idx) => (
                <CardRow
                  key={card.id}
                  card={card}
                  zebra={idx % 2 === 1}
                  variantType={setData?.variant_type}
                  showVariantCol={showVariantCol}
                  colSpan={mainColumns.length}
                  compact={phone}
                  onOwnedChange={handleOwnedChange}
                  onReverseOwnedChange={handleReverseOwnedChange}
                  onStorageChange={handleStorageChange}
                  onConditionChange={handleConditionChange}
                  onGradedChange={handleGradedChange}
                  onReverseGradedChange={handleReverseGradedChange}
                  onCheckGradedPrices={handleCheckGradedPrices}
                  checkingGradedId={checkingGradedId}
                  gradedResultsKey={gradedResultsKey}
                  gradedOptions={gradedOptions}
                  gradedError={gradedError}
                  onSelectGradedOption={handleSelectGradedOption}
                  onCloseGradedResults={handleCloseGradedResults}
                />
              ))}
              {sortedCards.length === 0 && (
                <tr>
                 <td colSpan={mainColumns.length} style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--text-muted)' }}>
                    No cards match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Child Set Sections ── */}
      {childSets.map(({ set: childSet, cards: childCards }) => (
        <div key={childSet.id} style={{ marginTop: 'var(--space-6)' }}>
          {/* Child set divider header */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 'var(--space-3)',
            marginBottom: 'var(--space-3)',
          }}>
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            <span style={{
              fontSize: '1.1rem',
              fontFamily: 'var(--font-display)',
              fontWeight: 700,
              color: 'var(--text-secondary)',
              whiteSpace: 'nowrap',
            }}>
              {childSet.name}
            </span>
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          </div>

          {/* Child card table */}
          <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <HeaderRow columns={mainColumns} compact={phone} />
                </thead>
                <tbody>
                  {childCards.map((card, idx) => (
                    <CardRow
                      key={card.id}
                      card={card}
                      zebra={idx % 2 === 1}
                      variantType={setData?.variant_type}
                      showVariantCol={showVariantCol}
                      colSpan={mainColumns.length}
                      compact={phone}
                      onOwnedChange={handleOwnedChange}
                      onReverseOwnedChange={handleReverseOwnedChange}
                      onStorageChange={handleStorageChange}
                      onConditionChange={handleConditionChange}
                      onGradedChange={handleGradedChange}
                      onReverseGradedChange={handleReverseGradedChange}
                      onCheckGradedPrices={handleCheckGradedPrices}
                      checkingGradedId={checkingGradedId}
                      gradedResultsKey={gradedResultsKey}
                      gradedOptions={gradedOptions}
                      gradedError={gradedError}
                      onSelectGradedOption={handleSelectGradedOption}
                      onCloseGradedResults={handleCloseGradedResults}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ))}

      {/* ── Alternates Section ── */}
      {alternateCards.length > 0 && (
        <div style={{ marginTop: 'var(--space-6)' }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 'var(--space-3)',
            marginBottom: 'var(--space-3)',
          }}>
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            <span style={{
              fontSize: '1.1rem',
              fontFamily: 'var(--font-display)',
              fontWeight: 700,
              color: 'var(--text-secondary)',
              whiteSpace: 'nowrap',
            }}>
              Alternates
            </span>
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          </div>

          <div className="panel" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <HeaderRow columns={altColumns} compact={phone} sortCol={altSortCol} sortDir={altSortDir} onSort={handleAltSort} />
                </thead>
                <tbody>
                  {sortedAlternateCards.map((card, idx) => (
                    <CardRow
                      key={card.id}
                      card={card}
                      zebra={idx % 2 === 1}
                      variantType={setData?.variant_type}
                      showVariantCol={showVariantCol}
                      showNotesCol={true}
                      colSpan={altColumns.length}
                      compact={phone}
                      onOwnedChange={handleOwnedChange}
                      onReverseOwnedChange={handleReverseOwnedChange}
                      onStorageChange={handleStorageChange}
                      onConditionChange={handleConditionChange}
                      onGradedChange={handleGradedChange}
                      onReverseGradedChange={handleReverseGradedChange}
                      onCheckGradedPrices={handleCheckGradedPrices}
                      checkingGradedId={checkingGradedId}
                      gradedResultsKey={gradedResultsKey}
                      gradedOptions={gradedOptions}
                      gradedError={gradedError}
                      onSelectGradedOption={handleSelectGradedOption}
                      onCloseGradedResults={handleCloseGradedResults}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── Sealed Product Section ── */}
      <SealedSection products={sealedProducts} onOwnedChange={handleSealedOwnedChange} compact={phone} />

      {showSetTools && (
        <SetToolsModal
          set={setData}
          onClose={() => setShowSetTools(false)}
          onChanged={() => { setShowSetTools(false); loadSet(); }}
        />
      )}

      {/* ── Toast ── */}
      {toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}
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

// Phones: smaller headings with less room around them (see CardRow's tdCompact).
const thCompact = {
  padding: '8px 4px',
  fontSize: '0.62rem',
  letterSpacing: '0.02em',
};

// The columns of a card table. On a phone (compact) the number and name share
// a column, and type, storage, condition, grading and the totals are left out.
// notes: the Alternates table's Notes column (under the name on a phone).
function tableColumns({ compact, variantType, showVariantCol, notes = false }) {
  const first = variantType === 'first_edition';
  if (compact) {
    return [
      { label: '# / Name', sorts: [{ label: '#', col: 'number' }, { label: 'Name', col: 'name' }] },
      { label: 'Rarity',   col: 'rarity' },
      { label: 'Reg' },
      ...(showVariantCol ? [{ label: first ? '1st' : 'Rev' }] : []),
      { label: 'Price',    col: 'price', right: true },
      ...(showVariantCol ? [{ label: first ? '1st $' : 'Rev $', col: 'rev_price', right: true }] : []),
    ];
  }
  return [
    { label: '#',            col: 'number' },
    { label: 'Name',         col: 'name' },
    { label: 'Type',         col: null },
    { label: 'Rarity',       col: 'rarity' },
    { label: 'Regular',      col: null },
    ...(showVariantCol ? [{ label: first ? 'First Edition' : 'Reverse Holo', col: null }] : []),
    { label: 'Storage',      col: null },
    { label: 'Condition',    col: null },
    { label: 'Graded',       col: null },
    { label: 'Price',        col: 'price' },
    { label: 'Total',        col: null },
    ...(showVariantCol ? [
      { label: first ? '1st Ed Price' : 'Rev Price', col: 'rev_price' },
      { label: first ? '1st Ed Total' : 'Rev Total', col: null },
    ] : []),
    ...(notes ? [{ label: 'Notes', col: null }] : []),
  ];
}

// A card table's heading row. With onSort the columns that have a col sort
// the table (again flips the direction); without it nothing is clickable.
function HeaderRow({ columns, compact = false, sortCol, sortDir, onSort }) {
  const arrow = (col) => onSort && sortCol === col && (
    <span style={{ marginLeft: 4 }}>{sortDir === 'asc' ? '↑' : '↓'}</span>
  );
  return (
    <tr style={{ background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border)' }}>
      {columns.map(({ label, col, right, sorts }, i) => {
        const sortable = !!(onSort && col);
        return (
          <th
            key={label}
            style={{
              ...thStyle,
              ...(compact ? thCompact : null),
              ...(compact && i === 0 ? { paddingLeft: 8 } : null),
              ...(compact && i === columns.length - 1 ? { paddingRight: 8 } : null),
              textAlign: right ? 'right' : 'left',
              cursor: sortable ? 'pointer' : 'default',
              userSelect: 'none',
              color: sortable && sortCol === col ? 'var(--accent)' : 'var(--text-secondary)',
            }}
            onClick={() => sortable && onSort(col)}
          >
            {sorts ? sorts.map((part, n) => (
              // several sortable parts in one heading ("# / Name" on a phone)
              <Fragment key={part.col}>
                {n > 0 && ' / '}
                <span
                  onClick={() => onSort?.(part.col)}
                  style={{ cursor: onSort ? 'pointer' : 'default', color: onSort && sortCol === part.col ? 'var(--accent)' : undefined }}
                >
                  {part.label}{arrow(part.col)}
                </span>
              </Fragment>
            )) : <>{label}{arrow(col)}</>}
          </th>
        );
      })}
    </tr>
  );
}
