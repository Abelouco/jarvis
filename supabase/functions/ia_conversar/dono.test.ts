// Rodar: node --test supabase/functions/ia_conversar/dono.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { podeUsarChavesDoServidor } from './dono.ts';

test('chaves do servidor: só o dono usa; sem DONO_USER_ID ninguém usa', () => {
  assert.equal(podeUsarChavesDoServidor('abc', 'abc'), true);
  assert.equal(podeUsarChavesDoServidor('abc', ' abc '), true);
  assert.equal(podeUsarChavesDoServidor('outro', 'abc'), false);
  assert.equal(podeUsarChavesDoServidor('abc', undefined), false);
  assert.equal(podeUsarChavesDoServidor('abc', ''), false);
  assert.equal(podeUsarChavesDoServidor('', ''), false);
});
