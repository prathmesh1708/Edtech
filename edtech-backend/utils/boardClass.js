import { escapeRegex } from './regex.js';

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
    default: return new RegExp(escapeRegex(nb), 'i');
  }
};

export const normClass = (c) => {
  if (c === undefined || c === null || String(c).trim() === '') return null;
  const match = String(c).match(/\d+/);
  if (!match) return null;
  const n = Number(match[0]);
  return n >= 1 && n <= 12 ? String(n) : null;
};

export const classMatchRegex = (nc) => new RegExp(`^\\s*(class\\s*[-_]?\\s*)?0*${nc}\\s*(st|nd|rd|th)?\\s*$`, 'i');

export const classFilterClause = (nc) => {
  const re = classMatchRegex(nc);
  return [{ class: re }, { classId: re }];
};

export const boardClassClauses = (board, classVal) => {
  const clauses = [];
  if (board) clauses.push({ $or: [{ board: { $regex: getBoardRegex(board) } }, { board: normBoard(board) }] });
  const nc = normClass(classVal);
  if (nc) clauses.push({ $or: classFilterClause(nc) });
  return clauses;
};
