// Aba Finanças: painel do mês (números, gráficos, cartões, a vencer, parcelas e lançamentos).
// Tudo direto no Supabase por `jarvis.financas`; a conversa faz o mesmo ("gastei 45 no mercado").
import {
  aVencer, comparativo, diaDaSemana, dividaCartao, faturaDaCompra, faturaInicialRestante, hojeSP, mesDe, parcelasAtivas,
  periodoDaFatura, porCategoria, progressoFixa, serieMeses, somarDias, somarMeses, usoCartao,
  type ContaFin, type Fixa, type Lancamento, type PainelFinancas,
} from '@jarvis/core';
import { acharBanco, bancoCompativel, BANCOS, ERRO_BANCO, urlFavicon } from './bancos';
import { campoDinheiro, formatarCentavos, lerCampo, nomeMoeda, zerarCampo } from './campoDinheiro';
import { barras, moeda, rosca, sparkline } from './graficos';
import { jarvis } from './jarvis';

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
function urlBandeira(marca: string | null | undefined): string {
  return BANDEIRAS_URL[marca ?? ''] ?? '';
}
function emReal(l: { currency?: string | null }): boolean {
  return (l.currency ?? 'BRL') === 'BRL';
}
function ligarMoedas(campos: HTMLElement[]) {
  for (const campo of campos) {
    campo.querySelector('select')?.addEventListener('change', () => {
      const moeda = lerCampo(campo).moeda;
      for (const outro of campos) {
        if (outro !== campo && lerCampo(outro).moeda !== moeda) definirMoedaSegura(outro, moeda);
      }
    });
  }
}
function definirMoedaSegura(campo: HTMLElement, moeda: string) {
  const sel = campo.querySelector('select');
  if (!sel || sel.value === moeda) return;
  sel.value = moeda;
  sel.dispatchEvent(new Event('change'));
}
function logoBanco(c: ContaFin): string {
  if (c.kind !== 'conta' || !c.bank_id) return '';
  const b = BANCOS.find((x) => x.id === c.bank_id);
  if (!b) return `<span class="fn-inicial">${esc(c.name.charAt(0).toLocaleUpperCase('pt-BR') || '?')}</span>`;
  return `<img class="fn-logo" alt="" width="22" height="22" referrerpolicy="no-referrer" loading="lazy" data-dominio="${esc(b.dominio)}" data-inicial="${esc(b.nome.charAt(0))}" src="${urlFavicon(b.dominio)}" />`;
}
function hidratarLogos(raiz: ParentNode) {
  let cache: Record<string, string> = {};
  try { cache = JSON.parse(localStorage.getItem('jarvis.bancos.logos') ?? '{}') as Record<string, string>; } catch { cache = {}; }
  const gravar = () => { try { localStorage.setItem('jarvis.bancos.logos', JSON.stringify(cache)); } catch { /* a imagem segue pela rede */ } };
  raiz.querySelectorAll<HTMLImageElement>('img.fn-logo[data-dominio]').forEach((img) => {
    const dominio = img.dataset.dominio ?? '';
    const inicial = img.dataset.inicial || '?';
    const circulo = () => {
      const s = document.createElement('span');
      s.className = 'fn-inicial';
      s.textContent = inicial;
      img.replaceWith(s);
    };
    img.onerror = circulo;
    if (cache[dominio]) { img.src = cache[dominio]; return; }
    fetch(img.src).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('sem logo')))).then((blob) => new Promise<string>((ok, falha) => {
      const leitor = new FileReader();
      leitor.onload = () => ok(String(leitor.result));
      leitor.onerror = () => falha(new Error('leitura'));
      leitor.readAsDataURL(blob);
    })).then((data) => {
      cache[dominio] = data;
      gravar();
      if (img.isConnected) img.src = data;
    }).catch(() => { /* a tag img mostra o endereço; o onerror cobre a falha */ });
  });
}


const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MES_TITULO = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const mesCurto = (mes: string) => MES_CURTO[Number(mes.slice(5, 7)) - 1] ?? mes;
const mesTitulo = (mes: string) => `${MES_TITULO[Number(mes.slice(5, 7)) - 1] ?? mes} ${mes.slice(0, 4)}`;

/** "hoje", "amanhã" ou "sex 05". */
function rotuloDia(d: string): string {
  const hoje = hojeSP();
  if (d === hoje) return 'hoje';
  if (d === somarDias(hoje, 1)) return 'amanhã';
  return `${SEMANA[diaDaSemana(d)] ?? 'dia'} ${d.slice(8, 10)}`;
}

const fimDoMes = (mes: string) => somarMeses(`${mes}-01`, 0, 31);

/** No mês corrente, o retrato é hoje; nos outros, o último dia. */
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

const corValida = (c: string | null | undefined) => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : '');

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
  <div class="fn-nums"></div>
  <div class="fn-graficos">
    <section class="fn-bloco">
      <h3>Onde foi o dinheiro</h3>
      <div class="fn-graf-rosca"></div>
    </section>
    <section class="fn-bloco">
      <h3>Últimos 6 meses</h3>
      <div class="fn-graf-barras"></div>
    </section>
  </div>
  <div class="fn-cols">
    <section class="fn-col">
      <h3>Cartões</h3>
      <div class="fn-ccs"></div>
      <details class="fn-nova-conta">
        <summary>+ conta ou cartão</summary>
        <form class="fn-form-conta" autocomplete="off">
          <input name="name" placeholder="Nome (ex.: Nubank)" maxlength="80" required />
          <p class="fn-banco-erro" hidden>${ERRO_BANCO}</p>
          <select name="kind"><option value="conta">Conta</option><option value="cartao">Cartão de crédito</option><option value="carteira">Carteira</option></select>
          <span class="fn-rotulo fn-saldo-rotulo">Saldo hoje</span>
          <div class="fn-campo-saldo fn-span"></div>
          <div class="fn-dias" hidden>
            <input name="closing_day" type="number" min="1" max="31" placeholder="Fecha dia" />
            <input name="due_day" type="number" min="1" max="31" placeholder="Vence dia" />
            <span class="fn-rotulo fn-span">Limite</span>
            <div class="fn-campo-limite fn-span"></div>
            <span class="fn-rotulo fn-span">Fatura em aberto hoje</span>
            <div class="fn-campo-fatura fn-span"></div>
            <label class="fn-span">Bandeira
              <select name="brand">
                <option value="">Sem bandeira</option>
                <option value="visa">Visa</option>
                <option value="mastercard">Mastercard</option>
                <option value="elo">Elo</option>
                <option value="amex">American Express</option>
                <option value="hipercard">Hipercard</option>
                <option value="diners">Diners</option>
                <option value="discover">Discover</option>
                <option value="jcb">JCB</option>
                <option value="outra">Outra</option>
              </select>
            </label>
            <input name="color" type="color" value="#3cc4ff" title="Cor do cartão" />
          </div>
          <button class="fn-salvar">Salvar</button>
        </form>

      </details>
    </section>
    <section class="fn-col">
      <h3>A vencer</h3>
      <ul class="fn-vencer"></ul>
      <details class="fn-nova-fixa">
        <summary>+ conta fixa</summary>
        <form class="fn-form-fixa" autocomplete="off">
          <input name="description" placeholder="Ex.: Aluguel" maxlength="200" required />
          <div class="fn-campo-fixa"></div>
          <input name="day_of_month" type="number" min="1" max="31" placeholder="Dia do mês" required />
          <label class="fn-span">Termina em <input name="termina" type="month" /></label>
          <label class="fn-span">Número de parcelas <input name="parcelas" type="number" min="1" max="480" placeholder="Ex.: 48" /></label>
          <button class="fn-salvar">Salvar</button>
        </form>
        <ul class="fn-fixas"></ul>

      </details>
    </section>
    <section class="fn-col">
      <h3>Parcelas</h3>
      <ul class="fn-parcelas"></ul>
    </section>
  </div>
  <section class="fn-lancamentos">
    <header class="fn-tab-topo">
      <h3>Lançamentos do mês</h3>
      <input class="fn-busca" type="search" placeholder="Buscar" aria-label="Buscar lançamento" />
      <select class="fn-filtro-tipo" aria-label="Filtrar por tipo">
        <option value="">Todos</option>
        <option value="despesa">Despesas</option>
        <option value="receita">Receitas</option>
        <option value="transferencia">Transferências</option>
      </select>
      <select class="fn-filtro-conta" aria-label="Filtrar por conta"><option value="">Todas as contas</option></select>
    </header>
    <div class="fn-tabela"></div>
  </section>
  <div class="fn-velo" hidden></div>
  <aside class="fn-gaveta" hidden>
    <div class="fn-gaveta-topo">
      <h3>Lançar</h3>
      <button type="button" class="fn-fechar">Fechar</button>
    </div>
    <form class="fn-novo" autocomplete="off">
      <div class="fn-tipo" role="radiogroup">
        <label><input type="radio" name="kind" value="despesa" checked /> Despesa</label>
        <label><input type="radio" name="kind" value="receita" /> Receita</label>
      </div>
      <div class="fn-campo-valor"></div>

      <input name="description" placeholder="Descrição (ex.: Mercado)" maxlength="200" required />
      <input name="category" placeholder="Categoria" maxlength="40" list="fn-categorias" />
      <datalist id="fn-categorias"></datalist>
      <select name="account_id"><option value="">Sem conta</option></select>
      <input type="date" name="occurred_on" required />
      <input name="parcelas" type="number" min="1" max="72" placeholder="Parcelas" title="Parcelas (1 = à vista)" />
      <label class="fn-apagar-check"><input type="checkbox" name="a_pagar" /> a pagar</label>
      <button class="fn-adicionar">Lançar</button>
    </form>
  </aside>
</div>`;
}

export function ligarAbaFinancas(raiz: HTMLElement, op: { pulsar: () => void }) {
  const $ = <T extends Element>(s: string) => raiz.querySelector<T>(s)!;
  const valorCampo = campoDinheiro('valor', 0, 'BRL');
  const saldoCampo = campoDinheiro('saldo', 0, 'BRL');
  const limiteCampo = campoDinheiro('limite', 0, 'BRL');
  const faturaCampo = campoDinheiro('fatura', 0, 'BRL');
  const fixaCampo = campoDinheiro('valor', 0, 'BRL');
  $<HTMLElement>('.fn-campo-valor').replaceWith(valorCampo);
  $<HTMLElement>('.fn-campo-saldo').replaceWith(saldoCampo);
  $<HTMLElement>('.fn-campo-limite').replaceWith(limiteCampo);
  $<HTMLElement>('.fn-campo-fatura').replaceWith(faturaCampo);
  $<HTMLElement>('.fn-campo-fixa').replaceWith(fixaCampo);
  ligarMoedas([saldoCampo, limiteCampo, faturaCampo]);

  let mes = mesDe(hojeSP());
  let painel: PainelFinancas | null = null;
  let lancs: Lancamento[] = [];
  let filtroConta = '';
  let busca = '';
  let tipo = '';
  let assinatura = '';
  let carregando = false;
  let denovo = false;
  let ocultar = false;
  try { ocultar = localStorage.getItem('fin-ocultar') === '1'; } catch { /* segue mostrando */ }

  const erro = (t: string) => {
    const p = $<HTMLParagraphElement>('.fn-erro');
    p.textContent = t;
    p.hidden = !t;
  };
  const tentar = async (f: () => Promise<unknown>) => {
    try {
      erro('');
      await f();
      op.pulsar();
      recarregar();
    } catch (e) {
      erro(`Não consegui salvar (${e instanceof Error ? e.message : e}).`);
    }
  };

  const nomeConta = (id: string | null) => painel?.contas.find((c) => c.id === id)?.name ?? null;

  /** O que aconteceu depois da data, para reconstruir o saldo daquele dia a partir do saldo de hoje. */
  function movimentoDepois(conta: ContaFin, data: string): number {
    let s = 0;
    for (const l of lancs) {
      if (l.occurred_on <= data) continue;
      const vale = l.paid || conta.kind === 'cartao';
      if (!vale) continue;
      if (l.kind === 'transferencia') {
        if (l.account_id === conta.id) s -= l.amount_cents;
        if (l.to_account_id === conta.id) s += l.amount_cents;
      } else if (l.account_id === conta.id) {
        s += l.kind === 'receita' ? l.amount_cents : -l.amount_cents;
      }
    }
    return s;
  }

  function saldoEm(c: ContaFin & { saldo: number }, data: string): number {
    return c.saldo - movimentoDepois(c, data);
  }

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

  function fecharGaveta() {
    $<HTMLElement>('.fn-gaveta').hidden = true;
    $<HTMLElement>('.fn-velo').hidden = true;
  }
  function abrirGaveta() {
    $<HTMLElement>('.fn-gaveta').hidden = false;
    $<HTMLElement>('.fn-velo').hidden = false;
    $<HTMLInputElement>('.fn-novo input[name="valor"]').focus();
  }

  function aplicarOlho() {
    $<HTMLElement>('.fn').classList.toggle('fn-oculto', ocultar);
    const b = $<HTMLButtonElement>('.fn-olho');
    b.setAttribute('aria-pressed', ocultar ? 'true' : 'false');
    b.title = ocultar ? 'Mostrar valores' : 'Esconder valores';
    b.setAttribute('aria-label', b.title);
    b.classList.toggle('fn-olho-off', ocultar);
  }

  function preencherContas() {
    const contas = painel?.contas ?? [];
    const sel = $<HTMLSelectElement>('.fn-filtro-conta');
    const atual = filtroConta;
    sel.innerHTML = '<option value="">Todas as contas</option>' + contas.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    sel.value = contas.some((c) => c.id === atual) ? atual : '';
    filtroConta = sel.value;
    const formSel = $<HTMLSelectElement>('.fn-novo select[name="account_id"]');
    const escolhida = formSel.value;
    formSel.innerHTML = '<option value="">Sem conta</option>' + contas.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
    formSel.value = contas.some((c) => c.id === escolhida) ? escolhida : '';
    const cats = porCategoria(lancs, mes).map((c) => c.categoria);
    $<HTMLDataListElement>('#fn-categorias').innerHTML = [...new Set([...cats, 'Mercado', 'Transporte', 'Moradia', 'Contas', 'Lazer', 'Saúde', 'Salário'])]
      .map((c) => `<option value="${esc(c)}"></option>`).join('');
  }

  function desenharTabela() {
    const box = $<HTMLElement>('.fn-tabela');
    const doMes = lancs.filter((l) => mesDe(l.occurred_on) === mes);
    if (!doMes.length) {
      const nome = new Date(`${mes}-15T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' });
      box.innerHTML = `<p class="fn-vazio">Nada lançado em ${esc(nome)}. Diga 'gastei 45 no mercado' ou toque em + Lançar.</p>`;
      return;
    }
    const q = busca.trim().toLocaleLowerCase('pt-BR');
    const cores = new Map(porCategoria(lancs, mes).map((c, i) => [c.categoria, (i % 7) + 1]));
    const corDe = (nome: string | null) => {
      const c = nome?.trim() || 'Outros';
      return cores.get(c) ?? cores.get('Outros') ?? 7;
    };
    const filtrados = doMes.filter((l) => {
      if (tipo && l.kind !== tipo) return false;
      if (filtroConta && l.account_id !== filtroConta && l.to_account_id !== filtroConta) return false;
      if (!q) return true;
      const onde = `${nomeConta(l.account_id) ?? ''} ${nomeConta(l.to_account_id) ?? ''}`;
      return `${l.description} ${l.category ?? ''} ${onde}`.toLocaleLowerCase('pt-BR').includes(q);
    });
    if (!filtrados.length) {
      box.innerHTML = '<p class="fn-vazio">Nada com esse filtro.</p>';
      return;
    }
    const porDia = new Map<string, Lancamento[]>();
    for (const l of filtrados) {
      const arr = porDia.get(l.occurred_on) ?? [];
      arr.push(l);
      porDia.set(l.occurred_on, arr);
    }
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
        const inicial = esc(cat.charAt(0).toLocaleUpperCase('pt-BR') || '?');
        const onde = l.kind === 'transferencia'
          ? `${nomeConta(l.account_id) ?? '?'} → ${nomeConta(l.to_account_id) ?? '?'}`
          : (nomeConta(l.account_id) ?? 'Sem conta');
        const parcela = l.installment_total ? ` <small>${l.installment_no}/${l.installment_total}</small>` : '';
        const sinal = l.kind === 'receita' ? '+' : l.kind === 'despesa' ? '−' : '';
        const aberto = !l.paid && l.kind !== 'transferencia';
        return `<div class="fn-linha fn-${l.kind}${aberto ? ' fn-aberto' : ''}" data-id="${l.id}">
          <span class="fn-icone fn-c${corDe(l.category)}" aria-hidden="true">${inicial}</span>
          <div class="fn-desc"><strong>${esc(l.description)}${parcela}</strong><span>${esc(onde)}</span></div>
          <span class="fn-valor fn-moeda">${sinal}${formatarCentavos(l.amount_cents, l.currency ?? 'BRL')}</span>
          <button type="button" class="fn-check" title="${aberto ? 'Marcar como pago' : 'Voltar para a pagar'}" ${l.kind === 'transferencia' ? 'disabled' : ''}>${aberto ? '' : '✓'}</button>
          <button type="button" class="fn-x" title="Apagar">×</button>
        </div>`;
      }).join('');
      return `<div class="fn-grupo"><div class="fn-dia"><span>${esc(rotuloDia(dia))}</span><strong class="fn-moeda ${liquido < 0 ? 'fn-desce' : 'fn-sobe'}">${moeda(liquido)}</strong></div>${linhas}</div>`;
    }).join('');
  }

  function desenharPainel() {
    const p = painel;
    $<HTMLElement>('.fn-mes-nome').textContent = mesTitulo(mes);
    if (!p) return;
    const lancsReal = lancs.filter(emReal);
    const serie = serieMeses(lancsReal, mes, 6);

    const atual = serie[serie.length - 1];
    const anterior = serie[serie.length - 2];
    const mesAnt = anterior?.mes ?? mesDe(somarMeses(`${mes}-01`, -1));
    const ref = dataDoMes(mes);
    const refAnt = dataDoMes(mesAnt);
    const saldo = somaNa('saldo', ref);
    const saldoAnt = somaNa('saldo', refAnt);
    const faturasAnt = somaNa('fatura', refAnt);
    const dividaNa = (moedaAlvo: string) => (p.contas ?? []).reduce((s, c) => (
      c.kind === 'cartao' && (c.currency ?? 'BRL') === moedaAlvo ? s + dividaCartao(c, p.todos ?? []) : s
    ), 0);
    const faturas = dividaNa('BRL');
    const linhasFora = (qual: 'saldo' | 'divida') => {
      const mapa = new Map<string, number>();
      for (const c of p.contas) {
        const codigo = c.currency ?? 'BRL';
        if (codigo === 'BRL') continue;
        const v = qual === 'divida'
          ? (c.kind === 'cartao' ? dividaCartao(c, p.todos ?? []) : 0)
          : (c.kind !== 'cartao' ? saldoEm(c, ref) : 0);
        if (!v) continue;
        mapa.set(codigo, (mapa.get(codigo) ?? 0) + v);
      }
      return [...mapa.entries()].map(([codigo, v]) => `<small class="fn-outras fn-moeda">${formatarCentavos(v, codigo)} em ${nomeMoeda(codigo)}</small>`).join('');
    };

    const rec = atual?.receitas ?? 0;
    const desp = atual?.despesas ?? 0;
    const pontos = (qual: 'saldo' | 'fatura' | 'receitas' | 'despesas') => serie.map((s) => {
      if (qual === 'receitas') return s.receitas;
      if (qual === 'despesas') return s.despesas;
      return somaNa(qual, dataDoMes(s.mes));
    });
    const num = (cls: string, titulo: string, valor: number, extra: string, delta: string, linha: number[]) =>
      `<div class="fn-num ${cls}"><span>${titulo}</span><strong class="fn-moeda">${formatarCentavos(valor, 'BRL')}</strong>${extra}${delta}${sparkline(linha)}</div>`;
    $<HTMLElement>('.fn-nums').innerHTML = [
      num('fn-num-saldo', 'Saldo total', saldo, linhasFora('saldo'), htmlDelta(saldo, saldoAnt, mesAnt, false), pontos('saldo')),
      num('fn-num-rec', 'Receitas do mês', rec, '', htmlDelta(rec, anterior?.receitas ?? 0, mesAnt, false), pontos('receitas')),
      num('fn-num-desp', 'Despesas do mês', desp, '', htmlDelta(desp, anterior?.despesas ?? 0, mesAnt, true), pontos('despesas')),
      num('fn-num-fat', 'Faturas abertas', faturas, linhasFora('divida'), htmlDelta(faturas, faturasAnt, mesAnt, false), pontos('fatura')),
    ].join('');


    const fatias = porCategoria(lancsReal, mes);

    const total = fatias.reduce((s, f) => s + f.cents, 0);
    $<HTMLElement>('.fn-graf-rosca').innerHTML = `<div class="fn-rosca">${rosca(fatias.map((f) => ({ valor: f.cents })), total)}
      ${fatias.length ? `<ul class="fn-legenda">${fatias.map((f, i) => `<li data-fatia="${i}"><i class="fn-ponto fn-c${(i % 7) + 1}" data-fatia="${i}"></i><span>${esc(f.categoria)}</span><b class="fn-moeda">${moeda(f.cents)} · ${f.pct}%</b></li>`).join('')}</ul>` : '<p class="fn-vazio">Sem despesas no mês.</p>'}</div>`;
    $<HTMLElement>('.fn-graf-barras').innerHTML = barras(serie, mes);

    const hoje = hojeSP();
    const cartoes = p.contas.filter((c) => c.kind === 'cartao');
    const outros = p.contas.filter((c) => c.kind !== 'cartao');
    const htmlCartao = (c: ContaFin & { saldo: number }) => {
      const mesFatura = mes === mesDe(hoje) ? faturaDaCompra(c, hoje).mes : mes;
      const periodo = periodoDaFatura(c, mesFatura);
      const compras = lancs.filter((l) => l.account_id === c.id && l.kind === 'despesa' && l.occurred_on >= periodo.de && l.occurred_on < periodo.ate);
      let fatura = compras.reduce((s, l) => s + l.amount_cents, 0);
      if (mesFatura === faturaDaCompra(c, hoje).mes) fatura += faturaInicialRestante(c, p.todos ?? []);
      const paga = compras.length > 0 && compras.every((l) => l.paid);
      const uso = usoCartao(dividaCartao(c, p.todos ?? []), limiteDe(c));

      const cor = corValida(c.color);
      const barra = uso
        ? `<span class="fn-uso" title="${uso.pct}% do limite"><i class="${uso.pct >= 80 ? 'fn-uso-alto' : ''}" style="width:${Math.min(uso.pct, 100)}%"></i></span>`
        : '';
      return `<div class="fn-cc-bloco"><div class="fn-cc${filtroConta === c.id ? ' fn-sel' : ''}" data-conta="${c.id}"${cor ? ` style="--fn-cor:${cor}"` : ''}>
          ${urlBandeira(c.brand) ? `<img class="fn-cc-bandeira" alt="" src="${urlBandeira(c.brand)}" />` : ''}
          <span class="fn-cc-nome">${esc(c.name)}</span>
          <strong class="fn-moeda">${formatarCentavos(fatura, c.currency ?? 'BRL')}</strong>

          <span class="fn-cc-dias">fecha dia ${c.closing_day ?? '—'} · vence dia ${c.due_day ?? c.closing_day ?? '—'}${paga ? ' · paga' : ''}</span>
          ${barra}
          <button type="button" class="fn-x" title="Apagar conta">×</button>
        </div>${uso ? `<p class="fn-disp">Disponível <span class="fn-moeda">${formatarCentavos(uso.disponivel_cents, c.currency ?? 'BRL')}</span></p>` : ''}</div>`;

    };
    const htmlConta = (c: ContaFin & { saldo: number }) =>
      `<div class="fn-conta" data-conta="${c.id}">${logoBanco(c)}<span>${esc(c.name)}</span><strong class="fn-moeda ${saldoEm(c, ref) < 0 ? 'fn-desce' : ''}">${formatarCentavos(saldoEm(c, ref), c.currency ?? 'BRL')}</strong><button type="button" class="fn-x" title="Apagar conta">×</button></div>`;

    $<HTMLElement>('.fn-ccs').innerHTML = (cartoes.length ? cartoes.map(htmlCartao).join('') : '<p class="fn-vazio">Nenhum cartão ainda.</p>')
      + (outros.length ? `<div class="fn-contas-lista">${outros.map(htmlConta).join('')}</div>` : '');

    const de = somarDias(hoje, -60);
    const ate = somarDias(hoje, 30);
    const meses: string[] = [];
    for (let m = mesDe(de); m <= mesDe(ate) && meses.length < 6; m = mesDe(somarMeses(`${m}-01`, 1))) meses.push(m);
    const cartaoIds = new Set(cartoes.map((c) => c.id));
    type Item = { tipo: 'lancamento' | 'fixa' | 'fatura'; id: string; ids: string[]; descricao: string; valor: number; vence: string; kind: 'despesa' | 'receita' };
    const vistos = new Set<string>();
    const itens: Item[] = [];
    for (const mm of meses) {
      for (const v of aVencer(lancs, p.fixas, `${mm}-01`, fimDoMes(mm))) {
        if (v.vence < de || v.vence > ate) continue;
        const chave = `${v.tipo}:${v.id}:${v.vence}`;
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        if (v.tipo === 'lancamento') {
          const l = lancs.find((x) => x.id === v.id);
          if (l?.account_id && cartaoIds.has(l.account_id)) continue;
        }
        itens.push({ tipo: v.tipo, id: v.id, ids: [v.id], descricao: v.descricao, valor: v.valor, vence: v.vence, kind: v.kind });
      }
    }
    for (const c of cartoes) {
      for (const mm of meses) {
        const periodo = periodoDaFatura(c, mm);
        if (periodo.vencimento < de || periodo.vencimento > ate) continue;
        const abertas = lancs.filter((l) => l.account_id === c.id && l.kind === 'despesa' && !l.paid && l.occurred_on >= periodo.de && l.occurred_on < periodo.ate);
        if (!abertas.length) continue;
        itens.push({
          tipo: 'fatura', id: c.id, ids: abertas.map((l) => l.id), descricao: `Fatura ${c.name}`,
          valor: abertas.reduce((s, l) => s + l.amount_cents, 0), vence: periodo.vencimento, kind: 'despesa',
        });
      }
    }
    itens.sort((a, b) => {
      const aa = a.vence < hoje ? 0 : 1;
      const bb = b.vence < hoje ? 0 : 1;
      return aa - bb || a.vence.localeCompare(b.vence);
    });
    $<HTMLUListElement>('.fn-vencer').innerHTML = itens.length
      ? itens.map((v) => `<li data-tipo="${v.tipo}" data-id="${v.id}" data-ids="${v.ids.join(',')}" class="${v.vence < hoje ? 'fn-atrasada' : ''}">
          <span>${esc(v.descricao)} <small>${esc(rotuloDia(v.vence))}${v.tipo === 'fixa' ? ' · fixa' : ''}</small></span>
          <strong class="fn-moeda">${v.kind === 'receita' ? '+' : '−'}${moeda(v.valor)}</strong>
          <button type="button" class="fn-pagar">✓ pago</button>
          ${v.tipo === 'fixa' ? '<button type="button" class="fn-x" title="Apagar conta fixa">×</button>' : ''}</li>`).join('')
      : '<li class="fn-vazio">Nada nos próximos 30 dias.</li>';

    const parcelas = parcelasAtivas(lancs, hoje);
    $<HTMLUListElement>('.fn-parcelas').innerHTML = parcelas.length
      ? parcelas.map((p) => {
        const pct = p.total_parcelas > 0 ? Math.round((p.parcela_atual / p.total_parcelas) * 100) : 0;
        return `<li><div class="fn-parc-topo"><strong>${esc(p.descricao)}</strong><span>${p.parcela_atual}/${p.total_parcelas}</span></div>
          <div class="fn-parc-val"><span class="fn-moeda">${moeda(p.valor_parcela_cents)}</span><span class="fn-moeda">falta ${moeda(p.restante_cents)}</span></div>
          <span class="fn-prog"><i style="width:${pct}%"></i></span></li>`;
      }).join('')
      : '<li class="fn-vazio">Nenhuma compra parcelada em aberto.</li>';
    const fixasComFim = p.fixas.filter((f) => f.active && progressoFixa(f, hoje));
    $<HTMLUListElement>('.fn-fixas').innerHTML = fixasComFim.map((f) => {
      const prog = progressoFixa(f, hoje)!;
      const pct = Math.min(100, Math.round((prog.atual / Math.max(prog.total, 1)) * 100));
      const mm = Number(prog.termina.slice(5, 7));
      return `<li><span>${esc(f.description)} · ${prog.atual}/${prog.total} · termina em ${MES_CURTO[mm - 1] ?? prog.termina} ${prog.termina.slice(0, 4)}</span><span class="fn-prog"><i style="width:${pct}%"></i></span></li>`;
    }).join('');
    hidratarLogos(raiz);
    preencherContas();

  }

  function aplicar() {
    const sig = painel
      ? `${mes}|${painel.contas.map((c) => `${c.id}:${c.saldo}:${c.opening_balance_cents}:${c.credit_limit_cents ?? ''}:${c.color ?? ''}:${c.name}:${c.brand ?? ''}:${c.bank_id ?? ''}:${c.currency ?? ''}`).join(',')}|${lancs.map((l) => `${l.id}:${l.paid}:${l.amount_cents}:${l.occurred_on}:${l.description}:${l.category ?? ''}:${l.account_id ?? ''}:${l.installment_group ?? ''}:${l.installment_no ?? ''}:${l.currency ?? ''}`).join(',')}|${painel.fixas.map((f) => `${f.id}:${f.active}:${f.amount_cents}:${f.day_of_month}:${f.description}:${f.ends_on ?? ''}:${f.total_installments ?? ''}:${f.currency ?? ''}`).join(',')}|${(painel.todos ?? []).length}`

      : '';
    if (sig !== '' && sig === assinatura) return;
    assinatura = sig;
    desenharPainel();
    desenharTabela();
  }

  let espera: ReturnType<typeof setTimeout> | undefined;
  function recarregar() {
    if (espera) clearTimeout(espera);
    espera = setTimeout(() => { void carregar(); }, 300);
  }
  async function carregar() {
    if (carregando) { denovo = true; return; }
    carregando = true;
    try {
      // A série são 6 meses; o fim vai longe para achar as parcelas que ainda vão vencer.
      const inicio = somarMeses(`${mes}-01`, -5);
      const fim = somarMeses(`${mes}-01`, 72, 31);
      const [p, ls] = await Promise.all([
        jarvis.financas.painel(mes),
        jarvis.financas.lancamentos(inicio, fim),
      ]);
      painel = p;
      lancs = ls;
      erro('');
      aplicar();
    } catch (e) {
      erro(`Sem conexão com o servidor agora (${e instanceof Error ? e.message : e}).`);
    } finally {
      carregando = false;
      if (denovo) { denovo = false; void carregar(); }
    }
  }

  $<HTMLElement>('.fn-mes-nome').textContent = mesTitulo(mes);
  aplicarOlho();
  $<HTMLButtonElement>('.fn-mes-ant').onclick = () => {
    mes = mesDe(somarMeses(`${mes}-01`, -1));
    $<HTMLElement>('.fn-mes-nome').textContent = mesTitulo(mes);
    recarregar();
  };
  $<HTMLButtonElement>('.fn-mes-prox').onclick = () => {
    mes = mesDe(somarMeses(`${mes}-01`, 1));
    $<HTMLElement>('.fn-mes-nome').textContent = mesTitulo(mes);
    recarregar();
  };
  $<HTMLButtonElement>('.fn-olho').onclick = () => {
    ocultar = !ocultar;
    try { localStorage.setItem('fin-ocultar', ocultar ? '1' : '0'); } catch { /* a escolha vale nesta tela */ }
    aplicarOlho();
  };
  $<HTMLButtonElement>('.fn-lancar').onclick = () => {
    if ($<HTMLElement>('.fn-gaveta').hidden) abrirGaveta();
    else fecharGaveta();
  };
  $<HTMLButtonElement>('.fn-fechar').onclick = fecharGaveta;
  $<HTMLElement>('.fn-velo').onclick = fecharGaveta;

  const buscaEl = $<HTMLInputElement>('.fn-busca');
  buscaEl.oninput = () => { busca = buscaEl.value; desenharTabela(); };
  $<HTMLSelectElement>('.fn-filtro-tipo').onchange = (e) => { tipo = (e.target as HTMLSelectElement).value; desenharTabela(); };
  $<HTMLSelectElement>('.fn-filtro-conta').onchange = (e) => {
    filtroConta = (e.target as HTMLSelectElement).value;
    raiz.querySelectorAll<HTMLElement>('.fn-cc').forEach((el) => el.classList.toggle('fn-sel', el.dataset.conta === filtroConta && filtroConta !== ''));
    desenharTabela();
  };

  const form = $<HTMLFormElement>('.fn-novo');
  const data = form.elements.namedItem('occurred_on') as HTMLInputElement;
  data.value = hojeSP();
  form.onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const lido = lerCampo(valorCampo);
    if (lido.cents <= 0) return erro('Valor inválido. Ex.: 45,90');
    const n = {
      kind: f.get('kind') === 'receita' ? 'receita' as const : 'despesa' as const,
      amount_cents: lido.cents,
      currency: lido.moeda,

      description: String(f.get('description') ?? '').trim(),
      category: String(f.get('category') ?? '').trim() || null,
      account_id: String(f.get('account_id') ?? '') || null,
      occurred_on: String(f.get('occurred_on') ?? hojeSP()),
      paid: f.get('a_pagar') ? false : undefined,
      parcelas: Number(f.get('parcelas')) || 1,
    };
    void tentar(async () => {
      await jarvis.financas.registrar(n);
      const conta = n.account_id;
      form.reset();
      zerarCampo(valorCampo);
      data.value = hojeSP();

      (form.elements.namedItem('account_id') as HTMLSelectElement).value = conta ?? '';
      if (mesDe(n.occurred_on) !== mes) mes = mesDe(n.occurred_on);
      fecharGaveta();
    });
  };

  raiz.addEventListener('click', (e) => {
    const alvo = e.target as HTMLElement;
    const item = alvo.closest<HTMLElement>('.fn-linha');
    if (item) {
      const l = lancs.find((x) => x.id === item.dataset.id);
      if (!l) return;
      if (alvo.closest('.fn-check')) void tentar(() => jarvis.financas.marcarPago(l.id, !l.paid));
      else if (alvo.closest('.fn-x') && confirm(`Apagar "${l.description}" (${formatarCentavos(l.amount_cents, l.currency ?? 'BRL')})? Dá para desfazer na conversa por 24 h.`)) {
        void tentar(() => jarvis.financas.apagarLancamento(l.id));
      }
      return;
    }
    const v = alvo.closest<HTMLLIElement>('.fn-vencer li[data-id]');
    if (v) {
      if (alvo.closest('.fn-x') && v.dataset.tipo === 'fixa') {
        const f = painel?.fixas.find((x) => x.id === v.dataset.id);
        if (f && confirm(`Apagar a conta fixa "${f.description}"?`)) void tentar(() => jarvis.financas.apagarFixa(f.id));
        return;
      }
      if (alvo.closest('.fn-pagar')) {
        if (v.dataset.tipo === 'fixa') {
          const f = painel?.fixas.find((x) => x.id === v.dataset.id);
          if (f) void tentar(() => jarvis.financas.pagarFixa(f as Fixa));
        } else if (v.dataset.tipo === 'fatura') {
          const ids = (v.dataset.ids ?? '').split(',').filter(Boolean);
          void tentar(async () => { for (const id of ids) await jarvis.financas.marcarPago(id, true); });
        } else void tentar(() => jarvis.financas.marcarPago(v.dataset.id!, true));
        return;
      }
    }
    const cc = alvo.closest<HTMLElement>('.fn-cc, .fn-conta');
    if (cc) {
      const id = cc.dataset.conta ?? '';
      if (alvo.closest('.fn-x')) {
        const conta = painel?.contas.find((x) => x.id === id);
        if (conta && confirm(`Apagar a conta "${conta.name}"? Os lançamentos dela continuam.`)) void tentar(() => jarvis.financas.apagarConta(conta.id));
        return;
      }
      if (cc.classList.contains('fn-cc')) {
        filtroConta = filtroConta === id ? '' : id;
        $<HTMLSelectElement>('.fn-filtro-conta').value = filtroConta;
        raiz.querySelectorAll<HTMLElement>('.fn-cc').forEach((el) => el.classList.toggle('fn-sel', el.dataset.conta === filtroConta && filtroConta !== ''));
        desenharTabela();
      }
    }
  });

  const fc = $<HTMLFormElement>('.fn-form-conta');
  const tipoConta = fc.elements.namedItem('kind') as HTMLSelectElement;
  const avisoBanco = fc.querySelector<HTMLElement>('.fn-banco-erro')!;
  const nomeContaEl = fc.elements.namedItem('name') as HTMLInputElement;
  const atualizarBanco = () => {
    saldoCampo.hidden = tipoConta.value === 'cartao';
    $<HTMLElement>('.fn-saldo-rotulo').hidden = tipoConta.value === 'cartao';
    if (tipoConta.value !== 'conta') { avisoBanco.hidden = true; return; }
    const nome = nomeContaEl.value.trim();
    avisoBanco.hidden = !nome || bancoCompativel(nome);
  };
  tipoConta.onchange = () => {
    $<HTMLDivElement>('.fn-dias').hidden = tipoConta.value !== 'cartao';
    atualizarBanco();
  };
  nomeContaEl.addEventListener('input', atualizarBanco);
  fc.onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(fc);
    const kind = String(f.get('kind')) as ContaFin['kind'];
    const nome = String(f.get('name') ?? '');
    const banco = kind === 'conta' ? acharBanco(nome) : null;
    if (kind === 'conta' && !banco) { avisoBanco.hidden = false; return; }
    const saldo = lerCampo(saldoCampo);
    const limite = lerCampo(limiteCampo);
    const fatura = lerCampo(faturaCampo);
    const moedaConta = kind === 'cartao' ? fatura.moeda : saldo.moeda;
    void tentar(async () => {
      await jarvis.financas.salvarConta({
        name: nome, kind,
        opening_balance_cents: kind === 'cartao' ? -fatura.cents : saldo.cents,
        closing_day: Number(f.get('closing_day')) || null, due_day: Number(f.get('due_day')) || null,
        credit_limit_cents: kind === 'cartao' && limite.cents > 0 ? limite.cents : null,
        color: kind === 'cartao' ? String(f.get('color') ?? '') : null,
        currency: moedaConta,
        brand: kind === 'cartao' ? (String(f.get('brand') ?? '') || null) : null,
        bank_id: banco?.id ?? null,
      });
      fc.reset();
      zerarCampo(saldoCampo);
      zerarCampo(limiteCampo);
      zerarCampo(faturaCampo);
      $<HTMLDivElement>('.fn-dias').hidden = true;
      saldoCampo.hidden = false;
      avisoBanco.hidden = true;
      $<HTMLDetailsElement>('.fn-nova-conta').open = false;
    });
  };


  const ff = $<HTMLFormElement>('.fn-form-fixa');
  const terminaEl = ff.elements.namedItem('termina') as HTMLInputElement;
  const parcelasEl = ff.elements.namedItem('parcelas') as HTMLInputElement;
  let sincronizandoFixa = false;
  terminaEl.addEventListener('change', () => {
    if (sincronizandoFixa || !/^\d{4}-\d{2}$/.test(terminaEl.value)) return;
    const inicio = mesDe(hojeSP());
    const [a1, m1] = inicio.split('-').map(Number) as [number, number];
    const [a2, m2] = terminaEl.value.split('-').map(Number) as [number, number];
    const total = a2 * 12 + m2 - (a1 * 12 + m1) + 1;
    sincronizandoFixa = true;
    parcelasEl.value = total >= 1 && total <= 480 ? String(total) : '';
    sincronizandoFixa = false;
  });
  parcelasEl.addEventListener('input', () => {
    if (sincronizandoFixa) return;
    const n = Number(parcelasEl.value);
    if (!Number.isInteger(n) || n < 1 || n > 480) return;
    sincronizandoFixa = true;
    terminaEl.value = mesDe(somarMeses(`${mesDe(hojeSP())}-01`, n - 1));
    sincronizandoFixa = false;
  });
  ff.onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(ff);
    const lido = lerCampo(fixaCampo);
    const d = Number(f.get('day_of_month'));
    if (lido.cents <= 0) return erro('Valor inválido. Ex.: 1.500,00');
    const n = Number(f.get('parcelas'));
    const termina = String(f.get('termina') ?? '');
    let ends_on: string | null = null;
    let total_installments: number | null = null;
    if (Number.isInteger(n) && n >= 1 && n <= 480) {
      total_installments = n;
      ends_on = `${mesDe(somarMeses(`${mesDe(hojeSP())}-01`, n - 1))}-01`;
    } else if (/^\d{4}-\d{2}$/.test(termina)) {
      ends_on = `${termina}-01`;
      const inicio = mesDe(hojeSP());
      const [a1, m1] = inicio.split('-').map(Number) as [number, number];
      const [a2, m2] = termina.split('-').map(Number) as [number, number];
      const calc = a2 * 12 + m2 - (a1 * 12 + m1) + 1;
      if (calc >= 1 && calc <= 480) total_installments = calc;
    }
    void tentar(async () => {
      await jarvis.financas.salvarFixa({
        description: String(f.get('description') ?? ''), amount_cents: lido.cents, day_of_month: d,
        currency: lido.moeda, ends_on, total_installments,
      });
      ff.reset();
      zerarCampo(fixaCampo);
      $<HTMLDetailsElement>('.fn-nova-fixa').open = false;
    });
  };

  recarregar();
  return { recarregar };
}
