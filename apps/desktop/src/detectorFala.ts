/** Detecção temporal de fim de fala. Sozinha, uma batida não abre um turno. */
export type ResultadoDeteccao = 'continuar' | 'fim' | 'maximo';

export function criarDetectorFala() {
  let primeiraVoz: number | null = null;
  let ultimaVoz: number | null = null;
  let candidato: number | null = null;
  let amostras = 0;
  let resultado: ResultadoDeteccao = 'continuar';

  return {
    falou: () => primeiraVoz !== null,
    observar(agora: number, nivel: number): ResultadoDeteccao {
      if (resultado !== 'continuar') return resultado;
      if (nivel >= (primeiraVoz === null ? 0.12 : 0.09)) {
        if (primeiraVoz !== null) {
          ultimaVoz = agora;
        } else {
          candidato ??= agora;
          if (++amostras >= 3 && agora - candidato >= 70) {
            primeiraVoz = candidato;
            ultimaVoz = agora;
          }
        }
      } else {
        candidato = null;
        amostras = 0;
      }
      if (primeiraVoz !== null && ultimaVoz !== null) {
        if (agora - primeiraVoz >= 60_000) return resultado = 'maximo';
        const tolerancia = ultimaVoz - primeiraVoz < 400 ? 1050 : 900;
        if (agora - ultimaVoz >= tolerancia) return resultado = 'fim';
      }
      return 'continuar';
    },
  };
}
