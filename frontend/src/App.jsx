import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import Dashboard from './pages/Dashboard.jsx';
import SetView   from './pages/SetView.jsx';
import Admin     from './pages/Admin.jsx';
import Reports   from './pages/Reports.jsx';
import Bulk      from './pages/Bulk.jsx';
import Exports   from './pages/Exports.jsx';
import Topps     from './pages/Topps.jsx';
import ToppsSet  from './pages/ToppsSet.jsx';
import Coins     from './pages/Coins.jsx';
import CoinGeneration from './pages/CoinGeneration.jsx';
import CardBrowser from './pages/CardBrowser.jsx';
import GradingLab from './pages/GradingLab.jsx';
import Grading   from './pages/Grading.jsx';
import CardPage  from './pages/CardPage.jsx';
import { ServerSetup, UpdateBanner, needsServer } from './components/AppShell.jsx';
import { isNative } from './api.js';
import { okToLeave } from './leaveGuard.js';
import { usePhone } from './hooks/usePhone.js';

// The Android app opens on the Grading tab (once per launch; after that the
// Collection link works as usual).
function StartOnGrading() {
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (!isNative || sessionStorage.getItem('pokecard.started')) return;
    sessionStorage.setItem('pokecard.started', '1');
    if (location.pathname === '/') navigate('/grading', { replace: true });
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// The tabs of the top bar (and of the phone's side menu).
const TABS = [
  { to: '/',             label: 'Collection', end: true },
  { to: '/topps',        label: 'Topps' },
  { to: '/burger-king',  label: 'Burger King Cards' },
  { to: '/mini-tins',    label: 'Mini Tin Art' },
  { to: '/coins',        label: 'Coins' },
  { to: '/card-browser', label: 'Card Browser' },
  { to: '/grading',      label: 'Grading' },
  { to: '/reports',      label: 'Reports' },
  { to: '/bulk',         label: 'Bulk' },
  { to: '/admin',        label: 'Admin' },
];

// Which tab a page belongs to: a set page is part of Collection, a Topps
// checklist part of Topps, and so on. The card page belongs to none.
function tabOf(pathname) {
  const first = '/' + (pathname.split('/')[1] || '');
  if (first === '/' || first === '/sets') return TABS[0];
  return TABS.find(t => t.to === first) || null;
}

function Layout() {
  const location = useLocation();
  const phone = usePhone();
  const [menuOpen, setMenuOpen] = useState(false);

  // a check in progress on the Grading tab asks before a link leaves it
  const guardLinks = (e) => {
    const link = e.target.closest('a');
    if (link && link.pathname !== location.pathname && !okToLeave()) { e.preventDefault(); e.stopPropagation(); }
  };

  // the side menu closes once a link in it has been followed (or the phone turned sideways)
  useEffect(() => { setMenuOpen(false); }, [location.pathname, phone]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <StartOnGrading />
      <nav className="app-nav" onClickCapture={guardLinks} style={{
        background: 'var(--bg-surface)',
        borderBottom: '1px solid var(--border)',
        padding: 'var(--safe-top) var(--space-5) 0',
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-5)',
        height: 'calc(52px + var(--safe-top))',
        position: 'sticky',
        top: 0,
        zIndex: 100,
      }}>
        {phone ? (
          // On a phone the tabs live in a side menu that the bolt opens.
          <button type="button" className="app-menu-button" onClick={() => setMenuOpen(true)}
            aria-label="Open the menu" aria-expanded={menuOpen}>
            <span style={{ fontSize: '1.25rem' }}>⚡</span>
            <span>{tabOf(location.pathname)?.label}</span>
          </button>
        ) : (
          <>
            <NavLink to="/" style={{
              fontFamily: 'var(--font-display)',
              fontWeight: 800,
              fontSize: '1.1rem',
              color: 'var(--text-primary)',
              textDecoration: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-2)',
              marginRight: 'var(--space-3)',
            }}>
              ⚡ <span className="app-brand-name">PokeCard Tracker</span>
            </NavLink>
            {TABS.map(t => <NavLink key={t.to} to={t.to} end={t.end} style={navStyle}>{t.label}</NavLink>)}
          </>
        )}
        <div style={{ flex: 1 }} />
        <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
          Denflix
        </span>
      </nav>
      {phone && menuOpen && (
        <SideMenu current={tabOf(location.pathname)} onClose={() => setMenuOpen(false)} onClickCapture={guardLinks} />
      )}
      {/* below the top bar: above it, it sat under the phone's status bar */}
      <UpdateBanner />
      <main className="app-main" style={{ flex: 1, minWidth: 0 }}>
        <Routes>
          <Route path="/"         element={<Dashboard />} />
          <Route path="/sets/:id" element={<SetView />} />
          <Route path="/topps"    element={<Topps key="topps" kind="topps" />} />
          <Route path="/topps/:id" element={<ToppsSet />} />
          <Route path="/burger-king"     element={<Topps key="burger_king" kind="burger_king" />} />
          <Route path="/burger-king/:id" element={<ToppsSet />} />
          <Route path="/mini-tins"       element={<Topps key="mini_tin" kind="mini_tin" />} />
          <Route path="/mini-tins/:id"   element={<ToppsSet />} />
          <Route path="/coins"    element={<Coins />} />
          <Route path="/coins/:id" element={<CoinGeneration />} />
          <Route path="/card-browser" element={<CardBrowser />} />
          <Route path="/cards/:id" element={<CardPage />} />
          <Route path="/grading" element={<Grading />} />
          <Route path="/grading/lab" element={<GradingLab />} />
          <Route path="/reports"  element={<Reports />} />
          <Route path="/bulk"     element={<Bulk />} />
          <Route path="/exports"  element={<Exports />} />
          <Route path="/admin"    element={<Admin />} />
        </Routes>
      </main>
    </div>
  );
}

// The phone's side menu: the top bar's tabs, one per line, sliding in from
// the left. Tapping outside it, the X or a tab closes it.
function SideMenu({ current, onClose, onClickCapture }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    // the page behind doesn't scroll while the menu is open
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = before; };
  }, [onClose]);

  return (
    <div className="side-menu-backdrop" onClick={onClose}>
      <nav className="side-menu" onClick={e => e.stopPropagation()} onClickCapture={onClickCapture} aria-label="Menu">
        <div className="side-menu-head">
          <span>⚡ PokeCard Tracker</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close the menu">✕</button>
        </div>
        {TABS.map(t => (
          <Link key={t.to} to={t.to} onClick={onClose}
            className={`side-menu-link${current === t ? ' active' : ''}`}>
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function navStyle({ isActive }) {
  return {
    fontFamily: 'var(--font-display)',
    fontWeight: 700,
    fontSize: '0.875rem',
    color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
    textDecoration: 'none',
    padding: '4px 0',
    borderBottom: isActive ? '2px solid var(--accent)' : '2px solid transparent',
    transition: 'color var(--transition)',
  };
}

export default function App() {
  // The Android app first asks which server to use.
  const [setup, setSetup] = useState(needsServer);
  if (setup) return <ServerSetup onDone={() => setSetup(false)} />;
  return (
    <BrowserRouter>
      <Layout />
    </BrowserRouter>
  );
}
