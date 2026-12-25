/** Content catalogs: topics, questions, prompts and game material. */

export const TOPICS = [
  {
    "id": "music",
    "items": [
      {
        "id": "pop",
        "en": "Pop and K-pop"
      },
      {
        "id": "hiphop",
        "en": "Hip-hop"
      },
      {
        "id": "rock",
        "en": "Rock and metal"
      },
      {
        "id": "electronic",
        "en": "Electronic"
      }
    ]
  },
  {
    "id": "screen",
    "items": [
      {
        "id": "anime",
        "en": "Anime and manga"
      },
      {
        "id": "movies",
        "en": "Movies and series"
      },
      {
        "id": "kdrama",
        "en": "K-dramas"
      },
      {
        "id": "gaming",
        "en": "Gaming"
      },
      {
        "id": "videos",
        "en": "Online videos"
      }
    ]
  },
  {
    "id": "sport",
    "items": [
      {
        "id": "football",
        "en": "Football"
      },
      {
        "id": "basketball",
        "en": "Basketball"
      },
      {
        "id": "fitness",
        "en": "Fitness"
      },
      {
        "id": "esports",
        "en": "Esports"
      }
    ]
  },
  {
    "id": "mind",
    "items": [
      {
        "id": "books",
        "en": "Books"
      },
      {
        "id": "science",
        "en": "Science and tech"
      },
      {
        "id": "philosophy",
        "en": "Big questions"
      },
      {
        "id": "languages",
        "en": "Languages"
      }
    ]
  },
  {
    "id": "life",
    "items": [
      {
        "id": "travel",
        "en": "Travel"
      },
      {
        "id": "food",
        "en": "Food"
      },
      {
        "id": "pets",
        "en": "Pets"
      },
      {
        "id": "fashion",
        "en": "Fashion"
      }
    ]
  },
  {
    "id": "create",
    "items": [
      {
        "id": "art",
        "en": "Art and drawing"
      },
      {
        "id": "photo",
        "en": "Photography"
      },
      {
        "id": "writing",
        "en": "Writing"
      },
      {
        "id": "musicmaking",
        "en": "Making music"
      },
      {
        "id": "diy",
        "en": "Making things"
      }
    ]
  }
] as const

export const LANGS = [
  "en",
  "ar",
  "zh",
  "vi",
  "ja",
  "es",
  "pt",
  "id",
  "tr",
  "ko",
  "hi",
  "fr",
  "de",
  "it",
  "ru",
  "th",
  "tl",
  "ms",
  "nl",
  "pl"
] as const

export const DAILY = [
  {
    "id": "dq1",
    "en": {
      "q": "You just found a free afternoon. Revisit a favourite place or go somewhere new?",
      "a": "A favourite place",
      "b": "Somewhere new",
      "follow": "Where would you take someone who's never been to your city?"
    }
  },
  {
    "id": "dq2",
    "en": {
      "q": "Hear a song you love for the first time again, or discover tomorrow's favourite today?",
      "a": "Listen again",
      "b": "Discover something new",
      "follow": "Which song came to mind?"
    }
  },
  {
    "id": "dq3",
    "en": {
      "q": "Breakfast for dinner or dinner for breakfast?",
      "a": "Breakfast for dinner",
      "b": "Dinner for breakfast",
      "follow": "What's the best thing to eat at midnight?"
    }
  },
  {
    "id": "dq4",
    "en": {
      "q": "A week with no phone, or a week with no music?",
      "a": "No phone",
      "b": "No music",
      "follow": "What would you do with the extra time?"
    }
  },
  {
    "id": "dq5",
    "en": {
      "q": "Be able to talk to animals, or speak every human language?",
      "a": "Talk to animals",
      "b": "Every language",
      "follow": "Who would you talk to first?"
    }
  },
  {
    "id": "dq6",
    "en": {
      "q": "Sunrise hike or midnight city walk?",
      "a": "Sunrise hike",
      "b": "Midnight walk",
      "follow": "What's the most beautiful view you've seen?"
    }
  },
  {
    "id": "dq7",
    "en": {
      "q": "Read the book first, or watch the film first?",
      "a": "Book first",
      "b": "Film first",
      "follow": "Which story would you love to live inside?"
    }
  }
] as const

export const PASS_PROMPTS = [
  {
    "id": "pp1",
    "en": "What small thing made your week better?"
  },
  {
    "id": "pp2",
    "en": "What's a skill you'd love to learn in one day?"
  },
  {
    "id": "pp3",
    "en": "What's a smell that takes you straight back to childhood?"
  },
  {
    "id": "pp4",
    "en": "What's the best advice a stranger ever gave you?"
  },
  {
    "id": "pp5",
    "en": "Which place have you never been but feel you know?"
  },
  {
    "id": "pp6",
    "en": "What's something you're quietly proud of?"
  },
  {
    "id": "pp7",
    "en": "What would your perfect lazy Sunday look like?"
  },
  {
    "id": "pp8",
    "en": "What's a tiny tradition you have that nobody knows about?"
  },
  {
    "id": "pp9",
    "en": "What song would play when you walk into a room?"
  }
] as const

export const SCENES = [
  {
    "id": "s1",
    "en": "A rainy day at home"
  },
  {
    "id": "s2",
    "en": "First day at a new job"
  },
  {
    "id": "s3",
    "en": "Lost luggage at the airport"
  },
  {
    "id": "s4",
    "en": "A surprise birthday party"
  },
  {
    "id": "s5",
    "en": "A late-night snack"
  },
  {
    "id": "s6",
    "en": "A day at the beach"
  },
  {
    "id": "s7",
    "en": "Moving to a new home"
  },
  {
    "id": "s8",
    "en": "A concert night"
  },
  {
    "id": "s9",
    "en": "A camping trip"
  }
] as const

export const EITHER_OR = [
  {
    "id": "q1",
    "options": [
      "q1a",
      "q1b"
    ],
    "en": {
      "q": "Mountains or beach?",
      "a": "Mountains",
      "b": "Beach"
    }
  },
  {
    "id": "q2",
    "options": [
      "q2a",
      "q2b"
    ],
    "en": {
      "q": "Early bird or night owl?",
      "a": "Early bird",
      "b": "Night owl"
    }
  },
  {
    "id": "q3",
    "options": [
      "q3a",
      "q3b"
    ],
    "en": {
      "q": "Cats or dogs?",
      "a": "Cats",
      "b": "Dogs"
    }
  },
  {
    "id": "q4",
    "options": [
      "q4a",
      "q4b"
    ],
    "en": {
      "q": "Sweet or salty snacks?",
      "a": "Sweet",
      "b": "Salty"
    }
  },
  {
    "id": "q5",
    "options": [
      "q5a",
      "q5b"
    ],
    "en": {
      "q": "Plan everything or go with the flow?",
      "a": "Plan it",
      "b": "Go with the flow"
    }
  },
  {
    "id": "q6",
    "options": [
      "q6a",
      "q6b"
    ],
    "en": {
      "q": "Big party or small dinner?",
      "a": "Big party",
      "b": "Small dinner"
    }
  },
  {
    "id": "q7",
    "options": [
      "q7a",
      "q7b"
    ],
    "en": {
      "q": "Text or call?",
      "a": "Text",
      "b": "Call"
    }
  },
  {
    "id": "q8",
    "options": [
      "q8a",
      "q8b"
    ],
    "en": {
      "q": "Summer or winter?",
      "a": "Summer",
      "b": "Winter"
    }
  },
  {
    "id": "q9",
    "options": [
      "q9a",
      "q9b"
    ],
    "en": {
      "q": "Time travel to the past or the future?",
      "a": "The past",
      "b": "The future"
    }
  },
  {
    "id": "q10",
    "options": [
      "q10a",
      "q10b"
    ],
    "en": {
      "q": "Cook at home or eat out?",
      "a": "Cook at home",
      "b": "Eat out"
    }
  }
] as const

export const STATEMENTS = [
  {
    "id": "t1",
    "en": "Pineapple belongs on pizza."
  },
  {
    "id": "t2",
    "en": "Mornings are the best part of the day."
  },
  {
    "id": "t3",
    "en": "A good film can be ruined by a bad ending."
  },
  {
    "id": "t4",
    "en": "Everyone should learn a second language."
  },
  {
    "id": "t5",
    "en": "It's fine to reply to messages days later."
  },
  {
    "id": "t6",
    "en": "Rainy days are cosy, not gloomy."
  },
  {
    "id": "t7",
    "en": "Video games are a form of art."
  },
  {
    "id": "t8",
    "en": "Travelling alone is better than with friends."
  },
  {
    "id": "t9",
    "en": "Spoilers don't really ruin anything."
  },
  {
    "id": "t10",
    "en": "Handwritten notes beat any message."
  }
] as const

export const ITEMS = [
  {
    "id": "x1",
    "en": "Umbrella"
  },
  {
    "id": "x2",
    "en": "Pizza"
  },
  {
    "id": "x3",
    "en": "Guitar"
  },
  {
    "id": "x4",
    "en": "Penguin"
  },
  {
    "id": "x5",
    "en": "Bicycle"
  },
  {
    "id": "x6",
    "en": "Volcano"
  },
  {
    "id": "x7",
    "en": "Smartphone"
  },
  {
    "id": "x8",
    "en": "Lighthouse"
  },
  {
    "id": "x9",
    "en": "Pineapple"
  },
  {
    "id": "x10",
    "en": "Rocket"
  },
  {
    "id": "x11",
    "en": "Teapot"
  },
  {
    "id": "x12",
    "en": "Elephant"
  },
  {
    "id": "x13",
    "en": "Snowman"
  },
  {
    "id": "x14",
    "en": "Camera"
  },
  {
    "id": "x15",
    "en": "Dragon"
  },
  {
    "id": "x16",
    "en": "Rainbow"
  }
] as const

export const PACK_ITEMS = [
  {
    "id": "o1",
    "en": "Sunscreen",
    "icon": "🧴"
  },
  {
    "id": "o2",
    "en": "Warm jacket",
    "icon": "🧥"
  },
  {
    "id": "o3",
    "en": "Camera",
    "icon": "📷"
  },
  {
    "id": "o4",
    "en": "Umbrella",
    "icon": "☂️"
  },
  {
    "id": "o5",
    "en": "Hiking boots",
    "icon": "🥾"
  },
  {
    "id": "o6",
    "en": "Swimsuit",
    "icon": "🩱"
  },
  {
    "id": "o7",
    "en": "Phrasebook",
    "icon": "📖"
  },
  {
    "id": "o8",
    "en": "Torch",
    "icon": "🔦"
  }
] as const

export const DESTINATIONS = [
  {
    "id": "d1",
    "en": "A tropical beach",
    "icon": "🏝️"
  },
  {
    "id": "d2",
    "en": "A snowy mountain cabin",
    "icon": "🏔️"
  },
  {
    "id": "d3",
    "en": "A big-city weekend",
    "icon": "🏙️"
  },
  {
    "id": "d4",
    "en": "A rainforest trek",
    "icon": "🌿"
  }
] as const

export const STORIES = [
  {
    "id": "st1",
    "en": "Two strangers share an umbrella at a bus stop.",
    "twists": [
      "tw1",
      "tw2"
    ]
  },
  {
    "id": "st2",
    "en": "A lost robot knocks on a bakery door at dawn.",
    "twists": [
      "tw3",
      "tw4"
    ]
  },
  {
    "id": "st3",
    "en": "The last train of the night stops somewhere that isn't on the map.",
    "twists": [
      "tw5",
      "tw6"
    ]
  }
] as const

export const TWISTS = [
  {
    "id": "tw1",
    "en": "Twist: the umbrella starts talking."
  },
  {
    "id": "tw2",
    "en": "Twist: it was never raining."
  },
  {
    "id": "tw3",
    "en": "Twist: the baker built that robot years ago."
  },
  {
    "id": "tw4",
    "en": "Twist: the robot can only speak in rhymes."
  },
  {
    "id": "tw5",
    "en": "Twist: everyone at the station knows your name."
  },
  {
    "id": "tw6",
    "en": "Twist: the train has been waiting for you."
  }
] as const

export const CITIES = [
  {
    "id": "sydney",
    "en": "Sydney"
  },
  {
    "id": "tokyo",
    "en": "Tokyo"
  },
  {
    "id": "cairo",
    "en": "Cairo"
  },
  {
    "id": "buenosaires",
    "en": "Buenos Aires"
  },
  {
    "id": "reykjavik",
    "en": "Reykjavík"
  },
  {
    "id": "oslo",
    "en": "Oslo"
  },
  {
    "id": "manila",
    "en": "Manila"
  },
  {
    "id": "nairobi",
    "en": "Nairobi"
  },
  {
    "id": "dubai",
    "en": "Dubai"
  },
  {
    "id": "rio",
    "en": "Rio de Janeiro"
  },
  {
    "id": "mexicocity",
    "en": "Mexico City"
  },
  {
    "id": "lisbon",
    "en": "Lisbon"
  },
  {
    "id": "madrid",
    "en": "Madrid"
  },
  {
    "id": "lima",
    "en": "Lima"
  },
  {
    "id": "santiago",
    "en": "Santiago"
  },
  {
    "id": "seoul",
    "en": "Seoul"
  },
  {
    "id": "toronto",
    "en": "Toronto"
  },
  {
    "id": "istanbul",
    "en": "Istanbul"
  },
  {
    "id": "ankara",
    "en": "Ankara"
  },
  {
    "id": "capetown",
    "en": "Cape Town"
  }
] as const

export const CITY_CLUES = [
  {
    "id": "southern",
    "en": "It's in the Southern Hemisphere."
  },
  {
    "id": "pacific",
    "en": "It sits on the Pacific coast."
  },
  {
    "id": "snowy",
    "en": "Its winters are usually snowy."
  },
  {
    "id": "island",
    "en": "Its country is made of islands."
  },
  {
    "id": "desert",
    "en": "There's desert close by."
  },
  {
    "id": "afsa",
    "en": "It's in Africa or South America."
  },
  {
    "id": "europe",
    "en": "It's in Europe."
  },
  {
    "id": "ocean",
    "en": "It's on an ocean coast."
  },
  {
    "id": "asia",
    "en": "It's in Asia."
  },
  {
    "id": "olympics",
    "en": "It hosted the Summer Olympics after the year 2000 began."
  },
  {
    "id": "turkiye",
    "en": "It's in Türkiye."
  },
  {
    "id": "sea",
    "en": "It's on the sea."
  }
] as const

export const GAMES = [
  {
    "id": "G01",
    "en": "Three in a row",
    "rule": "Take turns placing your shape on a 3 × 3 grid. Three in a line wins. A full board with no line is a draw."
  },
  {
    "id": "G02",
    "en": "Gravity four",
    "rule": "Drop discs into seven columns. Line up four in any direction to win."
  },
  {
    "id": "G03",
    "en": "Dots and boxes",
    "rule": "Draw one line per turn. Close a box to claim it and go again. Most boxes wins."
  },
  {
    "id": "G04",
    "en": "Disc reversal",
    "rule": "Place a disc to trap your partner's discs between yours and flip them. Most discs at the end wins."
  },
  {
    "id": "G05",
    "en": "Last stone",
    "rule": "Take one or more stones from a single pile. Whoever takes the very last stone loses."
  },
  {
    "id": "G06",
    "en": "Memory pairs",
    "rule": "Flip two cards. A match keeps the pair and your turn. Most pairs wins."
  },
  {
    "id": "G07",
    "en": "Hand signs",
    "rule": "Both lock rock, paper or scissors, then reveal. First to two wins. Ties replay."
  },
  {
    "id": "G08",
    "en": "Hidden grid",
    "rule": "Hide three lines (4, 3 and 2 cells) on a 7 × 7 grid, then take turns uncovering cells. A hit goes again. Nine hits win."
  },
  {
    "id": "G09",
    "en": "Number race",
    "rule": "Each lock a number from 1 to 100, then take turns guessing the other's with higher or lower hints. Fewest guesses wins."
  },
  {
    "id": "G10",
    "en": "Emoji clues",
    "rule": "One picks a scene and describes it in up to five emoji. The other guesses once from four options. Swap each round."
  },
  {
    "id": "G11",
    "en": "Two choices",
    "rule": "Answer six either-or questions privately, then see how often you agree."
  },
  {
    "id": "G12",
    "en": "Opinion scale",
    "rule": "Rate six statements from 1 to 5, then compare how far apart you are."
  },
  {
    "id": "G13",
    "en": "Same word",
    "rule": "Both type a word at the same time. Keep going until you say the same word. Eight tries."
  },
  {
    "id": "G14",
    "en": "Find the lie",
    "rule": "Write three statements about yourself, one of them false. Your partner guesses the lie. Four rounds."
  },
  {
    "id": "G15",
    "en": "Twenty questions",
    "rule": "Pick a secret. Your partner asks in chat; you answer yes, no or sometimes. Twenty answers, then a final guess."
  },
  {
    "id": "G16",
    "en": "One Suitcase",
    "rule": "Privately pack three of eight items, see the surprise destination, then agree on one shared suitcase in three tries."
  },
  {
    "id": "G17",
    "en": "Six Lines",
    "rule": "Write a six-line story together, one line each turn. A twist appears at line four."
  },
  {
    "id": "G18",
    "en": "Split Clue",
    "rule": "You each get a different clue. Talk it through and both pick the one destination that fits both clues."
  }
] as const


/**
 * Split Clue (G18) truth table: which CITY_CLUES each city satisfies, worked out from the clue texts.
 * `yes` = clearly true. `maybe` = arguable (a player could reasonably answer either way); a puzzle never
 * shows a city that is `maybe` for one of its two clues. Anything not listed is clearly false.
 * Notes on the arguable calls: "on the sea" vs "on an ocean coast" overlap for most coastal cities;
 * Istanbul/Ankara straddle Europe/Asia; Iceland and Australia as "made of islands"; Nairobi sits ~1°S.
 */
export const CITY_FACTS: Record<string, { yes: readonly string[]; maybe: readonly string[] }> = {
  sydney: { yes: ["southern", "pacific", "ocean", "olympics"], maybe: ["island", "sea"] },
  tokyo: { yes: ["pacific", "ocean", "island", "asia", "olympics"], maybe: ["sea"] },
  cairo: { yes: ["desert", "afsa"], maybe: [] },
  buenosaires: { yes: ["southern", "afsa"], maybe: ["ocean", "sea"] },
  reykjavik: { yes: ["snowy", "europe", "ocean"], maybe: ["island", "sea"] },
  oslo: { yes: ["snowy", "europe"], maybe: ["ocean", "sea"] },
  manila: { yes: ["island", "asia", "sea"], maybe: ["pacific", "ocean"] },
  nairobi: { yes: ["afsa"], maybe: ["southern"] },
  dubai: { yes: ["desert", "asia", "sea"], maybe: ["ocean"] },
  rio: { yes: ["southern", "afsa", "ocean", "olympics"], maybe: ["sea"] },
  mexicocity: { yes: [], maybe: [] },
  lisbon: { yes: ["europe", "ocean"], maybe: ["sea"] },
  madrid: { yes: ["europe"], maybe: [] },
  lima: { yes: ["southern", "pacific", "ocean", "afsa", "desert"], maybe: ["sea"] },
  santiago: { yes: ["southern", "afsa"], maybe: ["pacific", "snowy"] },
  seoul: { yes: ["asia"], maybe: ["snowy"] },
  toronto: { yes: ["snowy"], maybe: [] },
  istanbul: { yes: ["turkiye", "sea"], maybe: ["europe", "asia", "snowy"] },
  ankara: { yes: ["turkiye", "snowy"], maybe: ["europe", "asia", "desert"] },
  capetown: { yes: ["southern", "afsa", "ocean"], maybe: ["desert", "sea"] },
}
