# Tom Firme e turnos de voz no Windows

- O Tom Firme tem a mesma mistura Kokoro do WAV aprovado: 65% Alex, 35% Santa,
  pt-BR, EQ da prévia e velocidade 1.0. Não usa amostras de dubladores e não tem
  serviço pago ou síntese remota. A transcrição continua seguindo a configuração anterior.
- O motor portátil x64 é separado do instalador. O app procura `voz/firme-v1`
  ao lado do executável, com Python 3.13 embutido, as dependências Kokoro ONNX,
  o modelo INT8 e o arquivo `pronto-v1`. Se ausente ou com falha, mantém o Piper
  instalado e, por último, a voz do Windows. Não muda o Piper usado em vídeos.
- O processo do motor é reutilizado e pré-carregado no primeiro uso. Entrada e
  áudio trafegam em memória, sem gravar falas em disco. Respostas curtas são
  sintetizadas de uma vez; as longas mantêm a antecipação do próximo trecho.
- No Chat, o mesmo botão do microfone liga e desliga o modo voz. A sessão não
  expira no silêncio e não tem atalhos próprios. Após a resposta, volta a ouvir
  na mesma conversa; se clicar durante a fala, corta o áudio e desliga o modo.
  Por privacidade, sair do Chat ou ocultar a janela solta o microfone.
- Validação: `pnpm.cmd test`, `pnpm.cmd --filter @jarvis/desktop typecheck`,
  `pnpm.cmd --filter @jarvis/desktop exec vite build`, e o smoke
  `apps/desktop/tests/verificar_voz_firme.py PASTA_DO_MOTOR AMOSTRA_APROVADA.wav`.
  O smoke compara a forma de onda e testa texto acentuado e recuperação de entrada vazia.
- Sem publicação automática; a integração do executável é validada no ciclo de release.
