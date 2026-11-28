# Ficha para o Cursor — finanças v3: contas e cartões, cartão novo, editar ao clicar, a vencer certo, lançar em janela, categorias e bandeiras

Leia antes: `CLAUDE.md` e o código atual de `apps/desktop/src/abaFinancas.ts`, `bancos.ts`, `campoDinheiro.ts`, `graficos.ts`, `estilo.css` (prefixo `.fn-`), `packages/core/src/financas.ts`, `financasApi.ts`, `supabase/functions/ia_conversar/financas.ts`. Português do Brasil. **Não mexa em `apps/mobile`. Tudo que baixar/gerar fica em `D:\JARVIS`, nunca no C:.** Se algo não fechar, pare e escreva a dúvida no fim do commit.

**Regra desta ficha: nenhum campo, botão ou texto que não faça sentido para o tipo escolhido.** Antes do commit, abra cada formulário em cada tipo (conta, cartão, carteira; despesa, receita) e confira campo por campo contra esta ficha. Liste no commit o que conferiu.

O dono testou a v0.2.9 e reprovou. Cada item abaixo é uma reclamação dele.

## 1. Bandeiras de país em vez de "BR", "US"…
Causa: emoji de bandeira **não existe no Windows** (vira as letras). Use SVG.
- Pacote `flag-icons` (MIT): copie só os 10 SVGs usados (br, us, eu, gb, jp, ca, au, ch, ar, cn) para `apps/desktop/src/assets/paises/`. Não deixe o pacote como dependência. Anote fonte/licença no commit.
- O `<select>` nativo não mostra imagem: troque o seletor de moeda do `campoDinheiro` por um **menu próprio** (botão com a bandeira 20×14 arredondada + símbolo, ex.: [🇧🇷] R$; ao clicar, lista com bandeira + nome "Real", "Dólar americano", "Euro", "Libra esterlina", "Iene", "Dólar canadense", "Dólar australiano", "Franco suíço", "Peso argentino", "Yuan"). Teclado: setas, Enter, Esc. Fecha ao clicar fora.

## 2. Formulário de conta/cartão (era a imagem 2)
Reescreva o formulário como **janela central** (o mesmo modal do item 5) com os campos por tipo:
- **Conta** (banco): Banco (busca na lista de `bancos.ts`, com logo ao lado de cada opção enquanto digita; nome errado = erro e não salva), Saldo atual (`campoDinheiro`, com moeda).
- **Carteira** (dinheiro em espécie): Nome livre, Saldo atual (com moeda).
- **Cartão de crédito**: Banco emissor (mesma busca com logo, obrigatório), Apelido opcional (ex.: "Black"), Bandeira, Limite (`campoDinheiro` **só BRL**, sem seletor), Fatura em aberto hoje (**só BRL**, sem seletor), Fecha dia, Vence dia (dois campos numéricos 1–31 lado a lado), Cor.
  - **Remova** o par moeda+valor "solto" que aparecia no cartão (era o saldo inicial genérico). O cartão não tem "saldo": só limite e fatura.
- **Cor do cartão**: troque o `<input type=color>` por uma **paleta de 10 amostras** redondas (32 px) com gradientes prontos: Grafite, Preto fosco, Roxo, Azul, Ciano, Verde, Dourado, Laranja, Vermelho, Rosa. A selecionada ganha anel. Guarde em `color` o hex principal; o gradiente sai de uma função `gradienteDoCartao(hex)`.
- Validação ao vivo, botão Salvar desligado até estar válido, erro em vermelho embaixo do campo.

## 3. Logo do banco em todo lugar (pedido 2 vezes — definitivo)
- Migração `0029_financas_v3.sql`: garanta que cartão também tem `bank_id` (a coluna existe; o formulário de cartão não preenchia). Para cartões já salvos sem `bank_id`, a tela tenta achar o banco pelo nome (`acharBanco(nome)`); se achar, mostra o logo e oferece salvar.
- Componente único `logoBanco(bank_id | null, nome, tamanho)` em `bancos.ts`, usado em: card Contas e cartões, cartão desenhado, lista de lançamentos (conta), formulários, filtro.
- Logo: o favicon do domínio como hoje, mas **baixe pelo Rust** (comando Tauri `fin_logo(dominio)` com `reqwest` já usado no projeto? confira; se não houver, use `fetch` do webview) e guarde em cache **no disco D** (pasta de dados do app — confira que é `D:` ou guarde em `localStorage` como hoje). Se a imagem vier com menos de 32 px ou falhar, use o **círculo com a inicial na cor do banco** (adicione `cor` a cada banco da lista).
- Teste manual obrigatório: Pagbank, RecargaPay, Nubank mostram logo no card, no cartão desenhado e na lista.

## 4. Card "Contas e cartões" (modelo: imagem 4 do dono)
Substitui os blocos "Saldos" e "Cartões" atuais por um card só, no lado direito:
- Título `CONTAS E CARTÕES` (versalete, pequeno, cinza) e link `ver tudo` (abre a lista completa no modal).
- Cada **conta**: logo 36 px em quadrado arredondado branco, nome, tipo em cinza ("conta"/"carteira"), saldo à direita.
- Cada **cartão** fica **embaixo do banco emissor**, com uma linha-guia vertical à esquerda (como na imagem 4): mini cartão 32×22 **na cor escolhida** com o logo da bandeira, apelido (ou "Cartão"), linha de status e valor da fatura à direita.
  - Status: `vence dia 10 · 42% do limite` (normal, cinza); `vence hoje` (âmbar); `venceu há N dias · 95% do limite` (vermelho). Abaixo, barra fina de uso do limite (verde < 50%, âmbar < 80%, vermelho ≥ 80%).
  - Cartão sem conta do mesmo banco aparece com o logo do banco no lugar da linha-guia.
- Saldo e valores respeitam o olho (borrar).
- Função pura `statusCartao(conta, lancamentos, hoje)` em `financas.ts` → `{fatura_cents, vence_em, dias, uso_pct, situacao: 'ok'|'hoje'|'vencida'}` com testes (vence amanhã, hoje, venceu há 18 dias, sem limite).

## 5. Cartão desenhado novo + clicar = editar
- Redesenhe o cartão grande: proporção real 85,6×54 (aspect-ratio), gradiente da cor, brilho diagonal sutil, chip desenhado em SVG, logo do banco no canto superior esquerdo, logo da bandeira no inferior direito, apelido, "fatura" com o valor grande, `fecha 3 · vence 10`, barra de limite fina e "Disponível R$ …" **dentro** do cartão. Sombra suave. Hover levanta 2 px.
- **Clicar no cartão (grande ou na lista) abre o modal de edição dele, só isso.** Remova o comportamento de filtrar lançamentos ao clicar. O filtro por conta continua só no seletor da tabela.
- O `×` de apagar sai do cartão e vai para dentro do modal de edição (botão "Apagar cartão" vermelho, com confirmação).

## 6. "A vencer": só a próxima de cada conta fixa
- Causa: a lista gerava uma linha por mês dentro de 30 dias para a mesma fixa (e o dia da semana confundia).
- Regra: para cada fixa, **só a próxima ocorrência não paga** (ou a atrasada mais antiga, em vermelho, no topo). Faturas: só a próxima de cada cartão. Lançamentos "a pagar": cada um uma vez.
- Data no formato `25/12` (dia/mês), sem dia da semana. "hoje"/"amanhã" continuam valendo.
- Fixa com parcelas mostra `12/48`.
- Função pura `proximosVencimentos(fixas, cartoes, lancamentos, hoje)` com testes: fixa mensal aparece 1 vez; atrasada vem primeiro; fixa terminada não aparece.

## 7. Lançar em janela central (era a gaveta da imagem 5)
- Componente `modal.ts` reutilizável: fundo escurecido com blur, janela central de 440 px, cabeçalho com título e botão `×` **dentro do cabeçalho** (z-index acima de tudo, nunca coberto), Esc fecha, clique fora fecha (pergunta se houver algo preenchido), foco preso dentro, animação de 150 ms. Use-o nos itens 2, 5 e 7.
- Formulário de lançar, por ordem: alternador Despesa/Receita (pílulas grandes, vermelho/verde), Valor (`campoDinheiro` grande, centralizado), Descrição, Categoria (item 8), Conta/cartão (menu com logo), Data (hoje por padrão), "Parcelado?" (só aparece para despesa em cartão; abre o número de parcelas), "Já pago" (só para conta; cartão nunca). Botão principal "Lançar despesa"/"Lançar receita".

## 8. Categorias próprias, escritas certo
- Migração 0029: tabela `fin_categories` (`id`, `user_id` + RLS por dono, `name text not null`, `kind text check in ('despesa','receita')`, `color text`, `created_at`, `updated_at` com trigger, `deleted_at`; índice único em `(user_id, lower(name), kind) where deleted_at is null`; trigger `log_entity_event`, igual às outras tabelas). Semeie as 7 categorias atuais para o dono como linhas normais na primeira abertura (core: `garantirCategoriasPadrao()`).
- Campo Categoria = combobox: lista as categorias do tipo, com bolinha de cor; digitar filtra; última opção `+ Criar "texto"`.
- **Validação ao criar** (função pura `normalizarCategoria(txt)` em `financas.ts`, com testes):
  - tira espaços extras; primeira letra maiúscula, resto como digitado em minúscula, exceto siglas já em maiúscula (`mercado` → `Mercado`, `ifood` → `Ifood`, `PIX` fica `PIX`);
  - 2 a 30 caracteres, só letras (com acento), espaço e hífen.
- **Ortografia**: no servidor, ação nova no `ia_conversar` (corpo `{ acao: 'verificar_categoria', nome }`, sem salvar mensagem e sem pesquisa) que pergunta ao **Groq** (`temperature 0`, JSON `{"correta": bool, "sugestao": "..."}`) se a palavra está escrita corretamente em português do Brasil (nomes de marcas como iFood, Uber, Netflix contam como corretos). Se `correta=false`: erro embaixo do campo `"mrcado" não parece certo. Você quis dizer "Mercado"?` com o botão `Usar "Mercado"`; não salva até corrigir. Tempo limite 4 s; se o Groq falhar, aceita (não trave o dono).
- Na conversa, `financas_*` com categoria nova usa a mesma normalização e checagem.

## Pronto quando
- `pnpm.cmd test` passa (hoje 94) com os testes novos (statusCartao, proximosVencimentos, normalizarCategoria).
- Typecheck limpo em `apps/desktop` e `packages/core`.
- **Não** aplique a 0029 nem publique (o Claude faz). Liste as funções mudadas no commit.
- Conferência campo a campo do item "Regra desta ficha" escrita no commit.
- Commit em português com `Co-authored-by: Cursor <cursoragent@cursor.com>`. Sem release.
