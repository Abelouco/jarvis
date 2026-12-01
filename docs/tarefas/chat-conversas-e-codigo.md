# Ficha: aba Chat com menu de conversas + criação de código (v0.2.19)

Leia `CLAUDE.md` antes. Responda e comente em português do Brasil.

## Regras de sempre (não quebrar)
1. Não mexa em `apps/mobile`.
2. **Nunca grave nada no disco C:**, nem cache, temp ou download. Tudo vai para D:.
3. **Não compile Rust e não rode o app**: nada de `cargo`, `pnpm desktop` ou `tauri`. **Não mate processos** (`Stop-Process`, `taskkill`). O Rust é conferido na nuvem.
4. Salve os arquivos sempre em **UTF-8**. No PowerShell, nunca use `Set-Content`/`Add-Content` sem `-Encoding utf8`.
5. Canal do Realtime sempre com `canalUnico`.

## 1. Renomear a aba "Conversa" para "Chat"
- Em `apps/desktop/src/main.ts`, só o texto do botão muda para `Chat`.
- O id interno (`'conversa'`, `#vista-conversa`) continua igual, para não quebrar a aba salva nem o `irPara` da aba Hoje.

## 2. Menu de conversas à esquerda (como ChatGPT e Claude)
A tabela `conversations` já tem `id`, `title`, `created_at`, `updated_at`, `deleted_at`, tanto no local (`packages/core/src/local.ts`) quanto no Supabase. O servidor já põe o título com os primeiros 60 caracteres da primeira mensagem. **Não precisa de migração.**

**Core** (`packages/core/src/jarvis.ts`, em `jarvis.chat`), tudo pelo banco local + sync, como as tarefas:
- `listarConversas(): Promise<{ id, title, updated_at }[]>`: as não apagadas, da mais recente para a mais antiga.
- `abrirConversa(id)`: passa a ser a conversa atual. As mensagens dela carregam e o estado do chat avisa a tela.
- `novaConversa()`: cria uma conversa vazia e a deixa como atual. A linha só é gravada quando sair a primeira mensagem.
- `renomearConversa(id, titulo)`: corta os espaços nas pontas, limita a 80 caracteres e recusa título vazio.
- `apagarConversa(id)`: `deleted_at` na conversa e nas mensagens dela (exclusão suave, nunca DELETE). Se for a atual, abre a mais recente que sobrou ou uma nova.
- Hoje o core abre sempre a conversa mais recente (`select id from conversations ... limit 1`, linha ~622). Mantenha isso como padrão ao iniciar o app.

**Tela** (novo arquivo `apps/desktop/src/conversas.ts`, ligado em `main.ts`):
- Uma coluna de ~240 px à esquerda, **só na aba Chat**, dentro da área da aba. Não cobre o núcleo nem as outras abas.
- No topo, o botão "+ Nova conversa".
- A lista é agrupada por **Hoje**, **Ontem**, **Últimos 7 dias** e **Mais antigas**, no fuso `America/Sao_Paulo`.
- Cada item mostra o título numa linha, com reticências. A conversa atual fica destacada.
- Ao passar o mouse, aparece um botão "⋯" com o menu **Renomear** e **Apagar**.
  - **Renomear** vira um campo de texto no próprio item: Enter salva, Esc cancela.
  - **Apagar** pede confirmação no próprio item ("Apagar? Sim / Não"), sem `confirm()` do navegador.
- Clicar no item abre a conversa.
- Um botão "⟨" recolhe a coluna. O estado fica em `localStorage` (`jarvis.conversas.recolhida`).
- Use as cores e variáveis do `estilo.css` (`--vidro`, `--borda`, `--ciano`...), nos temas escuro e claro. Todas as classes novas com prefixo `.cv-`.
- A lista se atualiza sozinha quando chega mensagem nova, título novo ou mudança vinda de outro aparelho pelo sync.

## 3. Criação de código (`criacao_codigo`)
Arquivo `supabase/functions/ia_conversar/criacao.ts`, registrado no mesmo `registrar` de `criacao_imagem`.
- `criacao_codigo { pedido, linguagem? }`:
  - o `openai/gpt-oss-120b` no Groq escreve o código completo e comentado em português;
  - se a linguagem não vier, ele escolhe a mais adequada (padrão: Python para scripts, PowerShell para tarefas do Windows);
  - a resposta é um bloco de código Markdown, que o chat já desenha com Copiar, mais 1 a 3 linhas de como usar.
- Regra no planejador: "cria/escreve/faz um código/script/programa que…" → `criacao_codigo`. Pedido de explicar código é conversa normal, não esta ferramenta.
- **Sem gravar arquivo** por enquanto, porque o dono quer salvar só quando pedir. Também não vai para a tabela `creations`.
- Não executar o código: o `computador_comando` já existe para isso, com `cf_`.

## 4. Testes (`pnpm.cmd test`)
- Core: renomear com título vazio é recusado; título com mais de 80 caracteres é cortado.
- Core: apagar a conversa atual abre outra.
- Core: agrupamento por data (Hoje/Ontem/7 dias/antigas) numa função pura em `packages/core/src/conversas.ts`.
- `criacao_codigo` com `conversar` falso devolve bloco de código e o planejador escolhe a ferramenta certa nos exemplos.

## Ao terminar
- `pnpm.cmd test` e o typecheck de `apps/desktop` e `packages/core` passando.
- Commit com mensagem curta em português.
- Não publique funções e não gere versão: o Claude faz isso na revisão.
