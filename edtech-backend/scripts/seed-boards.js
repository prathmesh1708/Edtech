// One-time idempotent seed script to populate all 23 standard Education Boards
// and a default Master Syllabus framework in MongoDB (does NOT re-enable auto-seed-on-read).
//
// Run: node scripts/seed-boards.js
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import Board from '../models/Board.js';
import GlobalSyllabus from '../models/GlobalSyllabus.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), quiet: true });

const DEFAULT_BOARDS = [
  // National & International (4)
  { boardName: 'CBSE', code: 'CBSE-IND', boardType: 'National', stateName: '', stateCode: '', description: 'Central Board of Secondary Education', status: 'Active' },
  { boardName: 'ICSE', code: 'CISCE-IND', boardType: 'National', stateName: '', stateCode: '', description: 'Indian Certificate of Secondary Education', status: 'Active' },
  { boardName: 'IB', code: 'IB-INT', boardType: 'International', stateName: '', stateCode: '', description: 'International Baccalaureate Organization', status: 'Active' },
  { boardName: 'Cambridge', code: 'CIE-UK', boardType: 'International', stateName: '', stateCode: '', description: 'Cambridge Assessment International Education', status: 'Active' },
  // State Boards (19)
  { boardName: 'UP Board', code: 'UPMSP', boardType: 'State Board', stateName: 'Uttar Pradesh', stateCode: 'UP', description: 'Uttar Pradesh Board of High School and Intermediate Education', status: 'Active' },
  { boardName: 'MP Board', code: 'MPBSE', boardType: 'State Board', stateName: 'Madhya Pradesh', stateCode: 'MP', description: 'Madhya Pradesh Board of Secondary Education', status: 'Active' },
  { boardName: 'Maharashtra Board', code: 'MSBSHSE', boardType: 'State Board', stateName: 'Maharashtra', stateCode: 'MH', description: 'Maharashtra State Board of Secondary and Higher Secondary Education', status: 'Active' },
  { boardName: 'Bihar Board', code: 'BSEB', boardType: 'State Board', stateName: 'Bihar', stateCode: 'BR', description: 'Bihar School Examination Board', status: 'Active' },
  { boardName: 'Rajasthan Board', code: 'RBSE', boardType: 'State Board', stateName: 'Rajasthan', stateCode: 'RJ', description: 'Board of Secondary Education Rajasthan', status: 'Active' },
  { boardName: 'Gujarat Board', code: 'GSEB', boardType: 'State Board', stateName: 'Gujarat', stateCode: 'GJ', description: 'Gujarat Secondary and Higher Secondary Education Board', status: 'Active' },
  { boardName: 'Karnataka Board', code: 'KSEEB', boardType: 'State Board', stateName: 'Karnataka', stateCode: 'KA', description: 'Karnataka School Examination and Assessment Board', status: 'Active' },
  { boardName: 'Tamil Nadu Board', code: 'TNBSE', boardType: 'State Board', stateName: 'Tamil Nadu', stateCode: 'TN', description: 'Tamil Nadu State Board of School Examination', status: 'Active' },
  { boardName: 'West Bengal Board', code: 'WBBSE', boardType: 'State Board', stateName: 'West Bengal', stateCode: 'WB', description: 'West Bengal Board of Secondary Education', status: 'Active' },
  { boardName: 'Punjab Board', code: 'PSEB', boardType: 'State Board', stateName: 'Punjab', stateCode: 'PB', description: 'Punjab School Education Board', status: 'Active' },
  { boardName: 'Andhra Pradesh Board', code: 'BSEAP', boardType: 'State Board', stateName: 'Andhra Pradesh', stateCode: 'AP', description: 'Board of Secondary Education Andhra Pradesh', status: 'Active' },
  { boardName: 'Telangana Board', code: 'BSETS', boardType: 'State Board', stateName: 'Telangana', stateCode: 'TS', description: 'Telangana Board of Secondary Education', status: 'Active' },
  { boardName: 'Kerala Board', code: 'KBPE', boardType: 'State Board', stateName: 'Kerala', stateCode: 'KL', description: 'Kerala Board of Public Examinations', status: 'Active' },
  { boardName: 'Odisha Board', code: 'BSEODISHA', boardType: 'State Board', stateName: 'Odisha', stateCode: 'OD', description: 'Board of Secondary Education Odisha', status: 'Active' },
  { boardName: 'Jharkhand Board', code: 'JAC', boardType: 'State Board', stateName: 'Jharkhand', stateCode: 'JH', description: 'Jharkhand Academic Council', status: 'Active' },
  { boardName: 'Chhattisgarh Board', code: 'CGBSE', boardType: 'State Board', stateName: 'Chhattisgarh', stateCode: 'CG', description: 'Chhattisgarh Board of Secondary Education', status: 'Active' },
  { boardName: 'Haryana Board', code: 'BSEH', boardType: 'State Board', stateName: 'Haryana', stateCode: 'HR', description: 'Board of School Education Haryana', status: 'Active' },
  { boardName: 'Uttarakhand Board', code: 'UBSE', boardType: 'State Board', stateName: 'Uttarakhand', stateCode: 'UK', description: 'Uttarakhand Board of School Education', status: 'Active' },
  { boardName: 'Assam Board', code: 'SEBA', boardType: 'State Board', stateName: 'Assam', stateCode: 'AS', description: 'Board of Secondary Education Assam', status: 'Active' },
];

if (!process.env.MONGO_URI) {
  console.error('MONGO_URI is not set in edtech-backend/.env');
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI);

try {
  let master = await GlobalSyllabus.findOne({ isDeleted: false }).sort({ createdAt: 1 });
  if (!master) {
    master = await GlobalSyllabus.create({
      name: 'Master National & State Syllabus Framework',
      academicYear: '2026-2027',
      description: 'Central curriculum framework covering CBSE, ICSE, IB, Cambridge, and Indian State Boards (Class 1 to 12).',
      status: 'Published',
      effectiveDate: new Date(),
    });
    console.log(`Created Master Framework: ${master.name}`);
  } else {
    console.log(`Master Framework already exists: ${master.name}`);
  }

  let created = 0;
  let restored = 0;
  let skipped = 0;

  for (const data of DEFAULT_BOARDS) {
    const existing = await Board.findOne({ boardName: data.boardName });
    if (existing) {
      if (existing.isDeleted) {
        existing.set({ ...data, assignedSyllabus: existing.assignedSyllabus || master._id, isDeleted: false });
        await existing.save();
        restored += 1;
      } else {
        skipped += 1;
      }
    } else {
      await Board.create({ ...data, assignedSyllabus: master._id });
      created += 1;
    }
  }

  console.log(`Boards seed complete: ${created} created, ${restored} restored, ${skipped} already present.`);
} finally {
  await mongoose.disconnect();
}
