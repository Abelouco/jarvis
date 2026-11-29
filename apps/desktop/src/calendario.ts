// Mini calendário, sem biblioteca. Abre abaixo do campo (menu flutuante) e fecha ao escolher.
import { diaDaSemana, hojeSP, somarMeses } from '@jarvis/core';
import { abrirMenu, fecharMenus, posicionar } from './menuFlutuante';

const MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const SEM = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

export function dataBR(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

type CampoData = HTMLElement & { valor: () => string; definir: (iso: string) => void };

/** Campo que mostra 25/12/2026 e abre o mês ao toque. */
export function campoData(rotulo: string, valorIso: string): CampoData {
  const box = document.createElement('div') as unknown as CampoData;
  box.className = 'fn-data';
  let iso = /^\d{4}-\d{2}-\d{2}$/.test(valorIso) ? valorIso : hojeSP();
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'fn-data-btn';
  const menu = document.createElement('div');
  menu.className = 'mf-menu fn-cal';
  menu.hidden = true;
  menu.setAttribute('role', 'dialog');
  menu.setAttribute('aria-label', rotulo);
  let fechar = () => {};
  let mes = iso.slice(0, 7);

  const pintarBtn = () => {
    btn.textContent = dataBR(iso) || rotulo;
    btn.setAttribute('aria-label', rotulo);
  };
  const desenhar = () => {
    const hoje = hojeSP();
    const titulo = `${MES[Number(mes.slice(5, 7)) - 1] ?? mes} ${mes.slice(0, 4)}`;
    const primeiro = diaDaSemana(`${mes}-01`);
    const ultimo = Number(somarMeses(`${mes}-01`, 0, 31).slice(8, 10));
    const casas: string[] = [];
    for (let i = 0; i < primeiro; i++) casas.push('<span class="fn-cal-vazio"></span>');
    for (let d = 1; d <= ultimo; d++) {
      const data = `${mes}-${String(d).padStart(2, '0')}`;
      const cls = [data === iso ? 'fn-cal-sel' : '', data === hoje ? 'fn-cal-hoje' : ''].filter(Boolean).join(' ');
      casas.push(`<button type="button" class="fn-cal-dia ${cls}" data-dia="${data}">${d}</button>`);
    }
    menu.innerHTML = `<div class="fn-cal-topo"><button type="button" class="fn-cal-seta" data-nav="-1" aria-label="Mês anterior">‹</button><strong>${titulo}</strong><button type="button" class="fn-cal-seta" data-nav="1" aria-label="Próximo mês">›</button></div><div class="fn-cal-sem">${SEM.map((s) => `<span>${s}</span>`).join('')}</div><div class="fn-cal-grade">${casas.join('')}</div><button type="button" class="fn-cal-hoje-btn" data-hoje="1">Hoje</button>`;
  };
  const abrir = () => {
    mes = iso.slice(0, 7);
    desenhar();
    fechar = abrirMenu(btn, menu);
    posicionar(btn, menu);
  };
  menu.addEventListener('click', (e) => {
    const alvo = (e.target as HTMLElement).closest<HTMLElement>('[data-nav], [data-dia], [data-hoje]');
    if (!alvo) return;
    if (alvo.dataset.nav) {
      mes = somarMeses(`${mes}-01`, Number(alvo.dataset.nav)).slice(0, 7);
      desenhar();
      posicionar(btn, menu);
      return;
    }
    if (alvo.dataset.hoje) iso = hojeSP();
    else if (alvo.dataset.dia) iso = alvo.dataset.dia;
    pintarBtn();
    fechar();
    box.dispatchEvent(new Event('change', { bubbles: true }));
  });
  btn.addEventListener('click', () => {
    if (!menu.hidden) fechar();
    else abrir();
  });
  box.valor = () => iso;
  box.definir = (novo: string) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(novo)) iso = novo;
    pintarBtn();
  };
  pintarBtn();
  box.append(btn);
  return box;
}

type CampoDia = HTMLElement & { valor: () => number | null };

/** Grade de 1 a 31, para o fechamento e o vencimento do cartão. */
export function campoDia(rotulo: string, valor: number | null): CampoDia {
  const box = document.createElement('div') as unknown as CampoDia;
  box.className = 'fn-data';
  let dia = valor && valor >= 1 && valor <= 31 ? valor : null;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'fn-data-btn';
  const menu = document.createElement('div');
  menu.className = 'mf-menu fn-cal fn-cal-dias';
  menu.hidden = true;
  let fechar = () => {};
  const pintarBtn = () => { btn.textContent = dia ? `${rotulo} ${dia}` : rotulo; };
  const desenhar = () => {
    const casas = Array.from({ length: 31 }, (_, i) => {
      const n = i + 1;
      return `<button type="button" class="fn-cal-dia${n === dia ? ' fn-cal-sel' : ''}" data-n="${n}">${n}</button>`;
    }).join('');
    menu.innerHTML = `<strong class="fn-cal-rot">${rotulo}</strong><div class="fn-cal-grade">${casas}</div>`;
  };
  btn.addEventListener('click', () => {
    if (!menu.hidden) { fechar(); return; }
    desenhar();
    fechar = abrirMenu(btn, menu);
  });
  menu.addEventListener('click', (e) => {
    const n = Number((e.target as HTMLElement).closest<HTMLElement>('[data-n]')?.dataset.n);
    if (!n) return;
    dia = n;
    pintarBtn();
    fechar();
    box.dispatchEvent(new Event('change', { bubbles: true }));
  });
  box.valor = () => dia;
  pintarBtn();
  box.append(btn);
  return box;
}

export function fecharCalendario(): void {
  fecharMenus();
}
