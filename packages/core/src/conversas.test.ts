// Rodar: node --test packages/core/src/conversas.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { agruparConversas, apagarConversaLocal, grupoDaConversa, renomearConversaLocal } from './conversas.ts';
import { prepararBanco, type BancoLocal, type Valor } from './local.ts';

function bancoMemoria(): { db: BancoLocal; fechar: () => void } {
  const nativo = new DatabaseSync(':memory:');
  const db: BancoLocal = {
    async executar(sql: string, params: Valor[] = []) {
      nativo.prepare(sql).run(...params);
    },
    async consultar<T>(sql: string, params: Valor[] = []) {
      return nativo.prepare(sql).all(...params) as T[];
    },
  };
  return { db, fechar: () => nativo.close() };
}

async function conversa(db: BancoLocal, id: string, title: string, updated_at: string) {
  await db.executar(
    `insert into conversations (id, user_id, title, created_at, updated_at, dirty) values (?, 'dono', ?, ?, ?, 0)`,
    [id, title, updated_at, updated_at],
  );
}

async function mensagem(db: BancoLocal, id: string, conversation_id: string) {
  await db.executar(
    `insert into messages (id, user_id, conversation_id, role, content, created_at, updated_at, dirty)
     values (?, 'dono', ?, 'user', 'oi', ?, ?, 0)`,
    [id, conversation_id, '2026-11-30T12:00:00.000Z', '2026-11-30T12:00:00.000Z'],
  );
}

test('conversas: título vazio é recusado e o que passa de 80 é cortado', async () => {
  const { db, fechar } = bancoMemoria();
  try {
    await prepararBanco(db);
    await conversa(db, 'a', 'Original', '2026-11-30T12:00:00.000Z');
    assert.equal(await renomearConversaLocal(db, 'a', '   ', '2026-11-30T13:00:00.000Z'), false);
    assert.equal(await renomearConversaLocal(db, 'a', '', '2026-11-30T13:00:00.000Z'), false);
    const [intacta] = await db.consultar<{ title: string; updated_at: string }>(
      `select title, updated_at from conversations where id = 'a'`,
    );
    assert.equal(intacta?.title, 'Original');
    assert.equal(intacta?.updated_at, '2026-11-30T12:00:00.000Z');

    const longo = `  ${'á'.repeat(90)}  `;
    assert.equal(await renomearConversaLocal(db, 'a', longo, '2026-11-30T13:00:00.000Z'), true);
    const [cortada] = await db.consultar<{ title: string }>(`select title from conversations where id = 'a'`);
    assert.equal(cortada?.title, 'á'.repeat(80));
    assert.equal(cortada?.title.length, 80);
  } finally {
    fechar();
  }
});

test('conversas: apagar a atual abre a mais recente que sobrou, ou uma nova', async () => {
  const { db, fechar } = bancoMemoria();
  try {
    await prepararBanco(db);
    await conversa(db, 'antiga', 'Antiga', '2026-11-28T12:00:00.000Z');
    await conversa(db, 'recente', 'Recente', '2026-11-30T18:00:00.000Z');
    await mensagem(db, 'm1', 'recente');
    await mensagem(db, 'm2', 'antiga');

    assert.equal(await apagarConversaLocal(db, 'recente', 'recente', '2026-11-30T19:00:00.000Z'), 'antiga');
    const [sumida] = await db.consultar<{ deleted_at: string | null }>(
      `select deleted_at from conversations where id = 'recente'`,
    );
    assert.ok(sumida?.deleted_at);
    const msgs = await db.consultar<{ id: string; deleted_at: string | null }>(
      `select id, deleted_at from messages order by id`,
    );
    assert.equal(msgs.find((m) => m.id === 'm1')?.deleted_at != null, true);
    assert.equal(msgs.find((m) => m.id === 'm2')?.deleted_at, null);
    const vivas = await db.consultar<{ id: string }>(
      `select id from conversations where deleted_at is null order by updated_at desc`,
    );
    assert.deepEqual(vivas.map((c) => c.id), ['antiga']);

    assert.equal(await apagarConversaLocal(db, 'antiga', 'antiga', '2026-11-30T20:00:00.000Z'), null);
  } finally {
    fechar();
  }
});

test('conversas: agrupamento Hoje, Ontem, 7 dias e antigas em São Paulo', () => {
  // 30/11/2026 12:00 em São Paulo (UTC-3).
  const agora = new Date('2026-11-30T15:00:00.000Z');
  assert.equal(grupoDaConversa('2026-11-30T14:00:00.000Z', agora), 'Hoje');
  // 30/11 01:30 UTC ainda é 29/11 22:30 em São Paulo.
  assert.equal(grupoDaConversa('2026-11-30T01:30:00.000Z', agora), 'Ontem');
  assert.equal(grupoDaConversa('2026-11-25T15:00:00.000Z', agora), 'Últimos 7 dias');
  assert.equal(grupoDaConversa('2026-11-23T15:00:00.000Z', agora), 'Últimos 7 dias');
  assert.equal(grupoDaConversa('2026-11-22T15:00:00.000Z', agora), 'Mais antigas');

  const grupos = agruparConversas([
    { id: 'h1', updated_at: '2026-11-30T18:00:00.000Z' },
    { id: 'h2', updated_at: '2026-11-30T10:00:00.000Z' },
    { id: 'o', updated_at: '2026-11-30T01:30:00.000Z' },
    { id: 's', updated_at: '2026-11-25T15:00:00.000Z' },
    { id: 'a', updated_at: '2026-11-22T15:00:00.000Z' },
  ], agora);
  assert.deepEqual(grupos.map((g) => g.grupo), ['Hoje', 'Ontem', 'Últimos 7 dias', 'Mais antigas']);
  assert.deepEqual(grupos[0]?.itens.map((c) => c.id), ['h1', 'h2']);
  assert.deepEqual(grupos[1]?.itens.map((c) => c.id), ['o']);
  assert.deepEqual(agruparConversas([{ id: 'a', updated_at: '2026-11-01T12:00:00.000Z' }], agora).map((g) => g.grupo), ['Mais antigas']);
});
