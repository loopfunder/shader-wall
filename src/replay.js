import { deskCreditName, panelName, placedBy } from './credits.js';
import { validSlot } from './live.js';

// A history row identifies one installation. A reused slot can have several.
export function planReplay(panels, timeline) {
  const published = new Map(panels.map(p => [p.id, p]));
  const history = (timeline?.items ?? []).filter(row => validSlot(row?.item_id) && Number.isFinite(Date.parse(row.accepted_at)));
  const current = new Set(history.filter(r => !r.removed_at).map(r => r.item_id));
  const previous = new Set(history.filter(r => r.removed_at).map(r => r.item_id));
  const steps = [];
  function step(row, date, name, remove = false) {
    const order = date ? Date.parse(date) : previous.has(row.item_id) ? Infinity : -Infinity;
    steps.push({ row, date, remove, order, byline: placedBy(name) });
  }
  for (const panel of panels) if (!current.has(panel.id)) {
    const date = Number.isFinite(Date.parse(panel.addedAt)) ? panel.addedAt : null;
    step({ item_id: panel.id, title: panel.title, handle: panel.author }, date, panelName(panel));
  }
  for (const row of history) {
    const name = deskCreditName(row.handle);
    step(row, row.accepted_at, name);
    if (Number.isFinite(Date.parse(row.removed_at))) step(row, row.removed_at, name, true);
  }
  steps.sort((a, b) => a.order - b.order || a.row.item_id.localeCompare(b.row.item_id) || Date.parse(a.row.accepted_at) - Date.parse(b.row.accepted_at) || Number(a.remove) - Number(b.remove));
  return {
    steps, duration: Math.min(40000, steps.length * 250),
    frame(n) {
      if (n === steps.length) return { panels, former: [], count: panels.length };
      const active = new Map();
      for (const event of steps.slice(0, n)) {
        const { row, remove } = event;
        if (!remove) active.set(row.item_id, event);
        else if (active.get(row.item_id)?.row === row) active.delete(row.item_id);
      }
      const art = [], former = [], placements = new Map();
      for (const [id, { row, byline }] of active) {
        placements.set(id, byline);
        if (!row.removed_at && published.has(id)) art.push(published.get(id));
        else former.push(row);
      }
      return { panels: art, former, placements, count: active.size };
    }
  };
}
