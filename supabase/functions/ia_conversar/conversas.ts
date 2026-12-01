// Ferramentas sobre o próprio histórico de conversas: listar, renomear e apagar (com `cf_`).
// Apagar é exclusão suave da conversa e das mensagens dela; o app abre uma conversa nova se a atual sumir.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { normalizar } from './sensivel.ts';
import { falha, pedirConfirmacao, recibo, registrar, type ResultadoFerramenta } from './tarefas.ts';

const ok = (ferramenta: string, resumo: string, texto: string, fatos: Record<string, unknown> = {}, ids: string[] = []): ResultadoFerramenta =>
  ({ ferramenta, ok: true, resumo, fatos: { conversas: true, ...fatos }, texto, ids });
const erro = (ferramenta: string, msg: string): ResultadoFerramenta => ({ ...falha(ferramenta, msg), fatos: { conversas: true } });

interface Conversa { id: string; title: string | null; updated_at: string }

async function vivas(sb: SupabaseClient): Promise<Conversa[]> {
  const { data, error } = await sb.from('conversations').select('id, title, updated_at')
    .is('deleted_at', null).order('updated_at', { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  return (data ?? []) as Conversa[];
}

const titulo = (c: Conversa) => (c.title ?? '').trim() || 'Conversa sem título';

/** Conversa que melhor bate com o texto ("a do Neymar", "a última"). */
export function acharConversa(lista: Conversa[], ref: string): Conversa | null {
  const r = normalizar(ref);
  if (/\b(ultima|mais recente|esta|essa|atual)\b/.test(r)) return lista[0] ?? null;
  const palavras = r.split(/\s+/).filter((p) => p.length > 2);
  let melhor: Conversa | null = null;
  let nota = 0;
  for (const c of lista) {
    const t = normalizar(titulo(c));
    const n = t === r ? 100 : palavras.filter((p) => t.includes(p)).length;
    if (n > nota) { nota = n; melhor = c; }
  }
  return nota > 0 ? melhor : null;
}

registrar({
  ferramentas: `
conversas_listar {quantos?: número}
conversas_renomear {ref: "título atual ou 'a última'", titulo: "novo título"}
conversas_apagar {todas?: true, refs?: ["título da conversa", ...]}`,
  regras: [
    '- HISTÓRICO DE CONVERSAS: "apaga todo o histórico/registro de conversas/chats" -> conversas_apagar {todas: true}. "apaga a conversa sobre X" -> conversas_apagar {refs: ["X"]}. Sempre pede confirmação; nunca diga que apagou sem a ferramenta.',
    '- "renomeia a conversa X para Y" -> conversas_renomear. "quais conversas eu tenho" -> conversas_listar.',
    '- Regra geral: dados do próprio dono (tarefas, lembretes, finanças, memórias, lições, conversas, avisos) se mudam pelas ferramentas. Sem ferramenta para o pedido, diga com clareza que ainda não consegue; nunca finja que fez nem escreva "estou apagando".',
  ],
  detector: /\b(conversas?|historico|registro de conversa|chats?)\b/,
  executores: {
    async conversas_listar(ctx, a) {
      const n = Math.min(Math.max(Number(a.quantos) || 10, 1), 30);
      const lista = await vivas(ctx.sb);
      if (!lista.length) return ok('conversas_listar', '0', 'Não há conversas salvas.');
      const linhas = lista.slice(0, n).map((c, i) => `${i + 1}. **${titulo(c)}**`);
      return ok('conversas_listar', `${lista.length}`, `${lista.length} conversa${lista.length > 1 ? 's' : ''}:\n${linhas.join('\n')}`, {}, lista.slice(0, n).map((c) => c.id));
    },
    async conversas_renomear(ctx, a) {
      const novo = String(a.titulo ?? '').trim().slice(0, 80);
      if (!novo) return erro('conversas_renomear', 'Qual o novo título?');
      const c = acharConversa(await vivas(ctx.sb), String(a.ref ?? 'a última'));
      if (!c) return erro('conversas_renomear', 'Não achei essa conversa.');
      const { error } = await ctx.sb.from('conversations').update({ title: novo }).eq('id', c.id);
      if (error) return erro('conversas_renomear', error.message);
      await recibo(ctx.sb, 'conversas_renomear', { id: c.id, title: c.title }, { id: c.id, title: novo }, 'conversations');
      return ok('conversas_renomear', 'renomeada', `Renomeei **${titulo(c)}** para **${novo}**.`, {}, [c.id]);
    },
    async conversas_apagar(ctx, a) {
      const lista = await vivas(ctx.sb);
      if (!lista.length) return ok('conversas_apagar', '0', 'Não há conversas para apagar.');
      let alvo: Conversa[];
      const avisos: string[] = [];
      if (a.todas === true || a.todas === 'true') alvo = lista;
      else {
        const refs = (Array.isArray(a.refs) ? a.refs : [a.refs ?? a.ref]).map(String).filter((s) => s && s !== 'undefined');
        alvo = [];
        for (const r of refs) {
          const c = acharConversa(lista, r);
          if (c && !alvo.includes(c)) alvo.push(c); else if (!c) avisos.push(`Não achei "${r}".`);
        }
      }
      if (!alvo.length) return erro('conversas_apagar', avisos.join('\n') || 'Qual conversa devo apagar?');
      const descricao = alvo.length === lista.length
        ? `apagar todo o histórico (${alvo.length} conversa${alvo.length > 1 ? 's' : ''}, inclusive esta)`
        : `apagar ${alvo.length} conversa${alvo.length > 1 ? 's' : ''}`;
      const c = await pedirConfirmacao(ctx.sb, 'conversas_apagar', alvo.map((x) => ({ id: x.id, title: titulo(x) })), descricao);
      return { ...c, fatos: { ...c.fatos, conversas: true }, texto: c.texto + (avisos.length ? `\n\n${avisos.join('\n')}` : '') };
    },
  },
  confirmar: {
    async conversas_apagar(ctx, ids) {
      const agora = new Date().toISOString();
      const { data, error } = await ctx.sb.from('conversations').update({ deleted_at: agora })
        .in('id', ids).is('deleted_at', null).select('id');
      if (error) return erro('jarvis_confirmar', error.message);
      const apagadas = (data ?? []).map((d) => d.id as string);
      if (!apagadas.length) return erro('jarvis_confirmar', 'Essas conversas já não existem.');
      const { error: em } = await ctx.sb.from('messages').update({ deleted_at: agora })
        .in('conversation_id', apagadas).is('deleted_at', null);
      if (em) console.warn('conversas: mensagens não apagadas', em.message);
      await recibo(ctx.sb, 'conversas_apagar', null, { ids: apagadas, deleted_at: agora }, 'conversations');
      return ok('jarvis_confirmar', `${apagadas.length} apagadas`,
        `Pronto: apaguei ${apagadas.length} conversa${apagadas.length > 1 ? 's' : ''}. O app abre uma conversa nova. Se mudar de ideia em até 24 h, diga "desfaz".`,
        { acao: 'conversas_apagar' }, apagadas);
    },
  },
  desfazer: {
    async conversations(ctx, r) {
      const depois = r.after as { ids?: string[]; deleted_at?: string; id?: string; title?: string } | null;
      if (depois?.ids && depois.deleted_at) {
        await ctx.sb.from('conversations').update({ deleted_at: null }).in('id', depois.ids).eq('deleted_at', depois.deleted_at);
        await ctx.sb.from('messages').update({ deleted_at: null }).in('conversation_id', depois.ids).eq('deleted_at', depois.deleted_at);
        return `${depois.ids.length} conversa(s) restaurada(s)`;
      }
      const antes = r.before as { id?: string; title?: string | null } | null;
      if (antes?.id) {
        await ctx.sb.from('conversations').update({ title: antes.title ?? null }).eq('id', antes.id);
        return 'título da conversa';
      }
      return null;
    },
  },
});
