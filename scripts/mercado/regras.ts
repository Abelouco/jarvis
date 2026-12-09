// Cópia de packages/core/src/investimentos.ts para a Action de mercado. Não edite aqui: edite lá e copie.
// O teste investimentos.test.ts confere que as duas são iguais (menos estas 2 linhas).
// Dinheiro em centavos. Datas AAAA-MM-DD. Nada desta função chama rede.

export const METODO = '1';

export type Perfil = 'conservador' | 'moderado' | 'arrojado';
export type ClasseId = 'selic' | 'ipca' | 'fii' | 'acao';
export type Prazo = 'curto' | 'medio' | 'longo';

export interface Criterio {
  id: string;
  ok: boolean;
  valor: number | string | null;
  explicacao: string;
}

export interface Alternativa {
  id: string;
  texto: string;
  pontos: number;
}

export interface Pergunta {
  id: string;
  texto: string;
  alternativas: Alternativa[];
}

export const PERGUNTAS: Pergunta[] = [
  {
    id: 'prazo',
    texto: 'Quando você pretende usar a maior parte desse valor?',
    alternativas: [
      { id: 'a', texto: 'Em menos de 1 ano', pontos: 0 },
      { id: 'b', texto: 'Entre 1 e 3 anos', pontos: 1 },
      { id: 'c', texto: 'Entre 3 e 5 anos', pontos: 2 },
      { id: 'd', texto: 'Só depois de 5 anos', pontos: 3 },
    ],
  },
  {
    id: 'reserva',
    texto: 'Você já guarda uma reserva para vários meses de despesa?',
    alternativas: [
      { id: 'a', texto: 'Não tenho reserva', pontos: 0 },
      { id: 'b', texto: 'Cobre menos de 3 meses', pontos: 1 },
      { id: 'c', texto: 'Cobre de 3 a 6 meses', pontos: 2 },
      { id: 'd', texto: 'Cobre mais de 6 meses', pontos: 3 },
    ],
  },
  {
    id: 'queda',
    texto: 'Se o valor caísse cerca de 20% em poucos meses, o que você faria?',
    alternativas: [
      { id: 'a', texto: 'Tiraria tudo', pontos: 0 },
      { id: 'b', texto: 'Tiraria uma parte', pontos: 1 },
      { id: 'c', texto: 'Manteria como está', pontos: 2 },
      { id: 'd', texto: 'Manteria e, se pudesse, aumentaria o valor', pontos: 3 },
    ],
  },
  {
    id: 'experiencia',
    texto: 'Qual é a sua experiência com esses produtos?',
    alternativas: [
      { id: 'a', texto: 'Nenhuma', pontos: 0 },
      { id: 'b', texto: 'Só poupança ou Tesouro Selic', pontos: 1 },
      { id: 'c', texto: 'Já usei fundos ou fundos imobiliários', pontos: 2 },
      { id: 'd', texto: 'Acompanho ações há anos', pontos: 3 },
    ],
  },
  {
    id: 'renda',
    texto: 'Como é a sua renda hoje?',
    alternativas: [
      { id: 'a', texto: 'Incerta', pontos: 0 },
      { id: 'b', texto: 'Varia bastante', pontos: 1 },
      { id: 'c', texto: 'Estável', pontos: 2 },
      { id: 'd', texto: 'Estável e sobra todo mês', pontos: 3 },
    ],
  },
  {
    id: 'objetivo',
    texto: 'O que pesa mais para você neste valor?',
    alternativas: [
      { id: 'a', texto: 'Não perder o que já tenho', pontos: 0 },
      { id: 'b', texto: 'Acompanhar a inflação', pontos: 1 },
      { id: 'c', texto: 'Receber renda ao longo do tempo', pontos: 2 },
      { id: 'd', texto: 'Crescimento no longo prazo', pontos: 3 },
    ],
  },
  {
    id: 'guarda',
    texto: 'Que parte da sua renda você consegue guardar?',
    alternativas: [
      { id: 'a', texto: 'Quase nada', pontos: 0 },
      { id: 'b', texto: 'Até 10%', pontos: 1 },
      { id: 'c', texto: 'De 10% a 20%', pontos: 2 },
      { id: 'd', texto: 'Mais de 20%', pontos: 3 },
    ],
  },
];

/** Soma ≤ 10 conservador, ≤ 17 moderado, acima arrojado. */
export function perfilDoQuestionario(respostas: Record<string, string>): Perfil {
  let soma = 0;
  for (const p of PERGUNTAS) {
    const alt = p.alternativas.find((a) => a.id === respostas[p.id]);
    soma += alt?.pontos ?? 0;
  }
  if (soma <= 10) return 'conservador';
  if (soma <= 17) return 'moderado';
  return 'arrojado';
}

export const DIVISAO: Record<Perfil, Record<ClasseId, number>> = {
  conservador: { selic: 50, ipca: 35, fii: 10, acao: 5 },
  moderado: { selic: 20, ipca: 35, fii: 20, acao: 25 },
  arrojado: { selic: 10, ipca: 25, fii: 25, acao: 40 },
};

export const CLASSE_NOME: Record<ClasseId, string> = {
  selic: 'Tesouro Selic',
  ipca: 'Tesouro IPCA+',
  fii: 'FIIs',
  acao: 'Ações',
};

export const PRAZO_CLASSE: Record<ClasseId, Prazo> = {
  selic: 'curto',
  ipca: 'medio',
  fii: 'medio',
  acao: 'longo',
};

export const PRAZO_ROTULO: Record<Prazo, string> = {
  curto: 'curto, até 1 ano',
  medio: 'médio, de 1 a 5 anos',
  longo: 'longo, 5 anos ou mais',
};

export const PRAZO_IPCA = 'médio ou longo, conforme o vencimento';

export interface TextoCriterio {
  id: string;
  titulo: string;
  texto: string;
}

/** Critérios escritos para leigo. A página educativa mostra isto. */
export const CRITERIOS_LEIGO: { acao: TextoCriterio[]; fii: TextoCriterio[]; tesouro: TextoCriterio[] } = {
  acao: [
    { id: '1', titulo: 'Lucro nos 5 anos', texto: 'A empresa teve lucro em cada um dos últimos cinco anos.' },
    { id: '2', titulo: 'Lucro crescendo', texto: 'O lucro cresceu nesses cinco anos.' },
    { id: '3', titulo: 'Retorno', texto: 'O retorno médio sobre o patrimônio ficou em 10% ou mais ao ano.' },
    { id: '4', titulo: 'Margem', texto: 'A margem líquida ficou em 10% ou mais. Em banco, olha-se o retorno de 15% ou mais, e a margem fica de fora.' },
    { id: '5', titulo: 'Dívida', texto: 'A dívida líquida ficou em até duas vezes o EBITDA. Em banco e seguradora este ponto entra, porque a comparação não se aplica.' },
    { id: '6', titulo: 'Negociação', texto: 'A negociação média passou de R$ 5 milhões por dia.' },
    { id: '7', titulo: 'Preço e lucro', texto: 'O preço ficou entre zero e 15 vezes o lucro anual.' },
    { id: '8', titulo: 'Preço e patrimônio', texto: 'O preço ficou em até duas vezes o patrimônio.' },
    { id: '9', titulo: 'Proventos', texto: 'Dividendos e juros sobre capital somaram 4% ou mais em 12 meses.' },
    { id: '10', titulo: 'Tempo de bolsa', texto: 'Há mais de 10 anos com negociação na bolsa.' },
  ],
  fii: [
    { id: '1', titulo: 'Rendimento e Selic', texto: 'O rendimento de 12 meses ficou pelo menos na Selic esperada menos dois pontos percentuais.' },
    { id: '2', titulo: 'Preço e patrimônio', texto: 'O preço sobre o patrimônio ficou entre 0,85 e 1,05.' },
    { id: '3', titulo: 'Negociação', texto: 'A negociação média passou de R$ 1 milhão por dia.' },
    { id: '4', titulo: 'Patrimônio', texto: 'O patrimônio ficou em R$ 500 milhões ou mais.' },
    { id: '5', titulo: 'Cotistas', texto: 'Há pelo menos 20 mil cotistas.' },
    { id: '6', titulo: 'Meses pagos', texto: 'Houve rendimento em cada um dos últimos 12 meses.' },
    { id: '7', titulo: 'Tijolo ou papel', texto: 'No tijolo, há pelo menos cinco imóveis. No papel, o informe não registra calote.' },
    { id: '8', titulo: 'Existência', texto: 'O fundo existe há mais de cinco anos.' },
  ],
  tesouro: [
    { id: 'selic', titulo: 'Tesouro Selic', texto: 'Serve para a reserva e para o prazo curto, de até um ano.' },
    { id: 'ipca', titulo: 'Tesouro IPCA+', texto: 'Taxa real de 6% ou mais marca taxa historicamente alta. A página compara com a média dos últimos cinco anos.' },
    { id: 'prefixado', titulo: 'Prefixado', texto: 'Só entra na lista quando a taxa supera a Selic esperada no vencimento em pelo menos um ponto percentual.' },
  ],
};

const LIQ_ACAO = 500_000_000;
const LIQ_FII = 100_000_000;
const PL_FII = 50_000_000_000;

export interface IndicadoresAcao {
  anos_lucro: number | null;
  /** CAGR do lucro em cinco anos, em pontos percentuais. 8 = 8%. */
  crescimento_lucro: number | null;
  /** Percentual. 15 = 15%. */
  roe: number | null;
  margem: number | null;
  divida_ebitda: number | null;
  liquidez_cents: number | null;
  pl: number | null;
  pvp: number | null;
  dy: number | null;
  anos_bolsa: number | null;
}

export interface IndicadoresFii {
  dy: number | null;
  pvp: number | null;
  liquidez_cents: number | null;
  pl_cents: number | null;
  cotistas: number | null;
  rendimentos_12m: boolean | null;
  imoveis: number | null;
  /** true = o informe registra calote. */
  calote: boolean | null;
  tipo: 'tijolo' | 'papel' | null;
  anos: number | null;
}

export interface MacroNota {
  selic_esperada: number | null;
}

export interface IndicadoresTesouro {
  classe: 'selic' | 'ipca' | 'prefixado';
  taxa: number | null;
  taxa_media_5a: number | null;
  selic_esperada: number | null;
}

function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function ehBanco(setor: string): boolean {
  return norm(setor).includes('banco');
}

function ehBancoOuSeguradora(setor: string): boolean {
  const s = norm(setor);
  return s.includes('banco') || s.includes('segur');
}

function semDado(id: string): Criterio {
  return { id, ok: false, valor: null, explicacao: 'sem dado' };
}

function numBR(n: number, casas = 1): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

function reais(cents: number): string {
  const neg = cents < 0;
  const v = Math.abs(Math.round(cents));
  const inteiro = Math.floor(v / 100);
  const frac = String(v % 100).padStart(2, '0');
  const mil = String(inteiro).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}R$ ${mil},${frac}`;
}

/** 6 × a média das despesas da série (em centavos). */
export function reservaAlvo(serie3meses: { despesas: number }[]): number {
  if (!serie3meses.length) return 0;
  const media = serie3meses.reduce((s, m) => s + m.despesas, 0) / serie3meses.length;
  return Math.max(0, Math.round(6 * media));
}

/**
 * disponível = saldo − a vencer em 30 dias − faturas − o que falta para a reserva.
 * paraReserva é o que falta. Os dois nunca ficam negativos.
 */
export function disponivel(e: {
  saldo: number;
  aVencer30: number;
  faturas: number;
  reservaAtual: number;
  reservaAlvo: number;
}): { disponivel: number; paraReserva: number } {
  const paraReserva = Math.max(0, Math.round(e.reservaAlvo) - Math.round(e.reservaAtual));
  const livre = Math.round(e.saldo) - Math.round(e.aVencer30) - Math.round(e.faturas) - paraReserva;
  return { disponivel: Math.max(0, livre), paraReserva };
}

export function notaAcao(ind: IndicadoresAcao, setor: string): { nota: number; criterios: Criterio[] } {
  const criterios: Criterio[] = [];
  if (ind.anos_lucro == null) criterios.push(semDado('1'));
  else {
    const ok = ind.anos_lucro >= 5;
    criterios.push({
      id: '1', ok, valor: ind.anos_lucro,
      explicacao: ok ? `Lucro em ${ind.anos_lucro} dos últimos 5 anos.` : `Lucro em ${ind.anos_lucro} dos últimos 5 anos, abaixo de 5.`,
    });
  }
  if (ind.crescimento_lucro == null) criterios.push(semDado('2'));
  else {
    const ok = ind.crescimento_lucro > 0;
    criterios.push({
      id: '2', ok, valor: ind.crescimento_lucro,
      explicacao: ok
        ? `Lucro crescendo ${numBR(ind.crescimento_lucro)}% ao ano.`
        : `Lucro sem crescimento (${numBR(ind.crescimento_lucro)}% ao ano).`,
    });
  }
  if (ind.roe == null) criterios.push(semDado('3'));
  else {
    const ok = ind.roe >= 10;
    criterios.push({
      id: '3', ok, valor: ind.roe,
      explicacao: ok ? `Retorno médio de ${numBR(ind.roe)}% ao ano.` : `Retorno médio de ${numBR(ind.roe)}%, abaixo de 10%.`,
    });
  }
  if (ehBanco(setor)) {
    if (ind.roe == null) criterios.push(semDado('4'));
    else {
      const ok = ind.roe >= 15;
      criterios.push({
        id: '4', ok, valor: ind.roe,
        explicacao: ok
          ? `Banco: retorno de ${numBR(ind.roe)}%, no critério de 15%. A margem não entra.`
          : `Banco: retorno de ${numBR(ind.roe)}%, abaixo de 15%.`,
      });
    }
  } else if (ind.margem == null) criterios.push(semDado('4'));
  else {
    const ok = ind.margem >= 10;
    criterios.push({
      id: '4', ok, valor: ind.margem,
      explicacao: ok ? `Margem líquida de ${numBR(ind.margem)}%.` : `Margem líquida de ${numBR(ind.margem)}%, abaixo de 10%.`,
    });
  }
  if (ehBancoOuSeguradora(setor)) {
    criterios.push({ id: '5', ok: true, valor: null, explicacao: 'Banco ou seguradora: não se aplica, ponto dado.' });
  } else if (ind.divida_ebitda == null) criterios.push(semDado('5'));
  else {
    const ok = ind.divida_ebitda <= 2;
    criterios.push({
      id: '5', ok, valor: ind.divida_ebitda,
      explicacao: ok
        ? `Dívida líquida de ${numBR(ind.divida_ebitda, 2)} vezes o EBITDA.`
        : `Dívida líquida de ${numBR(ind.divida_ebitda, 2)} vezes o EBITDA, acima de 2.`,
    });
  }
  if (ind.liquidez_cents == null) criterios.push(semDado('6'));
  else {
    const ok = ind.liquidez_cents >= LIQ_ACAO;
    criterios.push({
      id: '6', ok, valor: ind.liquidez_cents,
      explicacao: ok
        ? `Negociação média de ${reais(ind.liquidez_cents)} por dia.`
        : `Negociação média de ${reais(ind.liquidez_cents)} por dia, abaixo de R$ 5.000.000,00.`,
    });
  }
  if (ind.pl == null) criterios.push(semDado('7'));
  else {
    const ok = ind.pl >= 0 && ind.pl <= 15;
    criterios.push({
      id: '7', ok, valor: ind.pl,
      explicacao: ok ? `Preço de ${numBR(ind.pl, 2)} vezes o lucro.` : `Preço de ${numBR(ind.pl, 2)} vezes o lucro, fora de 0 a 15.`,
    });
  }
  if (ind.pvp == null) criterios.push(semDado('8'));
  else {
    const ok = ind.pvp <= 2;
    criterios.push({
      id: '8', ok, valor: ind.pvp,
      explicacao: ok ? `Preço de ${numBR(ind.pvp, 2)} vezes o patrimônio.` : `Preço de ${numBR(ind.pvp, 2)} vezes o patrimônio, acima de 2.`,
    });
  }
  if (ind.dy == null) criterios.push(semDado('9'));
  else {
    const ok = ind.dy >= 4;
    criterios.push({
      id: '9', ok, valor: ind.dy,
      explicacao: ok ? `Proventos de ${numBR(ind.dy)}% em 12 meses.` : `Proventos de ${numBR(ind.dy)}% em 12 meses, abaixo de 4%.`,
    });
  }
  if (ind.anos_bolsa == null) criterios.push(semDado('10'));
  else {
    const ok = ind.anos_bolsa > 10;
    criterios.push({
      id: '10', ok, valor: ind.anos_bolsa,
      explicacao: ok ? `Há ${numBR(ind.anos_bolsa, 0)} anos na bolsa.` : `Há ${numBR(ind.anos_bolsa, 0)} anos na bolsa, não passa de 10.`,
    });
  }
  return { nota: criterios.filter((c) => c.ok).length, criterios };
}

export function notaFii(ind: IndicadoresFii, macro: MacroNota): { nota: number; criterios: Criterio[] } {
  const criterios: Criterio[] = [];
  if (ind.dy == null || macro.selic_esperada == null) criterios.push(semDado('1'));
  else {
    const piso = macro.selic_esperada - 2;
    const ok = ind.dy >= piso;
    criterios.push({
      id: '1', ok, valor: ind.dy,
      explicacao: ok
        ? `Rendimento de ${numBR(ind.dy)}%, acima do piso de ${numBR(piso)}%.`
        : `Rendimento de ${numBR(ind.dy)}%, abaixo do piso de ${numBR(piso)}%.`,
    });
  }
  if (ind.pvp == null) criterios.push(semDado('2'));
  else {
    const ok = ind.pvp >= 0.85 && ind.pvp <= 1.05;
    criterios.push({
      id: '2', ok, valor: ind.pvp,
      explicacao: ok
        ? `Preço de ${numBR(ind.pvp, 2)} vezes o patrimônio.`
        : `Preço de ${numBR(ind.pvp, 2)} vezes o patrimônio, fora de 0,85 a 1,05.`,
    });
  }
  if (ind.liquidez_cents == null) criterios.push(semDado('3'));
  else {
    const ok = ind.liquidez_cents >= LIQ_FII;
    criterios.push({
      id: '3', ok, valor: ind.liquidez_cents,
      explicacao: ok
        ? `Negociação média de ${reais(ind.liquidez_cents)} por dia.`
        : `Negociação média de ${reais(ind.liquidez_cents)} por dia, abaixo de R$ 1.000.000,00.`,
    });
  }
  if (ind.pl_cents == null) criterios.push(semDado('4'));
  else {
    const ok = ind.pl_cents >= PL_FII;
    criterios.push({
      id: '4', ok, valor: ind.pl_cents,
      explicacao: ok ? `Patrimônio de ${reais(ind.pl_cents)}.` : `Patrimônio de ${reais(ind.pl_cents)}, abaixo de R$ 500.000.000,00.`,
    });
  }
  if (ind.cotistas == null) criterios.push(semDado('5'));
  else {
    const ok = ind.cotistas >= 20_000;
    criterios.push({
      id: '5', ok, valor: ind.cotistas,
      explicacao: ok ? `${ind.cotistas.toLocaleString('pt-BR')} cotistas.` : `${ind.cotistas.toLocaleString('pt-BR')} cotistas, abaixo de 20 mil.`,
    });
  }
  if (ind.rendimentos_12m == null) criterios.push(semDado('6'));
  else {
    criterios.push({
      id: '6', ok: ind.rendimentos_12m, valor: ind.rendimentos_12m ? 12 : 0,
      explicacao: ind.rendimentos_12m ? 'Rendimento nos 12 meses.' : 'Não houve rendimento em todos os 12 meses.',
    });
  }
  if (ind.tipo == null) criterios.push(semDado('7'));
  else if (ind.tipo === 'tijolo') {
    if (ind.imoveis == null) criterios.push(semDado('7'));
    else {
      const ok = ind.imoveis >= 5;
      criterios.push({
        id: '7', ok, valor: ind.imoveis,
        explicacao: ok ? `Tijolo com ${ind.imoveis} imóveis.` : `Tijolo com ${ind.imoveis} imóveis, abaixo de 5.`,
      });
    }
  } else if (ind.calote == null) criterios.push(semDado('7'));
  else {
    const ok = ind.calote === false;
    criterios.push({
      id: '7', ok, valor: ind.calote ? 1 : 0,
      explicacao: ok ? 'Papel sem calote informado no informe.' : 'Papel com calote informado no informe.',
    });
  }
  if (ind.anos == null) criterios.push(semDado('8'));
  else {
    const ok = ind.anos > 5;
    criterios.push({
      id: '8', ok, valor: ind.anos,
      explicacao: ok ? `Existe há ${numBR(ind.anos, 0)} anos.` : `Existe há ${numBR(ind.anos, 0)} anos, não passa de 5.`,
    });
  }
  return { nota: criterios.filter((c) => c.ok).length, criterios };
}

/** Tesouro não usa a escala de 10 pontos. Quem cumpre a regra da classe recebe nota 10; quem não cumpre, 0. */
export function notaTesouro(ind: IndicadoresTesouro): { nota: number; criterios: Criterio[] } {
  if (ind.classe === 'selic') {
    return {
      nota: 10,
      criterios: [{ id: '1', ok: true, valor: 'selic', explicacao: 'Título pós-fixado pela Selic, para a reserva e o prazo curto.' }],
    };
  }
  if (ind.classe === 'ipca') {
    const criterios: Criterio[] = [];
    if (ind.taxa == null) criterios.push(semDado('1'));
    else {
      const ok = ind.taxa >= 6;
      criterios.push({
        id: '1', ok, valor: ind.taxa,
        explicacao: ok
          ? `Taxa real de ${numBR(ind.taxa)}%: taxa historicamente alta.`
          : `Taxa real de ${numBR(ind.taxa)}%, abaixo de 6%.`,
      });
    }
    if (ind.taxa_media_5a == null || ind.taxa == null) criterios.push(semDado('2'));
    else {
      const ok = ind.taxa >= ind.taxa_media_5a;
      criterios.push({
        id: '2', ok, valor: ind.taxa_media_5a,
        explicacao: `Média de 5 anos: ${numBR(ind.taxa_media_5a)}%. A taxa do dia é ${numBR(ind.taxa)}%.`,
      });
    }
    const alta = criterios.some((c) => c.id === '1' && c.ok);
    return { nota: alta ? 10 : 0, criterios };
  }
  if (ind.taxa == null || ind.selic_esperada == null) {
    return { nota: 0, criterios: [semDado('1')] };
  }
  const ok = ind.taxa >= ind.selic_esperada + 1;
  return {
    nota: ok ? 10 : 0,
    criterios: [{
      id: '1', ok, valor: ind.taxa,
      explicacao: ok
        ? `Taxa de ${numBR(ind.taxa)}%, pelo menos um ponto acima da Selic esperada de ${numBR(ind.selic_esperada)}%.`
        : `Taxa de ${numBR(ind.taxa)}%, sem um ponto acima da Selic esperada de ${numBR(ind.selic_esperada)}%.`,
    }],
  };
}

export interface AtivoNota {
  ticker: string;
  nome: string;
  setor: string;
  classe: 'acao' | 'fii';
  nota: number;
  criterios: Criterio[];
}

export interface AtivoEscolhido extends AtivoNota {
  cotas: number;
  preco_cents: number;
  valor_cents: number;
}

/** De 3 a 5 com nota ≥ 7, no máximo 2 por setor, cotas inteiras. A sobra volta para o Tesouro Selic. */
export function escolher(
  notas: AtivoNota[],
  classe: 'acao' | 'fii',
  valorClasse: number,
  precos: Record<string, number>,
): { ativos: AtivoEscolhido[]; sobra_cents: number } {
  const valor = Math.max(0, Math.round(valorClasse));
  const candidatos = notas
    .filter((n) => n.classe === classe && n.nota >= 7 && (precos[n.ticker] ?? 0) > 0)
    .sort((a, b) => b.nota - a.nota || a.ticker.localeCompare(b.ticker, 'pt-BR'));
  const escolhidos: AtivoNota[] = [];
  const porSetor = new Map<string, number>();
  for (const n of candidatos) {
    if (escolhidos.length >= 5) break;
    const setor = n.setor.trim() || 'outros';
    if ((porSetor.get(setor) ?? 0) >= 2) continue;
    escolhidos.push(n);
    porSetor.set(setor, (porSetor.get(setor) ?? 0) + 1);
  }
  let lista = escolhidos;
  for (let volta = 0; volta < 6 && lista.length; volta++) {
    const cada = Math.floor(valor / lista.length);
    const cabe: AtivoNota[] = [];
    for (const n of lista) {
      const preco = precos[n.ticker] ?? 0;
      if (preco > 0 && Math.floor(cada / preco) >= 1) cabe.push(n);
    }
    if (cabe.length === lista.length) {
      const ativos = cabe.map((n) => {
        const preco = precos[n.ticker] ?? 0;
        const cotas = Math.floor(cada / preco);
        return { ...n, cotas, preco_cents: preco, valor_cents: cotas * preco };
      });
      const usado = ativos.reduce((s, a) => s + a.valor_cents, 0);
      return { ativos, sobra_cents: valor - usado };
    }
    if (!cabe.length) return { ativos: [], sobra_cents: valor };
    lista = cabe;
  }
  return { ativos: [], sobra_cents: valor };
}

export interface Fatia {
  classe: ClasseId;
  nome: string;
  valor: number;
  prazo: Prazo;
}

const ORDEM_CLASSE: ClasseId[] = ['selic', 'ipca', 'fii', 'acao'];

/** Só classe, valor e prazo. Nenhum ticker. */
export function simular(valor: number, perfil: Perfil): Fatia[] {
  const total = Math.max(0, Math.round(valor));
  const brutos = ORDEM_CLASSE.map((classe) => {
    const exato = (total * DIVISAO[perfil][classe]) / 100;
    const base = Math.floor(exato);
    return { classe, base, frac: exato - base };
  });
  let resto = total - brutos.reduce((s, b) => s + b.base, 0);
  const extras = new Map<ClasseId, number>();
  const fila = [...brutos].sort((a, b) => b.frac - a.frac || ORDEM_CLASSE.indexOf(a.classe) - ORDEM_CLASSE.indexOf(b.classe));
  for (const item of fila) {
    if (resto <= 0) break;
    extras.set(item.classe, 1);
    resto -= 1;
  }
  return brutos.map((b) => ({
    classe: b.classe,
    nome: CLASSE_NOME[b.classe],
    valor: b.base + (extras.get(b.classe) ?? 0),
    prazo: PRAZO_CLASSE[b.classe],
  }));
}

export interface FatosMotivo {
  ticker: string;
  nome: string;
  nota: number;
  max: number;
  prazo: string;
  valor_cents?: number | null;
  cotas?: number | null;
  criterios: { ok: boolean; explicacao: string }[];
}

export function textoReserva(faltaCents: number, alvoCents: number): string {
  return `Faltam ${reais(faltaCents)} para a reserva de ${reais(alvoCents)}, seis vezes a média das despesas. A primeira possibilidade é completar isso em Tesouro Selic.`;
}

export function textoIpcaNaSelic(): string {
  return 'Nenhum Tesouro IPCA+ com taxa real de 6% ou mais. O valor dessa classe ficou no Tesouro Selic.';
}

export function textoPronto(fatos: FatosMotivo): string {
  const cumpre = fatos.criterios.filter((c) => c.ok && c.explicacao !== 'sem dado').map((c) => c.explicacao);
  const nao = fatos.criterios.filter((c) => !c.ok && c.explicacao !== 'sem dado').map((c) => c.explicacao);
  const partes = [`${fatos.nome} (${fatos.ticker}) fica com nota ${fatos.nota} de ${fatos.max}.`];
  if (cumpre.length) partes.push(`Cumpre: ${cumpre.join(' ')}`);
  if (nao.length) partes.push(`Não cumpre: ${nao.join(' ')}`);
  partes.push(`Prazo ${fatos.prazo}.`);
  if (fatos.cotas != null && fatos.cotas > 0 && fatos.valor_cents != null) {
    const palavra = fatos.cotas === 1 ? 'cota' : 'cotas';
    partes.push(`${fatos.cotas} ${palavra}, ${reais(fatos.valor_cents)}.`);
  } else if (fatos.valor_cents != null && fatos.valor_cents > 0) {
    partes.push(`Valor nesta conta: ${reais(fatos.valor_cents)}.`);
  }
  partes.push('Possibilidade dentro dos critérios do método. A decisão é sua.');
  return partes.join(' ');
}

/** Troca o texto inteiro quando acha uma destas. Não tenta consertar a frase. */
export const PROIBIDAS = [
  'compre',
  'compra',
  'comprar',
  'invista',
  'investir em',
  'recomendamos',
  'recomendação de compra',
  'aplique',
  'venda',
  'garantido',
  'sem risco',
];

export const TEXTO_LIMPO = 'Possibilidade dentro dos critérios do método. Os números ficam nos critérios da página. A decisão é sua.';

export function limparTexto(txt: string): string {
  const n = norm(txt);
  for (const bruto of PROIBIDAS) {
    const p = norm(bruto);
    if (p.includes(' ')) {
      if (n.includes(p)) return TEXTO_LIMPO;
      continue;
    }
    const re = new RegExp(`(?:^|[^a-z0-9])${p}(?:[^a-z0-9]|$)`);
    if (re.test(n)) return TEXTO_LIMPO;
  }
  return txt;
}

export function modelosDeTexto(): string[] {
  const lista: string[] = [TEXTO_LIMPO, PRAZO_IPCA, textoIpcaNaSelic()];
  for (const nome of Object.values(CLASSE_NOME)) lista.push(nome);
  for (const rotulo of Object.values(PRAZO_ROTULO)) lista.push(rotulo);
  for (const p of PERGUNTAS) {
    lista.push(p.texto);
    for (const a of p.alternativas) lista.push(a.texto);
  }
  for (const grupo of [CRITERIOS_LEIGO.acao, CRITERIOS_LEIGO.fii, CRITERIOS_LEIGO.tesouro]) {
    for (const c of grupo) {
      lista.push(c.titulo);
      lista.push(c.texto);
    }
  }
  return lista;
}

export interface AtivoLista {
  ticker: string;
  nome: string;
  nota: number;
  criterios: Criterio[];
}

export interface Simulacao {
  divisao: Fatia[];
  listas: { acoes: AtivoLista[]; fiis: AtivoLista[]; tesouro: AtivoLista[] };
  data_dados: string | null;
}

export interface AtivoCarteira {
  ticker: string;
  nome: string;
  classe: string;
  setor: string;
  nota: number;
  max: number;
  criterios: Criterio[];
  valor_cents: number;
  cotas: number | null;
  prazo: string;
  motivo: string;
}

export interface BaseAnalise {
  saldo: number;
  a_vencer: number;
  faturas: number;
  reserva_atual: number;
  reserva_alvo: number;
  para_reserva: number;
  disponivel: number;
}

export interface AnaliseCompleta {
  modo: 'completo';
  dia: string;
  data_dados: string | null;
  perfil: Perfil;
  base: BaseAnalise;
  divisao: Fatia[];
  ativos: AtivoCarteira[];
  reserva_motivo: string | null;
}

export interface HistoricoDia {
  dia: string;
  base_cents: number;
  metodo: string;
}

export interface PerfilSalvo {
  id: string;
  perfil: Perfil;
  respostas: Record<string, string>;
  data: string;
}
