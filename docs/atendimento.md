# Atendimento: perguntas e mensagens pós-venda do Mercado Livre

Pergunta de comprador e mensagem pós-venda chegam como notificação. O toque abre o
ZXP Market **naquela** pergunta ou conversa, e a resposta escrita ali vai para o
Mercado Livre pela API oficial.

> **O app escreve no Mercado Livre.** Só quando uma pessoa aperta **Responder no
> Mercado Livre** (pergunta) ou **Enviar ao comprador** (mensagem). A resposta sai
> com o token OAuth da loja. Webhook, lista, detalhe e varredura só **leem**, e a
> leitura da conversa vai sempre com `mark_as_read=false`: abrir no app não marca
> nada como lido no ML. Os testes usam ML e Firestore falsos, e nenhum teste
> responde comprador real.

## O caminho

1. O ML chama `POST /api/ml/webhook` com o tópico `questions` (resource
   `/questions/{id}`) ou `messages` (resource = id hex da mensagem, `actions:
   ["created"]`). `validarNotificacao` (`lib/domain/webhook-ml.ts`) confere
   tópico, formato, vendedor e aplicação. Mensagem com ação `read` é contada como
   `messages_acao_ignorada` e descartada.
2. A notificação vira um item no inbox (`ml_webhook_inbox`, id `{tópico}:{id}`),
   com a mesma concessão, retentativa e varredura dos pedidos.
   `processarPorTopico` (`lib/ml/webhook-inbox.ts`) manda o item para
   `processarNotificacaoDePergunta` ou `processarNotificacaoDeMensagem`
   (`lib/ml/atendimento.ts`).
3. A pergunta (ou mensagem) é **relida no ML**, porque a notificação não prova
   nada. Só vira aviso a pergunta `UNANSWERED` num anúncio nosso, ou a mensagem do
   comprador numa conversa nossa. O ML também notifica a resposta (inclusive a
   nossa); ela é relida, aparece como respondida e é descartada.
4. O aviso é um **evento direcionado** a quem atende (`criarEventoEPublicar` com
   `audiencia`). Ele vai para `notification_feed/{email}/itens` de cada pessoa e
   não para a Central pública do time. A identidade é `question_new:{id}` ou
   `message_new:{id}`: retry do ML e varredura não repetem o aviso. No aparelho,
   a `tag` é por pergunta ou por conversa, então a mensagem nova de uma conversa
   substitui a anterior em vez de empilhar.
5. O link é `/?tab=atendimento&item={id}&tipo=pergunta|conversa`
   (`destinoDoAtendimento`). O Service Worker só aceita a raiz do app, por isso
   quem não usa o painel (Colaboradora e Partner) chega nesse endereço e é levado
   para `/atendimento?item=…&tipo=…` (`paginaDoAtendimento`).

## Quem atende

**Todos os papéis**: dono, Sócio, Partner e principalmente a Colaboradora (decisão
do dono em 08/12/2026). A capacidade é `atender_clientes`
(`lib/domain/capacidades.ts`). Para restringir no futuro, basta mudar essa função:
API, aba, aviso e entrega leem dela.

| Onde | O que exige |
|---|---|
| `GET/POST /api/atendimento/perguntas` e `/conversas` | `requireAccess(…, { capacidade: "atender_clientes" })` |
| Aba **Atendimento** (painel) e página `/atendimento` | `podeVer("atendimento")`, que é a mesma capacidade |
| Quem recebe o aviso | `quemAtende()`: o time inteiro, lido na hora |
| Entrega do push | `decidirDestinatario`: a Colaboradora recebe tarefa **e** atendimento, mas continua sem venda e sem margem |

Onde cada um responde:

- **Dono e Sócio:** aba **Atendimento** do painel (grupo Comercial).
- **Colaboradora:** botão **Atendimento** no `/tarefas` (e no `/etiquetas`).
- **Partner:** botão **Atendimento** na barra ao vivo.

O texto da pergunta aparece no push de todos. A única exceção é o texto que traga
valor em dinheiro: para quem não vê financeiro, ele cai no genérico "Nova pergunta
de comprador" (`notificacao-publico.ts`).

## Responder sem mandar duas vezes

- **Antes de enviar**, a pergunta ou conversa é relida. Pergunta respondida,
  apagada ou de outra loja, ou conversa bloqueada, não recebe nada.
- **A trava** fica em `atendimento_envios/{chave}`, numa transação **antes** do
  POST:
  - na pergunta, a chave é `pergunta_{id}`;
  - na mensagem, é `mensagem_{pack}_{idEnvio}`. O `idEnvio` é gerado pela tela a
    cada rascunho, então o mesmo toque repetido leva o mesmo id.
- **Estados da trava** (`decidirTrava`):
  - `enviada`: nunca reenvia;
  - `enviando` há menos de 90 s: espera;
  - `falhou`: deixa tentar de novo;
  - `enviando` vencida: a pergunta tenta de novo, porque o ML recusa a segunda
    resposta. A mensagem fica **incerta** e a tela pede para conferir a conversa
    antes.
- **O POST ao ML** tem uma tentativa só. Timeout devolve 504 e a trava **fica**,
  para ninguém reenviar às cegas.
- **Texto** (`validarTextoDaResposta`):
  - pergunta: até 2.000 caracteres;
  - mensagem: até `seller_max_message_length` da conversa (350 na doc);
  - CRLF vira LF e caracteres de controle saem. O ML recusa os dois com 403.
  - Na mensagem, `<` colado em letra é recusado na tela, em vez de ser trocado em
    silêncio.
- **Mensagem pós-venda:**
  - quando `conversation_status.path` traz `/conversations/{tipo}`, o POST vai
    para essa rota, com `to` = agente do ML (MLB: `3037675074`, desde
    02/02/2026);
  - nos outros casos, vai para `/messages/packs/{pack}/sellers/{seller}`, com `to`
    = quem falou com a loja.
  - A resposta 202 com `pending_review` aparece como "em revisão pelo ML".
- **Auditoria:** `auditLog` registra quem respondeu, o quê (pergunta ou conversa)
  e o HTTP, **sem o texto**.

## "Mensagens não respondidas"

É o filtro da tela de pós-venda do ML: conversas cuja **última** mensagem é do
comprador. "Não lida" é outra coisa, porque alguém pode ter lido no app do ML e
não respondido. A lista junta duas fontes:

- `atendimento_conversas/{pack}`: índice mínimo (ids e datas, nunca texto),
  atualizado pelo webhook e por cada leitura;
- `GET /messages/unread?role=seller&tag=post_sale`: a redundância que a doc
  recomenda, caso uma notificação tenha se perdido.

A tela lê perguntas e mensagens juntas ao abrir. Sem pergunta e com mensagem esperando,
ela já abre nas mensagens (`abaQueEspera`).

Cada conversa candidata é relida (até 25, de 4 em 4) e só fica a que de fato
termina no comprador. O índice é corrigido com o que o ML disse, então uma conversa
respondida no app do ML também some daqui.

## O que configurar no Mercado Livre (DevCenter), feito pelo dono

1. **Permissão funcional:** na aplicação do ZXP, ativar **Comunicação pré e
   pós-venda** com **leitura e escrita**. Sem ela, o ML responde 403
   `PA_UNAUTHORIZED_RESULT_FROM_POLICIES`, e o app mostra a mensagem dizendo
   isso.
2. **Notificações:** na mesma aplicação, com a URL de callback atual
   (`…/api/ml/webhook`), marcar os tópicos **Questions** (`questions`) e
   **Messages** (`messages`, subtópico `created`).
3. Se o passo 1 mudou permissões, **reconectar a conta ML** no app para o token
   novo valer.

O app não faz nada disso sozinho.

## Preferências e regras do banco

Os toggles novos são **Pergunta nova de comprador** (`question_new`) e **Mensagem
pós-venda nova** (`message_new`), ligados por padrão. As regras do Firestore
recusam chave de toggle desconhecida (`hasOnly`), e `firestore.rules` já as
conhece, mas só vale depois de publicar:

```bash
firebase deploy --only firestore:rules
```

Até lá, o "Salvar" das preferências continua funcionando: com esses toggles
ligados, as chaves nem vão para o documento (`preferenciasParaGravar`). Desligar
um deles exige a regra publicada. Se ela ainda não estiver, a tela diz isso.

## Coleções

| Coleção (por empresa) | O que guarda |
|---|---|
| `atendimento_envios/{chave}` | trava de cada envio: estado, instante, quem, HTTP. Nunca o texto |
| `atendimento_conversas/{pack}` | `aguardando`, id e data da última mensagem. Nunca o texto |

## Testes

- `lib/domain/atendimento.test.ts`: leitura dos formatos do ML, "não
  respondidas", destinatário e rota, texto, trava e erros.
- `lib/ml/atendimento.test.ts`: com ML e Firestore falsos, verifica que:
  - sai uma resposta por toque e o segundo toque não reenvia;
  - o timeout mantém a trava;
  - conversa bloqueada não envia;
  - nunca se marca como lido;
  - o aviso vai para todo o time com a chave certa;
  - a lista corrige o índice.
- `app/api/atendimento/route.test.ts`: capacidade exigida, entrada validada e erro
  traduzido.
- Também cobrem o atendimento: `webhook-ml.test.ts`,
  `destino-notificacao.test.ts`, `decisao-destinatario.test.ts`,
  `capacidades.test.ts`, `notification-preferences.test.ts` e
  `lib/ml/webhook-inbox.test.ts`.

## Roteiro no celular, sem responder comprador real

1. Fazer os 3 passos do DevCenter e publicar as regras.
2. **Pergunta de verdade, sua:** de outra conta do ML (pessoal), pergunte num
   anúncio da loja. Em segundos deve chegar o push **Nova pergunta de comprador**,
   com o produto e o texto. Tocar abre o Atendimento já nessa pergunta. Responder
   ali: a resposta aparece no anúncio, e a pergunta sai da lista.
3. **Tocar de novo** em **Responder** depois de enviado: deve dizer que já foi
   enviada. Nada sai duas vezes.
4. **Colaboradora:** no celular dela, o mesmo push chega. O toque abre
   `/atendimento` na pergunta, e o botão **Atendimento** aparece no `/tarefas`.
5. **Mensagens:** só com uma compra sua (de outra conta) dá para testar sem
   comprador real. Sem isso, abra **Mensagens não respondidas** e confira se a
   lista bate com a tela do ML filtrada em "não respondidas", **sem enviar**.
   Abrir uma conversa no app **não** deve marcá-la como lida no ML.
6. **Preferências:** com as regras publicadas, desligar **Pergunta nova de
   comprador** e confirmar que a próxima pergunta não gera push. Ela continua
   aparecendo na aba.
