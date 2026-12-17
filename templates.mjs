import { money } from './ui/money.js';

export const templates = {
  email: `Hello {{firstName}},

Thank you for reaching out to {{practice}}. Taking the first step towards therapy is meaningful, and I’d be glad to help you explore your options.

I’d like to invite you to a complimentary 20–30 minute introductory call next week, either by phone or via Google Meet, whichever feels more comfortable for you.

This is a chance for us to get to know each other. You’re welcome to share as much or as little as you like about what brings you to therapy and what you hope to gain from it. I’ll share a little about my background and approach and answer your questions so you can decide whether working together feels right for you.

If you’re interested, please let me know which days and times generally work for you next week. I’ll send you a few options.

I look forward to connecting with you.

Warmly,
{{therapist}}
{{credentials}}
{{organization}}
{{contact}}
{{website}}`,
  consent: `# Client Consent Form

## Therapist details
Name: {{therapist}}
{{organization}}
Professional qualifications: {{credentials}}
{{registration}}
Mode of practice: {{mode}}
Email: {{email}}
Phone: {{phone}}
{{website}}

## 1. Nature and scope of services
I understand that {{therapist}} provides psychological assessment, counselling or psychotherapy. Therapy involves discussing personal information and working on emotional, behavioural and relationship difficulties. Sessions may include conversation, worksheets, skills training, homework and, if agreed, activities such as breathing or grounding exercises. Therapy is collaborative, and outcomes cannot be guaranteed.

## 2. Voluntary participation and the right to withdraw
Participation is voluntary. I may decline any intervention or end therapy at any time. I understand that stopping therapy may affect my care, and I am encouraged to discuss this decision with my therapist.

## 3. Confidentiality and its limits
My therapist will keep information shared in sessions confidential. I may authorise disclosure by signing a written release. Without my consent, my therapist may share information where permitted or required by law, including in the following situations:

- There is a serious, imminent risk of harm to me or another person.
- A court order or other legal obligation requires disclosure.
- Reporting is mandatory, for example under the Protection of Children from Sexual Offences (POCSO) Act in cases of suspected or disclosed child sexual abuse.

My therapist will limit disclosure to what is necessary and follow applicable confidentiality requirements, including those of the Mental Healthcare Act, 2017. Case material may be discussed in professional supervision or training with appropriate safeguards and identifying details removed wherever possible.

## 4. Records and access
{{therapist}} will maintain paper or electronic clinical records. I may request access to my records. My therapist will explain the process, time frame and any limits under applicable law, including the Mental Healthcare Act, 2017.

## 5. Teletherapy and telemedicine
For remote sessions, my therapist and I will confirm our identities, agree to the consultation and take reasonable steps to protect privacy. My therapist will follow applicable professional standards, including India’s Telemedicine Practice Guidelines (2020) where relevant.

- I understand that technology can fail and that platforms or surroundings may compromise privacy. I will seek a private, secure space.
- We will agree on an emergency plan in advance, including local contacts, the nearest hospital and when emergency services may be contacted.

## 6. Digital data, storage and privacy
{{therapist}} will take reasonable steps to protect digital information such as notes, session summaries, emails, messages and any authorised recordings. My therapist will explain what data is collected, why it is used, how long it is kept and how it is protected on request. My therapist will seek specific, informed consent where required and follow applicable data protection requirements, including India’s Digital Personal Data Protection Act, 2023.

## 7. Duration, fees and cancellations
Session length: {{duration}}
Fee per session: {{fee}}
Booking method: {{booking}}
Minimum booking notice: {{notice}}
Cancellation, rescheduling and late fees: {{cancellation}}

## 8. Psychiatric care and medication
- My therapist is not a medical doctor and cannot prescribe or adjust medication. If I take medication, I will continue to manage it with my psychiatrist or physician.
- With my written consent, my therapist may contact my psychiatrist or physician to discuss progress, side effects or treatment goals.
- My therapist may recommend a psychiatric evaluation. I can decide whether to pursue it. Therapy and medication can complement each other, and my care may involve one or both.

## 9. Emergencies and crisis management
Therapy is not an emergency service. In immediate danger or a medical emergency, I will call local emergency services or go to the nearest hospital. If there is an imminent risk of harm to me or others, my therapist may need to contact emergency services or others to protect us, subject to the confidentiality limits above.

My emergency contact is a trusted adult who is nearby.

Name: ____________________________
Relationship: ______________________
Phone: ____________________________

## 10. Professional responsibilities and referrals
My therapist will practise within the limits of their training and registration. If my needs fall outside their expertise, they will discuss referral to an appropriate professional, such as a counsellor, psychiatrist, registered clinical psychologist or physician. My therapist will follow professional and ethical guidelines and explain how to make a complaint if requested.

## 11. Recordings and supervision
My therapist will not make audio or video recordings without my explicit written consent. Using recordings for supervision or training also requires my explicit consent and steps to minimise identifying information.

## 12. Risks and benefits
Therapy may reduce distress and improve coping, self-awareness and relationships. Discussing painful memories may cause discomfort or temporarily increase distress. Relationships may change as I make changes in my life. We will address these difficulties together.

## 13. Dual relationships and boundaries
My therapist will avoid other relationships with me, such as business or family relationships, that could affect objectivity or exploit trust. If a dual relationship is unavoidable, we will discuss it and record our agreement in writing.

## 14. Feedback
My feedback helps my therapist adapt their approach to my needs. I can share feedback in a session or use the following contact details: {{contact}}.

## 15. Social media and communication
My therapist and I will use email ({{email}}) to coordinate sessions. To protect my privacy and maintain professional boundaries, I will avoid contacting my therapist about therapy through personal or professional social media accounts. We can discuss any questions about social media content during sessions.

## 16. Consent to treatment
I have read and understood this information and have had the opportunity to ask questions and receive satisfactory answers. By signing below, I consent to receive psychological assessment, counselling or psychotherapy from {{therapist}} as agreed. I acknowledge the policies and limits of confidentiality described above.

{{signatures}}`
};

const escape = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function renderTemplate(source, client, owner, {fee,currency}) {
  const fields = {
    firstName:client.name.trim().split(/\s+/)[0], client:client.name, therapist:owner.name,
    practice:owner.organization || owner.name, organization:owner.organization,
    credentials:owner.credentials, registration:owner.registration && 'Registration: ' + owner.registration,
    mode:owner.mode, email:owner.email, phone:owner.phone, website:owner.website,
    contact:[owner.email,owner.phone].filter(Boolean).join(' · '),
    duration:owner.duration, fee:fee == null ? '' : money(fee,currency),
    booking:owner.booking, notice:owner.notice, cancellation:owner.cancellation
  };
  const html = [], plain = [];
  let count = 0;
  for (const block of source.replaceAll('\r','').split(/\n\s*\n/)) {
    if (block.trim() === '{{signatures}}') {
      const cells = ['Client: '+client.name,'Therapist: '+owner.name];
      html.push('<table><tbody><tr>'+cells.map(s=>'<td>'+escape(s)+'</td>').join('')+
        '</tr><tr><td>Signature:</td><td>Signature:</td></tr><tr><td>Date:</td><td>Date:</td></tr></tbody></table>');
      plain.push(cells.join('\n'));
      continue;
    }
    const lines = [];
    for (const line of block.split('\n')) {
      const heading = /^(#{1,2}) /.exec(line);
      const bullet = line.startsWith('- ');
      const value = line.replace(/^(?:#{1,2}|-) /,'').replace(/\{\{(\w+)\}\}/g,(tag,name)=>{
        if (!Object.hasOwn(fields,name)) throw new Error('Unknown field. Use one of the listed fields and place signatures in a separate paragraph.');
        if (++count > 150) throw new Error('Too many template fields.');
        return fields[name] || (line.trim() === tag ? '' : '________________');
      });
      if (!value) continue;
      const tag = heading ? 'h'+heading[1].length : bullet ? 'li' : 'div';
      html.push('<'+tag+'>'+escape(value)+'</'+tag+'>');
      lines.push((bullet ? '• ' : '') + value);
    }
    html.push('<div class="space"></div>');
    plain.push(lines.join('\n'));
  }
  return { html:html.join(''), plain:plain.join('\n\n'), fields:[...Object.keys(fields),'signatures'] };
}
