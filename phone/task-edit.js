// Structured task edits, recurrence and calendar files. No DOM or transport.
import { localToday, isTopic } from './compose.js';
import { parseCapture } from './tasks.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
export const taskKey = (t) => `${t.origin === 'phone' ? 'own' : 'laptop'}:${t.id}`;
export const findTask = (tasks, key) => tasks.find((t) => taskKey(t) === key);
export function dateSeconds(day, time = '23:59') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) throw Error('Pick a valid date and time.');
  const d = new Date(`${day}T${time}:00`);
  if (!Number.isFinite(d.getTime()) || localToday(d) !== day || d.getHours() !== +time.slice(0, 2) || d.getMinutes() !== +time.slice(3)) throw Error('Pick a valid date and time.');
  return Math.floor(d.getTime() / 1000);
}
export function nextDate(rule, day) {
  const d = new Date(`${day}T12:00:00`);
  const add = (n) => d.setDate(d.getDate() + n);
  if (rule.kind === 'monthly') {
    const wanted = rule.month_day ?? 1;
    const at = (offset) => new Date(d.getFullYear(), d.getMonth() + offset, Math.min(wanted, new Date(d.getFullYear(), d.getMonth() + offset + 1, 0).getDate()), 12);
    return localToday(at(0) > d ? at(0) : at(1));
  }
  add(1);
  if (rule.kind === 'weekdays') while ([0, 6].includes(d.getDay())) add(1);
  if (rule.kind === 'weekly') while (d.getDay() !== (rule.weekday ?? 1)) add(1);
  return localToday(d);
}
export function refreshRaw(t) {
  if (t.origin === 'pc') { t.raw_text = t.text; return; }
  // Old QR readers still get metadata that their format can represent.
  const people = t.persons.map((p) => `+${/\s/.test(p) ? JSON.stringify(p) : p}`);
  const repeat = t.repeat?.kind === 'weekly' ? ['sun','mon','tue','wed','thu','fri','sat'][t.repeat.weekday ?? 1]
    : ({daily:'day', weekdays:'weekdays', monthly:'month'})[t.repeat?.kind];
  t.raw_text = [t.text, ...t.tags.map((n) => '#' + n), ...people,
    t.important && '#important', t.private && '#private', t.inbox && '#inbox',
    t.due_date && '#due:' + t.due_date, repeat && '#every:' + repeat].filter(Boolean).join(' ');
}
export function editTask(task, patch, now = Math.floor(Date.now() / 1000), today = localToday()) {
  const t = clone(task);
  const allowed = ['text','description','status','important','private','inbox','due_date','follow_up_at','snooze_until','snooze_never','tags','persons','handed_to','repeat'];
  for (const k of Object.keys(patch)) if (!allowed.includes(k)) throw Error('Unknown task field.');
  Object.assign(t, clone(patch));
  if (typeof t.text !== 'string' || !t.text.trim()) throw Error('A task needs a title.');
  if (!['open','waiting','done'].includes(t.status)) throw Error('Choose a task status.');
  if (!Array.isArray(t.tags) || t.tags.some((n) => !isTopic(n))) throw Error('Use tag names without spaces, # or colons.');
  if (!Array.isArray(t.persons) || t.persons.some((n) => typeof n !== 'string' || !n.trim() || /[\r\n]/.test(n))) throw Error('Enter a person name.');
  for (const k of ['tags','persons']) t[k] = t[k].filter((n, i, a) => a.findIndex((v) => v.toLowerCase() === n.toLowerCase()) === i);
  if (t.due_date) dateSeconds(t.due_date);
  if ('due_date' in patch && !('follow_up_at' in patch)) t.follow_up_at = t.due_date ? dateSeconds(t.due_date) : null;
  if (t.handed_to && 'handed_to' in patch) t.status = 'waiting';
  if ('snooze_until' in patch || 'snooze_never' in patch || 'follow_up_at' in patch || 'due_date' in patch) { t.timing_at = now; t.inbox = false; }
  if (t.snooze_never) t.snooze_until = null;
  if ('repeat' in patch) {
    if (t.repeat && (!['daily','weekdays','weekly','monthly'].includes(t.repeat.kind)
      || (t.repeat.kind === 'weekly' && !(Number.isInteger(t.repeat.weekday) && t.repeat.weekday >= 0 && t.repeat.weekday <= 6))
      || (t.repeat.kind === 'monthly' && !(Number.isInteger(t.repeat.month_day) && t.repeat.month_day >= 1 && t.repeat.month_day <= 31)))) throw Error('Choose a valid repeat rule.');
    t.schedule = t.repeat ? { ...t.schedule, id: t.schedule?.id ?? `phone:${t.id}`, rule: t.repeat, next_date: nextDate(t.repeat, today), paused: false, asked: false } : null;
  }
  if ('status' in patch) t.deleted_at = null;
  if (t.status !== task.status) t.closed_at = t.status === 'done' ? now : null;
  t.legacy.waiting = t.status === 'waiting';
  t.legacy.laptop_status = t.status;
  t.modified_at = now;
  t.sync.phone_changed = now * 1000;
  refreshRaw(t);
  return t;
}
export function titlePatch(raw, today = localToday(), task = {}) {
  const parsed = parseCapture(raw, today);
  const patch = { text: parsed.text };
  if (parsed.tags.length) patch.tags = [...(task.tags ?? []), ...parsed.tags];
  if (parsed.persons.length) patch.persons = [...(task.persons ?? []), ...parsed.persons];
  for (const flag of ['important','private','inbox']) if (parsed[flag]) patch[flag] = true;
  if (parsed.due_date) patch.due_date = parsed.due_date;
  if (parsed.repeat) patch.repeat = parsed.repeat;
  return patch;
}
// Only locally owned schedules generate copies. Imported PC schedules remain PC-owned.
export function advanceRepeats(tasks, now, newId) {
  const today = localToday(new Date(now * 1000));
  const copies = [], questions = [], groups = new Map();
  for (const t of tasks) {
    if (!t.repeat) continue;
    if (!t.schedule && t.origin === 'phone') t.schedule = { id: `phone:${t.id}`, rule: t.repeat, next_date: nextDate(t.repeat, localToday(new Date(t.created_at * 1000))), paused: false, asked: false };
    if (t.schedule && String(t.schedule.id).startsWith('phone:')) groups.set(t.schedule.id, [...(groups.get(t.schedule.id) ?? []), t]);
  }
  for (const [id, rows] of groups) {
    const s = rows[0].schedule;
    const open = rows.filter((t) => !t.deleted_at && t.status !== 'done');
    if (open.length < 2) s.asked = false;
    if (!s.paused && s.next_date <= today) {
      const template = [...rows].sort((a,b) => b.modified_at - a.modified_at)[0];
      const copy = editTask(template, { status: 'open', due_date: today }, now, today);
      copy.id = newId(); copy.uid = crypto.randomUUID(); copy.origin = 'phone'; copy.db_id = null;
      copy.created_at = now; copy.closed_at = null; copy.deleted_at = null; copy.archived_at = null;
      copy.sync = { base: null, phone_changed: now * 1000, pc_modified: 0 };
      // Attachment content stays with its original task until AT2 supports copying it.
      copy.attachments = []; copy.schedule = s;
      copies.push(copy); rows.push(copy); open.push(copy);
      s.next_date = nextDate(s.rule, today); // one copy after a long break, never a backlog
    }
    if (!s.paused && !s.asked && open.length >= 2) questions.push({ id, task: open.at(-1), count: open.length });
    for (const t of rows) t.schedule = clone(s);
  }
  return { copies, questions };
}
export function calendarFile(task, day, time, minutes = 30, now = new Date()) {
  if (task.private) throw Error('Private tasks cannot be sent to a calendar.');
  if (!(Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440)) throw Error('Choose a duration between 1 and 1440 minutes.');
  const start = dateSeconds(day, time);
  const stamp = (d) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const esc = (s) => String(s ?? '').replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
  const rows = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//TinkerBell//Pocket//EN','BEGIN:VEVENT',
    `UID:${esc(task.uid ?? task.id)}@tinkerbell.local`, `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(new Date(start * 1000))}`, `DTEND:${stamp(new Date((start + minutes * 60) * 1000))}`,
    `SUMMARY:${esc(task.text)}`, `DESCRIPTION:${esc(task.description)}`, 'END:VEVENT','END:VCALENDAR'];
  // RFC 5545 folds at 75 UTF-8 bytes, including the continuation space.
  return rows.map((line) => { let out = '', count = 0; for (const ch of line) { const size = new TextEncoder().encode(ch).length; if (count + size > 75) { out += '\r\n '; count = 1; } out += ch; count += size; } return out; }).join('\r\n') + '\r\n';
}
