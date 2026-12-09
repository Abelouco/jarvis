// Rodar: node --test packages/core/src/investimentos.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DIVISAO, escolher, disponivel, limparTexto, modelosDeTexto, notaAcao, notaFii, PROIBIDAS, simular, TEXTO_LIMPO, textoIpcaNaSelic, textoPronto, textoReserva,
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

test('disponível com os números do exemplo e saldo menor que os descontos', () => {
  const r = disponivel({
    saldo: 1_000_000,
    aVencer30: 150_000,
    faturas: 80_000,
    reservaAtual: 300_000,
    reservaAlvo: 600_000,
  });
  assert.equal(r.disponivel, 470_000);
  assert.equal(r.paraReserva, 300_000);
  const curto = disponivel({
    saldo: 100_000,
    aVencer30: 150_000,
    faturas: 80_000,
    reservaAtual: 300_000,
    reservaAlvo: 600_000,
  });
  assert.equal(curto.disponivel, 0);
  assert.ok(curto.paraReserva >= 0);
  assert.ok(curto.disponivel >= 0);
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

test('escolher não põe 3 do mesmo setor e devolve cotas inteiras', () => {
  const item = (ticker: string, setor: string, nota: number): AtivoNota => ({
    ticker, nome: ticker, setor, classe: 'acao', nota, criterios: [],
  });
  const notas = [
    item('A1', 'Banco', 10), item('A2', 'Banco', 9), item('A3', 'Banco', 9),
    item('B1', 'Energia', 8), item('C1', 'Varejo', 8), item('D1', 'Saneamento', 7),
    item('Z9', 'Outro', 6),
  ];
  const precos = { A1: 1000, A2: 1000, A3: 1000, B1: 1000, C1: 1000, D1: 1000, Z9: 1000 };
  const r = escolher(notas, 'acao', 500_000, precos);
  assert.ok(r.ativos.filter((a) => a.setor === 'Banco').length <= 2);
  assert.ok(!r.ativos.some((a) => a.ticker === 'Z9'));
  assert.ok(r.ativos.length >= 3 && r.ativos.length <= 5);
  for (const a of r.ativos) {
    assert.equal(Number.isInteger(a.cotas), true);
    assert.ok(a.cotas >= 1);
    assert.equal(a.valor_cents, a.cotas * a.preco_cents);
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
  assert.equal(limparTexto(textoReserva(300_000, 600_000)), textoReserva(300_000, 600_000));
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
