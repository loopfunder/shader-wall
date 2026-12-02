// One count line for the wall. Contributors' work and open slots come from the desk board read;
// founding panels are the seed prints in this repository that were never desk tickets.
export const FOUNDING = ['v001', 'v002', 'v003'];

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

export function validBoard(board) {
  const c = board?.counters;
  return Boolean(c && Number.isSafeInteger(c.merged) && Number.isSafeInteger(c.open) && Array.isArray(board.items));
}

// panelIds: ids of the panels published in the repository index.
export function wallCount(panelIds, board) {
  const ok = validBoard(board);
  const tickets = ok ? new Set(board.items.map(item => item?.item_id)) : null;
  const founding = panelIds.filter(id => ok ? !tickets.has(id) : FOUNDING.includes(id)).length;
  const contributed = ok ? board.counters.merged : panelIds.length - founding;
  const built = founding + contributed;
  const head = plural(built, 'panel', 'panels') + ' built: ' + founding + ' founding, ' + contributed + ' by contributors';
  if (!ok) return { built, founding, contributed, open: null, tickets: null, line: head };
  const open = board.counters.open, total = board.items.length;
  const openByTier = {};
  for (const item of board.items) if (item?.state === 'open') {
    const tier = item.detail?.tier;
    if (typeof tier === 'string') openByTier[tier] = (openByTier[tier] ?? 0) + 1;
  }
  return { built, founding, contributed, open, tickets: total, openByTier,
    line: head + ' · ' + open + ' open of ' + plural(total, 'slot', 'slots') };
}

// The slot list heading agrees with the count line: board numbers, or none when the desk is unreachable.
export function slotCountText(count, tier) {
  if (count.open === null) return '';
  if (tier) return plural(count.openByTier[tier] ?? 0, 'open ' + tier + ' slot', 'open ' + tier + ' slots');
  return count.open + ' open of ' + plural(count.tickets, 'slot', 'slots');
}
