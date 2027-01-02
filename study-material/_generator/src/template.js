'use strict';
/*
 * Study Wisely study-material templates: content JSON -> print-ready HTML.
 *
 * The look is fixed here so every chapter of every subject prints identically:
 * navy headings, banded tables, a diagonal STUDY WISELY watermark on each page,
 * and the brand line in the running header and footer. Those marks are the point
 * of the deliverable - they are what identifies a page as Study Wisely's - so
 * nothing below may make them optional per chapter.
 *
 * The <h1> is also machine-readable: the backend importer reads a chapter's title
 * out of its PDF text (POST /api/syllabus-import/analyze-file -> readChapterTitle),
 * so the <h1> must be the bare chapter name and nothing else.
 */

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/*
 * A very small inline markup, so content JSON can emphasise a term without
 * carrying raw HTML (which would let a content file break the page layout):
 *   **bold**  *italic*  `code`
 */
const inline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+?)\*/g, '$1<em>$2</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>');

const BRAND = 'Study Wisely';
/*
 * Printed under the title of every question paper. It has to stay accurate:
 * Class 9 is assessed in school, so there is no CBSE board paper to quote, and
 * saying otherwise on a branded page would be a false claim about the source.
 */
const DEFAULT_SOURCE_NOTE =
  'Class 9 is assessed by the school, so there is no CBSE board paper for this chapter. ' +
  'Questions marked with a source are based on the NCERT textbook exercises and the NCERT Exemplar; ' +
  'Study Wisely has reworded them and written every answer. The rest are questions asked often in school ' +
  'examinations. Syllabus reference: ncert.nic.in and cbseacademic.nic.in. Study Wisely is not connected with CBSE or NCERT.';
const SITE = 'www.studywisely.in';

const css = (logoDataUri) => `
  @page { size: A4; margin: 18mm 14mm 16mm 14mm; }
  * { box-sizing: border-box; }
  html { color-scheme: only light; }
  body {
    background: #ffffff; margin: 0; font-family: "Lato", "Helvetica Neue", Arial, sans-serif;
    font-size: 10.5pt; line-height: 1.5; color: #1f2933; position: relative;
  }
  h1, h2, h3 { color: #12507d; margin: 0; }
  h1 { font-size: 26pt; line-height: 1.15; font-weight: 800; letter-spacing: -0.2pt; }
  h2 { font-size: 14pt; margin: 18pt 0 7pt; padding-bottom: 4pt; border-bottom: 2px solid #12507d; }
  h3 { font-size: 11.5pt; margin: 13pt 0 5pt; }
  p { margin: 0 0 7pt; }
  code { font-family: "SFMono-Regular", Consolas, monospace; font-size: 0.92em; }

  /* Masthead */
  .masthead { display: flex; gap: 14pt; align-items: flex-start; }
  .masthead img { width: 86pt; margin-top: 2pt; }
  .eyebrow { color: #12507d; font-weight: 700; font-size: 10.5pt; margin: 0 0 3pt; }
  .subtitle { color: #4a5a68; font-size: 10.5pt; margin: 5pt 0 0; }
  .rule { height: 3pt; background: #12507d; margin: 12pt 0 0; }

  /* Callouts */
  .summary { background: #eaf2f9; border-radius: 4pt; padding: 11pt 13pt; margin: 14pt 0 0; }
  .summary h2 { border: 0; margin: 0 0 5pt; padding: 0; font-size: 13pt; }
  .summary p:last-child { margin-bottom: 0; }
  .note { color: #5b6b79; font-size: 9pt; margin-top: 6pt; }

  /* Tables */
  table { width: 100%; border-collapse: collapse; margin: 8pt 0 4pt; font-size: 10pt; }
  th { background: #12507d; color: #fff; text-align: left; font-weight: 700; }
  th, td { border: 0.6pt solid #cfdce7; padding: 5.5pt 8pt; vertical-align: top; }
  tbody tr:nth-child(even) { background: #f3f7fb; }

  ul, ol { margin: 0 0 7pt; padding-left: 16pt; }
  li { margin-bottom: 3pt; }
  ul.dotted { list-style: none; padding-left: 12pt; }
  ul.dotted li::before { content: "\\2022"; color: #e08a2e; font-weight: 700; margin-left: -12pt; padding-right: 6pt; }

  /* Questions */
  .qsection { margin-top: 16pt; }
  .q { margin: 0 0 11pt; page-break-inside: avoid; display: flex; gap: 9pt; }
  .qnum { color: #12507d; font-weight: 800; min-width: 20pt; }
  .qbody { flex: 1; }
  .opts { display: flex; flex-wrap: wrap; margin: 4pt 0 0; }
  .opts span { width: 25%; padding-right: 6pt; font-size: 10pt; }
  .tag { font-size: 8.5pt; font-weight: 700; margin: 3pt 0 0; }
  .tag.pyq { color: #12507d; }
  .tag.imp { color: #8a93a0; font-weight: 600; }
  .ans { background: #eef7f1; border-radius: 3pt; padding: 7pt 10pt; margin-top: 5pt; }
  .ans p { margin: 0 0 4pt; } .ans p:last-child { margin-bottom: 0; }
  .ans b { color: #1b7a46; }

  /* Watermark: one per printed page, behind the text. */
  .wm { position: fixed; inset: 0; z-index: -1; pointer-events: none; }
  .wm span {
    position: absolute; top: 46%; left: 50%;
    transform: translate(-50%, -50%) rotate(-30deg);
    font-size: 54pt; font-weight: 800; letter-spacing: 6pt;
    color: #12507d; opacity: 0.055; white-space: nowrap;
  }
  .logo-hidden { display: none; }
`;

/** Running header/footer; puppeteer renders these on every page. */
const headerTemplate = (right) => `
  <div style="font-family:Arial,sans-serif;font-size:7pt;width:100%;padding:0 14mm;
              color:#12507d;display:flex;justify-content:space-between;">
    <span style="font-weight:700;">${esc(BRAND)}</span>
    <span style="color:#5b6b79;">${esc(right)}</span>
  </div>`;

const footerTemplate = () => `
  <div style="font-family:Arial,sans-serif;font-size:7pt;width:100%;padding:0 14mm;
              color:#5b6b79;display:flex;justify-content:space-between;">
    <span>&copy; ${esc(BRAND)} &middot; ${esc(SITE)}</span>
    <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
  </div>`;

const table = (headers, rows) => `
  <table><thead><tr>${headers.map((h) => `<th>${inline(h)}</th>`).join('')}</tr></thead>
  <tbody>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;

const list = (items, dotted) =>
  `<ul class="${dotted ? 'dotted' : ''}">${items.map((i) => `<li>${inline(i)}</li>`).join('')}</ul>`;

/** A content section: {heading, type: 'text'|'list'|'table', ...}. */
const section = (s) => {
  const head = s.heading ? `<h2>${inline(s.heading)}</h2>` : '';
  if (s.type === 'table') return head + table(s.headers, s.rows) + (s.note ? `<p class="note">${inline(s.note)}</p>` : '');
  if (s.type === 'list') return head + list(s.items, s.dotted);
  const paras = (Array.isArray(s.text) ? s.text : [s.text]).map((t) => `<p>${inline(t)}</p>`).join('');
  return head + paras;
};

const shell = ({ title, headerRight, logo, body }) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>${css(logo)}</style></head>
<body>
<div class="wm"><span>STUDY WISELY</span></div>
${body}
</body></html>`;

const masthead = ({ logo, eyebrow, title, subtitle }) => `
  <div class="masthead">
    ${logo ? `<img src="${logo}" alt="${esc(BRAND)}">` : ''}
    <div>
      <p class="eyebrow">${inline(eyebrow)}</p>
      <h1>${esc(title)}</h1>
      ${subtitle ? `<p class="subtitle">${inline(subtitle)}</p>` : ''}
    </div>
  </div>
  <div class="rule"></div>`;

/** PDF 1 - chapter notes, important topics and formulas. */
function chapterHtml(ch, logo) {
  const eyebrow = `${ch.board} ${ch.classId} ${ch.subject} \u00b7 Chapter ${ch.number}`;
  const body = [
    masthead({ logo, eyebrow, title: ch.name, subtitle: ch.subtitle }),
    `<div class="summary"><h2>Chapter summary</h2><p>${inline(ch.summary)}</p></div>`,
    ...ch.sections.map(section)
  ].join('\n');
  return {
    html: shell({ title: `${ch.name} - ${BRAND}`, logo, body }),
    header: headerTemplate(`${ch.classId} ${ch.subject} \u00b7 ${ch.name}`),
    footer: footerTemplate()
  };
}

const MARK_HEADINGS = {
  1: '1-mark questions',
  2: '2-mark questions',
  3: '3-mark questions',
  4: 'Case studies (4 marks)',
  5: '5-mark questions'
};

const question = (q, n) => {
  const opts = q.options
    ? `<div class="opts">${q.options
        .map((o, i) => `<span>(${'abcd'[i]}) ${inline(o)}</span>`)
        .join('')}</div>`
    : '';
  const tag = q.pyq
    ? `<p class="tag pyq">Based on ${inline(q.pyq)}</p>`
    : '<p class="tag imp">Important question</p>';
  const answer = (Array.isArray(q.answer) ? q.answer : [q.answer])
    .map((a, i) => (i === 0 ? `<p><b>Answer</b> ${inline(a)}</p>` : `<p>${inline(a)}</p>`))
    .join('');
  return `<div class="q"><div class="qnum">${n}.</div><div class="qbody">
    <div>${inline(q.q)}</div>${opts}${tag}
    <div class="ans">${answer}</div>
  </div></div>`;
};

/** PDF 2 - important questions and PYQs. */
function questionsHtml(ch, logo) {
  const qs = ch.questions;
  const pyqCount = qs.filter((q) => q.pyq).length;
  const eyebrow = `${ch.board} ${ch.classId} ${ch.subject} \u00b7 Chapter ${ch.number}`;
  // Says where the tagged questions come from, never more than is true: for a class
  // with no board paper that is NCERT, not CBSE. `sourceLabel` lets a later class
  // (10, 12) say "CBSE board and sample papers" without touching this template.
  const subtitle = `${ch.name} \u00b7 ${qs.length} questions with answers, ${pyqCount} based on ${
    ch.sourceLabel || 'NCERT exercises and the NCERT Exemplar'
  }`;

  let n = 0;
  const groups = [1, 2, 3, 4, 5]
    .map((marks) => {
      const inGroup = qs.filter((q) => q.marks === marks);
      if (!inGroup.length) return '';
      return `<div class="qsection"><h2>${MARK_HEADINGS[marks]}</h2>${inGroup
        .map((q) => question(q, ++n))
        .join('')}</div>`;
    })
    .join('\n');

  const body = [
    masthead({ logo, eyebrow, title: 'Important Questions and PYQs', subtitle }),
    `<p class="note" style="margin-top:12pt;">${inline(ch.sourceNote || DEFAULT_SOURCE_NOTE)}</p>`,
    groups
  ].join('\n');

  return {
    html: shell({ title: `${ch.name} Questions - ${BRAND}`, logo, body }),
    header: headerTemplate(`${ch.classId} ${ch.subject} \u00b7 ${ch.name} \u00b7 Questions`),
    footer: footerTemplate()
  };
}

module.exports = { chapterHtml, questionsHtml, BRAND, SITE };
