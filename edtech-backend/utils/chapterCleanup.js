import { isQuestionName } from './resourceCategory.js';

/*
 * Two leftovers of older versions, recognised in one place for both the importer and
 * scripts/migrate-question-pdfs.js. Pure functions over plain chapter objects.
 */

const STARTER_TITLES = new Set(['Chapter 1: Overview & Intro', 'Chapter 1: Fundamentals']);
const STARTER_DESCRIPTIONS = new Set(['', 'Basic fundamentals and core topics']);
const STARTER_TOPICS = new Set(['Topic 1', 'Topic 1.1']);

/*
 * True for the empty chapter the admin form used to add to every new subject, and only
 * while nobody has used it: any edit, attachment or progress makes it a real chapter.
 */
export function isStarterChapter(chapter) {
  return (
    STARTER_TITLES.has(chapter?.title) &&
    STARTER_DESCRIPTIONS.has(chapter.description || '') &&
    !chapter.source?.kind &&
    !chapter.progress &&
    !(chapter.resources || []).length &&
    (chapter.topics || []).every(
      (t) => STARTER_TOPICS.has(t.name) && !t.completed && !(t.resources || []).length
    )
  );
}

const isImported = (row) => row?.source?.kind === 'pdf-import';

/*
 * Folder imports used to store a chapter's question PDF as a topic ("Important
 * Questions and PYQs"). Moves those files to the chapter itself as question PDFs and
 * drops the topic that only held them. A topic an admin made or attached anything to is
 * left alone, as is one `keep` names. Returns the same object when there is nothing to move.
 */
export function liftQuestionTopics(chapter, { keep = () => false } = {}) {
  const chapterUrls = new Set((chapter.resources || []).map((r) => r.url));
  const moved = [];
  const topics = (chapter.topics || []).filter((topic) => {
    const resources = topic.resources || [];
    const onlyQuestionFiles =
      isImported(topic) &&
      isQuestionName(topic.name) &&
      !keep(topic) &&
      resources.length > 0 &&
      resources.every((r) => isImported(r) && r.url && r.pageStart == null && !chapterUrls.has(r.url));
    if (onlyQuestionFiles) moved.push(...resources.map((r) => ({ ...r, category: 'question' })));
    return !onlyQuestionFiles;
  });
  if (!moved.length) return chapter;
  return { ...chapter, topics, resources: [...(chapter.resources || []), ...moved] };
}
