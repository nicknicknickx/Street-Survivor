import React from 'react';
import PersonRecord from '../world/PersonRecord.jsx';

function Section({ title, children }) {
  return (
    <section className="bg-gray-900 p-3 rounded border border-gray-800 text-xs space-y-1.5">
      <h3 className="text-[10px] text-amber-400 uppercase font-bold tracking-wider">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, value }) {
  if (value == null || value === '') return null;
  return <div className="text-gray-300"><span className="text-gray-500">{label}: </span>{value}</div>;
}

function Items({ items, empty = 'None recorded' }) {
  if (!items?.length) return <div className="text-gray-600">{empty}</div>;
  return <ul className="space-y-1">{items.map((t, i) => <li key={i} className="text-gray-300">• {t}</li>)}</ul>;
}

function amount(v, currency) {
  if (v == null) return null;
  const n = Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
  return currency && currency !== 'cash' ? `${n} ${currency}` : `$${n}`;
}

function People({ people, npcs, onOpen }) {
  if (!people?.length) return <div className="text-gray-600">None recorded</div>;
  return people.map(r => {
    const live = (npcs || []).find(n => String(n?.name).toLowerCase() === r.name.toLowerCase());
    return (
      <button key={r.name} type="button" onClick={() => onOpen(r.name)} className="w-full text-left bg-black/30 border border-gray-800 hover:border-blue-700 rounded p-2">
        <div className="flex justify-between gap-2">
          <span className={`font-bold ${live?.deceased ? 'text-red-400 line-through' : 'text-white'}`}>{r.name}</span>
          <span className="text-cyan-400 capitalize">{r.relation}</span>
        </div>
        <div className="text-gray-500 text-[10px]">{[r.age && `age ${r.age}`, r.occupation, r.howMet].filter(Boolean).join(' · ')}</div>
        {live && <div className="text-gray-400 text-[10px] mt-0.5">{live.deceased ? 'Deceased' : `${live.current_activity} · ${live.current_location}`}</div>}
      </button>
    );
  });
}

export default function LifeProfilePanel({ profile: p, npcs, onOpenPerson, record }) {
  const cur = p.finances?.currency;
  const year = (y) => (y < 0 ? `${Math.abs(y)} BCE` : y);
  return (
    <div className="space-y-3" data-life-profile>
      {p.legacy && <p className="text-[11px] text-gray-500">This life was created without a full Lxfe profile. Showing what is known.</p>}
      <PersonRecord record={record || p.personRecord} />
      <Section title="Overview">
        {p.summary && <p className="text-gray-200 leading-relaxed">{p.summary}</p>}
        <Row label="Age" value={p.identity?.age} />
        <Row label="Gender" value={p.identity?.gender} />
        <Row label="Born in" value={p.identity?.birthplace} />
        <Row label="Education" value={p.identity?.education} />
        <Row label="Relationship" value={p.relationshipStatus} />
        <Row label="Personality" value={p.personality} />
        <Row label="Likes" value={p.likes?.join(', ')} />
        <Row label="Dislikes" value={p.dislikes?.join(', ')} />
      </Section>
      <Section title="Work">
        {p.job ? (
          <>
            <Row label="Job" value={p.job.title} />
            <Row label="Workplace" value={p.job.workplace} />
            <Row label="Shift" value={p.job.shift} />
            <Row label="Years there" value={p.job.years} />
            <Row label="Feeling" value={p.job.satisfaction} />
          </>
        ) : <Row label="Job" value={p.employment || 'Not recorded'} />}
        <Row label="Hustle" value={p.hustle ? `${p.hustle.activity}${p.hustle.hoursPerWeek ? ` (${p.hustle.hoursPerWeek} h/week)` : ''}` : 'None'} />
      </Section>
      <Section title="Housing">
        {p.housing ? (
          <>
            <Row label="Status" value={p.housing.status} />
            <Row label="Home" value={p.housing.place} />
            <Row label="Lives with" value={p.housing.livesWith?.join(', ')} />
          </>
        ) : <div className="text-gray-600">Not recorded</div>}
      </Section>
      <Section title="Finances">
        <Row label="Standing" value={p.finances?.standing} />
        <Row label="Cash on hand" value={amount(p.finances?.cashOnHand, cur)} />
        <Row label="Monthly income" value={amount(p.finances?.monthlyIncome, cur)} />
        <Row label="Monthly expenses" value={amount(p.finances?.monthlyExpenses, cur)} />
        <Row label="Savings" value={amount(p.finances?.savings, cur)} />
        <Row label="Debt" value={amount(p.finances?.debt, cur)} />
      </Section>
      <Section title="Health and addiction">
        <Row label="Conditions" value={p.health?.conditions?.length ? p.health.conditions.join(', ') : 'None'} />
        <Row label="Fitness" value={p.health?.fitness} />
        <Row label="Mental" value={p.health?.mentalStatus} />
        <Row label="Addiction" value={p.addictions?.length ? p.addictions.map(a => `${a.substance} (${a.status}${a.severity ? `, ${a.severity}` : ''})`).join(', ') : 'None'} />
      </Section>
      <Section title="Family"><People people={p.family} npcs={npcs} onOpen={onOpenPerson} /></Section>
      <Section title="Friends">
        <People people={p.friends} npcs={npcs} onOpen={onOpenPerson} />
        <Row label="Known relationships" value={p.relationshipsNote} />
      </Section>
      <Section title="Skills"><Items items={(p.skills || []).map(s => `${s.name}${s.level ? ` · ${s.level}` : ''}`)} /></Section>
      <Section title="Goals"><Items items={p.goals} /></Section>
      <Section title="Secrets"><Items items={p.secrets} /></Section>
      <Section title="History"><Items items={(p.history || []).map(h => `${year(h.year)}: ${h.event}`)} /></Section>
    </div>
  );
}
