import React, { useState } from 'react';
import { DEFAULT_PLACES } from './names.js';
import { eraFor } from './eras.js';
import { MIN_ADULT_AGE } from './generate.js';
import { randomDraft, buildAuthoredLife, FAMILY_RELATIONS, EMPLOYMENT, HOUSING_STATUSES, ADDICTION_STATUSES, SHIFTS_LIST, DAYS } from './draft.js';

const STEPS = ['World', 'Identity', 'Mind & body', 'Skills', 'Work', 'Home & money', 'Health', 'People', 'Story'];
const LEVELS = ['Novice', 'Competent', 'Skilled', 'Expert'];
const field = 'w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1 text-sm';
const randomPlace = () => DEFAULT_PLACES[Math.floor(Math.random() * DEFAULT_PLACES.length)];
const newSeed = () => Math.floor(Math.random() * 2 ** 31);

function Field({ label, children, hint }) {
  return (
    <label className="block text-[11px] text-blue-400 font-bold uppercase tracking-wide">{label}
      {children}
      {hint && <span className="block mt-1 text-[10px] font-normal normal-case tracking-normal text-gray-500">{hint}</span>}
    </label>
  );
}

const Input = ({ value, onChange, ...rest }) => <input className={field} value={value ?? ''} onChange={e => onChange(e.target.value)} {...rest} />;
const Select = ({ value, onChange, options }) => (
  <select className={field} value={value} onChange={e => onChange(e.target.value)}>
    {options.map(o => <option key={o} value={o}>{o}</option>)}
  </select>
);

export default function LifeCreator({ onStart, onCancel, reservedNames = [], lockedWorld = null, submitLabel = 'BEGIN LIFE' }) {
  const [seed, setSeed] = useState(newSeed);
  const [draft, setDraft] = useState(() => {
    const d = randomDraft({ seed, year: lockedWorld?.year, location: lockedWorld?.location || undefined });
    if (lockedWorld) d.world = { ...lockedWorld };
    return d;
  });
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState([]);
  const yearNum = parseInt(String(draft.world.year).replace(/,/g, ''), 10);
  const era = eraFor(Number.isFinite(yearNum) ? yearNum : new Date().getFullYear());

  const set = (path, value) => setDraft(d => {
    const next = { ...d };
    const keys = path.split('.');
    let node = next;
    keys.slice(0, -1).forEach(k => { node[k] = { ...node[k] }; node = node[k]; });
    node[keys[keys.length - 1]] = value;
    return next;
  });
  const setList = (key, i, patch) => setDraft(d => ({ ...d, [key]: d[key].map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const removeAt = (key, i) => setDraft(d => ({ ...d, [key]: d[key].filter((_, j) => j !== i) }));

  const reroll = (scope) => {
    const s = newSeed();
    setSeed(s);
    const fresh = randomDraft({ seed: s, year: yearNum, location: draft.world.location });
    setDraft(d => {
      if (scope === 'all') return { ...fresh, world: d.world, worldLore: d.worldLore, localLore: d.localLore };
      if (scope === 'people') return { ...d, family: fresh.family, friends: fresh.friends, housing: { ...d.housing, livesWith: fresh.housing.livesWith } };
      if (scope === 'work') return { ...d, employment: fresh.employment, job: fresh.job, hustle: fresh.hustle };
      return d;
    });
    setErrors([]);
  };

  const changeWorld = (key, value) => {
    // A new year changes the era, so refresh the fields that depend on it.
    setDraft(d => {
      const next = { ...d, world: { ...d.world, [key]: value } };
      if (key === 'location') return { ...next, housing: { ...next.housing, place: '' }, job: { ...next.job, workplace: '' } };
      if (key !== 'year') return next;
      const y = parseInt(String(value).replace(/,/g, ''), 10);
      if (!Number.isFinite(y) || eraFor(y).id === era.id) return next;
      const fresh = randomDraft({ seed, year: y, location: d.world.location });
      return { ...fresh, world: next.world, identity: { ...fresh.identity, firstName: d.identity.firstName || fresh.identity.firstName, lastName: d.identity.lastName || fresh.identity.lastName, age: d.identity.age }, worldLore: d.worldLore, localLore: d.localLore };
    });
  };

  const submit = () => {
    const built = buildAuthoredLife(draft, { reservedNames });
    if (!built.ok) { setErrors(built.errors); return; }
    setErrors([]);
    onStart(built);
  };

  const personRow = (key, p, i) => (
    <div key={i} className="grid grid-cols-2 md:grid-cols-6 gap-2 items-end bg-black/30 border border-gray-800 rounded p-2" data-person={key}>
      <Field label="Name"><Input value={p.name} onChange={v => setList(key, i, { name: v })} placeholder="First Last" /></Field>
      <Field label="Relation">
        {key === 'family' ? <Select value={p.relation} onChange={v => setList(key, i, { relation: v })} options={FAMILY_RELATIONS} />
          : <Select value={['close friend', 'friend'].includes(p.relation) ? p.relation : 'friend'} onChange={v => setList(key, i, { relation: v })} options={['close friend', 'friend']} />}
      </Field>
      <Field label="Age"><Input type="number" min={MIN_ADULT_AGE} value={p.age} onChange={v => setList(key, i, { age: v })} /></Field>
      <Field label="Gender"><Select value={p.gender} onChange={v => setList(key, i, { gender: v })} options={['woman', 'man']} /></Field>
      <Field label="Work"><Input value={p.occupation} onChange={v => setList(key, i, { occupation: v })} placeholder="Their job" /></Field>
      {key === 'friends'
        ? <Field label="How you met"><Input value={p.howMet} onChange={v => setList(key, i, { howMet: v })} /></Field>
        : <Field label="Closeness"><Input type="number" min="0" max="100" value={p.closeness} onChange={v => setList(key, i, { closeness: v })} /></Field>}
      <button type="button" onClick={() => removeAt(key, i)} className="col-span-2 md:col-span-6 text-left text-[11px] text-red-400">Remove</button>
    </div>
  );

  return (
    <div className="ss-flow min-h-screen w-full text-gray-300 p-3 md:p-6 flex justify-center" data-life-creator>
      <div className="max-w-3xl w-full bg-[#0a0a0c] border border-[#2a2d3d] p-4 md:p-6 shadow-2xl">
        <div className="ss-flow-brand">
          <img src="/favicon.svg" alt="" />
          <div>
            <b>Lxfe</b>
            <span>Create a life · {STEPS[step]}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-1 mb-4">
          {STEPS.map((s, i) => (
            <button key={s} type="button" onClick={() => setStep(i)} className={`text-[10px] px-2 py-1 rounded border ${i === step ? 'border-blue-500 text-blue-300' : 'border-gray-800 text-gray-500'}`}>{i + 1}. {s}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 mb-4 text-[11px]">
          <button type="button" onClick={() => reroll('all')} className="px-2 py-1 rounded border border-gray-700 text-gray-300">Roll a whole new life</button>
          <button type="button" onClick={() => reroll('work')} className="px-2 py-1 rounded border border-gray-700 text-gray-300">Roll new work</button>
          <button type="button" onClick={() => reroll('people')} className="px-2 py-1 rounded border border-gray-700 text-gray-300">Roll new family & friends</button>
          <span className="text-gray-500 self-center">Every field can be edited. People must be {MIN_ADULT_AGE}+.</span>
        </div>

        <div className="space-y-3">
          {step === 0 && <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="Starting year" hint="Any year. Negative numbers are BCE."><Input value={draft.world.year} onChange={v => changeWorld('year', v)} disabled={!!lockedWorld} inputMode="numeric" /></Field>
              <Field label="Location">
                <div className="flex gap-2">
                  <Input value={draft.world.location} onChange={v => changeWorld('location', v)} disabled={!!lockedWorld} />
                  {!lockedWorld && <button type="button" onClick={() => changeWorld('location', randomPlace())} className="mt-1 px-3 bg-gray-800 rounded text-xs">Shuffle</button>}
                </div>
              </Field>
            </div>
            <p className="text-[11px] text-gray-500">Era: {era.id}. Changing the era rerolls era-specific work, homes, and belongings.</p>
            <Field label="World lore" hint="Optional. Leave blank and the game master fills it in as play begins."><textarea className={field} rows="2" value={draft.worldLore} onChange={e => set('worldLore', e.target.value)} /></Field>
            <Field label="Local lore" hint="Optional."><textarea className={field} rows="2" value={draft.localLore} onChange={e => set('localLore', e.target.value)} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Start day"><Select value={DAYS[draft.start.weekday]} onChange={v => set('start.weekday', DAYS.indexOf(v))} options={DAYS} /></Field>
              <Field label="Start hour"><Input type="number" min="0" max="23" value={draft.start.hour} onChange={v => set('start.hour', v)} /></Field>
              <Field label="Start minute"><Input type="number" min="0" max="59" value={draft.start.minute} onChange={v => set('start.minute', v)} /></Field>
            </div>
          </>}

          {step === 1 && <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="First name"><Input value={draft.identity.firstName} onChange={v => set('identity.firstName', v)} /></Field>
            <Field label="Last name"><Input value={draft.identity.lastName} onChange={v => set('identity.lastName', v)} /></Field>
            <Field label={`Age (${MIN_ADULT_AGE}+)`}><Input type="number" min={MIN_ADULT_AGE} value={draft.identity.age} onChange={v => set('identity.age', v)} /></Field>
            <Field label="Date of birth" hint="MM/DD/YYYY or MM/DD/500 BCE. Leave blank to keep the age."><Input value={draft.identity.dob} onChange={v => set('identity.dob', v)} /></Field>
            <Field label="Gender"><Input value={draft.identity.gender} onChange={v => set('identity.gender', v)} /></Field>
            <Field label="Pronouns"><Input value={draft.identity.pronouns} onChange={v => set('identity.pronouns', v)} /></Field>
            <Field label="Birthplace"><Input value={draft.identity.birthplace} onChange={v => set('identity.birthplace', v)} /></Field>
            <Field label="Education"><Input value={draft.identity.education} onChange={v => set('identity.education', v)} list="lxfe-education" />
              <datalist id="lxfe-education">{era.education.map(e => <option key={e} value={e} />)}</datalist></Field>
          </div>}

          {step === 2 && <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="Build"><Input value={draft.appearance.build} onChange={v => set('appearance.build', v)} /></Field>
              <Field label="Hair"><Input value={draft.appearance.hair} onChange={v => set('appearance.hair', v)} /></Field>
              <Field label="Features"><Input value={draft.appearance.features} onChange={v => set('appearance.features', v)} /></Field>
            </div>
            <Field label="Clothing"><Input value={draft.clothing} onChange={v => set('clothing', v)} /></Field>
            <Field label="Personality"><Input value={draft.personality} onChange={v => set('personality', v)} /></Field>
            <Field label="Voice"><Input value={draft.voice} onChange={v => set('voice', v)} /></Field>
            <Field label="Likes" hint="Separate with commas."><Input value={draft.likes} onChange={v => set('likes', v)} /></Field>
            <Field label="Dislikes" hint="Separate with commas."><Input value={draft.dislikes} onChange={v => set('dislikes', v)} /></Field>
          </>}

          {step === 3 && <div className="space-y-2">
            {draft.skills.map((s, i) => (
              <div key={i} className="grid grid-cols-5 gap-2 items-end">
                <div className="col-span-3"><Field label="Skill"><Input value={s.name} onChange={v => setList('skills', i, { name: v })} /></Field></div>
                <Field label="Level"><Select value={s.level} onChange={v => setList('skills', i, { level: v })} options={LEVELS} /></Field>
                <button type="button" onClick={() => removeAt('skills', i)} className="text-[11px] text-red-400 pb-2">Remove</button>
              </div>
            ))}
            <button type="button" onClick={() => setDraft(d => ({ ...d, skills: [...d.skills, { name: '', level: 'Novice' }] }))} className="text-xs text-blue-400">+ Add skill</button>
          </div>}

          {step === 4 && <>
            <Field label="Employment"><Select value={draft.employment} onChange={v => set('employment', v)} options={EMPLOYMENT} /></Field>
            {draft.employment === 'employed' && <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="Job title"><Input value={draft.job.title} onChange={v => set('job.title', v)} list="lxfe-jobs" />
                <datalist id="lxfe-jobs">{era.jobs.map(j => <option key={j.title} value={j.title} />)}</datalist></Field>
              <Field label="Workplace"><Input value={draft.job.workplace} onChange={v => set('job.workplace', v)} /></Field>
              <Field label="Shift"><Select value={draft.job.shift} onChange={v => set('job.shift', v)} options={SHIFTS_LIST} /></Field>
              <Field label="Years in the job"><Input type="number" min="0" value={draft.job.years} onChange={v => set('job.years', v)} /></Field>
              <Field label="Monthly pay"><Input type="number" min="0" value={draft.job.monthlyIncome} onChange={v => set('job.monthlyIncome', v)} /></Field>
              <Field label="How they feel about it"><Select value={draft.job.satisfaction} onChange={v => set('job.satisfaction', v)} options={['enjoys it', 'is proud of it', 'finds it tolerable', 'feels stuck', 'is burned out']} /></Field>
              <div className="md:col-span-2">
                <span className="text-[11px] text-blue-400 font-bold uppercase">Days off</span>
                <div className="flex flex-wrap gap-2 mt-1">
                  {DAYS.map((d, i) => (
                    <label key={d} className="text-xs flex items-center gap-1">
                      <input type="checkbox" checked={draft.job.daysOff.includes(i)} onChange={e => set('job.daysOff', e.target.checked ? [...draft.job.daysOff, i] : draft.job.daysOff.filter(x => x !== i))} />{d.slice(0, 3)}
                    </label>
                  ))}
                </div>
              </div>
            </div>}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 border-t border-gray-800 pt-3">
              <Field label="Side hustle" hint="Leave blank for none."><Input value={draft.hustle.activity} onChange={v => set('hustle.activity', v)} list="lxfe-hustles" />
                <datalist id="lxfe-hustles">{era.hustles.map(h => <option key={h} value={h} />)}</datalist></Field>
              <Field label="Hours a week"><Input type="number" min="0" value={draft.hustle.hoursPerWeek} onChange={v => set('hustle.hoursPerWeek', v)} /></Field>
              <Field label="Monthly hustle income"><Input type="number" min="0" value={draft.hustle.monthlyIncome} onChange={v => set('hustle.monthlyIncome', v)} /></Field>
            </div>
          </>}

          {step === 5 && <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="Housing"><Select value={draft.housing.status} onChange={v => set('housing.status', v)} options={HOUSING_STATUSES} /></Field>
              <Field label="Monthly housing cost"><Input type="number" min="0" value={draft.housing.monthlyCost} onChange={v => set('housing.monthlyCost', v)} /></Field>
              <Field label="Home" hint="Leave blank for an era-typical home."><Input value={draft.housing.description} onChange={v => set('housing.description', v)} placeholder={era.homes.rent} /></Field>
              <Field label="Home location" hint="Leave blank to place it near them."><Input value={draft.housing.place} onChange={v => set('housing.place', v)} /></Field>
            </div>
            <Field label="Lives with" hint="Names of family or friends from the People step, separated by commas."><Input value={draft.housing.livesWith} onChange={v => set('housing.livesWith', v)} /></Field>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 border-t border-gray-800 pt-3">
              <Field label="Cash on hand"><Input type="number" min="0" value={draft.finances.cashOnHand} onChange={v => set('finances.cashOnHand', v)} /></Field>
              <Field label="Savings"><Input type="number" min="0" value={draft.finances.savings} onChange={v => set('finances.savings', v)} /></Field>
              <Field label="Debt"><Input type="number" min="0" value={draft.finances.debt} onChange={v => set('finances.debt', v)} /></Field>
              <Field label="Monthly expenses"><Input type="number" min="0" value={draft.finances.monthlyExpenses} onChange={v => set('finances.monthlyExpenses', v)} /></Field>
            </div>
          </>}

          {step === 6 && <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="Fitness"><Select value={draft.health.fitness} onChange={v => set('health.fitness', v)} options={['sedentary', 'average', 'active', 'athletic']} /></Field>
              <Field label="Mental health (0-100)"><Input type="number" min="0" max="100" value={draft.health.mental} onChange={v => set('health.mental', v)} /></Field>
              <Field label="Starting HP (1-100)"><Input type="number" min="1" max="100" value={draft.health.hp} onChange={v => set('health.hp', v)} /></Field>
            </div>
            <Field label="Conditions" hint="Separate with commas. Leave blank for none."><Input value={draft.health.conditions} onChange={v => set('health.conditions', v)} /></Field>
            <div className="space-y-2 border-t border-gray-800 pt-3">
              <span className="text-[11px] text-blue-400 font-bold uppercase">Addiction</span>
              {draft.addictions.map((a, i) => (
                <div key={i} className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
                  <Field label="Substance"><Input value={a.substance} onChange={v => setList('addictions', i, { substance: v })} list="lxfe-addictions" /></Field>
                  <Field label="Status"><Select value={a.status} onChange={v => setList('addictions', i, { status: v })} options={ADDICTION_STATUSES} /></Field>
                  <Field label="Years"><Input type="number" min="0" value={a.years} onChange={v => setList('addictions', i, { years: v })} /></Field>
                  <Field label="Severity"><Select value={a.severity} onChange={v => setList('addictions', i, { severity: v })} options={['mild', 'moderate', 'severe']} /></Field>
                  <button type="button" onClick={() => removeAt('addictions', i)} className="text-[11px] text-red-400 pb-2">Remove</button>
                </div>
              ))}
              <datalist id="lxfe-addictions">{era.addictions.map(a => <option key={a} value={a} />)}</datalist>
              <button type="button" onClick={() => setDraft(d => ({ ...d, addictions: [...d.addictions, { substance: era.addictions[0], status: 'active', years: 1, severity: 'moderate' }] }))} className="text-xs text-blue-400">+ Add addiction</button>
            </div>
          </>}

          {step === 7 && <>
            <div className="flex justify-between"><span className="text-[11px] text-amber-400 font-bold uppercase">Family</span>
              <button type="button" onClick={() => setDraft(d => ({ ...d, family: [...d.family, { name: '', relation: 'sibling', age: MIN_ADULT_AGE + 5, gender: 'woman', occupation: '', closeness: 60 }] }))} className="text-xs text-blue-400">+ Add family</button></div>
            {draft.family.map((p, i) => personRow('family', p, i))}
            <div className="flex justify-between pt-2"><span className="text-[11px] text-amber-400 font-bold uppercase">Friends</span>
              <button type="button" onClick={() => setDraft(d => ({ ...d, friends: [...d.friends, { name: '', relation: 'friend', age: MIN_ADULT_AGE + 5, gender: 'woman', occupation: '', closeness: 50, howMet: '' }] }))} className="text-xs text-blue-400">+ Add friend</button></div>
            {draft.friends.map((p, i) => personRow('friends', p, i))}
          </>}

          {step === 8 && <>
            <Field label="Goals" hint="Separate with commas."><Input value={draft.goals} onChange={v => set('goals', v)} /></Field>
            <Field label="Secrets" hint="Separate with commas. Only the character knows these."><Input value={draft.secrets} onChange={v => set('secrets', v)} /></Field>
            <div className="space-y-2">
              <span className="text-[11px] text-blue-400 font-bold uppercase">History</span>
              {draft.history.map((h, i) => (
                <div key={i} className="grid grid-cols-6 gap-2 items-end">
                  <Field label="Year"><Input value={h.year} onChange={v => setList('history', i, { year: v })} /></Field>
                  <div className="col-span-4"><Field label="Event"><Input value={h.event} onChange={v => setList('history', i, { event: v })} /></Field></div>
                  <button type="button" onClick={() => removeAt('history', i)} className="text-[11px] text-red-400 pb-2">Remove</button>
                </div>
              ))}
              <button type="button" onClick={() => setDraft(d => ({ ...d, history: [...d.history, { year: yearNum, event: '' }] }))} className="text-xs text-blue-400">+ Add event</button>
            </div>
          </>}
        </div>

        {errors.length > 0 && <ul className="mt-4 text-xs text-red-400 space-y-1" data-creator-errors>{errors.map(e => <li key={e}>• {e}</li>)}</ul>}

        <div className="flex gap-3 mt-5">
          <button type="button" onClick={onCancel} className="px-4 py-2 border border-gray-700 rounded">CANCEL</button>
          {step > 0 && <button type="button" onClick={() => setStep(step - 1)} className="px-4 py-2 border border-gray-700 rounded">BACK</button>}
          {step < STEPS.length - 1
            ? <button type="button" onClick={() => setStep(step + 1)} className="flex-1 bg-blue-600 text-white font-bold py-2 rounded">NEXT</button>
            : <button type="button" onClick={submit} className="flex-1 bg-green-600 text-white font-bold py-2 rounded">{submitLabel}</button>}
          {step < STEPS.length - 1 && <button type="button" onClick={submit} className="px-4 py-2 border border-green-700 text-green-400 rounded text-xs">{submitLabel}</button>}
        </div>
      </div>
    </div>
  );
}
