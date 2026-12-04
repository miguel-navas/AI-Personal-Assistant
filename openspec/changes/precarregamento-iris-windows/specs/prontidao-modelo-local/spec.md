## ADDED Requirements

### Requirement: Pré-carregamento isolado do modelo no Windows
A Íris SHALL carregar o modelo local aprovado separadamente da conversa ao iniciar com seu Ollama isolado.

#### Scenario: Modelo aprovado está carregando
- **WHEN** o servidor local inicia com o Ollama isolado e o modelo aprovado ainda não terminou de carregar
- **THEN** a interface indica carregamento e mantém os comandos básicos disponíveis, preservando o texto das perguntas que não puder enviar

#### Scenario: Modelo pronto
- **WHEN** o Ollama isolado confirma que carregou o modelo aprovado
- **THEN** a interface permite enviar a primeira pergunta usando o prazo normal da conversa

#### Scenario: Falha no carregamento local
- **WHEN** o modelo não corresponde à configuração aprovada, o Ollama falha ou o pré-carregamento excede o prazo
- **THEN** a interface informa a indisponibilidade, sem baixar modelos, chamar provedores remotos ou bloquear os comandos básicos
