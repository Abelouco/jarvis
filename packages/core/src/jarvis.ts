// Núcleo local-first: o app lê e escreve no SQLite e responde na hora;
// o sync empurra o que mudou aqui e puxa o que mudou no Supabase.
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { criarCliente, ouvirEventos, type ArmazenamentoSessao } from './supabase';
import { respostasDepoisDoParar } from './chatRegras';
import { criarFinancas } from './financasApi';
import type { AnaliseCompleta, HistoricoDia, Perfil, PerfilSalvo, Simulacao } from './investimentos';
import { novoId, prepararBanco, TABELAS_SYNC, type BancoLocal, type TabelaSync, type Valor } from './local';
import type {
  ColunaQuadro, Fonte, Imagem, LembrarTarefa, Notice, NoticeRule, NoticeSettings, JarvisEvent, Memory, Message, Prioridade, Project, Reminder, StatusProjeto, Task,
} from './types';
import {
  dataAposConcluir, deslocarLembrete, hojeSP, instanteSP, lembreteDaTarefa, normalizarRecorrencia, partesSP, primeiraData,
  proximaData, type Recorrencia,
} from './recorrencia';
import { apagarConversaLocal, renomearConversaLocal } from './conversas';
import { avisarFaltaDeChaves, corpoDoErro, type ServicoChave, type StatusChaves } from './chaves';

export interface OpcoesJarvis {
  db: BancoLocal;
  sessao?: ArmazenamentoSessao;
  /** Qual app e versão (ex.: "PC v0.1.12"): a IA usa para saber a própria versão. */
  versaoApp?: () => string | Promise<string>;
}

export type EstadoSync = 'parado' | 'sincronizando' | 'offline' | 'erro';

/** O que a IA está fazendo agora (vai ganhar 'agindo' e 'permissao' com as ferramentas). */
export type EstadoIA = 'repouso' | 'pensando' | 'pesquisando' | 'agindo' | 'permissao';

type Ouvinte = () => void;

export interface Atividade {
  id: number;
  /** Ex.: "Tarefa criada". */
  texto: string;
  /** Nome do item, quando ele existe no banco local. */
  detalhe: string | null;
  quando: string;
}

const NOME_ENTIDADE: Record<string, string> = {
  tasks: 'Tarefa', projects: 'Projeto', reminders: 'Lembrete', memories: 'Memória', memory_links: 'Ligação de memória',
};
/** Entidades de nome feminino ("Tarefa criada"); as outras ficam no masculino ("Projeto criado"). */
const FEMININAS = new Set(['tasks', 'memories', 'memory_links']);
/** Entidades que aparecem em "Atividades recentes" (mensagens só fazem o cérebro pulsar). */
const ENTIDADES_ATIVIDADE = Object.keys(NOME_ENTIDADE);
const NOME_ACAO: Record<string, string> = { created: 'criad', updated: 'atualizad', deleted: 'apagad' };

/** "14:15" se for hoje, "ontem 14:15", ou "21/11 14:15". */
export function quandoCurto(iso: string, agoraRef = new Date()): string {
  const d = new Date(iso);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dia = (x: Date) => x.toDateString();
  if (dia(d) === dia(agoraRef)) return hora;
  const ontem = new Date(agoraRef);
  ontem.setDate(ontem.getDate() - 1);
  if (dia(d) === dia(ontem)) return `ontem ${hora}`;
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hora}`;
}

const agora = () => new Date().toISOString();
const somarDiasLocal = (data: string, dias: number) => {
  const d = new Date(`${data}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

function fontesDe(lista: unknown): Fonte[] {
  if (!Array.isArray(lista)) return [];
  return lista.filter((f) => f && typeof f.url === 'string') as Fonte[];
}

function imagensDe(lista: unknown): Imagem[] {
  if (!Array.isArray(lista)) return [];
  const out: Imagem[] = [];
  for (const item of lista) {
    if (out.length >= 4) break;
    const url = item && typeof item.url === 'string' ? item.url : '';
    if (!url.startsWith('https://')) continue;
    const descricao = item && typeof item.descricao === 'string' ? item.descricao : '';
    out.push({ url, descricao });
  }
  return out;
}

/** Lista antiga de fontes, ou o JSON { fontes, imagens, criacoes }. */
function lerPesquisa(bruto: unknown): { sources: Fonte[] | null; imagens: Imagem[] | null; criacoes: { id: string }[] | null } {
  let valor = bruto;
  if (typeof bruto === 'string') {
    if (!bruto) return { sources: null, imagens: null, criacoes: null };
    try { valor = JSON.parse(bruto); } catch { return { sources: null, imagens: null, criacoes: null }; }
  }
  if (Array.isArray(valor)) {
    const sources = fontesDe(valor);
    return { sources: sources.length ? sources : null, imagens: null, criacoes: null };
  }
  if (valor && typeof valor === 'object') {
    const o = valor as { fontes?: unknown; imagens?: unknown; criacoes?: unknown };
    const sources = fontesDe(o.fontes);
    const imagens = imagensDe(o.imagens);
    const criacoes = Array.isArray(o.criacoes)
      ? (o.criacoes as { id?: unknown }[]).filter((c) => c && typeof c.id === 'string').map((c) => ({ id: String(c.id) }))
      : [];
    return {
      sources: sources.length ? sources : null,
      imagens: imagens.length ? imagens : null,
      criacoes: criacoes.length ? criacoes : null,
    };
  }
  return { sources: null, imagens: null, criacoes: null };
}

const LOTE = 500;

export function criarJarvis({ db, sessao, versaoApp }: OpcoesJarvis) {
  const sb: SupabaseClient = criarCliente(sessao);
  const ouvintes = new Set<Ouvinte>();
  const ouvintesEvento = new Set<(e: JarvisEvent) => void>();
  let estado: EstadoSync = 'parado';
  let ultimoErro: string | null = null;
  let fila: Promise<void> = Promise.resolve();
  let agendado: ReturnType<typeof setTimeout> | null = null;
  let canal: ReturnType<typeof ouvirEventos> | null = null;
  let relogio: ReturnType<typeof setInterval> | null = null;
  let pronto: Promise<void> | null = null;

  const avisar = () => ouvintes.forEach((f) => f());
  const mudarEstado = (e: EstadoSync, erro: string | null = null) => {
    estado = e;
    ultimoErro = erro;
    avisar();
  };

  async function iniciar() {
    pronto ??= prepararBanco(db);
    await pronto;
    const { data } = await sb.auth.getSession();
    if (data.session) ligarSync();
    sb.auth.onAuthStateChange((_ev, s) => {
      if (s) ligarSync();
      else desligarSync();
      avisar();
    });
  }

  // ---------- login (e-mail e senha; a conta é criada pelo próprio app) ----------
  const auth = {
    /** Cria a conta. Devolve true se já entrou; false se o Supabase exige confirmar o e-mail. */
    async criarConta(email: string, senha: string): Promise<boolean> {
      if (senha.length < 6) throw new Error('A senha precisa ter pelo menos 6 caracteres.');
      const { data, error } = await sb.auth.signUp({ email: email.trim().toLowerCase(), password: senha });
      if (error) throw new Error(error.message === 'User already registered' ? 'Esse e-mail já tem conta. Use Entrar.' : error.message);
      return !!data.session;
    },
    async entrar(email: string, senha: string) {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: senha });
      if (error) throw new Error(error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : error.message);
    },
    async sessao(): Promise<Session | null> {
      return (await sb.auth.getSession()).data.session;
    },
    async sair() {
      await sb.auth.signOut();
    },
  };

  // ---------- tarefas (sempre no banco local) ----------
  const lerTarefa = (t: Omit<Task, 'archived' | 'recurrence'> & { archived: number; recurrence: string | null }): Task => {
    let recurrence: Recorrencia | null = null;
    try {
      recurrence = t.recurrence ? normalizarRecorrencia(JSON.parse(t.recurrence)) : null;
    } catch {
      /* repetição ilegível: trata como tarefa única */
    }
    return { ...t, archived: !!t.archived, recurrence };
  };
  /**
   * O lembrete nascido de uma tarefa anda com ela: concluir conclui, reabrir reabre (se ainda não passou),
   * apagar apaga e mudar o prazo leva o lembrete o mesmo tanto. Tarefa fixa concluída: o lembrete fixo já anda sozinho.
   */
  const levarLembretes = async (antes: Task, depois: Pick<Task, 'due_date' | 'due_time' | 'done_at' | 'deleted_at'>,
    concluiuFixa = false) => {
    const t = agora();
    const ls = await db.consultar<{ id: string; remind_at: string; recurrence: string | null; done_at: string | null }>(
      `select id, remind_at, recurrence, done_at from reminders where task_id = ? and deleted_at is null`, [antes.id]);
    for (const l of ls) {
      if (depois.deleted_at && !antes.deleted_at) {
        await db.executar(`update reminders set deleted_at = ?, updated_at = ?, dirty = 1 where id = ?`, [t, t, l.id]);
      } else if (depois.done_at && !antes.done_at) {
        if (!l.done_at) await db.executar(`update reminders set done_at = ?, updated_at = ?, dirty = 1 where id = ?`, [t, t, l.id]);
      } else if (!depois.done_at && antes.done_at) {
        if (l.done_at && Date.parse(l.remind_at) > Date.now()) {
          await db.executar(`update reminders set done_at = null, updated_at = ?, dirty = 1 where id = ?`, [t, l.id]);
        }
      } else if (!l.done_at && !(concluiuFixa && l.recurrence)) {
        const novo = deslocarLembrete(l.remind_at, { data: antes.due_date, hora: antes.due_time },
          { data: depois.due_date, hora: depois.due_time });
        if (novo) await db.executar(`update reminders set remind_at = ?, updated_at = ?, dirty = 1 where id = ?`, [novo, t, l.id]);
      }
    }
  };
  const umaTarefa = async (id: string) =>
    (await db.consultar<Parameters<typeof lerTarefa>[0]>(`select * from tasks where id = ?`, [id])).map(lerTarefa)[0];
  const tarefas = {
    /** Ids das tarefas com lembrete ainda por avisar (o sino na lista). */
    async comLembrete(): Promise<Set<string>> {
      const linhas = await db.consultar<{ task_id: string }>(
        `select distinct task_id from reminders where task_id is not null and deleted_at is null and done_at is null`);
      return new Set(linhas.map((l) => l.task_id));
    },
    async listar(): Promise<Task[]> {
      const linhas = await db.consultar<Parameters<typeof lerTarefa>[0]>(
        `select * from tasks where deleted_at is null and archived = 0
         order by done_at is not null, position, created_at desc`,
      );
      return linhas.map(lerTarefa);
    },
    /**
     * Cria uma tarefa. `data` AAAA-MM-DD e `hora` HH:MM (fuso America/Sao_Paulo).
     * Com `repetir`, a data vira a primeira ocorrência da série (se não vier, é calculada).
     */
    async criar(titulo: string, prioridade: Prioridade = 'media', data: string | null = null, hora: string | null = null,
      extra: { repetir?: Recorrencia | null; notas?: string | null; projeto?: string | null;
        coluna?: ColunaQuadro; lembrar?: LembrarTarefa | null } = {}) {
      const t = agora();
      const user = (await auth.sessao())?.user.id ?? null;
      const rec = extra.repetir ? normalizarRecorrencia(extra.repetir) : null;
      const dia = rec ? (data && proximaData(rec, data, true)) || primeiraData(rec, hora) : data;
      // O lembrete é conferido antes de gravar a tarefa: se não der, nada é criado.
      let aviso: string | null = null;
      const l = extra.lembrar;
      if (l) {
        if ('antes_minutos' in l) {
          aviso = lembreteDaTarefa(dia, dia ? hora : null, l.antes_minutos);
          if (!aviso) throw new Error('Para avisar antes do prazo, a tarefa precisa de data e hora.');
        } else {
          aviso = instanteSP(l.data ?? dia ?? hojeSP(), l.hora);
        }
        if (!rec && Date.parse(aviso) <= Date.now()) throw new Error('A hora do lembrete já passou.');
      }
      const id = novoId();
      await db.executar(
        `insert into tasks (id, user_id, project_id, board_column, title, notes, priority, due_date, due_time,
         recurrence, created_at, updated_at, dirty)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [id, user, extra.projeto ?? null, extra.coluna ?? 'a_fazer',
          titulo.trim(), extra.notas?.trim() || null, prioridade, dia, dia ? hora : null,
          rec ? JSON.stringify(rec) : null, t, t],
      );
      if (l && aviso) {
        await db.executar(
          `insert into reminders (id, user_id, title, remind_at, priority, alarm, recurrence, task_id, created_at, updated_at, dirty)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [novoId(), user, titulo.trim(), aviso, prioridade, l.alarme ? 1 : 0, rec ? JSON.stringify(rec) : null, id, t, t],
        );
      }
      mudouLocal();
      return id;
    },
    /** Muda os campos dados (os ausentes ficam como estão). */
    async editar(id: string, m: { titulo?: string; prioridade?: Prioridade; data?: string | null; hora?: string | null;
      repetir?: Recorrencia | null; notas?: string | null }) {
      const [atual] = (await db.consultar<Parameters<typeof lerTarefa>[0]>(`select * from tasks where id = ?`, [id])).map(lerTarefa);
      if (!atual) return;
      const rec = m.repetir === undefined ? atual.recurrence : m.repetir ? normalizarRecorrencia(m.repetir) : null;
      const hora = m.hora === undefined ? atual.due_time : m.hora;
      let data = m.data === undefined ? atual.due_date : m.data;
      if (rec) data = (data && proximaData(rec, data, true)) || primeiraData(rec, hora);
      await db.executar(
        `update tasks set title = ?, notes = ?, priority = ?, due_date = ?, due_time = ?, recurrence = ?,
         updated_at = ?, dirty = 1 where id = ?`,
        [m.titulo?.trim() || atual.title, m.notas === undefined ? atual.notes : m.notas?.trim() || null,
          m.prioridade ?? atual.priority, data, data ? hora : null, rec ? JSON.stringify(rec) : null, agora(), id],
      );
      await levarLembretes(atual, { ...atual, due_date: data, due_time: data ? hora : null });
      mudouLocal();
    },
    /** Concluir uma tarefa fixa passa ela para a próxima data (e ela continua aberta). */
    async alternarConcluida(id: string) {
      const t = agora();
      const [atual] = (await db.consultar<Parameters<typeof lerTarefa>[0]>(`select * from tasks where id = ?`, [id])).map(lerTarefa);
      if (!atual) return;
      if (!atual.done_at && atual.recurrence) {
        const proxima = dataAposConcluir(atual.recurrence, atual.due_date);
        if (proxima) {
          await db.executar(`update tasks set due_date = ?, updated_at = ?, dirty = 1 where id = ?`, [proxima, t, id]);
          await levarLembretes(atual, { ...atual, due_date: proxima }, true);
          mudouLocal();
          return;
        }
      }
      await db.executar(
        `update tasks set done_at = case when done_at is null then ? else null end,
         updated_at = ?, dirty = 1 where id = ?`,
        [t, t, id],
      );
      await levarLembretes(atual, { ...atual, done_at: atual.done_at ? null : t });
      mudouLocal();
    },
    /** Exclusão suave: nunca apaga de verdade. O lembrete da tarefa vai junto. */
    async apagar(id: string) {
      const t = agora();
      const atual = await umaTarefa(id);
      await db.executar(`update tasks set deleted_at = ?, updated_at = ?, dirty = 1 where id = ?`, [t, t, id]);
      if (atual) await levarLembretes(atual, { ...atual, deleted_at: t });
      mudouLocal();
    },
    /**
     * Move no quadro: projeto e coluna (os ausentes ficam como estão).
     * Coluna 'feito' conclui; ir para outra coluna reabre.
     */
    async mover(id: string, m: { projeto?: string | null; coluna?: ColunaQuadro | 'feito' }) {
      const [atual] = (await db.consultar<Parameters<typeof lerTarefa>[0]>(`select * from tasks where id = ?`, [id])).map(lerTarefa);
      if (!atual) return;
      const projeto = m.projeto === undefined ? atual.project_id : m.projeto;
      const t = agora();
      let done = atual.done_at;
      let coluna = atual.board_column ?? 'a_fazer';
      if (m.coluna === 'feito') done ??= t;
      else if (m.coluna) {
        coluna = m.coluna;
        done = null;
      }
      await db.executar(
        `update tasks set project_id = ?, board_column = ?, done_at = ?, updated_at = ?, dirty = 1 where id = ?`,
        [projeto, coluna, done, t, id],
      );
      await levarLembretes(atual, { ...atual, done_at: done });
      mudouLocal();
    },
  };

  // ---------- projetos (banco local) ----------
  type LinhaProjeto = Omit<Project, 'archived'> & { archived: number };
  const lerProjeto = (p: LinhaProjeto): Project => ({ ...p, archived: !!p.archived });
  const ORDEM_STATUS = `case p.status when 'em_andamento' then 0 when 'planejamento' then 1 when 'pausado' then 2 else 3 end`;
  const projetos = {
    /** Projetos com o progresso (tarefas concluídas / total). */
    async listar(): Promise<ProjetoResumo[]> {
      const linhas = await db.consultar<LinhaProjeto & { total: number; feitas: number }>(
        `select p.*,
           (select count(*) from tasks t where t.project_id = p.id and t.deleted_at is null) as total,
           (select count(*) from tasks t where t.project_id = p.id and t.deleted_at is null and t.done_at is not null) as feitas
         from projects p where p.deleted_at is null and p.archived = 0
         order by ${ORDEM_STATUS}, p.due_date is null, p.due_date, p.updated_at desc`,
      );
      return linhas.map((l) => ({
        ...lerProjeto(l), total: Number(l.total), feitas: Number(l.feitas),
      }));
    },
    async criar(nome: string, extra: { descricao?: string | null; prazo?: string | null; prioridade?: Prioridade;
      status?: StatusProjeto } = {}): Promise<string> {
      const t = agora();
      const id = novoId();
      const user = (await auth.sessao())?.user.id ?? null;
      await db.executar(
        `insert into projects (id, user_id, name, description, priority, status, due_date, created_at, updated_at, dirty)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [id, user, nome.trim(), extra.descricao?.trim() || null, extra.prioridade ?? 'media',
          extra.status ?? 'em_andamento', extra.prazo ?? null, t, t],
      );
      mudouLocal();
      return id;
    },
    async editar(id: string, m: { nome?: string; descricao?: string | null; prazo?: string | null; prioridade?: Prioridade;
      status?: StatusProjeto }) {
      const [atual] = (await db.consultar<LinhaProjeto>(`select * from projects where id = ?`, [id])).map(lerProjeto);
      if (!atual) return;
      await db.executar(
        `update projects set name = ?, description = ?, due_date = ?, priority = ?, status = ?, updated_at = ?, dirty = 1 where id = ?`,
        [m.nome?.trim() || atual.name, m.descricao === undefined ? atual.description : m.descricao?.trim() || null,
          m.prazo === undefined ? atual.due_date : m.prazo, m.prioridade ?? atual.priority, m.status ?? atual.status, agora(), id],
      );
      mudouLocal();
    },
    /** Exclusão suave do projeto. As tarefas guardam o vínculo (se o projeto voltar, voltam junto). */
    async apagar(id: string) {
      const t = agora();
      await db.executar(`update projects set deleted_at = ?, updated_at = ?, dirty = 1 where id = ?`, [t, t, id]);
      mudouLocal();
    },
  };

  // ---------- lembretes (sempre no banco local; quem avisa na hora é o app) ----------
  type LinhaLembrete = Omit<Reminder, 'alarm' | 'recurrence'> & { alarm: number; recurrence: string | null };
  const lerLembrete = (l: LinhaLembrete): Reminder => {
    let recurrence: Recorrencia | null = null;
    try {
      recurrence = l.recurrence ? normalizarRecorrencia(JSON.parse(l.recurrence)) : null;
    } catch {
      /* repetição ilegível: lembrete único */
    }
    return { ...l, alarm: !!l.alarm, recurrence };
  };
  const umLembrete = async (id: string) =>
    (await db.consultar<LinhaLembrete>(`select * from reminders where id = ?`, [id])).map(lerLembrete)[0];
  /** Instante de um lembrete: com repetição, a primeira ocorrência a partir da data (ou de agora). */
  const instante = (data: string | null, hora: string, rec: Recorrencia | null) => {
    if (rec) {
      const d = (data && proximaData(rec, data, true)) || primeiraData(rec, hora);
      return d ? instanteSP(d, hora) : null;
    }
    return instanteSP(data ?? hojeSP(), hora);
  };
  const lembretes = {
    /** Ativos primeiro (pela hora), depois os concluídos recentes. */
    async listar(): Promise<Reminder[]> {
      const linhas = await db.consultar<LinhaLembrete>(
        `select * from reminders where deleted_at is null order by done_at is not null, remind_at`,
      );
      return linhas.map(lerLembrete);
    },
    /** `data` AAAA-MM-DD e `hora` HH:MM em São Paulo. */
    async criar(titulo: string, data: string | null, hora: string,
      extra: { repetir?: Recorrencia | null; notas?: string | null; alarme?: boolean; prioridade?: Prioridade } = {}) {
      const rec = extra.repetir ? normalizarRecorrencia(extra.repetir) : null;
      const quando = instante(data, hora, rec);
      if (!quando) throw new Error('Essa repetição não tem próxima data.');
      const t = agora();
      const user = (await auth.sessao())?.user.id ?? null;
      await db.executar(
        `insert into reminders (id, user_id, title, notes, remind_at, priority, alarm, recurrence, created_at, updated_at, dirty)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [novoId(), user, titulo.trim(), extra.notas?.trim() || null, quando, extra.prioridade ?? 'media',
          extra.alarme ? 1 : 0, rec ? JSON.stringify(rec) : null, t, t],
      );
      mudouLocal();
    },
    async editar(id: string, m: { titulo: string; data: string | null; hora: string; repetir: Recorrencia | null;
      notas: string | null; alarme: boolean; prioridade?: Prioridade }) {
      const atual = await umLembrete(id);
      if (!atual) return;
      const rec = m.repetir ? normalizarRecorrencia(m.repetir) : null;
      const quando = instante(m.data, m.hora, rec);
      if (!quando) throw new Error('Essa repetição não tem próxima data.');
      await db.executar(
        `update reminders set title = ?, notes = ?, remind_at = ?, priority = ?, alarm = ?, recurrence = ?,
         done_at = null, updated_at = ?, dirty = 1 where id = ?`,
        [m.titulo.trim() || atual.title, m.notas?.trim() || null, quando, m.prioridade ?? atual.priority,
          m.alarme ? 1 : 0, rec ? JSON.stringify(rec) : null, agora(), id],
      );
      mudouLocal();
    },
    /** Concluir: o fixo passa para a próxima ocorrência (mesma hora); o único fica concluído. */
    async concluir(id: string) {
      const l = await umLembrete(id);
      if (!l) return;
      const t = agora();
      if (l.recurrence) {
        const { data, hora } = partesSP(l.remind_at);
        const hoje = hojeSP();
        const prox = proximaData(l.recurrence, data > hoje ? data : hoje, false);
        if (prox) {
          await db.executar(`update reminders set remind_at = ?, updated_at = ?, dirty = 1 where id = ?`,
            [instanteSP(prox, hora), t, id]);
          mudouLocal();
          return;
        }
      }
      await db.executar(`update reminders set done_at = ?, updated_at = ?, dirty = 1 where id = ?`, [t, t, id]);
      mudouLocal();
    },
    /**
     * Soneca: avisa de novo daqui a `minutos`. Devolve false para lembrete fixo: nele a hora da série
     * não muda (a soneca fica só no app que avisou).
     */
    async adiar(id: string, minutos = 10): Promise<boolean> {
      if ((await umLembrete(id))?.recurrence) return false;
      const quando = new Date(Date.now() + minutos * 60_000).toISOString();
      await db.executar(`update reminders set remind_at = ?, done_at = null, updated_at = ?, dirty = 1 where id = ?`,
        [quando, agora(), id]);
      mudouLocal();
      return true;
    },
    async reabrir(id: string) {
      await db.executar(`update reminders set done_at = null, updated_at = ?, dirty = 1 where id = ?`, [agora(), id]);
      mudouLocal();
    },
    /** Exclusão suave. */
    async apagar(id: string) {
      const t = agora();
      await db.executar(`update reminders set deleted_at = ?, updated_at = ?, dirty = 1 where id = ?`, [t, t, id]);
      mudouLocal();
    },
  };

  function mudouLocal() {
    avisar();
    agendarSync(300);
  }

  // ---------- sync ----------
  function agendarSync(atraso = 0) {
    if (agendado) clearTimeout(agendado);
    agendado = setTimeout(() => {
      agendado = null;
      void sincronizar();
    }, atraso);
  }

  /** Roda um sync por vez, em fila. */
  function sincronizar(): Promise<void> {
    fila = fila.then(rodarSync, rodarSync);
    return fila;
  }

  async function rodarSync() {
    const s = await auth.sessao();
    if (!s) return;
    mudarEstado('sincronizando');
    try {
      await empurrar(s.user.id);
      await puxar();
      mudarEstado('parado');
      void retomarPendente();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      mudarEstado(/fetch|network|rede/i.test(msg) ? 'offline' : 'erro', msg);
    }
  }

  async function empurrar(userId: string) {
    for (const t of TABELAS_SYNC) await empurrarTabela(t, userId);
  }

  async function empurrarTabela(t: TabelaSync, userId: string) {
    const sujas = await db.consultar<Record<string, Valor>>(`select * from ${t.nome} where dirty = 1 limit ${LOTE}`);
    if (!sujas.length) return;
    const envio = sujas.map((r) => {
      const linha: Record<string, unknown> = {};
      for (const c of t.colunas) linha[c] = r[c];
      linha.user_id = userId;
      for (const c of t.booleanas) linha[c] = !!r[c];
      for (const c of t.json ?? []) {
        if (typeof linha[c] === 'string') {
          try {
            linha[c] = JSON.parse(linha[c] as string);
          } catch {
            linha[c] = null;
          }
        }
      }
      for (const c of t.somenteServidor ?? []) delete linha[c];
      delete linha.updated_at; // quem carimba é o trigger do servidor
      return linha;
    });
    const { data, error } = await sb.from(t.nome).upsert(envio, { onConflict: 'id' }).select();
    if (error) throw error;
    // Grava a versão do servidor e limpa a marca, só se a linha não mudou de novo enquanto subia.
    const enviadoEm = new Map(sujas.map((r) => [r.id as string, r.updated_at as string]));
    for (const srv of (data ?? []) as Record<string, unknown>[]) {
      await gravarDoServidor(t, srv, enviadoEm.get(srv.id as string));
    }
  }

  async function puxar() {
    for (const t of TABELAS_SYNC) await puxarTabela(t);
    avisar();
  }

  async function puxarTabela(t: TabelaSync) {
    const [estadoRow] = await db.consultar<{ cursor: string | null }>(
      `select cursor from sync_state where tabela = ?`,
      [t.nome],
    );
    let cursor = estadoRow?.cursor ?? '1970-01-01T00:00:00Z';
    for (;;) {
      const { data, error } = await sb
        .from(t.nome)
        .select('*')
        .gte('updated_at', cursor)
        .order('updated_at', { ascending: true })
        .limit(LOTE);
      if (error) throw error;
      const linhas = (data ?? []) as Record<string, unknown>[];
      for (const srv of linhas) await gravarDoServidor(t, srv);
      const ultimo = linhas.at(-1)?.updated_at as string | undefined;
      // Sem avanço (lote vazio ou tudo no mesmo instante): para, evita laço infinito.
      if (!ultimo || ultimo === cursor) break;
      cursor = ultimo;
      await db.executar(
        `insert into sync_state (tabela, cursor) values (?, ?)
         on conflict (tabela) do update set cursor = excluded.cursor`,
        [t.nome, cursor],
      );
      if (linhas.length < LOTE) break;
    }
  }

  /**
   * Grava uma linha vinda do servidor.
   * - Sem `enviadoEm`: só sobrescreve se a local não tiver mudança pendente.
   * - Com `enviadoEm`: confirmação de envio; limpa `dirty` se a local ainda é a que subiu.
   */
  async function gravarDoServidor(t: TabelaSync, srv: Record<string, unknown>, enviadoEm?: string) {
    const valores: Valor[] = t.colunas.map((c) => {
      const v = srv[c];
      if (t.booleanas.includes(c)) return v ? 1 : 0;
      if (t.json?.includes(c)) return v == null ? null : JSON.stringify(v);
      return (v ?? null) as Valor;
    });
    const sets = t.colunas.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ');
    const condicao = enviadoEm === undefined ? `${t.nome}.dirty = 0` : `${t.nome}.updated_at = ?`;
    await db.executar(
      `insert into ${t.nome} (${t.colunas.join(', ')}, dirty)
       values (${t.colunas.map(() => '?').join(', ')}, 0)
       on conflict (id) do update set ${sets}, dirty = 0 where ${condicao}`,
      enviadoEm === undefined ? valores : [...valores, enviadoEm],
    );
  }

  // ---------- conversa (chat) ----------
  const TEXTO_INTERROMPIDO = 'Interrompido pelo dono.';
  const TABELA_MSG = TABELAS_SYNC.find((t) => t.nome === 'messages')!;
  /** undefined = ainda não decidiu; null = conversa nova, criada no primeiro envio. */
  let conversaAtual: string | null | undefined;
  let pensando = false;
  let erroChat: string | null = null;

  async function idConversaAtual(): Promise<string | null> {
    if (conversaAtual === undefined) {
      const [c] = await db.consultar<{ id: string }>(
        `select id from conversations where deleted_at is null order by updated_at desc limit 1`,
      );
      conversaAtual = c?.id ?? null;
    } else if (conversaAtual) {
      // Apagada por fora (pela conversa ou em outro aparelho): começa uma nova.
      const [viva] = await db.consultar<{ id: string }>(
        `select id from conversations where id = ? and deleted_at is null`, [conversaAtual],
      );
      if (!viva) conversaAtual = null;
    }
    return conversaAtual;
  }

  async function mensagemDeErro(error: unknown): Promise<string> {
    const j = await corpoDoErro(error);
    if (j) {
      avisarFaltaDeChaves(j);
      if (j.erro) return String(j.erro);
    }
    const msg = error instanceof Error ? error.message : String(error);
    return /fetch|network|rede|Failed to send/i.test(msg) ? 'Sem conexão. A mensagem ficou guardada; tente de novo.' : msg;
  }

  // ---------- pergunta sem resposta (queda, erro, app fechado no meio) ----------
  // Se a última mensagem da conversa é do dono, ela está em aberto: o J.A.R.V.I.S. responde
  // essa antes de qualquer outra coisa. Outro aparelho pode estar respondendo agora mesmo,
  // então só retoma uma pergunta recente se a falha foi aqui; as antigas, sempre.
  // A função é idempotente: se já houver resposta, devolve a mesma (nunca responde duas vezes).
  const TEMPO_OUTRO_APARELHO = 40_000;
  const ESPERAS_RETENTATIVA = [5_000, 15_000, 30_000, 60_000, 120_000, 300_000];
  const falhasAqui = new Map<string, number>(); // id da pergunta -> nº de falhas nesta sessão
  let relogioPendente: ReturnType<typeof setTimeout> | null = null;

  async function perguntaEmAberto(): Promise<Message | null> {
    const id = await idConversaAtual();
    if (!id) return null;
    const [ultima] = await db.consultar<Omit<Message, 'sensitive'> & { sensitive: number }>(
      `select * from messages where conversation_id = ? and deleted_at is null
       order by created_at desc, rowid desc limit 1`,
      [id],
    );
    return ultima?.role === 'user' ? { ...ultima, sensitive: !!ultima.sensitive } : null;
  }

  function agendarRetomada(atraso: number) {
    if (relogioPendente) clearTimeout(relogioPendente);
    relogioPendente = setTimeout(() => {
      relogioPendente = null;
      void retomarPendente();
    }, atraso);
  }

  /** Pede a resposta de uma pergunta já gravada. true = respondida. */
  /** Perguntas feitas por voz: a resposta delas é lida em voz alta. */
  const porVoz = new Set<string>();
  const ouvintesResposta = new Set<(m: Message, voz: boolean, fala: string | null) => void>();
  const ouvintesAcaoCliente = new Set<(acao: { tipo: 'abrir_url'; url: string }) => void>();

  /** Pergunta esperando resposta agora (o botão "Parar" interrompe esta). */
  let emAndamento: Pick<Message, 'id' | 'conversation_id'> | null = null;
  /** Perguntas que o dono interrompeu: a resposta que ainda chegar é ignorada. */
  const interrompidas = new Set<string>();

  async function pedirResposta(m: Pick<Message, 'id' | 'conversation_id' | 'content'>): Promise<boolean> {
    pensando = true;
    emAndamento = { id: m.id, conversation_id: m.conversation_id };
    erroChat = null;
    avisar();
    try {
      const { data, error } = await sb.functions.invoke('ia_conversar', {
        body: {
          conversation_id: m.conversation_id, message_id: m.id, text: m.content,
          voz: porVoz.has(m.id),
          app: versaoApp ? await Promise.resolve(versaoApp()).catch(() => '') : '',
        },
      });
      if (interrompidas.has(m.id)) return true;
      if (error) throw error;
      if (data?.mensagem) {
        await gravarDoServidor(TABELA_MSG, data.mensagem as Record<string, unknown>);
        const bruto = data.mensagem as Message;
        const pesquisa = lerPesquisa(bruto.sources);
        const resposta: Message = { ...bruto, sources: pesquisa.sources, imagens: pesquisa.imagens, criacoes: pesquisa.criacoes };
        const voz = porVoz.delete(m.id);
        // Pergunta por voz: o servidor manda também um resumo curto para falar.
        const fala = typeof data.fala === 'string' && data.fala.trim() ? data.fala.trim() : null;
        ouvintesResposta.forEach((f) => f(resposta, voz, fala));
      }
      const ferramentas = Array.isArray(data?.ferramentas) ? data.ferramentas as { acao?: { tipo: string; url?: string } }[] : [];
      for (const f of ferramentas) {
        if (f.acao?.tipo === 'abrir_url' && typeof f.acao.url === 'string') {
          ouvintesAcaoCliente.forEach((h) => h({ tipo: 'abrir_url', url: f.acao!.url! }));
        }
      }
      falhasAqui.delete(m.id);
      return true;
    } catch (e) {
      if (interrompidas.has(m.id)) return true;
      const n = (falhasAqui.get(m.id) ?? 0) + 1;
      falhasAqui.set(m.id, n);
      const espera = ESPERAS_RETENTATIVA[Math.min(n - 1, ESPERAS_RETENTATIVA.length - 1)]!;
      erroChat = `${await mensagemDeErro(e)} Tento de novo em ${Math.round(espera / 1000)} s.`;
      agendarRetomada(espera);
      return false;
    } finally {
      // Interrompida: o "Parar" já liberou o chat (e talvez outra pergunta já esteja em andamento).
      if (emAndamento?.id === m.id) {
        emAndamento = null;
        pensando = false;
      }
      avisar();
      agendarSync(300);
    }
  }

  /** Responde a pergunta em aberto da conversa atual, se houver. */
  async function retomarPendente(): Promise<boolean> {
    if (pensando || !(await auth.sessao())) return !pensando;
    const p = await perguntaEmAberto();
    if (!p) return true;
    const idade = Date.now() - Date.parse(p.created_at);
    if (!falhasAqui.has(p.id) && idade < TEMPO_OUTRO_APARELHO) {
      // Pode ser outro aparelho respondendo agora: espera um pouco e confere de novo.
      agendarRetomada(TEMPO_OUTRO_APARELHO - idade + 500);
      return false;
    }
    return pedirResposta(p);
  }

  const chat = {
    /** Mensagens da conversa atual, da mais antiga para a mais nova (banco local). */
    async mensagens(): Promise<Message[]> {
      const id = await idConversaAtual();
      if (!id) return [];
      const linhas = await db.consultar<Omit<Message, 'sensitive' | 'sources'> & { sensitive: number; sources: string | null }>(
        `select * from messages where conversation_id = ? and deleted_at is null order by created_at, rowid`,
        [id],
      );
      const lista: Message[] = linhas.map((m) => {
        const pesquisa = lerPesquisa(m.sources);
        return { ...m, sensitive: !!m.sensitive, sources: pesquisa.sources, imagens: pesquisa.imagens, criacoes: pesquisa.criacoes };
      });
      // Corrida do "Parar": a resposta já estava pronta no servidor quando o dono parou e chegou
      // depois. Ela some (exclusão suave, vale para todos os aparelhos). Resposta de ação fica:
      // a ação já aconteceu e o dono precisa ver (dá para "desfaz").
      const sobras = respostasDepoisDoParar(lista);
      if (sobras.length) {
        const t = agora();
        await db.executar(
          `update messages set deleted_at = ?, updated_at = ?, dirty = 1 where id in (${sobras.map(() => '?').join(',')})`,
          [t, t, ...sobras],
        );
        mudouLocal();
        return lista.filter((m) => !sobras.includes(m.id));
      }
      return lista;
    },
    estado: () => ({ pensando, erro: erroChat }),
    /**
     * "Parar": interrompe a resposta em andamento. Grava uma resposta curta marcada como
     * 'interrompido' (o servidor vê e descarta a dele, sem salvar nem executar ações) e libera o
     * chat na hora: a próxima mensagem do dono completa ou corrige o pedido.
     */
    async interromper(): Promise<boolean> {
      const m = emAndamento;
      const s = await auth.sessao();
      if (!m || !s) return false;
      interrompidas.add(m.id);
      porVoz.delete(m.id);
      emAndamento = null;
      pensando = false;
      pensandoRemotoAte = 0;
      pesquisandoAte = 0;
      if (relogioPendente) clearTimeout(relogioPendente);
      relogioPendente = null;
      falhasAqui.delete(m.id);
      const t = agora();
      await db.executar(
        `insert into messages (id, user_id, conversation_id, role, content, route, created_at, updated_at, dirty)
         values (?, ?, ?, 'assistant', ?, 'interrompido', ?, ?, 1)`,
        [novoId(), s.user.id, m.conversation_id, TEXTO_INTERROMPIDO, t, t],
      );
      avisar();
      agendarSync(0);
      return true;
    },
    novaConversa() {
      conversaAtual = null;
      erroChat = null;
      if (relogioPendente) clearTimeout(relogioPendente);
      relogioPendente = null;
      avisar();
    },
    /** Id da conversa aberta. null = conversa nova, gravada só na primeira mensagem. */
    async idAtual(): Promise<string | null> {
      return idConversaAtual();
    },
    /** Conversas vivas, da mais recente para a mais antiga. */
    async listarConversas(): Promise<{ id: string; title: string; updated_at: string }[]> {
      return db.consultar(
        `select id, coalesce(title, '') as title, updated_at from conversations
         where deleted_at is null order by updated_at desc`,
      );
    },
    /** Passa a ser a conversa atual. As mensagens dela carregam e a tela é avisada. */
    async abrirConversa(id: string) {
      const [c] = await db.consultar<{ id: string }>(
        `select id from conversations where id = ? and deleted_at is null`,
        [id],
      );
      if (!c || conversaAtual === id) {
        if (c) avisar();
        return;
      }
      conversaAtual = id;
      erroChat = null;
      if (relogioPendente) clearTimeout(relogioPendente);
      relogioPendente = null;
      avisar();
      void retomarPendente();
    },
    /**
     * Corta as pontas, limita a 80 caracteres e recusa título vazio.
     * Devolve false quando o título não serve (nada é gravado).
     */
    async renomearConversa(id: string, titulo: string): Promise<boolean> {
      const ok = await renomearConversaLocal(db, id, titulo, agora());
      if (ok) mudouLocal();
      return ok;
    },
    /** Exclusão suave da conversa e das mensagens. Se era a atual, abre a mais recente ou uma nova. */
    async apagarConversa(id: string) {
      const atual = await idConversaAtual();
      const proxima = await apagarConversaLocal(db, id, atual, agora());
      if (atual === id) {
        conversaAtual = proxima;
        erroChat = null;
        if (relogioPendente) clearTimeout(relogioPendente);
        relogioPendente = null;
      }
      mudouLocal();
    },
    /**
     * Envia uma pergunta. Se houver outra em aberto, responde aquela primeiro.
     * Devolve false se não deu para enviar agora (o texto deve voltar para o campo).
     */
    /** Avisa quando chega a resposta da IA (voz = a pergunta foi feita falando). */
    aoResponder(f: (m: Message, voz: boolean, fala: string | null) => void) {
      ouvintesResposta.add(f);
      return () => { ouvintesResposta.delete(f); };
    },
    /** Ação para o app do PC (abrir URL do Google, etc.). */
    aoAcaoCliente(f: (acao: { tipo: 'abrir_url'; url: string }) => void) {
      ouvintesAcaoCliente.add(f);
      return () => { ouvintesAcaoCliente.delete(f); };
    },
    /** Transcreve um áudio gravado (Groq Whisper, no servidor). */
    async transcrever(audio: Blob, nome = 'fala.webm'): Promise<string> {
      const form = new FormData();
      form.append('audio', audio, nome);
      // As últimas mensagens ajudam a acertar nomes ("Medieval Dynasty", não "medieval de Nastia").
      // Mensagens sensíveis ficam de fora.
      const id = await idConversaAtual();
      if (id) {
        const ultimas = await db.consultar<{ role: string; content: string }>(
          `select role, content from messages where conversation_id = ? and deleted_at is null and coalesce(sensitive, 0) = 0
           order by created_at desc, rowid desc limit 4`,
          [id],
        );
        const contexto = ultimas.reverse()
          .map((m) => `${m.role === 'user' ? 'Dono' : 'JARVIS'}: ${m.content.replace(/\s+/g, ' ').slice(0, 400)}`)
          .join('\n');
        if (contexto) form.append('contexto', contexto);
      }
      const { data, error } = await sb.functions.invoke('ia_transcrever', { body: form });
      if (error) throw new Error(await mensagemDeErro(error));
      return String(data?.texto ?? '').trim();
    },
    async enviar(texto: string, opcoes: { voz?: boolean } = {}): Promise<boolean> {
      const limpo = texto.trim();
      if (!limpo || pensando) return false;
      const s = await auth.sessao();
      if (!s) throw new Error('Faça login.');
      const aberta = await perguntaEmAberto();
      if (aberta && !(await pedirResposta(aberta))) return false;
      const t = agora();
      let conversa = await idConversaAtual();
      if (!conversa) {
        conversa = novoId();
        await db.executar(
          `insert into conversations (id, user_id, title, created_at, updated_at, dirty) values (?, ?, ?, ?, ?, 1)`,
          [conversa, s.user.id, limpo.slice(0, 60), t, t],
        );
        conversaAtual = conversa;
      }
      const idMsg = novoId();
      await db.executar(
        `insert into messages (id, user_id, conversation_id, role, content, created_at, updated_at, dirty)
         values (?, ?, ?, 'user', ?, ?, ?, 1)`,
        [idMsg, s.user.id, conversa, limpo, t, t],
      );
      if (opcoes.voz) porVoz.add(idMsg);
      await pedirResposta({ id: idMsg, conversation_id: conversa, content: limpo });
      return true;
    },
  };

  // ---------- memória (o que a IA aprendeu sobre o dono) ----------
  const memorias = {
    /** Tudo o que ele sabe, das mais importantes para as menos (banco local). */
    async listar(): Promise<Memory[]> {
      const linhas = await db.consultar<Omit<Memory, 'sensitive'> & { sensitive: number }>(
        `select * from memories where deleted_at is null order by importance desc, updated_at desc`,
      );
      return linhas.map((m) => ({ ...m, sensitive: !!m.sensitive }));
    },
    /** Esquecer = exclusão suave (some do app e da IA; nada é apagado de verdade). */
    async esquecer(id: string) {
      const t = agora();
      await db.executar(`update memories set deleted_at = ?, updated_at = ?, dirty = 1 where id = ?`, [t, t, id]);
      mudouLocal();
    },
  };

  // ---------- atividades recentes (a partir da tabela events) ----------
  const MAX_ATIVIDADES = 15;
  let eventosRecentes: JarvisEvent[] = [];
  let historicoCarregado = false;

  async function carregarHistorico() {
    const { data, error } = await sb
      .from('events')
      .select('*')
      .in('entity_type', ENTIDADES_ATIVIDADE)
      .order('created_at', { ascending: false })
      .limit(MAX_ATIVIDADES);
    if (error) return; // offline: a lista começa só com o que chegar ao vivo
    const vistos = new Set(eventosRecentes.map((e) => e.id));
    eventosRecentes = [...eventosRecentes, ...((data ?? []) as JarvisEvent[]).filter((e) => !vistos.has(e.id))]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, MAX_ATIVIDADES);
    historicoCarregado = true;
    avisar();
  }

  const atividades = {
    /** As últimas coisas que aconteceram, já em texto, com o nome do item (vem do banco local). */
    async listar(): Promise<Atividade[]> {
      const titulos = new Map<string, string>();
      for (const [tabela, coluna] of [
        ['tasks', 'title'], ['memories', 'coalesce(title, content)'], ['reminders', 'title'],
        ['projects', 'name'],
      ] as const) {
        const ids = eventosRecentes.filter((e) => e.entity_type === tabela && e.entity_id).map((e) => e.entity_id!);
        if (!ids.length) continue;
        const linhas = await db.consultar<{ id: string; titulo: string }>(
          `select id, ${coluna} as titulo from ${tabela} where id in (${ids.map(() => '?').join(', ')})`,
          ids,
        );
        for (const l of linhas) titulos.set(l.id, l.titulo);
      }
      return eventosRecentes.map((e) => ({
        id: e.id,
        texto: `${NOME_ENTIDADE[e.entity_type ?? ''] ?? 'Item'} ${NOME_ACAO[e.kind] ? NOME_ACAO[e.kind] + (FEMININAS.has(e.entity_type ?? '') ? 'a' : 'o') : e.kind}`,
        detalhe: (e.entity_id && titulos.get(e.entity_id)) || null,
        quando: e.created_at,
      }));
    },
    carregado: () => historicoCarregado,
  };

  function ligarSync() {
    if (!canal) {
      canal = ouvirEventos(sb, (e) => {
        // Outro aparelho pediu algo à IA: o cérebro mostra "pensando" aqui também, até a resposta chegar.
        if (e.kind === 'thinking') {
          pensandoRemotoAte = Date.now() + 60_000;
          if (relogioRemoto) clearTimeout(relogioRemoto);
          relogioRemoto = setTimeout(avisar, 60_500);
        } else if (e.kind === 'searching') {
          // A IA está pesquisando na internet (em qualquer aparelho).
          pesquisandoAte = Date.now() + 60_000;
        } else if (e.kind === 'created' && e.entity_type === 'messages') {
          pensandoRemotoAte = 0;
          pesquisandoAte = 0;
        }
        const entraNaLista = !!e.entity_type && ENTIDADES_ATIVIDADE.includes(e.entity_type);
        if (entraNaLista && !eventosRecentes.some((x) => x.id === e.id)) {
          eventosRecentes = [e, ...eventosRecentes].slice(0, MAX_ATIVIDADES);
        }
        ouvintesEvento.forEach((f) => f(e));
        avisar();
        if (e.entity_type && TABELAS_SYNC.some((t) => t.nome === e.entity_type)) agendarSync(150);
      });
      void carregarHistorico();
    }
    relogio ??= setInterval(() => void sincronizar(), 60_000);
    agendarSync(0);
  }

  // ---------- estado da IA (o que o cérebro mostra) ----------
  let pensandoRemotoAte = 0;
  let pesquisandoAte = 0;
  let relogioRemoto: ReturnType<typeof setTimeout> | null = null;
  const ia = {
    /** 'pensando' enquanto este aparelho ou outro espera uma resposta da IA. */
    estado(): EstadoIA {
      const pensandoAgora = pensando || pensandoRemotoAte > Date.now();
      if (pensandoAgora && pesquisandoAte > Date.now()) return 'pesquisando';
      return pensandoAgora ? 'pensando' : 'repouso';
    },
  };

  function desligarSync() {
    if (canal) void sb.removeChannel(canal);
    canal = null;
    eventosRecentes = [];
    historicoCarregado = false;
    if (relogio) clearInterval(relogio);
    relogio = null;
  }

  /** Finanças (Fase 4 · etapa 6): direto no Supabase, sem banco local. */
  const financas = criarFinancas(sb, () => hojeSP());
  const investimentos = criarInvestimentos(sb);

  /** Avisos (Fase 3). O vigia roda no servidor; o aparelho só diz que está aberto. */
  const avisos = {
    /**
     * Sinal de "aberto" (a cada minuto): com ele, o vigia entrega no aparelho em vez do celular.
     * Também garante as preferências padrão das contas novas. Falha calada: sem internet, tudo bem.
     */
    async presenca(aparelho: string, plataforma: 'pc' | 'android', nome?: string, tokenPush?: string | null) {
      const { data } = await sb.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid) return;
      await sb.from('devices').upsert(
        {
          id: aparelho, user_id: uid, platform: plataforma, name: nome ?? null, seen_at: new Date().toISOString(),
          // undefined = não mexe no token já gravado
          ...(tokenPush !== undefined ? { push_token: tokenPush } : {}),
        },
        { onConflict: 'id' },
      );
      await sb.from('notice_settings').upsert({ user_id: uid }, { onConflict: 'user_id', ignoreDuplicates: true });
    },

    // ----- aba Avisos: lê e escreve direto no Supabase (avisos não ficam no banco local) -----

    /** Últimos avisos (os de dentro de um grupo vêm junto, com group_id). Sem internet: lança erro. */
    async listar(limite = 60): Promise<Notice[]> {
      const { data, error } = await sb.from('notices')
        .select('id, kind, entity_type, entity_id, title, body, reason, priority, status, channels, scheduled_for, sent_at, read_at, group_id, created_at')
        .is('deleted_at', null).order('created_at', { ascending: false }).limit(limite);
      if (error) throw new Error(error.message);
      return (data ?? []) as Notice[];
    },
    /** Quantos avisos enviados ainda não foram vistos (para o selo da aba). */
    async naoLidos(): Promise<number> {
      const { count } = await sb.from('notices').select('id', { count: 'exact', head: true })
        .is('deleted_at', null).is('read_at', null).is('group_id', null).eq('status', 'enviado');
      return count ?? 0;
    },
    /** Marca como vistos (todos os enviados, se `ids` não vier). */
    async marcarLidos(ids?: string[]) {
      let q = sb.from('notices').update({ read_at: new Date().toISOString() }).is('read_at', null).is('deleted_at', null);
      q = ids?.length ? q.in('id', ids) : q.eq('status', 'enviado');
      const { error } = await q;
      if (error) throw new Error(error.message);
    },
    async preferencias(): Promise<NoticeSettings> {
      const { data, error } = await sb.from('notice_settings')
        .select('id, enabled, quiet_start, quiet_end, morning_at, evening_at').is('deleted_at', null).limit(1).maybeSingle();
      if (error) throw new Error(error.message);
      if (data) return data as NoticeSettings;
      const r = await sb.from('notice_settings').insert({}).select('id, enabled, quiet_start, quiet_end, morning_at, evening_at').single();
      if (r.error) throw new Error(r.error.message);
      return r.data as NoticeSettings;
    },
    /** Muda as preferências. Horas em "HH:MM". */
    async salvarPreferencias(m: Partial<Omit<NoticeSettings, 'id'>>): Promise<NoticeSettings> {
      const atual = await avisos.preferencias();
      const { data, error } = await sb.from('notice_settings').update(m).eq('id', atual.id)
        .select('id, enabled, quiet_start, quiet_end, morning_at, evening_at').single();
      if (error) throw new Error(error.message);
      return data as NoticeSettings;
    },
    /** Regras que mudam algo (desligado, silenciado ainda valendo ou hora fixa). `nome` = item, quando é de um item só. */
    async regras(): Promise<(NoticeRule & { nome: string | null })[]> {
      const { data, error } = await sb.from('notice_rules')
        .select('id, kind, entity_id, active, fixed_time, muted_until, note').is('deleted_at', null);
      if (error) throw new Error(error.message);
      const agora = Date.now();
      const valendo = ((data ?? []) as NoticeRule[])
        .filter((r) => !r.active || (r.muted_until && Date.parse(r.muted_until) > agora) || r.fixed_time);
      // nome do item: procura no banco local (tarefas, lembretes, projetos)
      const nomes = new Map<string, string>();
      for (const t of await tarefas.listar()) nomes.set(t.id, t.title);
      for (const l of await lembretes.listar()) nomes.set(l.id, l.title);
      for (const p of await projetos.listar()) nomes.set(p.id, p.name);
      return valendo.map((r) => ({ ...r, nome: r.entity_id ? nomes.get(r.entity_id) ?? 'item apagado' : null }));
    },
    /** Desfaz a regra: volta a avisar como padrão (exclusão suave). */
    async removerRegra(id: string) {
      const { error } = await sb.from('notice_rules').update({ deleted_at: new Date().toISOString() }).eq('id', id);
      if (error) throw new Error(error.message);
    },
  };

  // ---------- like/deslike e lições (direto no Supabase; o servidor escreve a lição) ----------
  type Avaliacao = 'like' | 'dislike';
  const feedback = {
    /** Avaliações das respostas de uma conversa: id da mensagem -> like/deslike. */
    async daConversa(conversationId: string): Promise<Map<string, Avaliacao>> {
      const { data, error } = await sb.from('message_feedback').select('message_id, rating')
        .eq('conversation_id', conversationId).is('deleted_at', null);
      if (error) throw new Error(error.message);
      return new Map((data ?? []).map((f) => [f.message_id as string, f.rating as Avaliacao]));
    },
    /**
     * Like, deslike (com o motivo) ou null para tirar. No deslike, devolve a lição que o J.A.R.V.I.S.
     * aprendeu e a frase de confirmação ("Entendido, Senhor: ...").
     */
    async avaliar(messageId: string, rating: Avaliacao | null, motivo?: string):
      Promise<{ rating: Avaliacao | null; licao?: string; frase?: string; refeito?: string }> {
      const { data, error } = await sb.functions.invoke('ia_conversar', {
        body: { feedback: { message_id: messageId, rating, reason: motivo ?? null } },
      });
      if (error) throw new Error(await mensagemDeErro(error));
      return data as { rating: Avaliacao | null; licao?: string; frase?: string; refeito?: string };
    },
    /** Lições ativas (o que ele aprendeu). */
    async licoes(): Promise<{
      id: string; lesson: string; kind: 'evitar' | 'manter'; scope: string;
      hits: number; created_at: string; sensitive: boolean;
    }[]> {
      const { data, error } = await sb.from('assistant_lessons')
        .select('id, lesson, kind, scope, hits, created_at, sensitive')
        .eq('active', true).is('deleted_at', null).order('created_at');
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    /**
     * Esquece uma lição (exclusão suave). O recibo é o mesmo de `licoes_esquecer`:
     * "desfaz" no chat restaura a lição por 24 h.
     */
    async esquecerLicao(id: string) {
      const campos = 'id, lesson, kind, scope, active, hits, sensitive, created_at, source_feedback_id, deleted_at';
      const { data: antes, error: erroAntes } = await sb.from('assistant_lessons').select(campos)
        .eq('id', id).is('deleted_at', null).maybeSingle();
      if (erroAntes) throw new Error(erroAntes.message);
      if (!antes) return;
      const { data: depois, error } = await sb.from('assistant_lessons')
        .update({ deleted_at: new Date().toISOString() }).eq('id', id).select(campos).single();
      if (error) throw new Error(error.message);
      const { error: erroRecibo } = await sb.from('undo_receipts').insert({
        action: 'licoes_esquecer', entity_type: 'assistant_lessons', entity_id: id, before: antes, after: depois,
      });
      if (erroRecibo) console.warn('lições: recibo não gravado', erroRecibo.message);
    },
  };

  // ---------- conexões (Google): o app só lê; conectar/desconectar passa pela Edge Function ----------
  const conexoes = {
    async google(): Promise<{ email: string | null; status: 'ativa' | 'expirada' | 'revogada'; escopos: string[] } | null> {
      const { data, error } = await sb.from('integrations').select('account_email, status, scopes')
        .eq('provider', 'google').is('deleted_at', null).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? { email: data.account_email as string | null, status: data.status, escopos: data.scopes ?? [] } : null;
    },
    /** URL do Google para o dono permitir o acesso (o app abre no navegador). */
    async iniciarGoogle(): Promise<string> {
      const { data, error } = await sb.functions.invoke('google_conectar', { body: { acao: 'iniciar' } });
      if (error) throw new Error(await mensagemDeErro(error));
      return data.url as string;
    },
    /** Revoga no Google e apaga o acesso guardado. */
    async desconectarGoogle(): Promise<void> {
      const { error } = await sb.functions.invoke('google_conectar', { body: { acao: 'desconectar' } });
      if (error) throw new Error(await mensagemDeErro(error));
    },
  };

  // Nome de canal Realtime repetido devolve o canal já assinado, e o `.on` depois do `subscribe` lança erro
  // (foi o que quebrou as abas na v0.2.0). Cada ouvinte ganha o próprio canal.
  const canalUnico = (base: string) => `${base}-${novoId()}`;

  // Computador (Fase 4 · etapa 7): o servidor grava o pedido; o PC executa e devolve o resultado.
  const criacoes = {
    async porIds(ids: string[]): Promise<{
      id: string; prompt: string; status: string; local_path: string | null;
      kind: string; roteiro: unknown; storage_path: string | null;
    }[]> {
      if (!ids.length) return [];
      const { data, error } = await sb.from('creations')
        .select('id, prompt, status, local_path, kind, roteiro, storage_path')
        .in('id', ids).is('deleted_at', null);
      if (error) throw new Error(error.message);
      return (data ?? []) as {
        id: string; prompt: string; status: string; local_path: string | null;
        kind: string; roteiro: unknown; storage_path: string | null;
      }[];
    },
    async listar(limite = 40): Promise<{ id: string; prompt: string; status: string; local_path: string | null; created_at: string }[]> {
      const { data, error } = await sb.from('creations').select('id, prompt, status, local_path, created_at')
        .is('deleted_at', null).order('created_at', { ascending: false }).limit(limite);
      if (error) throw new Error(error.message);
      return (data ?? []) as { id: string; prompt: string; status: string; local_path: string | null; created_at: string }[];
    },
    /** Bytes da imagem guardada no bucket privado `criacoes` (null se não houver). */
    async baixar(id: string): Promise<Blob | null> {
      const { data: linha, error } = await sb.from('creations').select('storage_path').eq('id', id).maybeSingle();
      if (error) throw new Error(error.message);
      const caminho = (linha as { storage_path?: string | null } | null)?.storage_path;
      if (!caminho) return null;
      const { data, error: erroBaixar } = await sb.storage.from('criacoes').download(caminho);
      if (erroBaixar) throw new Error(erroBaixar.message);
      return data;
    },
    /**
     * Pega a montagem só se ainda está em `roteiro`. Uma linha = este PC monta;
     * zero = outro PC já pegou.
     */
    async assumirMontagem(id: string): Promise<boolean> {
      const { data, error } = await sb.from('creations').update({ status: 'montando' })
        .eq('id', id).eq('status', 'roteiro').select('id');
      if (error) throw new Error(error.message);
      return (data?.length ?? 0) === 1;
    },
    /** Bytes de um arquivo do bucket `criacoes` pelo caminho (as cenas do vídeo). */
    async baixarArquivo(caminho: string): Promise<Blob | null> {
      if (!caminho) return null;
      const { data, error } = await sb.storage.from('criacoes').download(caminho);
      if (error || !data) return null;
      return data;
    },
    /** Sobe o .webm montado no PC e marca a criação como pronta. */
    async enviarVideo(id: string, blob: Blob): Promise<void> {
      const { data } = await sb.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid) throw new Error('sem sessão');
      const caminho = `${uid}/${id}.webm`;
      const { error: erroUp } = await sb.storage.from('criacoes').upload(caminho, blob, {
        contentType: 'video/webm', upsert: true,
      });
      if (erroUp) throw new Error(erroUp.message);
      const { error } = await sb.from('creations').update({ status: 'pronta', storage_path: caminho }).eq('id', id);
      if (error) throw new Error(error.message);
    },
    async falharMontagem(id: string, motivo: string): Promise<void> {
      const { error } = await sb.from('creations').update({ status: 'erro', error: motivo }).eq('id', id);
      if (error) throw new Error(error.message);
    },
    async marcarCaminho(id: string, localPath: string): Promise<void> {
      const { error } = await sb.from('creations').update({ local_path: localPath, status: 'pronta' }).eq('id', id);
      if (error) throw new Error(error.message);
    },
  };

  const computador = {
    /** INSERT de pedido pendente. Devolve a função que solta o canal. */
    ouvir(f: (cmd: PcComando) => void) {
      const canal = sb.channel(canalUnico('pc-commands'))
        .on('postgres_changes', {
          event: 'INSERT', schema: 'public', table: 'pc_commands', filter: 'status=eq.pendente',
        }, (m) => {
          const linha = m.new as PcComando;
          if (linha?.id && linha.status === 'pendente') f(linha);
        })
        .on('postgres_changes', {
          event: 'UPDATE', schema: 'public', table: 'pc_commands', filter: 'status=eq.pendente',
        }, (m) => {
          const linha = m.new as PcComando;
          if (linha?.id && linha.status === 'pendente') f(linha);
        })
        .subscribe();
      return () => { void sb.removeChannel(canal); };
    },
    /** Pendentes ainda no banco (os de quando o app estava fechado). */
    async pendentes(): Promise<PcComando[]> {
      const { data, error } = await sb.from('pc_commands')
        .select('id, kind, args, status, result, created_at')
        .eq('status', 'pendente').is('deleted_at', null)
        .order('created_at', { ascending: true }).limit(30);
      if (error) throw new Error(error.message);
      return (data ?? []) as PcComando[];
    },
    /**
     * Marca executando só se ainda está pendente; feito/falhou só se está executando;
     * cancelado só se ainda está pendente. Zero linhas = outro passo já pegou.
     */
    async concluir(
      id: string,
      status: 'executando' | 'feito' | 'falhou' | 'cancelado' | 'aguardando_cf',
      result: Record<string, unknown> | null,
      esperadoForcado?: 'pendente' | 'executando',
    ) {
      const agora = new Date().toISOString();
      const patch: Record<string, unknown> = { status };
      const esperado = esperadoForcado ?? (
        status === 'feito' || status === 'falhou' || status === 'aguardando_cf' ? 'executando' : 'pendente'
      );
      if (status === 'executando') patch.started_at = agora;
      else if (status === 'aguardando_cf') patch.result = result;
      else {
        patch.finished_at = agora;
        patch.result = result;
      }
      const { data, error } = await sb.from('pc_commands').update(patch)
        .eq('id', id).eq('status', esperado).is('deleted_at', null).select('id');
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error('ja-pego');
    },
    /** Sessão de controle ainda dentro do prazo. */
    async sessaoAtiva(): Promise<PcSessao | null> {
      const { data, error } = await sb.from('pc_sessions')
        .select('id, authorized_until, ended_at, ended_by, reason')
        .is('ended_at', null).is('deleted_at', null)
        .gt('authorized_until', new Date().toISOString())
        .order('authorized_until', { ascending: false }).limit(1);
      if (error) throw new Error(error.message);
      return (data?.[0] as PcSessao | undefined) ?? null;
    },
    /** Liga ou estende o modo controle. Minutos entre 5 e 240; o padrão é 30. */
    async assumir(minutos = 30, motivo?: string): Promise<PcSessao> {
      const m = Math.min(240, Math.max(5, Math.round(minutos) || 30));
      const ate = new Date(Date.now() + m * 60_000).toISOString();
      const ativa = await this.sessaoAtiva();
      if (ativa) {
        const { data, error } = await sb.from('pc_sessions')
          .update({ authorized_until: ate }).eq('id', ativa.id).select('id, authorized_until, ended_at, ended_by, reason').single();
        if (error) throw new Error(error.message);
        return data as PcSessao;
      }
      const { data, error } = await sb.from('pc_sessions')
        .insert({ authorized_until: ate, reason: motivo?.trim() || null })
        .select('id, authorized_until, ended_at, ended_by, reason').single();
        if (error) throw new Error(error.message);
        return data as PcSessao;
    },
    /** Encerra a sessão aberta e cancela os pedidos dela que ainda não terminaram. */
    async soltar(por: 'dono' | 'tempo' | 'panico'): Promise<void> {
      const agora = new Date().toISOString();
      let q = sb.from('pc_sessions').select('id').is('ended_at', null).is('deleted_at', null);
      if (por === 'tempo') q = q.lte('authorized_until', agora);
      const { data, error } = await q.order('created_at', { ascending: false }).limit(1);
      if (error) throw new Error(error.message);
      const id = (data?.[0] as { id?: string } | undefined)?.id;
      if (!id) return;
      const fim = await sb.from('pc_sessions').update({ ended_at: agora, ended_by: por }).eq('id', id).is('ended_at', null);
      if (fim.error) throw new Error(fim.error.message);
      const cmds = await sb.from('pc_commands').update({
        status: 'cancelado', finished_at: agora, result: { motivo: por },
      }).eq('session_id', id).in('status', ['pendente', 'executando', 'aguardando_cf']).is('deleted_at', null);
      if (cmds.error) throw new Error(cmds.error.message);
    },
    /** INSERT e UPDATE de pc_sessions (a faixa abre e fecha com isso). */
    ouvirSessoes(f: () => void) {
      const canal = sb.channel(canalUnico('pc-sessions'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pc_sessions' }, () => f())
        .subscribe();
      return () => { void sb.removeChannel(canal); };
    },
  };

  async function invocarChaves<T>(body: Record<string, unknown>): Promise<T> {
    const { data, error } = await sb.functions.invoke('chaves', { body });
    if (error) {
      const j = await corpoDoErro(error);
      avisarFaltaDeChaves(j);
      const codigo = j?.codigo ?? '';
      const texto = j?.erro
        || (codigo === 'recusada' ? 'A chave foi recusada. Cole uma nova.'
          : codigo === 'servico_fora' ? 'O serviço não respondeu. Tente de novo em instantes.'
          : codigo === 'chave_em_uso' ? 'Essa chave já está ligada a outra conta do JARVIS.'
          : codigo === 'gemini_verificacao' ? 'O Google pede para confirmar pelo celular: abra o AI Studio e siga o QR code.'
          : codigo === 'limite' ? 'Muitas tentativas nesta hora. Espere e tente de novo.'
          : 'Não consegui usar as chaves.');
      throw new Error(texto);
    }
    return data as T;
  }

  const chaves = {
    status: () => invocarChaves<StatusChaves>({ acao: 'status' }),
    salvar: (chave: string, servico?: ServicoChave) =>
      invocarChaves<{ ok: true; servico: ServicoChave; final: string }>({
        acao: 'salvar', chave, ...(servico ? { servico } : {}),
      }),
    remover: (servico: ServicoChave) => invocarChaves<{ ok: true }>({ acao: 'remover', servico }),
  };

  return {
    iniciar,
    auth,
    avisos,
    chaves,
    computador,
    financas,
    investimentos,
    feedback,
    conexoes,
    criacoes,
    tarefas,
    projetos,
    lembretes,
    atividades,
    chat,
    ia,
    memorias,
    sincronizar,
    estado: () => ({ estado, ultimoErro }),
    /** Avisa quando algo local mudou (para a tela recarregar). */
    aoMudar(f: Ouvinte) {
      ouvintes.add(f);
      return () => { ouvintes.delete(f); };
    },
    /** Cada evento real do núcleo (o cérebro vai pulsar com isso). */
    aoEvento(f: (e: JarvisEvent) => void) {
      ouvintesEvento.add(f);
      return () => { ouvintesEvento.delete(f); };
    },
  };
}

function criarInvestimentos(sb: SupabaseClient) {
  async function chamar<T>(body: Record<string, unknown>): Promise<T> {
    const { data, error } = await sb.functions.invoke('investimentos', { body });
    if (error) {
      let codigo = error.message;
      const ctx = (error as { context?: { clone?: () => { json: () => Promise<{ erro?: string }> } } }).context;
      if (ctx && typeof ctx.clone === 'function') {
        try {
          const j = await ctx.clone().json();
          if (j?.erro) codigo = String(j.erro);
        } catch { /* o corpo não era JSON */ }
      }
      throw new Error(codigo);
    }
    if (data && typeof data === 'object' && 'erro' in data && (data as { erro?: unknown }).erro) {
      throw new Error(String((data as { erro: unknown }).erro));
    }
    return data as T;
  }
  return {
    modo: () => chamar<{ modo: 'completo' | 'educativo' }>({ acao: 'modo' }),
    salvarPerfil: (respostas: Record<string, string>) => chamar<{ perfil: Perfil }>({ acao: 'perfil_salvar', respostas }),
    async perfil(): Promise<PerfilSalvo | null> {
      const { data, error } = await sb.from('invest_profiles')
        .select('id, perfil, respostas, data').is('deleted_at', null).maybeSingle();
      if (error) throw new Error(error.message);
      return (data as PerfilSalvo | null) ?? null;
    },
    simular: (valorCentavos: number) => chamar<Simulacao>({ acao: 'simular', valor_centavos: valorCentavos }),
    analisar: (refazer?: boolean) => chamar<AnaliseCompleta>({ acao: 'analisar', ...(refazer ? { refazer: true } : {}) }),
    historico: () => chamar<{ dias: HistoricoDia[] }>({ acao: 'historico' }),
  };
}

export type Jarvis = ReturnType<typeof criarJarvis>;

/** Projeto com o progresso, como a lista mostra. */
export type ProjetoResumo = Project & { total: number; feitas: number };

/** Pedido para o PC executar (Fase 4 · etapa 7). */
export interface PcComando {
  id: string;
  kind: 'abrir' | 'midia' | 'achar_arquivo' | 'ver_tela' | 'controlar' | 'comando' | 'digitar' | 'salvar_criacao' | 'apagar_criacao';
  args: Record<string, unknown>;
  status: string;
  result?: Record<string, unknown> | null;
  created_at: string;
}
/** Sessão em que o J.A.R.V.I.S. pode clicar e digitar. */
export interface PcSessao {
  id: string;
  authorized_until: string;
  ended_at: string | null;
  ended_by: 'dono' | 'tempo' | 'panico' | null;
  reason: string | null;
}

