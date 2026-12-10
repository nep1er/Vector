import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { applyProjectFixture } from './postgres.mjs';

export async function createMemoryPostgres(...additionalScripts) {
  const database = new PGlite({ parsers: { 20: Number } });
  const query = database.query.bind(database);
  const pool = { query, connect: async () => ({ query, release() {} }) };
  try {
    await database.exec("SET TIME ZONE 'UTC'");
    await applyProjectFixture((sql) => database.exec(sql));
    for (const script of additionalScripts) {
      await database.exec(await readFile(script, 'utf8'));
    }
    return { pool, close: () => database.close() };
  } catch (error) {
    await database.close();
    throw error;
  }
}
