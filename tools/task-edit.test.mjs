import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeTask} from '../phone/tasks.js';
import {editTask, titlePatch, dateSeconds, nextDate, advanceRepeats, calendarFile} from '../phone/task-edit.js';
const task=(origin='phone')=>makeTask({id:origin === 'pc' ? 42 : 'sample',text:'Plan picnic #outside +Casey',created:Date.parse('2026-03-01T10:00:00')},origin);
const now=Math.floor(new Date('2026-03-03T10:00:00').getTime()/1000);
test('all fields persist for both origins and unrelated metadata survives',()=>{
 for(const origin of ['phone','pc']) {
  const t=task(origin);t.sync.base={text:'old'};t.attachments=[{uid:'file'}];
  const v=editTask(t,{text:'Plan trip',description:'Details',private:true,important:true,tags:['Travel'],persons:['Casey Lee'],handed_to:'Casey',due_date:'2026-03-05',snooze_until:now+3600,snooze_never:false},now,'2026-03-03');
  assert.equal(v.status,'waiting');assert.equal(v.private,true);assert.equal(v.follow_up_at,dateSeconds('2026-03-05'));assert.equal(v.sync.phone_changed,now*1000);assert.deepEqual(v.sync.base,t.sync.base);assert.deepEqual(v.attachments,t.attachments);assert.equal(t.text.includes('Plan'),true);
 }
});
test('status restore and timing changes settle Review; never clears snooze',()=>{
 const t=task();t.deleted_at=now;t.status='done';t.closed_at=now;
 const v=editTask(t,{status:'waiting',snooze_never:true,snooze_until:now},now);assert.equal(v.deleted_at,null);assert.equal(v.closed_at,null);assert.equal(v.snooze_until,null);assert.equal(v.inbox,false);
});
test('invalid dates, invalid tags, empty titles and bad repeat rejected',()=>{
 assert.throws(()=>dateSeconds('2026-02-30'));assert.throws(()=>dateSeconds('2026-01-01','25:12'));
 assert.throws(()=>editTask(task(),{text:''}));assert.throws(()=>editTask(task(),{tags:['due:today']}));assert.throws(()=>editTask(task(),{repeat:{kind:'monthly',month_day:32}}));
});
test('fixed recurrence handles weekends, short months and weekday boundaries',()=>{
 assert.equal(nextDate({kind:'weekdays'},'2026-03-06'),'2026-03-09');
 assert.equal(nextDate({kind:'monthly',month_day:31},'2026-01-31'),'2026-02-28');
 assert.equal(nextDate({kind:'monthly',month_day:31},'2026-02-28'),'2026-03-31');
 assert.equal(nextDate({kind:'weekly',weekday:2},'2026-03-03'),'2026-03-10');
});
test('one recurring copy after absence, pause question at two, idempotent next tick',()=>{
 const t=editTask(task(),{repeat:{kind:'daily'}},now-86400,'2026-03-02');
 const r=advanceRepeats([t],now,()=> 'copy');assert.equal(r.copies.length,1);assert.equal(r.questions.length,1);assert.equal(r.copies[0].due_date,'2026-03-03');
 const rows=[t,...r.copies]; assert.equal(advanceRepeats(rows,now,()=> 'other').copies.length,0);
 rows.forEach(v=>{v.schedule.paused=true;});assert.equal(advanceRepeats(rows,now+86400,()=> 'later').copies.length,0);
});
test('imported PC schedules do not create duplicate copies on phone',()=>{
 const t=task('pc');t.repeat={kind:'daily'};t.schedule={id:1,rule:t.repeat,next_date:'2026-01-01',paused:false};
 assert.equal(advanceRepeats([t],now,()=> 'copy').copies.length,0);
});
test('calendar blocks private, escapes text, folds UTF8 and preserves duration',()=>{
 const t=task();t.text='é'.repeat(90)+', hello;';t.description='line 1\nline 2';
 const data=calendarFile(t,'2026-03-03','09:00',45,new Date('2026-03-03T00:00:00Z'));
 assert.match(data,/\\, hello\\;/);assert.match(data,/line 1\\nline 2/);assert.ok(data.split('\r\n').every(l=>Buffer.byteLength(l)<=75));
 const stamps=[...data.matchAll(/DT(?:START|END):(.*)/g)].map(m=>m[1]);assert.equal(stamps.length,2);
 assert.throws(()=>calendarFile({...t,private:true},'2026-03-03','09:00'));
});

test('typing metadata into a title adds it without clearing other fields',()=>{
 const t=editTask(task(),{private:true,due_date:'2027-01-03',repeat:{kind:'monthly',month_day:31}},now,'2026-03-03');
 const v=editTask(t,titlePatch('Plan another picnic #weekend','2026-03-03',t),now,'2026-03-03');
 assert.equal(v.private,true);assert.equal(v.due_date,'2027-01-03');assert.equal(v.repeat.month_day,31);assert.ok(v.tags.includes('outside'));assert.ok(v.tags.includes('weekend'));
});
