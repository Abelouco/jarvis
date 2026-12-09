// apps/desktop/src/guiaCompra.ts
// Guia educativo e estático para iniciantes. Não acessa rede, não registra logs,
// não envia ordens e não recomenda compra. "classe" e "ativo" são apenas dados de tela.

type ClasseAtivo = 'acao' | 'fii' | 'tesouro';

interface PassoGuia {
  titulo: string;
  texto: string;
}

interface FonteGuia {
  rotulo: string;
  url: string;
}

interface GuiaCompra {
  passos: PassoGuia[];
  fonte: FonteGuia;
  aviso: string;
}

const LIMITE_TEXTO_ATIVO = 80;

const FONTES: Readonly<Record<ClasseAtivo, FonteGuia>> = {
  acao: {
    rotulo: 'B3 — Ações (Para você › Tipos de investimentos)',
    url: 'https://www.b3.com.br/pt/para-voce/tipos-de-investimentos/renda-variavel/acoes',
  },
  fii: {
    rotulo: 'B3 — Fundos de Investimento Imobiliário (FIIs)',
    url: 'https://www.b3.com.br/pt/para-voce/tipos-de-investimentos/renda-variavel/fiis',
  },
  tesouro: {
    rotulo: 'Tesouro Direto — Como começar a investir',
    url: 'https://www.tesourodireto.com.br/b/como-comecar-a-investir-no-td',
  },
};

const AVISO =
  'Conteúdo apenas educativo. O J.A.R.V.I.S. não recomenda nem executa compras. Se decidir investir, confira os dados atualizados e confirme você mesmo no app oficial da sua instituição.';

function limparTexto(valor: unknown): string {
  if (typeof valor !== 'string') return '';
  let texto = '';
  for (const caractere of valor) {
    const codigo = caractere.codePointAt(0) ?? 0;
    const ehControle = codigo < 32 || (codigo >= 127 && codigo <= 159);
    texto += ehControle ? ' ' : caractere;
  }
  texto = texto.replace(/\s+/g, ' ').trim();
  if (texto.length > LIMITE_TEXTO_ATIVO) {
    texto = texto.slice(0, LIMITE_TEXTO_ATIVO).trim() + '…';
  }
  return texto;
}

function descreverAtivo(ticker: string, nome: string, padrao: string): string {
  if (ticker && nome) return `${ticker} (${nome})`;
  return ticker || nome || padrao;
}

function passoAppOficial(complemento: string): PassoGuia {
  return {
    titulo: 'Abra o app oficial da sua instituição',
    texto:
      'Use somente o aplicativo ou o site oficial da corretora ou do banco em que você já tem conta. ' +
      'Prefira baixá-lo pela loja oficial do seu celular ou digitar o endereço manualmente, em vez de ' +
      'abrir links recebidos por mensagem ou e-mail. ' +
      complemento +
      ' Nunca compartilhe sua senha, token ou códigos de confirmação com ninguém, inclusive com o JARVIS.',
  };
}

function passoSaldo(complemento: string): PassoGuia {
  return {
    titulo: 'Confira seu saldo ou a forma de pagamento',
    texto:
      'Veja no app quanto há de saldo disponível para investir e quais formas de transferência ou pagamento ' +
      'a instituição oferece. ' +
      complemento +
      ' Você não precisa usar todo o saldo: defina antes um valor com o qual esteja confortável e mantenha ' +
      'uma reserva para imprevistos.',
  };
}

function passoAcompanhar(complemento: string): PassoGuia {
  return {
    titulo: 'Acompanhe o status e entenda que enviar não é o mesmo que executar',
    texto:
      'Se você confirmar no app da instituição, acompanhe a situação na área de ordens, no histórico ou no extrato. ' +
      'Enviar uma ordem ou um pedido não significa que ele foi executado: ele pode ficar pendente, ser executado ' +
      'só em parte (quando aplicável), ser cancelado ou recusado. ' +
      complemento +
      ' Se algo não ficar claro, consulte o atendimento oficial da instituição antes de tomar novas decisões.',
  };
}

function guiaAcao(ativo: string): PassoGuia[] {
  return [
    passoAppOficial('Confirme que sua conta está habilitada para negociar ações na Bolsa (B3).'),
    passoSaldo(
      'Lembre-se de que a liquidação na Bolsa não é imediata; confira no app como e quando o valor é debitado.',
    ),
    {
      titulo: 'Busque a ação pelo código de negociação (ticker)',
      texto:
        `Na área de Bolsa, Renda Variável ou Home Broker (tela de negociação) do app, pesquise por ${ativo}. Confira com atenção o código e o ` +
        'nome da empresa, porque uma mesma companhia pode ter códigos diferentes (por exemplo, ações ' +
        'ordinárias e preferenciais) e códigos parecidos podem pertencer a empresas distintas.',
    },
    {
      titulo: 'Revise tudo antes de confirmar',
      texto:
        'Se decidir seguir, procure a opção Comprar na tela da ação e informe quantas ações quer. Ações podem ser negociadas em lote padrão ou no mercado fracionário (na B3, o código ' +
        'fracionário costuma terminar com a letra "F"); veja como o seu app apresenta essa opção. ' +
        'Tipo de ordem: em uma ordem a mercado, o preço final depende das ofertas disponíveis e pode ' +
        'variar; em uma ordem com preço limite, você informa o preço máximo que aceita pagar e ela só é ' +
        'executada por esse valor ou melhor — se o mercado não chegar a ele, pode não ser executada. ' +
        'Não existe um tipo "certo" para todos: escolha só depois de entender as duas opções. ' +
        'Custos: confira na tela as taxas e eventuais custos cobrados pela instituição e pela Bolsa. ' +
        'Total: verifique o valor estimado final antes de confirmar.',
    },
    passoAcompanhar(
      'Preços de ações oscilam e o valor investido pode subir ou cair, inclusive abaixo do que foi pago.',
    ),
  ];
}

function guiaFii(ativo: string): PassoGuia[] {
  return [
    passoAppOficial(
      'Confirme que sua conta está habilitada para negociar fundos imobiliários (FIIs) na Bolsa (B3).',
    ),
    passoSaldo(
      'Lembre-se de que a liquidação na Bolsa não é imediata; confira no app como e quando o valor é debitado.',
    ),
    {
      titulo: 'Busque o fundo pelo código de negociação (ticker)',
      texto:
        `Na área de Bolsa, Renda Variável ou Home Broker (tela de negociação) do app, pesquise por ${ativo}. Confira se o código e o nome do ` +
        'fundo correspondem ao que você pesquisou, pois existem fundos com nomes e códigos parecidos. ' +
        'Se quiser conhecer melhor o fundo, consulte os documentos oficiais divulgados por ele.',
    },
    {
      titulo: 'Revise tudo antes de confirmar',
      texto:
        'Se decidir seguir, procure a opção Comprar na tela do fundo e informe quantas cotas (partes do fundo) quer. Confira o valor correspondente. ' +
        'Tipo de ordem: em uma ordem a mercado, o preço final depende das ofertas disponíveis e pode ' +
        'variar; em uma ordem com preço limite, você informa o preço máximo que aceita pagar e ela só é ' +
        'executada por esse valor ou melhor — se o mercado não chegar a ele, pode não ser executada. ' +
        'Não existe um tipo "certo" para todos: escolha só depois de entender as duas opções. ' +
        'Custos: confira na tela as taxas e eventuais custos cobrados pela instituição e pela Bolsa. ' +
        'Total: verifique o valor estimado final antes de confirmar.',
    },
    passoAcompanhar(
      'O preço das cotas oscila e os rendimentos distribuídos não são garantidos; o valor investido pode cair.',
    ),
  ];
}

function guiaTesouro(ativo: string): PassoGuia[] {
  return [
    passoAppOficial(
      'Para o Tesouro Direto, a instituição precisa estar habilitada a oferecer o programa; confira essa ' +
        'informação no próprio app ou no site oficial do Tesouro Direto.',
    ),
    passoSaldo(
      'Confira no app como o pagamento do título é feito e em que momento o valor sai da sua conta.',
    ),
    {
      titulo: 'Busque o título pelo nome e pelo vencimento',
      texto:
        `Na área de Tesouro Direto do app, procure por ${ativo}. Títulos do Tesouro são identificados pelo ` +
        'nome (o tipo do título) e pelo ano de vencimento, então confira os dois: títulos com o mesmo nome e ' +
        'vencimentos diferentes têm características diferentes.',
    },
    {
      titulo: 'Revise tudo antes de confirmar',
      texto:
        'Se decidir seguir, procure Investir ou Aplicar na tela do título e informe o valor em reais. Confira o investimento mínimo exigido e as condições do título no ' +
        'momento, pois elas podem mudar. Custos: confira as taxas informadas pela instituição e pelo Tesouro ' +
        'Direto. Vencimento: avalie se o prazo combina com seus planos. Resgate antecipado: se você vender ' +
        'antes do vencimento, o valor recebido segue o preço de mercado do dia e pode ser maior ou menor do ' +
        'que o esperado no vencimento. Total: verifique o valor final antes de confirmar.',
    },
    passoAcompanhar(
      'Acompanhe também o título na sua carteira ou extrato do Tesouro Direto após a confirmação.',
    ),
  ];
}

export function guiaCompra(
  classe: 'acao' | 'fii' | 'tesouro',
  ativo: { ticker: string; nome: string },
): { passos: { titulo: string; texto: string }[]; fonte: { rotulo: string; url: string }; aviso: string } {
  const ticker = limparTexto(ativo?.ticker);
  const nome = limparTexto(ativo?.nome);

  let passos: PassoGuia[];
  switch (classe) {
    case 'acao':
      passos = guiaAcao(descreverAtivo(ticker, nome, 'o código da ação exibido na tela'));
      break;
    case 'fii':
      passos = guiaFii(descreverAtivo(ticker, nome, 'o código do fundo exibido na tela'));
      break;
    case 'tesouro':
      passos = guiaTesouro(nome || 'o título exibido na tela');
      break;
    default: {
      const invalida: never = classe;
      throw new Error(`Classe de ativo não suportada: ${String(invalida)}`);
    }
  }

  const fonte = FONTES[classe];

  return {
    passos: passos.map((p) => ({ titulo: p.titulo, texto: p.texto })),
    fonte: { rotulo: fonte.rotulo, url: fonte.url },
    aviso: AVISO,
  };
}
