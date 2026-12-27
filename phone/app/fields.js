// The task fields of the focus view, saving them, and repeats.
import { topLayer } from "../back.js";
import { localToday } from "../compose.js";
import { SNOOZE_CHOICES, dueLabel, snoozeUntil } from "../snooze.js";
import { advanceRepeats, calendarFile, dateSeconds, editTask, findTask, nextDate } from "../task-edit.js";
import { taskViews } from "../task-views.js";
import { $, els } from "./dom.js";
import { ask, toast } from "./feedback.js";
import { focusKey } from "./focus.js";
import { openLayers } from "./layers.js";
import { render } from "./list.js";
import { cap, native } from "./platform.js";
import { persist, state } from "./store.js";
import { brief, newId } from "./util.js";

export function editChip(name, run) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'chip-tag secondary';
  b.textContent = name + ' ✕'; b.setAttribute('aria-label', 'Remove ' + name); b.onclick = run; return b;
}
export function saveTaskPatch(patch, message = 'Task changed') {
  const task = findTask(state.tasks, focusKey);
  if (!task) return false;
  const before = JSON.parse(JSON.stringify(task));
  const related = state.tasks.filter((t) => t !== task && t.schedule?.id && t.schedule.id === task.schedule?.id);
  const schedules = related.map((t) => [t, JSON.parse(JSON.stringify({repeat:t.repeat, schedule:t.schedule}))]);
  try { Object.assign(task, editTask(task, patch)); } catch (e) { toast(e.message); return false; }
  if ('repeat' in patch) for (const t of related) { t.repeat = task.repeat; t.schedule = task.schedule; t.modified_at = task.modified_at; t.sync.phone_changed = task.sync.phone_changed; }
  if (!persist()) { Object.assign(task, before); for (const [t, old] of schedules) Object.assign(t, old); return false; }
  render();
  toast(`${message}: ${brief(task.text)}`, { label: 'Undo', run: () => {
    const stamp = Date.now(); Object.assign(task, before); task.modified_at = stamp / 1000; task.sync.phone_changed = stamp;
    for (const [t, old] of schedules) { Object.assign(t, old); t.modified_at = stamp / 1000; t.sync.phone_changed = stamp; }
    persist(); render();
  }});
  return true;
}
const fieldDate = (seconds) => seconds ? `${localToday(new Date(seconds*1000))}T${String(new Date(seconds*1000).getHours()).padStart(2,'0')}:${String(new Date(seconds*1000).getMinutes()).padStart(2,'0')}` : '';
export function renderTaskFields(t) {
  const set = (id, value) => { if (document.activeElement !== $(id)) $(id).value = value ?? ''; };
  $('fc-private').checked = t.private; $('fc-review').checked = t.inbox;
  set('fc-due', t.due_date ?? (t.follow_up_at ? localToday(new Date(t.follow_up_at*1000)) : ''));
  set('fc-snooze', fieldDate(t.snooze_until)); set('fc-handed', t.handed_to); set('fc-followup', fieldDate(t.follow_up_at));
  $('fc-snooze-info').textContent = t.snooze_never ? "Don't remind me" : t.snooze_until ? dueLabel(t.snooze_until, Date.now()/1000).text : 'Not snoozed';
  $('fc-people').replaceChildren(...t.persons.map((n) => editChip(n, () => saveTaskPatch({persons:t.persons.filter((v) => v !== n)}, 'Person removed'))));
  set('fc-repeat', t.repeat?.kind); set('fc-weekday', t.repeat?.weekday ?? 1); set('fc-monthday', t.repeat?.month_day ?? new Date().getDate());
  $('fc-weekday-label').hidden = t.repeat?.kind !== 'weekly'; $('fc-monthday-label').hidden = t.repeat?.kind !== 'monthly';
  $('fc-repeat-pause').hidden = !t.schedule; $('fc-repeat-pause').textContent = t.schedule?.paused ? 'Resume repeat' : 'Pause repeat';
  $('fc-repeat-info').textContent = t.schedule ? (t.schedule.paused ? 'Paused' : 'Next copy: ' + t.schedule.next_date) : 'Fixed schedule; short months use their last day.';
  $('fc-calendar-private').hidden = !t.private; $('fc-calendar-fields').hidden = t.private;
  $('fc-fields').querySelectorAll('input,select,button').forEach((el) => { el.disabled = !!t.deleted_at; });
}
let repeatQuestionOpen=false;
function tickRepeats() {
  if(repeatQuestionOpen) return;
  const before=JSON.stringify(state.tasks);
  const {copies,questions}=advanceRepeats(state.tasks,Math.floor(Date.now()/1000),newId);
  // Push through the existing collections so views keep wrapping canonical records.
  for(const t of copies) state.lines.push(taskViews({tasks:[t],laptop:{}}).lines[0]);
  if(JSON.stringify(state.tasks)!==before) {persist();render();}
  if(!questions.length || topLayer(openLayers())) return;
  const q=questions[0]; repeatQuestionOpen=true;
  ask(`${brief(q.task.text)} has ${q.count} open copies.`, 'Pause', 'Keep going', 'Pause this schedule?').then(finish);
  function finish(paused) {for(const t of state.tasks.filter((t)=>t.schedule?.id===q.id)) {t.schedule.paused=paused;t.schedule.asked=true;t.modified_at=Date.now()/1000;t.sync.phone_changed=Date.now();}repeatQuestionOpen=false;persist();render();}
}

export function initFields() {
  els.fcTagForm.addEventListener('submit', (e) => {
    e.preventDefault(); const t = findTask(state.tasks, focusKey); const tag = els.fcTag.value.trim().replace(/^#/, '');
    if (t && tag && saveTaskPatch({tags:[...t.tags, tag]}, 'Tag added')) { if (!state.mine.tags.includes(tag)) state.mine.tags.push(tag); els.fcTag.value = ''; persist(); }
  });
  els.fcNote.addEventListener('input', () => {
    const t = findTask(state.tasks, focusKey); if (!t) return;
    t.description = els.fcNote.value; t.modified_at = Date.now()/1000; t.sync.phone_changed = Date.now(); persist();
  });
  for (const [id, prop] of [['fc-private','private'],['fc-review','inbox']]) $(id).onchange = () => saveTaskPatch({[prop]:$(id).checked});
  $('fc-due').onchange = () => { if ($('fc-due').value) saveTaskPatch({due_date:$('fc-due').value}, 'Due date changed'); };
  $('fc-due-clear').onclick = () => saveTaskPatch({due_date:null}, 'Due date cleared');
  for (const [choice,label] of [...SNOOZE_CHOICES, ['never', "Don't remind me"], ['clear', 'Clear snooze']]) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'secondary'; b.textContent = label;
    b.onclick = () => saveTaskPatch({snooze_until:snoozeUntil(choice, Math.floor(Date.now()/1000)), snooze_never:choice === 'never'}, 'Snooze changed'); $('fc-snooze-choices').append(b);
  }
  for (const [id, prop] of [['fc-snooze','snooze_until'],['fc-followup','follow_up_at']]) $(id).onchange = () => {
    if (!$(id).value) return;
    try { const [day,time] = $(id).value.split('T'); saveTaskPatch({[prop]:dateSeconds(day,time), ...(prop === 'snooze_until' ? {snooze_never:false} : {due_date:day})}); } catch (e) { toast(e.message); }
  };
  $('fc-followup-clear').onclick = () => saveTaskPatch({follow_up_at:null,due_date:null}, 'Follow-up cleared');
  $('fc-handed').onchange = () => saveTaskPatch({handed_to:$('fc-handed').value.trim() || null}, 'Hand-off changed');
  $('fc-personform').onsubmit = (e) => { e.preventDefault(); const t = findTask(state.tasks,focusKey); const n = $('fc-person').value.trim();
    if (t && n && saveTaskPatch({persons:[...t.persons,n]}, 'Person added')) { if (!state.mine.persons.includes(n)) state.mine.persons.push(n); $('fc-person').value=''; persist(); }
  };
  for (const id of ['fc-repeat','fc-weekday','fc-monthday']) $(id).onchange = () => {
    const kind=$('fc-repeat').value;
    saveTaskPatch({repeat:kind ? {kind,weekday:kind === 'weekly' ? +$('fc-weekday').value : null,month_day:kind === 'monthly' ? +$('fc-monthday').value : null} : null}, 'Repeat changed');
  };
  $('fc-repeat-pause').onclick = () => {
    const t=findTask(state.tasks,focusKey); if (!t?.schedule) return;
    const paused=!t.schedule.paused; const before=JSON.parse(JSON.stringify(t.schedule));
    const rows=state.tasks.filter((v) => v.schedule?.id === t.schedule.id);
    for (const v of rows) { v.schedule={...v.schedule,paused,asked:false,next_date:paused ? v.schedule.next_date : nextDate(v.schedule.rule,localToday())}; v.modified_at=Date.now()/1000; v.sync.phone_changed=Date.now(); }
    if (persist()) { render(); toast(paused ? 'Repeat paused' : 'Repeat resumed', {label:'Undo',run:() => {for(const v of rows) {v.schedule=before; v.modified_at=Date.now()/1000;v.sync.phone_changed=Date.now();} persist();render();}}); }
  };
  $('fc-calendar').onclick = async () => {
    try {
      const t=findTask(state.tasks,focusKey); if(!t) return;
      const data=calendarFile(t,$('fc-calendar-date').value,$('fc-calendar-time').value,+$('fc-calendar-minutes').value);
      const fs=native('Filesystem'), share=native('Share');
      if(cap?.isNativePlatform?.()) {
        if(!fs || !share) throw Error('Calendar sharing is unavailable in this app build.');
        const path='calendar/task.ics';
        const file=await fs.writeFile({path,data,directory:'CACHE',encoding:'utf8',recursive:true});
        await share.share({title:'Add to calendar',files:[file.uri],dialogTitle:'Open with your calendar'});
      } else {
        const url=URL.createObjectURL(new Blob([data],{type:'text/calendar;charset=utf-8'}));
        const a=document.createElement('a');a.href=url;a.download='task.ics';a.click();setTimeout(() => URL.revokeObjectURL(url),60000);
      }
    } catch(e) { toast('Could not open calendar: ' + e.message); }
  };
  setTimeout(tickRepeats, 600); setInterval(tickRepeats,60000);
  document.addEventListener('visibilitychange',()=> {if(!document.hidden) tickRepeats();});
}
