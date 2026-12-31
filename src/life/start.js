import { generateLife } from './generate.js';
import { addictionLabels, lifeSuggestions, startCommand } from './profile.js';
import { institutionsFor } from '../world/institutions.js';

export function buildRandomLifeStart(options) {
  const { profile, people, when, items } = generateLife(options);
  const id = profile.identity;
  const occupation = profile.job?.title || (profile.employment === 'retired' ? 'Retired' : 'Unemployed');
  const activeAddiction = profile.addictions.find(a => a.status !== 'recovering');
  const charData = {
    firstName: id.firstName,
    lastName: id.lastName,
    age: id.age,
    gender: id.gender,
    pronouns: id.pronouns,
    dob: id.dob,
    education: id.education,
    occupation,
    backgroundId: occupation,
    backgroundDetails: profile.summary,
    backstory: profile.summary,
    appearance: profile.appearance,
    clothing: profile.clothing,
    personality: profile.personality,
    likes: profile.likes,
    dislikes: profile.dislikes,
    home: profile.housing.place,
    mood: profile.moment.mood,
    current_activity: profile.moment.activity,
    liveBio: `${id.firstName} is at ${profile.moment.location}: ${profile.moment.activity}.`,
    year: profile.world.year,
    location: profile.moment.location,
    money: profile.finances.cashOnHand,
    lifeProfile: profile,
    personRecord: profile.personRecord,
    idLabel: profile.personRecord?.idLabel,
    ssn: profile.personRecord?.idNumber || '',
    demeanor: profile.personRecord?.demeanor
  };
  const hardship = profile.situation === 'hardship';
  return {
    profile,
    charData,
    people,
    when,
    items,
    stats: {
      hp: profile.health.hp,
      maxHp: 100,
      hunger: hardship ? 55 : 25,
      thirst: hardship ? 45 : 20,
      high: activeAddiction && activeAddiction.severity === 'severe' ? 20 : 0,
      heat: 0,
      money: profile.finances.cashOnHand,
      rep: 0
    },
    healthData: {
      physical: [],
      mental: profile.health.mental,
      mental_status: profile.health.mentalStatus,
      addictions: addictionLabels(profile),
      conditions: profile.health.conditions
    },
    skills: profile.skills,
    diary: profile.history.slice(-3).reverse().map(h => ({ time: String(h.year), text: h.event })),
    contextPrompts: lifeSuggestions(charData, profile.moment.location),
    worldSettings: {
      year: profile.world.year,
      startingLocation: profile.world.location,
      techLevel: profile.world.era,
      tone: 'realistic',
      worldLore: '',
      localLore: '',
      institutions: institutionsFor({ year: profile.world.year, location: profile.world.location })
    },
    command: startCommand(profile)
  };
}

// Replace the generic phone contacts with the person's real family and friends.
export function personalizePhone(phone, profile, numberFor) {
  const people = [...profile.family, ...profile.friends];
  const contactBook = people.map((p, i) => ({ name: p.name, number: numberFor(p.name, i) }));
  const messages = {};
  people.slice(0, 3).forEach((p, i) => {
    const lines = [
      `Are you free later this week?`,
      `Thinking of you. How's everything going?`,
      `Don't forget what we talked about.`
    ];
    messages[p.name] = [{ sender: 'them', text: lines[i % lines.length], time: i === 0 ? 'Today' : 'Yesterday' }];
  });
  const owner = `${profile.identity.firstName} ${profile.identity.lastName}`;
  const social = phone.socialProfiles?.[owner];
  return {
    ...phone,
    owner,
    contactBook,
    contacts: contactBook.map(c => c.name),
    messages,
    callLogs: contactBook.slice(0, 2).map((c, i) => ({
      type: i ? 'Outgoing' : 'Incoming', caller: c.name, target: c.name, number: c.number,
      summary: i ? `You called ${c.name}.` : `${c.name} called to check in.`, topic: i ? 'Outgoing' : 'Incoming',
      time: 'Yesterday', duration_minutes: 4
    })),
    voicemails: [],
    socialPosts: [],
    echoFeed: [],
    socialProfiles: social ? { [owner]: { ...social, bio: profile.summary, friends: profile.friends.map(f => f.name), location: profile.world.location, posts: [] } } : {},
    notes: profile.goals.slice(0, 2).map((g, i) => ({ id: i + 1, text: g, time: 'saved' }))
  };
}
