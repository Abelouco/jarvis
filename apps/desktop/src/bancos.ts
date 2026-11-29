// Bancos e carteiras do Brasil. O logo fica em assets/bancos, baixado uma vez. Sem arquivo, fica o círculo da inicial.
// Cópia idêntica (menos estas 2 linhas) em ia_conversar/bancos.ts, conferida por teste.

export interface Banco {
  id: string;
  nome: string;
  apelidos: string[];
  dominio: string;
  /** Cor da marca, para o círculo com a inicial quando o logo falha. */
  cor: string;
  /** Duas letras no círculo, quando o arquivo não cabe em 36 px. */
  sigla?: string;
  /** O png não é legível em 36 px. A tela usa o círculo com a sigla. */
  circulo?: boolean;
}

/** Mensagem quando o nome não está na lista. A conversa responde o mesmo texto. */
export const ERRO_BANCO = 'Banco não encontrado. Confira o nome (ex.: RecargaPay, Nubank).';

export const BANCOS: Banco[] = [
  { id: 'nubank', nome: 'Nubank', apelidos: ['nu', 'roxinho'], dominio: 'nubank.com.br', cor: '#820AD1' },
  { id: 'itau', nome: 'Itaú', apelidos: ['itau', 'banco itau'], dominio: 'itau.com.br', cor: '#EC7000' },
  { id: 'bradesco', nome: 'Bradesco', apelidos: ['banco bradesco'], dominio: 'bradesco.com.br', cor: '#CC092F' },
  { id: 'banco-do-brasil', nome: 'Banco do Brasil', apelidos: ['bb', 'banco do brasil'], dominio: 'bb.com.br', cor: '#F8D117' },
  { id: 'caixa', nome: 'Caixa', apelidos: ['cef', 'caixa economica', 'caixa econômica'], dominio: 'caixa.gov.br', cor: '#005CA9' },
  { id: 'santander', nome: 'Santander', apelidos: ['banco santander'], dominio: 'santander.com.br', cor: '#EC0000' },
  { id: 'inter', nome: 'Inter', apelidos: ['banco inter', 'inter'], dominio: 'inter.co', cor: '#FF7A00' },
  { id: 'c6', nome: 'C6 Bank', apelidos: ['c6', 'c6 bank'], dominio: 'c6bank.com.br', cor: '#242424' },
  { id: 'picpay', nome: 'PicPay', apelidos: ['picpay', 'pic pay'], dominio: 'picpay.com', cor: '#21C25E' },
  { id: 'mercado-pago', nome: 'Mercado Pago', apelidos: ['mp', 'mercadopago', 'mercado pago'], dominio: 'mercadopago.com.br', cor: '#00B1EA' },
  { id: 'recargapay', nome: 'RecargaPay', apelidos: ['recarga pay', 'recargapay'], dominio: 'recargapay.com.br', cor: '#6D28D9' },
  { id: 'pagbank', nome: 'PagBank', apelidos: ['pagseguro', 'pag seguro', 'pagbank', 'pag bank'], dominio: 'pagbank.com.br', cor: '#1BB56A', sigla: 'PB' },
  { id: 'neon', nome: 'Neon', apelidos: ['banco neon'], dominio: 'neon.com.br', cor: '#00C2A8' },
  { id: 'next', nome: 'Next', apelidos: ['banco next'], dominio: 'next.me', cor: '#00A859' },
  { id: 'original', nome: 'Original', apelidos: ['banco original'], dominio: 'original.com.br', cor: '#00A651' },
  { id: 'btg', nome: 'BTG Pactual', apelidos: ['btg', 'btg pactual'], dominio: 'btgpactual.com', cor: '#001E62' },
  { id: 'xp', nome: 'XP', apelidos: ['xp investimentos', 'xpi'], dominio: 'xpi.com.br', cor: '#111111', sigla: 'XP', circulo: true },
  { id: 'sicoob', nome: 'Sicoob', apelidos: [], dominio: 'sicoob.com.br', cor: '#003641' },
  { id: 'sicredi', nome: 'Sicredi', apelidos: [], dominio: 'sicredi.com.br', cor: '#3FA110' },
  { id: 'banrisul', nome: 'Banrisul', apelidos: [], dominio: 'banrisul.com.br', cor: '#004B8D' },
  { id: 'brb', nome: 'BRB', apelidos: ['banco de brasilia', 'banco de brasília'], dominio: 'brb.com.br', cor: '#003399', sigla: 'BR', circulo: true },
  { id: 'safra', nome: 'Safra', apelidos: ['banco safra'], dominio: 'safra.com.br', cor: '#1A1A1A', sigla: 'SA', circulo: true },
  { id: 'will', nome: 'Will Bank', apelidos: ['will', 'will bank'], dominio: 'willbank.com.br', cor: '#FFD100' },
  { id: 'pan', nome: 'Banco Pan', apelidos: ['pan', 'banco pan'], dominio: 'bancopan.com.br', cor: '#00A9CE' },
  { id: 'agibank', nome: 'Agibank', apelidos: ['agi'], dominio: 'agibank.com.br', cor: '#FF6A00' },
  { id: 'digio', nome: 'Digio', apelidos: [], dominio: 'digio.com.br', cor: '#111111' },
  { id: 'ame', nome: 'Ame', apelidos: ['ame digital'], dominio: 'amedigital.com', cor: '#EE2E6B' },
  { id: '99pay', nome: '99Pay', apelidos: ['99', '99 pay', '99pay'], dominio: '99app.com', cor: '#FFDD00' },
  { id: 'wise', nome: 'Wise', apelidos: ['transferwise'], dominio: 'wise.com', cor: '#9FE870' },
  { id: 'nomad', nome: 'Nomad', apelidos: [], dominio: 'nomadglobal.com', cor: '#111111' },
  { id: 'revolut', nome: 'Revolut', apelidos: [], dominio: 'revolut.com', cor: '#191C1F' },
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

/** Caminho do arquivo baixado uma vez. Quem desenha a tela completa com o endereço do app. */
export function arquivoLogo(id: string): string {
  return `bancos/${id}.png`;
}

function escHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

/** Letra escura em fundo claro, branca no resto. */
export function tintaDaCor(hex: string): string {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  if (!Number.isFinite(n)) return '#fff';
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? '#1a1a1a' : '#fff';
}

/**
 * Logo do banco. A tela prefere o svg, depois o png, e por último o círculo com a sigla.
 */
function siglaDe(b: Banco): string {
  if (b.sigla) return b.sigla;
  const partes = b.nome.normalize('NFD').replace(/\p{M}/gu, '').split(/[^A-Za-z]+/).filter(Boolean);
  if (partes.length >= 2) return (partes[0]!.charAt(0) + partes[1]!.charAt(0)).toLocaleUpperCase('pt-BR');
  return (partes[0] ?? b.nome).slice(0, 2).toLocaleUpperCase('pt-BR');
}

export function logoBanco(bankId: string | null, nome: string, tamanho: number): string {
  const banco = (bankId ? BANCOS.find((b) => b.id === bankId) : null) ?? acharBanco(nome);
  const px = Math.max(16, Math.round(tamanho));
  const inicial = (banco?.nome ?? nome).trim().charAt(0).toLocaleUpperCase('pt-BR') || '?';
  const cor = banco?.cor ?? '#5c6b7a';
  const tinta = tintaDaCor(cor);
  if (!banco) {
    return `<span class="fn-inicial" style="width:${px}px;height:${px}px;background:${cor};color:${tinta}">${escHtml(inicial)}</span>`;
  }
  const caixa = px >= 32 ? ' fn-logo-caixa' : '';
  const sigla = siglaDe(banco);
  const sem = banco.circulo ? ' data-sem-png="1"' : '';
  return `<img class="fn-logo${caixa}" alt="" width="${px}" height="${px}" style="width:${px}px;height:${px}px" data-banco="${escHtml(banco.id)}" data-inicial="${escHtml(inicial)}" data-sigla="${escHtml(sigla)}" data-cor="${escHtml(cor)}" data-tinta="${escHtml(tinta)}"${sem} />`;
}
