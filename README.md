# Íris: conversa local no Windows

A Íris conversa em português com o modelo local `gemma:latest`, já instalado no Ollama deste computador.
Não é preciso baixar o modelo, instalar vozes ou contratar um serviço. Para um primeiro teste,
digite **Explique em duas frases a diferença entre um eclipse solar e um lunar.**

## Iniciar

Na pasta **Assistente Pessoal**, no PowerShell:

    .\Start-Iris.ps1

Abra manualmente **http://127.0.0.1:43177/**. O inicializador usa apenas Node e Ollama já
presentes no PATH. Inicia processos próprios, confirma que escutam apenas em 127.0.0.1
e aplica `OLLAMA_NO_CLOUD=1` somente à instância do Ollama que criou. Pressione **Ctrl+C**
para encerrar a sessão. O script não modifica configurações persistentes nem abre o navegador.

Para verificar pré-requisitos e portas **sem iniciar nada**:

    .\Start-Iris.ps1 -CheckOnly

O inicializador usa **11529** para seu Ollama isolado e **43177** para a interface.
Ele não usa, altera ou encerra o Ollama que já estiver na porta padrão 11434.
Se 11529 ou 43177 estiver ocupada, o inicializador para sem interferir no outro
programa. Se você já mantém conscientemente um Ollama local em 127.0.0.1:11434,
com nuvem desativada e gemma:latest instalado, pode iniciar **somente a Íris** com
o comando abaixo. Ele não reconfigura nem gerencia o Ollama em execução. Se não
tiver certeza de como o Ollama foi iniciado, prefira o inicializador ou o modo básico.


    node server.mjs

O endereço continua sendo http://127.0.0.1:43177/. Use o endereço exato, não localhost.
Se o modelo estiver indisponível, a Íris não usa um provedor remoto como alternativa.

Na inicialização pelo PowerShell, a interface mostra **Carregando modelo** enquanto o Ollama
carrega o Gemma local. Comandos básicos continuam disponíveis. O campo preserva mensagens
para o modelo até ele ficar pronto. Após inatividade, ele pode ser descarregado pelo Ollama.

No desktop, as respostas do Ollama aparecem à medida que são geradas. A voz
lê o texto somente quando ele termina. **Cancelar** descarta a resposta parcial,
sem enviá-la junto às próximas mensagens. Os comandos básicos continuam imediatos.

## Aplicativo desktop para Windows

O aplicativo Íris Desktop tem janela própria. Reutiliza o painel no WebView2
incorporado, sem abrir o Chrome ou o Edge. O serviço local e o Ollama continuam
em loopback. O executável não é um instalador e requer o runtime do Windows
Desktop .NET 8 e o WebView2 Runtime.

Para compilar em Release no Windows:

    dotnet build .\desktop\Iris.Desktop.csproj -c Release

Para preparar o ditado local em português, execute:

    pwsh -File .\desktop\Prepare-IrisSpeech.ps1

O botão **Falar** usa o microfone apenas após o clique, na janela ativa.
O áudio é transcrito no computador e não é enviado à internet.

No modo de bandeja, use **Abrir Íris**. A janela abre maximizada e a ação de abrir
novamente restaura a mesma instância.
O chamado com a janela minimizada usa o reconhecedor nativo do Windows em português do Brasil.
Pressione **Ativar chamado em segundo plano** no ícone da bandeja; o modo inicia desligado a cada sessão.
Dizer **Íris** sozinho restaura a janela. O auxiliar não guarda nem envia áudio e para ao bloquear a sessão.
A captura da pergunta após restaurar a janela é um fluxo separado.

Para compilar e verificar o auxiliar sem acessar o microfone:

    pwsh -NoProfile -File .\tests\windows-native-wake.test.ps1 -Build


## Inicialização opcional com o Windows

Para abrir a versão com ícone na área de notificação, sem manter um terminal aberto,
execute na pasta da Íris com o PowerShell 7 instalado:

    pwsh.exe -NoProfile -STA -WindowStyle Hidden -File ".\Start-Iris.ps1" -Tray

Clique na seta ^ da área de notificação se o ícone estiver oculto. No menu do ícone,
marque **Iniciar com o Windows** para ativar no seu próximo login. Desmarque para
remover o atalho. A opção vem desligada e o atalho só vale para a sua conta do Windows.
Se desativar o aplicativo nas configurações de inicialização do Windows, o sistema
pode impedir o início mesmo com o atalho presente.

No mesmo menu, **Abrir Íris** abre a janela desktop própria, maximizada; **Sair da Íris**
encerra a sessão local. A Íris não abre o navegador sozinha nem ativa o microfone
ao entrar no Windows. Encerrar a sessão não altera a opção para o próximo login.

## Falar com a Íris no Chrome do Windows

No painel local, clique em **Falar**, permita o microfone no navegador e diga uma pergunta.
A Íris transcreve em português do Brasil no próprio navegador e responde pelo fluxo normal.
Se aparecer **Preparar voz**, clique para baixar o pacote de português antes de falar.
O download não ativa o microfone. O áudio não é enviado à nuvem nem gravado pela Íris.
A escuta cobre uma pergunta, dura até 15 segundos e pode ser cancelada no botão ou com Esc.
Se o navegador não oferecer português local, o chat por texto continua disponível.
Para continuar sem clicar a cada pergunta, ligue **Chamar por voz** uma vez na aba da Íris.
Diga **Íris** ou **Íris, que horas são?**. A conversa fica aberta por 30 segundos
após o chamado ou a última resposta. A escuta pausa enquanto a Íris responde.
Use **Pausar escuta** ou **Esc** para desligar. Ao ocultar a aba ou fechar a página,
o modo é desligado. Ele fica desligado por padrão.

## Modo básico e voz

Abra **index.html** diretamente no navegador para comandos simples, sem Node ou Ollama:
**Que horas são?**, **Qual a data de hoje?**, **Em que estação estamos?**, **Ajuda** e **Diga: bom dia**. Digite no campo
de texto; a Íris não ativa o microfone. Para ouvir **Microsoft Maria**, ela precisa estar
instalada no Windows e disponível no navegador como voz local em português. A Íris
não baixa vozes nem usa voz da nuvem; a resposta escrita não depende da voz.

As estações seguem o calendário astronômico e o relógio do Windows. O hemisfério sul é o padrão;
para consultar o outro, acrescente “no hemisfério norte” à pergunta.
Os instantes de transição de 2025–2035 são do [Observatório Naval dos EUA](https://aa.usno.navy.mil/data/Earth_Seasons).
Não há consulta de rede ao responder. Datas informadas sem hora são avaliadas ao meio-dia de Brasília.

## Agenda do Google no Windows

Depois de perguntar **O que tenho na agenda hoje?**, experimente **E amanhã à tarde?**
ou **E de manhã?**. A Íris consulta a agenda de novo para o período solicitado.
A continuação guarda apenas o dia na aba atual e não envia eventos ao Ollama.
Limpar a conversa ou mudar de assunto encerra esse contexto.


O painel **Compromissos** consulta a agenda principal do Google para a data selecionada na Iris local. Use as setas, o seletor de data ou **Hoje**. O painel nao altera eventos e nao substitui falhas por dados ficticios. A demonstracao publica nao usa a conta pessoal.

A [prévia local](openspec/changes/agenda-pessoal-local/conectar-google-windows.md) e a
agenda real são separadas. Para ver dados fictícios, execute
`node .\calendar\preview.mjs` e abra http://127.0.0.1:43179/.
Para a agenda real, siga o guia de conexão. A leitura é opcional e usa
somente a agenda principal; eventos não são enviados ao Ollama.

## O que vai para o modelo

Somente o texto digitado que não for resolvido como comando básico e um contexto curto
da sessão vão ao Ollama no próprio computador. Não use senhas, dados de clientes ou
informações pessoais no teste. A Íris não consulta agenda, e-mail, arquivos nem dados
externos, não executa comandos no computador e não guarda memória entre sessões.
Para descartar o contexto, limpe a conversa ou feche a página.


## Escopo desta branch

A interface usa exemplos fictícios e o Núcleo funciona sem a imagem do retrato. O retrato,
os modelos, credenciais, configurações pessoais e arquivos locais de BMAD não são
distribuídos nesta branch. As fontes incluídas conservam seus avisos OFL. Os arquivos
do OpenSpec registram a conversa local e o Núcleo; o aceite do chat é separado do visual.

## E-mails do Gmail no Windows

O painel **E-mails** mostra o total de não lidos da caixa de entrada por conta. Abra um cartão para ver os cabeçalhos não lidos (remetente, assunto e data). A lista carrega em blocos na rolagem do modal. Use **Carregar mais** se preferir. No chat, diga "Íris, abre minha caixa do Gmail" ou "Abre minha caixa do Outlook". A caixa Locaweb exibida no Outlook usa uma [conexão local protegida](mail/LOCAWEB-SETUP.md). Também é possível pedir no chat: "Mostre meus e-mails não lidos". A Íris não baixa o corpo ou anexos, nem altera o estado das mensagens. A integração não encaminha os resultados ao modelo nem os lê em voz alta automaticamente.

Para conectar: execute no terminal `node mail/connect-gmail.mjs "CAMINHO_ABSOLUTO_DO_JSON_OAUTH_DESKTOP"` e autorize somente os cabeçalhos no navegador. A sessão fica protegida no Windows e separada do Google Calendar. Não inclua o JSON OAuth no repositório. A demonstração pública mantém apenas exemplos.

## Clima no Windows

A Íris consulta a previsão de Santo André, SP, no [Open-Meteo](https://open-meteo.com/), usando coordenadas públicas da cidade, sem pedir localização do computador. No próprio card, a linha mostra a previsão por hora e destaca automaticamente o ponto da hora atual. O painel público não faz essa consulta.

## E-mails de hoje e avisos

A caixa de entrada da Íris mostra somente os não lidos recebidos no dia, no fuso de Brasília, tanto no Gmail quanto na Locaweb. A paginação usa esse mesmo recorte. Nenhum e-mail é marcado como lido.

Clique em **Ativar avisos** no painel E-mails para verificar novas chegadas aproximadamente a cada minuto enquanto a página local estiver aberta e o computador estiver ativo. A primeira consulta vira a referência e não avisa sobre mensagens antigas. A notificação indica a conta e a quantidade, sem mostrar assunto ou remetente. Se as notificações do navegador não estiverem permitidas, aparece um aviso dentro da Íris. Use **Desativar avisos** para parar. O monitoramento não funciona com a página fechada.

### Uso de IA (apenas no desktop local)

O card abaixo dos projetos acompanha o saldo disponível e as renovações da assinatura. A fonte ChatGPT/Codex é o Codex App Server local, que usa a sessão existente. Ele consulta apenas cotas e o último total diário de tokens informado; não envia prompts, não compra créditos e não usa uma chave da API. A página consulta a cada minuto quando visível; o servidor consulta o Codex no máximo uma vez a cada 5 minutos. O total diário é um registro datado do serviço, não uma estimativa da cota restante.

Para o Claude, a fonte é a barra de status oficial do Claude Code, em planos que retornam `rate_limits`. O script `usage/Save-ClaudeUsage.ps1` recebe o JSON dela via stdin e guarda apenas percentuais e horários de renovação em `%LOCALAPPDATA%\Iris\claude-usage.json`. Não grava o texto das conversas ou login. Não sobrescreva uma barra existente: integre o coletor ao comando existente, preservando o JSON de entrada para ambos e descartando apenas a saída do coletor se quiser manter a aparência anterior. A atualização ocorre enquanto o Claude Code recebe respostas, não em tempo real a partir de sessões apenas no site ou no celular. Leituras sem timestamp recente (30 min) ou com janela vencida não são mostradas como saldo novo. Os links oficiais nos dois boxes continuam disponíveis.

Reinicie a Íris depois de atualizar o servidor. O card permanece oculto fora de localhost. Nenhum saldo em falta é exibido como zero.
