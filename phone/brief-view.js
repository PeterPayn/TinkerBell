// PF9: self-contained card surface. The host owns storage, feedback and the modal stack.
import { BriefDeck, briefEntries, taskKey, taskDue, promptDue, promptAnswer } from './brief.js';
import { taskName } from './compose.js';
import { SNOOZE_CHOICES, snoozeUntil, dueLabel, fromInputDate } from './snooze.js';

export function createBriefView({ state, persist, refresh, toast, buzz, idle }) {
  const mount = (html) => {
    const template = document.createElement('template');
    template.innerHTML = html;
    const el = template.content.firstElementChild;
    document.getElementById('focus').before(el);
    return el;
  };
  const prompt = mount(`<div id="brief-prompt" class="overlay" role="dialog" aria-modal="true" aria-labelledby="brief-prompt-title" hidden>
    <div class="card"><h2 id="brief-prompt-title">Brief now?</h2><p id="brief-prompt-count"></p>
      <button type="button" data-prompt="now">Yes now</button><button type="button" class="secondary" data-prompt="skip">Not today</button>
      <button type="button" class="secondary" data-prompt="later">In 1 hour</button></div></div>`);
  const page = mount(`<div id="brief-deck" class="overlay full" role="dialog" aria-modal="true" aria-label="Morning brief" hidden>
    <div class="card page brief-page">
      <div class="page-head"><button type="button" id="brief-close" class="secondary">← Back</button><h2 class="page-title">Brief</h2><span class="page-extra" id="brief-count" role="status" aria-live="polite"></span></div>
      <div class="brief-stage"><div class="brief-edge brief-left" aria-hidden="true"></div><div class="brief-edge brief-right" aria-hidden="true"></div>
        <article class="brief-card" id="brief-card" aria-label="Brief task" tabindex="-1"></article></div>
      <nav class="brief-navigation" aria-label="Brief cards"><button type="button" id="brief-prev" class="secondary">← Previous</button><span>Swipe right for next</span><button type="button" id="brief-next" class="secondary">Next →</button></nav>
    </div></div>`);
  // Undo can reopen the deck over an editor or another full page. Its DOM
  // position and Back priority must agree, so the reopened deck remains live.
  document.body.append(page);
  const $ = (id) => page.querySelector('#' + id);
  const card = $('brief-card');
  const now = () => Math.floor(Date.now() / 1000);
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let deck = null, busy = false, drag = null, spring = 0, pos = 0, velocity = 0, confettiTimer;
  const task = () => state().tasks.find((t) => taskKey(t) === deck?.key);
  const button = (label, run, cls = 'secondary') => {
    const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label;
    b.addEventListener('click', run); return b;
  };
  const text = (tag, value, cls) => {
    const el = document.createElement(tag); el.textContent = value; if (cls) el.className = cls; return el;
  };
  async function motion(frames) {
    const keyframes = reduced() ? frames.map((f) => ({ opacity: f.opacity })) : frames;
    await card.animate(keyframes, { duration: reduced() ? 130 : 330, easing: 'cubic-bezier(.2,.8,.2,1)' }).finished.catch(() => {});
  }
  function stopDrag() {
    cancelAnimationFrame(spring); spring = 0; drag = null; pos = 0; velocity = 0;
    card.style.transform = ''; card.classList.remove('dragging');
  }
  function celebrate() {
    if (!state().settings.celebrate || reduced() || page.querySelector('.brief-confetti')) return;
    const particles = document.createElement('div'); particles.className = 'brief-confetti'; particles.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 32; i++) {
      const p = document.createElement('i'); p.style.left = `${Math.random() * 100}%`;
      p.style.background = ['var(--gold)', 'var(--ok)', 'var(--vermilion)'][i % 3];
      p.animate([{ transform: 'translateY(-20px) rotate(0deg)', opacity: 1 }, { transform: `translateY(95dvh) rotate(${180 + Math.random() * 360}deg)`, opacity: 0 }], { duration: 1300 + Math.random() * 800, delay: Math.random() * 200 });
      particles.append(p);
    }
    page.append(particles); confettiTimer = setTimeout(() => particles.remove(), 2400);
  }
  function render() {
    stopDrag();
    const t = task();
    const heldFocus = card.contains(document.activeElement);
    card.replaceChildren(); card.className = 'brief-card';
    card.removeAttribute('data-key');
    card.setAttribute('aria-labelledby', 'brief-title');
    $('brief-prev').disabled = !deck?.canBack;
    $('brief-next').disabled = !deck?.key;
    page.querySelector('.brief-left').hidden = !deck?.key;
    page.querySelector('.brief-right').hidden = !deck?.canBack;
    if (!t) {
      $('brief-count').textContent = '';
      const n = deck?.skipped.length ?? 0;
      const heading = text('h2', n ? `${n} skipped` : 'All clear', 'brief-summary'); heading.id = 'brief-title';
      card.append(heading,
        text('p', n ? 'Go through them again? Swiping past a task leaves it in today’s brief.' : 'Your brief is clear. Enjoy the breathing room.'));
      if (n) card.append(button('Go through skipped tasks', () => { deck.retry(); render(); void motion([{ transform: 'translateX(-105%)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }]); buzz(10); }, ''));
      card.append(button('Close brief', close));
      if (!n) celebrate();
      if (heldFocus) card.focus({ preventScroll: true });
      return;
    }
    const count = deck.order.filter((key) => !deck.removed.has(key));
    $('brief-count').textContent = `${count.indexOf(deck.key) + 1} of ${count.length}`;
    card.dataset.key = deck.key;
    const top = document.createElement('div'); top.className = 'brief-card-top';
    top.append(text('span', deck.handled.has(deck.key) ? 'Reviewed' : t.origin === 'phone' ? 'Made on this phone' : 'From the PC', 'hint'), button('✓ Done', () => answer('done'), 'brief-done secondary'));
    const info = document.createElement('div'); info.className = 'brief-content';
    const title = text('h2', t.text || t.raw_text); title.id = 'brief-title';
    if (t.important) { const bang = text('span', '! ', 'imp on'); bang.setAttribute('aria-label', 'Important'); title.prepend(bang); }
    const chips = document.createElement('div'); chips.className = 'brief-chips';
    for (const [prefix, values] of [['#', t.tags], ['+', t.persons]]) {
      for (const value of values) {
        const name = typeof value === 'string' ? value : value.name ?? value.id ?? '';
        chips.append(text('span', prefix + name, 'chip-tag'));
      }
    }
    const due = taskDue(t), snooze = t.snooze_until;
    info.append(title, chips, text('p', [t.status === 'waiting' ? 'Waiting' : '', due ? `Due ${dueLabel(due, now()).text}` : '', snooze ? `Snoozed ${dueLabel(snooze, now()).text}` : '', t.snooze_never ? 'Don’t remind' : ''].filter(Boolean).join(' · '), 'brief-meta'));
    if (t.description) info.append(text('p', t.description, 'brief-description'));
    const files = (t.attachments ?? []).filter((a) => !a.deleted_at).length;
    if (files) info.append(text('p', `📎 ${files} attachment${files === 1 ? '' : 's'}`, 'hint'));
    const answers = document.createElement('div'); answers.className = 'brief-answers';
    for (const [choice, label] of SNOOZE_CHOICES) answers.append(button(label, () => answer(choice)));
    const picker = document.createElement('div'); picker.className = 'brief-picker'; picker.hidden = true;
    const label = text('label', 'Snooze until'); label.htmlFor = 'brief-date';
    const date = document.createElement('input'); date.id = 'brief-date'; date.type = 'date'; date.setAttribute('aria-label', 'Brief snooze date');
    picker.append(label, date, button('Apply date', () => { const secs = fromInputDate(date.value); if (secs !== null) void answer('date', secs); }), button('Cancel', () => { picker.hidden = true; }));
    answers.append(button('Pick a date', () => { picker.hidden = false; date.focus(); }), button('Keep', () => answer('keep'), ''));
    card.append(top, info, answers, picker, button('Delete', () => answer('delete'), 'brief-delete secondary danger'));
    if (heldFocus) card.focus({ preventScroll: true });
  }
  async function travel(direction) {
    if (busy || !deck || (direction < 0 ? !deck.canBack : !deck.key)) return;
    busy = true; stopDrag();
    await motion([{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${direction > 0 ? 105 : -105}%)`, opacity: 0 }]);
    if (page.hidden) { busy = false; return; }
    deck.move(direction); render(); buzz(10);
    await motion([{ transform: `translateX(${direction > 0 ? -105 : 105}%)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }]);
    busy = false;
  }
  async function answer(choice, until = null) {
    const t = task();
    if (busy || !t) return;
    const s = state(), key = deck.key, session = deck.snapshot();
    const fields = ['inbox', 'modified_at', ...(choice === 'done' ? ['status', 'closed_at'] : choice === 'delete' ? ['status', 'deleted_at'] : choice === 'keep' ? [] : ['snooze_until', 'snooze_never', 'timing_at'])];
    const beforePhoneChange = t.sync.phone_changed;
    const before = Object.fromEntries(fields.map((f) => [f, structuredClone(t[f])]));
    const seen = s.briefSeen?.[key];
    const stamp = now();
    if (choice === 'done' || choice === 'delete') {
      t.status = 'done'; if (choice === 'done') t.closed_at = stamp; else t.deleted_at = stamp;
    } else if (choice !== 'keep') {
      t.snooze_until = until ?? snoozeUntil(choice, stamp); t.snooze_never = false; t.timing_at = stamp;
    }
    const changed = choice !== 'keep' || t.inbox;
    t.inbox = false;
    if (changed) { t.modified_at = stamp; t.sync.phone_changed = Date.now(); }
    (s.briefSeen ??= {})[key] = stamp;
    if (!persist()) { Object.assign(t, before); t.sync.phone_changed = beforePhoneChange; if (seen === undefined) delete s.briefSeen[key]; else s.briefSeen[key] = seen; return; }
    busy = true; stopDrag();
    const closed = choice === 'done' || choice === 'delete';
    card.classList.add(choice === 'done' ? 'finishing' : choice === 'delete' ? 'deleting' : 'reviewing');
    const exit = choice === 'done' ? 'translateY(-110%)' : choice === 'delete' ? 'translateY(110%)' : 'translateX(110%)';
    buzz(closed ? 24 : 10);
    await motion([{ transform: 'translate(0)', opacity: 1 }, { transform: exit, opacity: 0 }]);
    deck.answer(closed); refresh();
    if (!page.hidden) { render(); await motion([{ transform: 'translateX(-105%)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }]); }
    busy = false;
    toast(`${choice === 'done' ? 'Done' : choice === 'delete' ? 'Deleted' : choice === 'keep' ? 'Reviewed' : 'Snoozed'}: ${taskName(t.text)}`, { label: 'Undo', run: () => {
      const current = state().tasks.find((item) => taskKey(item) === key); if (!current) return;
      const after = Object.fromEntries(fields.map((f) => [f, structuredClone(current[f])]));
      const afterSeen = state().briefSeen?.[key], afterPhoneChange = current.sync.phone_changed;
      Object.assign(current, structuredClone(before));
      if (changed) { current.modified_at = now(); current.sync.phone_changed = Date.now(); }
      if (seen === undefined) delete state().briefSeen[key]; else state().briefSeen[key] = seen;
      if (!persist()) { Object.assign(current, after); current.sync.phone_changed = afterPhoneChange; if (afterSeen === undefined) delete state().briefSeen[key]; else state().briefSeen[key] = afterSeen; return; }
      deck.restore(session); page.hidden = false; refresh(); render(); buzz(10);
      void motion([{ transform: choice === 'done' ? 'translateY(-110%)' : choice === 'delete' ? 'translateY(110%)' : 'translateX(110%)', opacity: 0 }, { transform: 'translate(0)', opacity: 1 }]);
    } });
  }
  function close() {
    page.hidden = true; stopDrag(); clearTimeout(confettiTimer); page.querySelector('.brief-confetti')?.remove();
  }
  function open() {
    if (busy) return;
    const before = state().briefPrompt;
    state().briefPrompt = promptAnswer('now', now());
    if (!persist()) { state().briefPrompt = before; return; }
    prompt.hidden = true;
    deck = new BriefDeck(briefEntries(state().tasks, state().briefSeen, now()).map(taskKey));
    render(); page.hidden = false; buzz(10);
    void motion([{ transform: 'translateX(-105%)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }]);
  }
  function dismiss(answer = 'later') {
    const before = state().briefPrompt;
    state().briefPrompt = promptAnswer(answer, now());
    if (!persist()) { state().briefPrompt = before; return; }
    prompt.hidden = true;
  }
  function maybePrompt() {
    if (document.visibilityState === 'hidden' || !idle() || !page.hidden || !prompt.hidden) return;
    const entries = briefEntries(state().tasks, state().briefSeen, now());
    if (!promptDue(state().briefPrompt, now(), entries.length)) return;
    prompt.querySelector('#brief-prompt-count').textContent = `${entries.length} task${entries.length === 1 ? '' : 's'} waiting for you.`;
    prompt.hidden = false;
  }
  prompt.querySelectorAll('[data-prompt]').forEach((b) => b.addEventListener('click', () => b.dataset.prompt === 'now' ? open() : dismiss(b.dataset.prompt)));
  $('brief-close').addEventListener('click', close);
  $('brief-prev').addEventListener('click', () => travel(-1));
  $('brief-next').addEventListener('click', () => travel(1));
  // Native vertical scrolling stays available. A sideways drag locks only after a clear horizontal intent.
  const springStep = () => {
    if (!drag) return;
    velocity = (velocity + (drag.target - pos) * .28) * .65; pos += velocity;
    if (!reduced()) card.style.transform = `translateX(${pos}px) rotate(${pos / 90}deg)`;
    spring = requestAnimationFrame(springStep);
  };
  card.addEventListener('pointerdown', (e) => {
    if (busy || !deck?.order.length || e.button !== 0 || e.target.closest('button,input,label,a')) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, target: 0, locked: false };
  });
  card.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.locked && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) { stopDrag(); return; }
    if (!drag.locked && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
      drag.locked = true; card.setPointerCapture(e.pointerId); card.classList.add('dragging'); spring = requestAnimationFrame(springStep);
    }
    if (!drag.locked) return;
    drag.dx = dx;
    const edge = (dx < 0 && !deck.canBack) || (dx > 0 && !deck.key);
    drag.target = edge ? dx * .18 : dx;
  });
  const release = (e, cancelled = false) => {
    if (!drag || drag.id !== e.pointerId) return;
    const { dx, locked } = drag; const x = pos;
    if (card.hasPointerCapture(e.pointerId)) card.releasePointerCapture(e.pointerId);
    stopDrag();
    if (!cancelled && locked && Math.abs(dx) > Math.min(90, card.clientWidth * .25) && !(dx < 0 && !deck.canBack) && !(dx > 0 && !deck.key)) void travel(dx > 0 ? 1 : -1);
    else if (locked) void motion([{ transform: `translateX(${x}px) rotate(${x / 90}deg)`, opacity: 1 }, { transform: 'translateX(0)', opacity: 1 }]);
  };
  card.addEventListener('pointerup', (e) => release(e));
  card.addEventListener('pointercancel', (e) => release(e, true));
  return { page, prompt, open, close, dismiss, maybePrompt };
}
