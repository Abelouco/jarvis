// Catálogo da Korvane. Produto novo = um item a mais aqui; nada mais muda no site.
//
// status: 'disponivel' (mostra o botão Baixar) ou 'em-breve' (mostra "Em breve").
// download.tipo:
//   'github' -> pega o instalador mais novo do GitHub Releases na hora (repo + extensão do arquivo)
//   'link'   -> link fixo (url)
window.KORVANE_PRODUTOS = [
  {
    id: 'jarvis',
    nome: 'J.A.R.V.I.S.',
    resumo: 'Seu assistente de IA pessoal no PC.',
    descricao:
      'Converse por texto ou voz e ele organiza tarefas, lembretes e projetos, cuida do seu e-mail, das finanças e até do computador. Tudo num núcleo vivo que pulsa a cada coisa que acontece.',
    destaques: [
      'Conversa por texto e por voz',
      'Tarefas, lembretes e projetos',
      'Avisos no PC e no celular',
      'Gmail e finanças pela conversa',
      'Atualiza sozinho',
    ],
    plataforma: 'Windows 10 e 11',
    status: 'disponivel',
    cor: '60, 196, 255',
    icone: 'jarvis',
    download: { tipo: 'github', repo: 'Abelouco/jarvis', extensao: '-setup.exe' },
  },
  {
    id: 'korvanezap',
    nome: 'KorvaneZAP',
    resumo: 'WhatsApp leve para Windows.',
    descricao:
      'O WhatsApp no PC sem o peso do app oficial: abre e esconde com um atalho de qualquer lugar, fica na bandeja e economiza memória quando minimizado.',
    destaques: [
      'Ctrl+Alt+W mostra e esconde',
      'Economiza memória minimizado',
      'Fica na bandeja do Windows',
      'Entra pelo QR code, como o WhatsApp Web',
    ],
    plataforma: 'Windows 10 e 11',
    status: 'disponivel',
    cor: '52, 211, 153',
    icone: 'zap',
    // TODO: publicar o .zip num GitHub Release (ver docs/site.md) e trocar pela forma 'github'.
    download: { tipo: 'link', url: '' },
    aviso:
      'O app ainda não é assinado: na primeira vez, o Windows pode avisar. Clique em "Mais informações" e depois em "Executar assim mesmo".',
  },
  {
    id: 'dp-soccer',
    nome: 'DP Soccer',
    resumo: 'Futebol do jeito Korvane.',
    descricao: 'Em desenvolvimento. Assim que estiver pronto para baixar, ele aparece aqui.',
    destaques: [],
    plataforma: 'Em breve',
    status: 'em-breve',
    cor: '250, 204, 21',
    icone: 'bola',
    download: null,
  },
];
