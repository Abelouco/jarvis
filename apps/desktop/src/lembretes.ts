// Vigia de lembretes (Fase 2 · Etapa 2): avisa na hora certa enquanto o app está aberto.
// Aviso = notificação do Windows + faixa no app (Feito / +10 min). Com "alarme", toca um som até o dono responder.
// Lembrete que venceu com o app fechado avisa assim que o app abrir.
// A aba saiu: criar/editar é pela conversa; a aba Hoje ainda lista os do dia.
import { hojeSP, partesSP, somarDias, type Reminder } from '@jarvis/core';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow, UserAttentionType } from '@tauri-apps/api/window';
import { jarvis } from './jarvis';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const CURTO = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

function rotuloData(data: string) {
  const hoje = hojeSP();
  if (data === hoje) return 'hoje';
  if (data === somarDias(hoje, 1)) return 'amanhã';
  if (data === somarDias(hoje, -1)) return 'ontem';
  const [, m, d] = data.split('-');
  return `${CURTO[new Date(`${data}T12:00:00Z`).getUTCDay()]} ${d}/${m}`;
}
const quando = (l: Pick<Reminder, 'remind_at'>) => {
  const { data, hora } = partesSP(l.remind_at);
  return `${rotuloData(data)} · ${hora}`;
};

interface Opcoes {
  /** Pulso no núcleo quando um lembrete dispara. */
  pulsar?: () => void;
  /** Fala o aviso (se a voz estiver ligada). */
  falar?: (texto: string) => void;
}

/** Só o vigia: faixa, toast do Windows e alarme. Sem formulário nem lista. */
export function ligarVigiaLembretes(op: Opcoes = {}) {
  const CHAVE = 'jarvis.lembretes.avisados';
  const avisados = new Set<string>(JSON.parse(localStorage.getItem(CHAVE) ?? '[]') as string[]);
  const guardar = () => localStorage.setItem(CHAVE, JSON.stringify([...avisados].slice(-300)));
  const sonecas = new Map<string, number>();
  const faixa = document.createElement('div');
  faixa.className = 'avisos-lembrete';
  document.body.append(faixa);
  let somAlarme: (() => void) | null = null;

  async function notificarWindows(titulo: string, corpo: string) {
    try {
      await invoke('notificar', { titulo, corpo });
    } catch (e) {
      console.warn('lembretes: notificação do Windows falhou', e);
    }
  }

  async function chamarAtencao(alarme: boolean) {
    try {
      const w = getCurrentWindow();
      if (alarme) {
        await w.unminimize();
        await w.show();
        await w.setFocus();
      } else if (!(await w.isFocused())) {
        await w.requestUserAttention(UserAttentionType.Critical);
      }
    } catch (e) {
      console.warn('lembretes: não consegui chamar atenção', e);
    }
  }

  function tocarAlarme() {
    if (somAlarme) return;
    const ctx = new AudioContext();
    const bipe = () => {
      for (const [i, f] of [880, 660, 880].entries()) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.22);
        g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.22 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.22 + 0.2);
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + i * 0.22);
        o.stop(ctx.currentTime + i * 0.22 + 0.21);
      }
    };
    bipe();
    const t = setInterval(bipe, 1600);
    somAlarme = () => {
      clearInterval(t);
      void ctx.close();
      somAlarme = null;
    };
  }
  function pararAlarmeSeNinguem() {
    if (!faixa.querySelector('[data-alarme="1"]')) somAlarme?.();
  }

  function mostrarAviso(l: Reminder) {
    if (faixa.querySelector(`[data-id="${l.id}"]`)) return;
    const el = document.createElement('div');
    el.className = 'aviso-lembrete';
    el.dataset.id = l.id;
    el.dataset.alarme = l.alarm ? '1' : '0';
    el.innerHTML = `<span class="sino">${l.alarm ? '⏰' : '🔔'}</span>
      <div class="txt"><strong>${esc(l.title)}</strong><small>${quando(l)}${l.notes ? ` · ${esc(l.notes.slice(0, 80))}` : ''}</small></div>
      <button data-a="soneca">+10 min</button><button data-a="feito" class="feito">Feito</button>`;
    el.onclick = async (e) => {
      const a = (e.target as HTMLElement).closest<HTMLButtonElement>('button')?.dataset.a;
      if (!a) return;
      el.remove();
      pararAlarmeSeNinguem();
      if (a === 'feito') await jarvis.lembretes.concluir(l.id);
      else if (!(await jarvis.lembretes.adiar(l.id, 10))) sonecas.set(l.id, Date.now() + 10 * 60_000);
    };
    faixa.append(el);
  }

  function avisar(l: Reminder) {
    mostrarAviso(l);
    op.pulsar?.();
    if (l.alarm) tocarAlarme();
    op.falar?.(`Senhor, lembrete: ${l.title}.`);
    void chamarAtencao(l.alarm);
    void notificarWindows(l.title, `Lembrete · ${quando(l)}${l.notes ? `
${l.notes}` : ''}`);
  }

  async function vigiar() {
    const agora = Date.now();
    const todos = await jarvis.lembretes.listar();
    for (const l of todos) {
      if (l.done_at || l.deleted_at) continue;
      const soneca = sonecas.get(l.id);
      const chave = `${l.id}|${l.remind_at}`;
      if (soneca) {
        if (soneca <= agora) {
          sonecas.delete(l.id);
          avisar(l);
        }
        continue;
      }
      if (Date.parse(l.remind_at) > agora || avisados.has(chave)) continue;
      avisados.add(chave);
      guardar();
      if (agora - Date.parse(l.remind_at) > 12 * 3600_000) continue;
      avisar(l);
    }
    const ativos = new Set(todos.filter((l) => !l.done_at).map((l) => l.id));
    faixa.querySelectorAll<HTMLElement>('.aviso-lembrete').forEach((el) => {
      if (!ativos.has(el.dataset.id!) && !sonecas.has(el.dataset.id!)) el.remove();
    });
    pararAlarmeSeNinguem();
  }

  setInterval(() => void vigiar(), 15_000);
  setTimeout(() => void vigiar(), 3_000);
}
