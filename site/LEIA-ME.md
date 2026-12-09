# Site da Korvane (vitrine + downloads)

Página estática, sem build: `index.html`, `estilo.css`, `app.js` e `produtos.js`.
Ver local: `preview_start` com o nome `site` (porta 1440).

## Adicionar ou mudar um produto
Só `produtos.js`. Cada item tem nome, textos, cor, ícone, `status` (`disponivel` ou `em-breve`) e `download`:
- `{ tipo: 'github', repo: 'dono/repo', extensao: '-setup.exe' }`: o site pergunta ao GitHub a versão mais nova e liga direto no instalador (é assim o J.A.R.V.I.S.). Se a API falhar, abre a página de releases.
- `{ tipo: 'link', url: '...' }`: link fixo.
Ícone novo: acrescentar um SVG em `ICONES`, no `app.js`.

## Falta para ir ao ar
1. **KorvaneZAP:** o .exe (72 MB) não está em nenhum repositório. Criar um repo público (ex.: `Abelouco/korvanezap`), publicar um release com o `.zip` (exe + LEIA-ME) e trocar o `download` para `{ tipo: 'github', repo: 'Abelouco/korvanezap', extensao: '.zip' }`. Enquanto isso o botão mostra "Download em breve".
2. **DP Soccer:** quando houver instalador, mudar `status` para `disponivel`, preencher descrição/destaques e o `download`.
3. **Contato:** pôr o e-mail da empresa em `CONTATO` no `app.js` (a seção fica escondida enquanto estiver vazio).
4. **Hospedagem (grátis):** Vercel ou Cloudflare Pages apontando para a pasta `site/`; depois ligar o domínio.
5. **Privacidade e termos:** hoje apontam para os .md do GitHub; com o domínio, virar páginas do próprio site (o Google OAuth pede a política num endereço estável).
