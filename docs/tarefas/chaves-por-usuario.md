# Ficha para o Cursor: chaves de IA por usuário (Groq, Gemini, Tavily)

Leia antes:
- `CLAUDE.md` (regras do banco: RLS por dono, `updated_at`, `deleted_at`, `events`, recibo);
- `docs/chaves-por-usuario.md` (desenho e decisão de 2026-12-09);
- `supabase/migrations/0019_*.sql` (molde do Vault: `integracao_guardar_token/ler/apagar`);
- `supabase/functions/ia_conversar/dono.ts`, `provedores.ts`, `busca.ts`, `modelos_groq.ts`, `pesquisa/pipeline.ts`, `criacao.ts`, `index.ts`;
- `supabase/functions/ia_controlar/index.ts`, `ia_tela/index.ts`, `ia_transcrever/index.ts`;
- `apps/desktop/src/conexoes.ts`, `apps/desktop/src/modal.ts`, `apps/desktop/src/main.ts` (botão Google no topo).

Escreva tudo em português do Brasil. **Não mexa em `apps/mobile` nem em `src-tauri`** (nada de plugin novo do Tauri). Nada vai para o disco C:. Se algo não fechar com o código, pare e escreva a dúvida no fim do commit.

## O que já existe (não desfazer)

- Secret `DONO_USER_ID`. Hoje `dono.ts` barra com 403 quem não é o dono, em `ia_conversar`, `ia_controlar`, `ia_tela` e `ia_transcrever`.
- O dono continua usando os secrets do servidor (`GROQ_API_KEY`, `GEMINI_API_KEY`, `TAVILY_API_KEY`, `CLOUDFLARE_*`). **Nada muda para o dono.**

## Regras de segurança (numeradas; todas obrigatórias)

1. A chave do usuário **nunca** volta para o app, nem mascarada: só o status (`ok`, `falta`, `invalida`) e os 4 últimos caracteres.
2. A chave nunca aparece em log, em `events`, em `undo_receipts`, em `messages` nem em mensagem de erro.
3. Os secrets do servidor só servem quando `podeUsarChavesDoServidor(userId, DONO_USER_ID)` der true. Para qualquer outra conta, **nunca** recorra a `Deno.env.get('*_API_KEY')`, nem como reserva.
4. Falha fechada: chave que falta ou é inválida significa resposta 403 com código, nunca a chave do dono.
5. Impressão = SHA-256 hex da chave sem espaços nas pontas. Ela é **única no sistema inteiro** entre as linhas sem `deleted_at`. A mesma chave não entra em duas contas (409).
6. Só o service role lê ou grava no Vault. As funções SQL de chave têm `revoke all ... from public, anon, authenticated` e `grant execute ... to service_role`, como na 0019.
7. A conferência da chave usa só os endpoints que não gastam cota (seção 3). Nunca confira chamando chat, busca ou Whisper.

## 1. Migração `supabase/migrations/0037_chaves_usuario.sql`

Tabela `public.user_api_keys`:
- `id uuid pk default gen_random_uuid()`, `user_id uuid not null references auth.users`;
- `servico text not null check (servico in ('groq','gemini','tavily'))`;
- `impressao text not null`, `final text not null` (4 últimos caracteres);
- `vault_secret_id uuid`, `status text not null default 'ok' check (status in ('ok','invalida'))`;
- `verificada_em timestamptz`, `created_at`, `updated_at` (trigger padrão), `deleted_at`.

Índices únicos parciais (`where deleted_at is null`): `(user_id, servico)` e `(impressao)`.

RLS:
- só `select` para o dono da linha (`user_id = auth.uid()`);
- **sem** insert, update ou delete para `authenticated`. Toda escrita passa pela Edge Function com service role.

Trigger `log_entity_event`: igual às outras tabelas, desde que a linha de `events` não leve `impressao` nem `vault_secret_id`. Confira o que o trigger copia. Se ele copiar a linha inteira, **pare e escreva a dúvida** em vez de ligar o trigger.

Funções (`security definer`, `set search_path = public, vault`), seguindo a 0019:
- `chave_guardar(p_user uuid, p_servico text, p_chave text, p_impressao text, p_final text) returns uuid`: apaga de leve a linha anterior do mesmo serviço, apaga o segredo antigo do Vault e grava o novo segredo + a linha nova com status `ok` e `verificada_em = now()`. Se a impressão já existir em **outra** conta, dá `raise exception 'chave_em_uso'`.
- `chave_ler(p_user uuid, p_servico text) returns text`: só as linhas com status `ok`, sem `deleted_at`.
- `chave_marcar_invalida(p_user uuid, p_servico text) returns void`.
- `chave_apagar(p_user uuid, p_servico text) returns void`: apaga de leve a linha e apaga o segredo do Vault.

## 2. Servidor: `supabase/functions/ia_conversar/chaves.ts` (módulo novo)

```ts
export type Servico = 'groq' | 'gemini' | 'tavily';
export type ServicoOuDono = Servico | 'cloudflare_conta' | 'cloudflare_token';
export function detectarServico(chave: string): Servico // 'gsk_' → groq, 'tvly-' → tavily, resto → gemini
export async function impressao(chave: string): Promise<string> // SHA-256 hex (crypto.subtle)
export async function carregarChaves(sbServico, userId): Promise<{ ok: true; chaves: Chaves } | { ok: false; faltam: Servico[]; invalidas: Servico[] }>
export function comChaves<T>(chaves: Chaves, fn: () => Promise<T>): Promise<T> // AsyncLocalStorage de 'node:async_hooks'
export function chaveDe(s: ServicoOuDono): string | undefined // lê do AsyncLocalStorage; fora dele = undefined
export async function marcarInvalida(sbServico, userId, s: Servico): Promise<void> // não faz nada se for o dono
```

- **Dono** (`podeUsarChavesDoServidor`): `carregarChaves` devolve os `Deno.env.get` de sempre, incluindo os do Cloudflare.
- **Outra conta**: as 3 chaves vêm por `chave_ler`. Os campos do Cloudflare ficam `undefined`.
- Troque **todos** os 10 pontos que leem chave do ambiente (`grep -rn "GROQ_API_KEY\|GEMINI_API_KEY\|TAVILY_API_KEY\|CLOUDFLARE_AI_TOKEN\|CLOUDFLARE_ACCOUNT_ID" supabase/functions`) por `chaveDe(...)`. Os parâmetros de teste existentes (`opcoes.tavilyKey`, `env.token`) continuam na frente.
- `provedores.ts`: o cache da lista de modelos de `escolherModelo` passa a ser por **impressão da chave**, não por provedor, porque contas diferentes podem ter modelos diferentes.
- Nas 4 funções, substitua o guarda atual do `dono.ts` por:
  1. `carregarChaves`;
  2. se faltar ou houver chave inválida: `responder(403, { erro: 'Configure suas chaves de IA para usar o JARVIS.', codigo: 'faltam_chaves', faltam, invalidas })`;
  3. senão, o resto do handler roda dentro de `comChaves(chaves, ...)`.
- Quando um provedor responder **401 ou 403** a uma chave do usuário (não do dono): `marcarInvalida` + resposta `403 { codigo: 'chave_invalida', servico, erro: 'A chave do <Serviço> foi recusada. Cole uma nova.' }`. Limite de cota (429) continua como hoje: troca de provedor e espera, sem marcar como inválida.
- Criação de imagem sem `chaveDe('cloudflare_token')`: responder no chat "Criar imagem ainda é só na conta do dono." sem erro.
- O `dono.ts` continua existindo (`podeUsarChavesDoServidor` é usado pelo `chaves.ts`). Apague `MSG_SEM_CHAVE` se ficar sem uso.

## 3. Edge Function nova `supabase/functions/chaves/index.ts` (verify_jwt ligado)

Corpo `{ acao: 'status' | 'salvar' | 'remover', chave?: string, servico?: Servico }`. Usuário pelo `auth.getUser`, como nas outras.

- `status` → `{ dono: boolean, servicos: { groq|gemini|tavily: { estado: 'ok'|'falta'|'invalida'|'servidor', final?: string } } }`. Para o dono, os 3 vêm como `servidor`.
- `salvar`:
  1. `chave.trim()` com 20 a 300 caracteres, sem espaço no meio; senão 400.
  2. `servico` = o enviado ou `detectarServico`.
  3. Conferir (timeout de 8 s):
     - Groq: `GET https://api.groq.com/openai/v1/models` com `Authorization: Bearer`;
     - Gemini: `GET https://generativelanguage.googleapis.com/v1beta/models` com `x-goog-api-key`;
     - Tavily: `GET https://api.tavily.com/usage` com `Authorization: Bearer`.
  4. Respostas da conferência:
     - 200 → grava com `chave_guardar`;
     - 401/403 → 422 `{ codigo: 'recusada' }`. Se o corpo do Gemini tiver `FREE_TIER_VERIFICATION_REQUIRED`, devolva `codigo: 'gemini_verificacao'` com a mensagem "O Google pede para confirmar pelo celular: abra o AI Studio e siga o QR code.";
     - outro status ou timeout → 503 `{ codigo: 'servico_fora' }`, sem gravar.
  5. `chave_em_uso` → 409 "Essa chave já está ligada a outra conta do JARVIS."
  6. O dono pode salvar chaves (para testar), mas elas **não** substituem os secrets dele.
  7. No máximo 20 `salvar` por usuário por hora. Conte em memória por isolate; não precisa de tabela.
- `remover` → `chave_apagar`.
- Recibo em `undo_receipts`: um por `salvar`/`remover`, irreversível, `entity_type` "chave", **sem** a chave nem a impressão (regra 2).

## 4. Core: `packages/core`

- `jarvis.chaves.status()`, `jarvis.chaves.salvar(chave, servico?)` e `jarvis.chaves.remover(servico)`, por `sb.functions.invoke('chaves')`, com o erro lido do corpo (`codigo`, `erro`).
- Nas chamadas de `ia_conversar`, `ia_tela`, `ia_controlar` e `ia_transcrever`: quando o corpo vier com `codigo` `faltam_chaves` ou `chave_invalida`, dispare um evento `jarvis:faltam-chaves` com os detalhes. Se não houver lugar único para isso, crie um auxiliar pequeno e use nos 4.

## 5. Tela: `apps/desktop/src/chaves.ts` (assistente "Suas chaves de IA")

Use o `modal.ts` existente e as cores por `--rgb-*` do `estilo.css`.

- **Quando abre**: logo depois do login, se `status()` não for dono e algum serviço estiver `falta` ou `invalida`; no evento `jarvis:faltam-chaves`; e pelo botão **"Chaves"** no topo, ao lado do Google (visível para todos; para o dono mostra "Usando as chaves do servidor").
- Enquanto faltar alguma chave (e a conta não for do dono), o modal não fecha e o envio do chat fica desligado.
- **3 passos**, na ordem Groq, Gemini, Tavily. Cada um tem uma linha com ✓/✗ e o final `…abcd` quando `ok`, um texto curto e o botão "Abrir página" (`invoke('abrir_link', { url })`):
  - Groq: `https://console.groq.com/keys`: "Entre, clique em Create API Key e depois em Copy.";
  - Gemini: `https://aistudio.google.com/apikey`: "Entre com o Google, aceite os termos e clique em Copiar na chave. (União Europeia, Reino Unido ou Suíça: o grátis não vale lá; ative o faturamento no Google.)";
  - Tavily: `https://app.tavily.com/home`: "Entre e copie a chave que começa com tvly-."
- **Colar sozinho**: com o modal aberto, no `focus` da janela, tente `navigator.clipboard.readText()`. Se o texto parecer uma chave (20 a 300 caracteres, sem espaço) e for diferente da última tentativa, mande para `salvar` e mostre "Conferindo…" e depois ✓ ou a mensagem do servidor. Se `readText` falhar, não mostre erro: fica o campo único "Cole aqui (Ctrl+V)", que faz o mesmo no `paste`.
- Depois de salvar, limpe a variável local com a chave. Não guarde a chave em `localStorage` nem no SQLite.
- Quando as 3 estiverem `ok`, o modal fecha sozinho com "Pronto. O JARVIS está usando as suas chaves."
- Link "Trocar" em cada linha `ok` (refaz o passo) e "Remover" com confirmação simples.

## 6. Testes (incluir no `test` do `package.json`)

`supabase/functions/ia_conversar/chaves.test.ts`:
- `detectarServico`: `gsk_…` → groq, `tvly-…` → tavily, `AIza…` e outros → gemini;
- `impressao`: estável, 64 hex, ignora espaços nas pontas;
- `comChaves`: duas execuções simultâneas com chaves diferentes não se misturam (`Promise.all` com `setTimeout`); fora de `comChaves`, `chaveDe` devolve `undefined`;
- regra 3: sem ser o dono, `carregarChaves` nunca devolve chave do ambiente. Use um `sbServico` falso e `Deno.env` falso, ou separe a decisão numa função pura e teste a função.

Rode `pnpm test` e `pnpm --filter "@jarvis/desktop..." typecheck`; os dois têm que passar.

## 7. Entrega

- Commit único: "Chaves de IA por usuário: Vault, função chaves e assistente no PC". **Não publique** migração nem funções e **não faça release**: o Claude revisa, publica e testa.
- No fim do commit, liste as dúvidas (seção 1, trigger) e qualquer ponto em que o código não batia com esta ficha.
