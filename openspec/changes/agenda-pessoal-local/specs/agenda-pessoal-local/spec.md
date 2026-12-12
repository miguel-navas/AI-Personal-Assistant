## ADDED Requirements

### Requirement: Consulta de agenda em linguagem natural
A Íris DEVE (MUST) reconhecer pedidos de consulta sem exigir uma frase fixa. A aplicação DEVE consultar somente provedores previamente autorizados, no período interpretado no fuso local, e montar a resposta sem incluir os eventos no contexto do modelo.

#### Scenario: Duas contas autorizadas
- **WHEN** o usuário pergunta pelos compromissos de hoje sem indicar uma conta
- **THEN** a Íris mostra os resultados de ambas ordenados e identifica a fonte de cada evento
- **AND** trata eventos de dia inteiro e recorrentes sem confundir o dia nem o horário

#### Scenario: Conta específica
- **WHEN** o usuário solicita somente a agenda do Outlook ou somente a agenda Google
- **THEN** a Íris consulta apenas a conta indicada

#### Scenario: Consulta incompleta
- **WHEN** uma das fontes estiver desconectada ou falhar
- **THEN** a Íris informa qual fonte não foi lida e não apresenta a resposta parcial como agenda completa
- **AND** não substitui compromissos reais por exemplos

#### Scenario: Conteúdo privado
- **WHEN** a resposta inclui um evento privado
- **THEN** a Íris exibe apenas o horário e a indicação de evento privado, sem título, convidados, descrições ou anexos

### Requirement: Painel local de compromissos por dia
No Windows, o painel Compromissos DEVE (MUST) mostrar eventos do Google Calendar em modo somente leitura para a data selecionada, usando o fuso local. O painel NÃO DEVE (MUST NOT) retornar dados pessoais fora do servidor loopback nem usar o modelo para buscar eventos.

#### Scenario: Escolher outro dia
- **WHEN** o usuário usa as setas, o calendário ou o botão Hoje
- **THEN** o painel mostra a consulta da data selecionada, distinguindo dia inteiro e horário local
- **AND** não exibe uma resposta atrasada de uma data anterior

#### Scenario: Sem compromissos ou falha de consulta
- **WHEN** o calendário está vazio, indisponível ou precisa de nova autorização
- **THEN** o painel distingue esses estados e nunca mostra dados fictícios como agenda real
- **AND** a demonstração pública não consulta contas pessoais
