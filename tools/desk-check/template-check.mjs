// Local mirror of the panel workflow. The in-progress slot is omitted from the archive.
import { join } from 'node:path';
import { checkFromBase, statsSummary } from './panel.mjs';

export async function runTemplateCheck({ text, itemId, root }) {
  const result = checkFromBase({
    text, itemId, skipId: itemId, specs: join(root, 'desk', 'items'), existing: join(root, 'panels'),
  });
  return {
    stage: 'panel',
    accepted: result.ok,
    item_id: itemId,
    reason: result.errors[0],
    summary: statsSummary(itemId, result.stats),
    stats: result.stats,
  };
}
