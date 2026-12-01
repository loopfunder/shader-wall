export const project = 'shader-wall';
export const desk = action => new URL('https://loopfunder.com/api/desk?' + new URLSearchParams({ action, project }));
const inFlight = new Set(['claimed', 'submitted', 'checked', 'agreeing']);
export const validSlot = id => typeof id === 'string' && /^v0(?:0[1-9]|[12]\d|3[0-3])$/.test(id);
export const handle = value => typeof value === 'string' && /^[~@]?[a-z0-9][a-z0-9-]{0,38}$/i.test(value) ? value : '';
export const byline = value => handle(value) && value !== 'unknown' ? 'Placed by ' + value : 'Placed · builder unrecorded';

export function stateLabel(row) {
  if (!row) return '';
  if (row.kind === 'accepted') return 'Accepted · awaiting print';
  const name = handle(row.handle);
  if (row.state === 'claimed') return name ? 'Claimed by ' + name : 'Claimed';
  return 'Being checked' + (name ? ' · ' + name : '');
}

export function relativeTime(at, now = Date.now()) {
  const age = Math.max(0, now - Date.parse(at));
  if (!Number.isFinite(age)) return 'Date unrecorded';
  for (const [size, unit] of [[86400000, 'd'], [3600000, 'h'], [60000, 'm']]) {
    if (age >= size) return Math.floor(age / size) + unit + ' ago';
  }
  return 'Just now';
}

const artKey = p => JSON.stringify([p.expression, p.author, p.title, p.description]);

export class Wall {
  index = null;
  withdrawn = new Map();
  live = new Map();
  latest = new Map();
  observed = new Map();
  cursor = '';
  sequence = -1;

  activity(page) {
    if (typeof page?.cursor !== 'string' || !Array.isArray(page.live) || !Array.isArray(page.events)) {
      throw Error('Invalid activity');
    }
    this.live = new Map(page.live.filter(r => validSlot(r?.item_id) && inFlight.has(r.state)).map(r => [r.item_id, r]));
    for (const row of page.events) {
      if (!Number.isSafeInteger(row?.seq) || row.seq <= this.sequence || !validSlot(row.item_id)) continue;
      this.sequence = row.seq;
      if (['accepted', 'removed', 'released', 'rejected', 'claimed', 'submitted'].includes(row.kind)) {
        this.latest.set(row.item_id, row);
        if (row.kind === 'removed') this.observed.delete(row.item_id);
      }
    }
    // A removal followed by a replacement in the initial event window is
    // history. Only retire pixels when the last known transition is a removal.
    this.reconcileWithdrawals(this.index?.panels ?? []);
    this.cursor = page.cursor;
  }

  reconcileWithdrawals(panels) {
    for (const panel of panels) {
      const last = this.latest.get(panel.id), key = artKey(panel);
      if (last?.kind === 'removed' && !this.withdrawn.has(panel.id)) this.withdrawn.set(panel.id, key);
      if (last?.kind === 'accepted' && this.withdrawn.get(panel.id) !== key) this.withdrawn.delete(panel.id);
    }
  }

  publish(index, now = Date.now()) {
    const before = new Set(this.index?.panels.map(p => p.id));
    const after = new Set(index.panels.map(p => p.id));
    if (this.index) {
      for (const id of after) if (!before.has(id)) {
        this.observed.set(id, new Date(now).toISOString());
        if (this.latest.get(id)?.kind === 'removed') this.latest.delete(id);
      }
      for (const id of before) if (!after.has(id)) {
        this.observed.delete(id);
        // Pages may publish a withdrawal before the corresponding activity page arrives.
        if (this.latest.get(id)?.kind === 'accepted') this.latest.delete(id);
      }
    }
    for (const id of this.withdrawn.keys()) if (!after.has(id)) this.withdrawn.delete(id);
    this.reconcileWithdrawals(index.panels);
    this.index = index;
  }

  get panels() {
    return this.index?.panels.filter(p => this.latest.get(p.id)?.kind !== 'removed' && !this.withdrawn.has(p.id) && !this.live.has(p.id)) ?? [];
  }

  marker(id) {
    const last = this.latest.get(id);
    return this.live.get(id) ?? (last?.kind === 'accepted' ? last : null);
  }
}

export async function readJson(url, signal) {
  const response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal });
  if (!response.ok) throw Error('Unavailable');
  return response.json();
}

// Independent clocks keep the published wall responsive during desk outages.
export function watch(read, failed, { schedule = setTimeout, cancel = clearTimeout } = {}) {
  let controller, timer, delay;
  async function poll(owner) {
    try {
      await read(AbortSignal.any([owner.signal, AbortSignal.timeout(8000)]));
      delay = 15000;
    } catch {
      if (owner.signal.aborted) return;
      failed();
      delay = Math.min(120000, delay * 2);
    }
    if (!owner.signal.aborted) timer = schedule(() => poll(owner), delay);
  }
  return enabled => {
    if (enabled === Boolean(controller)) return;
    if (enabled) {
      delay = 15000;
      controller = new AbortController();
      void poll(controller);
    } else {
      controller.abort();
      controller = null;
      cancel(timer);
    }
  };
}
