import { cleanFilenameTitle, normaliseTitle } from './chapterStructure.js';

/*
 * Which of a chapter's two PDF fields a file belongs to: 'chapter' (what the student
 * reads) or 'question' (question banks, PYQs, worksheets). Everything that guesses this
 * from a name lives here, so the importer, the schema default and the data migration
 * cannot disagree. A guess is only ever a default: a stored category always wins.
 */
export const RESOURCE_CATEGORIES = ['chapter', 'question'];

const QUESTION_WORDS =
  '(?<![a-z])(?:questions?|ques|pyqs?|mcqs?|worksheets?|previous\\s+years?|(?:sample|practice|question)\\s+(?:papers?|banks?))(?![a-z])|प्रश्न';
const HAS_QUESTION_WORD = new RegExp(QUESTION_WORDS, 'i');
const ALL_QUESTION_WORDS = new RegExp(QUESTION_WORDS, 'gi');
const QUALIFIERS = /(?<![a-z])(?:important|imp|extra|additional|practice|papers?|banks?)(?![a-z])/gi;
const JOINERS = '(?:and|of|for|from|on|with)';

const words = (name) => String(name ?? '').replace(/\.pdf$/i, '').replace(/[-_.\s]+/g, ' ').trim();

export const isQuestionName = (name) => HAS_QUESTION_WORD.test(words(name));

/** The category a resource gets when nobody chose one. */
export function defaultCategory(resource) {
  const { title, type, pageStart } = resource || {};
  // Only a whole PDF can be a question paper: a page range is a slice of the chapter's own book.
  if (String(type || 'pdf').toLowerCase() !== 'pdf' || pageStart != null) return 'chapter';
  return isQuestionName(title) ? 'question' : 'chapter';
}

/** Stored category, or the default for a row saved before the field existed (lean reads). */
export const categoryOf = (resource) =>
  RESOURCE_CATEGORIES.includes(resource?.category) ? resource.category : defaultCategory(resource);

/*
 * Category of one file in an imported folder. The names of folders inside the chapter's
 * own folder count too ("Optics/Questions/set-1.pdf"); the picked folder and the
 * chapter's folder do not, or one called "Questions" would claim every file in it.
 */
export function categoryForImportedFile({ relativePath, filename, title }) {
  const segments = String(relativePath || filename || '').split('/').filter(Boolean);
  const names = segments.length > 2 ? segments.slice(2) : segments.slice(-1);
  return [...names, title].some(isQuestionName) ? 'question' : 'chapter';
}

/*
 * What a filename says its chapter is, with the question wording removed, so
 * "Light - Important Questions.pdf" lines up with "02 Light.pdf". Empty when the name
 * holds nothing but question wording.
 */
export function chapterMatchName(filename) {
  const title = cleanFilenameTitle(filename);
  if (!isQuestionName(title)) return normaliseTitle(title);
  const rest = title.replace(ALL_QUESTION_WORDS, ' ').replace(QUALIFIERS, ' ').trim();
  if (!rest) return '';
  return normaliseTitle(rest)
    .replace(new RegExp(`^(?:${JOINERS}(?:\\s+|$))+`), '')
    .replace(new RegExp(`(?:\\s+${JOINERS})+$`), '');
}
