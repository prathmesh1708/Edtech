/**
 * Build the URL a student actually opens for a resource.
 *
 * A whole-subject PDF imported into the syllabus is attached to many chapters
 * at once: every chapter carries the same file URL and differs only by its
 * `pageStart`/`pageEnd`. Opening the bare URL would drop the student at page 1
 * of the book, so the `#page=N` fragment (honoured by browsers' built-in PDF
 * viewers) is what makes a per-chapter link meaningful. A viewer that ignores
 * the fragment still opens the file, just at page 1.
 */

import { isSafeUrl } from './resourceUtils.js';

export function resourceOpenUrl(resource) {
  const url = resource?.url;
  if (!isSafeUrl(url)) return '';
  if (resource.pageStart == null || resource.pageStart === '') return url;
  // Drop any existing fragment so re-imports can never stack `#page=` values.
  const base = url.split('#')[0];
  return `${base}#page=${resource.pageStart}`;
}
