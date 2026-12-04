# Design: conversa local da Íris

## Context

A interface existente é HTML/JS com voz local do navegador e respostas determinísticas. Não há backend nem especificações anteriores. O projeto deve continuar utilizável quando o Ollama estiver desligado.

## Goals / Non-Goals

**Objetivos:** testar conversa em português com um modelo instalado localmente, controlar tempo e contexto, manter voz e comandos existentes e validar a arquitetura no Windows.

**Fora do escopo:** alterar avatar e núcleo, ativar microfone, acessar arquivos ou agenda, executar comandos, conectar provedores remotos, adicionar memória persistente ou automatizar ações.

## Decisions

1. **Servidor local com UI e API da mesma origem.** Preferir um processo pequeno em Node, já disponível no Windows. Ouvir apenas em `127.0.0.1`, servir somente ativos previstos e intermediar uma rota de conversa para o Ollama em `127.0.0.1:11434` no uso manual, ou em `127.0.0.1:11529` no inicializador isolado com nuvem desativada. O inicializador não reutiliza nem encerra o Ollama já aberto no Windows. Não ampliar CORS, não aceitar destino arbitrário e não seguir redirecionamentos. Validar Host, origem exata, método e tipo de conteúdo. Descartar chamadas de origens externas antes de encaminhar mensagens. Isso evita adaptar as permissões do Ollama ao navegador ou expor sua API inteira.
2. **Modelo local escolhido explicitamente.** Selecionar apenas modelos já instalados e destinados à inferência local; rejeitar modelos remotos. Validar antes de aceitar a seleção. Não baixar, iniciar serviço ou ativar fallback para nuvem. Sem modelo adequado, manter a aplicação no modo de comandos básicos.
3. **Texto, sem autoridade de ação.** Enviar somente mensagens da sessão, sem catálogo de ferramentas nem acesso a arquivos, shell, rede externa ou agenda. Tratar entrada e saída como texto não confiável; renderizar sem HTML executável. Não executar instruções nem chamadas de ferramenta devolvidas pelo provedor. Aplicar os limites de guardrails e separação entre modelo e ações.
4. **Contexto limitado e cancelável.** Limitar inicialmente a mensagem a 2.000 caracteres, o contexto aos últimos seis pares completos e uma geração simultânea por sessão, com limite de 45 segundos. Cancelar tanto na UI quanto na chamada ao provedor; respostas atrasadas não devem reaparecer ao cancelar ou limpar. Não persistir texto, áudio ou payloads; logs se limitam a resultado técnico e latência.
5. **Manter a experiência atual.** Usar estados pronto, pensando, falando e indisponível. Tratar hora, data, ajuda e “Diga:” antes do provedor. TTS é opcional e só usa voz local em português já disponível; não buscar voz remota. Se faltar voz, preservar resposta escrita.

## Risks / Trade-offs

- A latência e o modelo adequado dependem do PC. Medir com consulta fictícia no Windows; não prometer fluidez sem verificar.
- A abertura direta do HTML pode continuar como protótipo sem IA. A conversa real usa a URL do servidor local; documentar a diferença.
- Reiniciar ou limpar remove o contexto. É uma escolha deliberada de privacidade nesta fase.
