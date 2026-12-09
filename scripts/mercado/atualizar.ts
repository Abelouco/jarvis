// Atualização diária do mercado. Roda na GitHub Action (Node 20).
// Segredos só por variável de ambiente. O log imprime contagens, nunca chave.
import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import {
  METODO, notaAcao, notaFii, notaTesouro,
  type IndicadoresAcao, type IndicadoresFii,
} from './regras.ts';

const URL_BASE = process.env.SUPABASE_URL ?? '';
const CHAVE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const BRAPI = process.env.BRAPI_TOKEN ?? '';

interface ItemUni {
  ticker: string;
  nome: string;
  setor: string;
  cnpj?: string;
  tipo_fii?: 'tijolo' | 'papel' | null;
}

interface Universo {
  acoes: ItemUni[];
  fiis: ItemUni[];
}

interface Ind {
  ticker: string;
  data: string;
  preco_cents: number | null;
  liquidez_cents: number | null;
  pl: number | null;
  pvp: number | null;
  dy: number | null;
  roe: number | null;
  margem: number | null;
  divida_ebitda: number | null;
  anos_lucro: number | null;
  crescimento_lucro: number | null;
  cotistas: number | null;
  pl_cents: number | null;
  anos_bolsa: number | null;
  anos_existencia: number | null;
  rendimentos_12m: boolean | null;
  imoveis: number | null;
  calote: boolean | null;
  tipo_fii: string | null;
  taxa: number | null;
  taxa_media_5a: number | null;
  vencimento: string | null;
  valor_minimo_cents: number | null;
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

function hojeSP(base = new Date()): string {
  return base.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

function ehSegundaSP(base = new Date()): boolean {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short' }).format(base) === 'Mon';
}

function norm(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function cab(s: string): string {
  return norm(s).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function cnpjDe(s: string | undefined): string {
  return (s ?? '').replace(/\D/g, '');
}

function numero(s: string | undefined): number | null {
  const t = (s ?? '').trim();
  if (!t || t === '-' || /^n\/?a$/i.test(t)) return null;
  let x = t.replace(/\s/g, '').replace('%', '');
  if (x.includes(',') && x.includes('.')) {
    x = x.lastIndexOf(',') > x.lastIndexOf('.') ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '');
  } else if (x.includes(',')) x = x.replace(',', '.');
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
}

function dataISO(s: string | undefined): string | null {
  const t = (s ?? '').trim();
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  return null;
}

function somarAnos(data: string, anos: number): string {
  const [y, m, d] = data.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y + anos, (m ?? 1) - 1, d ?? 1));
  return dt.toISOString().slice(0, 10);
}

function exigir(nome: string, valor: string) {
  if (!valor.trim()) throw new Error(`Falta o secret ${nome}`);
}

function lerUniverso(): { acoes: ItemUni[]; fiis: ItemUni[] } {
  const uni = JSON.parse(readFileSync(new URL('./universo.json', import.meta.url), 'utf8')) as Universo;
  const acoes = uni.acoes ?? [];
  const fiis = uni.fiis ?? [];
  const total = acoes.length + fiis.length;
  if (total > 160) throw new Error(`Universo com ${total} tickers; o limite da Action é 160.`);
  const vistos = new Set<string>();
  for (const item of [...acoes, ...fiis]) {
    const ticker = item.ticker.trim().toUpperCase();
    if (vistos.has(ticker)) throw new Error(`Ticker repetido no universo: ${ticker}`);
    vistos.add(ticker);
    item.ticker = ticker;
  }
  return { acoes, fiis };
}

async function baixar(url: string, ms = 60_000): Promise<Response> {
  return fetch(url, { signal: AbortSignal.timeout(ms) });
}

async function gravar(tabela: string, linhas: unknown[], conflito: string) {
  for (let i = 0; i < linhas.length; i += 200) {
    // Mesma chave duas vezes no lote quebra o ON CONFLICT (erro 21000): fica a última.
    const unicas = new Map<string, Record<string, unknown>>();
    for (const l of linhas.slice(i, i + 200) as Record<string, unknown>[]) unicas.set(conflito.split(',').map((k) => String(l[k])).join('|'), l);
    const cru = [...unicas.values()];
    if (!cru.length) continue;
    // O PostgREST exige as mesmas chaves em todas as linhas do lote (erro PGRST102):
    // a chave que falta numa linha vai como null (undefined some no JSON).
    const chaves = [...new Set(cru.flatMap((l) => Object.keys(l)))];
    const lote = cru.map((l) => Object.fromEntries(chaves.map((k) => [k, l[k] === undefined ? null : l[k]])));
    const r = await fetch(`${URL_BASE}/rest/v1/${tabela}?on_conflict=${encodeURIComponent(conflito)}`, {
      method: 'POST',
      headers: {
        apikey: CHAVE,
        Authorization: `Bearer ${CHAVE}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(lote),
    });
    if (!r.ok) {
      const t = await r.text();
      throw new Error(`gravação em ${tabela} falhou (${r.status}): ${t.slice(0, 180)}`);
    }
  }
}

async function ler<T>(caminho: string): Promise<T> {
  const r = await fetch(`${URL_BASE}/rest/v1/${caminho}`, {
    headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}` },
  });
  if (!r.ok) throw new Error(`leitura de ${caminho.split('?')[0]} falhou (${r.status})`);
  return await r.json() as T;
}

function indVazio(ticker: string, data: string): Ind {
  return {
    ticker, data,
    preco_cents: null, liquidez_cents: null, pl: null, pvp: null, dy: null,
    roe: null, margem: null, divida_ebitda: null, anos_lucro: null, crescimento_lucro: null,
    cotistas: null, pl_cents: null, anos_bolsa: null, anos_existencia: null,
    rendimentos_12m: null, imoveis: null, calote: null, tipo_fii: null,
    taxa: null, taxa_media_5a: null, vencimento: null, valor_minimo_cents: null,
  };
}

async function macro(hoje: string): Promise<Record<string, number | null>> {
  const saida: Record<string, number | null> = {
    selic: null, cdi: null, ipca_12m: null, ipca_esperado: null, selic_esperada: null,
  };
  try {
    const selic = await baixar(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json`);
    if (selic.ok) {
      const j = await selic.json() as { valor: string }[];
      saida.selic = numero(j[0]?.valor);
    }
  } catch { /* segue sem esta série */ }
  try {
    const cdi = await baixar(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados/ultimos/1?formato=json`);
    if (cdi.ok) {
      const j = await cdi.json() as { valor: string }[];
      const v = numero(j[0]?.valor);
      // A série 12 é a taxa diária. Abaixo de 1, vira taxa ao ano (252 dias úteis).
      saida.cdi = v == null ? null : v < 1 ? ((1 + v / 100) ** 252 - 1) * 100 : v;
    }
  } catch { /* segue */ }
  try {
    const ipca = await baixar(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados/ultimos/12?formato=json`);
    if (ipca.ok) {
      const j = await ipca.json() as { valor: string }[];
      let acc = 1;
      let n = 0;
      for (const p of j) {
        const v = numero(p.valor);
        if (v == null) continue;
        acc *= 1 + v / 100;
        n += 1;
      }
      saida.ipca_12m = n ? (acc - 1) * 100 : null;
    }
  } catch { /* segue */ }
  try {
    const r = await baixar(`https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoInflacao12Meses?$top=5&$filter=${encodeURIComponent("Indicador eq 'IPCA'")}&$orderby=Data%20desc&$format=json`);
    if (r.ok) {
      const j = await r.json() as { value?: { Mediana?: number }[] };
      const n = Number(j.value?.[0]?.Mediana);
      saida.ipca_esperado = Number.isFinite(n) ? n : null;
    }
  } catch { /* segue */ }
  try {
    const r = await baixar(`https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoTop5Mensais?$top=80&$filter=${encodeURIComponent("Indicador eq 'Selic'")}&$orderby=Data%20desc&$format=json`);
    if (r.ok) {
      const j = await r.json() as { value?: { Data?: string; DataReferencia?: string; Mediana?: number }[] };
      const rows = j.value ?? [];
      const data = rows[0]?.Data;
      const doDia = rows.filter((x) => x.Data === data);
      const alvoAno = Number(hoje.slice(0, 4));
      const alvoMes = Number(hoje.slice(5, 7)) + 12;
      const alvo = `${alvoAno + Math.floor((alvoMes - 1) / 12)}-${String(((alvoMes - 1) % 12) + 1).padStart(2, '0')}`;
      let melhor = doDia[0];
      let dist = 99;
      for (const row of doDia) {
        const ref = String(row.DataReferencia ?? '');
        const d = Math.abs((Number(ref.slice(0, 4)) * 12 + Number(ref.slice(5, 7))) - (Number(alvo.slice(0, 4)) * 12 + Number(alvo.slice(5, 7))));
        if (Number.isFinite(d) && d < dist) { dist = d; melhor = row; }
      }
      const n = Number(melhor?.Mediana);
      saida.selic_esperada = Number.isFinite(n) ? n : null;
    }
  } catch { /* segue */ }
  return saida;
}

function linhasCsv(texto: string): string[][] {
  const limpo = texto.replace(/^\uFEFF/, '');
  const primeira = limpo.split(/\r?\n/, 1)[0] ?? '';
  const sep = primeira.split(';').length >= primeira.split(',').length ? ';' : ',';
  const linhas: string[][] = [];
  let celula = '';
  let linha: string[] = [];
  let aspas = false;
  for (let i = 0; i < limpo.length; i++) {
    const ch = limpo[i] ?? '';
    if (aspas) {
      if (ch === '"') {
        if (limpo[i + 1] === '"') { celula += '"'; i += 1; }
        else aspas = false;
      } else celula += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === sep) { linha.push(celula); celula = ''; }
    else if (ch === '\n') { linha.push(celula); linhas.push(linha); linha = []; celula = ''; }
    else if (ch !== '\r') celula += ch;
  }
  if (celula.length || linha.length) { linha.push(celula); linhas.push(linha); }
  return linhas.filter((l) => l.some((c) => c.trim()));
}

function tabela(texto: string): Record<string, string>[] {
  const linhas = linhasCsv(texto);
  if (!linhas.length) return [];
  const head = (linhas[0] ?? []).map((c) => cab(c));
  const saida: Record<string, string>[] = [];
  for (const l of linhas.slice(1)) {
    const o: Record<string, string> = {};
    head.forEach((c, i) => { if (c) o[c] = (l[i] ?? '').trim(); });
    saida.push(o);
  }
  return saida;
}

function achar(row: Record<string, string>, ...nomes: string[]): string | undefined {
  for (const n of nomes) if (row[n]) return row[n];
  for (const [k, v] of Object.entries(row)) {
    if (nomes.some((n) => k === n || k.endsWith(n) || k.includes(n))) return v;
  }
  return undefined;
}

async function tesouro(hoje: string, inds: Map<string, Ind>, ativos: { ticker: string; tipo: string; nome: string; setor: string; segmento: string | null }[]) {
  const urls = [
    'https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv',
  ];
  let texto = '';
  try {
    const api = await baixar('https://www.tesourotransparente.gov.br/ckan/api/3/action/package_show?id=df56aa42-484a-4a59-8184-7676580c81e3', 40_000);
    if (api.ok) {
      const j = await api.json() as { result?: { resources?: { url?: string; name?: string; format?: string }[] } };
      const rec = (j.result?.resources ?? []).find((r) => /csv/i.test(r.format ?? '') || /preco|taxa/i.test(r.name ?? '') || /csv/i.test(r.url ?? ''));
      if (rec?.url) urls.unshift(rec.url);
    }
  } catch { /* tenta a URL conhecida */ }
  for (const url of urls) {
    try {
      const r = await baixar(url, 120_000);
      if (!r.ok) continue;
      texto = await r.text();
      if (texto.length > 1000) break;
    } catch { /* próxima */ }
  }
  if (!texto) return 0;
  const linhas = linhasCsv(texto);
  if (linhas.length < 2) return 0;
  const head = (linhas[0] ?? []).map((c) => cab(c));
  const col = (...nomes: string[]) => head.findIndex((h) => nomes.some((n) => h === n || h.includes(n)));
  const iTipo = col('tipo_titulo', 'tipo');
  const iVenc = col('data_vencimento', 'vencimento');
  const iBase = col('data_base', 'data_referencia');
  const iTaxa = col('taxa_compra', 'taxa');
  const iPu = col('pu_compra', 'pu_base', 'preco');
  const iMin = col('valor_minimo', 'investimento_minimo');
  if (iTipo < 0 || iBase < 0) return 0;
  const limite = somarAnos(hoje, -5);
  const ultimo = new Map<string, { data: string; taxa: number | null; pu: number | null; min: number | null; tipo: string; venc: string | null }>();
  const taxas5 = new Map<string, number[]>();
  const todasIpca: number[] = [];
  for (const l of linhas.slice(1)) {
    const tipo = (l[iTipo] ?? '').trim();
    if (!tipo) continue;
    const base = dataISO(l[iBase]);
    if (!base) continue;
    const venc = iVenc >= 0 ? dataISO(l[iVenc]) : null;
    const taxa = iTaxa >= 0 ? numero(l[iTaxa]) : null;
    const pu = iPu >= 0 ? numero(l[iPu]) : null;
    const min = iMin >= 0 ? numero(l[iMin]) : null;
    const chave = `${norm(tipo)}|${venc ?? ''}`;
    const ja = ultimo.get(chave);
    if (!ja || base > ja.data) ultimo.set(chave, { data: base, taxa, pu, min, tipo, venc });
    if (norm(tipo).includes('ipca') && base >= limite && taxa != null) {
      const arr = taxas5.get(chave) ?? [];
      arr.push(taxa);
      taxas5.set(chave, arr);
      todasIpca.push(taxa);
    }
  }
  const mediaGeral = todasIpca.length ? todasIpca.reduce((s, n) => s + n, 0) / todasIpca.length : null;
  let n = 0;
  for (const [chave, u] of ultimo) {
    if (u.data < somarAnos(hoje, -1)) continue;
    // Renda+ e Educa+ pagam em parcelas mensais por anos: não entram nas possibilidades.
    if (/renda|educa/.test(norm(u.tipo))) continue;
    const classe = norm(u.tipo).includes('selic') ? 'Selic' : norm(u.tipo).includes('ipca') ? 'IPCA+' : norm(u.tipo).includes('prefix') ? 'Prefixado' : 'Tesouro';
    // O ticker leva o tipo inteiro: "IPCA+" e "IPCA+ com Juros Semestrais" do mesmo vencimento são títulos diferentes.
    const slug = `${norm(u.tipo).replace(/^tesouro\s*/, '')}-${(u.venc ?? 's/venc').slice(0, 10)}`.replace(/[^A-Za-z0-9+.-]+/g, '-').replace(/-+/g, '-');
    const ticker = `TESOURO-${slug}`.slice(0, 60);
    const amostras = taxas5.get(chave) ?? [];
    const media = amostras.length >= 20 ? amostras.reduce((s, x) => s + x, 0) / amostras.length : mediaGeral;
    const row = inds.get(ticker) ?? indVazio(ticker, hoje);
    row.preco_cents = u.pu != null ? Math.round(u.pu * 100) : row.preco_cents;
    row.taxa = u.taxa;
    row.taxa_media_5a = media;
    row.vencimento = u.venc;
    row.valor_minimo_cents = u.min != null ? Math.round(u.min * 100) : null;
    inds.set(ticker, row);
    ativos.push({ ticker, tipo: 'tesouro', nome: `${u.tipo}${u.venc ? ' ' + u.venc.split('-').reverse().join('/') : ''}`, setor: classe, segmento: classe, ativo: true });
    n += 1;
  }
  return n;
}

async function brapi(itens: ItemUni[], hoje: string, inds: Map<string, Ind>) {
  let cotacoes = 0;
  let falhas = 0;
  for (const item of itens) {
    const url = `https://brapi.dev/api/quote/${encodeURIComponent(item.ticker)}?token=${encodeURIComponent(BRAPI)}`;
    let status = 0;
    try {
      const r = await baixar(url, 25_000);
      status = r.status;
      if (r.status === 429) {
        console.log(`${cotacoes} cotações, ${falhas} falhas (parada no limite)`);
        return { cotacoes, falhas };
      }
      if (!r.ok) { falhas += 1; await dormir(300); continue; }
      const j = await r.json() as { results?: Record<string, unknown>[] };
      const q = j.results?.[0];
      if (!q) { falhas += 1; await dormir(300); continue; }
      const preco = Number(q.regularMarketPrice);
      if (!Number.isFinite(preco) || preco <= 0) { falhas += 1; await dormir(300); continue; }
      const vol = Number(q.averageDailyVolume3Month ?? q.averageDailyVolume10Day ?? q.regularMarketVolume);
      const row = inds.get(item.ticker) ?? indVazio(item.ticker, hoje);
      row.preco_cents = Math.round(preco * 100);
      row.liquidez_cents = Number.isFinite(vol) && vol > 0 ? Math.round(vol * preco * 100) : null;
      const pl = Number(q.priceEarnings);
      const pvp = Number(q.priceToBook);
      row.pl = Number.isFinite(pl) ? pl : null;
      row.pvp = Number.isFinite(pvp) ? pvp : null;
      const dy = Number(q.dividendYield ?? q.dividendsYield);
      row.dy = !Number.isFinite(dy) ? null : dy > 0 && dy <= 1 ? dy * 100 : dy;
      if (item.tipo_fii) row.tipo_fii = item.tipo_fii;
      inds.set(item.ticker, row);
      cotacoes += 1;
    } catch {
      falhas += 1;
      if (status === 429) {
        console.log(`${cotacoes} cotações, ${falhas} falhas (parada no limite)`);
        return { cotacoes, falhas };
      }
    }
    await dormir(300);
  }
  console.log(`${cotacoes} cotações, ${falhas} falhas`);
  return { cotacoes, falhas };
}

function decodificar(u8: Uint8Array): string {
  const utf = new TextDecoder('utf-8', { fatal: false }).decode(u8);
  return utf.includes('\uFFFD') ? new TextDecoder('latin1').decode(u8) : utf;
}

interface AnoFund {
  lucro: number | null;
  receita: number | null;
  pl: number | null;
  caixa: number | null;
  divida: number | null;
  ebit: number | null;
  depreciacao: number | null;
}

function anoDe(map: Map<string, Map<number, AnoFund>>, cnpj: string, ano: number): AnoFund {
  let porAno = map.get(cnpj);
  if (!porAno) { porAno = new Map(); map.set(cnpj, porAno); }
  let f = porAno.get(ano);
  if (!f) {
    f = { lucro: null, receita: null, pl: null, caixa: null, divida: null, ebit: null, depreciacao: null };
    porAno.set(ano, f);
  }
  return f;
}

function escalaDe(row: Record<string, string>): number {
  const e = norm(achar(row, 'escala_moeda', 'escala') ?? '');
  return e.includes('mil') ? 1000 : 1;
}

async function zipCvm(url: string): Promise<Record<string, Uint8Array> | null> {
  try {
    const r = await baixar(url, 180_000);
    if (r.status === 404) return null;
    if (!r.ok) return null;
    return unzipSync(new Uint8Array(await r.arrayBuffer()));
  } catch {
    return null;
  }
}

function arquivosDemonstracao(zip: Record<string, Uint8Array>, qual: 'DRE' | 'BPA' | 'BPP'): Uint8Array[] {
  const nomes = Object.keys(zip);
  const con = nomes.filter((n) => new RegExp(`${qual}_con`, 'i').test(n) && n.toLowerCase().endsWith('.csv'));
  const escolhidos = con.length ? con : nomes.filter((n) => new RegExp(`${qual}`, 'i').test(n) && n.toLowerCase().endsWith('.csv') && !/con/i.test(n));
  return escolhidos.map((n) => zip[n]).filter((u): u is Uint8Array => !!u);
}

async function cvmFundamentos(hoje: string, porCnpj: Map<string, string>, fund: Map<string, Map<number, AnoFund>>) {
  const ano = Number(hoje.slice(0, 4));
  const cnpjs = new Set(porCnpj.keys());
  let arquivos = 0;
  for (let y = ano; y >= ano - 5; y--) {
    const zip = await zipCvm(`https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_${y}.zip`);
    if (!zip) continue;
    arquivos += 1;
    lerDemonstracoes(zip, cnpjs, fund, true);
  }
  for (let y = ano; y >= ano - 1; y--) {
    const zip = await zipCvm(`https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/ITR/DADOS/itr_cia_aberta_${y}.zip`);
    if (!zip) continue;
    arquivos += 1;
    lerDemonstracoes(zip, cnpjs, fund, false);
  }
  return arquivos;
}

function lerDemonstracoes(zip: Record<string, Uint8Array>, cnpjs: Set<string>, fund: Map<string, Map<number, AnoFund>>, anual: boolean) {
  const grupos: ['DRE' | 'BPA' | 'BPP', (f: AnoFund, conta: string, desc: string, valor: number) => void][] = [
    ['DRE', (f, conta, desc, valor) => {
      if (conta === '3.11' || desc.startsWith('lucro/prejuizo consolidado') || desc.startsWith('lucro ou prejuizo consolidado')) f.lucro = valor;
      else if (conta === '3.01') f.receita = valor;
      else if (conta === '3.05') f.ebit = valor;
      else if (desc.includes('depreciacao') || desc.includes('amortizacao')) f.depreciacao = (f.depreciacao ?? 0) + Math.abs(valor);
    }],
    ['BPA', (f, conta, desc, valor) => {
      if (conta === '1.01.01' || (desc.includes('caixa') && desc.includes('equivalent'))) f.caixa = valor;
    }],
    ['BPP', (f, conta, desc, valor) => {
      if (conta === '2.03') f.pl = valor;
      else if ((conta === '2.01.04' || conta === '2.02.01') && desc.includes('emprestimo')) f.divida = (f.divida ?? 0) + valor;
    }],
  ];
  for (const [qual, aplicar] of grupos) {
    for (const u8 of arquivosDemonstracao(zip, qual)) {
      for (const row of tabela(decodificar(u8))) {
        const cnpj = cnpjDe(achar(row, 'cnpj_cia', 'cnpj'));
        if (!cnpjs.has(cnpj)) continue;
        const ordem = norm(achar(row, 'ordem_exerc') ?? '');
        if (ordem && (!ordem.includes('ultimo') || ordem.includes('penultimo'))) continue;
        const fim = dataISO(achar(row, 'dt_fim_exerc', 'dt_refer'));
        if (!fim) continue;
        if (!anual && !fim.endsWith('-12-31') && Number(fim.slice(5, 7)) !== 12) continue;
        const valorBruto = numero(achar(row, 'vl_conta'));
        if (valorBruto == null) continue;
        const valor = valorBruto * escalaDe(row);
        const conta = (achar(row, 'cd_conta') ?? '').trim();
        const desc = norm(achar(row, 'ds_conta') ?? '');
        const f = anoDe(fund, cnpj, Number(fim.slice(0, 4)));
        if (!anual && f.lucro != null && qual === 'DRE' && conta === '3.11') continue;
        aplicar(f, conta, desc, valor);
      }
    }
  }
}

function aplicarFundamentos(hoje: string, itens: ItemUni[], fund: Map<string, Map<number, AnoFund>>, inds: Map<string, Ind>) {
  const ano = Number(hoje.slice(0, 4));
  for (const item of itens) {
    const cnpj = cnpjDe(item.cnpj);
    const porAno = cnpj ? fund.get(cnpj) : undefined;
    if (!porAno) continue;
    const anos = [...porAno.keys()].filter((y) => y <= ano).sort((a, b) => a - b).slice(-5);
    if (!anos.length) continue;
    const row = inds.get(item.ticker) ?? indVazio(item.ticker, hoje);
    const lucros = anos.map((y) => porAno.get(y)?.lucro).filter((v): v is number => v != null);
    const ult = porAno.get(anos[anos.length - 1] ?? 0);
    if (lucros.length) row.anos_lucro = lucros.filter((v) => v > 0).length === 5 && lucros.length >= 5 ? 5 : lucros.filter((v) => v > 0).length;
    const primeiro = lucros[0];
    const ultimo = lucros[lucros.length - 1];
    if (lucros.length >= 5 && primeiro != null && ultimo != null && primeiro > 0 && ultimo > 0) {
      row.crescimento_lucro = (Math.pow(ultimo / primeiro, 1 / (lucros.length - 1)) - 1) * 100;
    }
    const roes: number[] = [];
    for (const y of anos) {
      const f = porAno.get(y);
      if (f?.lucro != null && f.pl != null && f.pl > 0) roes.push((f.lucro / f.pl) * 100);
    }
    if (roes.length) row.roe = roes.reduce((s, n) => s + n, 0) / roes.length;
    if (ult?.lucro != null && ult.receita != null && ult.receita > 0) row.margem = (ult.lucro / ult.receita) * 100;
    if (ult?.divida != null && ult.ebit != null) {
      const ebitda = ult.ebit + (ult.depreciacao ?? 0);
      const liquida = ult.divida - (ult.caixa ?? 0);
      if (ebitda > 0) row.divida_ebitda = liquida / ebitda;
    }
    inds.set(item.ticker, row);
  }
}

interface FiiAcum {
  pl: number | null;
  cotistas: number | null;
  meses: Map<string, number>;
  imoveis: number | null;
  calote: boolean | null;
  data: string;
}

async function cvmFiis(hoje: string, itens: ItemUni[], inds: Map<string, Ind>) {
  const porCnpj = new Map<string, ItemUni>();
  for (const item of itens) {
    const c = cnpjDe(item.cnpj);
    if (c) porCnpj.set(c, item);
  }
  if (!porCnpj.size) return 0;
  const acum = new Map<string, FiiAcum>();
  const ano = Number(hoje.slice(0, 4));
  let arquivos = 0;
  for (const y of [ano - 1, ano]) {
    const zip = await zipCvm(`https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_${y}.zip`);
    if (!zip) continue;
    arquivos += 1;
    for (const [nome, u8] of Object.entries(zip)) {
      if (!nome.toLowerCase().endsWith('.csv')) continue;
      const rows = tabela(decodificar(u8));
      const ehImovel = /imovel/i.test(nome);
      for (const row of rows) {
        const cnpj = cnpjDe(achar(row, 'cnpj_fundo_classe', 'cnpj_fundo', 'cnpj'));
        const item = porCnpj.get(cnpj);
        if (!item) continue;
        const data = dataISO(achar(row, 'data_referencia', 'dt_refer', 'data_informacao')) ?? `${y}-01-01`;
        let f = acum.get(item.ticker);
        if (!f) { f = { pl: null, cotistas: null, meses: new Map(), imoveis: null, calote: null, data: '' }; acum.set(item.ticker, f); }
        if (data >= f.data) {
          if (data.slice(0, 7) !== f.data.slice(0, 7)) f.imoveis = null;
          f.data = data;
          const pl = numero(achar(row, 'patrimonio_liquido', 'patrimonio'));
          const cot = numero(achar(row, 'quantidade_cotistas', 'cotistas'));
          if (pl != null && !ehImovel) f.pl = Math.round(pl * 100);
          if (cot != null) f.cotistas = Math.round(cot);
          const inad = numero(achar(row, 'inadimplencia', 'percentual_inadimplencia'));
          if (inad != null) f.calote = inad > 0;
        }
        const rend = numero(achar(row, 'rendimento', 'valor_rendimento', 'distribuicao', 'valor_distribuido'));
        if (rend != null) f.meses.set(data.slice(0, 7), rend);
        if (ehImovel && data.slice(0, 7) === f.data.slice(0, 7)) f.imoveis = (f.imoveis ?? 0) + 1;
      }
    }
  }
  const limite = somarAnos(hoje, -1).slice(0, 7);
  for (const [ticker, f] of acum) {
    const row = inds.get(ticker) ?? indVazio(ticker, hoje);
    if (f.pl != null) row.pl_cents = f.pl;
    if (f.cotistas != null) row.cotistas = f.cotistas;
    if (f.calote != null) row.calote = f.calote;
    if (f.imoveis != null) row.imoveis = f.imoveis;
    const meses = [...f.meses.entries()].filter(([m]) => m >= limite && m <= hoje.slice(0, 7));
    if (f.meses.size) row.rendimentos_12m = meses.length >= 12 && meses.every(([, v]) => v > 0);
    inds.set(ticker, row);
  }
  return arquivos;
}

async function copiarAnterior(hoje: string, inds: Map<string, Ind>) {
  const topo = await ler<{ data: string }[]>(`mercado_indicadores?select=data&data=lt.${hoje}&order=data.desc&limit=1`);
  const data = topo[0]?.data;
  if (!data) return;
  const rows = await ler<Ind[]>(`mercado_indicadores?select=*&data=eq.${data}`);
  const campos = ['roe', 'margem', 'divida_ebitda', 'anos_lucro', 'crescimento_lucro', 'cotistas', 'pl_cents', 'anos_bolsa', 'anos_existencia', 'rendimentos_12m', 'imoveis', 'calote', 'tipo_fii'] as const;
  for (const ant of rows) {
    const row = inds.get(ant.ticker);
    if (!row) continue;
    for (const c of campos) if (row[c] == null && ant[c] != null) (row as unknown as Record<string, unknown>)[c] = ant[c];
  }
}

function montarNotas(hoje: string, inds: Map<string, Ind>, ativos: Map<string, { tipo: string; setor: string }>, selicEsp: number | null) {
  const notas: { ticker: string; data: string; nota: number; criterios: unknown; metodo: string }[] = [];
  for (const [ticker, ind] of inds) {
    const meta = ativos.get(ticker);
    if (!meta) continue;
    let nota = 0;
    let criterios: unknown = [];
    if (meta.tipo === 'acao') {
      const r = notaAcao(ind as IndicadoresAcao, meta.setor);
      nota = r.nota;
      criterios = r.criterios;
    } else if (meta.tipo === 'fii') {
      const fii: IndicadoresFii = {
        dy: ind.dy, pvp: ind.pvp, liquidez_cents: ind.liquidez_cents, pl_cents: ind.pl_cents,
        cotistas: ind.cotistas, rendimentos_12m: ind.rendimentos_12m, imoveis: ind.imoveis,
        calote: ind.calote, tipo: ind.tipo_fii === 'tijolo' || ind.tipo_fii === 'papel' ? ind.tipo_fii : null,
        anos: ind.anos_existencia,
      };
      const r = notaFii(fii, { selic_esperada: selicEsp });
      nota = r.nota;
      criterios = r.criterios;
    } else {
      const classe = norm(meta.setor).includes('ipca') ? 'ipca' : norm(meta.setor).includes('prefix') ? 'prefixado' : 'selic';
      const r = notaTesouro({ classe, taxa: ind.taxa, taxa_media_5a: ind.taxa_media_5a, selic_esperada: selicEsp });
      nota = r.nota;
      criterios = r.criterios;
    }
    notas.push({ ticker, data: hoje, nota: Math.max(0, Math.min(10, Math.round(nota))), criterios, metodo: METODO });
  }
  return notas;
}

async function main() {
  exigir('SUPABASE_URL', URL_BASE);
  exigir('SUPABASE_SERVICE_ROLE_KEY', CHAVE);
  exigir('BRAPI_TOKEN', BRAPI);
  const hoje = hojeSP();
  const { acoes, fiis } = lerUniverso();
  const inds = new Map<string, Ind>();
  const ativos: { ticker: string; tipo: string; nome: string; setor: string; segmento: string | null; ativo: boolean }[] = [];
  for (const a of acoes) ativos.push({ ticker: a.ticker, tipo: 'acao', nome: a.nome, setor: a.setor, segmento: null, ativo: true });
  for (const f of fiis) {
    ativos.push({ ticker: f.ticker, tipo: 'fii', nome: f.nome, setor: f.setor, segmento: f.tipo_fii ?? null, ativo: true });
    const row = indVazio(f.ticker, hoje);
    row.tipo_fii = f.tipo_fii ?? null;
    inds.set(f.ticker, row);
  }
  const mac = await macro(hoje);
  await gravar('mercado_macro', [{ data: hoje, ...mac }], 'data');
  const nTesouro = await tesouro(hoje, inds, ativos);
  const br = await brapi([...acoes, ...fiis], hoje, inds);
  const porCnpj = new Map<string, string>();
  for (const a of acoes) {
    const c = cnpjDe(a.cnpj);
    if (c) porCnpj.set(c, a.ticker);
  }
  let cvmArquivos = 0;
  if (ehSegundaSP() || process.env.CVM_FORCADA === '1') {
    const fund = new Map<string, Map<number, AnoFund>>();
    cvmArquivos += await cvmFundamentos(hoje, porCnpj, fund);
    aplicarFundamentos(hoje, acoes, fund, inds);
    cvmArquivos += await cvmFiis(hoje, fiis, inds);
  }
  try { await copiarAnterior(hoje, inds); } catch { /* primeiro dia, sem histórico */ }
  await gravar('mercado_ativos', ativos, 'ticker');
  await gravar('mercado_indicadores', [...inds.values()], 'ticker,data');
  const mapaAtivos = new Map(ativos.map((a) => [a.ticker, { tipo: a.tipo, setor: a.setor }]));
  const notas = montarNotas(hoje, inds, mapaAtivos, mac.selic_esperada);
  await gravar('mercado_notas', notas, 'ticker,data');
  console.log(`${nTesouro} títulos, ${cvmArquivos} arquivos da CVM, ${notas.length} notas, ${br.cotacoes} cotações, ${br.falhas} falhas`);
}

main().catch((e: unknown) => {
  const msg = e instanceof Error ? e.message : 'falha';
  console.error(msg.slice(0, 300));
  process.exit(1);
});
