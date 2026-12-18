/**
 * The two field-by-field rebuilds the Chapters & Topics Builder puts every
 * chapter through: `toFormChapter` on the way into the form, and
 * `cleanChaptersForSave` on the way back out to `PUT /api/syllabus/:id`.
 *
 * They live here, beside `resourceUtils`, because this is where provenance lives
 * or dies. Both functions list the fields they keep, so a field nobody added to
 * both is silently dropped on the next Save — which has already cost this feature
 * twice, once for resources and once for chapters and topics. A chapter that
 * loses `source` is indistinguishable from a hand-made one, which means the merge
 * will never touch it again: every later re-import of that PDF appends a duplicate
 * instead of updating it. Nothing else in the app notices, so the tests beside
 * this file are the only thing standing between that and a green suite.
 */
import { normalizeResources, cleanResourcesForSave } from './resourceUtils.js';

/**
 * Stored chapter -> form chapter. `source` is carried so a PDF-imported chapter or
 * topic is still recognised as import-owned (and hand-made ones as untouchable)
 * after the next Save. It is spread as-is rather than rebuilt field by field: the
 * import owns its shape, and a copy here would be a third place to forget a field.
 */
export const toFormChapter = (ch) => ({
  ...(ch._id ? { _id: ch._id } : {}),
  title: ch.title || '',
  description: ch.description || '',
  progress: ch.progress || 0,
  ...(ch.source ? { source: ch.source } : {}),
  resources: normalizeResources(ch.resources),
  topics: ch.topics && ch.topics.length > 0
    ? ch.topics.map(t => (typeof t === 'string'
        ? { name: t, resources: [] }
        : { ...(t._id ? { _id: t._id } : {}), name: t.name, completed: Boolean(t.completed), ...(t.source ? { source: t.source } : {}), resources: normalizeResources(t.resources) }))
    : [{ name: 'Topic 1', resources: [] }]
});

/**
 * Form chapters -> the `chapters[]` the save sends. Trims, supplies a fallback
 * title and topic, drops blank topic names, and keeps every `_id` and `source`.
 */
export const cleanChaptersForSave = (chapters) =>
  (chapters || []).map((ch, i) => ({
    ...(ch._id ? { _id: ch._id } : {}),
    title: ch.title?.trim() || `Chapter ${i + 1}: Overview`,
    description: ch.description?.trim() || '',
    progress: Number(ch.progress) || 0,
    resources: cleanResourcesForSave(ch.resources),
    ...(ch.source ? { source: ch.source } : {}),
    topics: (ch.topics || [])
      .map(t => typeof t === 'string'
        ? { name: t.trim(), completed: false, resources: [] }
        : { ...(t?._id ? { _id: t._id } : {}), ...(t?.source ? { source: t.source } : {}), name: (t?.name || '').trim(), completed: Boolean(t?.completed), resources: cleanResourcesForSave(t?.resources) })
      .filter(t => t.name.length > 0)
  })).map(ch => ({
    ...ch,
    topics: ch.topics.length > 0 ? ch.topics : [{ name: 'Topic 1', completed: false, resources: [] }]
  }));
