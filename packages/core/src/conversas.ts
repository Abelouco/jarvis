// Lista de conversas: título, agrupamento por dia e exclusão suave.
// Datas no fuso America/Sao_Paulo, o mesmo cálculo de recorrencia.ts.
// Sem import: o teste do Node carrega este arquivo direto.

interface BancoConversas {
  executar(sql: string, params?: (string | number | null)[]): Promise<void>;
  consultar<T>(sql: string, params?: (string | number | null)[]): Promise<T[]>;
}

function hojeSP(base = new Date()): string {
  return base.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}

function somarDias(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export const LIMITE_TITULO = 80;

/** Tira os espaços das pontas e corta em 80. Vazio (ou só espaço) não serve. */
export function normalizarTitulo(titulo: string): string | null {
  const t = String(titulo ?? '').trim().slice(0, LIMITE_TITULO);
  return t ? t : null;
}

export type GrupoConversa = 'Hoje' | 'Ontem' | 'Últimos 7 dias' | 'Mais antigas';

const ORDEM: readonly GrupoConversa[] = ['Hoje', 'Ontem', 'Últimos 7 dias', 'Mais antigas'];

/** Em qual bloco a conversa aparece, pela data de updated_at em São Paulo. */
export function grupoDaConversa(iso: string, agora = new Date()): GrupoConversa {
  const data = hojeSP(new Date(iso));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return 'Mais antigas';
  const hoje = hojeSP(agora);
  if (data >= hoje) return 'Hoje';
  if (data === somarDias(hoje, -1)) return 'Ontem';
  if (data >= somarDias(hoje, -7)) return 'Últimos 7 dias';
  return 'Mais antigas';
}

/** Grupos na ordem da tela. Grupo vazio não entra. A ordem de cada lista é a que chegou. */
export function agruparConversas<T extends { updated_at: string }>(
  lista: readonly T[],
  agora = new Date(),
): { grupo: GrupoConversa; itens: T[] }[] {
  const mapa = new Map<GrupoConversa, T[]>();
  for (const item of lista) {
    const g = grupoDaConversa(item.updated_at, agora);
    const arr = mapa.get(g);
    if (arr) arr.push(item);
    else mapa.set(g, [item]);
  }
  const saida: { grupo: GrupoConversa; itens: T[] }[] = [];
  for (const grupo of ORDEM) {
    const itens = mapa.get(grupo);
    if (itens?.length) saida.push({ grupo, itens });
  }
  return saida;
}

/** Grava o título. false = vazio, e a linha não muda. */
export async function renomearConversaLocal(db: BancoConversas, id: string, titulo: string, quando: string): Promise<boolean> {
  const limpo = normalizarTitulo(titulo);
  if (!limpo) return false;
  await db.executar(
    `update conversations set title = ?, updated_at = ?, dirty = 1 where id = ? and deleted_at is null`,
    [limpo, quando, id],
  );
  return true;
}

/**
 * Exclusão suave da conversa e das mensagens.
 * Se `atual` era essa, devolve a mais recente que sobrou, ou null (conversa nova).
 * Se não era, devolve o mesmo `atual`.
 */
export async function apagarConversaLocal(
  db: BancoConversas, id: string, atual: string | null, quando: string,
): Promise<string | null> {
  await db.executar(
    `update conversations set deleted_at = ?, updated_at = ?, dirty = 1 where id = ? and deleted_at is null`,
    [quando, quando, id],
  );
  await db.executar(
    `update messages set deleted_at = ?, updated_at = ?, dirty = 1
     where conversation_id = ? and deleted_at is null`,
    [quando, quando, id],
  );
  if (atual !== id) return atual;
  const linhas = await db.consultar<{ id: string }>(
    `select id from conversations where deleted_at is null order by updated_at desc limit 1`,
  );
  return linhas[0]?.id ?? null;
}
