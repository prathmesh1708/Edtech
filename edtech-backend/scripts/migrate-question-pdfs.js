/*
 * One-time clean-up for the Chapter PDF / Question PDF split:
 *   - question PDFs that older folder imports stored as a topic move to the chapter;
 *   - every stored PDF gets its `category` written down;
 *   - the empty starter chapter is removed from subjects that also have real chapters.
 *
 *   node scripts/migrate-question-pdfs.js           preview only, changes nothing
 *   node scripts/migrate-question-pdfs.js --apply   saves a backup file, then writes
 *
 * Safe to run again: a migrated subject has nothing left to change.
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import Syllabus from '../models/Syllabus.js';
import Chapter from '../models/Chapter.js';
import { planQuestionPdfMigration } from '../utils/questionPdfMigration.js';

const apply = process.argv.includes('--apply');

async function main() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set.');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false });
  console.log(`Database: ${mongoose.connection.name} on ${mongoose.connection.host}`);

  // A chapter that also exists in Chapter Management is not a leftover.
  const [rows, managed] = await Promise.all([
    Syllabus.find({ isDeleted: { $ne: true } }).lean(),
    Chapter.find({ isDeleted: false }).select('_id').lean(),
  ]);
  const keepChapterIds = new Set(managed.map((c) => String(c._id)));

  const changes = rows
    .map((row) => ({ row, plan: planQuestionPdfMigration(row.chapters, { keepChapterIds }) }))
    .filter(({ plan }) => plan);

  for (const { row, plan } of changes) {
    console.log(`\n${row.board.toUpperCase()} class ${row.class} ${row.subjectName} (${row._id})`);
    console.log(`  chapters: ${row.chapters.length} -> ${plan.chapters.length}`);
    plan.removed.forEach((title) => console.log(`  remove empty chapter "${title}"`));
    plan.moved.forEach((m) => console.log(`  move to Question PDF: "${m.title}" in "${m.chapter}"`));
    if (plan.categorised) console.log(`  label ${plan.categorised} other PDF(s)/video(s) with a category`);
  }
  console.log(`\n${changes.length} of ${rows.length} subjects would change.`);

  if (!apply) {
    console.log('Preview only: nothing was written. Run again with --apply to make these changes.');
    return;
  }
  if (!changes.length) return;

  const dir = path.join(process.cwd(), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const backup = path.join(dir, `question-pdfs-${Date.now()}.json`);
  fs.writeFileSync(backup, JSON.stringify(changes.map(({ row }) => row), null, 2));
  console.log(`Backup of the ${changes.length} subjects: ${backup}`);

  let written = 0;
  for (const { row, plan } of changes) {
    // Matching updatedAt skips a subject an admin saved after it was read above.
    const res = await Syllabus.updateOne(
      { _id: row._id, updatedAt: row.updatedAt },
      { $set: { chapters: plan.chapters } },
      { runValidators: true }
    );
    if (res.modifiedCount === 1) written += 1;
    else console.warn(`Skipped ${row.subjectName} (${row._id}): it changed meanwhile. Run the script again.`);
  }
  console.log(`Updated ${written} of ${changes.length} subjects.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
