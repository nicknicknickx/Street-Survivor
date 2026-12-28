const job = (title, workplace, skill, pay, shift = 'day', task = 'handling the day’s work') => ({ title, workplace, skill, pay, shift, task });

const ERAS = [
  {
    id: 'prehistoric', until: -3000, money: 0.02, currency: 'trade goods',
    jobs: [
      job('Hunter', 'the hunting grounds', 'Tracking', 2, 'day', 'following fresh tracks through the brush'),
      job('Gatherer', 'the river flats', 'Foraging', 1, 'day', 'sorting roots and berries into a basket'),
      job('Toolmaker', 'the knapping stones', 'Flint Knapping', 2, 'day', 'shaping a new blade from flint'),
      job('Healer', 'the healing shelter', 'Herbalism', 2, 'day', 'grinding herbs for a poultice'),
      job('Fisher', 'the riverbank', 'Fishing', 1, 'day', 'mending a woven net'),
      job('Storykeeper', 'the gathering fire', 'Storytelling', 2, 'evening', 'retelling an old tale to the group'),
      job('Hide Worker', 'the tanning racks', 'Leatherwork', 1, 'day', 'scraping a stretched hide')
    ],
    hustles: ['trading carved bone beads', 'sharing surplus dried fish', 'mending other people’s tools'],
    homes: { own: 'a sturdy family shelter', rent: 'a shared longhouse', shared: 'a crowded camp shelter', none: 'the edge of camp' },
    places: ['the gathering fire', 'the riverbank', 'the spring', 'the lookout hill', 'the drying racks'],
    likes: ['smoked fish', 'warm fires', 'river swimming', 'carved beads', 'old songs', 'honey', 'clear nights', 'dogs'],
    dislikes: ['cold rain', 'spoiled meat', 'loud arguments', 'long winters', 'biting insects', 'being left out'],
    clothing: ['a stitched hide wrap', 'a fur cloak over woven fibers', 'a leather tunic and soft boots'],
    addictions: ['fermented honey drink', 'chewing root'],
    education: ['taught by elders', 'learned by watching', 'apprenticed to a skilled elder'],
    items: ['Flint Scraper', 'Woven Pouch', 'Dried Meat', 'Water Gourd'],
    commute: 'walking the trail'
  },
  {
    id: 'ancient', until: 500, money: 0.05, currency: 'coins',
    jobs: [
      job('Potter', 'the pottery workshop', 'Pottery', 2, 'day', 'centering clay on the wheel'),
      job('Farmer', 'the outer fields', 'Farming', 1, 'day', 'tending rows of barley'),
      job('Scribe', 'the record house', 'Writing', 3, 'day', 'copying a ledger of grain tallies'),
      job('Merchant', 'the market square', 'Bargaining', 3, 'day', 'haggling over a bolt of dyed cloth'),
      job('Smith', 'the forge', 'Metalwork', 2, 'day', 'hammering a glowing piece of bronze'),
      job('Weaver', 'the weaving house', 'Weaving', 1, 'day', 'threading a new pattern on the loom'),
      job('Physician', 'the healing house', 'Healing', 3, 'day', 'examining a patient’s wound'),
      job('Laborer', 'the building site', 'Masonry', 1, 'day', 'hauling cut stone'),
      job('Guard', 'the gatehouse', 'Watchfulness', 2, 'night', 'keeping watch over the gate'),
      job('Baker', 'the bakehouse', 'Baking', 2, 'day', 'pulling flatbreads from the oven')
    ],
    hustles: ['selling extra bread at the market', 'carrying messages for coin', 'repairing sandals', 'lending small sums'],
    homes: { own: 'a courtyard house', rent: 'a rented upper room', shared: 'a shared tenement room', none: 'the temple steps' },
    places: ['the market square', 'the public baths', 'the temple courtyard', 'the well', 'the tavern'],
    likes: ['fresh figs', 'warm bread', 'music at dusk', 'the baths', 'spiced wine', 'storytelling', 'horses', 'honey cakes'],
    dislikes: ['tax collectors', 'crowded markets', 'summer heat', 'gossip', 'stale water', 'early mornings'],
    clothing: ['a belted linen tunic', 'a wool cloak and sandals', 'a dyed robe with a leather belt'],
    addictions: ['wine', 'poppy resin', 'dice games'],
    education: ['taught at home', 'apprenticed in a trade', 'schooled by a tutor', 'no formal schooling'],
    items: ['Coin Pouch', 'Clay Water Flask', 'Flatbread', 'Bronze Comb'],
    commute: 'walking the road'
  },
  {
    id: 'medieval', until: 1500, money: 0.06, currency: 'coins',
    jobs: [
      job('Blacksmith', 'the smithy', 'Metalwork', 2, 'day', 'shaping a horseshoe at the anvil'),
      job('Farmer', 'the village fields', 'Farming', 1, 'day', 'mending a fence along the field'),
      job('Innkeeper', 'the inn', 'Hospitality', 2, 'evening', 'pouring ale for tired travelers'),
      job('Weaver', 'the weaving loft', 'Weaving', 1, 'day', 'working the loom on a length of wool'),
      job('Merchant', 'the market square', 'Bargaining', 3, 'day', 'weighing out spices for a customer'),
      job('Carpenter', 'the carpenter’s yard', 'Woodwork', 2, 'day', 'planing a beam'),
      job('Herbalist', 'the herb shop', 'Herbalism', 2, 'day', 'hanging bundles of herbs to dry'),
      job('Clerk', 'the counting house', 'Bookkeeping', 3, 'day', 'adding up the week’s accounts'),
      job('Cook', 'the cookhouse', 'Cooking', 1, 'day', 'stirring a large pot of stew'),
      job('Night Watch', 'the watch post', 'Watchfulness', 1, 'night', 'walking the night rounds')
    ],
    hustles: ['brewing ale to sell', 'mending clothes for neighbors', 'selling eggs at market', 'playing music at the inn'],
    homes: { own: 'a timber cottage', rent: 'a rented room above a shop', shared: 'a shared lodging house', none: 'the almshouse doorway' },
    places: ['the market square', 'the inn', 'the chapel yard', 'the mill', 'the village green'],
    likes: ['fresh bread', 'fiddle music', 'warm ale', 'market days', 'gardening', 'dogs', 'roasted chestnuts', 'quiet evenings'],
    dislikes: ['muddy roads', 'tithes', 'crowds', 'cold mornings', 'boasting', 'spoiled grain'],
    clothing: ['a wool tunic and hood', 'a linen shirt and leather jerkin', 'a long wool dress with an apron'],
    addictions: ['ale', 'wine', 'dice games'],
    education: ['taught at home', 'guild apprenticeship', 'schooled by clergy', 'no formal schooling'],
    items: ['Coin Purse', 'Bread Loaf', 'Water Skin', 'Iron Spoon'],
    commute: 'walking the lane'
  },
  {
    id: 'early-modern', until: 1800, money: 0.08, currency: 'coins',
    jobs: [
      job('Printer', 'the print shop', 'Printing', 2, 'day', 'setting type for a new pamphlet'),
      job('Tailor', 'the tailor’s shop', 'Sewing', 2, 'day', 'pinning the hem of a coat'),
      job('Merchant', 'the trading house', 'Bargaining', 3, 'day', 'checking a shipment against its invoice'),
      job('Farmer', 'the farmstead', 'Farming', 1, 'day', 'bringing in the harvest'),
      job('Apothecary', 'the apothecary', 'Herbalism', 3, 'day', 'measuring powders on a brass scale'),
      job('Teacher', 'the schoolhouse', 'Teaching', 2, 'day', 'writing a lesson on the slate'),
      job('Sailor', 'the harbor', 'Seamanship', 1, 'day', 'coiling rope on the dock'),
      job('Servant', 'the manor house', 'Housekeeping', 1, 'day', 'polishing the silver'),
      job('Tavern Keeper', 'the tavern', 'Hospitality', 2, 'evening', 'serving supper to regulars'),
      job('Cooper', 'the cooperage', 'Woodwork', 2, 'day', 'fitting staves into a barrel')
    ],
    hustles: ['taking in laundry', 'writing letters for hire', 'selling candles', 'playing cards for stakes'],
    homes: { own: 'a brick townhouse', rent: 'rented lodgings', shared: 'a shared boarding room', none: 'the parish poorhouse steps' },
    places: ['the coffeehouse', 'the market square', 'the churchyard', 'the harbor', 'the tavern'],
    likes: ['strong coffee', 'new pamphlets', 'music', 'card games', 'roast dinners', 'gardening', 'letters from afar', 'horses'],
    dislikes: ['debts', 'gossip', 'damp weather', 'crowded streets', 'pompous officials', 'early rising'],
    clothing: ['a wool waistcoat and breeches', 'a linen blouse and long skirt', 'a plain work coat and boots'],
    addictions: ['gin', 'tobacco', 'gambling'],
    education: ['grammar school', 'apprenticeship', 'taught at home', 'no formal schooling'],
    items: ['Coin Purse', 'Pocket Comb', 'Bread Roll', 'Handkerchief'],
    commute: 'walking through town'
  },
  {
    id: 'industrial', until: 1920, money: 0.1, currency: 'cash',
    jobs: [
      job('Mill Worker', 'the textile mill', 'Machine Work', 1, 'day', 'tending a rattling loom'),
      job('Shopkeeper', 'the general store', 'Retail', 2, 'day', 'restocking shelves behind the counter'),
      job('Teacher', 'the schoolhouse', 'Teaching', 2, 'day', 'marking a stack of slates'),
      job('Clerk', 'the railway office', 'Bookkeeping', 2, 'day', 'filing freight manifests'),
      job('Nurse', 'the infirmary', 'Nursing', 2, 'night', 'checking on patients along the ward'),
      job('Carpenter', 'the carpentry shop', 'Woodwork', 2, 'day', 'fitting a window frame'),
      job('Dressmaker', 'the dressmaker’s', 'Sewing', 1, 'day', 'stitching a sleeve'),
      job('Banker', 'the savings bank', 'Finance', 4, 'day', 'reviewing a loan application'),
      job('Dockhand', 'the docks', 'Hauling', 1, 'day', 'unloading crates from a ship'),
      job('Reporter', 'the newspaper office', 'Writing', 2, 'day', 'drafting tomorrow’s column'),
      job('Farmer', 'the family farm', 'Farming', 1, 'day', 'feeding the livestock')
    ],
    hustles: ['taking in mending', 'selling newspapers', 'odd carpentry jobs', 'playing piano at the saloon'],
    homes: { own: 'a modest family house', rent: 'a rented flat', shared: 'a boardinghouse room', none: 'the mission shelter' },
    places: ['the train station', 'the corner saloon', 'the public park', 'the general store', 'the music hall'],
    likes: ['strong tea', 'dime novels', 'brass bands', 'Sunday picnics', 'fresh pie', 'card games', 'the seaside', 'dogs'],
    dislikes: ['soot', 'long shifts', 'gossip', 'cold rain', 'crowded trams', 'late wages'],
    clothing: ['a wool coat and flat cap', 'a high-collared blouse and skirt', 'work overalls and boots'],
    addictions: ['whiskey', 'tobacco', 'laudanum', 'gambling'],
    education: ['common school', 'trade apprenticeship', 'college', 'little schooling'],
    items: ['Wallet', 'Pocket Watch', 'Sandwich', 'House Key'],
    commute: 'riding the tram'
  },
  {
    id: 'mid-century', until: 1980, money: 0.25, currency: 'cash',
    jobs: [
      job('Factory Worker', 'the assembly plant', 'Machine Work', 2, 'day', 'fitting parts on the assembly line'),
      job('Secretary', 'the insurance office', 'Typing', 2, 'day', 'typing up a stack of letters'),
      job('Teacher', 'the high school', 'Teaching', 2, 'day', 'grading papers at a desk'),
      job('Mechanic', 'the service garage', 'Auto Repair', 2, 'day', 'replacing a worn fan belt'),
      job('Nurse', 'the general hospital', 'Nursing', 2, 'night', 'making rounds on the ward'),
      job('Diner Server', 'the corner diner', 'Hospitality', 1, 'evening', 'carrying plates to a booth'),
      job('Accountant', 'the accounting firm', 'Bookkeeping', 3, 'day', 'balancing a client’s books'),
      job('Shop Owner', 'the hardware store', 'Retail', 3, 'day', 'helping a customer find the right bolts'),
      job('Postal Carrier', 'the post office', 'Route Planning', 2, 'day', 'sorting the morning mail'),
      job('Musician', 'the jazz club', 'Music', 1, 'evening', 'running through a set before the show'),
      job('Cab Driver', 'the cab stand', 'Driving', 1, 'night', 'waiting for the next fare')
    ],
    hustles: ['fixing radios on weekends', 'selling homemade preserves', 'playing gigs at the club', 'running numbers'],
    homes: { own: 'a suburban house', rent: 'a rented apartment', shared: 'a shared rooming house', none: 'the downtown shelter' },
    places: ['the corner diner', 'the movie theater', 'the public park', 'the bowling alley', 'the neighborhood bar'],
    likes: ['jazz records', 'black coffee', 'baseball on the radio', 'Sunday drives', 'homemade pie', 'dancing', 'movies', 'gardening'],
    dislikes: ['traffic', 'nosy neighbors', 'overtime', 'cold coffee', 'loud televisions', 'being rushed'],
    clothing: ['a button-down shirt and slacks', 'a cardigan and skirt', 'a work jacket and denim'],
    addictions: ['cigarettes', 'alcohol', 'gambling', 'pills'],
    education: ['high school', 'trade school', 'college', 'left school early'],
    items: ['Wallet', 'House Key', 'Pack of Gum', 'Wristwatch'],
    commute: 'taking the bus'
  },
  {
    id: 'late-century', until: 2007, money: 0.6, currency: 'cash',
    jobs: [
      job('Office Assistant', 'the downtown office', 'Administration', 2, 'day', 'sorting faxes and filing reports'),
      job('Teacher', 'the middle school', 'Teaching', 2, 'day', 'preparing tomorrow’s lesson'),
      job('Line Cook', 'the bistro', 'Cooking', 1, 'evening', 'plating orders during the dinner rush'),
      job('Software Tester', 'the tech office', 'Programming', 3, 'day', 'tracking down a stubborn bug'),
      job('Nurse', 'the hospital', 'Nursing', 3, 'night', 'updating charts between rounds'),
      job('Retail Clerk', 'the mall store', 'Retail', 1, 'day', 'folding shirts on a display table'),
      job('Electrician', 'the job site', 'Electrical Work', 3, 'day', 'wiring a new breaker panel'),
      job('Delivery Driver', 'the courier depot', 'Driving', 1, 'day', 'loading parcels into a van'),
      job('Graphic Designer', 'the design studio', 'Design', 3, 'day', 'adjusting a layout for a client'),
      job('Bartender', 'the corner bar', 'Hospitality', 2, 'night', 'mixing drinks for a busy crowd'),
      job('Warehouse Worker', 'the distribution center', 'Logistics', 1, 'day', 'scanning pallets onto a truck')
    ],
    hustles: ['DJing on weekends', 'reselling sneakers', 'fixing computers for friends', 'tutoring after work'],
    homes: { own: 'a townhouse', rent: 'a rented apartment', shared: 'a shared apartment with roommates', none: 'a shelter cot' },
    places: ['the coffee shop', 'the video store', 'the city park', 'the gym', 'the neighborhood bar'],
    likes: ['live music', 'takeout noodles', 'pickup basketball', 'old movies', 'coffee', 'video games', 'hiking', 'dogs'],
    dislikes: ['rush hour', 'small talk', 'cold weather', 'loud neighbors', 'long lines', 'early alarms'],
    clothing: ['a denim jacket and jeans', 'a polo shirt and khakis', 'a hoodie and sneakers'],
    addictions: ['cigarettes', 'alcohol', 'gambling', 'painkillers', 'cocaine'],
    education: ['high school diploma', 'community college', 'bachelor’s degree', 'trade certificate'],
    items: ['Wallet', 'House Key', 'Granola Snack', 'Water Bottle'],
    commute: 'driving to work'
  },
  {
    id: 'present', until: 2040, money: 1, currency: 'cash',
    jobs: [
      job('Software Developer', 'the tech office', 'Programming', 4, 'day', 'reviewing a pull request'),
      job('Barista', 'the coffee shop', 'Hospitality', 1, 'day', 'steaming milk for a line of customers'),
      job('Teacher', 'the elementary school', 'Teaching', 2, 'day', 'setting up the classroom for a lesson'),
      job('Nurse', 'the hospital', 'Nursing', 3, 'night', 'checking vitals on the night shift'),
      job('Electrician', 'the construction site', 'Electrical Work', 3, 'day', 'running conduit along a wall'),
      job('Accountant', 'the finance office', 'Bookkeeping', 3, 'day', 'reconciling a client’s expenses'),
      job('Line Cook', 'the restaurant kitchen', 'Cooking', 1, 'evening', 'firing orders on the grill'),
      job('Warehouse Associate', 'the fulfillment center', 'Logistics', 1, 'day', 'picking orders from the shelves'),
      job('Graphic Designer', 'the design studio', 'Design', 2, 'day', 'tweaking a logo for a client'),
      job('Rideshare Driver', 'the downtown pickup zone', 'Driving', 1, 'evening', 'waiting for the next ride request'),
      job('Retail Associate', 'the grocery store', 'Retail', 1, 'day', 'restocking the produce aisle'),
      job('Physical Therapist', 'the rehab clinic', 'Rehabilitation', 3, 'day', 'guiding a patient through stretches'),
      job('Small Business Owner', 'the neighborhood shop', 'Management', 3, 'day', 'going over this week’s orders'),
      job('Social Worker', 'the community center', 'Counseling', 2, 'day', 'returning calls from clients'),
      job('Mechanic', 'the auto shop', 'Auto Repair', 2, 'day', 'replacing brake pads')
    ],
    hustles: ['delivering food on the side', 'selling crafts online', 'freelance photography', 'tutoring online', 'reselling thrift finds', 'pet sitting', 'selling weed to friends'],
    homes: { own: 'a house with a mortgage', rent: 'a rented apartment', shared: 'a shared apartment with roommates', none: 'a tent near the overpass' },
    places: ['the coffee shop', 'the city park', 'the gym', 'the grocery store', 'the neighborhood bar', 'the library'],
    likes: ['cooking at home', 'podcasts', 'hiking', 'live music', 'coffee', 'video games', 'dogs', 'baking', 'running', 'thrifting', 'gardening', 'movies'],
    dislikes: ['traffic', 'small talk', 'early alarms', 'loud neighbors', 'crowds', 'being rushed', 'cold weather', 'group chats'],
    clothing: ['a hoodie and jeans', 'a button-up shirt and chinos', 'a sweater and sneakers', 'a work jacket and boots'],
    addictions: ['nicotine', 'alcohol', 'gambling', 'cannabis', 'opioids', 'stimulants'],
    education: ['high school diploma', 'some college', 'bachelor’s degree', 'trade certificate', 'master’s degree'],
    items: ['Wallet', 'House Key', 'Water Bottle', 'Earbuds'],
    commute: 'commuting across town'
  },
  {
    id: 'near-future', until: 2200, money: 1.5, currency: 'credits',
    jobs: [
      job('Drone Technician', 'the drone hangar', 'Robotics', 3, 'day', 'recalibrating a delivery drone'),
      job('Vertical Farmer', 'the vertical farm', 'Hydroponics', 2, 'day', 'checking nutrient levels on the grow racks'),
      job('Care Companion', 'the elder care residence', 'Caregiving', 2, 'day', 'helping a resident through morning exercises'),
      job('Data Steward', 'the civic data office', 'Data Analysis', 3, 'day', 'auditing a model’s decisions'),
      job('Med Tech', 'the clinic', 'Nursing', 3, 'night', 'monitoring a patient’s recovery feed'),
      job('Solar Installer', 'the rooftop array', 'Electrical Work', 2, 'day', 'replacing a faulty panel'),
      job('Chef', 'the neighborhood kitchen', 'Cooking', 2, 'evening', 'plating a plant-based tasting menu'),
      job('Teacher', 'the learning hub', 'Teaching', 2, 'day', 'guiding a small group through a project'),
      job('Transit Operator', 'the transit control room', 'Logistics', 2, 'night', 'rerouting pods around a delay'),
      job('Fabricator', 'the maker lab', 'Fabrication', 2, 'day', 'printing a replacement part'),
      job('Climate Surveyor', 'the flood barrier', 'Surveying', 3, 'day', 'logging sensor readings')
    ],
    hustles: ['repairing home robots', 'selling grown produce', 'streaming virtual concerts', 'tuning implants off the books'],
    homes: { own: 'a modular home', rent: 'a rented micro-apartment', shared: 'a co-living unit', none: 'a climate shelter pod' },
    places: ['the rooftop garden', 'the community kitchen', 'the transit plaza', 'the rec dome', 'the corner cafe'],
    likes: ['immersive games', 'rooftop gardens', 'synth music', 'fresh produce', 'cycling', 'tea', 'dogs', 'old films'],
    dislikes: ['ad overlays', 'heat waves', 'noise', 'crowded pods', 'constant notifications', 'early shifts'],
    clothing: ['a climate-adaptive jacket', 'a soft woven tunic', 'a utility jumpsuit'],
    addictions: ['stim patches', 'alcohol', 'sim immersion', 'gambling'],
    education: ['public learning track', 'technical certification', 'university degree', 'self-taught modules'],
    items: ['ID Band', 'Water Flask', 'Nutrient Pack', 'Home Pass'],
    commute: 'riding a transit pod'
  },
  {
    id: 'far-future', until: Infinity, money: 2, currency: 'credits',
    jobs: [
      job('Habitat Engineer', 'the habitat core', 'Systems Engineering', 3, 'day', 'balancing the habitat’s air cycle'),
      job('Memory Archivist', 'the archive spire', 'Archiving', 3, 'day', 'restoring a damaged memory record'),
      job('Bio-Gardener', 'the biome terraces', 'Ecology', 2, 'day', 'pruning engineered vines'),
      job('Mediator', 'the council hall', 'Mediation', 3, 'day', 'settling a dispute between neighbors'),
      job('Gene Therapist', 'the renewal clinic', 'Gene Therapy', 4, 'day', 'reviewing a patient’s treatment map'),
      job('Shuttle Pilot', 'the landing ring', 'Piloting', 3, 'night', 'running preflight checks'),
      job('Artisan', 'the craft commons', 'Crafting', 2, 'day', 'shaping a light sculpture'),
      job('Reclaimer', 'the reclamation yards', 'Salvage', 1, 'day', 'sorting salvaged alloys'),
      job('Mentor', 'the learning grove', 'Teaching', 2, 'day', 'leading a lesson under the canopy'),
      job('Cook', 'the commons kitchen', 'Cooking', 1, 'evening', 'preparing the evening meal')
    ],
    hustles: ['trading rare seeds', 'repairing old relics', 'composing dreamscapes', 'smuggling unlicensed mods'],
    homes: { own: 'a terrace dwelling', rent: 'a leased habitat cell', shared: 'a communal dwelling', none: 'the lower service tunnels' },
    places: ['the commons plaza', 'the sky garden', 'the transit ring', 'the gathering hall', 'the water gardens'],
    likes: ['star watching', 'grown fruit', 'ambient music', 'swimming', 'old stories', 'quiet gardens', 'puzzles', 'tea'],
    dislikes: ['system delays', 'crowds', 'noise', 'rigid schedules', 'being watched', 'stale air'],
    clothing: ['a flowing adaptive garment', 'a fitted work suit', 'layered woven robes'],
    addictions: ['neural euphorics', 'sim immersion', 'fermented spirits'],
    education: ['communal learning', 'specialist apprenticeship', 'academy training', 'self-directed study'],
    items: ['Identity Token', 'Water Cell', 'Ration Pack', 'Access Charm'],
    commute: 'gliding along the transit line'
  }
];

export function eraFor(year) {
  const y = Number(year);
  return ERAS.find(e => y < e.until) || ERAS[ERAS.length - 1];
}

export const LIFE_SITUATIONS = [
  ['ordinary', 50],
  ['comfortable', 18],
  ['struggling', 20],
  ['hardship', 12]
];
