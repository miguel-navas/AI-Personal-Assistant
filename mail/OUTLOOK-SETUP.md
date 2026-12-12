# Preparação do Outlook na Íris do Windows

O provedor Microsoft Graph consulta **somente a Caixa de Entrada**: lê o contador de itens não lidos e pode mostrar até 25 cabeçalhos (remetente, assunto e data de recebimento), sem corpo ou anexos e sem alterar mensagens. Outras pastas e caixas compartilhadas não entram no total.

Para ativar com uma conta corporativa:

1. Confirme que o endereço tem uma caixa de correio no **Exchange Online**, no tenant esperado. Usar o aplicativo Outlook por si só não garante que o provedor seja Microsoft 365.
2. Registre um aplicativo de desktop de **tenant único** no Microsoft Entra ID, com somente a permissão delegada Microsoft Graph **Mail.ReadBasic**, sem permissão de aplicativo. Use um cliente público com OAuth no navegador externo (código de autorização com PKCE e retorno local; sem segredo no desktop).
3. O titular da caixa precisa consentir no navegador. A política do tenant pode exigir consentimento administrativo; não contorne a política. A integração depende de um leitor local de token delegado; o provedor não gera nem guarda credenciais.
4. Valide usando somente o total e a estrutura da lista. Não copie tokens nem cabeçalhos para logs ou chat.

Documentação oficial: [Registro de aplicativos desktop](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-registration), [permissões do Graph](https://learn.microsoft.com/en-us/graph/permissions-reference#mailreadbasic), [contador da pasta](https://learn.microsoft.com/en-us/graph/api/mailfolder-get?view=graph-rest-1.0) e [listagem de mensagens](https://learn.microsoft.com/en-us/graph/api/mailfolder-list-messages?view=graph-rest-1.0).
