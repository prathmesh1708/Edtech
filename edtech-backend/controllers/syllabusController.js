import mongoose from 'mongoose';
import Syllabus from '../models/Syllabus.js';
import Subject from '../models/Subject.js';

// Normalization Helpers
export const normBoard = (b) => {
  if (!b) return 'cbse';
  const s = String(b).toLowerCase().trim();
  if (s === 'state-mp' || s === 'mp' || s.includes('mp board') || s.includes('mpbse') || s.includes('madhya pradesh')) return 'mp';
  if (s === 'state-up' || s === 'up' || s.includes('up board') || s.includes('upmsp') || s.includes('uttar pradesh')) return 'up';
  if (s === 'state-mh' || s === 'mh' || s.includes('maharashtra') || s.includes('msbshse')) return 'maharashtra';
  if (s === 'state-br' || s === 'br' || s.includes('bihar') || s.includes('bseb')) return 'bihar';
  if (s === 'state-rj' || s === 'rj' || s.includes('rajasthan') || s.includes('rbse')) return 'rajasthan';
  if (s === 'state-gj' || s === 'gj' || s.includes('gujarat') || s.includes('gseb')) return 'gujarat';
  if (s === 'state-ka' || s === 'ka' || s.includes('karnataka') || s.includes('kseeb')) return 'karnataka';
  if (s === 'state-tn' || s === 'tn' || s.includes('tamil') || s.includes('tnbse')) return 'tamilnadu';
  if (s === 'state-wb' || s === 'wb' || s.includes('bengal') || s.includes('wbbse')) return 'westbengal';
  if (s === 'state-pb' || s === 'pb' || s.includes('punjab') || s.includes('pseb')) return 'punjab';
  if (s.includes('icse') || s.includes('cisce')) return 'icse';
  if (s.includes('ib') || s.includes('international')) return 'ib';
  if (s.includes('cambridge') || s.includes('cie')) return 'cambridge';
  if (s.includes('cbse')) return 'cbse';
  if (s.startsWith('state-')) return s.replace('state-', '');
  if (s.includes('state')) return 'state';
  return s;
};

export const getBoardDisplayName = (b) => {
  const nb = normBoard(b);
  switch (nb) {
    case 'mp': return 'MP Board';
    case 'up': return 'UP Board';
    case 'maharashtra': return 'Maharashtra Board';
    case 'bihar': return 'Bihar Board';
    case 'rajasthan': return 'Rajasthan Board';
    case 'gujarat': return 'Gujarat Board';
    case 'karnataka': return 'Karnataka Board';
    case 'tamilnadu': return 'Tamil Nadu Board';
    case 'westbengal': return 'West Bengal Board';
    case 'punjab': return 'Punjab Board';
    case 'icse': return 'ICSE';
    case 'ib': return 'IB';
    case 'cambridge': return 'Cambridge';
    case 'cbse': return 'CBSE';
    default: return String(b).toUpperCase();
  }
};

export const getBoardRegex = (b) => {
  const nb = normBoard(b);
  switch (nb) {
    case 'mp': return /(mp\b|mpbse|madhya\s*pradesh|mp\s*board|state-mp)/i;
    case 'up': return /(up\b|upmsp|uttar\s*pradesh|up\s*board|state-up)/i;
    case 'maharashtra': return /(mh\b|msbshse|maharashtra|state-mh)/i;
    case 'bihar': return /(br\b|bseb|bihar|state-br)/i;
    case 'rajasthan': return /(rj\b|rbse|rajasthan|state-rj)/i;
    case 'gujarat': return /(gj\b|gseb|gujarat|state-gj)/i;
    case 'karnataka': return /(ka\b|kseeb|karnataka|state-ka)/i;
    case 'tamilnadu': return /(tn\b|tnbse|tamil|state-tn)/i;
    case 'westbengal': return /(wb\b|wbbse|bengal|state-wb)/i;
    case 'punjab': return /(pb\b|pseb|punjab|state-pb)/i;
    case 'icse': return /(icse|cisce)/i;
    case 'ib': return /(ib\b|international\s*baccalaureate)/i;
    case 'cambridge': return /(cambridge|cie)/i;
    case 'cbse': return /cbse/i;
    case 'state': return /(state|board)/i;
    default: return new RegExp(nb, 'i');
  }
};

export const normClass = (c) => {
  if (c === undefined || c === null || String(c).trim() === '') return null;
  const match = String(c).match(/\d+/);
  if (!match) return null;
  const n = Number(match[0]);
  return n >= 1 && n <= 12 ? String(n) : null;
};

/**
 * Anchored matcher for a stored class value.
 *
 * `class` / `classId` are free-form strings ('1', 'Class 1', 'Class-1', '1st'), so the
 * match must be exact. An unanchored /1/ also matches '10', '11' and '12', which made a
 * Class 1 request return the Class 10 syllabus.
 */
export const classMatchRegex = (nc) => new RegExp(`^\\s*(class\\s*[-_]?\\s*)?0*${nc}\\s*(st|nd|rd|th)?\\s*$`, 'i');

/** Exact-match $or clause for both class field spellings. */
export const classFilterClause = (nc) => {
  const re = classMatchRegex(nc);
  return [{ class: re }, { classId: re }];
};

// Default initial seed data for popular boards including State Boards (MP Board, UP Board, CBSE, etc.)
const DEFAULT_SYLLABUS_SEED = [
  {
    _id: 'seed-math-10',
    board: 'cbse',
    class: '10',
    subjectName: 'Mathematics',
    subjectCode: 'MATH-10',
    description: 'Class 10 CBSE Mathematics syllabus covering Algebra, Geometry, Trigonometry, and Statistics.',
    color: '#4F6EF7',
    icon: 'Calculator',
    status: 'Published',
    chapters: [
      {
        title: 'Chapter 1: Real Numbers',
        description: 'Concepts of HCF, LCM, and Fundamental Theorem of Arithmetic',
        progress: 80,
        topics: [
          { name: 'Introduction to Real Numbers', completed: true },
          { name: 'Euclid\'s Division Lemma', completed: true },
          { name: 'Fundamental Theorem of Arithmetic', completed: true },
          { name: 'Revisiting Irrational Numbers', completed: false },
          { name: 'Rational Numbers and Decimals', completed: false },
        ],
        resources: [
          { title: 'Real Numbers Formula Sheet (PDF)', type: 'PDF', url: '#' },
          { title: 'Full Chapter Video Lesson', type: 'Video', url: '#' }
        ]
      },
      {
        title: 'Chapter 2: Polynomials',
        description: 'Geometrical meaning of zeroes, relationship between zeroes and coefficients',
        progress: 40,
        topics: [
          { name: 'Zeroes of a Polynomial', completed: true },
          { name: 'Relationship between Zeroes and Coefficients', completed: true },
          { name: 'Division Algorithm for Polynomials', completed: false }
        ],
        resources: [
          { title: 'Polynomial Notes (PDF)', type: 'PDF', url: '#' }
        ]
      }
    ]
  },
  {
    _id: 'seed-sci-10',
    board: 'cbse',
    class: '10',
    subjectName: 'Science',
    subjectCode: 'SCI-10',
    description: 'Class 10 CBSE Science syllabus covering Physics, Chemistry, and Biology.',
    color: '#22C55E',
    icon: 'FlaskConical',
    status: 'Published',
    chapters: [
      {
        title: 'Chapter 1: Chemical Reactions and Equations',
        description: 'Chemical equations, balanced equations, types of chemical reactions',
        progress: 60,
        topics: [
          { name: 'Chemical Equations', completed: true },
          { name: 'Types of Chemical Reactions', completed: true },
          { name: 'Corrosion and Rancidity', completed: false }
        ]
      }
    ]
  },
  // MP Board Seeds
  {
    _id: 'seed-mp-math-10',
    board: 'mp',
    class: '10',
    subjectName: 'Mathematics (MPBSE Ganit)',
    subjectCode: 'MP-MATH-10',
    description: 'MP Board Class 10 Mathematics syllabus as per MPBSE / NCERT curriculum (वास्तविक संख्याएँ, बहुपद, दो चर वाले रैखिक समीकरण).',
    color: '#4F6EF7',
    icon: 'Calculator',
    status: 'Published',
    chapters: [
      {
        title: 'अध्याय 1: वास्तविक संख्याएँ (Real Numbers)',
        description: 'अंकगणित की आधारभूत प्रमेय, अपरिमेय संख्याओं का पुनर्भ्रमण',
        progress: 75,
        topics: [
          { name: 'अंकगणित की आधारभूत प्रमेय', completed: true },
          { name: 'अपरिमेय संख्याओं का सत्यापन', completed: true },
          { name: 'महत्तम समापवर्तक (HCF) एवं लघुत्तम समापवर्त्य (LCM)', completed: false }
        ],
        resources: [
          { title: 'MPBSE सूत्र संग्रह एवं नोट्स (PDF)', type: 'PDF', url: '#' },
          { title: 'अध्याय 1 वीडियो व्याख्यान', type: 'Video', url: '#' }
        ]
      },
      {
        title: 'अध्याय 2: बहुपद (Polynomials)',
        description: 'बहुपद के शून्यकों का ज्यामितीय अर्थ, गुणांकों में संबंध',
        progress: 50,
        topics: [
          { name: 'बहुपद के शून्यक', completed: true },
          { name: 'शून्यकों और गुणांकों के बीच सम्बंध', completed: true },
          { name: 'द्विघात बहुपद के अनुप्रयोग', completed: false }
        ],
        resources: [
          { title: 'बहुपद अभ्यास प्रश्न पत्र (PDF)', type: 'PDF', url: '#' }
        ]
      },
      {
        title: 'अध्याय 3: दो चर वाले रैखिक समीकरण युग्म',
        description: 'आलेखीय एवं बीजगणितीय विधियाँ (प्रतिस्थापन एवं विलोपन)',
        progress: 0,
        topics: [
          { name: 'रैखिक समीकरण युग्म का आलेखीय हल', completed: false },
          { name: 'प्रतिस्थापन विधि', completed: false },
          { name: 'विलोपन विधि', completed: false }
        ]
      }
    ]
  },
  {
    _id: 'seed-mp-sci-10',
    board: 'mp',
    class: '10',
    subjectName: 'Science (MPBSE Vigyan)',
    subjectCode: 'MP-SCI-10',
    description: 'MP Board Class 10 Science (विज्ञान) complete curriculum including Physics, Chemistry & Biology modules.',
    color: '#22C55E',
    icon: 'FlaskConical',
    status: 'Published',
    chapters: [
      {
        title: 'अध्याय 1: रासायनिक अभिक्रियाएँ एवं समीकरण',
        description: 'रासायनिक परिवर्तन, संतुलित रासायनिक समीकरण, अभिक्रियाओं के प्रकार',
        progress: 60,
        topics: [
          { name: 'रासायनिक समीकरण लिखना और संतुलित करना', completed: true },
          { name: 'संयोजन, वियोजन एवं विस्थापन अभिक्रियाएँ', completed: true },
          { name: 'संक्षारण एवं विकृतगंधिता', completed: false }
        ]
      },
      {
        title: 'अध्याय 2: अम्ल, क्षारक एवं लवण',
        description: 'pH पैमाना, सूचक, दैनिक जीवन में pH का महत्व, महत्वपूर्ण लवण',
        progress: 20,
        topics: [
          { name: 'अम्ल एवं क्षारकों के रासायनिक गुणधर्म', completed: true },
          { name: 'pH मान एवं इसका महत्व', completed: false },
          { name: 'विरंजक चूर्ण, बेकिंग सोडा, धावन सोडा एवं प्लास्टर ऑफ पेरिस', completed: false }
        ]
      },
      {
        title: 'अध्याय 6: जैव प्रक्रम (Life Processes)',
        description: 'पोषण, श्वसन, वहन एवं उत्सर्जन',
        progress: 0,
        topics: [
          { name: 'स्वपोषी एवं विषमपोषी पोषण', completed: false },
          { name: 'मानव श्वसन तंत्र', completed: false },
          { name: 'मानव हृदय एवं उत्सर्जन तंत्र', completed: false }
        ]
      }
    ]
  },
  {
    _id: 'seed-mp-sst-10',
    board: 'mp',
    class: '10',
    subjectName: 'Social Science (MPBSE Samajik Vigyan)',
    subjectCode: 'MP-SST-10',
    description: 'MP Board Class 10 Social Science: History (इतिहास), Geography (भूगोल), Civics (नागरिक शास्त्र), and Economics (अर्थशास्त्र).',
    color: '#F59E0B',
    icon: 'Globe',
    status: 'Published',
    chapters: [
      {
        title: 'इतिहास अध्याय 1: यूरोप में राष्ट्रवाद का उदय',
        description: 'फ्रांसीसी क्रांति, राष्ट्र का विचार, 1848 की क्रांतियाँ',
        progress: 0,
        topics: [
          { name: 'फ्रांसीसी क्रांति और राष्ट्र का विचार', completed: false },
          { name: 'जर्मनी और इटली का एकीकरण', completed: false }
        ]
      },
      {
        title: 'भूगोल अध्याय 1: संसाधन एवं विकास',
        description: 'संसाधनों के प्रकार, संरक्षण एवं भारत में मृदा प्रकार',
        progress: 0,
        topics: [
          { name: 'संसाधनों का वर्गीकरण', completed: false },
          { name: 'मृदा संसाधन एवं अपरदन', completed: false }
        ]
      }
    ]
  },
  {
    _id: 'seed-mp-hin-10',
    board: 'mp',
    class: '10',
    subjectName: 'Hindi (MPBSE Hindi Vishesh)',
    subjectCode: 'MP-HIN-10',
    description: 'MP Board Class 10 Hindi: क्षितिज भाग-2 (पद्य व गद्य खंड), कृतिका भाग-2 एवं व्याकरण।',
    color: '#8B5CF6',
    icon: 'BookOpen',
    status: 'Published',
    chapters: [
      {
        title: 'पद्य खंड: सूरदास के पद',
        description: 'सूरदास के पदों की व्याख्या एवं भाव सौंदर्य',
        progress: 40,
        topics: [
          { name: 'पद व्याख्या एवं भावार्थ', completed: true },
          { name: 'काव्य सौंदर्य एवं प्रश्नोत्तर', completed: false }
        ]
      },
      {
        title: 'व्याकरण: रस, छंद एवं अलंकार',
        description: 'रस के भेद, स्थायी भाव, दोहा, चौपाई एवं प्रमुख अलंकार',
        progress: 0,
        topics: [
          { name: 'रस परिचय एवं स्थायी भाव', completed: false },
          { name: 'अनुप्रास, यमक, श्लेष, उपमा, रूपक अलंकार', completed: false }
        ]
      }
    ]
  },
  {
    _id: 'seed-mp-eng-10',
    board: 'mp',
    class: '10',
    subjectName: 'English (MPBSE English General)',
    subjectCode: 'MP-ENG-10',
    description: 'MP Board Class 10 English: First Flight prose and poetry, Footprints without Feet, and English Grammar.',
    color: '#EC4899',
    icon: 'BookOpen',
    status: 'Published',
    chapters: [
      {
        title: 'Chapter 1: A Letter to God',
        description: 'Story of Lencho\'s unwavering faith in God and the hailstorm',
        progress: 30,
        topics: [
          { name: 'Reading & Line by Line Explanation', completed: true },
          { name: 'Character Sketch & Question Answers', completed: false }
        ]
      },
      {
        title: 'Grammar: Tenses, Modals & Voice',
        description: 'Essential grammar structures for MP Board examination',
        progress: 0,
        topics: [
          { name: 'Active and Passive Voice', completed: false },
          { name: 'Direct and Indirect Narration', completed: false }
        ]
      }
    ]
  },
  // UP Board Seeds
  {
    _id: 'seed-up-math-10',
    board: 'up',
    class: '10',
    subjectName: 'Mathematics (UPMSP Ganit)',
    subjectCode: 'UP-MATH-10',
    description: 'UP Board Class 10 Mathematics (उत्तर प्रदेश माध्यमिक शिक्षा परिषद् - गणित पाठ्यक्रम).',
    color: '#4F6EF7',
    icon: 'Calculator',
    status: 'Published',
    chapters: [
      {
        title: 'अध्याय 1: वास्तविक संख्याएँ',
        description: 'अंकगणित की आधारभूत प्रमेय एवं अपरिमेय संख्याओं का सत्यापन',
        progress: 0,
        topics: [
          { name: 'अंकगणित की आधारभूत प्रमेय', completed: false },
          { name: 'अपरिमेय संख्याओं का सत्यापन', completed: false }
        ]
      },
      {
        title: 'अध्याय 2: द्विघात समीकरण',
        description: 'द्विघात सूत्र (श्रीधराचार्य विधि), गुणनखंड विधि, मूलों की प्रकृति',
        progress: 0,
        topics: [
          { name: 'द्विघात समीकरण का मानक रूप', completed: false },
          { name: 'श्रीधराचार्य सूत्र विधि', completed: false }
        ]
      }
    ]
  },
  {
    _id: 'seed-up-sci-10',
    board: 'up',
    class: '10',
    subjectName: 'Science (UPMSP Vigyan)',
    subjectCode: 'UP-SCI-10',
    description: 'UP Board Class 10 Science (भौतिक विज्ञान, रसायन विज्ञान एवं जीव विज्ञान).',
    color: '#22C55E',
    icon: 'FlaskConical',
    status: 'Published',
    chapters: [
      {
        title: 'अध्याय 1: रासायनिक अभिक्रियाएँ एवं समीकरण',
        description: 'रासायनिक समीकरण एवं रासायनिक अभिक्रियाओं के विभिन्न प्रकार',
        progress: 0,
        topics: [
          { name: 'रासायनिक समीकरण संतुलित करना', completed: false },
          { name: 'रेडॉक्स अभिक्रियाएँ (उपचयन एवं अपचयन)', completed: false }
        ]
      }
    ]
  },
  {
    _id: 'seed-up-hin-10',
    board: 'up',
    class: '10',
    subjectName: 'Hindi (UPMSP Hindi)',
    subjectCode: 'UP-HIN-10',
    description: 'UP Board Class 10 Hindi: गद्य खंड, काव्य खंड, अनिवार्य संस्कृत एवं व्याकरण।',
    color: '#8B5CF6',
    icon: 'BookOpen',
    status: 'Published',
    chapters: [
      {
        title: 'गद्य खंड: मित्रता (आचार्य रामचंद्र शुक्ल)',
        description: 'पाठ का सारांश, गद्यांशों की संदर्भ सहित व्याख्या',
        progress: 0,
        topics: [
          { name: 'पाठ व्याख्या एवं कठिन शब्दार्थ', completed: false },
          { name: 'गद्यांश पर आधारित प्रश्नोत्तर', completed: false }
        ]
      }
    ]
  },
  {
    _id: 'seed-state-math-12',
    board: 'state',
    class: '12',
    subjectName: 'Mathematics',
    subjectCode: 'MATH-12',
    description: 'Class 12 Higher Secondary Mathematics (Calculus, Vectors & 3D Geometry)',
    color: '#1A73E8',
    icon: 'Calculator',
    status: 'Published',
    chapters: [
      {
        title: 'Chapter 1: Relations and Functions',
        description: 'Types of relations, reflexivity, symmetry, and transitivity.',
        progress: 0,
        topics: [
          { name: 'Types of Relations', completed: false },
          { name: 'One to One and Onto Functions', completed: false }
        ]
      }
    ]
  }
];

// Helper to auto seed database if empty or missing state board seeds
const seedIfEmpty = async () => {
  try {
    const count = await Syllabus.countDocuments().maxTimeMS(3000);
    if (count === 0) {
      await Syllabus.insertMany(DEFAULT_SYLLABUS_SEED);
      console.log('Syllabus database seeded automatically with initial national and state board data.');
    } else {
      // Ensure MP & UP board seed items exist
      const mpCount = await Syllabus.countDocuments({ board: 'mp' }).maxTimeMS(3000);
      if (mpCount === 0) {
        const mpSeeds = DEFAULT_SYLLABUS_SEED.filter(s => s.board === 'mp' || s.board === 'up');
        await Syllabus.insertMany(mpSeeds);
      }
    }
  } catch (err) {
    console.warn('Skipping auto-seed due to DB connection timeout/error:', err.message);
  }
};

/**
 * Placeholder curriculum for a board + class that has no curated rows yet.
 *
 * The generated `_id` encodes board, class and index (`curated-<board>-<class>-<i>`) so
 * that `getSyllabusById` can rebuild exactly this subject instead of falling through to
 * an unrelated one.
 */
export const buildDefaultSubjects = (nb, nc, boardDisplayName) => {
  let defaultSubjects;
  if (nb === 'mp') {
    defaultSubjects = [
      { name: 'Mathematics (MPBSE Ganit)', code: `MP-MATH-${nc}`, color: '#4F6EF7', desc: `MP Board Class ${nc} Mathematics curriculum` },
      { name: 'Science (MPBSE Vigyan)', code: `MP-SCI-${nc}`, color: '#22C55E', desc: `MP Board Class ${nc} Science fundamentals` },
      { name: 'Social Science (MPBSE Samajik Vigyan)', code: `MP-SST-${nc}`, color: '#F59E0B', desc: 'MP Board History, Geography, Civics and Economics' },
      { name: 'Hindi (MPBSE Hindi Vishesh)', code: `MP-HIN-${nc}`, color: '#8B5CF6', desc: 'MP Board Hindi Vyakaran, Gadya evam Kavya' },
      { name: 'English (MPBSE English General)', code: `MP-ENG-${nc}`, color: '#EC4899', desc: 'MP Board English Literature and Grammar' }
    ];
  } else if (nb === 'up') {
    defaultSubjects = [
      { name: 'Mathematics (UPMSP Ganit)', code: `UP-MATH-${nc}`, color: '#4F6EF7', desc: `UP Board Class ${nc} Mathematics curriculum` },
      { name: 'Science (UPMSP Vigyan)', code: `UP-SCI-${nc}`, color: '#22C55E', desc: `UP Board Class ${nc} Science fundamentals` },
      { name: 'Social Science (UPMSP Samajik Vigyan)', code: `UP-SST-${nc}`, color: '#F59E0B', desc: 'UP Board Social Science curriculum' },
      { name: 'Hindi (UPMSP Hindi)', code: `UP-HIN-${nc}`, color: '#8B5CF6', desc: 'UP Board Hindi Sahitya evam Vyakaran' },
      { name: 'English (UPMSP English)', code: `UP-ENG-${nc}`, color: '#EC4899', desc: 'UP Board English Literature and Grammar' }
    ];
  } else {
    defaultSubjects = [
      { name: 'Mathematics', code: `MATH-${nc}`, color: '#4F6EF7', desc: 'Numbers, Algebra, Geometry, and Mensuration' },
      { name: 'Science', code: `SCI-${nc}`, color: '#22C55E', desc: 'Physics, Chemistry, and Biology fundamentals' },
      { name: 'English', code: `ENG-${nc}`, color: '#EC4899', desc: 'Grammar, Literature, and Reading Comprehension' },
      { name: 'Social Studies', code: `SST-${nc}`, color: '#F59E0B', desc: 'History, Geography, and Civics' },
      { name: 'Hindi', code: `HIN-${nc}`, color: '#8B5CF6', desc: 'Hindi Vyakaran and Sahitya' }
    ];
  }

  return defaultSubjects.map((d, i) => ({
    _id: `curated-${nb}-${nc}-${i}`,
    board: boardDisplayName,
    class: nc,
    subjectName: d.name,
    subjectCode: d.code,
    description: `Official ${boardDisplayName} Class ${nc} ${d.name} syllabus. ${d.desc}.`,
    color: d.color,
    icon: 'BookOpen',
    status: 'Published',
    isPlaceholder: true,
    chapters: [
      { title: `Chapter 1: ${d.name} Overview & Foundations`, description: 'Core topics and fundamental concepts', progress: 0 },
      { title: `Chapter 2: Advanced ${d.name} Practice`, description: 'Exemplar exercises and practice questions', progress: 0 }
    ],
    adminCurated: true,
    adminName: 'Academic Admin Council'
  }));
};

/** Rebuilds a synthesized subject from a `curated-<board>-<class>-<index>` id. */
export const resolveCuratedId = (id) => {
  const m = /^curated-(.+)-(\d{1,2})-(\d+)$/.exec(String(id || ''));
  if (!m) return null;
  const [, nb, nc, idx] = m;
  if (Number(nc) < 1 || Number(nc) > 12) return null;
  return buildDefaultSubjects(nb, nc, getBoardDisplayName(nb))[Number(idx)] || null;
};

/**
 * @desc    Get all syllabus items (filtered by board, class, status)
 * @route   GET /api/syllabus
 * @access  Public
 */
export const getSyllabuses = async (req, res) => {
  const { board, class: classVal, status, search, stateBoard } = req.query;

  try {
    await seedIfEmpty();

    const queryBoard = stateBoard || board;
    const nb = normBoard(queryBoard);
    const nc = normClass(classVal);
    const boardRegex = getBoardRegex(queryBoard);
    const boardDisplayName = getBoardDisplayName(queryBoard);

    const filter = {};
    if (queryBoard) {
      filter.$or = [
        { board: { $regex: boardRegex } },
        { board: nb }
      ];
    }
    if (classVal && nc) {
      const classFilter = classFilterClause(nc);
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: classFilter }];
        delete filter.$or;
      } else {
        filter.$or = classFilter;
      }
    }
    if (status && status !== 'All') {
      filter.status = { $regex: new RegExp(`^(${status}|Published|Active)$`, 'i') };
    }
    if (search) {
      const searchFilter = [
        { subjectName: { $regex: search, $options: 'i' } },
        { subjectCode: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
      if (filter.$and) {
        filter.$and.push({ $or: searchFilter });
      } else if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: searchFilter }];
        delete filter.$or;
      } else {
        filter.$or = searchFilter;
      }
    }

    // 1. Fetch from Syllabus collection
    const syllabuses = await Syllabus.find(filter).sort({ createdAt: -1 }).maxTimeMS(3000);

    // 2. Fetch from Subject collection (created by Admin)
    const subjectFilter = { isDeleted: false };
    if (queryBoard) {
      subjectFilter.board = { $regex: boardRegex };
    }
    if (classVal && nc) {
      subjectFilter.$or = classFilterClause(nc);
    }
    const adminSubjects = await Subject.find(subjectFilter).sort({ createdAt: -1 }).maxTimeMS(3000);

    // Merge and deduplicate by subject name
    const subjectMap = new Map();

    syllabuses.forEach(s => {
      const key = String(s.subjectName).trim().toLowerCase();
      if (!subjectMap.has(key)) {
        subjectMap.set(key, {
          _id: s._id,
          board: s.board,
          class: s.class,
          subjectName: s.subjectName,
          subjectCode: s.subjectCode || 'SUB-101',
          description: s.description || `Official ${s.subjectName} syllabus curated for ${boardDisplayName}.`,
          color: s.color || '#4F6EF7',
          icon: s.icon || 'BookOpen',
          status: s.status || 'Published',
          chapters: s.chapters || [],
          adminCurated: true,
          adminName: 'Academic Admin Council'
        });
      }
    });

    adminSubjects.forEach(sub => {
      const key = String(sub.subjectName).trim().toLowerCase();
      if (!subjectMap.has(key)) {
        subjectMap.set(key, {
          _id: sub._id,
          board: sub.board || boardDisplayName,
          class: sub.classId || nc,
          subjectName: sub.subjectName,
          subjectCode: sub.subjectCode || 'SUB-101',
          description: sub.description || `Official ${sub.subjectName} syllabus set by Admin.`,
          color: sub.color || '#4F6EF7',
          icon: 'BookOpen',
          status: sub.status === 'Inactive' ? 'Draft' : 'Published',
          chapters: [
            { title: `Chapter 1: ${sub.subjectName} Core Fundamentals`, description: 'Key concepts and topics', progress: 0 }
          ],
          adminCurated: true,
          adminName: 'Academic Admin Council'
        });
      }
    });

    let results = Array.from(subjectMap.values());

    // Fill the rest of the curriculum with placeholders for this exact board + class.
    // Stored rows always win (they are added to subjectMap first), so persisting one
    // subject no longer makes the other curated subjects for that class disappear.
    // Only ever for a class the caller actually asked for, so Class 1 can never be
    // answered with another class's subjects.
    if (nc) {
      buildDefaultSubjects(nb, nc, boardDisplayName).forEach((ph) => {
        const key = String(ph.subjectName).trim().toLowerCase();
        if (!subjectMap.has(key)) subjectMap.set(key, ph);
      });
      results = Array.from(subjectMap.values());
    }

    res.json(results);
  } catch (error) {
    console.warn('MongoDB query failed in getSyllabuses, returning scoped fallback data:', error.message);
    // Never return the whole seed: it is Class 10 data and would be shown for any class.
    const nb = normBoard(stateBoard || board);
    const nc = normClass(classVal);
    const boardRegex = getBoardRegex(stateBoard || board);

    let fallback = DEFAULT_SYLLABUS_SEED.filter((sd) => {
      if ((stateBoard || board) && !(boardRegex.test(String(sd.board)) || String(sd.board) === nb)) return false;
      if (nc && !classMatchRegex(nc).test(String(sd.class))) return false;
      return true;
    });

    if (fallback.length === 0 && nc) {
      fallback = buildDefaultSubjects(nb, nc, getBoardDisplayName(stateBoard || board));
    }
    res.json(fallback);
  }
};

/**
 * @desc    Get single syllabus by ID
 * @route   GET /api/syllabus/:id
 * @access  Public
 */
export const getSyllabusById = async (req, res) => {
  const { id } = req.params;
  try {
    // Stored rows win over anything synthesized. A curated placeholder that an admin
    // has edited is saved under its own 'curated-...' id, so checking the database
    // first is what makes those edits (chapters, topics) visible to students; the
    // synthesized version below is only for ids that were never saved.
    // Syllabus._id is a free-form String ('sys-...'), so any id is queryable here.
    let syllabus = await Syllabus.findById(id).maxTimeMS(3000);

    if (!syllabus) {
      // A synthesized id carries its own board + class; rebuild that exact subject.
      const curated = resolveCuratedId(id);
      if (curated) return res.json(curated);

      const seedMatch = DEFAULT_SYLLABUS_SEED.find((sd) => sd._id === id);
      if (seedMatch) return res.json(seedMatch);
    }

    // Check Subject model if not found. Its _id IS an ObjectId, so gate the lookup:
    // an unparseable id would otherwise throw a CastError into the catch block.
    if (!syllabus && mongoose.Types.ObjectId.isValid(id)) {
      const subjectDoc = await Subject.findById(id).maxTimeMS(3000);
      if (subjectDoc) {
        const subName = subjectDoc.subjectName || 'Subject';
        syllabus = {
          _id: subjectDoc._id,
          board: subjectDoc.board || 'CBSE',
          class: normClass(subjectDoc.classId) ?? subjectDoc.classId ?? null,
          subjectName: subName,
          subjectCode: subjectDoc.subjectCode || 'SUB-101',
          description: subjectDoc.description || `Official ${subName} syllabus set by Admin.`,
          color: subjectDoc.color || '#4F6EF7',
          icon: 'BookOpen',
          status: subjectDoc.status === 'Inactive' ? 'Draft' : 'Published',
          chapters: [
            {
              _id: `ch-sub-${subjectDoc._id}-1`,
              title: `Chapter 1: ${subName} Core Fundamentals`,
              description: 'Key concepts, definition of terms, and foundational theorems',
              progress: 40,
              topics: [
                { name: 'Core Concepts & Terminology', completed: true },
                { name: 'Fundamental Rules & Definitions', completed: false }
              ],
              resources: [
                { title: `${subName} Core Study Guide (PDF)`, type: 'PDF', url: '#' }
              ]
            },
            {
              _id: `ch-sub-${subjectDoc._id}-2`,
              title: `Chapter 2: Advanced ${subName} Practice & Applications`,
              description: 'Exemplar problems, step-by-step solutions, and exam preparation',
              progress: 0,
              topics: [
                { name: 'Advanced Problem Solving', completed: false }
              ],
              resources: []
            }
          ]
        };
        return res.json(syllabus);
      }
    }

    // The id is a valid ObjectId but matches nothing in either collection.
    if (!syllabus) {
      return res.status(404).json({ message: `No syllabus found for id '${id}'.` });
    }

    // Ensure chapters is never empty
    const sObj = syllabus.toObject ? syllabus.toObject() : syllabus;
    if (!sObj.chapters || sObj.chapters.length === 0) {
      const subName = sObj.subjectName || 'Subject';
      sObj.chapters = [
        {
          _id: `ch-${sObj._id}-1`,
          title: `Chapter 1: ${subName} Core Fundamentals`,
          description: 'Key concepts, rules, and foundational topics',
          progress: 30,
          topics: [{ name: 'Introduction & Core Topics', completed: false }]
        },
        {
          _id: `ch-${sObj._id}-2`,
          title: `Chapter 2: Advanced ${subName} Practice`,
          description: 'Exemplar exercises and step-by-step problem solving',
          progress: 0,
          topics: [{ name: 'Advanced Exercises', completed: false }]
        }
      ];
    }

    res.json(sObj);
  } catch (error) {
    console.warn('MongoDB query failed in getSyllabusById:', error.message);
    // Previously fell back to DEFAULT_SYLLABUS_SEED[0] (Class 10 Mathematics), which made
    // every unresolved id render Real Numbers / Polynomials regardless of the real subject.
    res.status(503).json({ message: 'Syllabus is temporarily unavailable. Please retry.' });
  }
};

/**
 * @desc    Create new syllabus item
 * @route   POST /api/syllabus
 * @access  Private/Admin
 */
export const createSyllabus = async (req, res) => {
  const {
    board,
    class: classVal,
    subjectName,
    subjectCode,
    description,
    color,
    icon,
    status,
    chapters
  } = req.body;

  if (!board || !classVal || !subjectName) {
    return res.status(400).json({ message: 'Board, Class, and Subject Name are required.' });
  }

  const normalizedB = normBoard(board);
  const normalizedC = normClass(classVal);
  if (!normalizedC) {
    return res.status(400).json({ message: `Invalid class '${classVal}'. Expected a class from 1 to 12.` });
  }

  const syllabusObj = {
    _id: `sys-${Date.now()}`,
    board: normalizedB,
    class: normalizedC,
    subjectName: subjectName.trim(),
    subjectCode: subjectCode || '',
    description: description || '',
    color: color || '#4F6EF7',
    icon: icon || 'BookOpen',
    status: status || 'Published',
    chapters: chapters || [
      {
        title: `Chapter 1: ${subjectName} Fundamentals`,
        description: `Introductory concepts and topics for ${subjectName}`,
        progress: 0,
        topics: [{ name: 'Overview & Basics', completed: false }]
      }
    ],
    createdBy: req.user ? req.user._id : null
  };

  try {
    const syllabus = new Syllabus(syllabusObj);
    const savedSyllabus = await syllabus.save();

    // Always keep in-memory seed updated for fallbacks
    const existingSeedIdx = DEFAULT_SYLLABUS_SEED.findIndex(s => s._id === syllabusObj._id);
    if (existingSeedIdx !== -1) {
      DEFAULT_SYLLABUS_SEED[existingSeedIdx] = savedSyllabus.toObject ? savedSyllabus.toObject() : savedSyllabus;
    } else {
      DEFAULT_SYLLABUS_SEED.unshift(savedSyllabus.toObject ? savedSyllabus.toObject() : savedSyllabus);
    }

    // Sync to Subject Model for SubjectManagement module
    try {
      await Subject.create({
        subjectName: subjectName.trim(),
        subjectCode: subjectCode || `SUB-${Date.now().toString().slice(-4)}`,
        board: board,
        classId: `Class ${normalizedC}`,
        description: description || '',
        color: color || '#4F6EF7',
        status: status === 'Draft' ? 'Inactive' : 'Active'
      });
    } catch (e) {
      console.warn('Subject sync notice:', e.message);
    }

    res.status(201).json(savedSyllabus);
  } catch (error) {
    console.warn('MongoDB save timed out in createSyllabus, returning created memory item:', error.message);
    const existingSeedIdx = DEFAULT_SYLLABUS_SEED.findIndex(s => s._id === syllabusObj._id);
    if (existingSeedIdx !== -1) {
      DEFAULT_SYLLABUS_SEED[existingSeedIdx] = syllabusObj;
    } else {
      DEFAULT_SYLLABUS_SEED.unshift(syllabusObj);
    }
    res.status(201).json(syllabusObj);
  }
};

/**
 * @desc    Update syllabus item
 * @route   PUT /api/syllabus/:id
 * @access  Private/Admin
 */
export const updateSyllabus = async (req, res) => {
  const {
    board,
    class: classVal,
    subjectName,
    subjectCode,
    description,
    color,
    icon,
    status,
    chapters
  } = req.body;

  let updatedObj = null;

  try {
    const syllabus = await Syllabus.findById(req.params.id).maxTimeMS(3000);
    if (syllabus) {
      if (board !== undefined) syllabus.board = normBoard(board);
      if (classVal !== undefined) syllabus.class = normClass(classVal);
      if (subjectName !== undefined) syllabus.subjectName = subjectName;
      if (subjectCode !== undefined) syllabus.subjectCode = subjectCode;
      if (description !== undefined) syllabus.description = description;
      if (color !== undefined) syllabus.color = color;
      if (icon !== undefined) syllabus.icon = icon;
      if (status !== undefined) syllabus.status = status;
      if (chapters !== undefined) {
        syllabus.chapters = chapters;
        syllabus.markModified('chapters');
      }

      const savedSyllabus = await syllabus.save();
      updatedObj = savedSyllabus.toObject ? savedSyllabus.toObject() : savedSyllabus;
    }
  } catch (error) {
    console.warn('MongoDB update failed in updateSyllabus:', error.message);
  }

  // The id is not in MongoDB. This is the normal path for a curated placeholder
  // ("curated-<board>-<class>-<n>"), which getSyllabuses synthesizes for a board+class
  // that has no stored rows yet. Editing one used to report success and persist
  // nothing, so the admin's chapters/topics silently vanished on the next fetch.
  // Persist it instead, reusing the id (Syllabus._id is a String) so the edit is
  // idempotent and the stored row replaces the placeholder from then on.
  if (!updatedObj) {
    const seedMatch = DEFAULT_SYLLABUS_SEED.find(s => s._id === req.params.id);
    const draft = {
      _id: req.params.id,
      board: board !== undefined ? normBoard(board) : (seedMatch?.board || 'cbse'),
      class: classVal !== undefined ? normClass(classVal) : (seedMatch?.class ?? null),
      subjectName: subjectName !== undefined ? subjectName : (seedMatch?.subjectName || 'Subject'),
      subjectCode: subjectCode !== undefined ? subjectCode : (seedMatch?.subjectCode || ''),
      description: description !== undefined ? description : (seedMatch?.description || ''),
      color: color !== undefined ? color : (seedMatch?.color || '#4F6EF7'),
      icon: icon !== undefined ? icon : (seedMatch?.icon || 'BookOpen'),
      status: status !== undefined ? status : (seedMatch?.status || 'Published'),
      chapters: chapters !== undefined ? chapters : (seedMatch?.chapters || [])
    };

    if (draft.class && draft.subjectName) {
      try {
        const created = await Syllabus.findOneAndUpdate(
          { _id: draft._id },
          { $set: draft },
          { new: true, upsert: true, setDefaultsOnInsert: true, maxTimeMS: 3000 }
        );
        updatedObj = created?.toObject ? created.toObject() : created;
      } catch (error) {
        console.warn('MongoDB upsert failed in updateSyllabus:', error.message);
      }
    }
    if (!updatedObj) updatedObj = draft;
  }

  // Sync with in-memory seed list so re-fetching immediately reflects the updated chapters
  const seedIdx = DEFAULT_SYLLABUS_SEED.findIndex(s => s._id === req.params.id);
  if (seedIdx !== -1) {
    DEFAULT_SYLLABUS_SEED[seedIdx] = { ...DEFAULT_SYLLABUS_SEED[seedIdx], ...updatedObj };
  } else {
    DEFAULT_SYLLABUS_SEED.unshift(updatedObj);
  }

  res.json(updatedObj);
};

/**
 * @desc    Delete syllabus item
 * @route   DELETE /api/syllabus/:id
 * @access  Private/Admin
 */
export const deleteSyllabus = async (req, res) => {
  try {
    const syllabus = await Syllabus.findById(req.params.id).maxTimeMS(3000);
    if (syllabus) {
      await syllabus.deleteOne();
    }
  } catch (error) {
    console.warn('MongoDB delete failed in deleteSyllabus:', error.message);
  }

  // Also remove from in-memory seed array
  const seedIdx = DEFAULT_SYLLABUS_SEED.findIndex(s => s._id === req.params.id);
  if (seedIdx !== -1) {
    DEFAULT_SYLLABUS_SEED.splice(seedIdx, 1);
  }

  res.json({ message: 'Syllabus item removed successfully', id: req.params.id });
};
