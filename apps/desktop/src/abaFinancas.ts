// Aba Finanças: painel do mês, contas e cartões, a vencer e lançamentos.
// Tudo direto no Supabase por `jarvis.financas`; a conversa faz o mesmo ("gastei 45 no mercado").
import {
  cadaParcela, comparativo, diaDaSemana, dividaCartao, erroHumano, fraseDoMes, hojeSP, mesDe, normalizarCategoria, parcelasAtivas,
  porCategoria, progressoFixa, proximosVencimentos, serieMeses, somarDias, somarMeses, statusCartao, totalDasParcelas, usoCartao,
  type CategoriaFin, type ContaFin, type Fixa, type Lancamento, type PainelFinancas, type StatusCartao,
} from '@jarvis/core';
import { acharBanco, bancoCompativel, BANCOS, ERRO_BANCO, logoBanco, type Banco } from './bancos';
import { campoData, campoDia } from './calendario';
import { campoDinheiro, definirCents, formatarCentavos, lerCampo, nomeMoeda } from './campoDinheiro';
import { barraOrcamento, barras, moeda, rosca, sparkline } from './graficos';
import { jarvis } from './jarvis';
import { abrirMenu, mostrarToast, teclaDoMenu } from './menuFlutuante';
import { abrirModal, fecharModais } from './modal';

const BANDEIRAS_URL: Record<string, string> = {
  visa: new URL('./assets/bandeiras/visa.svg', import.meta.url).href,
  mastercard: new URL('./assets/bandeiras/mastercard.svg', import.meta.url).href,
  elo: new URL('./assets/bandeiras/elo.svg', import.meta.url).href,
  amex: new URL('./assets/bandeiras/amex.svg', import.meta.url).href,
  hipercard: new URL('./assets/bandeiras/hipercard.svg', import.meta.url).href,
  diners: new URL('./assets/bandeiras/diners.svg', import.meta.url).href,
  discover: new URL('./assets/bandeiras/discover.svg', import.meta.url).href,
  jcb: new URL('./assets/bandeiras/jcb.svg', import.meta.url).href,
  outra: new URL('./assets/bandeiras/outra.svg', import.meta.url).href,
};
const BANDEIRAS_NOME: { id: string; nome: string }[] = [
  { id: 'visa', nome: 'Visa' }, { id: 'mastercard', nome: 'Mastercard' }, { id: 'elo', nome: 'Elo' },
  { id: 'amex', nome: 'American Express' }, { id: 'hipercard', nome: 'Hipercard' }, { id: 'diners', nome: 'Diners' },
  { id: 'discover', nome: 'Discover' }, { id: 'jcb', nome: 'JCB' }, { id: 'outra', nome: 'Outra' },
];
const CORES_CARTAO = [
  { nome: 'Grafite', hex: '#4b5563' }, { nome: 'Preto fosco', hex: '#1c1c1e' }, { nome: 'Roxo', hex: '#6d28d9' },
  { nome: 'Azul', hex: '#1d4ed8' }, { nome: 'Ciano', hex: '#0891b2' }, { nome: 'Verde', hex: '#15803d' },
  { nome: 'Dourado', hex: '#a16207' }, { nome: 'Laranja', hex: '#c2410c' }, { nome: 'Vermelho', hex: '#b91c1c' },
  { nome: 'Rosa', hex: '#be185d' },
];
const CHIP = `<svg class="fn-chip" viewBox="0 0 36 28" width="28" height="22" aria-hidden="true"><rect x="1" y="1" width="34" height="26" rx="4" fill="#e6c36a"/><path d="M1 10h34M1 18h34M12 1v26M24 1v26" stroke="#a07c2c" stroke-width="1" fill="none"/></svg>`;

function urlBandeira(marca: string | null | undefined): string {
  return BANDEIRAS_URL[marca ?? ''] ?? '';
}

/** Gradiente do cartão a partir do hex guardado. */
export function gradienteDoCartao(hex: string): string {
  const cor = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#1d4ed8';
  return `linear-gradient(145deg, color-mix(in srgb, ${cor} 78%, white) 0%, ${cor} 48%, color-mix(in srgb, ${cor} 42%, black) 100%)`;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MES_TITULO = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const mesCurto = (mes: string) => MES_CURTO[Number(mes.slice(5, 7)) - 1] ?? mes;
const mesTitulo = (mes: string) => `${MES_TITULO[Number(mes.slice(5, 7)) - 1] ?? mes} ${mes.slice(0, 4)}`;
const fimDoMes = (mes: string) => somarMeses(`${mes}-01`, 0, 31);

function rotuloDia(d: string): string {
  const hoje = hojeSP();
  if (d === hoje) return 'hoje';
  if (d === somarDias(hoje, 1)) return 'amanhã';
  return `${SEMANA[diaDaSemana(d)] ?? 'dia'} ${d.slice(8, 10)}`;
}
function rotuloVencer(d: string, hoje: string): string {
  if (d === hoje) return 'hoje';
  if (d === somarDias(hoje, 1)) return 'amanhã';
  return `${d.slice(8, 10)}/${d.slice(5, 7)}`;
}
function dataDoMes(mes: string): string {
  const fim = fimDoMes(mes);
  const hoje = hojeSP();
  return mes === mesDe(hoje) && hoje < fim ? hoje : fim;
}
function limiteDe(c: ContaFin): number | null {
  if (c.credit_limit_cents == null) return null;
  const n = Number(c.credit_limit_cents);
  return Number.isFinite(n) && n > 0 ? n : null;
}
const corValida = (c: string | null | undefined) => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : '#1d4ed8');

function textoStatus(s: StatusCartao): string {
  const uso = s.uso_pct == null ? '' : ` · ${s.uso_pct}% do limite`;
  if (s.situacao === 'hoje') return `vence hoje${uso}`;
  if (s.situacao === 'vencida') {
    const n = Math.abs(s.dias);
    return `venceu há ${n} ${n === 1 ? 'dia' : 'dias'}${uso}`;
  }
  return `vence dia ${Number(s.vence_em.slice(8, 10))}${uso}`;
}
function classeUso(pct: number | null): string {
  if (pct == null) return '';
  if (pct >= 80) return 'fn-uso-alto';
  if (pct >= 50) return 'fn-uso-medio';
  return 'fn-uso-ok';
}

const arquivosLogo = import.meta.glob('./assets/bancos/*.png', { eager: true, import: 'default', query: '?url' }) as Record<string, string>;

function urlLogo(id: string): string | null {
  const chave = Object.keys(arquivosLogo).find((k) => k.endsWith('/' + id + '.png'));
  return chave ? arquivosLogo[chave] ?? null : null;
}

function aplicarLogos(raiz: ParentNode) {
  raiz.querySelectorAll<HTMLImageElement>('img.fn-logo[data-banco]').forEach((img) => {
    const src = urlLogo(img.dataset.banco ?? '');
    if (!src) {
      const bola = document.createElement('span');
      bola.className = 'fn-inicial';
      bola.textContent = img.dataset.inicial || '?';
      bola.style.width = img.style.width || img.width + 'px';
      bola.style.height = img.style.height || img.height + 'px';
      bola.style.background = img.dataset.cor || '#5c6b7a';
      bola.style.color = img.dataset.tinta || '#fff';
      img.replaceWith(bola);
      return;
    }
    img.src = src;
  });
}

function logoConta(c: ContaFin, px: number): string {
  if (c.kind === 'carteira') {
    const inicial = c.name.trim().charAt(0).toLocaleUpperCase('pt-BR') || '?';
    return `<span class="fn-inicial" style="width:${px}px;height:${px}px">${esc(inicial)}</span>`;
  }
  return logoBanco(c.bank_id ?? null, c.name, px);
}

export function htmlFinancas(): string {
  return `
<div class="fn">
  <header class="fn-topo">
    <h2>Finanças</h2>
    <div class="fn-acoes">
      <div class="fn-mes">
        <button type="button" class="fn-mes-ant" title="Mês anterior">‹</button>
        <strong class="fn-mes-nome"></strong>
        <button type="button" class="fn-mes-prox" title="Próximo mês">›</button>
      </div>
      <button type="button" class="fn-olho" title="Esconder valores" aria-pressed="false" aria-label="Esconder valores">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
      </button>
      <button type="button" class="fn-lancar">+ Lançar</button>
    </div>
  </header>
  <p class="fn-erro" hidden></p>
  <p class="fn-frase"></p>
  <div class="fn-nums"></div>
  <div class="fn-graficos">
    <section class="fn-bloco"><h3>Onde foi o dinheiro</h3><div class="fn-graf-rosca"></div></section>
    <section class="fn-bloco"><h3>Últimos 6 meses</h3><div class="fn-graf-barras"></div></section>
  </div>
  <div class="fn-cols">
    <section class="fn-col">
      <h3>A vencer</h3>
      <ul class="fn-vencer"></ul>
      <button type="button" class="fn-nova-fixa">+ conta fixa</button>
      <ul class="fn-fixas"></ul>
    </section>
    <section class="fn-col"><h3>Parcelas</h3><ul class="fn-parcelas"></ul></section>
    <section class="fn-col fn-lado">
      <header class="fn-lado-topo"><h3>Contas e cartões</h3><button type="button" class="fn-ver-tudo">ver tudo</button></header>
      <div class="fn-ccs"></div>
      <button type="button" class="fn-nova">+ conta ou cartão</button>
    </section>
  </div>
  <section class="fn-lancamentos">
    <header class="fn-tab-topo">
      <h3>Lançamentos do mês</h3>
      <input class="fn-busca" type="search" placeholder="Buscar" aria-label="Buscar lançamento" />
      <select class="fn-filtro-tipo" aria-label="Filtrar por tipo">
        <option value="">Todos</option><option value="despesa">Despesas</option>
        <option value="receita">Receitas</option><option value="transferencia">Transferências</option>
      </select>
      <div class="fn-filtro">
        <button type="button" class="fn-filtro-conta" aria-haspopup="listbox" aria-expanded="false">Todas as contas</button>
        <ul class="fn-filtro-menu" hidden role="listbox"></ul>
      </div>
    </header>
    <div class="fn-tabela"></div>
  </section>
</div>`;
}

type ContaPainel = ContaFin & { saldo: number };

export function ligarAbaFinancas(raiz: HTMLElement, op: { pulsar: () => void }) {
  const $ = <T extends Element>(s: string) => raiz.querySelector<T>(s)!;

  let mes = mesDe(hojeSP());
  let painel: PainelFinancas | null = null;
  let lancs: Lancamento[] = [];
  let filtroConta = '';
  let busca = '';
  let tipoFiltro = '';
  let assinatura = '';
  let carregando = false;
  let denovo = false;
  let ocultar = false;
  let categorias: CategoriaFin[] = [];
  try { ocultar = localStorage.getItem('fin-ocultar') === '1'; } catch { /* segue mostrando */ }

  const erro = (t: string) => {
    const p = $<HTMLParagraphElement>('.fn-erro');
    p.textContent = t;
    p.hidden = !t;
  };
  const tentar = async (f: () => Promise<unknown>) => {
    try { erro(''); await f(); op.pulsar(); recarregar(); }
    catch (e) { erro(erroHumano(e)); }
  };
  const nomeConta = (id: string | null) => painel?.contas.find((c) => c.id === id)?.name ?? null;
  const todos = () => painel?.todos ?? lancs;

  function movimentoDepois(conta: ContaFin, data: string): number {
    let s = 0;
    for (const l of lancs) {
      if (l.occurred_on <= data) continue;
      const vale = l.paid || conta.kind === 'cartao';
      if (!vale) continue;
      if (l.kind === 'transferencia') {
        if (l.account_id === conta.id) s -= l.amount_cents;
        if (l.to_account_id === conta.id) s += l.amount_cents;
      } else if (l.account_id === conta.id) s += l.kind === 'receita' ? l.amount_cents : -l.amount_cents;
    }
    return s;
  }
  const saldoEm = (c: ContaPainel, data: string) => c.saldo - movimentoDepois(c, data);
  function somaNa(qual: 'saldo' | 'fatura', data: string): number {
    let t = 0;
    for (const c of painel?.contas ?? []) {
      if ((c.currency ?? 'BRL') !== 'BRL') continue;
      const s = saldoEm(c, data);
      if (qual === 'saldo' && c.kind !== 'cartao') t += s;
      if (qual === 'fatura' && c.kind === 'cartao') t += Math.max(0, -s);
    }
    return t;
  }
  function htmlDelta(atual: number, anterior: number, mesAnt: string, inverter: boolean): string {
    const c = comparativo(atual, anterior);
    const nome = mesCurto(mesAnt);
    if (c.delta_cents === 0) return `<small class="fn-delta fn-moeda">— vs ${esc(nome)}</small>`;
    const sobe = c.delta_cents > 0;
    const bom = inverter ? !sobe : sobe;
    const pct = c.pct === null ? '' : ` ${Math.abs(c.pct)}%`;
    return `<small class="fn-delta fn-moeda ${bom ? 'fn-sobe' : 'fn-desce'}">${sobe ? '▲' : '▼'}${pct} vs ${esc(nome)}</small>`;
  }

  function htmlBandeira(marca: string | null | undefined): string {
    const src = urlBandeira(marca);
    return src ? `<span class="fn-bandeira"><img alt="" src="${src}" /></span>` : '';
  }
  function rotuloCartao(c: ContaFin): string {
    const banco = BANCOS.find((b) => b.id === c.bank_id) ?? acharBanco(c.name);
    if (banco && (c.name === banco.nome || c.name === 'Cartão ' + banco.nome)) return 'Cartão ' + banco.nome;
    return c.name || 'Cartão';
  }
  function htmlBarra(pct: number | null): string {
    if (pct == null) return '';
    return `<span class="fn-uso"><i class="${classeUso(pct)}" style="width:${Math.min(pct, 100)}%"></i></span>`;
  }
  function htmlCartaoGrande(c: ContaPainel): string {
    const st = statusCartao(c, todos(), hojeSP());
    const uso = usoCartao(dividaCartao(c, todos()), limiteDe(c));
    const bandeira = urlBandeira(c.brand);
    const disp = uso ? `<span class="fn-disp">Disponível <span class="fn-moeda">${formatarCentavos(uso.disponivel_cents, 'BRL')}</span></span>` : '';
    return `<button type="button" class="fn-cc" data-conta="${c.id}" style="background:${gradienteDoCartao(corValida(c.color))}">
      <span class="fn-cc-topo">${logoConta(c, 28)}${CHIP}</span>
      <span class="fn-cc-nome">${esc(c.name)}</span>
      <span class="fn-cc-rot">fatura</span>
      <strong class="fn-moeda">${formatarCentavos(st.fatura_cents, 'BRL')}</strong>
      <span class="fn-cc-dias">fecha ${c.closing_day ?? '—'} · vence ${c.due_day ?? c.closing_day ?? '—'}</span>
      ${htmlBarra(st.uso_pct)}${disp}
      ${bandeira ? `<span class="fn-bandeira fn-cc-bandeira"><img alt="" src="${bandeira}" /></span>` : ''}
    </button>`;
  }
  function htmlLinhaCartao(c: ContaPainel, solto: boolean): string {
    const st = statusCartao(c, todos(), hojeSP());
    const banco = !c.bank_id ? acharBanco(c.name) : null;
    const salvar = banco ? `<button type="button" class="fn-salvar-banco" data-id="${c.id}">Salvar banco</button>` : '';
    const rotulo = rotuloCartao(c);
    return `<div class="fn-cartao-linha${solto ? ' fn-cartao-solto' : ''}">
      ${solto ? logoConta(c, 36) : ''}
      <button type="button" class="fn-cartao-corpo" data-conta="${c.id}">
        ${htmlBandeira(c.brand)}
        <span class="fn-cartao-txt"><strong>${esc(rotulo)}</strong><small class="fn-st fn-st-${st.situacao}">${esc(textoStatus(st))}</small>${htmlBarra(st.uso_pct)}</span>
        <strong class="fn-moeda">${formatarCentavos(st.fatura_cents, 'BRL')}</strong>
      </button>
      ${salvar}
    </div>`;
  }
  function htmlLista(grandes: boolean): string {
    const contas = (painel?.contas ?? []) as ContaPainel[];
    if (!contas.length) return '<button type="button" class="fn-vazio-acao" data-vazio="conta"><span class="fn-vazio-icone" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/></svg></span><span>Adicione sua primeira conta</span></button>';
    const usados = new Set<string>();
    const blocos: string[] = [];
    const linhaConta = (c: ContaPainel) => {
      const valor = saldoEm(c, dataDoMes(mes));
      return `<button type="button" class="fn-conta" data-conta="${c.id}">${logoConta(c, 36)}<span class="fn-conta-nome"><strong>${esc(c.name)}</strong><small>${c.kind === 'carteira' ? 'carteira' : 'conta'}</small></span><strong class="fn-moeda ${valor < 0 ? 'fn-desce' : ''}">${formatarCentavos(valor, c.currency ?? 'BRL')}</strong></button>`;
    };
    for (const conta of contas.filter((c) => c.kind === 'conta')) {
      const filhos = contas.filter((k) => k.kind === 'cartao' && (k.bank_id || acharBanco(k.name)?.id) === conta.bank_id && conta.bank_id);
      filhos.forEach((k) => usados.add(k.id));
      blocos.push(`<div class="fn-grupo-banco">${linhaConta(conta)}${filhos.length ? `<div class="fn-ninho">${filhos.map((k) => htmlLinhaCartao(k as ContaPainel, false)).join('')}</div>` : ''}</div>`);
    }
    for (const k of contas.filter((c) => c.kind === 'cartao' && !usados.has(c.id))) blocos.push(htmlLinhaCartao(k, true));
    for (const c of contas.filter((x) => x.kind === 'carteira')) blocos.push(linhaConta(c));
    const cartoes = contas.filter((c) => c.kind === 'cartao');
    return (grandes ? `<div class="fn-heroi">${cartoes.map(htmlCartaoGrande).join('')}</div>` : '') + blocos.join('');
  }

  function aplicarOlho() {
    $<HTMLElement>('.fn').classList.toggle('fn-oculto', ocultar);
    const b = $<HTMLButtonElement>('.fn-olho');
    b.setAttribute('aria-pressed', ocultar ? 'true' : 'false');
    b.title = ocultar ? 'Mostrar valores' : 'Esconder valores';
    b.setAttribute('aria-label', b.title);
    b.classList.toggle('fn-olho-off', ocultar);
  }
  function preencherFiltro() {
    const contas = painel?.contas ?? [];
    const btn = $<HTMLButtonElement>('.fn-filtro-conta');
    const menu = $<HTMLElement>('.fn-filtro-menu');
    const atual = contas.find((c) => c.id === filtroConta);
    btn.innerHTML = atual ? `${logoConta(atual, 18)}<span>${esc(atual.name)}</span>` : '<span>Todas as contas</span>';
    const liFiltro = (c: ContaFin) => `<li class="mf-opcao" role="option" data-id="${c.id}">${logoConta(c, 22)}<span>${esc(c.name)}</span></li>`;
    const normais = contas.filter((c) => c.kind !== 'cartao');
    const cartoes = contas.filter((c) => c.kind === 'cartao');
    menu.innerHTML = `<li class="mf-opcao" role="option" data-id=""><span>Todas as contas</span></li>`
      + (normais.length ? '<li class="mf-grupo">Contas</li>' + normais.map(liFiltro).join('') : '')
      + (cartoes.length ? '<li class="mf-grupo">Cartões de crédito</li>' + cartoes.map(liFiltro).join('') : '');
    aplicarLogos(menu);
    aplicarLogos(btn);
  }
  function desenharTabela() {
    const box = $<HTMLElement>('.fn-tabela');
    const doMes = lancs.filter((l) => mesDe(l.occurred_on) === mes);
    if (!doMes.length) {
      const nome = new Date(`${mes}-15T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' });
      box.innerHTML = `<button type="button" class="fn-vazio-acao" data-vazio="lancar"><span class="fn-vazio-icone" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 5v14M5 12h14"/></svg></span><span>Nada lançado em ${esc(nome)}. Lance o primeiro.</span></button>`;
      return;
    }
    const q = busca.trim().toLocaleLowerCase('pt-BR');
    const cores = new Map(porCategoria(lancs, mes).map((c, i) => [c.categoria, (i % 7) + 1]));
    const filtrados = doMes.filter((l) => {
      if (tipoFiltro && l.kind !== tipoFiltro) return false;
      if (filtroConta && l.account_id !== filtroConta && l.to_account_id !== filtroConta) return false;
      if (!q) return true;
      const onde = `${nomeConta(l.account_id) ?? ''} ${nomeConta(l.to_account_id) ?? ''}`;
      const texto = `${l.description} ${l.category ?? ''} ${onde}`.toLocaleLowerCase('pt-BR');
      if (texto.includes(q)) return true;
      const mostrado = formatarCentavos(l.amount_cents, l.currency ?? 'BRL').toLocaleLowerCase('pt-BR');
      const reaisTxt = (l.amount_cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return mostrado.includes(q) || reaisTxt.includes(q);
    });
    if (!filtrados.length) { box.innerHTML = '<p class="fn-vazio">Nada com esse filtro.</p>'; return; }
    const porDia = new Map<string, Lancamento[]>();
    for (const l of filtrados) (porDia.get(l.occurred_on) ?? porDia.set(l.occurred_on, []).get(l.occurred_on)!).push(l);
    const dias = [...porDia.keys()].sort((a, b) => b.localeCompare(a));
    box.innerHTML = dias.map((dia) => {
      const itens = porDia.get(dia) ?? [];
      let liquido = 0;
      for (const l of itens) {
        if ((l.currency ?? 'BRL') !== 'BRL') continue;
        if (l.kind === 'receita') liquido += l.amount_cents;
        else if (l.kind === 'despesa') liquido -= l.amount_cents;
      }
      const linhas = itens.map((l) => {
        const cat = l.category?.trim() || (l.kind === 'receita' ? 'Receita' : l.kind === 'transferencia' ? 'Transf.' : 'Outros');
        const conta = painel?.contas.find((c) => c.id === l.account_id);
        const onde = l.kind === 'transferencia' ? `${nomeConta(l.account_id) ?? '?'} → ${nomeConta(l.to_account_id) ?? '?'}` : (nomeConta(l.account_id) ?? 'Sem conta');
        const parcela = l.installment_total ? ` <small>${l.installment_no}/${l.installment_total}</small>` : '';
        const sinal = l.kind === 'receita' ? '+' : l.kind === 'despesa' ? '−' : '';
        const aberto = !l.paid && l.kind !== 'transferencia';
        const agendado = aberto && conta?.kind !== 'cartao' && l.occurred_on > hojeSP();
        return `<div class="fn-linha fn-${l.kind}${aberto ? ' fn-aberto' : ''}" data-id="${l.id}">
          <span class="fn-icone fn-c${cores.get(l.category?.trim() || 'Outros') ?? 7}" aria-hidden="true">${esc(cat.charAt(0).toLocaleUpperCase('pt-BR') || '?')}</span>
          <div class="fn-desc"><strong>${esc(l.description)}${parcela}${agendado ? ' <small>agendado</small>' : ''}</strong><span class="fn-onde">${conta ? logoConta(conta, 16) : ''}${esc(onde)}</span></div>
          <span class="fn-valor fn-moeda">${sinal}${formatarCentavos(l.amount_cents, l.currency ?? 'BRL')}</span>
          <button type="button" class="fn-check" title="${aberto ? 'Marcar como pago' : 'Voltar para a pagar'}" ${l.kind === 'transferencia' ? 'disabled' : ''}>${aberto ? '' : '✓'}</button>
          <button type="button" class="fn-x" title="Apagar">×</button>
        </div>`;
      }).join('');
      return `<div class="fn-grupo"><div class="fn-dia"><span>${esc(rotuloDia(dia))}</span><strong class="fn-moeda ${liquido < 0 ? 'fn-desce' : 'fn-sobe'}">${moeda(liquido)}</strong></div>${linhas}</div>`;
    }).join('');
    aplicarLogos(box);
  }

  function desenharPainel() {
    const p = painel;
    $<HTMLElement>('.fn-mes-nome').textContent = mesTitulo(mes);
    if (!p) return;
    const lancsReal = lancs.filter((l) => (l.currency ?? 'BRL') === 'BRL');
    const serie = serieMeses(lancsReal, mes, 6);
    const atual = serie[serie.length - 1];
    const anterior = serie[serie.length - 2];
    const mesAnt = anterior?.mes ?? mesDe(somarMeses(`${mes}-01`, -1));
    const ref = dataDoMes(mes);
    const refAnt = dataDoMes(mesAnt);
    const saldo = somaNa('saldo', ref);
    const saldoAnt = somaNa('saldo', refAnt);
    const faturas = p.contas.reduce((s, c) => c.kind === 'cartao' && (c.currency ?? 'BRL') === 'BRL' ? s + dividaCartao(c, p.todos ?? []) : s, 0);
    const faturasAnt = somaNa('fatura', refAnt);
    const linhasFora = (qual: 'saldo' | 'divida') => {
      const mapa = new Map<string, number>();
      for (const c of p.contas) {
        const codigo = c.currency ?? 'BRL';
        if (codigo === 'BRL') continue;
        const v = qual === 'divida' ? (c.kind === 'cartao' ? dividaCartao(c, p.todos ?? []) : 0) : (c.kind !== 'cartao' ? saldoEm(c, ref) : 0);
        if (!v) continue;
        mapa.set(codigo, (mapa.get(codigo) ?? 0) + v);
      }
      return [...mapa.entries()].map(([codigo, v]) => `<small class="fn-outras fn-moeda">${formatarCentavos(v, codigo)} em ${nomeMoeda(codigo)}</small>`).join('');
    };
    const pontos = (qual: 'saldo' | 'fatura' | 'receitas' | 'despesas') => serie.map((s) => qual === 'receitas' ? s.receitas : qual === 'despesas' ? s.despesas : somaNa(qual, dataDoMes(s.mes)));
    const num = (cls: string, titulo: string, valor: number, extra: string, delta: string, linha: number[]) =>
      `<div class="fn-num ${cls}"><span>${titulo}</span><strong class="fn-moeda">${formatarCentavos(valor, 'BRL')}</strong>${extra}${delta}${sparkline(linha)}</div>`;
    $<HTMLElement>('.fn-nums').innerHTML = [
      num('fn-num-saldo', 'Saldo total', saldo, linhasFora('saldo'), htmlDelta(saldo, saldoAnt, mesAnt, false), pontos('saldo')),
      num('fn-num-rec', 'Receitas do mês', atual?.receitas ?? 0, '', htmlDelta(atual?.receitas ?? 0, anterior?.receitas ?? 0, mesAnt, false), pontos('receitas')),
      num('fn-num-desp', 'Despesas do mês', atual?.despesas ?? 0, '', htmlDelta(atual?.despesas ?? 0, anterior?.despesas ?? 0, mesAnt, true), pontos('despesas')),
      num('fn-num-fat', 'Faturas abertas', faturas, linhasFora('divida'), htmlDelta(faturas, faturasAnt, mesAnt, false), pontos('fatura')),
    ].join('');
    const fatias = porCategoria(lancsReal, mes);
    const total = fatias.reduce((s, f) => s + f.cents, 0);
    $<HTMLElement>('.fn-frase').textContent = fraseDoMes(atual?.despesas ?? 0, anterior?.despesas ?? 0, mes, fatias[0]?.categoria ?? null);
    const legenda = fatias.map((f, i) => {
      const cat = categorias.find((c) => c.kind === 'despesa' && c.name === f.categoria);
      const teto = cat?.monthly_budget_cents ?? 0;
      const barra = teto > 0 ? barraOrcamento(f.cents, teto) : '';
      const btn = cat?.id ? `<button type="button" class="fn-orc-btn" data-orc="${cat.id}" data-nome="${esc(f.categoria)}" data-teto="${teto}">orçamento</button>` : '';
      return `<li data-fatia="${i}"><span class="fn-leg-nome"><i class="fn-ponto fn-c${(i % 7) + 1}"></i><span>${esc(f.categoria)}</span><b class="fn-moeda">${moeda(f.cents)} · ${f.pct}%</b></span>${barra}${btn}</li>`;
    }).join('');
    $<HTMLElement>('.fn-graf-rosca').innerHTML = `<div class="fn-rosca">${rosca(fatias.map((f) => ({ valor: f.cents })), total)}
      ${fatias.length ? `<ul class="fn-legenda">${legenda}</ul>` : '<p class="fn-vazio">Sem despesas no mês.</p>'}</div>`;
    $<HTMLElement>('.fn-graf-barras').innerHTML = barras(serie, mes);
    const hoje = hojeSP();
    $<HTMLElement>('.fn-ccs').innerHTML = htmlLista(false);
    aplicarLogos($<HTMLElement>('.fn-ccs'));
    const itens = proximosVencimentos(p.fixas, p.contas, todos(), hoje);
    $<HTMLUListElement>('.fn-vencer').innerHTML = itens.length ? itens.map((v) => {
      const fixa = v.tipo === 'fixa' ? p.fixas.find((f) => f.id === v.id) : null;
      const prog = fixa ? progressoFixa(fixa, hoje) : null;
      return `<li data-tipo="${v.tipo}" data-id="${v.id}" data-ids="${v.ids.join(',')}" class="${v.atrasada ? 'fn-atrasada' : ''}">
        <span>${esc(v.descricao)}${prog ? ` ${prog.atual}/${prog.total}` : ''} <small>${esc(rotuloVencer(v.vence, hoje))}${v.tipo === 'fixa' ? ' · fixa' : ''}</small></span>
        <strong class="fn-moeda">${v.kind === 'receita' ? '+' : '−'}${moeda(v.valor)}</strong>
        <button type="button" class="fn-pagar">✓ pago</button>
        ${v.tipo === 'fixa' ? '<button type="button" class="fn-x" title="Apagar conta fixa">×</button>' : ''}</li>`;
    }).join('') : '<li><button type="button" class="fn-vazio-acao" data-vazio="fixa">Nada a vencer. Crie uma conta fixa.</button></li>';
    const parcelas = parcelasAtivas(lancs, hoje);
    $<HTMLUListElement>('.fn-parcelas').innerHTML = parcelas.length ? parcelas.map((item) => {
      const pct = item.total_parcelas > 0 ? Math.round((item.parcela_atual / item.total_parcelas) * 100) : 0;
      return `<li><div class="fn-parc-topo"><strong>${esc(item.descricao)}</strong><span>${item.parcela_atual}/${item.total_parcelas}</span></div>
        <div class="fn-parc-val"><span class="fn-moeda">${moeda(item.valor_parcela_cents)}</span><span class="fn-moeda">falta ${moeda(item.restante_cents)}</span></div>
        <span class="fn-prog"><i style="width:${pct}%"></i></span></li>`;
    }).join('') : '<li><button type="button" class="fn-vazio-acao" data-vazio="lancar">Nenhuma compra parcelada. Lance no cartão.</button></li>';
    $<HTMLUListElement>('.fn-fixas').innerHTML = p.fixas.filter((f) => f.active && progressoFixa(f, hoje)).map((f) => {
      const prog = progressoFixa(f, hoje)!;
      const mm = Number(prog.termina.slice(5, 7));
      return `<li><span>${esc(f.description)} · ${prog.atual}/${prog.total} · termina em ${MES_CURTO[mm - 1] ?? prog.termina} ${prog.termina.slice(0, 4)}</span><span class="fn-prog"><i style="width:${Math.min(100, Math.round((prog.atual / Math.max(prog.total, 1)) * 100))}%"></i></span></li>`;
    }).join('');
    preencherFiltro();
  }

  function aplicar() {
    const sig = painel
      ? `${mes}|${filtroConta}|${painel.contas.map((c) => `${c.id}:${c.saldo}:${c.name}:${c.bank_id ?? ''}:${c.color ?? ''}:${c.brand ?? ''}`).join(',')}|${lancs.map((l) => l.id + l.paid + l.amount_cents).join(',')}|${painel.fixas.map((f) => f.id + f.active).join(',')}|${(painel.todos ?? []).length}`
      : '';
    if (sig && sig === assinatura) return;
    assinatura = sig;
    desenharPainel();
    desenharTabela();
  }
  let espera: ReturnType<typeof setTimeout> | undefined;
  function recarregar() { if (espera) clearTimeout(espera); espera = setTimeout(() => { void carregar(); }, 300); }
  async function carregar() {
    if (carregando) { denovo = true; return; }
    carregando = true;
    try {
      const [p, ls, cats] = await Promise.all([
        jarvis.financas.painel(mes),
        jarvis.financas.lancamentos(somarMeses(`${mes}-01`, -5), somarMeses(`${mes}-01`, 72, 31)),
        jarvis.financas.garantirCategoriasPadrao().catch(() => categorias),
      ]);
      painel = p; lancs = ls; categorias = cats; erro(''); aplicar();
    } catch (e) {
      erro(`Sem conexão com o servidor agora (${e instanceof Error ? e.message : e}).`);
    } finally {
      carregando = false;
      if (denovo) { denovo = false; void carregar(); }
    }
  }

  function destacar(nome: string, q: string): string {
    if (!q) return esc(nome);
    const i = nome.toLocaleLowerCase('pt-BR').indexOf(q.toLocaleLowerCase('pt-BR'));
    if (i < 0) return esc(nome);
    return esc(nome.slice(0, i)) + '<mark class="mf-marca">' + esc(nome.slice(i, i + q.length)) + '</mark>' + esc(nome.slice(i + q.length));
  }

  function campoBanco(inicial: Banco | null) {
    const wrap = document.createElement('div');
    wrap.className = 'fn-banco';
    const logo = document.createElement('span');
    logo.className = 'fn-banco-logo';
    const input = document.createElement('input');
    input.placeholder = 'Banco';
    input.autocomplete = 'off';
    input.value = inicial?.nome ?? '';
    const lista = document.createElement('ul');
    lista.className = 'mf-menu';
    lista.hidden = true;
    let indice = 0;
    let fechar = () => {};
    const pintar = () => {
      const b = acharBanco(input.value);
      logo.innerHTML = b ? logoBanco(b.id, b.nome, 28) : '';
      aplicarLogos(logo);
    };
    const itens = () => Array.from(lista.querySelectorAll<HTMLElement>('[data-id]'));
    const marcar = () => itens().forEach((li, i) => li.classList.toggle('mf-ativa', i === indice));
    const filtrar = () => {
      const q = input.value.trim();
      const achados = BANCOS.filter((b) => !q || [b.nome, b.id, ...b.apelidos].some((n) => n.toLocaleLowerCase('pt-BR').includes(q.toLocaleLowerCase('pt-BR')))).slice(0, 8);
      lista.innerHTML = achados.map((b) => `<li class="mf-opcao" role="option" data-id="${b.id}">${logoBanco(b.id, b.nome, 28)}<span>${destacar(b.nome, q)}</span></li>`).join('');
      aplicarLogos(lista);
      indice = 0;
      marcar();
      if (!achados.length) { fechar(); return; }
      if (lista.hidden) fechar = abrirMenu(input, lista);
    };
    const escolher = (b: Banco) => {
      input.value = b.nome;
      fechar();
      pintar();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    input.addEventListener('input', () => { pintar(); filtrar(); });
    input.addEventListener('focus', filtrar);
    input.addEventListener('keydown', (e) => {
      if (!itens().length) return;
      if (lista.hidden && e.key !== 'ArrowDown') return;
      if (lista.hidden) filtrar();
      const r = teclaDoMenu(e, indice, itens().length);
      if (typeof r === 'number') { indice = r; marcar(); itens()[indice]?.scrollIntoView({ block: 'nearest' }); }
      else if (r === 'escolher') {
        const b = BANCOS.find((x) => x.id === itens()[indice]?.dataset.id);
        if (b) escolher(b);
      } else if (r === 'fechar') fechar();
    });
    lista.addEventListener('click', (e) => {
      const b = BANCOS.find((x) => x.id === (e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id);
      if (b) escolher(b);
    });
    wrap.append(logo, input);
    pintar();
    return { el: wrap, banco: () => acharBanco(input.value) };
  }


  function abrirFormaConta(editando: ContaFin | null) {
    let tipo: ContaFin['kind'] = editando?.kind ?? 'conta';
    const form = document.createElement('form');
    form.className = 'fn-form-conta';
    form.autocomplete = 'off';
    const tipos = document.createElement('div');
    tipos.className = 'fn-pills';
    const bancoInicial = editando && editando.kind !== 'carteira' ? (BANCOS.find((b) => b.id === editando.bank_id) ?? acharBanco(editando.name)) : null;
    const busca = campoBanco(bancoInicial);
    const nome = document.createElement('input');
    nome.maxLength = 80; nome.placeholder = 'Nome';
    nome.value = editando?.kind === 'carteira' ? editando.name : '';
    const apelido = document.createElement('input');
    apelido.maxLength = 40; apelido.placeholder = 'Apelido (opcional, ex.: Black)';
    if (editando?.kind === 'cartao' && bancoInicial) { const gerado = 'Cartão ' + bancoInicial.nome; if (editando.name !== bancoInicial.nome && editando.name !== gerado) apelido.value = editando.name; }
    const saldo = campoDinheiro('saldo', editando && editando.kind !== 'cartao' ? Math.max(0, editando.opening_balance_cents) : 0, editando?.currency ?? 'BRL');
    const limite = campoDinheiro('limite', editando?.credit_limit_cents ?? 0, 'BRL', { travada: true });
    const faturaIni = editando?.kind === 'cartao' ? Math.max(0, -(editando.opening_balance_cents || 0)) : 0;
    const fatura = campoDinheiro('fatura', faturaIni, 'BRL', { travada: true });
    const bandeira = document.createElement('select');
    bandeira.innerHTML = '<option value="">Escolha a bandeira</option>' + BANDEIRAS_NOME.map((b) => `<option value="${b.id}">${b.nome}</option>`).join('');
    bandeira.value = editando?.brand ?? '';
    const fecha = campoDia('Fecha', editando?.closing_day ?? null);
    const vence = campoDia('Vence', editando?.due_day ?? null);
    const dias = document.createElement('div');
    dias.className = 'fn-dias';
    dias.append(fecha, vence);
    let cor = (editando?.color && CORES_CARTAO.some((c) => c.hex === editando.color!.toLowerCase())) ? editando.color!.toLowerCase() : '#1d4ed8';
    const paleta = document.createElement('div');
    paleta.className = 'fn-paleta';
    const aviso = document.createElement('p');
    aviso.className = 'fn-campo-erro'; aviso.hidden = true;
    const salvar = document.createElement('button');
    salvar.className = 'fn-salvar'; salvar.textContent = 'Salvar';
    const apagar = document.createElement('button');
    apagar.type = 'button'; apagar.className = 'fn-apagar'; apagar.hidden = !editando;
    apagar.textContent = tipo === 'cartao' ? 'Apagar cartão' : tipo === 'carteira' ? 'Apagar carteira' : 'Apagar conta';
    const bloco = (rotulo: string, el: HTMLElement, qual: string) => {
      const box = document.createElement('label');
      box.className = 'fn-bloco-tipo'; box.dataset.qual = qual;
      if (rotulo) { const s = document.createElement('span'); s.className = 'fn-rotulo'; s.textContent = rotulo; box.append(s); }
      box.append(el);
      return box;
    };
    const blocos = [
      bloco('Banco', busca.el, 'banco'), bloco('Nome', nome, 'nome'), bloco('Apelido', apelido, 'apelido'),
      bloco('Saldo atual', saldo, 'saldo'), bloco('Bandeira', bandeira, 'bandeira'), bloco('Limite', limite, 'limite'),
      bloco('Fatura em aberto hoje', fatura, 'fatura'), bloco('', dias, 'dias'), bloco('Cor', paleta, 'cor'),
    ];
    for (const [id, rotulo] of [['conta', 'Conta'], ['cartao', 'Cartão'], ['carteira', 'Carteira']] as const) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = rotulo; b.dataset.kind = id;
      if (editando && id !== tipo) b.disabled = true;
      b.addEventListener('click', () => { tipo = id; revisar(); });
      tipos.append(b);
    }
    for (const amostra of CORES_CARTAO) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'fn-amostra'; b.title = amostra.nome;
      b.style.background = gradienteDoCartao(amostra.hex);
      b.addEventListener('click', () => { cor = amostra.hex; revisar(); });
      paleta.append(b);
    }
    form.append(tipos, ...blocos, aviso, salvar, apagar);
    const diaOk = (el: { valor: () => number | null }) => { const n = el.valor(); return n != null && n >= 1 && n <= 31; };
    const revisar = () => {
      const mostra = new Set(tipo === 'conta' ? ['banco', 'saldo'] : tipo === 'carteira' ? ['nome', 'saldo'] : ['banco', 'apelido', 'bandeira', 'limite', 'fatura', 'dias', 'cor']);
      for (const box of blocos) box.hidden = !mostra.has(box.dataset.qual ?? '');
      tipos.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', (b as HTMLButtonElement).dataset.kind === tipo ? 'true' : 'false'));
      paleta.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', (b as HTMLButtonElement).title && CORES_CARTAO.find((c) => c.nome === (b as HTMLButtonElement).title)?.hex === cor ? 'true' : 'false'));
      const textoBanco = busca.el.querySelector('input')?.value.trim() ?? '';
      let msg = '';
      if (tipo !== 'carteira' && textoBanco && !busca.banco()) msg = ERRO_BANCO;
      if (!msg && tipo === 'cartao' && bandeira.dataset.tocou === '1' && !bandeira.value) msg = 'Escolha a bandeira.';
      if (!msg && tipo === 'cartao' && (fecha.valor() || vence.valor()) && (!diaOk(fecha) || !diaOk(vence))) msg = 'Dia entre 1 e 31.';
      aviso.textContent = msg; aviso.hidden = !msg;
      const qualErro = !msg ? '' : (tipo !== 'carteira' && textoBanco && !busca.banco()) ? 'banco' : msg.startsWith('Escolha') ? 'bandeira' : 'dias';
      const alvo = blocos.find((b) => b.dataset.qual === qualErro);
      if (alvo) alvo.append(aviso);
      else form.insertBefore(aviso, salvar);
      salvar.disabled = tipo === 'carteira' ? !nome.value.trim() : tipo === 'conta' ? !busca.banco() : !(busca.banco() && bandeira.value && diaOk(fecha) && diaOk(vence));
    };
    bandeira.addEventListener('change', () => { bandeira.dataset.tocou = '1'; revisar(); });
    form.addEventListener('input', revisar);
    revisar();
    const foto = () => JSON.stringify({ tipo, banco: busca.banco()?.id ?? '', nome: nome.value, apelido: apelido.value, saldo: lerCampo(saldo).cents, moeda: lerCampo(saldo).moeda, limite: lerCampo(limite).cents, fatura: lerCampo(fatura).cents, bandeira: bandeira.value, fecha: fecha.valor(), vence: vence.valor(), cor });
    const inicial = foto();
    const modal = abrirModal({
      titulo: editando ? 'Editar' : 'Conta ou cartão',
      corpo: form,
      sujo: () => foto() !== inicial,
    });
    apagar.addEventListener('click', () => {
      if (!editando) return;
      const rotulo = editando.kind === 'cartao' ? 'o cartão' : editando.kind === 'carteira' ? 'a carteira' : 'a conta';
      if (!confirm(`Apagar ${rotulo} "${editando.name}"? Os lançamentos continuam.`)) return;
      void tentar(async () => { await jarvis.financas.apagarConta(editando.id); modal.fechar(); fecharModais(); });
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (salvar.disabled) return;
      const banco = busca.banco();
      const nomeFinal = tipo === 'carteira' ? nome.value.trim() : tipo === 'cartao' ? (apelido.value.trim() || ('Cartão ' + banco!.nome)) : banco!.nome;
      const textoBtn = salvar.textContent ?? 'Salvar';
      salvar.disabled = true;
      salvar.textContent = 'Salvando…';
      void (async () => {
        try {
          await jarvis.financas.salvarConta({
            id: editando?.id, name: nomeFinal, kind: tipo,
            opening_balance_cents: tipo === 'cartao' ? -lerCampo(fatura).cents : lerCampo(saldo).cents,
            closing_day: tipo === 'cartao' ? fecha.valor() : null,
            due_day: tipo === 'cartao' ? vence.valor() : null,
            credit_limit_cents: tipo === 'cartao' && lerCampo(limite).cents > 0 ? lerCampo(limite).cents : null,
            color: tipo === 'cartao' ? cor : null,
            currency: tipo === 'cartao' ? 'BRL' : lerCampo(saldo).moeda,
            brand: tipo === 'cartao' ? bandeira.value : null,
            bank_id: tipo === 'carteira' ? null : banco!.id,
          });
          modal.fechar();
          fecharModais();
          mostrarToast('Conta salva');
          op.pulsar();
          recarregar();
        } catch (err) {
          aviso.textContent = erroHumano(err);
          aviso.hidden = false;
          salvar.disabled = false;
          salvar.textContent = textoBtn;
        }
      })();
    });
  }

  function abrirLancamento() {
    const form = document.createElement('form');
    form.className = 'fn-novo'; form.autocomplete = 'off';
    let kind: 'despesa' | 'receita' = 'despesa';
    const pills = document.createElement('div'); pills.className = 'fn-pills';
    const mk = (k: 'despesa' | 'receita', rotulo: string) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = rotulo; b.dataset.kind = k;
      b.addEventListener('click', () => { kind = k; revisar(); });
      return b;
    };
    pills.append(mk('despesa', 'Despesa'), mk('receita', 'Receita'));
    const valor = campoDinheiro('valor', 0, 'BRL', { grande: true });
    const descricao = document.createElement('input');
    descricao.placeholder = 'Descrição'; descricao.maxLength = 200; descricao.required = true;
    const catWrap = document.createElement('div'); catWrap.className = 'fn-cat';
    const catInput = document.createElement('input');
    catInput.placeholder = 'Categoria'; catInput.maxLength = 30; catInput.autocomplete = 'off';
    const catLista = document.createElement('ul'); catLista.className = 'fn-cat-lista'; catLista.hidden = true;
    const catErro = document.createElement('p'); catErro.className = 'fn-campo-erro'; catErro.hidden = true;
    catWrap.append(catInput, catLista, catErro);
    let contaId = '';
    const contaBtn = document.createElement('button'); contaBtn.type = 'button'; contaBtn.className = 'fn-conta-btn';
    const contaMenu = document.createElement('ul'); contaMenu.className = 'fn-conta-menu'; contaMenu.hidden = true;
    const contaBox = document.createElement('div'); contaBox.className = 'fn-conta-escolha'; contaBox.append(contaBtn, contaMenu);
    const dataCampo = campoData('Data', hojeSP());
    let nParcelas = 1;
    let sincParc = false;
    const parcBtn = document.createElement('button');
    parcBtn.type = 'button';
    parcBtn.className = 'fn-data-btn';
    const parcMenu = document.createElement('ul');
    parcMenu.className = 'mf-menu';
    parcMenu.hidden = true;
    const cada = campoDinheiro('parcela', 0, 'BRL', { travada: true });
    cada.hidden = true;
    const rotuloParc = () => {
      const total = lerCampo(valor).cents;
      const moedaParc = lerCampo(valor).moeda;
      parcBtn.textContent = nParcelas <= 1 ? '1x · à vista' : nParcelas + 'x de ' + formatarCentavos(cadaParcela(total, nParcelas), moedaParc);
    };
    const desenharParcelas = () => {
      const total = lerCampo(valor).cents;
      const moedaParc = lerCampo(valor).moeda;
      const itens: string[] = [];
      for (let n = 1; n <= 48; n++) {
        const txt = n === 1 ? '1x · à vista' : n + 'x de ' + formatarCentavos(cadaParcela(total, n), moedaParc);
        itens.push('<li class="mf-opcao' + (n === nParcelas ? ' mf-ativa' : '') + '" role="option" data-n="' + n + '">' + txt + '</li>');
      }
      parcMenu.innerHTML = itens.join('');
    };
    let fecharParc = () => {};
    parcBtn.addEventListener('click', () => {
      if (!parcMenu.hidden) { fecharParc(); return; }
      desenharParcelas();
      fecharParc = abrirMenu(parcBtn, parcMenu);
    });
    parcMenu.addEventListener('click', (e) => {
      const n = Number((e.target as HTMLElement).closest<HTMLElement>('[data-n]')?.dataset.n);
      if (!n) return;
      nParcelas = n;
      sincParc = true;
      if (n >= 2) definirCents(cada, cadaParcela(lerCampo(valor).cents, n));
      sincParc = false;
      rotuloParc();
      fecharParc();
      revisar();
    });
    cada.addEventListener('input', () => {
      if (sincParc || nParcelas < 2) return;
      sincParc = true;
      definirCents(valor, totalDasParcelas(lerCampo(cada).cents, nParcelas));
      sincParc = false;
      rotuloParc();
    });
    const botao = document.createElement('button'); botao.className = 'fn-adicionar';
    const avisoLanc = document.createElement('p'); avisoLanc.className = 'fn-campo-erro'; avisoLanc.hidden = true;
    form.append(pills, valor, descricao, catWrap, contaBox, dataCampo, parcBtn, cada, avisoLanc, botao);
    const contaEscolhida = () => painel?.contas.find((c) => c.id === contaId) ?? null;
    const pintarConta = () => {
      const c = contaEscolhida();
      contaBtn.innerHTML = c ? `${logoConta(c, 22)}<span>${esc(c.name)}</span>` : '<span>Sem conta</span>';
      aplicarLogos(contaBtn);
      const todas = painel?.contas ?? [];
      const normais = todas.filter((c2) => c2.kind !== 'cartao');
      const cartoes = todas.filter((c2) => c2.kind === 'cartao');
      const li = (c2: ContaFin) => `<li class="mf-opcao" role="option" data-id="${c2.id}">${logoConta(c2, 22)}<span>${esc(c2.name)}</span></li>`;
      contaMenu.innerHTML = '<li class="mf-opcao" role="option" data-id=""><span>Sem conta</span></li>'
        + (normais.length ? '<li class="mf-grupo">Contas</li>' + normais.map(li).join('') : '')
        + (cartoes.length ? '<li class="mf-grupo">Cartões de crédito</li>' + cartoes.map(li).join('') : '');
      aplicarLogos(contaMenu);
    };
    let fecharConta = () => {};
    contaBtn.addEventListener('click', () => {
      if (!contaMenu.hidden) { fecharConta(); return; }
      pintarConta();
      fecharConta = abrirMenu(contaBtn, contaMenu);
    });
    contaMenu.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      if (!li || li.classList.contains('mf-grupo')) return;
      contaId = li.dataset.id ?? '';
      fecharConta();
      pintarConta();
      revisar();
    });
    pintarConta();
    const doTipo = () => categorias.filter((c) => c.kind === kind && c.name);
    let fecharCat = () => {};
    const pintarCats = () => {
      const q = catInput.value.trim().toLocaleLowerCase('pt-BR');
      const lista = doTipo().filter((c) => !q || c.name.toLocaleLowerCase('pt-BR').includes(q));
      const normal = normalizarCategoria(catInput.value);
      const ja = !!normal && doTipo().some((c) => c.name.toLocaleLowerCase('pt-BR') === normal.toLocaleLowerCase('pt-BR'));
      const criar = catInput.value.trim() && !ja ? `<li class="mf-opcao" data-criar="1">+ Criar "${esc(catInput.value.trim())}"</li>` : '';
      const miolo = lista.map((c) => `<li class="mf-opcao" data-nome="${esc(c.name)}"><i class="fn-ponto" style="background:${esc(c.color || '#7fd8ff')}"></i><span>${esc(c.name)}</span></li>`).join('') + criar;
      catLista.innerHTML = miolo;
      if (!miolo) { fecharCat(); return; }
      if (catLista.hidden) fecharCat = abrirMenu(catInput, catLista);
    };
    const aceitar = async (bruto: string) => {
      const nomeCat = normalizarCategoria(bruto);
      if (!nomeCat) { catErro.textContent = 'Use só letras, espaço e hífen (2 a 30).'; catErro.hidden = false; return; }
      const checagem = await jarvis.financas.verificarCategoria(nomeCat);
      if (!checagem.correta) {
        const sug = normalizarCategoria(checagem.sugestao) || checagem.sugestao;
        catErro.replaceChildren();
        catErro.append(`"${bruto.trim()}" não parece certo.`);
        if (sug) {
          catErro.append(` Você quis dizer "${sug}"? `);
          const usar = document.createElement('button');
          usar.type = 'button'; usar.className = 'fn-usar'; usar.textContent = `Usar "${sug}"`;
          usar.addEventListener('click', () => { void aceitar(sug); });
          catErro.append(usar);
        }
        catErro.hidden = false;
        return;
      }
      const final = normalizarCategoria(checagem.sugestao) || nomeCat;
      const cor = ['#7fd8ff', '#5cf2d6', '#b58cff', '#ffc56b', '#ff6b81', '#8eb4ff', '#d4e4f5'][categorias.length % 7]!;
      try {
        await jarvis.financas.criarCategoria(final, kind, cor);
        categorias = await jarvis.financas.garantirCategoriasPadrao();
      } catch {
        if (!categorias.some((c) => c.kind === kind && c.name === final)) categorias.push({ id: '', name: final, kind, color: cor });
      }
      catInput.value = final; catErro.hidden = true; catLista.hidden = true; revisar();
    };
    catInput.addEventListener('input', () => { catErro.hidden = true; pintarCats(); revisar(); });
    catInput.addEventListener('focus', pintarCats);
    catLista.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>('li');
      if (!li) return;
      if (li.dataset.criar) { void aceitar(catInput.value); return; }
      if (li.dataset.nome) { catInput.value = li.dataset.nome; fecharCat(); revisar(); }
    });
    const revisar = () => {
      const conta = contaEscolhida();
      pills.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', (b as HTMLButtonElement).dataset.kind === kind ? 'true' : 'false'));
      const mostraParc = kind === 'despesa' && conta?.kind === 'cartao';
      parcBtn.hidden = !mostraParc;
      if (!mostraParc) nParcelas = 1;
      cada.hidden = !(mostraParc && nParcelas >= 2);
      rotuloParc();
      botao.textContent = kind === 'receita' ? 'Lançar receita' : 'Lançar despesa';
      const cat = catInput.value.trim();
      const catOk = !cat || doTipo().some((c) => c.name.toLocaleLowerCase('pt-BR') === cat.toLocaleLowerCase('pt-BR'));
      botao.disabled = lerCampo(valor).cents <= 0 || !descricao.value.trim() || !catOk;
    };
    valor.addEventListener('input', () => {
      if (sincParc) return;
      if (nParcelas >= 2) {
        sincParc = true;
        definirCents(cada, cadaParcela(lerCampo(valor).cents, nParcelas));
        sincParc = false;
      }
      rotuloParc();
      revisar();
    });
    descricao.addEventListener('input', revisar);
    dataCampo.addEventListener('change', revisar);
    revisar();
    const foto = () => `${kind}|${lerCampo(valor).cents}|${descricao.value}|${catInput.value}|${contaId}|${dataCampo.valor()}|${nParcelas}`;
    const inicial = foto();
    const modal = abrirModal({ titulo: 'Lançar', corpo: form, sujo: () => foto() !== inicial });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (botao.disabled) return;
      const conta = contaEscolhida();
      const lido = lerCampo(valor);
      const quando = dataCampo.valor() || hojeSP();
      const textoBtn = botao.textContent;
      botao.disabled = true;
      botao.textContent = 'Salvando…';
      void (async () => {
        try {
          await jarvis.financas.registrar({
            kind, amount_cents: lido.cents, currency: lido.moeda, description: descricao.value.trim(),
            category: catInput.value.trim() || null, account_id: contaId || null, occurred_on: quando,
            paid: conta?.kind !== 'cartao',
            parcelas: conta?.kind === 'cartao' ? nParcelas : 1,
          });
          if (mesDe(quando) !== mes) mes = mesDe(quando);
          modal.fechar();
          mostrarToast(kind === 'receita' ? 'Receita lançada' : 'Despesa lançada');
          op.pulsar();
          recarregar();
        } catch (err) {
          avisoLanc.textContent = erroHumano(err);
          avisoLanc.hidden = false;
          botao.textContent = textoBtn;
          revisar();
        }
      })();
    });
  }


  function abrirEdicao(id: string) {
    const conta = painel?.contas.find((c) => c.id === id);
    if (conta) abrirFormaConta(conta);
  }
  function cliqueConta(e: Event) {
    const alvo = e.target as HTMLElement;
    const salvarBanco = alvo.closest<HTMLElement>('.fn-salvar-banco');
    if (salvarBanco) {
      e.preventDefault(); e.stopPropagation();
      const conta = painel?.contas.find((c) => c.id === salvarBanco.dataset.id);
      const banco = conta ? acharBanco(conta.name) : null;
      if (conta && banco) void tentar(() => jarvis.financas.salvarConta({
        id: conta.id, name: conta.name, kind: conta.kind, opening_balance_cents: conta.opening_balance_cents,
        closing_day: conta.closing_day, due_day: conta.due_day, credit_limit_cents: conta.credit_limit_cents,
        color: conta.color, currency: conta.currency, brand: conta.brand, bank_id: banco.id,
      }));
      return;
    }
    const el = alvo.closest<HTMLElement>('[data-conta]');
    if (el?.dataset.conta) abrirEdicao(el.dataset.conta);
  }

  $<HTMLElement>('.fn-mes-nome').textContent = mesTitulo(mes);
  aplicarOlho();
  $<HTMLButtonElement>('.fn-mes-ant').onclick = () => { mes = mesDe(somarMeses(`${mes}-01`, -1)); recarregar(); };
  $<HTMLButtonElement>('.fn-mes-prox').onclick = () => { mes = mesDe(somarMeses(`${mes}-01`, 1)); recarregar(); };
  $<HTMLButtonElement>('.fn-olho').onclick = () => {
    ocultar = !ocultar;
    try { localStorage.setItem('fin-ocultar', ocultar ? '1' : '0'); } catch { /* vale nesta tela */ }
    aplicarOlho();
  };
  $<HTMLButtonElement>('.fn-lancar').onclick = () => abrirLancamento();
  $<HTMLButtonElement>('.fn-nova').onclick = () => abrirFormaConta(null);
  $<HTMLButtonElement>('.fn-ver-tudo').onclick = () => {
    const box = document.createElement('div');
    box.innerHTML = htmlLista(true);
    aplicarLogos(box);
    box.addEventListener('click', cliqueConta);
    abrirModal({ titulo: 'Contas e cartões', corpo: box });
  };
  raiz.addEventListener('click', (e) => {
    const alvo = e.target as HTMLElement;
    if (alvo.closest('[data-vazio="conta"]')) { abrirFormaConta(null); return; }
    if (alvo.closest('[data-vazio="lancar"]')) { abrirLancamento(); return; }
    if (alvo.closest('[data-vazio="fixa"]')) { abrirFixa(); return; }
    const orc = alvo.closest<HTMLElement>('[data-orc]');
    if (orc?.dataset.orc) { abrirOrcamento(orc.dataset.orc, orc.dataset.nome ?? 'categoria', Number(orc.dataset.teto || 0)); return; }
    if (alvo.closest('.fn-ccs')) { cliqueConta(e); return; }
    const item = alvo.closest<HTMLElement>('.fn-linha');
    if (item) {
      const l = lancs.find((x) => x.id === item.dataset.id);
      if (!l) return;
      if (alvo.closest('.fn-check')) void tentar(() => jarvis.financas.marcarPago(l.id, !l.paid));
      else if (alvo.closest('.fn-x')) {
        void (async () => {
          const id = await jarvis.financas.apagarLancamento(l.id);
          op.pulsar();
          recarregar();
          if (id) mostrarToast('Lançamento apagado', { acao: 'Desfazer', ms: 6000, aoClicar: () => { void tentar(() => jarvis.financas.desfazerRecibo(id)); } });
        })().catch((e) => erro(erroHumano(e)));
        return;
      }
    }
    const v = alvo.closest<HTMLLIElement>('.fn-vencer li[data-id]');
    if (!v) return;
    if (alvo.closest('.fn-x') && v.dataset.tipo === 'fixa') {
      const f = painel?.fixas.find((x) => x.id === v.dataset.id);
      if (f && confirm(`Apagar a conta fixa "${f.description}"?`)) void tentar(() => jarvis.financas.apagarFixa(f.id));
      return;
    }
    if (alvo.closest('.fn-pagar')) {
      if (v.dataset.tipo === 'fixa') {
        const f = painel?.fixas.find((x) => x.id === v.dataset.id);
        if (f) void tentar(() => jarvis.financas.pagarFixa(f));
      } else if (v.dataset.tipo === 'fatura') {
        const ids = (v.dataset.ids ?? '').split(',').filter(Boolean);
        void tentar(async () => { for (const id of ids) await jarvis.financas.marcarPago(id, true); });
      } else void tentar(() => jarvis.financas.marcarPago(v.dataset.id!, true));
    }
  });
  $<HTMLInputElement>('.fn-busca').oninput = (e) => { busca = (e.target as HTMLInputElement).value; desenharTabela(); };
  $<HTMLSelectElement>('.fn-filtro-tipo').onchange = (e) => { tipoFiltro = (e.target as HTMLSelectElement).value; desenharTabela(); };
  const filtroBtn = $<HTMLButtonElement>('.fn-filtro-conta');
  const filtroMenu = $<HTMLElement>('.fn-filtro-menu');
  let fecharFiltro = () => {};
  filtroBtn.onclick = () => {
    if (!filtroMenu.hidden) { fecharFiltro(); return; }
    fecharFiltro = abrirMenu(filtroBtn, filtroMenu);
  };
  filtroMenu.addEventListener('click', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
    if (!li || li.classList.contains('mf-grupo')) return;
    filtroConta = li.dataset.id ?? '';
    fecharFiltro();
    assinatura = '';
    aplicar();
  });

  function abrirFixa() {
    const form = document.createElement('form');
    form.className = 'fn-form-conta';
    form.autocomplete = 'off';
    const descricao = document.createElement('input');
    descricao.placeholder = 'Descrição'; descricao.maxLength = 200; descricao.required = true;
    const valor = campoDinheiro('valor', 0, 'BRL');
    const cat = document.createElement('input');
    cat.placeholder = 'Categoria'; cat.maxLength = 30;
    const contas = painel?.contas ?? [];
    let contaId = '';
    const contaBtn = document.createElement('button');
    contaBtn.type = 'button'; contaBtn.className = 'fn-data-btn';
    const contaMenu = document.createElement('ul');
    contaMenu.className = 'mf-menu'; contaMenu.hidden = true;
    const liConta = (c2: ContaFin) => `<li class="mf-opcao" role="option" data-id="${c2.id}">${esc(c2.name)}</li>`;
    const pintarConta = () => {
      const c = contas.find((x) => x.id === contaId);
      contaBtn.textContent = c?.name ?? 'Sem conta';
      const normais = contas.filter((c2) => c2.kind !== 'cartao');
      const cartoes = contas.filter((c2) => c2.kind === 'cartao');
      contaMenu.innerHTML = '<li class="mf-opcao" role="option" data-id="">Sem conta</li>'
        + (normais.length ? '<li class="mf-grupo">Contas</li>' + normais.map(liConta).join('') : '')
        + (cartoes.length ? '<li class="mf-grupo">Cartões de crédito</li>' + cartoes.map(liConta).join('') : '');
    };
    let fecharConta = () => {};
    contaBtn.addEventListener('click', () => {
      if (!contaMenu.hidden) { fecharConta(); return; }
      pintarConta();
      fecharConta = abrirMenu(contaBtn, contaMenu);
    });
    contaMenu.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      if (!li || li.classList.contains('mf-grupo')) return;
      contaId = li.dataset.id ?? '';
      fecharConta();
      pintarConta();
    });
    pintarConta();
    const primeiro = campoData('Primeiro vencimento', hojeSP());
    const repetir = document.createElement('p');
    repetir.className = 'fn-rotulo';
    repetir.textContent = 'Repetir: mensal';
    const modos = [
      { id: 'nunca', nome: 'Nunca' },
      { id: 'vezes', nome: 'Depois de N parcelas' },
      { id: 'data', nome: 'Em uma data' },
    ];
    let modo = 'nunca';
    const terminaBtn = document.createElement('button');
    terminaBtn.type = 'button'; terminaBtn.className = 'fn-data-btn';
    const terminaMenu = document.createElement('ul');
    terminaMenu.className = 'mf-menu'; terminaMenu.hidden = true;
    const vezes = document.createElement('input');
    vezes.type = 'number'; vezes.min = '2'; vezes.max = '480'; vezes.placeholder = 'Número de parcelas'; vezes.hidden = true;
    const fim = campoData('Termina em', hojeSP());
    fim.hidden = true;
    const pintarModo = () => { terminaBtn.textContent = 'Termina: ' + (modos.find((m) => m.id === modo)?.nome ?? 'Nunca'); };
    let fecharModo = () => {};
    terminaBtn.addEventListener('click', () => {
      if (!terminaMenu.hidden) { fecharModo(); return; }
      terminaMenu.innerHTML = modos.map((m) => `<li class="mf-opcao${m.id === modo ? ' mf-ativa' : ''}" role="option" data-modo="${m.id}">${m.nome}</li>`).join('');
      fecharModo = abrirMenu(terminaBtn, terminaMenu);
    });
    terminaMenu.addEventListener('click', (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-modo]')?.dataset.modo;
      if (!id) return;
      modo = id;
      vezes.hidden = modo !== 'vezes';
      fim.hidden = modo !== 'data';
      pintarModo();
      fecharModo();
    });
    pintarModo();
    const aviso = document.createElement('p'); aviso.className = 'fn-campo-erro'; aviso.hidden = true;
    const salvar = document.createElement('button'); salvar.className = 'fn-salvar'; salvar.textContent = 'Salvar';
    form.append(descricao, valor, cat, contaBtn, primeiro, repetir, terminaBtn, vezes, fim, aviso, salvar);
    const modal = abrirModal({ titulo: 'Conta fixa', corpo: form, sujo: () => descricao.value.trim().length > 0 });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const lido = lerCampo(valor);
      if (lido.cents <= 0 || !descricao.value.trim()) {
        aviso.textContent = 'Informe a descrição e o valor.'; aviso.hidden = false; return;
      }
      const inicio = primeiro.valor();
      const dia = Number(inicio.slice(8, 10));
      let ends_on: string | null = null;
      let total_installments: number | null = null;
      if (modo === 'vezes') {
        const n = Number(vezes.value);
        if (!Number.isInteger(n) || n < 2 || n > 480) {
          aviso.textContent = 'Informe entre 2 e 480 parcelas.'; aviso.hidden = false; return;
        }
        total_installments = n;
        ends_on = somarMeses(inicio, n - 1, dia);
      } else if (modo === 'data') {
        ends_on = fim.valor();
        if (ends_on < inicio) {
          aviso.textContent = 'A data final fica depois do primeiro vencimento.'; aviso.hidden = false; return;
        }
      }
      const texto = salvar.textContent ?? 'Salvar';
      salvar.disabled = true; salvar.textContent = 'Salvando…';
      void (async () => {
        try {
          await jarvis.financas.salvarFixa({
            description: descricao.value.trim(), amount_cents: lido.cents, day_of_month: dia,
            currency: lido.moeda, category: cat.value.trim() || 'Contas',
            account_id: contaId || null, ends_on, total_installments, starts_on: inicio,
          });
          modal.fechar();
          mostrarToast('Conta fixa salva');
          op.pulsar();
          recarregar();
        } catch (err) {
          aviso.textContent = erroHumano(err);
          aviso.hidden = false;
          salvar.disabled = false;
          salvar.textContent = texto;
        }
      })();
    });
  }

  function abrirOrcamento(id: string, nome: string, atual: number) {
    const form = document.createElement('form');
    form.className = 'fn-form-conta';
    const valor = campoDinheiro('orçamento', atual, 'BRL', { travada: true });
    const aviso = document.createElement('p'); aviso.className = 'fn-campo-erro'; aviso.hidden = true;
    const salvar = document.createElement('button'); salvar.className = 'fn-salvar'; salvar.textContent = 'Salvar';
    const tirar = document.createElement('button');
    tirar.type = 'button'; tirar.className = 'fn-apagar'; tirar.textContent = 'Tirar orçamento'; tirar.hidden = atual <= 0;
    form.append(valor, aviso, salvar, tirar);
    const modal = abrirModal({ titulo: 'Orçamento de ' + nome, corpo: form });
    const gravar = (cents: number | null) => {
      salvar.disabled = true; tirar.disabled = true; salvar.textContent = 'Salvando…';
      void (async () => {
        try {
          await jarvis.financas.salvarOrcamento(id, cents);
          modal.fechar();
          mostrarToast('Orçamento salvo');
          op.pulsar();
          recarregar();
        } catch (err) {
          aviso.textContent = erroHumano(err); aviso.hidden = false;
          salvar.disabled = false; tirar.disabled = false; salvar.textContent = 'Salvar';
        }
      })();
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); gravar(lerCampo(valor).cents || null); });
    tirar.addEventListener('click', () => gravar(null));
  }

  $<HTMLButtonElement>('.fn-nova-fixa').onclick = () => abrirFixa();

  recarregar();
  return { recarregar };
}
