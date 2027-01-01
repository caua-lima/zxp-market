/**
 * Chat de dúvidas do sistema — "como eu faço X?".
 *
 * ─── POR QUE É SEPARADO DO CONSULTOR DE ADS ─────────────────────────────
 *
 * São duas perguntas de naturezas diferentes, e misturá-las pioraria as duas:
 *
 *   · Consultor de Ads (ads-consultor.ts) responde sobre os SEUS NÚMEROS —
 *     "o que faço com este anúncio?". Depende de dado ao vivo e muda todo dia.
 *   · Este aqui responde sobre o SISTEMA — "onde altero o custo de entrada?".
 *     Não depende de dado nenhum, e a resposta é a mesma sempre.
 *
 * Um chat só teria que decidir a cada pergunta em qual dos dois mundos está,
 * e erraria justamente nas perguntas ambíguas ("como vejo o ROAS?"). Dois
 * chats, cada um no seu lugar, nunca têm essa dúvida.
 *
 * ─── POR QUE SEM IA, DE NOVO ────────────────────────────────────────────
 *
 * Aqui o motivo é ainda mais direto que no de Ads: as respostas são sobre
 * como ESTE app funciona. Um modelo de linguagem não conhece as telas daqui
 * e inventaria caminhos que não existem — "vá em Configurações › Estoque",
 * numa tela que não tem isso. Uma base escrita à mão está sempre certa, é
 * instantânea e não custa nada.
 *
 * Manter isto atualizado é trabalho de quem muda a tela — e é o preço certo a
 * pagar por uma resposta que nunca manda o usuário pro lugar errado.
 */

import { melhores, normalizar as normalizarTexto } from "./busca-texto";

/** Reexporta pra quem já importava daqui — a implementação mora no motor. */
export const normalizar = normalizarTexto;

export type Topico = {
  id: string;
  /** Pergunta como o usuário faria. Vira botão de sugestão. */
  pergunta: string;
  /** Resposta em passos ou parágrafo curto. */
  resposta: string;
  /** Palavras que levam a este tópico. Sem acento, minúsculas. */
  termos: string[];
  /** Aba onde isso acontece — pra sugerir o que é relevante em cada tela. */
  aba?: string;
  /**
   * Ids de tópicos que costumam vir na sequência.
   *
   * Quem pergunta "como informo o custo da coleta" quase sempre pergunta
   * depois "por que meu resultado está otimista" — são a mesma dúvida em dois
   * momentos. Oferecer o próximo passo evita a segunda pergunta.
   */
  relacionados?: string[];
};

export const TOPICOS: Topico[] = [
  {
    id: "editar-entrada",
    relacionados: ["lancar-compra", "margem-nao-bate"],
    pergunta: "Como altero o custo de uma entrada que lancei errado?",
    aba: "estoque",
    termos: ["alterar", "editar", "corrigir", "entrada", "custo", "compra", "errado", "errei", "movimentacao"],
    resposta:
      "Na aba Estoque, clique no produto pra abrir o painel lateral. Em MOVIMENTAÇÕES, cada linha tem o botão "
      + "Editar — dá pra corrigir data, quantidade, custo unitário e observação.\n\n"
      + "Corrigir o custo recalcula o custo médio do produto inteiro sozinho, e com ele a margem dos pedidos. "
      + "Prefira Editar a excluir e relançar: editar mantém o registro de quem lançou e quando.",
  },
  {
    id: "lancar-compra",
    relacionados: ["editar-entrada", "vincular-sku"],
    pergunta: "Como lanço uma compra nova?",
    aba: "estoque",
    termos: ["lancar", "nova", "compra", "entrada", "comprei", "adicionar", "cadastrar"],
    resposta:
      "Aba Estoque › abra o produto › botão ＋ Entrada. Informe quantidade e custo unitário.\n\n"
      + "A entrada é misturada ao que você já tem pra formar o custo médio — por isso o custo de cada compra "
      + "importa mesmo depois, e não só na hora.",
  },
  {
    id: "custo-coleta-full",
    relacionados: ["dre", "envio-full"],
    pergunta: "Onde informo o custo da coleta do Full?",
    aba: "full",
    termos: ["coleta", "full", "custo", "remessa", "frete", "envio", "taxa"],
    resposta:
      "Aba Full › painel “Custos de coleta do Full”. Lista todas as coletas; preencha quantas quiser e salve de uma vez.\n\n"
      + "O valor sai do Seller Center em Envios › detalhe do envio › Tarifas › Custo da coleta Full (o marcado como "
      + "estimado serve). O ML não devolve isso pela API, por isso é digitado.\n\n"
      + "Coleta sem custo fica de fora da DRE em vez de contar como R$ 0,00 — contar zero inflaria seu lucro.",
  },
  {
    id: "estoque-minimo",
    relacionados: ["envio-full", "notificacoes"],
    pergunta: "Quando recebo aviso pra agendar coleta?",
    aba: "estoque",
    termos: ["aviso", "alerta", "notificacao", "minimo", "25", "agendar", "coleta", "repor", "acabando"],
    resposta:
      "Quando o estoque NO FULL de um anúncio chega a 25 unidades, chega um push no celular.\n\n"
      + "O que está em casa não conta pro limite — é justamente ele que permite agendar a coleta. Se tiver "
      + "estoque em casa, o aviso manda agendar; se não tiver, avisa que precisa comprar antes.\n\n"
      + "O aviso vem uma vez por travessia: não repete enquanto continua baixo, e volta a valer depois que a coleta chega.",
  },
  {
    id: "margem-nao-bate",
    relacionados: ["vincular-sku", "editar-entrada", "custo-coleta-full"],
    pergunta: "Por que minha margem parece errada?",
    aba: "dashboard",
    termos: ["margem", "errada", "lucro", "nao bate", "diferente", "cmv", "custo medio"],
    resposta:
      "As causas mais comuns, em ordem:\n\n"
      + "1. Produto sem custo cadastrado — o CMV entra zerado e a margem infla. O Dashboard avisa quantos "
      + "pedidos estão sem produto vinculado.\n"
      + "2. Custo de entrada digitado errado — corrija em Estoque › produto › Movimentações › Editar.\n"
      + "3. Coleta do Full sem custo informado — o Resultado líquido fica otimista.",
  },
  {
    id: "faturamento-nao-bate",
    relacionados: ["devolucao"],
    pergunta: "Por que o faturamento não bate com o do Mercado Livre?",
    aba: "dashboard",
    termos: ["faturamento", "nao bate", "diferente", "mercado livre", "seller center", "conferencia", "vendas brutas"],
    resposta:
      "O card certo pra comparar é “Faturamento do ML”, não o “Faturamento bruto”.\n\n"
      + "O bruto inclui cancelados de propósito (pra o cancelamento virar linha própria). O “Faturamento do ML” "
      + "soma de volta os pedidos que o ML cancelou só pra recriar na separação de envio — é assim que o painel "
      + "deles conta.\n\n"
      + "O painel “Conferência com o Mercado Livre”, no Dashboard, mostra as quatro métricas lado a lado.",
  },
  {
    id: "meta-diaria",
    relacionados: ["metas-configurar"],
    pergunta: "Como a meta diária é calculada?",
    aba: "metas",
    termos: ["meta", "diaria", "dia", "calculo", "hoje", "quanto", "degrau", "meta 2", "meta 3"],
    resposta:
      "Cada meta do mês (1, 2 e 3) vira um alvo pra hoje: o que falta dela dividido pelos dias que restam no mês (hoje incluso).\n\n"
      + "No Dashboard e no Ao vivo a meta de hoje anda em degraus: bateu o alvo da Meta 1 de hoje, ela já mostra quanto "
      + "falta pra Meta 2, e depois pra Meta 3. A barra conta tudo o que foi vendido no dia, e a meta batida fica com o ✓. "
      + "Se um dia fica abaixo, o que sobrou se redistribui e os alvos dos dias seguintes sobem sozinhos.\n\n"
      + "Usa o acumulado até ontem: senão o alvo cairia conforme as vendas de hoje entrassem.",
  },
  {
    id: "vincular-sku",
    relacionados: ["margem-nao-bate", "lancar-compra"],
    pergunta: "O que é “pedido sem produto vinculado”?",
    aba: "estoque",
    termos: ["vincular", "vinculado", "sku", "mlb", "sem produto", "nao vinculado"],
    resposta:
      "É um pedido cujo anúncio (MLB) não está ligado a nenhum produto do seu Estoque. Sem essa ligação não há "
      + "custo pra descontar, então esse pedido não entra no cálculo de lucro — e a margem geral fica otimista.\n\n"
      + "Resolve cadastrando o MLB ou o SKU no produto correspondente, na aba Estoque.",
  },
  {
    id: "ads-consultor",
    relacionados: ["margem-nao-bate"],
    pergunta: "Como sei o que fazer com um anúncio de Ads?",
    aba: "ads",
    termos: ["ads", "anuncio", "consultor", "roas", "desligar", "escalar", "campanha"],
    resposta:
      "Na aba Ads existe o Consultor: pergunte em português (“o que fazer com o Menta Stronger?”) e ele responde "
      + "com os números daquele anúncio e o que fazer.\n\n"
      + "Ele cruza margem com dependência do Ads: um anúncio no vermelho com 8% das vendas vindas de Ads pede "
      + "desligar; o mesmo vermelho com 75% pede corrigir preço antes, porque cortar pode levar junto boa parte do faturamento. "
      + "Atenção: essa porcentagem é de vendas ATRIBUÍDAS ao anúncio, e é o teto do que se perde — parte desses compradores acharia o produto de qualquer jeito.",
  },
  {
    id: "notificacoes",
    relacionados: ["instalar-celular", "estoque-minimo"],
    pergunta: "Como ativo as notificações no celular?",
    // "não chega" é como a pessoa relata o problema — vale mais que a palavra
    // solta "notificação", que também aparece no tópico de estoque mínimo.
    termos: [
      "nao chega", "nao chegam", "nao recebo", "notificacao", "push",
      "celular", "avisar", "ativar", "permissao",
    ],
    resposta:
      "No topo do app tem o sino e o botão de ativar notificações. Aceite a permissão que o navegador pedir.\n\n"
      + "No iPhone só funciona se o app estiver instalado na tela de início (Compartilhar › Adicionar à Tela de Início) — "
      + "é limitação do iOS, que não manda push pra site aberto no Safari.\n\n"
      + "Pra escolher quais avisos receber, abra os três pontos ao lado do sino › Configurações. No mesmo menu dá pra mandar "
      + "um aviso de teste e ver o que está faltando em Diagnosticar notificações.",
  },
  {
    id: "aviso-de-boleto",
    pergunta: "Quando chega o aviso de boleto?",
    aba: "financeiro",
    relacionados: ["notificacoes"],
    termos: ["boleto", "vencimento", "vence", "vencer", "conta a pagar", "contas a pagar", "lembrete", "esqueci de pagar", "parcela", "fornecedor"],
    resposta:
      "Duas vezes, a partir das 7h: 3 dias antes do vencimento e no dia. O aviso diz o nome da conta, o valor e a data, e tocar nele abre o Financeiro.\n\n"
      + "Vale pra toda conta em aberto em Financeiro › Contas a pagar, inclusive as que se repetem todo mês. Ao lado de cada uma aparece o dia do próximo aviso. "
      + "Conta que não está lançada lá não avisa: é o que o Dash não tem como saber.\n\n"
      + "Lançou faltando menos de 3 dias? O aviso sai no mesmo dia. Marcou como paga? Para de avisar.\n\n"
      + "Ele fica sempre ligado e chega mesmo no horário silencioso. Só o dono recebe. No celular, as notificações precisam estar ativadas naquele aparelho.",
  },
  {
    id: "conectar-ml",
    pergunta: "Como conecto minha conta do Mercado Livre?",
    aba: "dashboard",
    termos: ["conectar", "conexao", "vincular conta", "autorizar", "mercado livre", "login ml", "desconectou"],
    resposta:
      "No topo do app tem o botão de conexão com o Mercado Livre. Ele leva pro site do ML, você autoriza, e volta pronto.\n\n"
      + "Só o dono da operação pode conectar — a conta do ML é da loja inteira, e trocá-la muda a origem dos números de todo mundo do time.\n\n"
      + "Se aparecer que desconectou, é quase sempre o token expirado: reconecte pelo mesmo botão. Os dados já sincronizados não se perdem.",
    relacionados: ["dados-desatualizados"],
  },
  {
    id: "dados-desatualizados",
    pergunta: "Os números estão desatualizados. Como forço a atualização?",
    aba: "dashboard",
    termos: ["atualizar", "desatualizado", "sincronizar", "sync", "antigo", "nao atualiza", "forcar"],
    resposta:
      "O botão “Atualizar ML” no topo do Dashboard busca tudo de novo, ignorando o cache.\n\n"
      + "O app guarda a resposta por alguns minutos pra não estourar o limite de chamadas do Mercado Livre — por isso um número pode demorar a mudar. O botão pula esse cache.\n\n"
      + "Vendas novas entram sozinhas pelo webhook, em segundos. Frete e repasse só fecham depois que o ML processa o envio, então esses demoram mais.",
    relacionados: ["conectar-ml"],
  },
  {
    id: "envio-full",
    pergunta: "Como registro um envio pro Full?",
    aba: "full",
    termos: ["envio", "enviar", "remessa", "mandar", "full", "coleta", "baixa", "automatica"],
    resposta:
      "Você cria e agenda o envio no Seller Center normalmente; a extensão do Chrome lê a Gestão de envios Full e o app faz o resto sozinho. "
      + "Ele reserva as unidades do envio, desce o anúncio de agência quando o prazo de editar passa e, quando o ML finaliza o envio "
      + "(ou recebe tudo), dá a baixa: tira do estoque em casa o que foi enviado e passa pro Full. Chega um aviso no celular.\n\n"
      + "Se faltar estoque em casa pra cobrir o envio, a baixa para e avisa: lance a compra que falta e ela sai sozinha na próxima leitura. "
      + "O botão de baixa da aba Full continua valendo pro envio que o ML ainda está recebendo.",
    relacionados: ["custo-coleta-full", "estoque-minimo"],
  },
  {
    id: "dre",
    pergunta: "O que a aba DRE mostra?",
    aba: "dre",
    termos: ["dre", "resultado", "demonstrativo", "lucro do mes", "custos operacionais", "contabil"],
    resposta:
      "A DRE é o resultado do período com TUDO descontado: custo do produto, frete, taxas do ML, imposto, publicidade e os custos operacionais que você cadastrou em Custos.\n\n"
      + "É a visão que responde “sobrou quanto no fim do mês”, diferente do Dashboard, que responde “como estão as vendas”.\n\n"
      + "Se o Resultado líquido parecer otimista, quase sempre falta informar o custo de alguma coleta do Full.",
    relacionados: ["custo-coleta-full", "custos-operacionais"],
  },
  {
    id: "custos-operacionais",
    pergunta: "Como cadastro custos fixos, tipo contabilidade?",
    aba: "custos",
    termos: ["custo fixo", "operacional", "mensal", "contabilidade", "despesa", "cadastrar custo", "recorrente"],
    resposta:
      "Aba Custos › adicione o custo com nome, valor e frequência (diário, mensal, anual ou avulso).\n\n"
      + "“Onde desconta” decide se ele entra só na DRE ou também no lucro do dia. Custo de estrutura (contabilidade, aluguel) costuma ficar só na DRE.\n\n"
      + "Dá pra arquivar um custo que acabou, em vez de excluir — assim os meses passados continuam corretos.",
    relacionados: ["dre"],
  },
  {
    id: "colaborador",
    pergunta: "Como dou acesso pra outra pessoa?",
    aba: "acesso",
    termos: ["colaborador", "partner", "member", "acesso", "convidar", "equipe", "time", "outra pessoa", "permissao", "socio"],
    resposta:
      "Aba Acesso › adicione o e-mail da pessoa e escolha o papel.\n\n"
      + "São três papéis. OWNER tem acesso total, inclusive a esta aba. PARTNER vê todas as abas e é somente-leitura por padrão — você libera edição por aba, dá pra deixar alguém mexer só em Estoque sem acesso a Custos. MEMBER vê só o Dashboard e recebe notificações, sem custo, margem, preço nem estoque.\n\nQuem já era Colaborador virou Partner, com o mesmo acesso de antes.\n\n"
      + "Toda alteração fica registrada com quem fez e quando, na trilha de auditoria.",
    relacionados: ["acesso-senha", "acesso-remover"],
  },
  {
    id: "acesso-senha",
    pergunta: "Consigo ver a senha de quem já tem acesso?",
    aba: "acesso",
    termos: ["ver senha", "senha", "mostrar senha", "esqueci", "resetar", "trocar senha", "login"],
    resposta:
      "Da senha JÁ CADASTRADA, não — e isso é proteção, não limitação do app. O Firebase guarda um hash, não a senha: ninguém consegue ler de volta, nem eu, nem você, nem quem invadisse o banco.\n\n"
      + "O que dá pra ver é a senha que você está DIGITANDO agora: o olho ao lado do campo revela o que foi teclado, pra você conferir antes de salvar. É onde o erro de digitação acontece de verdade.\n\n"
      + "Se a pessoa esqueceu: abra o acesso dela, digite uma senha nova e salve. Isso substitui a antiga — não precisa apagar e recriar, e o histórico de auditoria fica preservado.\n\n"
      + "A senha é opcional. Sem senha, a pessoa entra pelo botão do Google com o mesmo e-mail.",
    relacionados: ["colaborador"],
  },
  {
    id: "acesso-remover",
    pergunta: "Como tiro o acesso de alguém?",
    aba: "acesso",
    termos: ["remover acesso", "tirar acesso", "tiro acesso", "remover", "removo", "tiro", "tirar", "excluir", "revogar", "demitir", "saiu", "bloquear"],
    resposta:
      "Aba Acesso › na linha da pessoa, botão de excluir. O acesso cai na hora: a próxima tela que ela abrir já não carrega.\n\n"
      + "A exclusão fica registrada na auditoria com quem removeu e quando — o registro do que ela fez enquanto tinha acesso continua lá, com o nome dela. É de propósito: apagar o rastro junto tornaria a auditoria inútil.\n\n"
      + "Pra tirar só uma parte, não precisa excluir: troque o papel pra MEMBER (só Dashboard e notificações) ou tire as abas de edição do PARTNER.",
    relacionados: ["colaborador"],
  },
  {
    id: "tarefas",
    pergunta: "Pra que serve a aba Tarefas?",
    aba: "tarefas",
    termos: ["tarefa", "kanban", "lembrete", "pendencia", "to do", "organizar"],
    resposta:
      "É um quadro simples pra o que precisa ser feito na operação — repor estoque, responder pergunta, revisar anúncio.\n\n"
      + "Owner e Partner escrevem igual: um atribui tarefa pro outro. Quem recebe a tarefa é avisado no celular; quem criou é avisado quando ela é concluída ou travada (botão Travei, com o motivo) e responde na própria tarefa. Quem recebe não vê quem criou. A que não foi concluída no prazo passa pro dia seguinte com a tarja ATRASADA e vira aviso no Dashboard. Member não participa do quadro.",
    relacionados: [],
  },
  {
    id: "metas-configurar",
    pergunta: "Como configuro minhas metas do mês?",
    aba: "metas",
    // Formas que as pessoas de fato digitam. Conjugação de verbo em português
    // é irregular demais pra um stemmer automático não criar casamento falso —
    // listar as variantes reais é mais previsível e não erra.
    termos: [
      "metas do mes", "configurar meta", "configuro meta", "cadastrar meta",
      "definir meta", "criar meta", "meta 1", "meta 2", "meta 3", "objetivo",
      "meta de margem", "margem bruta", "margem liquida",
    ],
    resposta:
      "Aba Metas › defina até três metas de faturamento pro mês.\n\n"
      + "Elas funcionam como degraus: quando você bate a Meta 1, o alvo passa a ser a Meta 2 automaticamente, e a meta diária se recalcula sozinha.\n\n"
      + "Use a Meta 1 como o mínimo que paga a operação, e as outras como esticada — assim o painel sempre mostra um alvo que ainda faz sentido perseguir.\n\n"
      + "No mesmo formulário ficam as duas metas de margem. A bruta (padrão 15%) é o lucro do pedido ÷ valor vendido, antes do Ads e dos custos do mês: é a régua da aba Pedidos. A líquida (padrão 10%) é o que sobra depois disso: é a do Dashboard e de Ads.",
    relacionados: ["meta-diaria"],
  },
  {
    id: "devolucao",
    pergunta: "Como as devoluções entram na conta?",
    aba: "pedidos",
    termos: ["devolucao", "devolvido", "estorno", "reembolso", "cancelado", "retorno produto"],
    resposta:
      "Devolução concluída sai do faturamento líquido e do lucro — o produto voltou, a venda não aconteceu.\n\n"
      + "Cancelamento é diferente: o estoque nem saiu. Os dois aparecem separados no Dashboard justamente porque exigem ações diferentes.\n\n"
      + "O “Faturamento bruto” inclui os dois de propósito, pra você enxergar o tamanho da perda.",
    relacionados: ["devolucao-ml-pagou", "devolucao-volta-estoque"],
  },
  {
    id: "devolucao-ml-pagou",
    pergunta: "O que é “o ML pagou por você” nas devoluções?",
    aba: "devolucoes",
    termos: ["ml pagou", "mercado livre pagou", "coberto", "coberta", "cobriu", "cobertura", "compra garantida", "sem custo", "custo da devolucao", "prejuizo da devolucao"],
    resposta:
      "É a reclamação em que o Mercado Livre devolveu o dinheiro ao comprador do bolso dele. O valor da venda continuou com você, mesmo sem o produto voltar: "
      + "pra você é como uma venda normal, e o caso aparece como “sem custo”.\n\n"
      + "Só vira custo o que saiu de você: o frete e a tarifa que o ML cobrou e não devolveu, o produto que você perdeu sem receber por ele e o reembolso parcial tirado da sua venda. "
      + "Se nada disso aconteceu, o custo é zero.\n\n"
      + "O caso continua na lista mesmo sem custo, porque reclamação ainda pesa na reputação.",
    relacionados: ["devolucao", "devolucao-volta-estoque"],
  },
  {
    id: "devolucao-volta-estoque",
    pergunta: "Quando a devolução volta pro estoque sozinha?",
    aba: "estoque",
    termos: ["devolucao", "volta", "voltou", "chegou", "sozinha", "estoque", "trava", "a caminho", "nao entregue", "conferir"],
    resposta:
      "Enquanto a devolução está a caminho, a trava deixa essas unidades fora de venda no anúncio de agência.\n\n"
      + "Elas voltam sozinhas quando o Mercado Livre resolve: você confirmou no ML que chegou certo, ou o prazo de conferir acabou "
      + "e o ML encerrou como recebida. Venda não entregue volta quando o ML marca o pacote como devolvido a você. "
      + "Em cada caso chega um aviso no celular.\n\n"
      + "Se você marcar no ML que chegou com problema, ela não volta pro anúncio e o custo do produto entra no DRE como perda. "
      + "Reclamação que o ML encerra sem pedir devolução (o produto ficou com o comprador) sai da lista sozinha. "
      + "Se o pacote chegar antes de o ML resolver, use o “Chegou” no Estoque.",
    relacionados: ["devolucao"],
  },
  {
    id: "exportar",
    pergunta: "Consigo exportar os dados?",
    termos: ["exportar", "csv", "planilha", "excel", "baixar", "download", "relatorio"],
    resposta:
      "A aba Ads exporta a tabela de anúncios em CSV, com todas as colunas visíveis e os filtros aplicados.\n\n"
      + "Nas outras telas ainda não há exportação. Se precisar de alguma específica, dá pra adicionar.",
    relacionados: [],
  },
  {
    id: "instalar-celular",
    pergunta: "Como instalo o app no celular?",
    termos: ["instalar", "celular", "app", "icone", "tela inicial", "pwa", "iphone", "android"],
    resposta:
      "É um site que funciona como app. No iPhone: Safari › Compartilhar › Adicionar à Tela de Início. No Android: menu do Chrome › Instalar aplicativo.\n\n"
      + "No iPhone isso não é opcional se você quer notificação: o iOS só manda push pra site instalado na tela de início.",
    relacionados: ["notificacoes"],
  },
  {
    id: "icone-antigo",
    pergunta: "O ícone do app na tela de início continua o antigo. O que faço?",
    termos: ["icone antigo", "icone velho", "icone nao mudou", "icone nao atualiza", "logo antiga", "logo velha", "trocar icone"],
    resposta:
      "Não atrapalha nada: o app por dentro já está na versão nova. Só o desenho na tela de início pode demorar.\n\n"
      + "No Android, o Chrome atualiza o ícone sozinho em alguns dias — às vezes pergunta se pode trocar; é só aceitar.\n\n"
      + "No iPhone, o iOS guarda o ícone de quando o app foi adicionado e não troca depois. Se quiser o novo: "
      + "segure o ícone › Remover App › Remover da Tela de Início, e adicione de novo pelo Safari › Compartilhar › Adicionar à Tela de Início. "
      + "Depois de adicionar de novo, entre e ative as notificações outra vez — no iPhone a permissão é do ícone instalado.",
    relacionados: ["instalar-celular", "notificacoes"],
  },
  {
    id: "taxas-ml",
    pergunta: "Como funcionam as taxas do Mercado Livre?",
    aba: "pedidos",
    relacionados: ["margem-nao-bate"],
    // "taxas do mercado livre" precisa estar aqui como expressão: sem ela, a
    // pergunta caía no tópico de faturamento, que tem "mercado livre" e vence
    // por peso de termo composto.
    termos: [
      "taxas do mercado livre", "taxa do ml", "taxa", "taxas", "comissao",
      "tarifa", "quanto o ml cobra", "classico", "premium", "custo fixo",
    ],
    resposta:
      "São três cobranças diferentes, e confundi-las é o que faz a conta não fechar:\n\n"
      + "1. COMISSÃO — percentual sobre o valor, varia por categoria e tipo de anúncio. "
      + "Clássico fica na faixa de 10% a 14%; Premium, 15% a 19%, e em troca oferece parcelamento "
      + "sem juros e mais exposição.\n\n"
      + "2. CUSTO OPERACIONAL — cobrado em produto abaixo de R$ 79. Desde março de 2026 deixou de ser "
      + "valor fixo e passou a variar por peso, dimensão e preço. Acima de R$ 79 não existe.\n\n"
      + "3. FRETE — desde junho de 2025 o frete grátis vale a partir de R$ 19. Acima de R$ 79 ele "
      + "deixa de ser opcional. O ML subsidia parte conforme sua reputação: verde escuro paga bem "
      + "menos que amarelo.\n\n"
      + "O app usa a taxa REAL que veio no pedido, não uma tabela — então o que aparece aqui já é o "
      + "que o ML cobrou de fato naquela venda.",
  },
  {
    id: "margem-fina-produto-barato",
    pergunta: "Por que meus produtos baratos deixam tão pouco?",
    aba: "pedidos",
    relacionados: ["taxas-ml", "margem-nao-bate"],
    termos: [
      "produto barato", "ticket baixo", "margem fina", "pouco lucro", "nao compensa",
      "quase nao sobra", "margem baixa", "kit",
    ],
    resposta:
      "Porque boa parte do custo do ML não acompanha o preço.\n\n"
      + "A comissão é percentual, mas frete e custo operacional são quase fixos por unidade. "
      + "R$ 2 de frete num produto de R$ 19 é 10% do preço; no mesmo produto a R$ 79, seria 2,5%. "
      + "O produto barato paga proporcionalmente muito mais.\n\n"
      + "Três saídas, em ordem de eficácia:\n"
      + "· VENDER EM KIT — dilui frete e custo operacional por unidade. É a que mais muda o resultado.\n"
      + "· SUBIR O PREÇO — o ganho é inteiro seu, enquanto cortar custo esbarra em taxa que não desce.\n"
      + "· REVISAR O CUSTO na origem — só compensa quando há volume pra negociar.",
  },
  {
    id: "custo-medio",
    pergunta: "Como o custo médio é calculado?",
    aba: "estoque",
    relacionados: ["editar-entrada", "lancar-compra", "margem-nao-bate"],
    termos: [
      "custo medio", "media", "como calcula", "por que mudou", "custo do produto",
      "cmv", "ponderado",
    ],
    resposta:
      "É média ponderada de todas as entradas: cada compra entra pela quantidade e pelo preço que "
      + "você pagou, e o custo médio é o total gasto dividido pelo total de unidades.\n\n"
      + "Consequência importante: uma compra nova com preço diferente MUDA o custo médio de todo o "
      + "estoque, não só das unidades novas. Se você comprou mais caro, a margem dos produtos que já "
      + "estavam lá também cai — e isso é o certo, porque repor vai custar o preço novo.\n\n"
      + "O custo usado em cada pedido é o que valia NA DATA da venda. Corrigir uma entrada antiga "
      + "recalcula tudo dali pra frente sozinho.",
  },
  {
    id: "cancelado-vs-devolvido",
    pergunta: "Qual a diferença entre cancelado e devolvido?",
    aba: "pedidos",
    relacionados: ["devolucao", "faturamento-nao-bate"],
    termos: [
      "cancelado", "devolvido", "diferenca", "cancelamento", "estorno",
      "nao contou", "sumiu do lucro",
    ],
    resposta:
      "CANCELADO: a venda não chegou a acontecer — o estoque nem saiu. Não gera custo nem lucro.\n\n"
      + "DEVOLVIDO: a venda aconteceu e foi revertida. O produto volta pro estoque, e o resultado é "
      + "zero a zero: nem receita nem custo ficam.\n\n"
      + "Os dois aparecem no Faturamento bruto de propósito, pra você ver o tamanho da perda, mas "
      + "saem do faturamento líquido e do cálculo de margem. Por isso o bruto nunca serve de base "
      + "pra margem — ele inclui venda que não existiu.",
  },
  {
    id: "separacao-envio",
    pergunta: "Por que um pedido virou vários?",
    aba: "pedidos",
    relacionados: ["faturamento-nao-bate", "cancelado-vs-devolvido"],
    termos: [
      "virou varios", "dividiu", "separacao", "separou", "pacote", "pack",
      "mesmo pedido", "duplicado", "repetido",
    ],
    resposta:
      "Quando o Mercado Livre separa o envio na agência, ele CANCELA o pedido original e cria "
      + "pedidos novos no lugar. É uma venda só que vira várias linhas.\n\n"
      + "O app detecta isso e não conta o original como venda perdida — senão o cancelamento e o "
      + "faturamento apareceriam inflados ao mesmo tempo.\n\n"
      + "Também é por isso que o frete é rateado por ENVIO e não por pedido: vários pedidos podem "
      + "compartilhar um envio só, e somar o frete de cada um contaria o mesmo custo várias vezes.",
  },
  {
    id: "imposto",
    pergunta: "Como configuro o imposto dos produtos?",
    aba: "estoque",
    relacionados: ["custo-medio"],
    termos: [
      "imposto", "aliquota", "tributo", "simples", "porcentagem imposto",
      "configurar imposto", "nota fiscal",
    ],
    resposta:
      "O imposto é por produto, em percentual sobre o valor da venda, e fica no cadastro do produto "
      + "na aba Estoque.\n\n"
      + "Ele entra no cálculo de lucro de cada pedido usando a alíquota que valia NA DATA da venda. "
      + "Mudar a alíquota hoje não reescreve o lucro de meses fechados — o que já passou fica com a "
      + "alíquota da época, que é o comportamento contábil correto.\n\n"
      + "Se você não sabe qual usar, confirme com seu contador: varia por regime e por produto.",
  },

  // ── criar anúncio ───────────────────────────────────────────────────────
  {
    id: "criar-anuncio",
    pergunta: "Como crio um anúncio novo?",
    aba: "criar-anuncio",
    relacionados: ["anuncio-chatgpt", "anuncio-pausado", "anuncio-outra-cor"],
    // "anuncio" sozinho não entra: empataria com toda pergunta sobre anúncio, inclusive as das outras abas.
    termos: ["crio", "criar anuncio", "fazer anuncio", "faco anuncio", "montar anuncio", "anuncio novo", "anunciar", "cadastrar anuncio", "quem publica", "quem pode publicar"],
    resposta:
      "Aba Criar anúncio › Novo anúncio. São três telas, e dá pra parar em qualquer uma: tudo fica salvo.\n\n"
      + "1. Produto: ponha a foto e toque em Fazer o anúncio. Nome, link de um anúncio parecido e o que você sabe dele ajudam, "
      + "mas são opcionais. Em uns 3 minutos a IA acha a categoria e os dados e escreve tudo. Confira a lista, corrija o que "
      + "estiver errado e toque em Está tudo certo. Se você mudou um dado, o texto é refeito sozinho. Medida tirada de um produto "
      + "parecido sai com “aprox.”.\n"
      + "2. Imagens: copie o pedido e a foto, cole no ChatGPT e espere as oito. Se ele parar, escreva “continue”. No fim ele "
      + "dá um arquivo .zip: baixe, traga pro Dash, e cada uma vai pro lugar.\n"
      + "3. Publicar: marque Full, Agências ou os dois. O preço já vem com 50% de margem, pra promoção entrar depois. O anúncio "
      + "entra pausado no Mercado Livre.\n\n"
      + "Quer mexer em um título, numa frase ou numa imagem só? Toque em Todos os detalhes, no alto.\n\n"
      + "A equipe pode fazer tudo menos o preço e o último botão. Quando termina, marca como pronto e o dono recebe um aviso.",
  },
  {
    id: "anuncio-chatgpt",
    pergunta: "Como uso o ChatGPT pra fazer o anúncio?",
    aba: "criar-anuncio",
    relacionados: ["criar-anuncio"],
    termos: ["chatgpt", "gpt", "openai", "ia", "inteligencia artificial", "chave", "automatico", "gerar imagem", "gerar imagens", "credito", "plus", "plano do chatgpt", "programa do chatgpt"],
    resposta:
      "Tem três jeitos, e o resultado passa pelas mesmas conferências.\n\n"
      + "COPIANDO E COLANDO, sem pagar nada a mais: em cada passo, o botão “pelo ChatGPT” copia o pedido pronto. "
      + "Cole no seu ChatGPT com a foto do produto e traga a resposta, ou a imagem, de volta.\n\n"
      + "PELO PLANO DO CHATGPT, também sem pagar a mais: um clique escreve os textos e pesquisa os dados que faltam, "
      + "gastando do limite do Plus. Precisa do programa aberto no computador do dono. As imagens continuam copiando e colando.\n\n"
      + "PELA CHAVE DA OPENAI: faz tudo isso e também gera as imagens. É cobrada à parte do Plus: perto de US$ 0,70 por "
      + "anúncio completo, e US$ 0,15 pra pesquisar os dados que faltam, num anúncio novo ou num que já está no ar. Dá pra escolher "
      + "quanto gastar por mês.\n\n"
      + "O dono liga os dois em Criar anúncio, no botão de três pontos › ChatGPT automático.\n\n"
      + "Em qualquer jeito, compare cada imagem com a foto real antes de publicar. A IA pode mudar um detalhe do produto.",
  },
  {
    id: "refazer-anuncio",
    pergunta: "Como refaço um anúncio que já está no ar?",
    aba: "criar-anuncio",
    relacionados: ["criar-anuncio", "descricao-no-ar"],
    termos: ["refazer", "refaco", "refazer anuncio", "melhorar anuncio", "melhorar fotos", "trocar fotos", "trocar as fotos", "fotos ruins", "anuncio antigo", "voltar ao que era", "desfazer"],
    resposta:
      "Aba Criar anúncio › Refazer anúncio, e escolha qual. O Dash traz as fotos, os textos e a ficha dele. Continua sendo o "
      + "mesmo anúncio: vendas, avaliações, preço e estoque não mudam.\n\n"
      + "1. Produto: se tiver uma foto real melhor que a capa, ponha como principal.\n"
      + "2. Ficha: confirme o que veio do anúncio e complete o que falta.\n"
      + "3. Textos: Escrever o anúncio refaz a descrição, o campo Modelo e os textos das imagens.\n"
      + "4. Imagens: Avaliar as fotos diz qual fica e qual refazer, e por quê. Você pode mudar. Depois, faça as que faltam.\n"
      + "5. Comparar: como está hoje e como vai ficar. O dono marca o que quer e toca em Aplicar no anúncio.\n\n"
      + "O título só muda se o anúncio ainda não vendeu: depois da primeira venda o Mercado Livre não deixa. Anúncio de catálogo "
      + "não dá pra refazer. Full e Agências são dois anúncios: refaça cada um.\n\n"
      + "Se não gostar, Voltar ao que era devolve o que o anúncio tinha antes. Não apague o rascunho: a cópia de antes fica nele.",
  },
  {
    id: "descricao-no-ar",
    pergunta: "Como conserto a descrição de um anúncio que já está no ar?",
    aba: "criar-anuncio",
    relacionados: ["criar-anuncio"],
    termos: ["descricao", "consertar", "conserto", "corrigir descricao", "no ar", "confirmar", "asterisco", "promessa de saude", "anvisa", "texto errado", "aproximado", "espessura", "dado que falta", "dados que faltam", "nao sei a medida"],
    resposta:
      "Aba Criar anúncio, no fim da tela: Descrições que já estão no ar › Conferir agora. O Dash lê todos os anúncios "
      + "e mostra o que o comprador vê errado: dado que ficou sem preencher ([CONFIRMAR]), sinais como ** e ##, emoji, "
      + "contato de fora e promessa de saúde.\n\n"
      + "Abra um deles e o texto já vem corrigido. Os dados que faltavam vêm preenchidos: o Dash procura na ficha do "
      + "anúncio, no catálogo e em produtos parecidos, e diz de onde tirou cada um. “Aproximado” é o que veio de outro "
      + "produto ou do peso do pacote: entra no texto com “aprox.”. Se tiver o produto à mão, meça e digite por cima.\n\n"
      + "O que ninguém achou sai do texto. Dá pra pedir pro ChatGPT pesquisar esse pedaço, ali mesmo. Marca, cor, garantia, "
      + "voltagem e glúten nunca vêm de outro produto: olhe no seu.\n\n"
      + "Escolha o que sai e toque em Aplicar. Só a descrição muda, e o texto de antes fica em “trocadas por aqui”, pra "
      + "voltar se precisar.\n\n"
      + "Nada muda no Mercado Livre sem alguém aplicar, e só o dono vê esta parte.",
  },
  {
    id: "anuncio-pausado",
    pergunta: "Por que o anúncio que publiquei está pausado?",
    aba: "criar-anuncio",
    relacionados: ["criar-anuncio", "vincular-sku"],
    termos: ["pausado", "anuncio pausado", "publiquei", "publicado", "ativo", "ativar anuncio", "anuncio nao aparece", "dois anuncios"],
    resposta:
      "Porque ele entra sempre com estoque zero. Assim ninguém compra antes de você olhar como ficou no Mercado Livre.\n\n"
      + "Pra começar a vender, confira o anúncio lá e ponha estoque. Nas Agências é só informar a quantidade; no Full, "
      + "mande as unidades pro centro de distribuição.\n\n"
      + "Marcou Full e Agências? São dois anúncios, cada um com o seu SKU e o seu título. Com o título igual, o "
      + "Mercado Livre junta os dois e o estoque passa a ser um só.",
  },
  {
    id: "anuncio-outra-cor",
    pergunta: "Como anuncio outra cor ou outro sabor?",
    aba: "criar-anuncio",
    relacionados: ["criar-anuncio", "anuncio-pausado"],
    termos: ["cor", "outra cor", "sabor", "outro sabor", "variacao", "duplicar", "duplicar anuncio", "copiar anuncio"],
    resposta:
      "No menu do anúncio pronto, use Duplicar pra outra cor ou sabor. A cópia vem com os textos, a ficha e o preço. "
      + "As fotos, o código de barras e o SKU ficam em branco, porque mudam de um pro outro.\n\n"
      + "Responda a cor nova na Ficha. Se a antiga ainda aparecer em algum texto, o passo Textos mostra onde e troca "
      + "tudo com um toque.\n\n"
      + "Deixe o título igual e sem a cor: é por ele que o Mercado Livre mostra as opções na mesma página.",
  },
];

/**
 * Acha os tópicos que respondem a pergunta.
 *
 * A pontuação e a tolerância a erro de digitação vivem em busca-texto.ts,
 * compartilhadas com o consultor de Ads. Aqui fica só o que é específico
 * desta base: o desempate pela aba em que a pessoa está.
 */
export function buscarTopicos(texto: string, abaAtual?: string): Topico[] {
  const achados = melhores(texto, TOPICOS, 3);
  if (!abaAtual || achados.length < 2) return achados;

  /**
   * A mesma palavra quer dizer coisas diferentes em telas diferentes:
   * "custo" no Full é a coleta, no Estoque é a entrada. Quem está na tela já
   * disse em qual mundo está — então o tópico daquela aba sobe.
   *
   * Só reordena o que a busca JÁ considerou relevante: a aba nunca cria
   * relevância do nada, senão estar no Full faria qualquer pergunta virar
   * pergunta sobre coleta.
   */
  const daAba = achados.filter((t) => t.aba === abaAtual);
  const resto = achados.filter((t) => t.aba !== abaAtual);
  return [...daAba, ...resto];
}

/** Os tópicos ligados a este, pra oferecer o próximo passo. */
export function relacionadosDe(topico: Topico): Topico[] {
  return (topico.relacionados ?? [])
    .map((id) => TOPICOS.find((t) => t.id === id))
    .filter((t): t is Topico => !!t);
}

/** Sugestões pra tela atual, quando o usuário ainda não perguntou nada. */
export function sugestoesPara(aba?: string): Topico[] {
  if (!aba) return TOPICOS.slice(0, 3);
  const daAba = TOPICOS.filter((t) => t.aba === aba);
  // Completa com gerais quando a aba tem poucas — melhor três opções que uma.
  return [...daAba, ...TOPICOS.filter((t) => !t.aba)].slice(0, 3);
}
