// components/grading/EdgesReview.jsx — The edges check for one side of a card
//
// The straightened card with every whitened spot marked just outside its
// edge (numbered), edges that couldn't be checked marked in amber, and a
// close-up of each spot from every photo so it can be judged by eye. A spot
// that isn't whitening (dirt, a glint, a printed mark) can be marked "Not
// whitening" and stops counting. Spots seen in only some of the photos
// ("maybe") start out not counted, with "Count it". Possible nicks (the
// edge dipping in, in the same place in 2 or more photos) are listed below
// in blue, not counted until the user taps "It's a nick".

import { useEffect, useRef, useState } from 'react';
import { trackGeometry, TRACK_NAMES, TRACKS } from '../../grading/edges.js';
import { MARK_KINDS } from '../../grading/surface.js';
import { drawCanvas, imageCanvas, useCanvasWidth } from './canvasTools.js';

const RED = 'rgba(255, 40, 40, 0.95)';
const GREY = 'rgba(150, 150, 150, 0.8)';
const AMBER = 'rgba(255, 180, 0, 0.9)';
const BLUE = 'rgba(40, 170, 255, 0.95)';
const YELLOW = 'rgba(255, 220, 0, 0.95)';
const SPOTS_AT_A_TIME = 40;

// Spots in the order they go round the card.
export function orderedSpots(spots) {
  return [...spots].sort((a, b) => TRACKS.indexOf(a.track) - TRACKS.indexOf(b.track) || a.from - b.from);
}

export default function EdgesReview({ edges, onToggle, onToggleNick, onCountAllMaybe, onCountNone }) {
  const { scan, spots, ignored, doubtTracks, combined, margin, image, imageB } = edges;
  const nicks = orderedSpots(edges.nicks || []);
  const nickYes = new Set(edges.nickYes || []);
  const uncheckedNicks = edges.nicksUnchecked || [];
  // the turned photos (the tuning page passes one as imageB)
  const extras = edges.extras || (imageB ? [{ image: imageB, label: 'sideways' }] : []);
  const list = orderedSpots(spots).filter(sp => !sp.doubt);
  const skip = new Set(ignored);
  // close-ups for this many spots at a time (each photo's close-up is a
  // canvas; a worn back with 4 photos can have 100 spots)
  const [shown, setShown] = useState(SPOTS_AT_A_TIME);
  const maybeLeft = list.filter(sp => sp.maybe && skip.has(sp.id)).length;
  const counted = list.filter(sp => !skip.has(sp.id)).length;
  const countAll = onCountAllMaybe && maybeLeft >= 2, countNone = onCountNone && counted >= 2;
  return (
    <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
      <EdgesCard edges={edges} maxWidth={360} suggestions
        onSpotTap={onToggle} onNickTap={onToggleNick} />
      {(list.length > 0 || nicks.length > 0) && (
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.8rem', textAlign: 'center' }}>
          Tap a number on the picture to count it or not (not where numbers are on top of each other).
        </p>
      )}
      {doubtTracks.length > 0 && (
        <p style={{ margin: 0, color: 'var(--warning)' }}>
          ⚠️ The {namesOf(doubtTracks)} may only be glinting in the light (marked in amber), so
          {' '}they weren't counted. A second photo with the card turned sideways checks them.
        </p>
      )}
      {list.length === 0
        ? <p style={{ margin: 0 }}>No whitening found{doubtTracks.length ? ' on the edges that could be checked' : ''}.</p>
        : (
          <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
            {(countAll || countNone) && (
              <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', flexWrap: 'wrap' }}>
                {countAll && (
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                    {maybeLeft} spots seen in only some of the photos aren't counted.
                  </span>
                )}
                {countAll && <button className="btn btn-sm" onClick={onCountAllMaybe}>Count all {maybeLeft}</button>}
                {/* a foil or printed border can read as whitening all along an edge */}
                {countNone && <button className="btn btn-sm" onClick={onCountNone}>Count none</button>}
                <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                  {countAll && countNone ? 'then change single spots below' : countAll ? 'then tap "Not whitening" on any that aren\'t' : 'then count back any that are real'}
                </span>
              </div>
            )}
            {list.slice(0, shown).map((sp, n) => (
              <div key={sp.id} style={{ display: 'grid', gap: 6, opacity: skip.has(sp.id) ? 0.55 : 1 }}>
                <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <b>{n + 1}.</b>
                  <span>{cap(TRACK_NAMES[sp.track])}: {sp.lengthMm} mm long, up to {sp.depthMm} mm deep</span>
                  {sp.maybe && <span style={{ color: 'var(--warning)' }}>seen in {sp.votes} of {sp.photos} photos</span>}
                  {skip.has(sp.id) && <span style={{ color: 'var(--text-muted)' }}>(not counted)</span>}
                </div>
                <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
                  <SpotCrop image={image} margin={margin} scan={scan} spot={sp} label={combined ? 'photo 1' : null} />
                  {extras.map((x, i) => x.image && (
                    <SpotCrop key={i} image={x.image} margin={margin} scan={scan} spot={sp} label={`photo ${i + 2} (${x.label})`} />
                  ))}
                  <button className="btn btn-ghost btn-sm" onClick={() => onToggle(sp.id)}>
                    {skip.has(sp.id) ? (sp.maybe ? 'Count it' : 'Count it again') : 'Not whitening'}
                  </button>
                </div>
              </div>
            ))}
            {list.length > shown && (
              <button className="btn btn-ghost btn-sm" style={{ justifySelf: 'start' }}
                onClick={() => setShown(shown + SPOTS_AT_A_TIME)}>
                Show {Math.min(SPOTS_AT_A_TIME, list.length - shown)} more spots ({list.length - shown} not shown; all are on the picture above)
              </button>
            )}
          </div>
        )}
      {onToggleNick && (
        <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
          <b>Nicks</b>
          {!combined
            ? <p style={{ margin: 0, color: 'var(--text-muted)' }}>Looking for nicks needs a sideways photo too.</p>
            : nicks.length === 0
              ? <p style={{ margin: 0 }}>No possible nicks found{uncheckedNicks.length && uncheckedNicks.length < 4 ? ' on the other edges' : ''}.</p>
              : (
                <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                  Places where the edge seems to dip in (marked in blue). These are only suggestions: look at the card,
                  and tap "It's a nick" for any that really are. Only those count.
                </p>
              )}
          {combined && uncheckedNicks.length > 0 && (
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              Nicks couldn't be looked for on the {listText(uncheckedNicks)} edge{uncheckedNicks.length > 1 ? 's' : ''}: the card's
              {' '}edge didn't stand out from the background there. Use "Add a mark" on the next step for any you can see.
            </p>
          )}
          {nicks.map((nk, n) => (
            <div key={nk.id} style={{ display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'baseline', flexWrap: 'wrap' }}>
                <b style={{ color: BLUE }}>N{n + 1}.</b>
                <span>{cap(TRACK_NAMES[nk.track])}: {nk.lengthMm} mm along, about {nk.depthMm} mm in</span>
                <span style={{ color: 'var(--text-muted)' }}>seen in {nk.votes} of {nk.photos} photos</span>
                {nickYes.has(nk.id) && <span style={{ color: 'var(--warning)' }}>counted as a nick</span>}
              </div>
              <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap', alignItems: 'center' }}>
                <SpotCrop image={image} margin={margin} scan={scan} spot={nk} label="photo 1" />
                {extras.map((x, i) => x.image && (
                  <SpotCrop key={i} image={x.image} margin={margin} scan={scan} spot={nk} label={`photo ${i + 2} (${x.label})`} />
                ))}
                <button className={`btn btn-sm ${nickYes.has(nk.id) ? 'btn-ghost' : 'btn-primary'}`} onClick={() => onToggleNick(nk.id)}>
                  {nickYes.has(nk.id) ? 'Not a nick' : "It's a nick"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// The card with the spots marked round it. Also used small on the result
// page, and for saved copies, where image is the saved picture (an <img>)
// and marks can be turned off. Nicks: confirmed ones in solid blue, the
// suggestions (only with `suggestions`) dashed. userMarks: the user's own
// marks ({ kind, x, y } in mm from the card's top-left corner) as lettered
// yellow rings. onTap(x, y): a tap on the card, in mm.
// onSpotTap(id) / onNickTap(id): a tap on a spot's number / a nick's label
// (counts it or not). Only when one label is under the finger: where several
// are on top of each other the tap does nothing, so it can't change the wrong one.
const LABEL_REACH = 14;   // px from a label's centre that still counts as on it
export function EdgesCard({ edges, maxWidth = 360, marks = true, suggestions = false, userMarks = [], onTap = null, onSpotTap = null, onNickTap = null }) {
  const { scan, spots, ignored, doubtTracks, margin, image } = edges;
  const nicks = edges.nicks || [];
  const nickYes = edges.nickYes || [];
  const [wrapRef, cssW] = useCanvasWidth();
  const ref = useRef(null);
  const scaleRef = useRef(1);
  const labelsRef = useRef([]);   // where each number was drawn: { x, y, id, nick }
  const tapLabel = (e) => {
    const box = ref.current.getBoundingClientRect();
    const x = e.clientX - box.left, y = e.clientY - box.top;
    const hits = labelsRef.current.filter(l => (l.nick ? onNickTap : onSpotTap) && Math.hypot(l.x - x, l.y - y) <= LABEL_REACH);
    if (hits.length !== 1) return hits.length > 1;
    (hits[0].nick ? onNickTap : onSpotTap)(hits[0].id);
    return true;
  };
  const tap = (e) => {
    if ((onSpotTap || onNickTap) && tapLabel(e)) return;
    if (!onTap) return;
    const box = ref.current.getBoundingClientRect();
    const s = scaleRef.current;
    const x = ((e.clientX - box.left) / s - margin) / scan.ppm, y = ((e.clientY - box.top) / s - margin) / scan.ppm;
    if (x < -1 || y < -1 || x > scan.W / scan.ppm + 1 || y > scan.H / scan.ppm + 1) return;
    onTap(Math.round(x * 10) / 10, Math.round(y * 10) / 10);
  };
  useEffect(() => {
    if (!cssW || !image) return;
    const w = Math.min(cssW, maxWidth), s = w / image.width, h = Math.round(image.height * s);
    scaleRef.current = s;
    const src = image.data ? imageCanvas(image) : image;
    const geo = trackGeometry(scan.W, scan.H, scan.R);
    const skip = new Set(ignored);
    const out = 0.5 * scan.ppm;                 // marks this far outside the edge
    const at = (key, i) => {
      const p = geo.point(key, Math.max(0, Math.min(geo.n[key] - 1, i)));
      return [(p.x - p.nx * out + margin) * s, (p.y - p.ny * out + margin) * s];
    };
    const stroke = (ctx, key, from, to) => {
      ctx.beginPath();
      for (let i = from; i <= to; i += 2) { const [x, y] = at(key, i); i === from ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
      const [x, y] = at(key, to); ctx.lineTo(x, y);
      ctx.stroke();
    };
    const labels = [];
    labelsRef.current = labels;
    drawCanvas(ref.current, w, h, (ctx) => {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, 0, 0, w, h);
      if (!marks) return;
      ctx.lineCap = 'round';
      ctx.setLineDash([4, 4]); ctx.strokeStyle = AMBER; ctx.lineWidth = 2;
      for (const key of doubtTracks) stroke(ctx, key, 0, geo.n[key] - 1);
      ctx.setLineDash([]);
      const list = orderedSpots(spots).filter(sp => !sp.doubt);
      ctx.font = 'bold 12px system-ui, sans-serif';
      list.forEach((sp, n) => {
        ctx.strokeStyle = skip.has(sp.id) ? GREY : RED;
        ctx.lineWidth = 4;
        // at least a few pixels long on screen, so a short spot still shows
        const grow = Math.max(0, Math.ceil((6 / s - (sp.to - sp.from)) / 2));
        stroke(ctx, sp.track, sp.from - grow, sp.to + grow);
        // its number on a dot just inside the card
        const p = geo.point(sp.track, Math.round((sp.from + sp.to) / 2));
        const inset = Math.max(3 * scan.ppm, 12 / s);
        const lx = (p.x + p.nx * inset + margin) * s, ly = (p.y + p.ny * inset + margin) * s;
        ctx.fillStyle = skip.has(sp.id) ? GREY : RED;
        ctx.beginPath(); ctx.arc(lx, ly, 8, 0, Math.PI * 2); ctx.fill();
        labels.push({ x: lx, y: ly, id: sp.id, nick: false });
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(n + 1), lx, ly + 0.5);
        ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
      });
      orderedSpots(nicks).forEach((nk, n) => {
        const yes = nickYes.includes(nk.id);
        if (!yes && !suggestions) return;
        ctx.strokeStyle = BLUE; ctx.lineWidth = 4;
        ctx.setLineDash(yes ? [] : [3, 3]);
        const grow = Math.max(0, Math.ceil((8 / s - (nk.to - nk.from)) / 2));
        stroke(ctx, nk.track, nk.from - grow, nk.to + grow);
        ctx.setLineDash([]);
        const p = geo.point(nk.track, Math.round((nk.from + nk.to) / 2));
        const inset = Math.max(3 * scan.ppm, 12 / s);
        const nx = (p.x + p.nx * inset + margin) * s, ny = (p.y + p.ny * inset + margin) * s;
        label(ctx, nx, ny, `N${n + 1}`, BLUE, yes);
        labels.push({ x: nx, y: ny, id: nk.id, nick: true });
      });
      for (const m of userMarks) {
        const kind = MARK_KINDS.find(k => k.id === m.kind);
        label(ctx, (m.x * scan.ppm + margin) * s, (m.y * scan.ppm + margin) * s, kind?.letter || '?', YELLOW, false, true);
      }
    });
  }, [image, scan, spots, ignored, doubtTracks, margin, cssW, maxWidth, marks, nicks, nickYes, suggestions, userMarks]);
  return (
    <div ref={wrapRef}>
      <canvas ref={ref} onClick={tap}
        style={{ display: 'block', margin: '0 auto', borderRadius: 6, cursor: onTap ? 'crosshair' : (onSpotTap || onNickTap) ? 'pointer' : undefined, touchAction: 'manipulation' }} />
    </div>
  );
}

// A small label: a dot with text (filled when confirmed), or for the user's
// marks a ring round the spot itself with the letter beside it.
function label(ctx, x, y, text, colour, filled, ring = false) {
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (ring) {
    ctx.strokeStyle = colour; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.beginPath(); ctx.arc(x + 12, y - 12, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = colour;
    ctx.fillText(text, x + 12, y - 11.5);
  } else {
    ctx.fillStyle = filled ? colour : 'rgba(0, 0, 0, 0.7)';
    ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = colour; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = filled ? '#fff' : colour;
    ctx.fillText(text, x, y + 0.5);
  }
  ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
}

// A close-up of one spot: 3.5 mm square round its middle, 4 times bigger.
function SpotCrop({ image, margin, scan, spot, label }) {
  const ref = useRef(null);
  const size = 140;
  useEffect(() => {
    const geo = trackGeometry(scan.W, scan.H, scan.R);
    const p = geo.point(spot.track, Math.round((spot.from + spot.to) / 2));
    const half = 1.75 * scan.ppm;
    const cx = p.x + p.nx * 0.6 * scan.ppm + margin, cy = p.y + p.ny * 0.6 * scan.ppm + margin;
    const src = imageCanvas(image);
    drawCanvas(ref.current, size, size, (ctx) => {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(src, cx - half, cy - half, 2 * half, 2 * half, 0, 0, size, size);
    });
  }, [image, margin, scan, spot]);
  return (
    <figure style={{ margin: 0, display: 'grid', gap: 2, justifyItems: 'center' }}>
      <canvas ref={ref} style={{ borderRadius: 4, background: '#000' }} />
      {label && <figcaption style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{label}</figcaption>}
    </figure>
  );
}

// "left and right edges", "top edge and top-left corner"
function namesOf(tracks) {
  const edges = tracks.filter(t => ['top', 'right', 'bottom', 'left'].includes(t));
  const corners = tracks.filter(t => !edges.includes(t));
  const parts = [];
  if (edges.length) parts.push(`${listText(edges)} edge${edges.length > 1 ? 's' : ''}`);
  if (corners.length) parts.push(`the corners next to ${edges.length > 1 ? 'them' : 'it'}`);
  return parts.join(' and ');
}
function listText(words) {
  return words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
