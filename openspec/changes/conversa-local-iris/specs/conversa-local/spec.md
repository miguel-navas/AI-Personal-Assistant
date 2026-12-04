# Conversa local

## Purpose

Permitir conversas por texto em português com a Íris no Windows, usando um modelo local e preservando comandos básicos e privacidade sem conexão com provedores externos.

## ADDED Requirements

### Requirement: Conversa com modelo instalado no computador
A Íris MUST usar, para geração de texto, somente um modelo explicitamente selecionado entre os instalados para processamento local no Ollama.

#### Scenario: Conversa com continuidade
- **WHEN** o usuário envia duas mensagens relacionadas com um modelo local disponível
- **THEN** a interface indica a geração e a resposta subsequente pode usar as mensagens recentes daquela sessão.

#### Scenario: Modelo remoto ou indisponível
- **WHEN** o Ollama está indisponível ou nenhum modelo local elegível foi selecionado
- **THEN** a Íris informa que a IA local está indisponível e mantém os comandos básicos utilizáveis, sem chamar serviço externo.

### Requirement: Preservar comandos básicos e leitura local
A Íris MUST manter os comandos de hora, data, ajuda e “Diga:”, e MUST permitir leitura opcional sem transmitir texto a um serviço de voz remoto.

#### Scenario: Comando básico sem o modelo
- **WHEN** o usuário pergunta a hora com Ollama indisponível
- **THEN** a aplicação responde localmente sem tentar invocar o modelo.

#### Scenario: Leitura indisponível
- **WHEN** a leitura é solicitada e não há voz local elegível em português
- **THEN** a resposta continua disponível em texto e a interface sinaliza a indisponibilidade da voz.

### Requirement: Limitar duração e retenção da conversa
A Íris MUST aplicar limites de entrada, contexto e tempo, autorizar apenas uma geração simultânea por sessão e não armazenar mensagens em disco.

#### Scenario: Cancelar ou limpar
- **WHEN** o usuário cancela ou inicia nova conversa durante uma geração
- **THEN** a solicitação pendente é encerrada, nenhuma resposta tardia aparece e uma nova conversa não reaproveita o contexto anterior.

#### Scenario: Tempo esgotado ou limite de entrada
- **WHEN** a resposta excede o limite de tempo ou a entrada ultrapassa o tamanho permitido
- **THEN** a interface explica o motivo sem expor dados técnicos sensíveis e permite tentar novamente.

### Requirement: Restringir o modelo a texto e o serviço ao computador local
O serviço MUST ouvir somente em loopback e aceitar apenas a origem prevista, e o modelo MUST NOT obter acesso a ferramentas, arquivos, comandos, agenda ou conectores.

#### Scenario: Origem externa ou destino arbitrário
- **WHEN** uma chamada vem de uma origem não autorizada ou tenta trocar o destino do Ollama
- **THEN** a chamada é rejeitada sem encaminhamento ao provedor.

#### Scenario: Instrução ou marcação retornada pelo modelo
- **WHEN** a saída contém HTML ou instruções para acionar ferramentas
- **THEN** nenhum HTML executável, arquivo ou comando é acionado; conteúdo textual exibido permanece inerte.
