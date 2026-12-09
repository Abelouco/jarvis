// Rodar: node --test packages/core/src/investimentos.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DIVISAO, limparTexto, modelosDeTexto, notaAcao, notaFii, possibilidades, PROIBIDAS, simular, TEXTO_LIMPO, textoFalta, textoIpcaNaSelic, textoPronto,
  type AtivoNota, type IndicadoresAcao, type IndicadoresFii,
} from './investimentos.ts';

const acaoCheia: IndicadoresAcao = {
  anos_lucro: 5,
  crescimento_lucro: 8,
  roe: 18,
  margem: 15,
  divida_ebitda: 1.2,
  liquidez_cents: 600_000_000,
  pl: 8,
  pvp: 1.4,
  dy: 6,
  anos_bolsa: 15,
};

test('divisão soma 100 nos três perfis', () => {
  for (const perfil of ['conservador', 'moderado', 'arrojado'] as const) {
    const soma = Object.values(DIVISAO[perfil]).reduce((s, n) => s + n, 0);
    assert.equal(soma, 100, perfil);
  }
});

test('ação com todos os critérios vale 10; banco sem margem trata 4 e 5', () => {
  const cheia = notaAcao(acaoCheia, 'Energia');
  assert.equal(cheia.nota, 10);
  assert.equal(cheia.criterios.length, 10);
  assert.ok(cheia.criterios.every((c) => c.ok));
  const banco = notaAcao({ ...acaoCheia, margem: null, divida_ebitda: null, roe: 16 }, 'Bancos');
  assert.equal(banco.nota, 10);
  const c4 = banco.criterios.find((c) => c.id === '4');
  const c5 = banco.criterios.find((c) => c.id === '5');
  assert.equal(c4?.ok, true);
  assert.equal(c5?.ok, true);
  assert.notEqual(c4?.explicacao, 'sem dado');
  assert.notEqual(c5?.explicacao, 'sem dado');
  const semPl = notaAcao({ ...acaoCheia, pl: null }, 'Energia');
  const c7 = semPl.criterios.find((c) => c.id === '7');
  assert.equal(c7?.ok, false);
  assert.equal(c7?.explicacao, 'sem dado');
});

test('FII com P/VP 1,10 falha o critério 2', () => {
  const ind: IndicadoresFii = {
    dy: 12, pvp: 1.1, liquidez_cents: 200_000_000, pl_cents: 80_000_000_000,
    cotistas: 40_000, rendimentos_12m: true, imoveis: 8, calote: false, tipo: 'tijolo', anos: 9,
  };
  const r = notaFii(ind, { selic_esperada: 10 });
  const c2 = r.criterios.find((c) => c.id === '2');
  assert.equal(c2?.ok, false);
  assert.notEqual(c2?.explicacao, 'sem dado');
});

function itemNota(ticker: string, setor: string, nota: number, classe: 'acao' | 'fii' = 'acao'): AtivoNota {
  return { ticker, nome: ticker, setor, classe, nota, criterios: [] };
}

test('possibilidades devolve 5 em ordem de nota, sem a nota 4 e com no máximo 2 do mesmo setor', () => {
  const notas = [
    itemNota('AAA3', 'Banco', 10), itemNota('BBB3', 'Banco', 9), itemNota('CCC3', 'Banco', 9),
    itemNota('DDD3', 'Energia', 8), itemNota('EEE3', 'Varejo', 7), itemNota('FFF3', 'Saneamento', 6),
    itemNota('GGG3', 'Outro', 5), itemNota('HHH3', 'Papel', 4),
  ];
  const precos = Object.fromEntries(notas.map((n) => [n.ticker, 1_000]));
  const r = possibilidades(notas, 'acao', 500_000, precos);
  assert.equal(r.ativos.length, 5);
  assert.deepEqual(r.ativos.map((a) => a.nota), [10, 9, 8, 7, 6]);
  assert.ok(!r.ativos.some((a) => a.nota === 4));
  assert.ok(r.ativos.filter((a) => a.setor === 'Banco').length <= 2);
});

test('possibilidades com valor que não compra 1 cota devolve a falta e a sobra inteira', () => {
  const notas = ['AAA3', 'BBB3', 'CCC3', 'DDD3', 'EEE3'].map((ticker, i) => itemNota(ticker, `Setor ${i}`, 10 - i));
  const precos = Object.fromEntries(notas.map((n) => [n.ticker, 3_000]));
  const r = possibilidades(notas, 'acao', 511, precos);
  const parte = Math.floor(511 / 5);
  assert.equal(r.ativos.length, 5);
  for (const a of r.ativos) {
    assert.equal(a.cotas, 0);
    assert.equal(a.parte_cents, parte);
    assert.equal(a.falta_cents, 3_000 - parte);
  }
  assert.equal(r.sobra_cents, 511);
});

test('possibilidades com valor 0 ainda devolve a lista', () => {
  const notas = ['AAA3', 'BBB3', 'CCC3', 'DDD3', 'EEE3'].map((ticker, i) => itemNota(ticker, `Setor ${i}`, 9 - i));
  const precos = Object.fromEntries(notas.map((n) => [n.ticker, 1_000]));
  const r = possibilidades(notas, 'acao', 0, precos);
  assert.equal(r.ativos.length, 5);
  assert.ok(r.ativos.every((a) => a.parte_cents === 0));
});

test('possibilidades fecha a conta: cotas mais sobra igual ao valor', () => {
  const notas = [
    itemNota('AAA3', 'Banco', 10), itemNota('BBB3', 'Energia', 9), itemNota('CCC3', 'Varejo', 8),
    itemNota('DDD3', 'Saneamento', 7), itemNota('EEE3', 'Papel', 6),
  ];
  const precos = { AAA3: 3_700, BBB3: 1_250, CCC3: 8_900, DDD3: 430, EEE3: 2_100 };
  const valor = 1_000_000;
  const r = possibilidades(notas, 'acao', valor, precos);
  assert.equal(r.ativos.reduce((s, a) => s + a.valor_cents, 0) + r.sobra_cents, valor);
});

test('possibilidades de FII completa 5 com as notas mais altas abaixo de 7', () => {
  const notas = [
    itemNota('FII1', 'Logistica', 10, 'fii'), itemNota('FII2', 'Shopping', 9, 'fii'), itemNota('FII3', 'Laje', 8, 'fii'),
    itemNota('FII4', 'Papel', 6, 'fii'), itemNota('FII5', 'Hibrido', 6, 'fii'),
    itemNota('FII6', 'Recebiveis', 5, 'fii'), itemNota('FII7', 'Agro', 5, 'fii'),
  ];
  const precos = Object.fromEntries(notas.map((n) => [n.ticker, 1_000]));
  const r = possibilidades(notas, 'fii', 100_000, precos);
  assert.equal(r.ativos.length, 5);
  assert.deepEqual(r.ativos.map((a) => a.nota), [10, 9, 8, 6, 6]);
});

test('textoFalta passa por limparTexto sem mudar e não usa palavra proibida', () => {
  const t = textoFalta(3_000, 2_489);
  assert.equal(limparTexto(t), t);
  const n = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  for (const p of PROIBIDAS) {
    const palavra = p.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    assert.equal(n.includes(palavra), false, p);
  }
});

test('simular não devolve ticker', () => {
  const s = simular(100_000, 'moderado');
  assert.equal(s.reduce((t, f) => t + f.valor, 0), 100_000);
  for (const f of s) {
    assert.deepEqual(Object.keys(f).sort(), ['classe', 'nome', 'prazo', 'valor']);
    assert.equal('ticker' in f, false);
  }
});

test('limparTexto troca o texto inteiro e cada modelo passa', () => {
  assert.equal(limparTexto('Compre agora'), TEXTO_LIMPO);
  assert.equal(limparTexto('COMPRA agora'), TEXTO_LIMPO);
  assert.equal(limparTexto('vamos investir em bolsa'), TEXTO_LIMPO);
  assert.equal(limparTexto(TEXTO_LIMPO), TEXTO_LIMPO);
  for (const modelo of modelosDeTexto()) {
    assert.equal(limparTexto(modelo), modelo, modelo);
  }
  const pronto = textoPronto({
    ticker: 'EXMP3', nome: 'Exemplo', nota: 8, max: 10, prazo: 'longo, 5 anos ou mais',
    valor_cents: 250_000, cotas: 10,
    criterios: [{ ok: true, explicacao: 'Lucro em 5 dos últimos 5 anos.' }, { ok: false, explicacao: 'sem dado' }],
  });
  assert.equal(limparTexto(pronto), pronto);
  assert.equal(limparTexto(textoFalta(3_000, 2_489)), textoFalta(3_000, 2_489));
  assert.equal(limparTexto(textoIpcaNaSelic()), textoIpcaNaSelic());
  const src = readFileSync(new URL('./investimentos.ts', import.meta.url), 'utf8').replace(/\r/g, '');
  const semLista = src.replace(/export const PROIBIDAS = \[[\s\S]*?\];/, '');
  const literais = [...semLista.matchAll(/'([^'\\]|\\.)*'|`([^`${\\]|\\.)*`/g)].map((m) => {
    const bruto = m[0]!;
    return bruto.slice(1, -1);
  });
  for (const lit of literais) {
    if (lit.length < 8 && !lit.includes(' ')) continue;
    assert.equal(limparTexto(lit), lit, lit);
  }
  for (const p of PROIBIDAS) assert.equal(limparTexto(p), TEXTO_LIMPO, p);
});

test('investimentos: as cópias das regras são iguais à do core', () => {
  const corpo = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r/g, '').split('\n').slice(2).join('\n');
  const core = corpo('./investimentos.ts');
  assert.equal(corpo('../../../supabase/functions/investimentos/regras.ts'), core);
  assert.equal(corpo('../../../scripts/mercado/regras.ts'), core);
});
