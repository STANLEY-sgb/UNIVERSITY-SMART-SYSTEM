-- Bulk CSV imports that create records: new students and course enrolments.
ALTER TYPE "SyncKind" ADD VALUE IF NOT EXISTS 'STUDENTS';
ALTER TYPE "SyncKind" ADD VALUE IF NOT EXISTS 'ENROLMENTS';
