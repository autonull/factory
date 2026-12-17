import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { env, paths } from '../config';
import * as schema from './schema';

export const sqlite = new Database(paths.db);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');
sqlite.pragma('busy_timeout = 5000');
sqlite.pragma(`wal_autocheckpoint = ${env.WAL_AUTOCHECKPOINT}`);

export const db = drizzle(sqlite, { schema });
