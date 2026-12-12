# Conectar Google Calendar no Windows

1. No [Google Cloud Console](https://console.cloud.google.com/), selecione ou crie o projeto para a Íris e ative a **Google Calendar API**.
2. No **Google Auth Platform**, configure a tela de consentimento e, se estiver no modo **Teste**, adicione sua conta como usuário de teste. Inclua apenas o escopo de leitura de eventos dos calendários que você possui. Não habilite a API do Gmail.
3. Em **Clientes**, crie um cliente OAuth do tipo **Aplicativo para computador** e baixe seu JSON. Guarde fora do repositório; não envie o arquivo pelo chat.
4. Na pasta da Íris, execute no PowerShell: `node .\calendar\connect-google.mjs "C:\caminho\para\cliente-oauth.json"`. Confira que o navegador mostra o Google e autorize somente o Google Calendar. A sessão é protegida para seu usuário do Windows.
5. Reinicie a Íris normalmente e pergunte “Como está minha agenda hoje?”. Para revogar a permissão no servidor, use as [conexões da conta Google](https://myaccount.google.com/connections). Ainda não há botão de desconectar na interface.

A demonstração na porta 43179 é separada e continua fictícia após a conexão. Não cole senha, código, token ou JSON aqui.
