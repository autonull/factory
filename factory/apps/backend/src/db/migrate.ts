import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { paths } from '../config';
import { db, sqlite } from './client';

export function runMigrations() {
  migrate(db, { migrationsFolder: paths.drizzle });
  const setSetting = sqlite.prepare(
    `insert into settings (key, value, updated_at) values (?, ?, unixepoch() * 1000)
     on conflict(key) do update set value = excluded.value, updated_at = excluded.updated_at`,
  );
  setSetting.run('schemaVersion', JSON.stringify(3));
  setSetting.run('features', JSON.stringify({
    ws: true, verification: false, review: false, maintenance: false,
  }));
}
