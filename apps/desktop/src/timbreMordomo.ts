/** Assinatura sonora do J.A.R.V.I.S. para o Piper local, sem alterar ritmo. */
export const TIMBRE_MORDOMO = Object.freeze({
  playbackRate: 0.95,
  delaySegundos: 0.007,
  misturaDigital: 0.09,
});

export function criarCadeiaMordomo(ctx: BaseAudioContext): { entrada: AudioNode; saida: AudioNode } {
  const filtro = (tipo: BiquadFilterType, hz: number, ganho = 0, q = 0.707) => {
    const no = ctx.createBiquadFilter();
    no.type = tipo;
    no.frequency.value = hz;
    no.gain.value = ganho;
    no.Q.value = q;
    return no;
  };

  // Clareza sem som de telefone: tira só subgrave e um pouco do excesso nasal,
  // arredonda o corpo e mantém a articulação das consoantes.
  const entrada = filtro('highpass', 72);
  const corpo = filtro('lowshelf', 152, 1.8);
  const medio = filtro('peaking', 770, -2.3, 1.05);
  const presenca = filtro('peaking', 2850, 2.1, 0.9);
  const agudos = filtro('highshelf', 7900, -2.1);
  entrada.connect(corpo).connect(medio).connect(presenca).connect(agudos);

  // A fala direta começa imediatamente. A textura é uma cópia leve e curta
  // em paralelo, só nos médios: sem repetição audível nem intervalo adicional.
  const direto = ctx.createGain();
  direto.gain.value = 1 - TIMBRE_MORDOMO.misturaDigital;
  const textura = filtro('bandpass', 1530, 0, 0.7);
  const micro = ctx.createDelay(0.02);
  micro.delayTime.value = TIMBRE_MORDOMO.delaySegundos;
  const mistura = ctx.createGain();
  mistura.gain.value = TIMBRE_MORDOMO.misturaDigital;
  const saida = ctx.createGain();
  agudos.connect(direto).connect(saida);
  agudos.connect(textura).connect(micro).connect(mistura).connect(saida);
  return { entrada, saida };
}
