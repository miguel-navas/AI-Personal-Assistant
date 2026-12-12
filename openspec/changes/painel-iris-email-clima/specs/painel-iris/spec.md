## ADDED Requirements

### Requirement: Cartões compactos de e-mail
A Íris DEVE (MUST) mostrar o total de não lidos por conta e distinguir zero, indisponibilidade e conta desconectada.

#### Scenario: Abrir a lista
- **WHEN** o usuário abre um cartão
- **THEN** exibe os cabeçalhos não lidos, com remetente, assunto e data, em modal com rolagem interna e carregamento por páginas
- **AND** não altera o estado das mensagens

### Requirement: Previsão por hora no desktop
A Íris DEVE (MUST) obter o clima de Santo André, SP, sem usar localização do dispositivo.

#### Scenario: Previsão disponível
- **WHEN** a fonte retorna dados válidos
- **THEN** o painel mostra temperatura, condição, chuva diária, vento e horários do sol
- **AND** cada indicador fica em um box e a linha por hora fica no próprio card, com marcador e valor previsto atualizados a cada mudança de hora local

### Requirement: Abrir a caixa por conta
A Íris DEVE (MUST) tratar a abertura do modal pelo chat como um comando local e não executar ações de modificação.

#### Scenario: Nome da conta reconhecido
- **WHEN** o usuário pede para abrir a caixa Gmail ou Outlook
- **THEN** a Íris abre o modal da conta indicada e não navega para outro site

#### Scenario: Conta não indicada
- **WHEN** o usuário pede para abrir a caixa, mas não escolhe uma conta
- **THEN** a Íris pede para escolher a conta sem consultar e-mails
