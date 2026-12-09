// Página "O que fazer?" por cima da aba Finanças. O modo vem do servidor.
import {
  CRITERIOS_LEIGO, NOTA_BOA, PERGUNTAS, PRAZO_IPCA, PRAZO_ROTULO, erroHumano, hojeSP,
  type AnaliseCompleta, type AtivoCarteira, type AtivoLista, type Fatia, type HistoricoDia, type Perfil, type Simulacao,
} from '@jarvis/core';
import { formatarCentavos } from './campoDinheiro';
import { jarvis } from './jarvis';
import { guiaCompra } from './guiaCompra';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const FAIXA = 'Conteúdo informativo, não é recomendação de investimento. O J.A.R.V.I.S. não tem registro na CVM e não executa ordens. A decisão é sua.';
const TERMOS = 'https://github.com/Abelouco/jarvis/blob/main/TERMOS-DE-USO.md';
const PERFIL_NOME: Record<Perfil, string> = { conservador: 'Conservador', moderado: 'Moderado', arrojado: 'Arrojado' };

function dataCurta(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

function prazoDe(f: Fatia): string {
  return f.classe === 'ipca' ? PRAZO_IPCA : PRAZO_ROTULO[f.prazo];
}

function mensagem(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e ?? '');
  if (m === 'so_dono') return 'Esta análise completa fica só na conta do dono.';
  if (m === 'sem_perfil') return 'Responda o questionário para continuar.';
  if (m === 'valor_invalido') return 'Use um valor fictício entre R$ 100,00 e R$ 10.000.000,00.';
  if (m === 'respostas_invalidas') return 'Não consegui ler o questionário. Tente de novo.';
  if (m === 'falha' || m === 'acao_invalida') return 'Não consegui carregar agora. Tente de novo.';
  return erroHumano(e);
}

function htmlCriterios(itens: { ok: boolean; explicacao: string }[]): string {
  return `<ul class="inv-criterios">${itens.map((c) =>
    `<li class="${c.ok ? 'inv-ok' : 'inv-nao'}" title="${esc(c.explicacao)}"><span aria-hidden="true">${c.ok ? '✓' : '✗'}</span> ${esc(c.explicacao)}</li>`,
  ).join('')}</ul>`;
}

function htmlDivisao(fatias: Fatia[]): string {
  const total = fatias.reduce((s, f) => s + f.valor, 0) || 1;
  const linhas = fatias.map((f) => {
    const pct = Math.max(0, Math.round((f.valor / total) * 100));
    return `<div class="inv-fatia">
      <div class="inv-fatia-nome"><b>${esc(f.nome)}</b><span>${esc(prazoDe(f))}</span></div>
      <div class="inv-trilho" title="${esc(f.nome)} ${pct}%"><i class="inv-cor-${f.classe}" style="width:${pct}%"></i></div>
      <strong>${formatarCentavos(f.valor, 'BRL')}</strong>
    </div>`;
  }).join('');
  return `<section class="inv-card"><h3>Divisão por classe</h3>${linhas}</section>`;
}

function htmlBotaoGuia(classe: AtivoCarteira['classe'], a: Pick<AtivoLista, 'ticker' | 'nome'>): string {
  const rotulo = classe === 'tesouro' ? a.nome : a.ticker;
  return `<button type="button" class="inv-guia-botao" data-inv="guia" data-classe="${classe}"
    data-ticker="${esc(a.ticker)}" data-nome="${esc(a.nome)}" aria-haspopup="dialog"
    aria-label="Como comprar? ${esc(rotulo)}">Como comprar?</button>`;
}

function htmlLista(titulo: string, itens: AtivoLista[], max: number, classe: AtivoCarteira['classe']): string {
  const corpo = itens.length
    ? itens.map((a) => `<article class="inv-item"><header><b>${esc(a.ticker)}</b> ${esc(a.nome)} <span>${a.nota}/${max}</span></header>${htmlCriterios(a.criterios)}${htmlBotaoGuia(classe, a)}</article>`).join('')
    : '<p class="inv-vazio">Nenhum ativo com nota 7 ou mais.</p>';
  return `<section class="inv-card"><h3>${esc(titulo)}</h3>${corpo}</section>`;
}

function htmlSecao(titulo: string, itens: AtivoCarteira[]): string {
  return `<h3 class="inv-secao">${esc(titulo)}</h3>${itens.map(htmlAtivo).join('')}`;
}

function htmlAtivo(a: AtivoCarteira): string {
  const selo = a.nota < NOTA_BOA ? '<span class="inv-selo">abaixo de 7</span>' : '';
  const preco = a.classe === 'tesouro'
    ? (a.minimo_cents != null ? `mínimo: ${formatarCentavos(a.minimo_cents, 'BRL')}` : 'mínimo: veja na sua corretora')
    : `1 cota = ${formatarCentavos(a.preco_cents ?? 0, 'BRL')}`;
  const linhas: string[] = [];
  if (a.cotas != null && a.cotas > 0) {
    const palavra = a.cotas === 1 ? 'cota' : 'cotas';
    linhas.push(`<p class="inv-quanto">Cabe: ${a.cotas} ${palavra} · ${formatarCentavos(a.valor_cents, 'BRL')}</p>`);
  } else if (a.classe === 'tesouro' && a.valor_cents > 0) {
    linhas.push(`<p class="inv-quanto">Cabe: ${formatarCentavos(a.valor_cents, 'BRL')}</p>`);
  }
  if (a.falta_cents > 0) {
    linhas.push(`<p class="inv-falta">Ainda não cabe: faltam ${formatarCentavos(a.falta_cents, 'BRL')}</p>`);
  }
  return `<article class="inv-card inv-ativo">
    <header><b>${esc(a.ticker)}</b> ${esc(a.nome)} <span>${a.nota}/${a.max}</span>${selo}</header>
    <p class="inv-quanto">${esc(preco)}</p>
    ${linhas.join('')}
    <p class="inv-quanto"><span>${esc(a.prazo)}</span></p>
    <p class="inv-motivo">${esc(a.motivo)}</p>
    ${htmlBotaoGuia(a.classe, a)}
    <details class="inv-crit"><summary>Critérios (${a.nota}/${a.max})</summary>${htmlCriterios(a.criterios)}</details>
  </article>`;
}

function htmlMetodo(): string {
  const bloco = (titulo: string, itens: { id: string; titulo: string; texto: string }[]) =>
    `<section class="inv-card"><h3>${esc(titulo)}</h3><ol class="inv-metodo">${itens.map((c) => `<li><b>${esc(c.titulo)}</b> ${esc(c.texto)}</li>`).join('')}</ol></section>`;
  return `<h3 class="inv-secao">Como o método funciona</h3>${bloco('Ações', CRITERIOS_LEIGO.acao)}${bloco('FIIs', CRITERIOS_LEIGO.fii)}${bloco('Tesouro', CRITERIOS_LEIGO.tesouro)}`;
}

function htmlRodape(data: string | null): string {
  let texto = 'Ainda não há dados de mercado.';
  if (data) {
    const dia = dataCurta(data);
    texto = data === hojeSP()
      ? `Dados de ${dia} às 21:00`
      : `Dados de ${dia} (a atualização de hoje ainda não chegou)`;
  }
  return `<footer class="inv-rodape"><span>${esc(texto)}</span></footer>`;
}

export function ligarInvestimentos(raiz: HTMLElement): void {
  if (!raiz.querySelector<HTMLElement>('.fn')) return;
  // Popup: fundo desfocado no <body> (fora da aba, para nenhum transform da aba prender o position: fixed).
  const fundo = document.createElement('div');
  fundo.className = 'inv-fundo';
  const painel = document.createElement('section');
  painel.className = 'inv';
  painel.setAttribute('role', 'dialog');
  painel.setAttribute('aria-modal', 'true');
  painel.setAttribute('aria-label', 'O que fazer?');
  painel.innerHTML = `
    <header class="inv-topo"><h2 class="inv-titulo">O que fazer?</h2><button type="button" class="inv-x" data-inv="fechar" aria-label="Fechar">×</button></header>
    <div class="inv-faixa" role="note"><p>${esc(FAIXA)}</p><a href="${TERMOS}" target="_blank" rel="noreferrer">Termos de uso</a></div>
    <p class="inv-erro" hidden></p>
    <div class="inv-corpo"></div>`;
  const guia = document.createElement('dialog');
  guia.className = 'inv-guia';
  guia.setAttribute('aria-label', 'Como comprar?');
  painel.append(guia);
  fundo.append(painel);

  function abrirGuia(el: HTMLElement) {
    const { classe, ticker, nome } = el.dataset;
    if ((classe !== 'acao' && classe !== 'fii' && classe !== 'tesouro') || !ticker || !nome || guia.open) return;
    const dados = guiaCompra(classe, { ticker, nome });
    const ativo = classe === 'tesouro' ? nome : `${ticker} · ${nome}`;
    guia.innerHTML = `
      <header class="inv-guia-topo">
        <div><h3>Como comprar?</h3><p>${esc(ativo)}</p></div>
        <button type="button" class="inv-x" data-guia-fechar aria-label="Fechar guia" autofocus>×</button>
      </header>
      <div class="inv-guia-corpo">
        <p class="inv-guia-aviso" role="note">${esc(dados.aviso)}</p>
        <ol>${dados.passos.map((p) => `<li><strong>${esc(p.titulo)}</strong><p>${esc(p.texto)}</p></li>`).join('')}</ol>
        <p class="inv-guia-fonte"><a href="${esc(dados.fonte.url)}" target="_blank" rel="noopener noreferrer">${esc(dados.fonte.rotulo)}</a></p>
      </div>`;
    guia.showModal();
  }

  guia.addEventListener('click', (e) => {
    if (e.target === guia || (e.target instanceof Element && e.target.closest('[data-guia-fechar]'))) guia.close();
  });
  const corpo = painel.querySelector<HTMLElement>('.inv-corpo')!;
  const erroEl = painel.querySelector<HTMLParagraphElement>('.inv-erro')!;
  let aberta = false;
  let vigia = 0;
  let saida = 0;
  let refazendo = false;
  let indice = 0;
  let respostas: Record<string, string> = {};
  let modoAtual: 'completo' | 'educativo' = 'educativo';
  let perfilAtual: Perfil | null = null;

  const erro = (t: string) => {
    erroEl.textContent = t;
    erroEl.hidden = !t;
  };

  function fechar() {
    if (!aberta) return;
    aberta = false;
    if (guia.open) guia.close();
    refazendo = false;
    window.clearInterval(vigia);
    fundo.classList.remove('inv-aberto');
    fundo.classList.add('inv-saindo');
    const sumir = () => { fundo.classList.remove('inv-saindo'); fundo.remove(); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) sumir();
    else saida = window.setTimeout(sumir, 420);
  }

  // Clique no fundo (fora do popup) fecha.
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });

  function abrir() {
    if (aberta) return;
    aberta = true;
    window.clearTimeout(saida);
    // A animação nasce do botão: o centro dele vira a origem do círculo que se abre.
    const b = raiz.querySelector<HTMLElement>('.fn-oque')?.getBoundingClientRect();
    fundo.classList.remove('inv-saindo', 'inv-aberto');
    document.body.append(fundo);
    painel.scrollTop = 0;
    const p = painel.getBoundingClientRect();
    const ox = b ? b.left + b.width / 2 : p.left + p.width / 2;
    const oy = b ? b.top + b.height / 2 : p.top;
    fundo.style.setProperty('--inv-cx', `${Math.round(ox - p.left)}px`);
    fundo.style.setProperty('--inv-cy', `${Math.round(oy - p.top)}px`);
    void fundo.offsetWidth;
    fundo.classList.add('inv-aberto');
    painel.querySelector<HTMLElement>('.inv-x')?.focus({ preventScroll: true });
    // Trocou de aba com o popup aberto: fecha junto.
    vigia = window.setInterval(() => { if (!raiz.isConnected) fechar(); }, 500);
    void carregar();
  }

  function perfilHtml(): string {
    if (!perfilAtual) return '';
    return `<section class="inv-card inv-perfil"><p>Perfil atual: <b>${esc(PERFIL_NOME[perfilAtual])}</b></p><button type="button" data-inv="refazer">Refazer perfil</button></section>`;
  }

  function desenharQuestionario() {
    const p = PERGUNTAS[indice];
    if (!p) return;
    const pct = Math.round(((indice + 1) / PERGUNTAS.length) * 100);
    corpo.innerHTML = `${perfilHtml()}<section class="inv-card inv-quiz">
      <div class="inv-progresso" aria-hidden="true"><i style="width:${pct}%"></i></div>
      <p class="inv-passo">Pergunta ${indice + 1} de ${PERGUNTAS.length}</p>
      <h3>${esc(p.texto)}</h3>
      <div class="inv-alts">${p.alternativas.map((a) => `<button type="button" data-inv="resp" data-id="${esc(a.id)}">${esc(a.texto)}</button>`).join('')}</div>
      ${indice > 0 ? '<button type="button" class="inv-secundario" data-inv="anterior">Anterior</button>' : ''}
    </section>`;
  }

  function desenharEducativo(sim: Simulacao | null, valorDigitado = 0) {
    corpo.innerHTML = `${perfilHtml()}
      <section class="inv-card">
        <label class="inv-valor-campo">Valor fictício para simular
          <input class="inv-ficticio" inputmode="numeric" autocomplete="off" placeholder="R$ 0,00" aria-label="Valor fictício para simular" />
        </label>
        <button type="button" class="inv-primario" data-inv="simular">Simular</button>
      </section>
      ${sim ? htmlDivisao(sim.divisao) : ''}
      ${sim ? `<h3 class="inv-secao">Cumprem os critérios do método</h3>${htmlLista('Ações', sim.listas.acoes, 10, 'acao')}${htmlLista('FIIs', sim.listas.fiis, 8, 'fii')}${htmlLista('Tesouro', sim.listas.tesouro, 10, 'tesouro')}${htmlRodape(sim.data_dados)}` : ''}
      ${htmlMetodo()}`;
    ligarMascara(corpo.querySelector<HTMLInputElement>('.inv-ficticio'), valorDigitado);
  }

  async function desenharCompleto(analise: AnaliseCompleta, dias: HistoricoDia[]) {
    const base = analise.base;
    const hist = dias.length
      ? dias.map((d) => `<li><span>${esc(dataCurta(d.dia))}/${d.dia.slice(0, 4)}</span><b>${formatarCentavos(d.base_cents, 'BRL')}</b></li>`).join('')
      : '<li>Nenhum dia gravado.</li>';
    const daClasse = (c: AtivoCarteira['classe']) => analise.ativos.filter((a) => a.classe === c);
    corpo.innerHTML = `${perfilHtml()}
      <section class="inv-card"><h3>Base</h3>
        <ul class="inv-base">
          <li><span>Saldo em contas</span><b>${formatarCentavos(base.saldo, 'BRL')}</b></li>
        </ul>
        <p class="inv-falta">As possibilidades usam o saldo inteiro.</p>
      </section>
      ${htmlDivisao(analise.divisao)}
      ${htmlSecao('Tesouro Direto', daClasse('tesouro'))}
      ${htmlSecao('FIIs', daClasse('fii'))}
      ${htmlSecao('Ações', daClasse('acao'))}
      <footer class="inv-rodape"><span>${esc(textoDados(analise.data_dados))}</span><button type="button" data-inv="atualizar">Atualizar</button></footer>
      <details class="inv-hist"><summary>Histórico</summary><ul>${hist}</ul></details>`;
  }

  function textoDados(data: string | null): string {
    if (!data) return 'Ainda não há dados de mercado.';
    const dia = dataCurta(data);
    return data === hojeSP() ? `Dados de ${dia} às 21:00` : `Dados de ${dia} (a atualização de hoje ainda não chegou)`;
  }

  async function carregar() {
    erro('');
    corpo.innerHTML = '<p class="inv-espera">Carregando…</p>';
    try {
      modoAtual = (await jarvis.investimentos.modo()).modo;
      const salvo = await jarvis.investimentos.perfil();
      perfilAtual = salvo?.perfil ?? null;
      if (!perfilAtual || refazendo) {
        if (!refazendo) { indice = 0; respostas = {}; }
        desenharQuestionario();
        return;
      }
      if (modoAtual === 'completo') {
        const [analise, hist] = await Promise.all([jarvis.investimentos.analisar(), jarvis.investimentos.historico()]);
        await desenharCompleto(analise, hist.dias ?? []);
      } else desenharEducativo(null);
    } catch (e) {
      corpo.innerHTML = perfilAtual ? perfilHtml() : '';
      erro(mensagem(e));
    }
  }

  painel.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-inv]');
    if (!el) return;
    const acao = el.dataset.inv;
    if (acao === 'fechar') fechar();
    else if (acao === 'guia') abrirGuia(el);
    else if (acao === 'anterior' && indice > 0) { indice -= 1; desenharQuestionario(); }
    else if (acao === 'refazer') {
      refazendo = true;
      indice = 0;
      respostas = {};
      desenharQuestionario();
    } else if (acao === 'resp') {
      const p = PERGUNTAS[indice];
      const id = el.dataset.id;
      if (!p || !id) return;
      respostas[p.id] = id;
      indice += 1;
      if (indice < PERGUNTAS.length) desenharQuestionario();
      else void salvarQuestionario();
    } else if (acao === 'simular') void simular();
    else if (acao === 'atualizar') void atualizar();
  });

  async function salvarQuestionario() {
    erro('');
    corpo.innerHTML = '<p class="inv-espera">Carregando…</p>';
    try {
      const r = await jarvis.investimentos.salvarPerfil(respostas);
      perfilAtual = r.perfil;
      refazendo = false;
      indice = 0;
      await carregar();
    } catch (e) {
      erro(mensagem(e));
      indice = Math.max(0, PERGUNTAS.length - 1);
      desenharQuestionario();
    }
  }

  async function simular() {
    const input = corpo.querySelector<HTMLInputElement>('.inv-ficticio');
    const cents = Number(input?.dataset.cents ?? '0');
    if (!Number.isInteger(cents) || cents < 10_000 || cents > 1_000_000_000) {
      erro('Use um valor fictício entre R$ 100,00 e R$ 10.000.000,00.');
      return;
    }
    erro('');
    const botao = corpo.querySelector<HTMLButtonElement>('[data-inv="simular"]');
    if (botao) botao.disabled = true;
    try {
      const sim = await jarvis.investimentos.simular(cents);
      desenharEducativo(sim, cents);
    } catch (e) {
      if (botao) botao.disabled = false;
      erro(mensagem(e));
    }
  }

  async function atualizar() {
    erro('');
    corpo.innerHTML = '<p class="inv-espera">Carregando…</p>';
    try {
      const [analise, hist] = await Promise.all([jarvis.investimentos.analisar(true), jarvis.investimentos.historico()]);
      await desenharCompleto(analise, hist.dias ?? []);
    } catch (e) {
      erro(mensagem(e));
    }
  }

  raiz.addEventListener('click', (e) => {
    if (!(e.target as HTMLElement).closest('.fn-oque')) return;
    e.preventDefault();
    abrir();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !aberta || e.defaultPrevented) return;
    if (guia.open || document.querySelector('.md-fundo')) return;
    e.preventDefault();
    fechar();
  });
}

function ligarMascara(input: HTMLInputElement | null, inicial = 0) {
  if (!input) return;
  let cents = inicial > 0 ? inicial : 0;
  let mexeu = inicial > 0;
  const pintar = () => {
    input.value = mexeu ? formatarCentavos(cents, 'BRL') : '';
    input.dataset.cents = mexeu ? String(cents) : '0';
  };
  input.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key >= '0' && e.key <= '9') {
      e.preventDefault();
      const prox = cents * 10 + Number(e.key);
      if (prox <= 1_000_000_000) { cents = prox; mexeu = true; pintar(); }
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      cents = Math.floor(cents / 10);
      mexeu = cents > 0;
      pintar();
    } else if (e.key === 'Delete') {
      e.preventDefault();
      cents = 0;
      mexeu = false;
      pintar();
    } else if (e.key.length === 1) e.preventDefault();
  });
  input.addEventListener('paste', (e) => {
    e.preventDefault();
    const digitos = (e.clipboardData?.getData('text') ?? '').replace(/\D/g, '').slice(0, 12);
    if (!digitos) return;
    const n = Number(digitos);
    if (Number.isInteger(n) && n <= 1_000_000_000) { cents = n; mexeu = n > 0; pintar(); }
  });
  pintar();
}
