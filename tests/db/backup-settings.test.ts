import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, expect, it } from 'vitest';
import { asUser, createMigratedDb, createUser } from './harness';

let template: PGlite;

beforeAll(async () => {
  template = await createMigratedDb();
});

it('lets only the super-admin set who gets the weekly backup email; the owner reads it, nobody else sees it', async () => {
  const db = await template.clone();
  const admin = await createUser(db, 'owner', 'Admin', { superadmin: true });
  const owner = await createUser(db, 'owner', 'Owner');
  const office = await createUser(db, 'office', 'Office');
  const save = (list: string) =>
    `insert into backup_settings (id, mail_to) values (true, '${list}') on conflict (id) do update set mail_to = excluded.mail_to`;

  await expect(asUser(db, owner, (tx) => tx.query(save('{a@x.in}')))).rejects.toThrow();
  await asUser(db, admin, (tx) => tx.query(save('{a@x.in,b@y.in}')));
  await expect(asUser(db, admin, (tx) => tx.query(`insert into backup_settings (id) values (false)`))).rejects.toThrow();

  const read = async (user: string) =>
    (await asUser(db, user, (tx) => tx.query<{ mail_to: string[] }>(`select mail_to from backup_settings`))).rows;
  expect(await read(owner)).toEqual([{ mail_to: ['a@x.in', 'b@y.in'] }]);
  expect(await read(office)).toEqual([]);
  expect((await db.query(`select 1 from master_changes where table_name = 'backup_settings'`)).rows.length).toBe(1);
});
