## ADDED Requirements

### Requirement: Metadados da caixa de entrada local
A Íris DEVE (MUST) consultar somente as mensagens não lidas da caixa de entrada do Gmail autorizado, ao abrir a Íris no Windows ou sob demanda, usando uma sessão independente da agenda. A resposta no chat DEVE limitar-se a até cinco mensagens. O modal DEVE disponibilizar todos os não lidos por páginas. Ambos mostram somente remetente, assunto e horário de recebimento.

#### Scenario: Consulta às mensagens não lidas
- **WHEN** o usuário pede mensagens não lidas do Gmail
- **THEN** a Íris mostra somente mensagens da caixa de entrada com o marcador de não lidas
- **AND** não abre o corpo, não baixa anexos, não altera o estado das mensagens e não envia metadados ao Ollama

#### Scenario: Sem autorização ou falha
- **WHEN** o Gmail não foi autorizado ou não pode ser consultado
- **THEN** a Íris distingue indisponibilidade de caixa vazia e não substitui dados reais por exemplos

#### Scenario: Demonstração pública
- **WHEN** o usuário abre a demonstração pública
- **THEN** nenhuma conta real é consultada
