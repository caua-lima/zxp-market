# Criar anúncio: da foto ao anúncio pausado no Mercado Livre

A aba **Criar anúncio** monta um anúncio em três telas (Produto, Imagens, Publicar) e o
coloca **pausado** no Mercado Livre. No fim da mesma
tela, o dono confere e conserta as descrições que já estão no ar.

> **O app só escreve no Mercado Livre com o clique do dono:** **Publicar pausado**
> (cria o anúncio, com estoque 0), **Aplicar** e **Voltar ao texto de antes** (a
> descrição de um anúncio que já existe), **Aplicar no anúncio** e **Voltar ao que
> era** (um anúncio refeito). O resto só lê. Nenhum teste publica nem troca nada de verdade.

## Quem faz o quê

| | Dono | Sócio | Colaborador |
|---|---|---|---|
| Montar (produto, ficha, textos, imagens) | sim | sim | sim |
| Ver e definir preço | sim | sim | não |
| Ligar o ChatGPT automático e o limite do mês | sim | não | não |
| Publicar, e corrigir o que está no ar | sim | não | não |

O papel "Partner" (só as vendas ao vivo) não entra na aba. As capacidades são
`criar_anuncio` e `publicar_anuncio` (`lib/domain/capacidades.ts`). O servidor tira o
preço da resposta de quem não vê o financeiro (`semPreco`). Quando a equipe marca como
pronto, o dono recebe um aviso (`lib/anuncio-novo/avisar-pronto.ts`).

A equipe usa a página `/anuncios`; o painel usa `/?tab=criar-anuncio&item={id}`. As
duas mostram o mesmo componente (`components/tabs/CriarAnuncioTab.tsx`).

## O jeito fácil e o completo

Desde 01/01/2027 todo anúncio novo abre no **jeito fácil** (`components/anuncio/Facil.tsx`).
Os seis passos de antes (Produto, Ficha, Textos, Imagens, Preço, Publicar) continuam em
**Todos os detalhes**. Refazer um anúncio e Duplicar usam direto o completo.

1. **Produto.** A pessoa põe a foto e toca em **Fazer o anúncio**. O Dash faz em sequência:
   lê a foto, vê os parecidos, pesquisa na internet e escreve (`fazerTudo`, em `oficina.ts`).
   Parecidos e pesquisa podem falhar sem parar o resto. Depois vem a **conferência única**:
   "Está tudo certo" confirma o que está na tela. A IA escreve contando com as sugestões, e
   `escritoCom` guarda com que dados; se a pessoa corrigiu um, o texto é refeito. Texto
   mexido à mão não é refeito. A conferência vem **antes** das imagens porque as medidas vão
   escritas na foto 5.
2. **Imagens.** Um pedido só (`pedido-unico.ts`) faz as oito no ChatGPT, que no fim entrega um
   **.zip** com elas numeradas. O Dash abre o .zip no navegador (ou recebe as imagens soltas). Se ele
   refez alguma e vieram duas versões, fica a melhor. Com o programa do plano ligado, a IA olha uma folha numerada, diz o
   lugar de cada uma e compara o produto com a foto real. Sem ele, vale o número no nome e, sem
   número, a ordem em que foram baixadas (`ordem-das-imagens.ts`). Dá pra trocar de lugar e refazer uma só.
3. **Publicar.** O preço vem com **50% de margem**, porque a promoção é ligada depois
   (`MARGEM_DO_PRECO_CHEIO`), e a tela diz até que desconto ainda sobram 15%. Ele é
   recalculado se o canal, o custo ou o pacote mudar. Preço escolhido à mão não é trocado.

O link do anúncio parecido é uma pista: o Mercado Livre não deixa ler o anúncio de outro
vendedor pela API. O Dash usa o nome que está no endereço e pede à pesquisa pra abrir a página.

## As regras que não podem cair

1. **Dado só vira fato quando uma pessoa confirma.** A IA olha a foto e sugere. O que
   ninguém confirmou não entra na descrição, na ficha nem na imagem (`dados.ts`).
2. **Conta e regra são código, não IA.** O campo Modelo, a ordem da descrição, o preço
   e os limites de letras são calculados aqui. A IA só escreve frases e sugere palavras.
3. **Preço, custo e margem nunca vão pra OpenAI.** Um teste cobra isso dos pedidos.
4. **O produto da imagem é o da foto.** Toda imagem sai da foto principal, e depois é
   comparada com ela. A comparação avisa; quem decide é a pessoa, que marca "Olhei as
   imagens uma por uma" antes de publicar.
5. **Margem mínima de 10%**, sem cupom na conta (`preco.ts`).
6. **Promessa de saúde nunca passa calada.** O Dash procura no título, no campo
   Modelo, na descrição e no que vai escrito na imagem (`saude.ts`). Num anúncio novo
   ele avisa e a pessoa decide. Num que já está no ar, dizer que previne ou trata
   doença conta como erro e já sai do texto corrigido; efeito no corpo vira pergunta,
   frase por frase.
7. **A categoria é conferida por alguém.** A primeira que o ML sugere não serve
   sozinha (pra "varal de janela" ele responde cortina). A IA olha a foto e escolhe
   entre as sugeridas, e a Ficha pergunta se é essa até alguém confirmar ou trocar.

## As oito imagens e o campo Modelo

| | O que mostra | Escrito nela |
|---|---|---|
| 1. Capa | Só o produto, em fundo branco | nada: o ML pode pausar |
| 2. Contexto de uso | O produto em uso e, em círculos embaixo, outros usos | título e 2 ou 3 usos |
| 3. Quebra de objeção | A resposta à principal dúvida | título e frase |
| 4. Benefícios | Três motivos, com ícone | os três |
| 5. Especificações | O produto em uso, com as medidas em cima | só o confirmado na ficha |
| 6. Passo a passo | Como usar | 3 ou 4 passos |
| 7. Detalhes | Closes do acabamento | 2 a 4 legendas |
| 8. Mais dúvidas | As duas ou três dúvidas seguintes | uma resposta pra cada |

A lista **O que trava a compra** aparece antes das imagens e pode ser mudada: a primeira
manda na 3, as seguintes na 8 (`objecoes.ts`). O campo Modelo mira em 200 letras, sem
repetir o título; se a categoria aceita menos, vale o limite dela. Faltar imagem ou letra
**só avisa**, nunca trava.

A mesma conferência (`conferencia.ts`) roda na tela e de novo no servidor, antes de
marcar como pronto e antes de publicar.

## A ficha que se preenche sozinha

Quem cadastra não sabe de cabeça a espessura nem se o saco tem válvula. Ao escolher a
categoria, o Dash lê o nome do produto, vê o que produtos parecidos dizem no Mercado
Livre e deixa as respostas prontas (`ficha-de-parecidos.ts`). Elas esperam confirmação
como qualquer outra, dizem de onde vieram, e um botão confirma todas de uma vez.

- O nome vem antes: "Erva Mate Tereré Menta 500g" já diz o tipo, o sabor e o peso. A
  lista de opções da categoria é curta, então as respostas dos parecidos ensinam que
  palavra procurar nele. "Varal 5 Varetas" responde a quantidade de varetas.
- Vale o que pelo menos dois produtos parecidos dizem igual, desde que sejam a maioria
  e o dobro de qualquer outra resposta. Com o mesmo código de barras, um basta.
- De outro tamanho, ou de um kit, só vem o que não muda com a medida. E "Inclui cabo:
  Sim" não vem de ninguém, porque promete o que pode não estar na caixa.
- Medida que veio de um parecido leva "aprox." na descrição e na imagem. Na ficha do ML
  vai só o número. Quem mediu digita por cima, e aí sai sem (`valorNoTexto`).
- São no máximo quatro leituras no ML por produto, e a resposta fica um dia no
  navegador. Só procura de novo se mudar o nome, a categoria ou o código de barras.

Não precisa da chave da OpenAI.

### O que sobrou em branco, a internet responde

Depois do nome e dos parecidos, a IA pesquisa na internet o que ninguém respondeu
(`pesquisa-da-ficha.ts`). Cada resposta chega com o link da página e espera o sim, como
as outras.

- **Pelo plano do ChatGPT, começa sozinha** ao abrir a Ficha, uma vez por produto. Mudou o
  nome ou a categoria, pesquisa de novo. **Pela chave, que é cobrada, espera o clique.** Sem
  nenhum dos dois, copia e cola.
- São no máximo 15 perguntas: o obrigatório, as medidas e depois o resto. O que a categoria
  não pergunta e o comprador quer saber (peso, material, espessura) entra conforme o
  produto. Alimento não ganha pergunta de altura.
- Valor sem página não entra, nem o de página que a IA não abriu. O que o campo do
  Mercado Livre não aceita também fica de fora.
- "Mesmo produto" é só da mesma marca. O resto é parecido, e a medida leva "aprox.".
- A resposta volta com o **nome** do campo, e não com o número da linha: quem copia e cola
  pode responder um campo no meio, e o número passaria a ser de outro.
- O que não estava em página nenhuma aparece com o nome, pra medir no produto.

### O que nunca vem de outro produto

Vale pra ficha nova, pra correção do que já está no ar e pra pesquisa na internet
(`nao-se-copia.ts`). O campo fica em branco até alguém olhar o produto:

- **É só dele, ou de quem vende:** marca, registro, garantia, validade, código.
- **Muda de um pra outro:** cor, sabor, modelo, compatibilidade, quantos vêm no pacote.
- **Está na embalagem:** glúten, lactose, orgânico, ingredientes, idade, benefícios,
  consumo. Quinze ervas "sem glúten" não dizem nada da décima sexta, e quem é celíaco
  acredita no que está escrito.
- **Errado, machuca:** voltagem, peso máximo, calor, micro-ondas.

O nome do próprio produto pode responder: "Furadeira 220V" diz a voltagem. Marca e
registro, nem ele.

## Os três caminhos da IA

O pedido, a leitura da resposta e a ordem dos passos são os mesmos nos três
(`pedidos.ts`, `ia.ts`, `tarefas.ts`).

| | Textos e pesquisa | Imagens | Custo |
|---|---|---|---|
| Plano do ChatGPT | um clique | não | o limite do Plus |
| Chave da OpenAI | um clique | um clique | cobrada à parte |
| Copiar e colar | copia e cola | copia e cola | o limite do Plus |

- **Plano do ChatGPT:** um programa no computador da pessoa entra com a conta dela
  ([Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source))
  e pergunta pro ChatGPT. O navegador fala direto com ele, em `127.0.0.1:47823`: o
  servidor do Dash nunca vê o login. Como o resultado chega na aba, fechar no meio perde
  o que estava saindo, e o navegador avisa antes. A OpenAI não deixa gerar imagem por
  aqui. O programa está em [`programa-chatgpt`](../programa-chatgpt/LEIA-ME.md).
- **Chave da OpenAI:** é cobrada à parte do ChatGPT Plus. O dono cola a chave na tela;
  ela é testada, guardada cifrada em `ia_config/openai` e nunca volta pra tela. O Dash
  soma o que gastou no mês e para no limite escolhido. `OPENAI_API_KEY` na Vercel
  também serve.
- **Copiar e colar:** o botão copia o pedido pronto, a pessoa cola no ChatGPT com a foto
  e traz a resposta (ou a imagem) de volta. Não usa login nem chave.

Com os dois automáticos ligados, textos e pesquisa saem pelo plano e a chave fica só pras
imagens. Se o plano falhar ou bater no limite, o Dash avisa e **não** passa pra chave
sozinho. Com o programa fechado, sai pela chave, e a tela diz que é cobrado.

| Tarefa | Modelo | Onde |
|---|---|---|
| Escolher a categoria, ler as fotos, escrever, conferir a imagem | `gpt-6.2-sol`, resposta em formato fixo | `POST /v1/responses` |
| Gerar e ajustar imagem (1200 × 1536) | `gpt-image-2.6-sunburst` | `POST /v1/images/edits` |

Os textos e a pesquisa usam o mesmo modelo pelo plano e pela chave. Todas as chamadas vão
com `store: false`. Os modelos e os preços ficam em
`lib/domain/anuncio/custo-ia.ts`: mudou na OpenAI, é lá que se troca.

Cada imagem é uma chamada própria, porque leva até dois minutos e a função da Vercel
morre em 300 s. Pela chave, o resultado é gravado pelo servidor: fechar a página não perde
nada.
No máximo quatro saem ao mesmo tempo (`fila.ts`).

## Publicar

A rota confere tudo de novo, e `lib/ml/publicar-anuncio.ts` segue nesta ordem:

1. Tranca o rascunho, pra dois cliques não criarem dois anúncios.
2. Sobe as imagens.
3. Pergunta ao ML se ele aceita (`POST /items/validate`, que não publica nada).
4. Cria o anúncio com `available_quantity: 0`, que nasce pausado.
5. Manda a descrição, confere se o campo Modelo não foi cortado e liga o anúncio ao
   produto do Estoque, pra venda já entrar com custo. O que falhar aqui vira aviso na
   tela: o anúncio já existe.

O botão "Perguntar ao Mercado Livre se está tudo certo" faz só o passo 3, e pede pro ML
olhar a capa.

Se a resposta da criação não chegar, o Dash **não tenta de novo sozinho**: marca a
dúvida e pede pra pessoa olhar no ML antes. Repetir poderia criar um segundo anúncio.

**Full e Agências são dois anúncios**, com SKU e título diferentes. A loja usa User
Products: o ML recebe `family_name`, monta o título final e junta no mesmo produto (e
no mesmo estoque) quem tiver nome e atributos iguais. Já outra cor ou sabor é o
contrário: o título fica igual, pra aparecer na mesma página.

## Refazer um anúncio que está no ar

Refaz o **mesmo** anúncio: vendas, avaliações, preço e estoque ficam. A equipe prepara,
o dono aplica.

1. **Trazer** (`trazerDoML`, em `lib/ml/refazer.ts`) lê o item, a descrição e as fotos e
   abre um rascunho com `refaz`. Só leitura. Recusa anúncio de catálogo, com variações
   por dentro, encerrado ou de outra loja. A ficha entra "a confirmar", origem `anuncio`.
2. **Avaliar as fotos** (tarefa `avaliar_fotos`): de quatro em quatro, que é o limite do
   programa do ChatGPT. Cada foto ganha uma posição e uma nota. Espaço em branco
   publicado ("Altura: __ cm") e foto pequena reprovam por código, diga a IA o que disser.
   A foto boa ocupa o lugar dela como versão `no_ar`, que não é gravada: sai da avaliação.
3. **Comparar** (`compararRefaz`): a tela mostra e o servidor aplica a mesma conta. Se o
   anúncio ficaria com menos fotos que hoje, as fotos vêm desmarcadas.
4. **Aplicar** (`aplicarNoML`): por parte (fotos, descrição, ficha, título).
   - `original` é a cópia de antes e não muda depois de aplicado. `noAr` é o último
     estado conhecido: se o anúncio está diferente dele, a parte não vai ("Ler o anúncio
     de novo").
   - Todas as imagens sobem antes de trocar. Foto que fica usa o código que já tem.
   - Marca, código de barras, SKU, pacote, preço, estoque e situação nunca vão no pedido.
   - Sem resposta do Mercado Livre, relê o anúncio antes de dizer que falhou.
   - Título: só sem venda.
5. **Voltar ao que era** (`voltarNoML`) devolve só o que foi aplicado. Se o Mercado Livre
   já apagou as fotos antigas, sobem as que o Dash guardou. Descrição que não existia não
   dá pra apagar.

A rota é `app/api/anuncios/refazer`. Testes em `lib/ml/refazer.test.ts`, com um Mercado
Livre de mentira.

## Descrições que já estão no ar

**Conferir agora** lê os anúncios em lote (20 por chamada) e uma descrição por
anúncio. Fica guardado só o resultado (`anuncios_no_ar`), sem o texto: abrir a tela
não lê o Mercado Livre.

Abrir um anúncio lê a descrição na hora e já mostra a corrigida (`corrigirDescricao`):
tira `**`, `##`, emoji e contato, arruma as listas, tira promessa contra doença e
completa o que ficou como `[CONFIRMAR]`. Anúncio de catálogo sem texto próprio começa
pelo texto do catálogo do ML.

### Os dados que faltavam

Ninguém sabe de cabeça a espessura do plástico, então o Dash procura e já preenche. Cada
campo diz de onde veio, com o link. A ordem é da fonte mais certa pra menos certa:

1. A ficha do próprio anúncio e a dos outros anúncios do mesmo produto na loja.
2. O produto do catálogo do ML, pela ligação do anúncio ou pelo código de barras.
3. Produtos parecidos de outras lojas: o que a maioria diz. Tem que ser do mesmo
   tamanho, menos pra material e espessura, que não mudam com ele.
4. A internet. Com o plano ou a chave ligados, a IA pesquisa sozinha. Sem eles, a pessoa
   copia o pedido pro ChatGPT e cola a resposta. Valor sem página não entra.
5. Só pro peso: o do pacote cadastrado, escrito como "com a embalagem".

Marca, cor, voltagem, glúten e o resto da lista de cima só vêm dos itens 1 e 2.

Os itens 3, 4 e 5 entram como **aproximado**: no texto levam "aprox." e o botão de aplicar
conta quantos são. O que ninguém achou sai da descrição, com a linha inteira. O que foi
achado fica guardado pelo texto. Mudou o jeito de procurar? Suba `REGRA_DA_BUSCA`, e tudo
é procurado de novo ao abrir.

**Aplicar** relê a descrição antes de trocar. Se alguém mudou o texto no meio, não
troca. O texto de antes fica guardado pra voltar, e uma troca recusada não mexe nele.

## Onde fica guardado

Tudo fechado nas regras do Firestore: só o servidor lê e grava.

| Coleção | O que tem |
|---|---|
| `anuncios_novos` | O rascunho, só texto. Cada gravação troca só o pedaço que mudou |
| `anuncios_novos_imagens` | Fotos e imagens, em pedaços de até 900 KB |
| `anuncios_no_ar` | O resultado da última conferência, os dados achados e os textos trocados |
| `ia_config` | A chave cifrada, o limite e o gasto de cada mês |

## Onde mexer

| Pra mudar | Arquivo |
|---|---|
| O que cada imagem mostra, o estilo e as travas do pedido | `lib/domain/anuncio/imagens.ts` |
| As seções da descrição e a correção automática | `lib/domain/anuncio/descricao.ts` |
| Onde procurar um dado que falta e o que é o mesmo dado com outro nome | `achar-dados.ts` e `lib/ml/dados-que-faltam.ts` |
| O que pode vir da ficha de produtos parecidos num anúncio novo | `lib/domain/anuncio/ficha-de-parecidos.ts` |
| O que nunca é copiado de outro produto | `lib/domain/anuncio/nao-se-copia.ts` |
| O pedido da pesquisa na internet e o que ela pode trazer | `lib/domain/anuncio/pesquisa-web.ts` |
| O que a ficha nova pergunta pra internet | `lib/domain/anuncio/pesquisa-da-ficha.ts` |
| Regras do título e do campo Modelo | `titulo.ts` e `modelo.ts` |
| A ordem dos passos da IA, igual nos dois automáticos | `lib/domain/anuncio/tarefas.ts` |
| A conversa do Dash com o programa do ChatGPT | `components/anuncio/programa.ts` e `plano.ts` |
| O programa do ChatGPT | `programa-chatgpt/` |
| O que é promessa de saúde | `lib/domain/anuncio/saude.ts` |
| O que impede de publicar e o que só avisa | `lib/domain/anuncio/conferencia.ts` |
| O que vai pro ML e a tradução dos erros dele | `lib/domain/anuncio/publicacao.ts` |
| As respostas do botão de ajuda | `lib/domain/ajuda.ts` |
