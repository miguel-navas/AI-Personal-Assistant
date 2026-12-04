## Why
A primeira pergunta no Windows podia consumir o prazo da conversa enquanto o modelo ainda carregava.

## What Changes
- Pré-carregar o Gemma já instalado, apenas no Ollama isolado do inicializador do Windows.
- Mostrar o estado do pré-carregamento no Núcleo e preservar perguntas não enviadas até o modelo ficar pronto.
- Manter os comandos básicos e não modificar o modo LAN ou a demonstração pública.

## Impact
Servidor local, interface, documentação e testes locais da Íris. Referência de arquitetura: pré-carregamento separado no OpenJarvis; não importa código ou dependências desse projeto.
