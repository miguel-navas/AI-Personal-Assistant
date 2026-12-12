## ADDED Requirements

### Requirement: Resposta local progressiva
A Íris DEVE (MUST) mostrar a resposta do Ollama aos poucos no desktop e iniciar a leitura local uma única vez, somente após a conclusão válida.

#### Scenario: Resposta concluída
- **WHEN** o modelo envia o primeiro trecho válido antes do fim
- **THEN** o texto começa a aparecer na conversa
- **AND** o texto final integra o contexto local e pode ser lido em voz alta somente após a conclusão

#### Scenario: Interrupção
- **WHEN** o usuário cancela ou o modelo não conclui validamente
- **THEN** a Íris descarta o texto parcial e não o lê nem inclui no contexto

#### Scenario: Comando básico
- **WHEN** o usuário pergunta a hora, a data ou a estação
- **THEN** a Íris responde sem depender do fluxo do Ollama
