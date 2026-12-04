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
