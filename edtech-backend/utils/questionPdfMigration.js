import { categoryOf } from './resourceCategory.js';
import { isStarterChapter, liftQuestionTopics } from './chapterCleanup.js';

const withCategories = (resources, count) =>
  (resources || []).map((r) => {
    if (r.category) return r;
    count.categorised += 1;
    return { ...r, category: categoryOf(r) };
  });

/*
 * What scripts/migrate-question-pdfs.js would make of one stored subject's chapters.
 * Pure, so the preview and the real run cannot differ. `null` when nothing changes.
 *
 * `keepChapterIds` are starter chapters something else still refers to.
 */
export function planQuestionPdfMigration(chapters, { keepChapterIds = new Set() } = {}) {
  const stored = chapters || [];
  const hasRealChapter = stored.some((ch) => !isStarterChapter(ch));
  const moved = [];
  const removed = [];
  const count = { categorised: 0 };
  const next = [];

  for (const chapter of stored) {
    if (hasRealChapter && isStarterChapter(chapter) && !keepChapterIds.has(String(chapter._id))) {
      removed.push(chapter.title);
      continue;
    }
    const lifted = liftQuestionTopics(chapter);
    if (lifted !== chapter) {
      const before = new Set((chapter.resources || []).map((r) => r.url));
      for (const r of lifted.resources) {
        if (!before.has(r.url)) moved.push({ chapter: chapter.title, title: r.title });
      }
    }
    next.push({
      ...lifted,
      resources: withCategories(lifted.resources, count),
      topics: (lifted.topics || []).map((t) => ({ ...t, resources: withCategories(t.resources, count) })),
    });
  }

  if (!moved.length && !removed.length && !count.categorised) return null;
  return { chapters: next, moved, removed, categorised: count.categorised };
}
