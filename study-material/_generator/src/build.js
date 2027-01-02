'use strict';
/*
 * Build the Class 9 study-material folder tree.
 *
 *   node src/build.js                 every subject that has content files
 *   node src/build.js science         one subject
 *   node src/build.js science 1       one chapter
 *
 * The output layout is dictated by the admin folder import, not by taste
 * (edtech-frontend/src/utils/folderImport.js + backend utils/resourceCategory.js):
 *
 *   out/CBSE/Class 9/Science/01 Matter in Our Surroundings/
 *       01 Matter in Our Surroundings.pdf                      <- chapter PDF
 *       01 Matter in Our Surroundings - Important Questions and PYQs.pdf
 *
 * A sub-folder is one chapter; the PDF named exactly like its folder is that
 * chapter's own document; and "Questions" in the second name is what files it
 * under the chapter's Questions card rather than as a second chapter. Renaming
 * either file breaks the import, so the names are derived here, never typed.
 */
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const { chapterHtml, questionsHtml } = require('./template.js');
const { validateChapter } = require('./validate.js');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.resolve(ROOT, '..', 'out');

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const pad2 = (n) => String(n).padStart(2, '0');
/* Windows and macOS both refuse these in a filename; a chapter title may contain one. */
const safe = (s) => String(s).replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();

const logoDataUri = () => {
  const p = path.join(ROOT, 'assets', 'logo.png');
  if (!fs.existsSync(p)) return '';
  return `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
};

async function renderPdf(page, { html, header, footer }, file) {
  await page.setContent(html, { waitUntil: 'load' });
  await page.pdf({
    path: file,
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: header,
    footerTemplate: footer,
    margin: { top: '18mm', bottom: '16mm', left: '14mm', right: '14mm' }
  });
}

async function main() {
  const [onlySubject, onlyChapter] = process.argv.slice(2);
  const syllabus = JSON.parse(fs.readFileSync(path.join(ROOT, 'syllabus', 'class9.json'), 'utf8'));
  const logo = logoDataUri();

  // Load and validate everything before opening a browser: a content error should
  // cost a second, not a full render run, and must never leave half a subject on disk.
  const jobs = [];
  const errors = [];
  for (const subject of syllabus.subjects) {
    if (onlySubject && subject.slug !== onlySubject) continue;
    for (const meta of subject.chapters) {
      if (onlyChapter && Number(onlyChapter) !== meta.number) continue;
      const slug = `${pad2(meta.number)}-${meta.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
      const file = path.join(ROOT, 'content', subject.slug, `${slug}.json`);
      if (!fs.existsSync(file)) continue; // not written yet
      const ch = {
        board: syllabus.board,
        classId: syllabus.classId,
        subject: subject.name,
        unit: meta.unit,
        ...JSON.parse(fs.readFileSync(file, 'utf8'))
      };
      const found = validateChapter(ch, { expected: meta });
      if (found.length) {
        errors.push(`${subject.name} ch.${meta.number} (${path.relative(ROOT, file)}):\n  - ${found.join('\n  - ')}`);
        continue;
      }
      jobs.push({ subject, meta, ch });
    }
  }

  if (errors.length) {
    console.error(`\nContent errors - nothing was rendered:\n\n${errors.join('\n\n')}\n`);
    process.exit(1);
  }
  if (!jobs.length) {
    console.error('No content files found for that selection.');
    process.exit(1);
  }

  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new' });
  const page = await browser.newPage();
  try {
    for (const { subject, meta, ch } of jobs) {
      const folderName = `${pad2(meta.number)} ${safe(meta.name)}`;
      const dir = path.join(OUT, syllabus.board, syllabus.classId, safe(subject.name), folderName);
      fs.mkdirSync(dir, { recursive: true });

      await renderPdf(page, chapterHtml(ch, logo), path.join(dir, `${folderName}.pdf`));
      await renderPdf(page, questionsHtml(ch, logo),
        path.join(dir, `${folderName} - Important Questions and PYQs.pdf`));

      console.log(`${subject.name} ch.${meta.number}  ${folderName}  (2 PDFs, ${ch.questions.length} questions)`);
    }
  } finally {
    await browser.close();
  }
  console.log(`\nDone. ${jobs.length * 2} PDFs in ${path.relative(process.cwd(), OUT)}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
