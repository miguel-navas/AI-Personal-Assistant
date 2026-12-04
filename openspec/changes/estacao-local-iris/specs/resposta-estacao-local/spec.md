## ADDED Requirements

### Requirement: Estação astronômica local
A Íris SHALL responder à pergunta sobre a estação usando o relógio local e uma tabela de transições astronômicas, com hemisfério sul por padrão e norte quando solicitado, sem consultar a internet ou o modelo.

#### Scenario: Consulta em dezembro
- **WHEN** o usuário pergunta em que estação estamos em 4 de dezembro de 2026
- **THEN** a Íris responde que estamos na primavera no hemisfério sul

#### Scenario: Hemisfério norte explícito
- **WHEN** o usuário pergunta em que estação estamos no hemisfério norte em 4 de dezembro de 2026
- **THEN** a Íris responde que estamos no outono sem enviar a pergunta ao modelo

#### Scenario: Data sem cobertura
- **WHEN** a data informada está fora do calendário de referência
- **THEN** a Íris informa o período de cobertura em vez de inventar uma estação

### Requirement: Remover marcas de ênfase das respostas livres
A Íris SHALL apresentar e ler respostas em texto simples, sem delimitadores de negrito produzidos pelo modelo.

#### Scenario: Negrito em resposta
- **WHEN** a resposta do modelo contém uma palavra marcada com asteriscos duplos
- **THEN** a palavra aparece e é lida sem os asteriscos
