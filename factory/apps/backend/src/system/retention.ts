import { lt } from 'drizzle-orm';
import { db, sqlite } from '../db/client';
import * as t from '../db/schema';
import { env } from '../config';

export function pruneEvents(now = new Date()): { expired: number; capped: number } {
  const cutoff = new Date(now.getTime() - env.EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const expired = db.delete(t.events)
    .where(lt(t.events.ts, cutoff))
    .returning({ id: t.events.id })
    .all().length;

  const capped = sqlite.prepare(`
    delete from events
    where project_id is not null
      and id in (
        select id from (
          select id, row_number() over (partition by project_id order by id desc) as rn
          from events
          where project_id is not null
        )
        where rn > ?
      )
  `).run(env.MAX_EVENTS_PER_PROJECT).changes;

  return { expired, capped };
}

let timer: NodeJS.Timeout | undefined;

export function startRetention() {
  pruneEvents();
  if (timer) return;
  timer = setInterval(() => pruneEvents(), 24 * 60 * 60 * 1000);
  timer.unref();
}

export function stopRetention() {
  if (timer) clearInterval(timer);
  timer = undefined;
}
