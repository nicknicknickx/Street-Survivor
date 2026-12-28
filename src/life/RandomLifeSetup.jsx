import React, { useState } from 'react';
import { DEFAULT_PLACES } from './names.js';

const randomPlace = () => DEFAULT_PLACES[Math.floor(Math.random() * DEFAULT_PLACES.length)];

export default function RandomLifeSetup({ onStart, onCancel }) {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [location, setLocation] = useState(randomPlace);
  const parsed = parseInt(year.replace(/,/g, ''), 10);
  const valid = Number.isFinite(parsed) && Math.abs(parsed) <= 200000;

  const submit = (e) => {
    e.preventDefault();
    if (!valid) return;
    onStart({ year: parsed, location: location.trim() || randomPlace() });
  };

  const field = 'w-full bg-[#111827] border border-[#374151] p-2 text-white rounded mt-1';
  return (
    <div className="ss-flow min-h-screen w-full text-gray-300 p-4 flex items-center justify-center">
      <form onSubmit={submit} className="max-w-lg w-full bg-[#0a0a0c] border border-[#2a2d3d] p-6 shadow-2xl space-y-4">
        <div className="ss-flow-brand">
          <img src="/favicon.svg" alt="" />
          <div>
            <b>Lxfe</b>
            <span>Random life</span>
          </div>
        </div>
        <p className="text-sm text-gray-400">Choose when and where. Lxfe finds someone already living there and puts you in their shoes, right in the middle of their day.</p>
        <label className="block text-xs text-blue-400 font-bold">YEAR
          <input className={field} inputMode="numeric" value={year} onChange={e => setYear(e.target.value)} placeholder="2026, or -500 for 500 BCE" />
        </label>
        {!valid && <p className="text-xs text-red-400">Enter a year. Use a negative number for BCE.</p>}
        <label className="block text-xs text-blue-400 font-bold">LOCATION
          <div className="flex gap-2">
            <input className={field} value={location} onChange={e => setLocation(e.target.value)} placeholder="Any city or region" />
            <button type="button" onClick={() => setLocation(randomPlace())} className="mt-1 px-3 bg-gray-800 rounded text-xs text-gray-200">Shuffle</button>
          </div>
        </label>
        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onCancel} className="px-4 py-2 border border-gray-700 rounded">CANCEL</button>
          <button type="submit" disabled={!valid} className="flex-1 bg-blue-600 text-white font-bold py-2 rounded disabled:opacity-50">BEGIN LIFE</button>
        </div>
      </form>
    </div>
  );
}
