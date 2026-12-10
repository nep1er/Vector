import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const scripts = [
  '../fixtures/projects.sql',
  '../../db/migrations/003_task_status_and_task_tags.sql',
  '../../db/migrations/004_task_role_visibility.sql',
  '../../db/migrations/006_storage_role_visibility.sql',
  '../../db/migrations/008_notification_settings.sql',
  '../../db/migrations/010_extensions.sql',
];

export async function applyProjectFixture(execute) {
  for (const script of scripts) {
    const sql = await readFile(new URL(script, import.meta.url), 'utf8');
    await execute(sql);
  }
}

export async function createPostgresFixture(connectionString) {
  const schema = 'vector_test_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Pool({ connectionString, connectionTimeoutMillis: 5_000 });
  const pool = new pg.Pool({
    connectionString,
    connectionTimeoutMillis: 5_000,
    options: `-c search_path=${schema}`,
    types: {
      getTypeParser: (oid, format) => oid === 20 && format !== 'binary' ? Number : pg.types.getTypeParser(oid, format),
    },
  });
  let created = false;
  const close = async () => {
    try {
      await pool.end();
      if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    } finally {
      await admin.end();
    }
  };
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await applyProjectFixture((sql) => pool.query(sql));
    return { pool, close };
  } catch (error) {
    await close();
    throw error;
  }
}
