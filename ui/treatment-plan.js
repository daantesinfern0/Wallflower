const ipmModel = `
<div class="ipm-model">
<h4>Patterns across situations</h4>
<table><tbody>
<tr><td>Event or concern</td><td>Recurring theme</td><td>Possible explanation</td></tr>
${'<tr><td><br></td><td><br></td><td><br></td></tr>'.repeat(4)}
</tbody></table>
<p>Which explanation fits the client’s experience best? Where does it fall short?</p>
<p><br></p>
</div>`;

const processQuestions = [
  'What has the client found useful, and what would they like to change?',
  'How might our reactions to each other be shaping the work?',
  'Which ethical questions or boundaries need discussion in supervision?',
  'What could make it harder to follow the plan, and how can we adapt it?'
].map(question => '<p class="plan-question"><strong>' + question + '</strong></p><p><br></p>').join('');

function completedSession(number) {
  return `<p>Session No.: ${number}</p>
<table><tbody>
<tr><td>Focus for this session</td><td><br></td></tr>
<tr><td>What we tried</td><td><br></td></tr>
<tr><td>Changes the client noticed</td><td><br></td></tr>
<tr><td>Barriers and next steps</td><td><br></td></tr>
</tbody></table>`;
}

export const treatmentPlan = `
<h2>What matters to the client</h2>
<p>In the client’s words, what would a better day look like?</p>
<p><br></p>
<table><tbody>
<tr><td>First priority</td><td><br></td></tr>
<tr><td>Plan updated</td><td><br></td></tr>
<tr><td>Next review</td><td><br></td></tr>
</tbody></table>
<h2>Personal context</h2>
<p>Languages and communication preferences:</p>
<p>Cultural, community or faith connections important to the client:</p>
<p>Relationship status:</p>
<p>Education &amp; occupation:</p>
<h2>What brings the client here now?</h2>
<p><br></p>
<p>Referral source and reason for referral:</p>
<p>Source(s) of information:</p>
<p>Reliability &amp; adequacy of information:</p>
<p>Pre-existing diagnoses (if any):</p>
<h2>Timeline</h2>
<p><br></p>
<h2>Case history</h2>
<p><br></p>
<h3>Family history</h3>
<p><br></p>
<h4>Family genogram</h4>
<p><br></p>
<h3>Social history</h3>
<p><br></p>
<h4>Relevant people</h4>
<table><tbody>
<tr><td>Initial(s)</td><td>Relationship with client</td><td>Age</td><td>Interactional patterns</td><td>Education / occupation</td><td>Significant information</td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td><td><br></td></tr>
</tbody></table>
<h4>Community/social genogram</h4>
<p><br></p>
<h3>Relationship &amp; sexual history</h3>
<p><br></p>
<h3>Educational history</h3>
<p><br></p>
<h3>Trauma history</h3>
<p><br></p>
<h3>Medical history</h3>
<p><br></p>
<h3>Mental health treatment history</h3>
<p><br></p>
<h3>Substance use &amp; addiction history</h3>
<p><br></p>
<h3>Personality patterns</h3>
<p><br></p>
<h3>Strengths and resources</h3>
<p><br></p>
<h2>Mental status examination (MSE)</h2>
<p><br></p>
<table><tbody>
<tr><td>General behaviour and appearance</td></tr>
</tbody></table>
<table><tbody>
<tr><td>Information:</td><td><br></td></tr>
<tr><td>Appearance</td><td><label contenteditable="false"><input type="checkbox"> Neat</label> <label contenteditable="false"><input type="checkbox"> Dishevelled</label> <label contenteditable="false"><input type="checkbox"> Inappropriate</label> <label contenteditable="false"><input type="checkbox"> Bizarre</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Speech</td><td><label contenteditable="false"><input type="checkbox"> Normal</label> <label contenteditable="false"><input type="checkbox"> Pressured</label> <label contenteditable="false"><input type="checkbox"> Impoverished</label> <label contenteditable="false"><input type="checkbox"> Tangential</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Eye contact</td><td><label contenteditable="false"><input type="checkbox"> Normal</label> <label contenteditable="false"><input type="checkbox"> Intense</label> <label contenteditable="false"><input type="checkbox"> Avoidant</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Psychomotor activity</td><td><label contenteditable="false"><input type="checkbox"> Normal</label> <label contenteditable="false"><input type="checkbox"> Restless</label> <label contenteditable="false"><input type="checkbox"> Slowed</label> <label contenteditable="false"><input type="checkbox"> Tics</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Behaviour towards counsellor</td><td><label contenteditable="false"><input type="checkbox"> Cooperative</label> <label contenteditable="false"><input type="checkbox"> Guarded</label> <label contenteditable="false"><input type="checkbox"> Withdrawn</label> <label contenteditable="false"><input type="checkbox"> Agitated</label> <label contenteditable="false"><input type="checkbox"> Aggressive</label> <label contenteditable="false"><input type="checkbox"> Paranoid</label> <label contenteditable="false"><input type="checkbox"> Bizarre</label> <label contenteditable="false"><input type="checkbox"> Stereotyped</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
</tbody></table>
<table><tbody>
<tr><td>Mood &amp; affect</td></tr>
</tbody></table>
<table><tbody>
<tr><td>Information:</td><td><br></td></tr>
<tr><td>Affect</td><td><label contenteditable="false"><input type="checkbox"> Full</label> <label contenteditable="false"><input type="checkbox"> Constricted</label> <label contenteditable="false"><input type="checkbox"> Flat</label> <label contenteditable="false"><input type="checkbox"> Labile</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Mood</td><td><label contenteditable="false"><input type="checkbox"> Euthymic</label> <label contenteditable="false"><input type="checkbox"> Anxious</label> <label contenteditable="false"><input type="checkbox"> Angry</label> <label contenteditable="false"><input type="checkbox"> Depressed</label> <label contenteditable="false"><input type="checkbox"> Euphoric</label> <label contenteditable="false"><input type="checkbox"> Irritable</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
</tbody></table>
<table><tbody>
<tr><td>Cognition</td></tr>
</tbody></table>
<table><tbody>
<tr><td>Information:</td><td><br></td></tr>
<tr><td>Attention &amp; concentration</td><td><label contenteditable="false"><input type="checkbox"> Normal</label> <label contenteditable="false"><input type="checkbox"> Distracted</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Orientation impairment</td><td><label contenteditable="false"><input type="checkbox"> None</label> <label contenteditable="false"><input type="checkbox"> Place</label> <label contenteditable="false"><input type="checkbox"> Object</label> <label contenteditable="false"><input type="checkbox"> Person</label> <label contenteditable="false"><input type="checkbox"> Time</label></td></tr>
<tr><td>Memory impairment</td><td><label contenteditable="false"><input type="checkbox"> None</label> <label contenteditable="false"><input type="checkbox"> Short-Term</label> <label contenteditable="false"><input type="checkbox"> Long-Term</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
</tbody></table>
<table><tbody>
<tr><td>Perception</td></tr>
</tbody></table>
<table><tbody>
<tr><td>Information:</td><td><br></td></tr>
<tr><td>Hallucinations</td><td><label contenteditable="false"><input type="checkbox"> None</label> <label contenteditable="false"><input type="checkbox"> Auditory</label> <label contenteditable="false"><input type="checkbox"> Visual</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Dissociation</td><td><label contenteditable="false"><input type="checkbox"> None</label> <label contenteditable="false"><input type="checkbox"> Derealization</label> <label contenteditable="false"><input type="checkbox"> Depersonalization</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
</tbody></table>
<table><tbody>
<tr><td>Thought process &amp; content</td></tr>
</tbody></table>
<table><tbody>
<tr><td>Information:</td><td><br></td></tr>
<tr><td>Suicidality</td><td><label contenteditable="false"><input type="checkbox"> None</label> <label contenteditable="false"><input type="checkbox"> Aggressive</label> <label contenteditable="false"><input type="checkbox"> Plan</label> <label contenteditable="false"><input type="checkbox"> Intent</label> <label contenteditable="false"><input type="checkbox"> Self-Harm</label></td></tr>
<tr><td>Homicidality</td><td><label contenteditable="false"><input type="checkbox"> None</label> <label contenteditable="false"><input type="checkbox"> Aggressive</label> <label contenteditable="false"><input type="checkbox"> Intent</label> <label contenteditable="false"><input type="checkbox"> Plan</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Delusions</td><td><label contenteditable="false"><input type="checkbox"> None</label> <label contenteditable="false"><input type="checkbox"> Grandiose</label> <label contenteditable="false"><input type="checkbox"> Paranoid</label> <label contenteditable="false"><input type="checkbox"> Religious</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
</tbody></table>
<table><tbody>
<tr><td>Judgement</td></tr>
</tbody></table>
<table><tbody>
<tr><td>Information:</td><td><br></td></tr>
<tr><td>Options</td><td><label contenteditable="false"><input type="checkbox"> Intact</label> <label contenteditable="false"><input type="checkbox"> Impaired</label></td></tr>
</tbody></table>
<table><tbody>
<tr><td>Insight</td></tr>
</tbody></table>
<table><tbody>
<tr><td>Information:</td><td><br></td></tr>
<tr><td>Options</td><td><label contenteditable="false"><input type="checkbox"> Denial</label> <label contenteditable="false"><input type="checkbox"> Partial examination</label> <label contenteditable="false"><input type="checkbox"> Acceptance but no action</label> <label contenteditable="false"><input type="checkbox"> Identifying new solutions</label> <label contenteditable="false"><input type="checkbox"> Transcendence</label></td></tr>
</tbody></table>
<h2>Provisional diagnosis</h2>
<p><br></p>
<table><tbody>
<tr><td>Symptoms/concerns reported by the client</td><td>Supporting MSE information</td><td>Possible Dx</td><td>Screening/assessments administered or planned</td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td></tr>
<tr><td><br></td><td><br></td><td><br></td><td><br></td></tr>
</tbody></table>
<table><tbody>
<tr><td>Provisional Dx:</td><td><br></td></tr>
</tbody></table>
<p>Is a referral needed for an official diagnosis? <label contenteditable="false"><input type="checkbox"> Yes</label> <label contenteditable="false"><input type="checkbox"> No</label></p>
<table><tbody>
<tr><td>If yes, referral name &amp; contact:</td><td><br></td></tr>
</tbody></table>
<h2>Case conceptualization</h2>
<p><br></p>
<h4>4-P model</h4>
<p><br></p>
<table><tbody>
<tr><td><br></td><td>Biological</td><td>Psychological</td><td>Social</td></tr>
<tr><td>Predisposing factors</td><td><br></td><td><br></td><td><br></td></tr>
<tr><td>Precipitating factors</td><td><br></td><td><br></td><td><br></td></tr>
<tr><td>Perpetuating factors</td><td><br></td><td><br></td><td><br></td></tr>
<tr><td>Protective factors</td><td><br></td><td><br></td><td><br></td></tr>
</tbody></table>
${ipmModel}
<h4>Priorities we agreed on</h4>
<p><br></p>
<h2>Goals and agreed actions</h2>
${[1,2,3,4].map(number => `<h3>Goal ${number}</h3>
<table><tbody>
<tr><td>Change the client wants</td><td><br></td></tr>
<tr><td>How we’ll recognise progress</td><td><br></td></tr>
<tr><td>Approach and session frequency</td><td><br></td></tr>
<tr><td>Who will do what, by when?</td><td><br></td></tr>
<tr><td>Review date and decision</td><td><br></td></tr>
</tbody></table>`).join('')}
<h2>Session progress</h2>
<h4 class="completed-sessions">Completed sessions</h4>
${completedSession(1)}
<h2>Reflection on the work</h2>
${processQuestions}
`;

export function addCompletedSession(heading) {
  let last = heading;
  let count = 0;
  let highestNumber = 0;
  for (let node = heading.nextElementSibling; node && !node.matches('h2,h3,h4'); node = node.nextElementSibling) {
    if (node.matches('table')) {
      last = node;
      count++;
    }
    const match = node.textContent.trim().match(/^Session No\.:\s*(\d+)/);
    if (match) highestNumber = Math.max(highestNumber, Number(match[1]));
  }
  last.insertAdjacentHTML('afterend', completedSession(Math.max(count, highestNumber) + 1));
  const label = last.nextElementSibling;
  const firstAnswer = label.nextElementSibling.rows[0].cells[1];
  getSelection().collapse(firstAnswer, 0);
  label.scrollIntoView({ block: 'center' });
}

function upgradeVersionTwo(plan) {
  const previous = [];
  for (const field of Array.from(plan.children).slice(0, 2)) {
    if (!field.matches('p')) continue;
    const match = field.textContent.trim().match(/^(Trainee Counsellor Name|Number of Sessions Completed):\s*([\s\S]*)$/);
    if (!match) continue;
    if (match[2]) {
      const entry = document.createElement('p');
      const label = match[1].startsWith('Trainee') ? 'Counsellor' : 'Sessions completed';
      entry.textContent = label + ' · ' + match[2];
      previous.push(entry);
    }
    field.remove();
  }
  if (previous.length) {
    if (!Array.from(plan.querySelectorAll('h3')).some(h => h.textContent === 'Previous plan entries')) {
      const heading = document.createElement('h3');
      heading.textContent = 'Previous plan entries';
      plan.append(heading);
    }
    plan.append(...previous);
  }
  for (const cell of plan.querySelectorAll('td:first-child')) {
    if (cell.textContent === 'Homicidally' && cell.nextElementSibling?.querySelector('input[type="checkbox"]')) {
      cell.textContent = 'Homicidality';
    }
  }
}

function isEmptyFutureTable(table) {
  const labels = ['Target Goal:', 'Planned Intervention/Activity/Resources:', 'Anticipated outcome & obstacles:'];
  return table?.matches('table') && table.rows.length === labels.length &&
    Array.from(table.rows).every((row, index) => row.cells.length === 2 &&
      row.cells[0].textContent.trim() === labels[index] && !row.cells[1].textContent.trim());
}

function removeFutureSessions(plan, heading) {
  const archived = [];
  let node = heading.nextElementSibling;
  heading.remove();
  while (node && !node.matches('h2,h3,h4')) {
    const next = node.nextElementSibling;
    if (node.textContent.trim() === 'Session No.: 6' && isEmptyFutureTable(next)) {
      node.remove();
      node = next.nextElementSibling;
      next.remove();
      continue;
    }
    node.remove();
    if (node.textContent.trim()) archived.push(node);
    node = next;
  }
  if (archived.length) {
    plan.insertAdjacentHTML('beforeend', '<h3>Previous planning entries</h3>');
    plan.append(...archived);
  }
}

export function upgradePlan(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const plan = template.content.querySelector('article');
  if (plan.dataset.planVersion === '2') upgradeVersionTwo(plan);
  for (const paragraph of plan.querySelectorAll(':scope > p')) {
    if (/^\[Duplicate table for (every completed session|2-3 upcoming sessions) and fill in relevant information\.\]$/.test(paragraph.textContent.trim())) {
      paragraph.remove();
    }
  }
  const headings = Array.from(plan.querySelectorAll('h2,h3,h4'));
  const findHeading = text => headings.find(node => node.textContent.trim() === text);
  const future = findHeading('Future sessions');
  if (future) removeFutureSessions(plan, future);
  findHeading('Completed sessions')?.classList.add('completed-sessions');
  const model = findHeading('4-P Model');
  if (model) {
    let table = model.nextElementSibling;
    while (table && !table.matches('table,h2,h3,h4')) table = table.nextElementSibling;
    if (table?.matches('table')) table.insertAdjacentHTML('afterend', ipmModel);
    else model.insertAdjacentHTML('afterend', ipmModel);
  }
  findHeading('Process Analysis')?.insertAdjacentHTML('afterend', processQuestions);
  return plan.innerHTML;
}
