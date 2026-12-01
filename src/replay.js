import { validSlot } from './live.js';

// A history row identifies one installation. A reused slot can have several.
export function planReplay(panels, timeline) {
  const published = new Map(panels.map(p => [p.id, p]));
  const history = (timeline?.items ?? []).filter(row => validSlot(row?.item_id) && Number.isFinite(Date.parse(row.accepted_at)));
  const current = new Set(history.filter(r => !r.removed_at).map(r => r.item_id));
  const previous = new Set(history.filter(r => r.removed_at).map(r => r.item_id));
  const steps = [];
  function step(row, date, remove = false) {
    const order = date ? Date.parse(date) : previous.has(row.item_id) ? Infinity : -Infinity;
    steps.push({ row, date, remove, order });
  }
  for (const panel of panels) if (!current.has(panel.id)) {
    step({ item_id: panel.id, title: panel.title, handle: panel.author }, null);
  }
  for (const row of history) {
    step(row, row.accepted_at);
    if (Number.isFinite(Date.parse(row.removed_at))) step(row, row.removed_at, true);
  }
  steps.sort((a, b) => a.order - b.order || a.row.item_id.localeCompare(b.row.item_id) || Date.parse(a.row.accepted_at) - Date.parse(b.row.accepted_at) || Number(a.remove) - Number(b.remove));
  return {
    steps, duration: Math.min(40000, steps.length * 250),
    frame(n) {
      if (n === steps.length) return { panels, former: [], count: panels.length };
      const active = new Map();
      for (const { row, remove } of steps.slice(0, n)) {
        if (!remove) active.set(row.item_id, row);
        else if (active.get(row.item_id) === row) active.delete(row.item_id);
      }
      const art = [], former = [];
      for (const [id, row] of active) {
        if (!row.removed_at && published.has(id)) art.push(published.get(id));
        else former.push(row);
      }
      return { panels: art, former, count: active.size };
    }
  };
}
