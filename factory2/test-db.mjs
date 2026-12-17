import { createDb } from './packages/core/src/store.js';
import { config } from './apps/backend/src/config.js';
const db = createDb(config);
console.log('db:', typeof db, db?.prepare ? 'has prepare' : 'no prepare');