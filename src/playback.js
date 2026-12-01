import { byline, desk, project, readJson } from './live.js';
import { planReplay } from './replay.js';

const $ = id => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

export function playback({ snapshot, draw, changeMode, reduced }) {
  const slider = $('scrubber'), play = $('play'), speed = $('speed');
  let active = false, historyRead, plan, position, timer, generation = 0;

  function pause() {
    clearTimeout(timer);
    timer = null;
    play.textContent = plan && position === plan.steps.length ? 'Play again' : 'Play';
  }

  function seek(n, animate = false) {
    position = n;
    slider.value = n;
    const frame = plan.frame(n), event = plan.steps[n - 1];
    $('replay-date').textContent = event?.date ? dateFormat.format(new Date(event.date)) + ' UTC' : n ? 'Date unrecorded' : 'Before the first print';
    $('replay-count').textContent = frame.count + (frame.count === 1 ? ' print' : ' prints');
    $('replay-event').textContent = event ? [event.row.item_id.toUpperCase(), event.remove ? 'Removed' : byline(event.row.handle)].join(' · ') : '';
    slider.setAttribute('aria-valuetext', [$('replay-date'), $('replay-count'), $('replay-event')].map(el => el.textContent).filter(Boolean).join(', '));
    draw(frame, n === plan.steps.length, animate && !event?.remove ? event?.row.item_id : null);
  }

  function advance() {
    play.textContent = 'Pause';
    timer = setTimeout(() => {
      seek(position + 1, true);
      if (position === plan.steps.length) pause();
      else advance();
    }, plan.duration / plan.steps.length / Number(speed.value));
  }

  async function mode(enabled, focus = false) {
    if (active === enabled) return;
    const turn = ++generation;
    active = enabled;
    pause();
    plan = null;
    $('replay-panel').hidden = !enabled;
    $('happening').hidden = enabled;
    $('replay-link').hidden = enabled;
    changeMode(enabled);
    if (focus) $(enabled ? 'back-live' : 'replay-link').focus({ preventScroll: true });
    if (!enabled) return;
    play.disabled = slider.disabled = true;
    $('replay-date').textContent = 'Opening history…';
    $('replay-count').textContent = $('replay-event').textContent = '';
    draw({ panels: [], former: [], count: 0 }, false);
    historyRead ??= readJson(desk('timeline'), AbortSignal.timeout(6000))
      .then(data => data.project === project && Array.isArray(data.items) ? data : null).catch(() => null);
    const timeline = await historyRead;
    if (turn !== generation) return;
    plan = planReplay(snapshot(), timeline);
    $('history-note').textContent = !timeline ? 'Published order · history unavailable' : timeline.truncated ? 'Partial history' : '';
    slider.max = plan.steps.length;
    play.disabled = slider.disabled = !plan.steps.length;
    seek(0);
    pause();
    if (plan.steps.length && !reduced.matches && !document.hidden) advance();
  }

  function navigate(enabled) {
    const url = new URL(location.href);
    if (enabled) url.searchParams.set('replay', '1');
    else url.searchParams.delete('replay');
    history.replaceState(history.state, '', url);
    void mode(enabled, true);
  }
  $('replay-link').onclick = e => {
    if (e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return;
    e.preventDefault(); navigate(true);
  };
  $('back-live').onclick = () => navigate(false);
  slider.oninput = () => { seek(slider.valueAsNumber); pause(); };
  play.onclick = () => {
    if (timer != null) pause();
    else {
      if (position === plan.steps.length) seek(0);
      advance();
    }
  };
  speed.onchange = () => { if (timer != null) { pause(); advance(); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  reduced.addEventListener('change', () => { if (reduced.matches) pause(); });
  return { mode, get active() { return active; } };
}
