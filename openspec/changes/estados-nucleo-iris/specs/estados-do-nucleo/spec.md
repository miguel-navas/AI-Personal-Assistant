# Estados do Núcleo

## Purpose
Permitir que o Núcleo mostre o estado da conversa local da Íris sem exigir um retrato, inclusive com animações desativadas.

## ADDED Requirements

### Requirement: Comunicar cada estado com o Núcleo e texto
O Núcleo MUST distinguir pronta, pensando, falando e indisponível com um sinal visual e um rótulo, sem depender da imagem do avatar.

#### Scenario: Retrato ausente
- **WHEN** o usuário envia uma mensagem e a imagem do avatar não está disponível
- **THEN** o Núcleo continua visível e muda com a espera, a fala e a eventual indisponibilidade.

### Requirement: Respeitar pausa e movimento reduzido
O Núcleo MUST evitar animação contínua após pausa ou com preferência por movimento reduzido, sem perder as distinções entre estados.

#### Scenario: Estado muda com animação pausada
- **WHEN** chega uma resposta enquanto a animação está pausada
- **THEN** o Núcleo atualiza o estado estático e o rótulo sem retomar o movimento.
