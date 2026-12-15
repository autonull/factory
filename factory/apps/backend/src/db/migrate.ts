import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { paths } from '../config';
import { db } from './client';

export function runMigrations() {
  migrate(db, { migrationsFolder: paths.drizzle });
}
