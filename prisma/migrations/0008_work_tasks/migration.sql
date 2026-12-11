-- Staff tasks raised by automation (card hand-over, registration to confirm, ...).
CREATE TABLE "work_tasks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "kind" TEXT NOT NULL,
    "permission" TEXT NOT NULL,
    "student_id" UUID,
    "card_id" UUID,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "open_key" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),
    "resolved_by" UUID,
    "resolution" TEXT,
    CONSTRAINT "work_tasks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "work_tasks_open_key_key" ON "work_tasks"("open_key");
CREATE INDEX "work_tasks_permission_resolved_at_created_at_idx" ON "work_tasks"("permission", "resolved_at", "created_at");
ALTER TABLE "work_tasks" ADD CONSTRAINT "work_tasks_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;
