# Chaves de IA por usuário (rascunho de desenho, 2026-12-08)

Objetivo: cada conta do JARVIS usa a própria cota no Groq, no Tavily e no Gemini. A cota do dono nunca é dividida com outros usuários.

## O que a pesquisa mostrou (Google, dez/2026)

- O Gemini trocou as chaves "padrão" por **chaves de autorização**, ligadas a uma conta de serviço. Desde 28/05/2026, as chaves novas do AI Studio já saem assim. Chave padrão sem restrição é recusada.
- **Usuário novo** que entra no AI Studio e aceita os termos ganha um projeto e uma chave criados na hora.
- **Projeto criado fora do AI Studio** (por API, que seria o nosso caso no modo automático) precisa de **verificação por celular** para usar o nível grátis. A pessoa abre um link e lê um QR code com Android ou iPhone. Não há API para isso, e sem a verificação a resposta é o erro 403 `FREE_TIER_VERIFICATION_REQUIRED`.
- Criar a chave por API exige a permissão `cloud-platform` (escopo sensível) e várias permissões de IAM: criar projeto, ligar a API, criar a conta de serviço e ligar a chave a ela.
- Login Google direto no Gemini com o cabeçalho `x-goog-user-project`: nenhuma documentação diz de qual projeto sai a cota. Descartado.
- Termos do Gemini: o uso é "para fins profissionais ou comerciais, não para uso de consumidor". App oferecido a usuários do Espaço Econômico Europeu, Reino Unido ou Suíça só pode usar serviço pago. Nada nos termos fala de chave trazida pelo usuário.

## Opções

| | A. Assistente com área de transferência | B. Automático por login Google | C. Login Google sem chave |
|---|---|---|---|
| Passos do usuário | abrir o AI Studio, aceitar os termos, clicar em Copiar | autorizar `cloud-platform` + ler o QR no celular | autorizar |
| Cota separada | sim, projeto do usuário | sim | incerto |
| Nível grátis | sim, projeto criado pelo AI Studio | só depois da verificação por celular | incerto |
| Verificação do app no Google | nenhuma nova | escopo sensível (vídeo, domínio, semanas) | escopo novo |
| Risco | baixo | alto: permissão ampla, várias APIs do Cloud, muda sem aviso | não documentado |

**Recomendado: A.** O B não elimina o passo manual (o QR no celular continua obrigatório) e ainda pede uma permissão que assusta.

## Regras para a cota não voltar a ser compartilhada

1. A chave do dono atende **só a conta do dono**. Para outros usuários, a Edge Function nunca recorre à chave do servidor. Sem chave própria, o serviço fica desligado para aquela pessoa, com um aviso.
2. Uma chave por serviço por conta, guardada no Vault. A troca só é liberada quando a chave atual dá erro de chave inválida (401/403), e cada troca fica registrada.
3. A impressão digital (hash SHA-256) de cada chave é **única no sistema inteiro**. A mesma chave não entra em duas contas do JARVIS.
4. O cadastro no JARVIS exige e-mail confirmado. Isso dificulta criar várias contas.
5. Gemini desligado para quem estiver no Espaço Econômico Europeu, Reino Unido ou Suíça (exigência dos termos).

## Pendências antes da ficha

- Ler os termos do Groq e do Tavily sobre chave do usuário em app de terceiros.
- Decidir, com o dono, como fica a cláusula de uso profissional do Gemini, que é opcional no JARVIS.
- As permissões do Gmail (restritas) exigem auditoria CASA acima de 100 usuários. Isso independe desta ideia.
