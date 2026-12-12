# Agenda real na Íris para Windows

## Por quê
O card atual contém eventos demonstrativos. Uma pergunta sobre a agenda pessoal precisa consultar as contas autorizadas, não a memória do modelo nem os dados da demonstração.

## Escopo
- Consultar as agendas principais de Google Calendar e Outlook em modo somente leitura; começar pelo Google e adicionar Microsoft Outlook com a mesma interface interna.
- Entender intenção, período e fonte em linguagem natural. O modelo local pode classificar o pedido, mas não recebe tokens nem resultados. A aplicação responde em português a partir dos dados retornados, sem devolver eventos ao histórico enviado ao modelo.
- Consultar no momento do pedido. Sem pesquisa em e-mail, anexos, convites, descrições, gravação de eventos, publicação, sincronização em segundo plano ou alteração da versão móvel.

## Autorização
Cada conta exige consentimento separado no navegador oficial. Usar autenticação delegada de aplicativo desktop, com PKCE e validação da sessão. Tokens ficam locais e protegidos pelo Windows; não vão ao Git, à interface, aos logs ou ao modelo. As duas contas devem ser removíveis na própria Íris.
- [Google Calendar: leitura de eventos de calendários próprios](https://developers.google.com/workspace/calendar/api/auth). Primeira versão: somente calendário principal.
- [Outlook: visão de calendário, permissão delegada Calendars.ReadBasic](https://learn.microsoft.com/en-us/graph/api/user-list-calendarview?view=graph-rest-1.0). Primeira versão: somente calendário principal; eventual exigência de consentimento administrativo deve ser informada, sem elevar permissões.
