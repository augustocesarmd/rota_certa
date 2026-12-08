# RotaCerta: sincronização de entregas

Aplicação local que se conecta ao portal da RotaCerta (que não tem API pública), guarda as entregas da empresa numa base própria, sem duplicatas, e as mostra numa interface web, mantendo tudo atualizado.

## Como rodar

Pré-requisito: Docker com Docker Compose.

1. Copie o arquivo de exemplo e preencha as credenciais do portal (o `.env` nunca vai para o Git):

   ```sh
   cp .env.example .env
   ```

2. Suba a aplicação:

   | Sistema | Comando |
   | --- | --- |
   | Linux, Mac ou Git Bash (Windows) | `./rotacerta up` |
   | Qualquer sistema, sem atalho | `docker compose up --build -d db migracao api` e depois `docker compose up -d coletor` |

   O atalho sobe o banco, as migrações e a tela com o **coletor desligado**, mostra quantas entregas a base tem (0 num clone novo) e espera um **Enter** para ligar o coletor. Assim dá para ver a base vazia antes da carga e acompanhar os dados chegando.

3. Abra a tela em **http://localhost:8080** (a porta vem de `WEB_PORT` no `.env`). A API e a tela usam o mesmo endereço. Depois do Enter, a lista se enche sozinha conforme o coletor lê as páginas do portal (poucos minutos); os históricos de ocorrências chegam depois, em segundo plano (veja "Limite de requisições").

### Atalhos

O script `rotacerta` só junta comandos do Docker Compose. Sem ele (no PowerShell, por exemplo), rode o comando equivalente:

| Atalho | Comando equivalente | O que faz |
| --- | --- | --- |
| `./rotacerta up` | `docker compose up --build -d db migracao api`; depois do Enter, `docker compose up -d coletor` | Sobe a tela com a base como está e espera o Enter para ligar o coletor |
| `./rotacerta reset` | `docker compose down -v` e depois os mesmos passos do `up` | Apaga a base, sobe a tela vazia e espera o Enter para ligar o coletor |
| `./rotacerta logs` | `docker compose logs -f coletor` | Mostra os logs do coletor desde o começo, ao vivo (Ctrl+C sai; o coletor continua) |
| `./rotacerta down` | `docker compose down` | Desliga a aplicação, mantendo a base |
| `./rotacerta test` | `docker compose --profile teste run --build --rm testes` | Roda os testes do back-end num banco de teste próprio |

Para desligar só o coletor e ver a tela continuar funcionando com o que já está no banco: `docker compose stop coletor` (e `docker compose start coletor` para religar).

Para os testes e o lint fora do Docker: `npm test`, `npm run lint` e `npm run typecheck` em `backend/` e em `frontend/` (os testes do back-end precisam de um PostgreSQL, em `DATABASE_URL_TESTE`).

## Arquitetura

```
portal RotaCerta ──► coletor ──► PostgreSQL ◄── API ◄── tela (React)
 (só o coletor fala com ele)       (base própria)   (só lê a base)
```

Quatro serviços no `docker-compose.yml`:

| Serviço | Papel |
| --- | --- |
| `db` | PostgreSQL 17, com volume próprio |
| `migracao` | Aplica as migrações SQL e termina |
| `coletor` | Único processo que fala com o portal; sincroniza a lista e busca os históricos |
| `api` | Fastify: serve a API de leitura e a tela já compilada, no mesmo endereço. Só lê a base; a única escrita é o pedido de prioridade de histórico (veja "Limite de requisições") |

Decisões principais:

- **A tela nunca fala com o portal.** O coletor e a API são processos separados; se o portal cair, a tela continua funcionando com os dados já gravados.
- **O portal é a fonte da verdade.** A base guarda o que o portal informa, no estado mais recente. O JSON original de cada entrega é guardado em `dados_portal` (jsonb).
- **O mais simples que resolve.** Sem fila externa, sem cache, sem ORM: SQL direto, um módulo por responsabilidade.
- **Tempo quase real por consulta periódica.** O portal não oferece notificação; o coletor pergunta "o que mudou?" a cada 10 s e a tela consulta a API a cada 5 s: uma mudança no portal aparece na tela em até ~15 s.

Stack: Node.js 22 + TypeScript (strict), PostgreSQL, Fastify, Zod, pino, Vitest; tela em React 19, Vite, Tailwind e TanStack Query.

## Como o portal foi descoberto

Não há documentação, então o comportamento foi levantado observando o próprio site no navegador (aba Rede e código JavaScript do front-end) e depois confirmado com testes reais. O detalhamento está no documento de investigação; o resumo:

- **Endpoints:** `GET /api/_/v2/entregas` (lista), `GET /api/_/v2/entregas/{codigo}` (detalhe com o histórico de ocorrências), `POST /api/_/auth/sessao|renovar|sair` e `GET /api/_/conta/estado`.
- **Cabeçalho obrigatório:** `X-RC-Client: portal-web/3.4.1`; sem ele o portal responde 400. O valor fica em `PORTAL_CLIENTE` no `.env` (o padrão é o atual), para ajustar sem mexer no código se o portal passar a exigir outra versão.
- **Lista:** paginada por número de página, com `total` e `total_paginas`; no máximo 50 itens por página (pedir 100 devolve 50); filtros `status`, `uf_destino`, `busca`, `atualizado_desde` e ordenação por `ordenar`.
- **Formatos:** a lista e o detalhe às vezes chegam com campos renomeados (ex.: `razao_social` no lugar de `nome`) ou com campos novos; a validação tolera isso (veja "Atualizações do portal").
- **Não existe** histórico em lote: as ocorrências só vêm uma entrega por vez, no detalhe.

## Sessão

O coletor imita o que o site faz, com uma diferença (item 3):

1. O **login** devolve um token de acesso curto (cerca de 3 minutos) e grava um cookie de renovação (`rc_rt`, válido por 8 horas, trocado a cada renovação).
2. Com o token vencido, o portal responde `401 token_expirado`. O coletor chama `/auth/renovar` **uma única vez**, mesmo que várias requisições recebam o 401 ao mesmo tempo (as outras esperam a mesma renovação), e repete o pedido.
3. **Renovação antecipada:** o login e a renovação informam quando o token vence (`expira_em`). O coletor renova uns 15 s antes, em vez de esperar o 401: esperar gastaria uma requisição do limite a cada ~3 minutos. A validade é medida pela hora do próprio portal (cabeçalho `Date`), para não depender de os relógios estarem acertados. O tratamento do 401 continua como rede de segurança.
4. O cookie de renovação só é enviado às chamadas de `/api/_/auth`, como o navegador faz (`Path=/api/_/auth`). As requisições de dados levam só o token.
5. Se a renovação for recusada, faz login completo de novo. Se o portal recusar até a sessão recém-criada, desiste depois de 3 trocas seguidas, para não entrar em laço infinito.
6. **Login recusado por credencial (401/403)** não é repetido em laço: o coletor registra o motivo e entra em pausa.
7. A cada 5 minutos o coletor consulta `/api/_/conta/estado`. O prazo não fica fixo no código: o portal informa o fim do acesso (`fim_em`), que pode mudar, como já aconteceu quando o prazo foi estendido. Quando `encerrado` é verdadeiro, o coletor não para só por esse aviso: pede uma entrega ao portal e, se os dados responderem (o portal pode reabri-los sem mudar o aviso), segue trabalhando e registra um alerta no log. Se os dados forem recusados, entra em **pausa** em vez de insistir, confere de novo a cada 5 minutos e retoma sozinho quando o acesso for reaberto (ex.: para a demonstração).

Senha, token e cookie nunca vão para o log.

## Limite de requisições

O portal limita as requisições e responde `429` com `Retry-After` quando o limite é estourado. Na investigação, o limite se comportou como um **balde de fichas**: rajada de até 20 e reposição de 1 ficha a cada 3 s (cerca de 20 por minuto), compartilhado entre a lista e o detalhe.

- Toda requisição de dados (lista, detalhe e estado da conta) pede uma ficha ao `Limitador` antes de sair; o coletor não estoura o limite de propósito. Login e renovação da sessão ficam de fora: são cerca de 1 chamada a cada 3 minutos, e o balde se corrige pelo `x-ratelimit-remaining` da resposta seguinte.
- **O balde local aprende com o portal.** Toda resposta traz `x-ratelimit-limit` (tamanho do balde), `x-ratelimit-remaining` (fichas que restam) e `x-ratelimit-reset` (segundos até encher). O coletor adota o tamanho informado e calcula o ritmo de reposição (segundos até encher ÷ fichas que faltam). Se o portal mudar o limite, para mais ou para menos, o coletor se ajusta na resposta seguinte e registra no log ("Portal mudou o tamanho do limite: de 20 para 40...").
- A contagem do portal só **baixa** as fichas locais, nunca sobe. O portal pode contar requisições que não passaram pelo coletor (o navegador aberto), e as requisições em andamento já saíram do balde local, mas ainda não da conta dele.
- Se mesmo assim vier um `429`, o limitador pausa o tempo do `Retry-After`.
- **Prioridade:** a sincronização da lista tem fichas reservadas; os históricos usam o que sobrar. A lista nunca fica esperando atrás da fila de históricos.
- Consequência: do zero, a lista (cerca de 2.800 entregas, 56 páginas) é lida em poucos minutos, mas buscar o histórico de cada entrega (uma requisição por entrega) leva cerca de **3h30** com o limite medido (20 por minuto): a sincronização a cada 10 s usa ~6 por minuto e sobram ~14 para os históricos. Se o portal permitir mais, o coletor aproveita sozinho (veja acima). Isso é imposto pelo limite do portal, não pelo código. Enquanto os históricos não chegam, a tela mostra o progresso. **Abrir o detalhe de uma entrega sem histórico passa essa entrega na frente da fila:** a API deixa um pedido de prioridade no banco (a API nunca fala com o portal) e o coletor a busca na requisição seguinte (a fila é consultada antes de cada entrega); o detalhe mostra "buscando o histórico" e se completa sozinho em alguns segundos.
- Uma observação não explicada: o navegador chegou a mostrar `x-ratelimit-remaining: 38`, acima dos 20 da investigação. Pode ser outro balde ou um limite maior; como o balde local agora segue o `x-ratelimit-limit`, o coletor usa o limite que o portal informar, e o log mostra quando ele muda.

## Falhas do portal

O portal é instável de propósito: devolve `500`, `502` e `503` aleatórios, respostas lentas e janelas de manutenção. Toda requisição de dados passa pelo mesmo cliente HTTP, que:

- aplica **timeout** (15 s) em toda chamada;
- faz **retry com backoff exponencial e jitter** (1 s, 2 s, 4 s... até 30 s) em `500`, `502`, `503`, `504`, falha de rede e JSON inválido; depois de 6 falhas seguidas desiste daquela requisição, e o ciclo seguinte tenta de novo;
- diferencia o `503` **em HTML** (manutenção programada: espera 30 s e tenta de novo, sem contar como falha) do `503` **em JSON** (instabilidade momentânea: backoff normal);
- trata `404` e outros erros definitivos como definitivos: registra e segue para a próxima entrega, sem travar a fila.

Uma falha num ciclo é registrada no log (com contexto) e o laço continua. O coletor não cai por causa do portal; se o processo morrer, o Docker o reinicia (`restart: unless-stopped`). Em pausa por fim de acesso, o processo continua vivo (só para de consultar o portal).

**Como ler os logs.** Cada linha é uma frase que diz o que aconteceu e o que o coletor faz em seguida; os números vêm depois, separados por `·`. Os erros do portal vêm com o significado do status. Exemplos:

```
[22:05:09] INFO: Sincronização: nada mudou no portal desde a última consulta · recebidas: 0 · total na base: 2.969 · históricos na fila: 2.950 · duração: 0,3 s
[22:05:09] WARN: Portal instável (503: portal indisponível no momento): nova tentativa em 0,7 s (tentativa 1 de 6); nada foi perdido · caminho: /api/_/v2/entregas?pagina=7
[22:05:09] WARN: Limite de requisições atingido (429): o portal pediu para esperar 2 s; o coletor espera e continua de onde parou
[22:05:09] INFO: Sessão renovada: o token de acesso foi trocado por um novo antes de vencer
```

`INFO` é o funcionamento normal; `WARN` é um problema que o coletor contorna sozinho; `ERROR` pede atenção. Com `LOG_FORMATO=json` no `.env`, cada acontecimento vira uma linha JSON (para ferramentas de log).

## Duplicatas e atualizações

- **Chave:** `codigo_rastreio`. A gravação é um `upsert` (`INSERT ... ON CONFLICT DO UPDATE`), então ler a mesma entrega várias vezes nunca duplica.
- **Dado antigo não sobrescreve dado novo:** o `upsert` só atualiza quando o `atualizado_em` recebido é igual ou mais novo que o da base.
- **Sincronização incremental:** depois da carga inicial, o coletor guarda um cursor (a entrega mais recente já vista) e pede só o que mudou desde ele (`atualizado_desde`), ordenando por `-atualizado_em`. Essa ordem é proposital: uma entrega alterada durante a leitura sobe para o topo e, no pior caso, uma outra aparece de novo (o `upsert` resolve); com a ordem crescente, uma entrega seria pulada. Um teste cobre exatamente esse caso.
- **O cursor só avança depois de ler todas as páginas**, e nunca anda para trás. Se algo falhar no meio, o ciclo seguinte refaz.
- **Releitura completa a cada hora**, sem cursor, como rede de segurança caso o portal altere uma entrega sem mexer em `atualizado_em`. Ela espera a fila de históricos baixar (20 ou menos): logo depois de uma carga do zero os dados acabaram de chegar, e ler ~56 páginas não acharia nada, só tiraria tempo dos históricos.
- **Histórico:** cada entrega guarda a versão do histórico já buscada. Se a entrega muda, ela volta para a fila e o histórico é refeito (as ocorrências são trocadas numa transação).
- **Desligamento limpo** (`rotacerta down` ou Ctrl+C): termina o ciclo em andamento e fecha o banco; se uma espera longa travar, sai em até 8 s.

## Atualizações do portal (campos novos)

- A validação com Zod exige só o essencial (código de rastreio, status, data de atualização) e **aceita campos desconhecidos** sem quebrar.
- Uma tabela de sinônimos entende os nomes alternativos já vistos (`razao_social`, `previsao` etc.).
- Campos que o código não conhece ficam em `outros_campos` e aparecem no detalhe da tela; o JSON original completo fica em `dados_portal`. Nada é descartado.

## A tela

- Lista com filtro por status, busca por texto e paginação, tudo na URL (o link guarda os filtros e a página).
- Painel de detalhe com a linha do tempo de ocorrências, mais recente primeiro; abre também por link direto (`/entregas/{codigo}`).
- Atualiza sozinha a cada 5 s, inclusive com a aba escondida (janela coberta ou minimizada): a linha que mudou fica destacada por 3 s, e o indicador no topo mostra a última sincronização, ou "Carga inicial: recebendo entregas do portal" enquanto a primeira carga não termina.
- Mostra o que está acontecendo: carga inicial em andamento, progresso dos históricos com a previsão de quando terminam (calculada pelo ritmo em que a fila cai, então acompanha uma mudança no limite do portal), perda de conexão com o servidor (mantendo os dados na tela), página que não existe.
- Layout em cartões no celular, foco e teclado tratados no painel de detalhe.

## Testes

- **Back-end (78):** controle de limite (inclusive o ajuste pelo tamanho e ritmo informados pelo portal), renovação antecipada do token, renovação de sessão (inclusive a renovação única e o cookie só nas chamadas de autenticação), cliente HTTP contra um portal falso (429, 500/502/503, manutenção em HTML, timeout), sincronização (carga inicial, incremental, entrega alterada no meio da leitura, releitura completa), vigia do acesso, repositório e API.
- **Tela (46):** componentes e páginas com a API simulada.
- O portal falso (`backend/test/portal-falso.ts`) imita as regras descobertas, para testar falhas sem gastar requisições do portal real.

## O que ficou de fora

- **Entregas apagadas no portal:** o coletor só vê o que o portal ainda lista; se uma entrega deixar de existir lá, ela continua na base. A releitura completa a cada hora poderia detectar isso (comparar a lista com a base), mas não foi implementado.
- **Testado só no Linux.** No Windows, o atalho roda pelo Git Bash; no PowerShell ou no CMD, os comandos equivalentes do Docker Compose (tabela de atalhos) fazem o mesmo.
- **Sem autenticação na tela e na API.** É uma aplicação local, pensada para rodar na máquina de quem a usa.
- **Sem métricas nem alertas:** só logs estruturados (pino).
- **Carga do zero lenta nos históricos** (cerca de 3h30 com o limite de 20 por minuto), por causa do limite do portal.

## O que eu faria com mais tempo

- Detectar entregas removidas do portal e marcá-las, em vez de apagá-las.
- Pular a busca do histórico das entregas já entregues e sem mudança, para encurtar a carga do zero.
- Um endpoint de saúde do coletor (última sincronização, fila de históricos, últimos erros) e alertas simples.
- Testes de ponta a ponta com o navegador.
- Passar também o login e a renovação da sessão pelo limitador (hoje têm timeout e nova tentativa próprios, mas não pegam ficha).
- Atualização por eventos na tela (SSE) em vez de consulta a cada 5 s.
