# Conta Locaweb exibida no Outlook

A Íris do Windows usa IMAP sobre TLS no servidor confirmado `email-ssl.com.br:993`. A Caixa de Entrada é aberta em modo somente leitura. A Íris consulta o total de não lidos e, ao abrir o modal, pagina apenas remetente, assunto e data de recebimento. Não baixa corpos nem anexos, não altera mensagens e não encaminha dados ao modelo.

Execute `Connect-Locaweb.ps1` em um PowerShell interativo no Windows. Informe o endereço da sua conta e digite a senha no prompt oculto. A configuração só é salva após uma consulta bem-sucedida. A senha é protegida pelo Windows para o mesmo usuário; não a digite no chat, em comandos ou no Git. O titular pode remover a configuração local apagando somente o arquivo de credencial da Locaweb em `%LOCALAPPDATA%\Iris`.

A [documentação da Locaweb](https://www.locaweb.com.br/ajuda/wiki/configuracao-de-outlook-email-locaweb/) descreve IMAP e TLS para esse serviço. O provedor Microsoft Graph no projeto destina-se a contas do Exchange Online, não a esta caixa.
