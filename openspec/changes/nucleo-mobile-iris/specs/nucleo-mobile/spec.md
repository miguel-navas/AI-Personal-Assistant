## ADDED Requirements

### Requirement: Painel compacto no celular
A interface SHALL iniciar com o Nucleo e controles essenciais quando em tela estreita ou celular na horizontal, sem mudar o desktop.

#### Scenario: Abrir e ocultar os cards
- **WHEN** a pessoa abre a Iris num celular e aciona o botao Mostrar cards
- **THEN** a interface exibe a conversa, os comandos, o controle de audio existente e os demais cards
- **AND** permite fechar tudo com o mesmo botao, atualizado para Ocultar cards

#### Scenario: Acessar no desktop
- **WHEN** a pessoa abre a Iris num desktop com viewport de 1440 pixels
- **THEN** os cards continuam visiveis e o botao do celular nao aparece
