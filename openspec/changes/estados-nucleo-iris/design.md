# Design: estados do Núcleo

## Context
O canvas existente concentra a animação e o chat já sinaliza os estados em texto.

## Goals / Non-Goals
**Objetivos:** dar significado ao anel, funcionar sem retrato e distinguir os estados sem depender de movimento.
**Fora:** definir identidade visual final, adicionar cubo ou esfera, sintetizar voz nova ou modificar o servidor.

## Decisions
- Aplicar estilos e movimento próprios ao anel conforme o estado real do chat e da voz.
- Pausar a animação respeitando preferências e o controle existente, mas redesenhar um quadro estático ao mudar de estado.
- Usar também o texto atual para não depender de cor ou do canvas para comunicar mudanças.

## Risks / Trade-offs
Validar as diferenças no navegador; aceitar esta direção visual somente após revisão.
