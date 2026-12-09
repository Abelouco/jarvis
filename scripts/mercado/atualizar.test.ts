// Rodar: node --test scripts/mercado/atualizar.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ajustarQtd, casarIsin, dyAcao, dyFii, mapaTickerCnpj, pvpAcao } from './atualizar.ts';

test('mapaTickerCnpj: ON e PN da mesma empresa', () => {
  const csv = [
    'CNPJ_Companhia;Código_Negociação;Data_Início_Listagem',
    '11.222.333/0001-81;ABCD3;2010-05-20',
    '11.222.333/0001-81;ABCD4;2010-05-20',
    '99.888.777/0001-66;WXYZ3;2001-03-01',
  ].join('\n');
  const mapa = mapaTickerCnpj(csv);
  assert.equal(mapa.get('ABCD3')?.cnpj, '11222333000181');
  assert.equal(mapa.get('ABCD4')?.cnpj, mapa.get('ABCD3')?.cnpj);
  assert.equal(mapa.get('ABCD3')?.inicio, '2010-05-20');
  assert.notEqual(mapa.get('WXYZ3')?.cnpj, mapa.get('ABCD3')?.cnpj);
});

test('pvpAcao: PL negativo ou zero é nulo', () => {
  assert.equal(pvpAcao(10, -5, 100), null);
  assert.equal(pvpAcao(10, 0, 100), null);
  assert.equal(pvpAcao(20, 1000, 100), 2);
});

test('dyAcao: soma 4 trimestres e ignora o sinal negativo', () => {
  assert.equal(dyAcao(10, 100, [-1, -2, -3, -4]), 1);
  assert.equal(dyAcao(10, 100, [1, 2, 3]), null);
});

test('casarIsin: BRABCD casa e BRABCE não', () => {
  const r = casarIsin('ABCD11', [
    { isin: 'BRABCDCTF000', pl: 10 },
    { isin: 'BRABCECTF000', pl: 99 },
  ]);
  assert.equal(r?.isin, 'BRABCDCTF000');
  assert.equal(casarIsin('ABCD11', [{ isin: 'BRABCECTF000', pl: 1 }]), null);
  const maior = casarIsin('ABCD11', [
    { isin: 'BRABCDCTF000', pl: 10 },
    { isin: 'BRABCDCTF001', pl: 50 },
  ]);
  assert.equal(maior?.isin, 'BRABCDCTF001');
});

test('dyFii: 12 meses de 0,8 somam 9,6; 11 meses é nulo', () => {
  assert.equal(dyFii(Array(12).fill(0.8)), 9.6);
  assert.equal(dyFii(Array(11).fill(0.8)), null);
});

test('coluna ausente vira nulo', () => {
  const csv = [
    'CNPJ_Companhia;Código_Negociação',
    '11.222.333/0001-81;ABCD3',
    '11.222.333/0001-81;ABCD4',
  ].join('\n');
  const mapa = mapaTickerCnpj(csv);
  assert.equal(mapa.get('ABCD3')?.cnpj, '11222333000181');
  assert.equal(mapa.get('ABCD3')?.inicio, null);
  assert.equal(mapa.get('ABCD4')?.inicio, null);
});

test('ajustarQtd: quantidade em milhares é corrigida; a normal fica como veio', () => {
  // PL de 10 bilhões, preço 20: com 500 milhões de ações o VPA é 20 (normal).
  assert.equal(ajustarQtd(500_000_000, 10_000_000_000, 20), 500_000_000);
  // Os mesmos 500 milhões informados em milhares (500.000): VPA 20.000, 1.000× o preço → corrige.
  assert.equal(ajustarQtd(500_000, 10_000_000_000, 20), 500_000_000);
  // Sem PL ou sem preço: não mexe.
  assert.equal(ajustarQtd(500_000, null, 20), 500_000);
  assert.equal(ajustarQtd(0, 10, 20), null);
});
