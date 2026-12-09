# Política de privacidade do J.A.R.V.I.S.

O J.A.R.V.I.S. é um assistente pessoal com IA. Cada conta é de uma pessoa, e cada pessoa só vê os próprios dados.

## Dados do Google (Gmail)

- O J.A.R.V.I.S. só acessa o Gmail depois que o dono conecta a conta e permite o acesso na tela do Google.
- Permissões pedidas: `gmail.modify` (ler, rascunhar, arquivar e mover para a lixeira) e `gmail.send` (enviar). Enviar um e-mail sempre pede a confirmação do dono antes.
- O acesso permanente (refresh token) fica guardado criptografado no cofre (Vault) do banco do app e só é lido pelo servidor do próprio app.
- O conteúdo dos e-mails é lido na hora, para responder ao dono, e não é guardado no banco.
- Os dados do Gmail não são vendidos, não são repassados a terceiros, não são usados para publicidade e não são usados para treinar modelos de IA. O assistente não envia conteúdo de e-mail para serviços de IA que possam treinar com os dados.
- O uso dos dados recebidos das APIs do Google segue a [Política de dados do usuário dos serviços de API do Google](https://developers.google.com/terms/api-services-user-data-policy), incluindo os requisitos de uso limitado.

## Suas chaves de IA (Groq, Gemini e Tavily)

- Para usar o J.A.R.V.I.S., cada conta cadastra as próprias chaves do Groq, do Google Gemini e do Tavily. As chaves do mantenedor atendem só a conta dele e nunca são usadas por outra conta.
- A chave é conferida na hora, numa consulta que não gasta cota (a lista de modelos ou de uso do serviço), e depois fica guardada criptografada no cofre (Vault) do banco. Só o servidor do app a lê, para chamar o serviço em seu nome.
- A chave nunca volta para o app, nem em parte. A tela mostra só os 4 últimos caracteres. Ela não vai para registros, histórico de ações nem mensagens. Para impedir que a mesma chave esteja em duas contas, o banco guarda uma impressão (hash SHA-256) dela, que não permite recuperar a chave.
- Com a janela de chaves aberta, o app lê a área de transferência quando você volta para ele. Só envia ao servidor o texto que tiver o formato de uma chave conhecida (começando com `gsk_`, `tvly-` ou `AIza`). Qualquer outro texto fica no seu computador.
- O que você pergunta vai para o serviço dono da chave (Groq, Google ou Tavily), sob os termos de cada um, que você aceita ao criar a chave. Dados marcados como sensíveis (finanças, e-mail, controle do computador) não vão para o Gemini.
- Remover uma chave no botão "Chaves" apaga a chave do cofre na hora. Também dá para revogá-la direto no site do serviço.

## Desconectar e apagar

- Peça ao J.A.R.V.I.S. para desconectar o Google: depois da sua confirmação, o acesso é revogado no Google e apagado do cofre na hora.
- Também é possível tirar o acesso em https://myaccount.google.com/permissions.

## Contato

Pelas issues deste repositório: https://github.com/Abelouco/jarvis/issues
