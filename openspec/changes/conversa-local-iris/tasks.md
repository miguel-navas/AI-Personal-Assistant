# Tarefas: conversa local da Íris

## 1. Preparação

- [x] 1.1 Validar a proposta e os critérios com o responsável pelo projeto; registrar o escopo no Jira sem dados pessoais, referências privadas ou credenciais.
- [x] 1.2 Conferir Node, Ollama, voz local pt-BR e modelos já instalados; selecionar um modelo estritamente local e medir latência com entrada fictícia. Não baixar modelos automaticamente.

## 2. Implementação

- [x] 2.1 Criar servidor loopback com ativos explícitos, rota local de conversa e destino fixo; validar método, Host, origem, tipo e tamanho da requisição. Não aceitar redirecionamentos nem ferramentas do modelo.
- [x] 2.2 Integrar o chat ao servidor; preservar comandos locais e voz, sem alteração visual além de estados e controles necessários.
- [x] 2.3 Implementar cancelamento, limite de tempo, fila de um por sessão, contexto em memória, limpeza e tratamento de retorno tardio.

## 3. Verificação e aceite

- [x] 3.1 Testar adaptador com provedor simulado: contexto, indisponibilidade, cancelamento, timeout, limites, origem, saída inerte e ausência de encaminhamento externo.
- [x] 3.2 Testar no Edge ou Chrome no Windows com um modelo local real, em duas interações relacionadas, e verificar comandos funcionando com Ollama desligado.
- [x] 3.3 Verificar por inspeção e teste que o fluxo não persiste mensagens, não executa ações nem altera permissões do sistema.
- [ ] 3.4 Documentar como iniciar e parar o teste local. Registrar evidências sanitizadas e pedir aceite antes de ampliar funções.
