// Bancos e carteiras do Brasil. O logo vem do domínio (não fica no banco de dados).
// Cópia idêntica (menos estas 2 linhas) em ia_conversar/bancos.ts, conferida por teste.

export interface Banco {
  id: string;
  nome: string;
  apelidos: string[];
  dominio: string;
}

/** Mensagem quando o nome não está na lista. A conversa responde o mesmo texto. */
export const ERRO_BANCO = 'Banco não encontrado. Confira o nome (ex.: RecargaPay, Nubank).';

export const BANCOS: Banco[] = [
  { id: 'nubank', nome: 'Nubank', apelidos: ['nu', 'roxinho'], dominio: 'nubank.com.br' },
  { id: 'itau', nome: 'Itaú', apelidos: ['itau', 'banco itau'], dominio: 'itau.com.br' },
  { id: 'bradesco', nome: 'Bradesco', apelidos: ['banco bradesco'], dominio: 'bradesco.com.br' },
  { id: 'banco-do-brasil', nome: 'Banco do Brasil', apelidos: ['bb', 'banco do brasil'], dominio: 'bb.com.br' },
  { id: 'caixa', nome: 'Caixa', apelidos: ['cef', 'caixa economica', 'caixa econômica'], dominio: 'caixa.gov.br' },
  { id: 'santander', nome: 'Santander', apelidos: ['banco santander'], dominio: 'santander.com.br' },
  { id: 'inter', nome: 'Inter', apelidos: ['banco inter', 'inter'], dominio: 'inter.co' },
  { id: 'c6', nome: 'C6 Bank', apelidos: ['c6', 'c6 bank'], dominio: 'c6bank.com.br' },
  { id: 'picpay', nome: 'PicPay', apelidos: ['picpay', 'pic pay'], dominio: 'picpay.com' },
  { id: 'mercado-pago', nome: 'Mercado Pago', apelidos: ['mp', 'mercadopago', 'mercado pago'], dominio: 'mercadopago.com.br' },
  { id: 'recargapay', nome: 'RecargaPay', apelidos: ['recarga pay', 'recargapay'], dominio: 'recargapay.com.br' },
  { id: 'pagbank', nome: 'PagBank', apelidos: ['pagseguro', 'pag seguro', 'pagbank', 'pag bank'], dominio: 'pagbank.com.br' },
  { id: 'neon', nome: 'Neon', apelidos: ['banco neon'], dominio: 'neon.com.br' },
  { id: 'next', nome: 'Next', apelidos: ['banco next'], dominio: 'next.me' },
  { id: 'original', nome: 'Original', apelidos: ['banco original'], dominio: 'original.com.br' },
  { id: 'btg', nome: 'BTG Pactual', apelidos: ['btg', 'btg pactual'], dominio: 'btgpactual.com' },
  { id: 'xp', nome: 'XP', apelidos: ['xp investimentos', 'xpi'], dominio: 'xpi.com.br' },
  { id: 'sicoob', nome: 'Sicoob', apelidos: [], dominio: 'sicoob.com.br' },
  { id: 'sicredi', nome: 'Sicredi', apelidos: [], dominio: 'sicredi.com.br' },
  { id: 'banrisul', nome: 'Banrisul', apelidos: [], dominio: 'banrisul.com.br' },
  { id: 'brb', nome: 'BRB', apelidos: ['banco de brasilia', 'banco de brasília'], dominio: 'brb.com.br' },
  { id: 'safra', nome: 'Safra', apelidos: ['banco safra'], dominio: 'safra.com.br' },
  { id: 'will', nome: 'Will Bank', apelidos: ['will', 'will bank'], dominio: 'willbank.com.br' },
  { id: 'pan', nome: 'Banco Pan', apelidos: ['pan', 'banco pan'], dominio: 'bancopan.com.br' },
  { id: 'agibank', nome: 'Agibank', apelidos: ['agi'], dominio: 'agibank.com.br' },
  { id: 'digio', nome: 'Digio', apelidos: [], dominio: 'digio.com.br' },
  { id: 'ame', nome: 'Ame', apelidos: ['ame digital'], dominio: 'amedigital.com' },
  { id: '99pay', nome: '99Pay', apelidos: ['99', '99 pay', '99pay'], dominio: '99app.com' },
  { id: 'wise', nome: 'Wise', apelidos: ['transferwise'], dominio: 'wise.com' },
  { id: 'nomad', nome: 'Nomad', apelidos: [], dominio: 'nomadglobal.com' },
  { id: 'revolut', nome: 'Revolut', apelidos: [], dominio: 'revolut.com' },
];

/** Sem acento, sem maiúscula, só letras e números. */
export function textoBanco(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function nomesDe(b: Banco): string[] {
  return [b.nome, b.id, ...b.apelidos].map(textoBanco).filter(Boolean);
}

/** Acha pelo nome oficial ou pelo apelido. Não aceita pedaço: "nu" não é o Nubank. */
export function acharBanco(nome: string): Banco | null {
  const q = textoBanco(nome);
  if (!q) return null;
  return BANCOS.find((b) => nomesDe(b).includes(q)) ?? null;
}

/** Enquanto digita: true se o texto ainda pode virar um banco da lista. */
export function bancoCompativel(nome: string): boolean {
  const q = textoBanco(nome);
  if (!q) return true;
  if (acharBanco(nome)) return true;
  return BANCOS.some((b) => nomesDe(b).some((n) => n.startsWith(q)));
}

export function urlFavicon(dominio: string): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(dominio)}&sz=64`;
}
