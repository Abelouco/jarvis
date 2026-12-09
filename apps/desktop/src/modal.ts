// Janela central reutilizável: fundo escurecido, foco preso, Esc e clique fora fecham.
import { fecharMenus } from './menuFlutuante';

const abertos: (() => void)[] = [];

function focaveis(raiz: HTMLElement): HTMLElement[] {
  return Array.from(raiz.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
    .filter((el) => !el.hasAttribute('disabled') && el.tabIndex !== -1 && !el.hidden);
}

export function fecharModais(): void {
  for (const fechar of [...abertos]) fechar();
}

/** Fundo com blur, janela de 440 px, × no cabeçalho. Se `sujo` for verdade, pergunta antes de descartar. */
export function abrirModal(op: {
  titulo: string;
  corpo: HTMLElement;
  sujo?: () => boolean;
  /** Enquanto for verdade, Esc, o × e o clique fora não fecham. `fechar()` continua fechando. */
  travar?: () => boolean;
}): { fechar: () => void } {
  const z = 80 + abertos.length * 2;
  const fundo = document.createElement('div');
  fundo.className = 'md-fundo';
  fundo.style.zIndex = String(z);
  fundo.tabIndex = -1;

  const janela = document.createElement('div');
  janela.className = 'md-janela';
  janela.setAttribute('role', 'dialog');
  janela.setAttribute('aria-modal', 'true');
  janela.setAttribute('aria-label', op.titulo);

  const topo = document.createElement('div');
  topo.className = 'md-topo';
  const titulo = document.createElement('h3');
  titulo.textContent = op.titulo;
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'md-x';
  x.textContent = '×';
  x.setAttribute('aria-label', 'Fechar');
  if (op.travar?.()) x.hidden = true;
  topo.append(titulo, x);

  const miolo = document.createElement('div');
  miolo.className = 'md-corpo';
  miolo.append(op.corpo);
  janela.append(topo, miolo);
  fundo.append(janela);
  document.body.append(fundo);

  let fechado = false;
  const fecharDireto = () => {
    if (fechado) return;
    fechado = true;
    fecharMenus();
    document.removeEventListener('keydown', tecla);
    const i = abertos.indexOf(fecharDireto);
    if (i >= 0) abertos.splice(i, 1);
    const reduzir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tirar = () => fundo.remove();
    if (reduzir) tirar();
    else {
      fundo.classList.add('md-saindo');
      window.setTimeout(tirar, 180);
    }
  };
  const pedir = () => {
    if (op.travar?.()) return;
    if (op.sujo?.() && !confirm('Descartar o que foi preenchido?')) return;
    fecharDireto();
  };
  abertos.push(fecharDireto);

  x.addEventListener('click', pedir);
  fundo.addEventListener('pointerdown', (e) => {
    if (e.target === fundo) pedir();
  });

  const tecla = (e: KeyboardEvent) => {
    if (abertos[abertos.length - 1] !== fecharDireto) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      x.hidden = !!op.travar?.();
      if (op.travar?.()) return;
      pedir();
      return;
    }
    if (e.key !== 'Tab') return;
    const lista = focaveis(janela);
    if (!lista.length) return;
    const primeiro = lista[0]!;
    const ultimo = lista[lista.length - 1]!;
    const ativo = document.activeElement as HTMLElement | null;
    if (e.shiftKey && (ativo === primeiro || !janela.contains(ativo))) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && ativo === ultimo) {
      e.preventDefault();
      primeiro.focus();
    }
  };
  document.addEventListener('keydown', tecla);

  const foco = focaveis(janela).find((el) => el !== x) ?? x;
  foco.focus();
  return { fechar: fecharDireto };
}
