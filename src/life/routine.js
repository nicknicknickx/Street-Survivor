export const SHIFTS = {
  day: { start: 9, end: 17 },
  evening: { start: 15, end: 23 },
  night: { start: 22, end: 6 }
};

export function placeIn(place, region) {
  const base = String(place || '').trim();
  const area = String(region || '').trim();
  if (!area) return base;
  if (base.toLowerCase().includes(area.toLowerCase())) return base;
  return `${base.charAt(0).toUpperCase()}${base.slice(1)}, ${area}`;
}

function inWindow(hour, start, end) {
  return start <= end ? hour >= start && hour < end : hour >= start || hour < end;
}

export function isWorkDay(routine, date) {
  const day = date.getDay();
  return !(routine.daysOff || []).includes(day);
}

// Where a person is and what they are doing at a given moment.
export function routineAt(routine, date) {
  const hour = date.getHours();
  const { home, work, leisure, errand } = routine;
  const shift = SHIFTS[routine.shift] || SHIFTS.day;
  const working = !!work && isWorkDay(routine, date);

  if (routine.companionUntil && date.getTime() < routine.companionUntil) {
    return { place: routine.companionPlace, activity: routine.companionActivity, mood: 'Engaged', kind: 'together' };
  }

  const sleepStart = routine.shift === 'night' && work ? 8 : routine.shift === 'evening' && work ? 1 : 23;
  const sleepEnd = routine.shift === 'night' && work ? 15 : routine.shift === 'evening' && work ? 9 : 7;
  if (inWindow(hour, sleepStart, sleepEnd)) {
    return { place: home, activity: routine.homeless ? 'Trying to sleep rough' : 'Sleeping', mood: 'Asleep', kind: 'sleep' };
  }
  if (hour === sleepEnd) {
    return { place: home, activity: routine.homeless ? 'Packing up after a rough night' : 'Getting ready for the day', mood: 'Groggy', kind: 'home' };
  }
  if (working) {
    if (hour === (shift.start + 23) % 24) {
      return { place: routine.commutePlace || work, activity: `Heading to work, ${routine.commute || 'on the way'}`, mood: 'Rushed', kind: 'commute' };
    }
    if (inWindow(hour, shift.start, shift.end)) {
      const mid = (shift.start + 4) % 24;
      if (hour === mid) return { place: work, activity: 'Taking a meal break at work', mood: 'Relaxed', kind: 'break' };
      return { place: work, activity: `Working as ${article(routine.jobTitle)} ${routine.jobTitle}, ${routine.task}`, mood: 'Focused', kind: 'work' };
    }
    if (hour === shift.end) {
      return { place: errand || home, activity: 'Running an errand after work', mood: 'Tired', kind: 'errand' };
    }
  }
  if (!working && hour >= 10 && hour < 16) {
    if (routine.hustle) return { place: routine.hustlePlace || errand || leisure, activity: `Working a side hustle: ${routine.hustle}`, mood: 'Busy', kind: 'hustle' };
    if (routine.seeking) return { place: errand || leisure, activity: 'Looking for work', mood: 'Anxious', kind: 'errand' };
    return { place: leisure, activity: routine.leisureActivity || 'Enjoying some free time', mood: 'Content', kind: 'leisure' };
  }
  if (hour >= 17 && hour < 20 && routine.shift !== 'night') {
    return routine.social
      ? { place: leisure, activity: routine.leisureActivity || 'Spending the evening out', mood: 'Open', kind: 'leisure' }
      : { place: home, activity: routine.homeless ? 'Finding something to eat' : 'Making dinner', mood: 'Settled', kind: 'home' };
  }
  if (hour >= 12 && hour < 14) return { place: errand || home, activity: 'Grabbing a bite to eat', mood: 'Relaxed', kind: 'break' };
  return { place: home, activity: routine.homeActivity || 'Winding down at home', mood: 'Calm', kind: 'home' };
}

export function article(word) {
  return /^[aeiou]/i.test(String(word || '')) ? 'an' : 'a';
}

export function applyRoutine(npc, date) {
  const slot = routineAt(npc.routine, date);
  return {
    ...npc,
    current_location: slot.place,
    current_activity: slot.activity,
    mood: slot.mood,
    schedule_label: slot.kind,
    lastSeen: date.toISOString()
  };
}
