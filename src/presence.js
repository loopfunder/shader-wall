import { githubName } from './credits.js';
import { project, validSlot } from './live.js';

const clamp = value => Math.max(0, Math.min(1, value));

// Each numbered print owns one unit of world height, independent of viewport,
// column count and tier filters. Within a print both coordinates are fractional.
export function focusPoint(id, x = 0.5, y = 0.5) {
  return { slot: id, x: clamp(x), y: Number(id.slice(1)) - 1 + Math.min(.99, clamp(y)) };
}

export function peers(state) {
  if (state?.enabled !== true || !Array.isArray(state.visitors)) return { count: null, markers: [] };
  const markers = [];
  for (const row of state.visitors.slice(0, 100)) {
    if (!row || row.key === state.selfKey || !Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
    const band = Math.min(32, Math.max(0, Math.floor(row.y)));
    const id = validSlot(row.slot) ? row.slot : 'v' + String(band + 1).padStart(3, '0');
    markers.push({ id, x: clamp(row.x), y: clamp(row.y - Number(id.slice(1)) + 1), label: githubName(row.handle) || 'a visitor' });
    if (markers.length === 50) break;
  }
  const count = Number.isSafeInteger(state.count) && state.count >= 0 ? state.count : null;
  return { markers, count };
}

export function presence(onChange, load = () => import('https://loopfunder.com/js/world-presence.js')) {
  let generation = 0, desired = false, session, last = -Infinity, queue = Promise.resolve(), point;
  let trailing;
  function flush() {
    trailing = null;
    if (!session || !point) return;
    last = performance.now();
    try { Promise.resolve(session.move(point)).catch(() => {}); } catch { /* Optional transport. */ }
  }
  function move(next) {
    point = next;
    if (!session || trailing != null) return;
    const delay = 200 - (performance.now() - last);
    if (delay <= 0) flush();
    else trailing = setTimeout(flush, delay);
  }
  function enable(value) {
    if (value === desired) return queue;
    desired = value;
    const turn = ++generation;
    clearTimeout(trailing);
    trailing = null;
    session?.leave();
    session = null;
    last = -Infinity;
    onChange(peers(null));
    queue = queue.then(async () => {
      if (!value || turn !== generation) return;
      try {
        const api = await load();
        if (turn !== generation) return;
        const joined = await api.join(project, { initialPoint: point, onChange: state => {
          if (turn === generation) onChange(peers(state));
        } });
        if (joined === false || joined?.active === false) return;
        const channel = joined?.move ? joined : api;
        if (turn !== generation) channel.leave();
        else { session = channel; if (point) move(point); }
      } catch { /* The wall works without presence. */ }
    });
    return queue;
  }
  return { enable, move };
}
