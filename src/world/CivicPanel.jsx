import React from 'react';

export default function CivicPanel({ institutions: inst }) {
  if (!inst) return <div className="p-4 text-sm text-gray-500">No civic record for this world yet.</div>;
  const leader = inst.government?.leader || {};
  return (
    <div className="p-4 space-y-3 text-xs" data-civic-panel>
      {inst.predicted && <p className="text-amber-300">This year is in the future. Institutions and laws below are reasoned predictions.</p>}
      <section className="bg-gray-900 border border-gray-800 rounded p-3 space-y-1">
        <h3 className="text-[10px] text-amber-400 uppercase font-bold">Government</h3>
        <div className="text-gray-300">{inst.location}{inst.country !== 'unspecified' ? ` · ${inst.country}` : ''} · {inst.year < 0 ? `${-inst.year} BCE` : inst.year}</div>
        <div className="text-gray-300">System: {inst.government?.system}</div>
        <div className="text-gray-300">{leader.title}: <span className="text-white font-bold">{leader.name}</span></div>
        {leader.note && <div className="text-gray-500">{leader.note}</div>}
      </section>
      <section className="bg-gray-900 border border-gray-800 rounded p-3 space-y-1">
        <h3 className="text-[10px] text-amber-400 uppercase font-bold">Police and military</h3>
        <div className="text-gray-300">Police: {inst.police?.name}{inst.police?.armed ? ' (armed)' : ''}</div>
        {inst.police?.note && <div className="text-gray-500">{inst.police.note}</div>}
        <div className="text-gray-300">Military: {inst.military?.name}{inst.military?.conscription ? ' · conscription' : ''}</div>
      </section>
      <section className="bg-gray-900 border border-gray-800 rounded p-3 space-y-1">
        <h3 className="text-[10px] text-amber-400 uppercase font-bold">Laws</h3>
        {inst.laws?.map((l, i) => <div key={`${l.topic}-${i}`} className="text-gray-300"><span className="text-gray-500 capitalize">{l.topic}: </span>{l.rule}</div>)}
      </section>
      <section className="bg-gray-900 border border-gray-800 rounded p-3 space-y-1">
        <h3 className="text-[10px] text-amber-400 uppercase font-bold">Economy</h3>
        <div className="text-gray-300">Money: {inst.economy?.currency}</div>
        <div className="text-gray-300">Conditions: {inst.economy?.conditions}</div>
      </section>
    </div>
  );
}
