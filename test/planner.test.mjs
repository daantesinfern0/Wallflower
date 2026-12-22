import test from 'node:test';
import assert from 'node:assert/strict';
import { openings, lanes, weekResize, weekMove, weekSlots, paintPlanner, typeHue, completed } from '../ui/planner.js';
import { defaults } from '../ui/schedule.js';

const day='2026-12-22';
const prefs={...defaults,buffer:10,to:'17:00'};
const slot=(start,end)=>({start,end});

test('bottom edge snaps the end, holds start and stays within the same day',()=>{
  const s=slot('13:00','13:50');
  assert.deepEqual(weekResize(s,24),slot('13:00','14:15'));
  assert.deepEqual(weekResize(s,-22),slot('13:00','13:30'));
  assert.deepEqual(weekResize(s,-22,true),slot('13:00','13:28'));
  assert.deepEqual(weekResize(s,-80),slot('13:00','13:01'));
  assert.deepEqual(weekResize(slot('23:30','23:45'),60),slot('23:30','23:59'));
});

test('week moves track grab offset, precision, non-round starts and day boundaries',()=>{
  const session=slot('10:02','11:19');
  assert.deepEqual(weekMove(session,632,30),session);
  assert.deepEqual(weekMove(session,650,30),slot('10:20','11:37'));
  assert.deepEqual(weekMove(session,651,30,true),slot('10:21','11:38'));
  assert.deepEqual(weekMove(session,555,null),slot('09:15','10:32'));
  assert.deepEqual(weekMove(session,4,30),slot('00:00','01:17'));
  assert.deepEqual(weekMove(session,1438,10),slot('22:42','23:59'));
});

test('daily openings respect buffers, duration, working hours and blocked dates',()=>{
  const sessions=[slot('14:00','16:00'),slot('09:00','09:50'),slot('11:00','12:00')];
  assert.deepEqual(openings(day,sessions,prefs),[
    slot('10:00','10:50'),slot('12:10','13:50'),slot('16:10','17:00')
  ]);
  assert.deepEqual(openings(day,[],{...prefs,blocked:'2026-12-21\n'+day}),[]);
  assert.deepEqual(openings(day,[{...sessions[0],cancelled:true}],prefs),[slot('09:00','17:00')]);
});

test('weekly quick booking splits long openings into buffered session times',()=>{
  assert.deepEqual(weekSlots(day,[slot('12:00','17:00')],{...prefs,duration:50}),[
    slot('09:00','09:50'),slot('10:00','10:50'),slot('11:00','11:50')
  ]);
});

test('overlaps, nested appointments and overtime never create false openings',()=>{
  const events=[slot('08:15','10:20'),slot('09:00','09:50'),slot('10:00','12:00'),slot('13:00','19:15')];
  assert.deepEqual(openings(day,events,prefs),[]);
});

test('week includes midnight to 23:59 even when working hours are shorter',()=>{
  const grid={dataset:{},style:{setProperty(){}},querySelectorAll:()=>[]};
  paintPlanner(grid,{},[{day,sessions:[],label:'Tuesday'}],prefs,true,day,day,()=>{},String);
  assert.equal(grid.dataset.from,0);
  assert.equal(grid.dataset.to,1440);
  assert.match(grid.innerHTML,/>00:00</);
  assert.match(grid.innerHTML,/>23:00</);
  assert.doesNotMatch(grid.innerHTML,/data-slot="23:00"/);
});

test('week events share only the overlapping part of the day and reuse lanes',()=>{
  const events=[slot('09:00','11:00'),slot('09:30','10:00'),slot('10:00','10:30'),slot('11:00','12:00')];
  assert.deepEqual(lanes(events).map(e=>[e.lane,e.count]),[[0,2],[1,2],[1,2],[0,1]]);
  assert.deepEqual(lanes([slot('09:00','09:05'),slot('09:05','09:10')],20).map(e=>e.count),[2,2]);
});

test('session type, not delivery format or completion, determines the colour offset',()=>{
  assert.equal(new Set(['Individual','Group','Family','Couples'].map(typeHue)).size,4);
  assert.equal(typeHue(' custom '),typeHue('Custom'));
  assert.equal(completed({visit:{ended:'2026-12-21'}}),true);
  assert.equal(completed({visit:{started:'2026-12-21'}}),false);
});
