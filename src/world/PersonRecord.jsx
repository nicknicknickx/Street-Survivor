import React from 'react';

function Row({ label, value }) {
  if (value == null || value === '' || (Array.isArray(value) && !value.length)) return null;
  return <div className="text-gray-300"><span className="text-gray-500">{label}: </span>{Array.isArray(value) ? value.join(', ') : value}</div>;
}

export default function PersonRecord({ record: r }) {
  if (!r) return null;
  const f = r.favorites || {};
  const rec = r.criminalRecord || { status: 'none', entries: [] };
  return (
    <div className="bg-gray-900 p-3 rounded border border-gray-800 text-xs space-y-1" data-person-record>
      <div className="text-[10px] text-amber-400 uppercase font-bold">Who they are</div>
      <Row label={r.idLabel} value={r.idNumber || 'none issued'} />
      <Row label="Attitude" value={r.attitude} />
      <Row label="Temperament" value={r.temperament} />
      <Row label="Demeanor" value={r.demeanor} />
      <Row label="Sexuality" value={r.sexuality} />
      <Row label="Values" value={r.values} />
      <Row label="Habits" value={r.habits} />
      <Row label="Quirk" value={r.quirk} />
      <Row label="Birthday" value={r.birthday} />
      <Row label="Favorites" value={[f.food && `food ${f.food}`, f.drink && `drink ${f.drink}`, f.music && `music ${f.music}`, f.pastime && `pastime ${f.pastime}`, f.color && `color ${f.color}`, f.season && `season ${f.season}`].filter(Boolean).join(' · ')} />
      <Row label="Criminal record" value={rec.entries?.length ? rec.entries.map(e => `${e.year}: ${e.offense} (${e.outcome})`).join('; ') : 'No record'} />
    </div>
  );
}
