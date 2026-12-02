import { deskCreditName, panelName, placedBy } from './credits.js';
import { validSlot } from './live.js';

// Public history leaves removals out: a removed installation never appears in the replay, and
// a refill of the same slot arrives as an ordinary placement.
export function publicHistory(timeline) {
  return (timeline?.items ?? []).filter(row => validSlot(row?.item_id) && Number.isFinite(Date.parse(row.accepted_at))
    && !row.removed_at);
}

export function planReplay(panels, timeline) {
  const published = new Map(panels.map(p => [p.id, p]));
  const history = publicHistory(timeline);
  const current = new Set(history.map(r => r.item_id));
  const steps = [];
  function step(row, date, name) {
    steps.push({ row, date, order: date ? Date.parse(date) : -Infinity, byline: placedBy(name) });
  }
  for (const panel of panels) if (!current.has(panel.id)) {
    const date = Number.isFinite(Date.parse(panel.addedAt)) ? panel.addedAt : null;
    step({ item_id: panel.id, title: panel.title, handle: panel.author }, date, panelName(panel));
  }
  for (const row of history) step(row, row.accepted_at, deskCreditName(row.handle));
  steps.sort((a, b) => a.order - b.order || a.row.item_id.localeCompare(b.row.item_id) || Date.parse(a.row.accepted_at) - Date.parse(b.row.accepted_at));
  return {
    steps, duration: Math.min(40000, steps.length * 250),
    frame(n) {
      if (n === steps.length) return { panels, count: panels.length };
      const active = new Map();
      for (const event of steps.slice(0, n)) active.set(event.row.item_id, event);
      const art = [], placements = new Map();
      for (const [id, { byline }] of active) if (published.has(id)) {
        placements.set(id, byline);
        art.push(published.get(id));
      }
      return { panels: art, placements, count: art.length };
    }
  };
}
