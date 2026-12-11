import { Prisma } from '@prisma/client';

type Tx = Prisma.TransactionClient;

/** What automation asks staff to do. Each kind is visible to the staff holding its permission. */
export const TASK_KINDS = {
  /** A card was issued automatically: give the student their activation code in person. */
  CARD_HANDOVER: 'cards.issue',
  /** The student is cleared but has no card yet (automatic issuance is off or failed). */
  CARD_NEEDED: 'cards.issue',
  /** Finance cleared the student; the Registry still has to confirm this semester's registration. */
  REGISTRATION_PENDING: 'registry.manage',
} as const;
export type TaskKind = keyof typeof TASK_KINDS;

/** Raises (or refreshes) the open task of this kind for this student; never duplicates it. */
export async function raiseTask(tx: Tx, t: { kind: TaskKind; studentId: string; cardId?: string | null; title: string; body: string }) {
  const openKey = `${t.kind}:${t.studentId}`;
  const data = { title: t.title, body: t.body, cardId: t.cardId ?? null };
  await tx.workTask.upsert({
    where: { openKey },
    update: data,
    create: { ...data, kind: t.kind, permission: TASK_KINDS[t.kind], studentId: t.studentId, openKey },
  });
}

/** Closes the student's open tasks of these kinds, for everyone who could see them. */
export async function resolveTasks(tx: Tx, studentId: string, kinds: TaskKind[], by: string | null, resolution: string) {
  await tx.workTask.updateMany({
    where: { studentId, kind: { in: kinds }, resolvedAt: null },
    data: { resolvedAt: new Date(), resolvedBy: by, resolution, openKey: null },
  });
}
