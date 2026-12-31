// Country lookup from a free-text location, plus real recent leaders.
// Leaders are factual through 2026. Later years are predictions made by institutions.js.

const COUNTRIES = [
  ['Australia', /\baustralia\b|sydney|melbourne|brisbane|perth|new south wales|queensland|victoria,\s*australia/i],
  ['Georgia', /\brepublic of georgia\b|tbilisi|kutaisi/i],
  ['United States', /united states|\busa\b|\bus\b|america|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|\bgeorgia\b|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|denver|chicago|atlanta|portland|austin|boston|seattle|miami|houston|phoenix|philadelphia|los angeles|san francisco|las vegas|indianapolis/i],
  ['Canada', /\bcanada\b|toronto|vancouver|montreal|ottawa|calgary|quebec|ontario|alberta/i],
  ['United Kingdom', /united kingdom|\buk\b|england|scotland|\bwales\b|london|manchester|birmingham|glasgow|edinburgh|liverpool/i],
  ['Ireland', /\bireland\b|dublin|cork/i],
  ['New Zealand', /new zealand|auckland|wellington/i],
  ['Japan', /japan|tokyo|osaka|kyoto|sapporo|yokohama/i],
  ['China', /china|beijing|shanghai|shenzhen|guangzhou/i],
  ['South Korea', /korea|seoul|busan/i],
  ['India', /\bindia\b|delhi|mumbai|bangalore|bengaluru|kolkata|chennai|hyderabad/i],
  ['Pakistan', /pakistan|karachi|lahore|islamabad/i],
  ['Mexico', /mexico|guadalajara|monterrey/i],
  ['Brazil', /brazil|rio de janeiro|paulo|brasilia/i],
  ['Argentina', /argentina|buenos aires/i],
  ['Colombia', /colombia|bogota|medellin/i],
  ['Spain', /spain|madrid|barcelona|valencia|seville/i],
  ['Portugal', /portugal|lisbon|porto/i],
  ['France', /france|paris|lyon|marseille/i],
  ['Germany', /germany|berlin|munich|hamburg|frankfurt|cologne/i],
  ['Italy', /italy|rome|milan|naples|turin|florence/i],
  ['Netherlands', /netherlands|holland|amsterdam|rotterdam/i],
  ['Sweden', /sweden|stockholm|gothenburg/i],
  ['Norway', /norway|oslo|bergen/i],
  ['Poland', /poland|warsaw|krakow/i],
  ['Russia', /russia|moscow|petersburg/i],
  ['Ukraine', /ukraine|kyiv|kiev/i],
  ['Greece', /greece|athens/i],
  ['Turkey', /turkey|türkiye|istanbul|ankara/i],
  ['Egypt', /egypt|cairo|alexandria/i],
  ['Nigeria', /nigeria|lagos|abuja/i],
  ['Kenya', /kenya|nairobi|mombasa/i],
  ['South Africa', /south africa|johannesburg|cape town|durban|pretoria/i],
  ['Ghana', /ghana|accra/i],
  ['Ethiopia', /ethiopia|addis/i],
  ['Morocco', /morocco|casablanca|rabat|marrakech/i],
  ['Israel', /israel|tel aviv|jerusalem/i],
  ['Saudi Arabia', /saudi|riyadh|jeddah/i],
  ['United Arab Emirates', /emirates|dubai|abu dhabi/i],
  ['Iran', /iran|tehran/i],
  ['Indonesia', /indonesia|jakarta|bali/i],
  ['Philippines', /philippines|manila/i],
  ['Vietnam', /vietnam|hanoi|saigon|ho chi minh/i],
  ['Thailand', /thailand|bangkok/i]
];

const AUSTRALIA_EXPLICIT = /\baustralia\b|new south wales|queensland/i;

export function countryOf(location) {
  const text = String(location || '');
  const hits = COUNTRIES.filter(([, re]) => re.test(text)).map(([name]) => name);
  if (!hits.length) return null;
  if (hits[0] === 'Australia' && hits.length > 1 && !AUSTRALIA_EXPLICIT.test(text)) return hits.find(name => name !== 'Australia');
  return hits[0];
}

export function readYear(year, fallback = new Date().getFullYear()) {
  if (year === '' || year == null) return fallback;
  const y = Math.trunc(Number(year));
  return Number.isFinite(y) ? y : fallback;
}

// Head of state or government as of 2026. Used for 2015-2026 and as the baseline for predictions.
export const LEADERS_2026 = {
  'United States': { title: 'President', name: 'Donald Trump', system: 'federal presidential republic' },
  Canada: { title: 'Prime Minister', name: 'Mark Carney', system: 'federal parliamentary democracy' },
  'United Kingdom': { title: 'Prime Minister', name: 'Keir Starmer', system: 'parliamentary constitutional monarchy' },
  Ireland: { title: 'Taoiseach', name: 'Micheál Martin', system: 'parliamentary republic' },
  Australia: { title: 'Prime Minister', name: 'Anthony Albanese', system: 'federal parliamentary constitutional monarchy' },
  'New Zealand': { title: 'Prime Minister', name: 'Christopher Luxon', system: 'parliamentary constitutional monarchy' },
  Japan: { title: 'Prime Minister', name: 'Sanae Takaichi', system: 'parliamentary constitutional monarchy' },
  China: { title: 'President', name: 'Xi Jinping', system: 'one-party socialist republic' },
  'South Korea': { title: 'President', name: 'Lee Jae-myung', system: 'presidential republic' },
  India: { title: 'Prime Minister', name: 'Narendra Modi', system: 'federal parliamentary republic' },
  Pakistan: { title: 'Prime Minister', name: 'Shehbaz Sharif', system: 'federal parliamentary republic' },
  Mexico: { title: 'President', name: 'Claudia Sheinbaum', system: 'federal presidential republic' },
  Brazil: { title: 'President', name: 'Luiz Inácio Lula da Silva', system: 'federal presidential republic' },
  Argentina: { title: 'President', name: 'Javier Milei', system: 'federal presidential republic' },
  Colombia: { title: 'President', name: 'Gustavo Petro', system: 'presidential republic' },
  Spain: { title: 'Prime Minister', name: 'Pedro Sánchez', system: 'parliamentary constitutional monarchy' },
  Portugal: { title: 'Prime Minister', name: 'Luís Montenegro', system: 'semi-presidential republic' },
  France: { title: 'President', name: 'Emmanuel Macron', system: 'semi-presidential republic' },
  Germany: { title: 'Chancellor', name: 'Friedrich Merz', system: 'federal parliamentary republic' },
  Italy: { title: 'Prime Minister', name: 'Giorgia Meloni', system: 'parliamentary republic' },
  Netherlands: { title: 'Prime Minister', name: 'Rob Jetten', system: 'parliamentary constitutional monarchy' },
  Sweden: { title: 'Prime Minister', name: 'Ulf Kristersson', system: 'parliamentary constitutional monarchy' },
  Norway: { title: 'Prime Minister', name: 'Jonas Gahr Støre', system: 'parliamentary constitutional monarchy' },
  Poland: { title: 'Prime Minister', name: 'Donald Tusk', system: 'parliamentary republic' },
  Russia: { title: 'President', name: 'Vladimir Putin', system: 'federal semi-presidential republic' },
  Ukraine: { title: 'President', name: 'Volodymyr Zelenskyy', system: 'semi-presidential republic' },
  Greece: { title: 'Prime Minister', name: 'Kyriakos Mitsotakis', system: 'parliamentary republic' },
  Turkey: { title: 'President', name: 'Recep Tayyip Erdoğan', system: 'presidential republic' },
  Egypt: { title: 'President', name: 'Abdel Fattah el-Sisi', system: 'presidential republic' },
  Nigeria: { title: 'President', name: 'Bola Tinubu', system: 'federal presidential republic' },
  Kenya: { title: 'President', name: 'William Ruto', system: 'presidential republic' },
  'South Africa': { title: 'President', name: 'Cyril Ramaphosa', system: 'parliamentary republic' },
  Ghana: { title: 'President', name: 'John Mahama', system: 'presidential republic' },
  Ethiopia: { title: 'Prime Minister', name: 'Abiy Ahmed', system: 'federal parliamentary republic' },
  Morocco: { title: 'King', name: 'Mohammed VI', system: 'constitutional monarchy' },
  Israel: { title: 'Prime Minister', name: 'Benjamin Netanyahu', system: 'parliamentary republic' },
  'Saudi Arabia': { title: 'King', name: 'Salman bin Abdulaziz', system: 'absolute monarchy' },
  'United Arab Emirates': { title: 'President', name: 'Mohamed bin Zayed Al Nahyan', system: 'federal monarchy' },
  Iran: { title: 'Supreme Leader', name: 'Ali Khamenei', system: 'Islamic republic' },
  Indonesia: { title: 'President', name: 'Prabowo Subianto', system: 'presidential republic' },
  Philippines: { title: 'President', name: 'Ferdinand Marcos Jr.', system: 'presidential republic' },
  Vietnam: { title: 'General Secretary', name: 'Tô Lâm', system: 'one-party socialist republic' },
  Thailand: { title: 'Prime Minister', name: 'Anutin Charnvirakul', system: 'parliamentary constitutional monarchy' }
};

// Earlier US presidents by the year their term began. Other countries before 2015 get a described office, not an invented name.
export const US_PRESIDENTS = [
  [1789, 'George Washington'], [1797, 'John Adams'], [1801, 'Thomas Jefferson'], [1809, 'James Madison'], [1817, 'James Monroe'],
  [1825, 'John Quincy Adams'], [1829, 'Andrew Jackson'], [1837, 'Martin Van Buren'], [1841, 'William Henry Harrison'], [1841.3, 'John Tyler'],
  [1845, 'James K. Polk'], [1849, 'Zachary Taylor'], [1850, 'Millard Fillmore'], [1853, 'Franklin Pierce'], [1857, 'James Buchanan'],
  [1861, 'Abraham Lincoln'], [1865, 'Andrew Johnson'], [1869, 'Ulysses S. Grant'], [1877, 'Rutherford B. Hayes'], [1881, 'James A. Garfield'],
  [1881.7, 'Chester A. Arthur'], [1885, 'Grover Cleveland'], [1889, 'Benjamin Harrison'], [1893, 'Grover Cleveland'], [1897, 'William McKinley'],
  [1901, 'Theodore Roosevelt'], [1909, 'William Howard Taft'], [1913, 'Woodrow Wilson'], [1921, 'Warren G. Harding'], [1923, 'Calvin Coolidge'],
  [1929, 'Herbert Hoover'], [1933, 'Franklin D. Roosevelt'], [1945, 'Harry S. Truman'], [1953, 'Dwight D. Eisenhower'], [1961, 'John F. Kennedy'],
  [1963, 'Lyndon B. Johnson'], [1969, 'Richard Nixon'], [1974, 'Gerald Ford'], [1977, 'Jimmy Carter'], [1981, 'Ronald Reagan'],
  [1989, 'George H. W. Bush'], [1993, 'Bill Clinton'], [2001, 'George W. Bush'], [2009, 'Barack Obama'], [2017, 'Donald Trump'],
  [2021, 'Joe Biden'], [2025, 'Donald Trump']
];

export function usPresident(year) {
  if (year < 1789) return null;
  let name = null;
  US_PRESIDENTS.forEach(([start, n]) => { if (year >= start) name = n; });
  return name;
}

export const COUNTRY_NAMES = COUNTRIES.map(([name]) => name);
