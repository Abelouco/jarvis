# Regras para agentes (Grok Build e Claude Code)

Leia `CLAUDE.md` e `arquitetura.md` para entender o projeto. Responda em português do Brasil.

- Execute somente a tarefa que recebeu. Não encaminhe prompts ao outro agente nem peça ao dono que faça a ponte. O coordenador atribui implementação e revisão separadamente quando necessário.
- Se a tarefa apontar para uma ficha em `docs/tarefas/`, respeite seu escopo, aceite e testes. Não reescreva a ficha nem toque em arquivos fora do escopo sem autorização.
- Em tarefas de revisão, não edite arquivos. Relate problemas com caminho, evidência e impacto. Na implementação, devolva os arquivos alterados, os testes efetivamente executados e qualquer bloqueio.
- Use UTF-8. No PC do dono, não use o disco C:, não encerre processos e não compile Rust nem inicie o app sem autorização. Não habilite serviços pagos.
- Não leia ou exponha segredos e não faça deploy, release, merge nem aplique migrações sem autorização específica.
