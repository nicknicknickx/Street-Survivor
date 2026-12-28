const REGIONS = [
  {
    id: 'east-asia',
    match: /japan|tokyo|osaka|kyoto|china|beijing|shanghai|korea|seoul|taiwan|taipei|hong kong/i,
    female: ['Mei', 'Yuna', 'Hana', 'Lin', 'Aiko', 'Sora', 'Mina', 'Jia', 'Emi', 'Rin', 'Yoko', 'Lan', 'Nari', 'Keiko', 'Xiu', 'Haru'],
    male: ['Kenji', 'Wei', 'Jun', 'Hiro', 'Minho', 'Tao', 'Ren', 'Daichi', 'Hao', 'Jin', 'Kaito', 'Bo', 'Satoshi', 'Liang', 'Hyun', 'Akira'],
    last: ['Tanaka', 'Chen', 'Kim', 'Sato', 'Wang', 'Lee', 'Ito', 'Zhang', 'Choi', 'Mori', 'Liu', 'Han', 'Abe', 'Huang', 'Yoon', 'Kato', 'Zhao', 'Seo']
  },
  {
    id: 'south-asia',
    match: /india|delhi|mumbai|bangalore|bengaluru|kolkata|chennai|pakistan|lahore|karachi|nepal|bangladesh|dhaka|sri lanka/i,
    female: ['Priya', 'Anika', 'Meera', 'Kavya', 'Diya', 'Nisha', 'Asha', 'Riya', 'Sana', 'Pooja', 'Isha', 'Tara', 'Leela', 'Zoya', 'Maya', 'Sita'],
    male: ['Arjun', 'Rohan', 'Vikram', 'Amit', 'Kiran', 'Rahul', 'Dev', 'Imran', 'Nikhil', 'Sanjay', 'Aditya', 'Ravi', 'Faisal', 'Kabir', 'Anil', 'Varun'],
    last: ['Sharma', 'Patel', 'Iyer', 'Khan', 'Nair', 'Gupta', 'Rao', 'Das', 'Mehta', 'Joshi', 'Reddy', 'Bose', 'Malik', 'Kapoor', 'Verma', 'Shah', 'Menon', 'Ali']
  },
  {
    id: 'latin',
    match: /mexico|spain|madrid|barcelona|brazil|\brio\b|paulo|argentina|buenos|colombia|bogota|peru|lima|chile|santiago|cuba|havana|portugal|lisbon|venezuela|ecuador/i,
    female: ['Lucia', 'Carmen', 'Sofia', 'Valeria', 'Isabel', 'Elena', 'Camila', 'Rosa', 'Paula', 'Ines', 'Marta', 'Ana', 'Beatriz', 'Julia', 'Clara', 'Teresa'],
    male: ['Diego', 'Mateo', 'Carlos', 'Javier', 'Luis', 'Pablo', 'Rafael', 'Miguel', 'Andres', 'Hugo', 'Tomas', 'Pedro', 'Bruno', 'Jorge', 'Sergio', 'Ivan'],
    last: ['Garcia', 'Lopez', 'Silva', 'Torres', 'Ramos', 'Costa', 'Mendez', 'Ortiz', 'Vargas', 'Reyes', 'Castro', 'Flores', 'Moreno', 'Santos', 'Ruiz', 'Navarro', 'Diaz', 'Herrera']
  },
  {
    id: 'africa',
    match: /nigeria|lagos|kenya|nairobi|ghana|accra|ethiopia|addis|africa|johannesburg|cape town|senegal|dakar|uganda|tanzania|zimbabwe/i,
    female: ['Amara', 'Zainab', 'Nia', 'Abena', 'Wanjiru', 'Thandi', 'Adaeze', 'Fatou', 'Imani', 'Ngozi', 'Ama', 'Lerato', 'Sade', 'Efua', 'Kemi', 'Ayo'],
    male: ['Kwame', 'Chidi', 'Tunde', 'Kofi', 'Juma', 'Sipho', 'Emeka', 'Musa', 'Kato', 'Obi', 'Thabo', 'Yaw', 'Idris', 'Baraka', 'Femi', 'Jabari'],
    last: ['Okafor', 'Mensah', 'Otieno', 'Dlamini', 'Adeyemi', 'Nkosi', 'Diop', 'Mwangi', 'Asante', 'Bello', 'Kamau', 'Moyo', 'Eze', 'Owusu', 'Ndlovu', 'Achieng', 'Sarr', 'Kone']
  },
  {
    id: 'mena',
    match: /egypt|cairo|morocco|turkey|istanbul|iran|tehran|dubai|arabia|riyadh|jordan|amman|lebanon|beirut|iraq|baghdad|syria|tunisia|israel|qatar/i,
    female: ['Layla', 'Yasmin', 'Noor', 'Salma', 'Amira', 'Dina', 'Rania', 'Farah', 'Leila', 'Huda', 'Mariam', 'Sara', 'Elif', 'Nadia', 'Rima', 'Zeina'],
    male: ['Omar', 'Karim', 'Yusuf', 'Tariq', 'Samir', 'Hassan', 'Amir', 'Khalid', 'Emre', 'Nabil', 'Rami', 'Ziad', 'Fadi', 'Bilal', 'Adel', 'Sami'],
    last: ['Haddad', 'Nasser', 'Mansour', 'Aziz', 'Kaya', 'Saleh', 'Rahimi', 'Darwish', 'Hamdan', 'Yilmaz', 'Farouk', 'Khoury', 'Demir', 'Abbas', 'Najjar', 'Saad', 'Qureshi', 'Bakr']
  },
  {
    id: 'europe',
    match: /france|paris|germany|berlin|italy|rome|milan|poland|warsaw|russia|moscow|sweden|norway|netherlands|amsterdam|greece|athens|austria|vienna|czech|prague|europe/i,
    female: ['Anna', 'Elise', 'Greta', 'Chiara', 'Ingrid', 'Mila', 'Sophie', 'Lena', 'Freya', 'Olga', 'Marta', 'Nina', 'Eva', 'Hanna', 'Iris', 'Katya'],
    male: ['Lukas', 'Pierre', 'Marco', 'Erik', 'Piotr', 'Dmitri', 'Lars', 'Nikos', 'Felix', 'Jonas', 'Matteo', 'Henri', 'Oskar', 'Anton', 'Emil', 'Stefan'],
    last: ['Muller', 'Rossi', 'Dubois', 'Novak', 'Larsen', 'Petrov', 'Bianchi', 'Schmidt', 'Moreau', 'Kowalski', 'Berg', 'Fischer', 'Conti', 'Jansen', 'Lindqvist', 'Weber', 'Laurent', 'Pappas']
  },
  {
    id: 'anglo',
    match: /.*/,
    female: ['Maya', 'Hannah', 'Grace', 'Nora', 'Olivia', 'Chloe', 'Ruby', 'Leah', 'Tessa', 'Jade', 'Elena', 'Claire', 'Imani', 'Rosa', 'Willa', 'Dana', 'Brooke', 'Keisha'],
    male: ['Marcus', 'Owen', 'Caleb', 'Ethan', 'Jonah', 'Miles', 'Theo', 'Andre', 'Lucas', 'Isaac', 'Grant', 'Desmond', 'Felix', 'Julian', 'Reid', 'Malik', 'Simon', 'Victor'],
    last: ['Bennett', 'Carter', 'Hughes', 'Morales', 'Nguyen', 'Foster', 'Reyes', 'Brooks', 'Coleman', 'Hayes', 'Patel', 'Sullivan', 'Walsh', 'Turner', 'Kim', 'Ortiz', 'Fletcher', 'Dawson', 'Price', 'Holloway']
  }
];

const ANCIENT = {
  female: ['Livia', 'Aurelia', 'Thalia', 'Nefra', 'Ione', 'Mira', 'Selene', 'Talia', 'Anu', 'Klea', 'Dara', 'Eshna', 'Lyra', 'Nara', 'Iset', 'Rhea'],
  male: ['Gaius', 'Titus', 'Darius', 'Kian', 'Arun', 'Taren', 'Nikos', 'Oren', 'Soren', 'Cassius', 'Idan', 'Varo', 'Menes', 'Talos', 'Eran', 'Lykos'],
  last: ['Varro', 'Cassia', 'Theron', 'Ankar', 'Demas', 'Rashu', 'Kallis', 'Orsen', 'Merin', 'Tavik', 'Solon', 'Iskar', 'Venn', 'Aurel', 'Doran', 'Kesh', 'Nabu', 'Saren']
};

export const DEFAULT_PLACES = [
  'Denver, Colorado', 'Chicago, Illinois', 'Atlanta, Georgia', 'Portland, Oregon', 'Austin, Texas',
  'Toronto, Canada', 'Manchester, England', 'Melbourne, Australia', 'Lisbon, Portugal', 'Osaka, Japan',
  'Lagos, Nigeria', 'Mumbai, India', 'Mexico City, Mexico', 'Berlin, Germany', 'Cairo, Egypt', 'Nairobi, Kenya'
];

export function namePool(location, year) {
  const region = REGIONS.find(r => r.match.test(String(location || '')));
  if (year < 1000 && region.id === 'anglo') return ANCIENT;
  return region;
}

export function createNamer(rng, location, year) {
  const pool = namePool(location, year);
  const usedFirst = new Set();
  const usedFull = new Set();
  return {
    lastName: () => rng.pick(pool.last),
    person(gender, familyName) {
      const firsts = gender === 'woman' ? pool.female : pool.male;
      let free = firsts.filter(f => !usedFirst.has(f));
      if (!free.length) free = [...pool.female, ...pool.male].filter(f => !usedFirst.has(f));
      const firstName = free.length ? rng.pick(free) : rng.pick(firsts);
      let lastName = familyName || rng.pick(pool.last);
      let guard = 0;
      while (usedFull.has(`${firstName} ${lastName}`) && guard++ < 20) lastName = rng.pick(pool.last);
      usedFirst.add(firstName);
      usedFull.add(`${firstName} ${lastName}`);
      return { firstName, lastName, name: `${firstName} ${lastName}` };
    }
  };
}
