import type {DatabaseSync} from 'node:sqlite';
import type {Ctx} from './service.ts';

export type Claim = {run_id: string; kind: 'work' | 'review'; user_id: string; name: string; expires_at: string};

// 过期的占用等于没有占用。过期不会马上写进库，所以判断有没有人在做，只能用这个函数
export function liveClaim(ctx: Pick<Ctx, 'db' | 'now'>, taskId: string): Claim | null {
  return (ctx.db.prepare(`
    SELECT c.run_id, r.kind, c.user_id, u.name, c.expires_at
    FROM claims c JOIN runs r ON r.id = c.run_id JOIN users u ON u.id = c.user_id
    WHERE c.task_id = ? AND c.expires_at > ? AND r.ended_at IS NULL`)
    .get(taskId, ctx.now.toISOString()) ?? null) as Claim | null;
}

export function isLive(db: DatabaseSync, runId: string, now: Date): boolean {
  return !!db.prepare(`SELECT 1 FROM runs r JOIN claims c ON c.run_id = r.id
    WHERE r.id = ? AND r.ended_at IS NULL AND c.expires_at > ?`).get(runId, now.toISOString());
}
