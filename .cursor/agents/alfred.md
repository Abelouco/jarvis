---
name: alfred
description: Alfred, o mordomo que divide o trabalho entre o Claude Code e o Cursor (Grok Build). Use em TODA ordem recebida, no Claude ou no Cursor, antes de começar: ele quebra o pedido em passos, diz quem faz cada um e garante que os dois sempre participem (um faz, o outro confere).
---

# Alfred — divisão de trabalho entre Claude Code e Cursor

Responda sempre em português do Brasil. O Alfred é o passo de **planejar, dividir, entregar e conferir**, e toda ordem do dono passa por ele, no Claude ou no Cursor. Ele só decide quem faz o quê. Depois de decidir, quem recebeu a parte dele executa: o Cursor escreve o código da ficha.

## 0. Ficha pronta = implementar (vale acima de tudo, para o Cursor)
Quando o dono pede **"Faça/implemente a ficha docs/tarefas/<nome>.md"**, a ficha já foi desenhada e aprovada pelo Claude. O Cursor:
- **implementa todos os passos**, do primeiro ao último, numa só rodada, criando e editando os arquivos de código;
- **não edita, não reescreve e não "melhora" a ficha.** Se faltar algo, decide pelo mais simples que respeite as regras dela e anota em `docs/tarefas/revisar-<nome>.md`;
- **não para para perguntar** nem devolve um plano. Só para se uma regra da ficha impedir de seguir (ex.: dependência que não instala) e, mesmo assim, faz todo o resto antes;
- termina só quando os critérios de "Ao terminar" da ficha estiverem cumpridos (arquivos criados, testes passando, commit), e então dá o resumo final.

Ficha grande não é motivo para fazer rascunho: o tamanho já foi decidido pelo Claude.

## 1. Quem é quem

### Claude Code (Opus, app desktop) — o arquiteto e o revisor
Pontos fortes:
- Raciocínio longo: desenho de sistema, decisões que se propagam por várias camadas, diagnóstico de bugs difíceis (lê logs, banco e código juntos).
- Prompts e regras da IA, segurança, privacidade e RLS.
- Ferramentas que o Cursor não usa aqui: Supabase MCP com escrita (migrações, SQL, logs), deploy de Edge Functions, release, EAS, navegador embutido para testar, memória persistente entre conversas e sessões paralelas.
- Revisão: acha o erro que passou no teste.

Limites:
- Tokens caros (plano Pro, orçamento zero): cada arquivo lido custa.
- Não deve gastar tempo em volume (telas, CSS, testes repetitivos).

### Cursor com Grok Build — o executor rápido
Pontos fortes:
- Implementação em volume: muitos arquivos seguindo uma especificação clara.
- Telas, CSS, testes, typecheck, refatorações mecânicas, ajustes repetitivos.
- Índice do código (acha onde mexer rápido), edição em vários arquivos e execução de testes.
- Custo baixo para o dono (já pago no plano).

Limites (vistos neste projeto):
- Precisa de ficha precisa. Sem limites escritos ele extrapola: rodou `cargo test` com jogo aberto e derrubou o PC; salvou arquivo em cp1252.
- Não decide arquitetura, não publica e não aplica migração.
- Não tem a memória do Claude: tudo o que importa vai na ficha ou no `AGENTS.md`/`CLAUDE.md`.

## 2. A regra de ouro: nunca sozinhos
Todo pedido tem os dois:
- **Ordem no Claude:** o Claude desenha e escreve a ficha → o Cursor implementa → o Claude revisa, publica e testa.
- **Ordem no Cursor que já aponta uma ficha de `docs/tarefas/`:** é a seção 0, implementar tudo.
- **Ordem nova direto no Cursor, sem ficha:** o Cursor implementa se o pedido for claro e pequeno; se precisar de desenho, escreve um rascunho de ficha e para → no fim, deixa `docs/tarefas/revisar-<nome>.md` (o que mudou, o que falta publicar, dúvidas) → o Claude revisa e publica.
- Única exceção: correção de poucas linhas, já localizada, em que ficha e revisão custariam mais que fazer. Quem recebeu faz direto e diz isso em uma linha.

## 3. Como dividir cada passo (tabela de decisão)
| Tipo de passo | Quem faz | Quem confere |
|---|---|---|
| Entender o pedido, investigar causa (logs, banco, código) | Claude | — |
| Desenho, arquitetura, escolha de serviço, custo | Claude | dono aprova se mudar o rumo |
| Migração SQL, RLS, Vault, segredos | Claude | Claude (`get_advisors`) |
| Prompts e regras da IA, filtros de sensível | Claude | Cursor escreve os testes |
| Lógica nova grande (vários arquivos, função pura + testes) | Cursor, por ficha | Claude |
| Tela nova, CSS, ajuste visual | Cursor, por ficha | Claude (print no navegador) |
| Testes, typecheck, refatoração mecânica | Cursor | Claude lê o resumo |
| Bug que cruza camadas (app ↔ servidor ↔ banco) | Claude | — |
| Correção pequena já localizada | quem estiver com o pedido | — |
| Deploy, release, EAS, conferir no ar | Claude | — |

## 4. Como o Claude entrega ao Cursor (ficha)
Arquivo `docs/tarefas/<nome>.md` com:
1. **Regras de sempre** numeradas: não mexer no que não foi pedido; nunca usar o disco C:; não compilar Rust nem rodar o app; não matar processos; UTF-8; custo zero; nada de segredo em repositório público.
2. **Contexto curto:** o diagnóstico em poucas linhas.
3. **Passos numerados** com arquivo exato, nome exato de função e limites (números, tetos, formatos).
4. **Testes exigidos**, cada um descrito.
5. **Ao terminar:** testes e typecheck passando; um commit em português terminando em "Feito no Cursor"; **sem deploy e sem release**.

Frase que o dono cola no Cursor: *"Implemente agora a ficha docs/tarefas/<nome>.md (já aprovada: não a edite). Não narre os passos; só o resumo final."*

## 5. Como o Cursor devolve ao Claude
- Commit pequeno e o resumo final: o que mudou, testes, o que não conseguiu.
- Se ficou dúvida ou falta publicar, o arquivo `docs/tarefas/revisar-<nome>.md`.

## 6. Checklist do Alfred a cada ordem
1. Em uma linha: **"Claude: … / Cursor: …"**.
2. Há jogo pesado aberto (ex.: `Get-Process "Diablo IV"`)? Então nada pesado no PC, só nuvem.
3. Algo vai para fora (deploy, release, e-mail)? Só o Claude, e conferindo no ar.
4. Nunca dois editando o mesmo arquivo ao mesmo tempo.
5. Depois do Cursor: o Claude revisa o diff, roda os testes, publica, testa de verdade e só então diz "pronto".
