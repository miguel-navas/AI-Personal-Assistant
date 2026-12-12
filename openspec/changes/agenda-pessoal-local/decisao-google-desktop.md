# Primeira integração: Google Calendar no desktop

O módulo local consulta diretamente a [API de eventos do Google Calendar](https://developers.google.com/workspace/calendar/api/v3/reference/events/list). Não depende do ChatGPT, de extensão ou do [MCP remoto do Google Calendar](https://developers.google.com/workspace/calendar/api/guides/configure-mcp-server). Isso mantém a decisão de acessar agendas no aplicativo e reduz a superfície inicial a uma consulta de leitura no calendário principal. O MCP pode ser reconsiderado se houver necessidade concreta de interoperabilidade; não é pré-requisito para outros provedores.

O módulo de consulta pode ser reaproveitado pelo aplicativo desktop. Antes do primeiro uso com a conta real, registrar um cliente OAuth de tipo Desktop, pedir apenas o escopo de leitura de eventos de agendas próprias e autorizar no [navegador oficial do sistema](https://developers.google.com/identity/protocols/oauth2/native-app). Implementar armazenamento protegido no Windows e ação de desconectar. Não colar senhas, códigos ou arquivos de credencial no chat.

## Evolução da Íris no Windows

1. Reaproveitar a interface e o núcleo no aplicativo desktop; opção de iniciar minimizada na bandeja após o login no Windows.
2. Validar microfone e transcrição com um botão antes de ativar escuta de palavra-chave.
3. Adicionar detecção local de “Íris”, desativável pela bandeja, com indicador de escuta. Antes da ativação, o áudio serve apenas para detecção local, sem gravação ou envio; depois do chamado, capturar só o comando, com limites de tempo e cancelamento. Evitar que a própria voz da Íris dispare outra escuta.
4. Nenhuma alteração de inicialização, permissão do microfone ou escuta nesta etapa de agenda.
