# Proposta: conversa local da Íris

## Why

O protótipo para Windows já apresenta a personagem e a voz, mas responde apenas a comandos fixos. Esta mudança valida uma conversa de verdade em português no próprio PC, sem aprovar ou redesenhar a interface.

## What Changes

- Adicionar conversa por texto com um modelo local já disponível no Ollama e manter o histórico delimitado apenas em memória, com opção de iniciar nova conversa.
- Preservar os comandos locais de hora, data, ajuda e “Diga:” e a leitura em voz alta opcional do protótipo.
- Sinalizar resposta em andamento e falhas do provedor, com cancelamento e retorno aos comandos locais sem simular uma resposta de IA.
- Excluir desta etapa microfone, ferramentas do modelo, leitura de arquivos, agenda real, comandos do Windows, nuvem e publicação.

## Capabilities

### New Capabilities

- `conversa-local`: chat em português no Windows com Ollama local, privacidade por padrão e fallback de comandos básicos.

### Modified Capabilities

Nenhuma. O projeto ainda não possui especificações publicadas.

## Impact

Interface HTML/JS existente e um processo local dedicado à integração com o Ollama. Sem banco, contas externas, mudanças no visual da Íris ou configuração do Ollama fora do loopback. Referências internas de projeto: diretrizes de guardrails e IA embarcada.
