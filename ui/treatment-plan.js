function grid(rows, columns) {
  const row = '<tr>' + '<td><br></td>'.repeat(columns) + '</tr>';
  return '<table class="ipm-grid"><tbody>' + row.repeat(rows) + '</tbody></table>';
}

const ipmModel = `
<div class="ipm-model">
<h4>IPM Model</h4>
<p>1. Identify and List Client Concerns</p>
${grid(4, 4)}
<p>2. Organize Concerns and Logical Thematic Groupings</p>
${grid(2, 4)}
<p>3. Theoretical Inferences: Attach Thematic Groupings to Inferred Areas of Difficulty</p>
<p><strong>Critical incidents (s):</strong></p>
${grid(5, 5)}
<p>4. Narrowed Inferences</p>
${grid(4, 1)}
</div>`;

const processQuestions = [
  'What has been most difficult about the sessions so far? (Are you “working harder” than the client?)',
  'What issues related to ethics, transference, or countertransference have you faced or might you face?',
  'What practical challenges might arise with space, logistics, timing, or other arrangements?',
  'How will you prepare for or resolve these issues?'
].map(question => '<p class="plan-question"><strong>' + question + '</strong></p><p><br></p>').join('');

function completedSession(number) {
  return `<p>Session No.: ${number}</p>
<table><tbody>
<tr><td>Goal(s) focused on:</td><td><br></td></tr>
<tr><td>Intervention/Activities/Resources utilized:</td><td><br></td></tr>
<tr><td>Progress achieved:</td><td><br></td></tr>
<tr><td>Any challenges encountered:</td><td><br></td></tr>
</tbody></table>`;
}

export const treatmentPlan = `
<p>Date Updated:</p>
<h2>Identifying Information</h2>
<p><br></p>
<p>Languages spoken:</p>
<p>Cultural/Ethnic/Religious background:</p>
<p>Relationship status:</p>
<p>Education &amp; Occupation:</p>
<h2>Presenting concern(s)</h2>
<p><br></p>
<p>Referral source and reason for referral:</p>
<p>Source(s) of information:</p>
<p>Reliability &amp; adequacy of information:</p>
<p>Pre-existing diagnoses (if any):</p>
<h2>Timeline</h2>
<p><br></p>
<h2>Case History</h2>
<p><br></p>
<h3>Family History</h3>
<p><br></p>
<h4>Family Genogram</h4>
<p><br></p>
<h3>Social History</h3>
<p><br></p>
<h4>Relevant People</h4>
<table><tbody>
<tr><td>Initial(s)</td><td>Relationship with client</td><td>Age</td><td>Interactional Patterns</td><td>Education / Occupation</td><td>Significant information</td></tr>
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
<h4>Community/Social Genogram</h4>
<p><br></p>
<h3>Relationship &amp; Sexual History</h3>
<p><br></p>
<h3>Educational History</h3>
<p><br></p>
<h3>Trauma History</h3>
<p><br></p>
<h3>Medical History</h3>
<p><br></p>
<h3>Mental Health Treatment History</h3>
<p><br></p>
<h3>Substance Use &amp; Addiction History</h3>
<p><br></p>
<h3>Personality patterns</h3>
<p><br></p>
<h3>Strengths and resources</h3>
<p><br></p>
<h2>Mental Status Examination (MSE)</h2>
<p><br></p>
<table><tbody>
<tr><td>General behaviour and appearance</td></tr>
</tbody></table>
<table><tbody>
<tr><td>Information:</td><td><br></td></tr>
<tr><td>Appearance</td><td><label contenteditable="false"><input type="checkbox"> Neat</label> <label contenteditable="false"><input type="checkbox"> Dishevelled</label> <label contenteditable="false"><input type="checkbox"> Inappropriate</label> <label contenteditable="false"><input type="checkbox"> Bizarre</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Speech</td><td><label contenteditable="false"><input type="checkbox"> Normal</label> <label contenteditable="false"><input type="checkbox"> Pressured</label> <label contenteditable="false"><input type="checkbox"> Impoverished</label> <label contenteditable="false"><input type="checkbox"> Tangential</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Eye Contact</td><td><label contenteditable="false"><input type="checkbox"> Normal</label> <label contenteditable="false"><input type="checkbox"> Intense</label> <label contenteditable="false"><input type="checkbox"> Avoidant</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Psychomotor Activity</td><td><label contenteditable="false"><input type="checkbox"> Normal</label> <label contenteditable="false"><input type="checkbox"> Restless</label> <label contenteditable="false"><input type="checkbox"> Slowed</label> <label contenteditable="false"><input type="checkbox"> Tics</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Behaviour towards counsellor</td><td><label contenteditable="false"><input type="checkbox"> Cooperative</label> <label contenteditable="false"><input type="checkbox"> Guarded</label> <label contenteditable="false"><input type="checkbox"> Withdrawn</label> <label contenteditable="false"><input type="checkbox"> Agitated</label><br><label contenteditable="false"><input type="checkbox"> Aggressive</label> <label contenteditable="false"><input type="checkbox"> Paranoid</label> <label contenteditable="false"><input type="checkbox"> Bizarre</label> <label contenteditable="false"><input type="checkbox"> Stereotyped</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
</tbody></table>
<table><tbody>
<tr><td>Mood &amp; Affect</td></tr>
</tbody></table>
<table><tbody>
<tr><td colspan="2">Information:</td></tr>
<tr><td>Affect</td><td><label contenteditable="false"><input type="checkbox"> Full</label> <label contenteditable="false"><input type="checkbox"> Constricted</label> <label contenteditable="false"><input type="checkbox"> Flat</label> <label contenteditable="false"><input type="checkbox"> Labile</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Mood</td><td><label contenteditable="false"><input type="checkbox"> Euthymic</label> <label contenteditable="false"><input type="checkbox"> Anxious</label> <label contenteditable="false"><input type="checkbox"> Angry</label> <label contenteditable="false"><input type="checkbox"> Depressed</label> <label contenteditable="false"><input type="checkbox"> Euphoric</label> <label contenteditable="false"><input type="checkbox"> Irritable</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
</tbody></table>
<table><tbody>
<tr><td>Cognition</td></tr>
</tbody></table>
<table><tbody>
<tr><td>Information:</td><td><br></td></tr>
<tr><td>Attention &amp; Concentration</td><td><label contenteditable="false"><input type="checkbox"> Normal</label> <label contenteditable="false"><input type="checkbox"> Distracted</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
<tr><td>Orientation Impairment</td><td><label contenteditable="false"><input type="checkbox"> None</label> <label contenteditable="false"><input type="checkbox"> Place</label> <label contenteditable="false"><input type="checkbox"> Object</label> <label contenteditable="false"><input type="checkbox"> Person</label> <label contenteditable="false"><input type="checkbox"> Time</label></td></tr>
<tr><td>Memory Impairment</td><td><label contenteditable="false"><input type="checkbox"> None</label> <label contenteditable="false"><input type="checkbox"> Short-Term</label> <label contenteditable="false"><input type="checkbox"> Long-Term</label> <label contenteditable="false"><input type="checkbox"> Other</label></td></tr>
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
<tr><td>Thought Process &amp; Content</td></tr>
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
<tr><td>Information:</td></tr>
<tr><td><label contenteditable="false"><input type="checkbox"> Intact</label> <label contenteditable="false"><input type="checkbox"> Impaired</label></td></tr>
</tbody></table>
<table><tbody>
<tr><td>Insight</td></tr>
</tbody></table>
<table><tbody>
<tr><td>Information:</td></tr>
<tr><td><label contenteditable="false"><input type="checkbox"> Denial</label> <label contenteditable="false"><input type="checkbox"> Partial Examination</label> <label contenteditable="false"><input type="checkbox"> Acceptance but no action</label><br><label contenteditable="false"><input type="checkbox"> Identifying new solutions</label> <label contenteditable="false"><input type="checkbox"> Transcendence</label></td></tr>
</tbody></table>
<h2>Provisional Diagnosis</h2>
<p><br></p>
<table><tbody>
<tr><td>Symptoms/Concerns reported by the client</td><td>Supporting MSE information</td><td>Possible Dx</td><td>Screening/assessments administered or planned</td></tr>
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
<h2>Case Conceptualization</h2>
<p><br></p>
<h4>4-P Model</h4>
<p><br></p>
<table><tbody>
<tr><td><br></td><td>Biological</td><td>Psychological</td><td>Social</td></tr>
<tr><td>Predisposing Factors</td><td><br></td><td><br></td><td><br></td></tr>
<tr><td>Precipitating Factors</td><td><br></td><td><br></td><td><br></td></tr>
<tr><td>Perpetuating Factors</td><td><br></td><td><br></td><td><br></td></tr>
<tr><td>Protective Factors</td><td><br></td><td><br></td><td><br></td></tr>
</tbody></table>
${ipmModel}
<h4>Needs and Priorities</h4>
<p><br></p>
<h2>Treatment goals</h2>
<p><br></p>
<table><tbody>
<tr><td><br></td><td>Identified Needs</td><td>Treatment Goals</td></tr>
<tr><td>1</td><td><br></td><td><br></td></tr>
<tr><td>2</td><td><br></td><td><br></td></tr>
<tr><td>3</td><td><br></td><td><br></td></tr>
<tr><td>4</td><td><br></td><td><br></td></tr>
</tbody></table>
<h2>Treatment planning</h2>
<p><br></p>
<table><tbody>
<tr><td>Goal 1:<br>Objective(s):</td><td><br></td></tr>
<tr><td>Modality:<br>Interventions:<br>Timing:</td><td><br></td></tr>
<tr><td>Goal 2:<br>Objective(s):</td><td><br></td></tr>
<tr><td>Modality:<br>Interventions:<br>Timing:</td><td><br></td></tr>
</tbody></table>
<h3>Session Mapping</h3>
<p><br></p>
<h4 class="completed-sessions">Completed sessions</h4>
${completedSession(1)}
<h2>Process Analysis</h2>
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
    // Only discard the empty example. Keep any answers or additional entries.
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
