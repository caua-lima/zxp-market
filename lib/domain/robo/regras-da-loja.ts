/**
 * AS REGRAS DO DIA DA LOJA fora do Ads: cliente, preço, venda que caiu, compra e financeiro
 * (dono, 30/12/2026). São as mesmas dos treinamentos 2 a 6: quem estudou por lá e pergunta aqui
 * tem que ouvir a mesma coisa.
 *
 * `regraDaLoja` reconhece a pergunta pela frase, e não por pontos: "em quanto tempo eu respondo
 * uma pergunta?" tem as palavras da espera do Ads, e respondia 5 dias.
 *
 * O repositório é público: aqui não entra saldo, dívida, custo nem faturamento. Puro.
 */
import { fmtBRL } from "../calc";
import { RE_DESCE } from "./vocabulario";
import type { MetasDoRobo, RegraEscrita } from "./regras-escritas";

/** Minutos para responder uma pergunta. */
export const MINUTOS_DA_RESPOSTA = 30;
/** Campanha nova: o ROAS objetivo e a verba do dia para começar. */
export const CAMPANHA_NOVA = { roas: [10, 12], verba: [25, 30] } as const;
/** Avisar de compra quando dura menos que isto: nas agências, e tudo somado. */
export const AVISAR_COMPRA = { agencias: 30, tudo: 40 } as const;

const EXEMPLO = { fixo: 18, tarifa: 14, imposto: 4 };

export function regrasDaLoja(metas: MetasDoRobo, p: { espera: number; chegada: number }): RegraEscrita[] {
  const minimo = `${metas.liquida}%`, sobra = 100 - EXEMPLO.tarifa - EXEMPLO.imposto - metas.liquida;
  const regra = (id: string, assunto: RegraEscrita["assunto"], pergunta: string, resposta: string): RegraEscrita => ({ id, assunto, pergunta, resposta, termos: [], pelaFrase: true });
  return [
    regra("campanha-nova", "ads", "Com que ROAS e verba começa uma campanha nova?",
      `ROAS objetivo de ${CAMPANHA_NOVA.roas[0]} a ${CAMPANHA_NOVA.roas[1]}, e verba de R$ ${CAMPANHA_NOVA.verba[0]} ou R$ ${CAMPANHA_NOVA.verba[1]} por dia.\n\nDeixe ${p.espera} dias sem mexer, para ter o que analisar. Depois ela segue a regra das outras.\n\nQuem publica o anúncio e liga a campanha é o Cauã.`),
    regra("promocao-abaixo", "promocao", `A promoção ativa deixa menos de ${minimo}. Eu tiro?`,
      `Fale com o Cauã antes de tirar: ele pode estar queimando esse estoque de propósito.\n\nMande o produto, quanto deixa e até quando vale. Se não for queima, ela sai.\n\nEntrar numa nova que deixa menos de ${minimo}, nunca. Nem por pouco, nem quando o Mercado Livre paga parte.`),
    regra("concorrente", "promocao", "O concorrente está mais barato. O que eu faço?",
      `O preço dele não decide o nosso: a gente não sabe quanto ele paga no produto, nem se está perdendo dinheiro.\n\nProcure uma promoção que deixe ${minimo} ou mais. Achou, entra. Não achou, fica como está. A gente não baixa a margem para bater preço.`),
    regra("mudar-preco", "promocao", "Posso mudar o preço de um produto?",
      `O preço cheio é sempre com o Cauã, para subir ou para baixar. Ele mexe em tudo: promoção, Ads e margem.\n\nSe achar que um produto aguenta outro preço, leve a conta pronta: quanto sobra hoje e quanto vai sobrar.\n\nO que muda sem mexer no preço cheio é a promoção, e só com ${minimo} ou mais.`),
    regra("menor-preco", "promocao", "Como eu calculo o menor preço de uma promoção?",
      `(custo + frete) ÷ (100% − tarifa − imposto − ${minimo} de margem)\n\nUm exemplo: custo e frete somam ${fmtBRL(EXEMPLO.fixo)}, a tarifa é ${EXEMPLO.tarifa}% e o imposto é ${EXEMPLO.imposto}%. Fica ${EXEMPLO.fixo} ÷ ${(sobra / 100).toFixed(2).replace(".", ",")} = ${fmtBRL(EXEMPLO.fixo / (sobra / 100))}. Abaixo disso, não entra.\n\nEu faço essa conta: pergunte qual o preço mínimo do produto.`),
    regra("venda-caiu", "vendas", "A venda caiu. O que eu olho?",
      `Primeiro veja se caiu mesmo: compare com o mesmo dia da semana, até o mesmo horário.\n\nCaiu? Olhe nesta ordem:\n\n1. Promoção: acabou alguma? Um produto que vende bem ficou sem?\n2. Ads: alguma campanha parou de gastar? O ROAS subiu há pouco? Subir o ROAS diminui a venda de propósito\n3. Estoque: algum produto zerou? Algum envio atrasou?\n\nQuase sempre são um ou dois produtos, e não a loja toda. Não baixe preço no susto, e não olhe o concorrente.`),
    regra("meta-e-margem", "vendas", "Vale fazer promoção de margem baixa para bater a meta?",
      `Não. Quando a meta e a margem brigam, a margem ganha.\n\nPromoção só com ${minimo} ou mais, mesmo faltando pouco para a meta. Vender mais com margem ruim bate a meta e perde dinheiro.`),
    regra("tempo-de-resposta", "clientes", "Em quanto tempo eu respondo um cliente?",
      `Pergunta de quem ainda não comprou: em até ${MINUTOS_DA_RESPOSTA} minutos. Quem pergunta quer comprar, e se demora compra de outro.\n\nMensagem de quem já comprou: no mesmo dia, o quanto antes. Se for problema, fale com o Cauã primeiro.\n\nReclamação: mostre para ele no mesmo dia, antes de responder.\n\nO Dash avisa no celular quando chega uma pergunta nova. Para isso, os avisos têm que estar ligados no aparelho.`),
    regra("resposta-unica", "clientes", "Não sei responder a pergunta do cliente. O que eu faço?",
      `Pergunte para o Cauã na hora, e só depois responda. Cada pergunta aceita uma resposta só: respondeu, fechou. Por isso não escreva “já te respondo” numa pergunta.\n\nOs ${MINUTOS_DA_RESPOSTA} minutos estão acabando? Diga o que você sabe e convide a pessoa a perguntar de novo mais tarde.\n\nEm mensagem de quem já comprou, dá para escrever “vou ver e já te respondo”. Só não esqueça de voltar.`),
    regra("desconto-do-cliente", "clientes", "O cliente pediu desconto ou brinde. O que eu falo?",
      `Leve para o Cauã antes. Não diga sim nem não por conta própria.\n\n• Em pergunta: fale com ele antes de responder, porque a resposta é uma só\n• Em mensagem: escreva “vou ver e já te respondo”\n\nLeve a conta pronta: até que preço ainda deixa ${minimo}. Pergunte para mim qual o preço mínimo do produto. Brinde é a mesma coisa: ele sai do lucro da venda.`),
    regra("produto-errado", "clientes", "O produto chegou errado, faltando ou quebrado. O que eu faço?",
      `1. Responda em até ${MINUTOS_DA_RESPOSTA} minutos, sem culpar ninguém e sem prometer nada. Peça uma foto do que chegou, com a etiqueta\n2. Olhe o pedido: o que foi comprado, quantos, e se foi Full ou agências. No Full quem embalou foi o Mercado Livre, e ele pode assumir o custo\n3. Leve pronto para o Cauã: o pedido, a foto, o que o cliente quer e o que você faria\n4. Volte para o cliente no mesmo dia, com a solução\n\nA saída certa é a que resolve para o cliente e dá o menor prejuízo.`),
    regra("entrega-atrasada", "clientes", "O cliente perguntou do pedido, ou a entrega atrasou. O que eu faço?",
      `Abra o pedido e veja com quem ele está:\n\n• Full: o Mercado Livre separa e entrega. Informe o andamento\n• Agências, ainda não despachado: é com a gente. Fale agora com quem separa os pedidos, porque esse atraso pesa na reputação\n• Agências, já despachado: é a transportadora. Informe o andamento\n\nDiga a situação e a data que aparecem no pedido. Nunca invente uma data.\n\nA previsão já passou? Diga que está verificando e leve para o Cauã na hora, antes de virar reclamação.`),
    regra("cancelamento", "clientes", "O cliente quer cancelar. O que eu faço?",
      `Quem cancela é ele, pela página da compra. A gente não cancela: o cancelamento nosso pesa na reputação, e o do cliente não.\n\nSe o pedido é das agências e ainda não saiu, avise agora quem separa, para segurar o pacote.\n\nVendeu e não achou o produto? Não cancele. Chame o Cauã na hora.`),
    regra("nunca-dizer", "clientes", "O que eu nunca digo para um cliente?",
      `• “Me chama no WhatsApp”: o Mercado Livre proíbe e pode punir a conta. Fale só por lá\n• Uma data que não está no pedido\n• “A culpa é da transportadora”: para ele, quem vendeu foi a loja\n• “Vou devolver o seu dinheiro”: isso é com o Cauã\n• Qualquer coisa sobre saúde, remédio ou dieta: diga para confirmar com o médico\n\nCliente ameaçou com nota baixa, ofendeu, ou a conversa está bloqueada? Não responda. Mostre para o Cauã na hora.`),
    regra("comprar", "estoque", "Quando eu aviso que precisa comprar?",
      `Compra é com o Cauã. O seu papel é avisar cedo, com a conta feita.\n\n• Agências: quando o que tem em casa dura menos de ${AVISAR_COMPRA.agencias} dias\n• Uma vez por semana: some Full, a caminho e casa, e mostre o que dura menos de ${AVISAR_COMPRA.tudo} dias\n\nConte o prazo inteiro: os dias do fornecedor, mais ${p.chegada} até ficar à venda no Full.`),
    regra("contagem-diferente", "estoque", "Contaram um número diferente do sistema. O que eu faço?",
      `Vale o que está na prateleira.\n\n1. Refaça a quantidade do envio com o número contado\n2. Se o envio já está agendado, corrija no Mercado Livre antes do prazo de editar. Depois dele não dá mais\n3. Avise o Cauã: se faltam unidades no sistema, é outro problema para resolver`),
    regra("lancar-despesa", "financeiro", "Como eu lanço uma despesa?",
      `No Financeiro, depende de o dinheiro já ter saído:\n\n• Já saiu: Novo lançamento. O saldo da conta diminui na hora\n• Ainda vai vencer: Contas a pagar › Nova conta a pagar. O saldo só muda quando você registra o pagamento\n\nParcelado: digite o valor total e o número de parcelas. Ele divide sozinho.\n\nConta que se repete todo mês se lança uma vez só. Procure na lista antes: lançar de novo dobra a conta.`),
    regra("compra-nao-e-despesa", "financeiro", "Boleto de fornecedor é despesa?",
      `Mercadoria para vender é Compra de estoque, e não Despesa.\n\nComo Despesa, ela derruba o lucro do mês inteiro. E quando o produto vender, o custo entra de novo.\n\nDespesa é o que a loja gasta para funcionar: embalagem, coleta do Full, aluguel, internet, equipe. Na dúvida, pergunte para o Cauã antes de lançar.`),
    regra("quem-paga", "financeiro", "Quem paga os boletos?",
      "Você, quando a conta já está em Contas a pagar. Não precisa pedir.\n\n1. Confira três coisas: valor, data e quem recebe\n2. Bateu tudo? Pague pela conta do dia a dia\n3. Registre na hora: Financeiro › Contas a pagar › Registrar pagamento\n\nNão estava previsto, o nome não bate ou falta dinheiro? Não pague e fale com o Cauã."),
    regra("pagou-registra", "financeiro", "O boleto foi pago. O que eu faço?",
      `Registre no mesmo dia: Financeiro › Contas a pagar › Registrar pagamento, com a data em que o dinheiro saiu.\n\nVale também para o que sai sozinho da conta: o banco debita, mas não avisa o Dash. Sem registrar, ele continua cobrando, e o saldo daqui fica maior que o do banco.\n\nO saldo não bate? Procure no extrato o que ninguém registrou. Nunca lance um valor só para fechar a conta.`),
    regra("boleto-estranho", "financeiro", "Chegou um boleto que eu não conheço. O que eu faço?",
      "Não pague. Mostre para o Cauã.\n\nVocê só paga o que está em Contas a pagar, com o mesmo valor, a mesma data e o mesmo nome de quem recebe. Boleto que não estava previsto pode ser golpe."),
    regra("reserva", "financeiro", "Posso usar o dinheiro guardado para pagar uma conta?",
      "Não por conta própria. O dinheiro guardado é só com o Cauã, mesmo que falte pouco e o boleto vença amanhã. Ligue para ele.\n\nEmpréstimo é a mesma coisa: quitar antes, renegociar ou pegar outro, só ele decide.\n\nPara não descobrir em cima da hora, toda segunda compare o que vence nos próximos 15 dias com o que vai estar na conta."),
  ];
}

const CLIENTE = /\b(client\w*|comprador\w*|pessoa)\b/, PERGUNTA_DE_CLIENTE = /\b(perguntas?|mensage(m|ns)|client\w*|comprador\w*)\b/, NUMERO_DE_PROMOCAO = /\bpromoc\w*|\bofertas?\b/;
const RESPONDER = /\b(respond\w*|resposta)\b/, BOLETO = /\b(boletos?|contas? a pagar|fatura)\b/, DINHEIRO_GUARDADO = /\b(cofrinhos?|reservas?|dinheiro guardado|caixinhas?)\b/;
const PEDE = /\b(ped(iu|iram|e|indo)|quer(em|endo|ia)?|perguntou|perguntaram)\b/;
const PELA_ORDEM: readonly [string, (t: string) => boolean][] = [
  // Financeiro: palavras que só existem lá.
  ["boleto-estranho", (t) => (BOLETO.test(t) || /\bcobranca\b/.test(t)) && /\b(nao (conhec\w*|reconhec\w*|estava|esta prevista?o?|sei)|estranh\w*|golpe|desconhecid\w*|suspeit\w*|falso)\b/.test(t)],
  ["reserva", (t) => (DINHEIRO_GUARDADO.test(t) && /\b(us(o|ar|amos)|tir(o|ar|amos)|peg(o|ar|amos)|mex(o|er)|posso|pag\w*|sac(o|ar))\b/.test(t)) || (/\bemprestimos?\b/.test(t) && /\b(antecip\w*|quit\w*|adiant\w*|renegoci\w*|peg(o|ar|amos)|faco|fazer|posso)\b/.test(t))],
  ["compra-nao-e-despesa", (t) => /\b(boletos?|compras?|mercadoria|fornecedor\w*|estoque|produtos?)\b.*\b(e|como|conta como|entra como|vira|lanc\w*( como)?)\b.*\b(despesas?|gasto)\b/.test(t) || /\bdespesas? ou (compra|estoque)\b|\b(compra|estoque)( de estoque)? ou despesas?\b/.test(t)],
  ["pagou-registra", (t) => (BOLETO.test(t) && /\b(paguei|pagou|pagamos|pag[oa]s?|registr\w*|baixa)\b/.test(t) && !/\b(quem|quando|quanto|quais)\b|\bpago (o(?! que)|os|um|esse|este|isso)\b/.test(t)) || /\bregistr\w* (o |um )?pagamento\b/.test(t) || (/\bsaldo\b/.test(t) && /\b(nao bat\w*|diferente|errado|maior|menor)\b/.test(t))],
  // Depois de "paguei" e de "não conheço": aqui é a dúvida de antes de pagar.
  ["quem-paga", (t) => BOLETO.test(t) && !/\b(taxas?|tarifas?|juros|multa|quantos?|quantas?|quais)\b/.test(t) && (/\bquem\b.*\bpag\w*/.test(t) || /\b(eu |ja |posso |devo |preciso |tenho que |como )*(pago|pagar)\b/.test(t) || /\b(venc\w*|atras\w*)\b.*\b(faco|fazer)\b/.test(t))],
  ["lancar-despesa", (t) => /\b(lanc(o|ar|amos)|cadastr(o|ar)|registr(o|ar)|coloc(o|ar)|anot(o|ar))\b.*\b(despesas?|gastos?|contas? (a pagar|de|do|da)|boletos?|aluguel|internet)\b/.test(t) && !/\bcampanha|\bads\b/.test(t)],

  // Cliente.
  ["nunca-dizer", (t) => /\b(whats\w*|zap|telefone|instagram)\b/.test(t) || (CLIENTE.test(t) && /\b(ameac\w*|xing\w*|ofend\w*|grosseir\w*|avaliar mal|nota (baixa|ruim)|1 estrela|uma estrela|bloquead\w*)\b/.test(t)) || /\bo que (eu )?(nunca|nao) (posso |devo )?(diz\w*|dig\w*|fal\w*)\b.*\bclient\w*/.test(t)],
  ["desconto-do-cliente", (t) => /\bbrindes?\b/.test(t) || (/\bdescontos?\b/.test(t) && (/\bpediram\b/.test(t) || (CLIENTE.test(t) && (PEDE.test(t) || /\b(posso|dou|dar|faco)\b/.test(t)))))],
  ["cancelamento", (t) => /\bcancel\w*/.test(t) && (CLIENTE.test(t) || /\b(vendas?|pedidos?|compras?)\b/.test(t)) && !/\b(quant[oa]s?|taxa|diferenca|devolvid\w*|promoc\w*|reputac\w*|limite)\b/.test(t)],
  ["produto-errado", (t) => (/\b(veio|vieram|cheg(ou|aram)|receb(eu|eram))\b.*\b(errad\w*|trocad\w*|faltando|a menos|quebrad\w*|abert\w*|vazad\w*|vazou|amassad\w*|estragad\w*|defeito|danificad\w*|incomplet\w*)\b/.test(t) || (CLIENTE.test(t) && /\b(produto|sabor|item|pacote) (errado|trocado|quebrado|com defeito)\b/.test(t))) && !/\b(coleta|envio (do|para o|pro) full|fornecedor|nota)\b/.test(t)],
  ["entrega-atrasada", (t) => /\b(cade|onde esta|quando chega)\b.*\b(pedido|pacote|encomenda|compra)\b/.test(t) || (/\b(pedidos?|entregas?|pacotes?|encomendas?)\b/.test(t) && /\b(atras\w*|nao cheg\w*|demor\w*|prazo passou|perdid\w*|extraviad\w*)\b/.test(t) && !/\b(fornecedor|coleta|full|taxa|limite|quant[oa]s)\b/.test(t))],
  ["resposta-unica", (t) => PERGUNTA_DE_CLIENTE.test(t) && ((/\bnao sei\b/.test(t) && RESPONDER.test(t)) || (RESPONDER.test(t) && /\b(duas vezes|de novo|outra vez|mais de uma|ja te respondo)\b/.test(t)) || /\bja te respondo\b/.test(t))],
  ["tempo-de-resposta", (t) => PERGUNTA_DE_CLIENTE.test(t) && RESPONDER.test(t) && /\b(quanto tempo|quantos minutos|quantas horas|prazo|tempo tenho|ate quando|rapido|demorar)\b/.test(t)],

  // Venda, preço e promoção.
  ["meta-e-margem", (t) => /\bmetas?\b/.test(t) && !/\bmetas? de margem\b/.test(t) && ((NUMERO_DE_PROMOCAO.test(t) && /\b(bat\w*|cheg\w*|fech\w*|ating\w*|falt\w*)\b/.test(t)) || /\b(bat\w*|ating\w*)\b.*\bmargem\b.*\b(ruim|baixa|menor)\b|\bmargem\b.*\bou\b.*\bmetas?\b|\bmetas?\b.*\bou\b.*\bmargem\b/.test(t))],
  ["concorrente", (t) => /\bconcorren\w*|\b(outra loja|outro vendedor|outros vendedores)\b/.test(t) && /\b(barat\w*|car[oa]|precos?|baix\w*|abaix\w*|sub\w*|promoc\w*|descontos?|faco|fazer|olh\w*|acompanh\w*|copi\w*|iguala\w*|cobr\w*)\b/.test(t)],
  ["promocao-abaixo", (t) => NUMERO_DE_PROMOCAO.test(t) && /\b(ativ[ao]s?|ja (esta|estou|estamos|entr\w*)|que (esta|estou|estamos))\b/.test(t) && /\b(abaixo|menos|menor)\b/.test(t) && /\b(tir\w*|sai\w*|cancel\w*|faco|fazer|deix(o|a|ar))\b/.test(t)],
  ["menor-preco", (t) => /\b(como|formula|conta)\b.*\b(calcul\w*|faco|fazer|sei|saber|do|para|pra|descubr\w*)\b.*\b(menor|minimo) preco\b|\b(como|formula|conta)\b.*\bpreco (minimo|menor)\b/.test(t)],
  ["mudar-preco", (t) => !NUMERO_DE_PROMOCAO.test(t) && (/\b(posso|devo|quando|como|vale a pena)\b.*\b(mud\w*|sub\w*|baix\w*|aument\w*|alter\w*|diminu\w*|mex\w*|troc\w*)\b.*\bprecos?\b/.test(t) || /^(eu )?(mudo|subo|baixo|aumento|diminuo|mexo no)( o)? precos?\b/.test(t))],
  ["venda-caiu", (t) => (/\b(vendas?|loja|faturamento)\b.*\b(ca(iu|iram|indo|i)|diminu\w*|parou|pararam|fracas?|despenc\w*)\b|\b(ca(iu|iram)|diminu(iu|iram)) (as |a )?vendas?\b|\bvend(eu|emos|endo) (muito )?(pouco|menos)\b/.test(t)) && /\b(o que|oque|por ?que|faco|fazer|olh\w*|e agora|como)\b/.test(t)],

  // Ads e estoque.
  ["campanha-nova", (t) => (/\b(roas|verbas?|orcamento)\b/.test(t) && /\b(qual|quanto)\b/.test(t) && /\b(para|pra) comec\w*|\bprodutos? nov[ao]s?\b/.test(t) && !/\b(aparec\w*|cliques?|gast\w*|vend\w*|sub\w*|baix\w*|aument\w*)\b/.test(t)) || /\b(campanhas? nov[ao]s?|nov[ao]s? campanhas?|(criar|criei|comec\w*|abrir|inici\w*|montar) (uma |a )?campanha)\b/.test(t) && (/\b(roas|verbas?|orcamento|quanto|qual|comec\w*|como)\b/.test(t)) && !/\b(aparec\w*|cliques?|gast\w*|vend\w*|margem|ja tem|dias)\b/.test(t)],
  ["contagem-diferente", (t) => /\b(cont(ou|ei|aram|agem)|achou|achei|prateleira|estoque de casa)\b.*\b(diferente|a menos|menos|so \d+|nao bat\w*|nao achou)\b/.test(t) && /\b(sistema|dash|estoque|contagem|envio|contou|contaram|contei)\b/.test(t)],
  ["comprar", (t) => /\b(quando|quantos dias|com quanto)\b.*\b(compr(o|ar|amos)|ped(ir|o|imos) (para |pro |ao |mais)?|fornecedor\w*)\b/.test(t) && !/\bcheg\w*|\bclient\w*/.test(t)],
];

/**
 * A regra que responde esta frase, ou `null`. `t` já vem sem acento e minúscula. `preco` e
 * `margem`: ela deu o número, e aí quem responde é a conta.
 */
export function regraDaLoja(t: string, p: { preco: boolean; doProduto: boolean; /** Ela falou de um dia, ou do Ads: a conta daquele dia explica melhor. */ outraConta: boolean; /** Fala de ROAS, verba ou campanha. */ noAds: boolean }): string | null {
  const id = PELA_ORDEM.find(([, bate]) => bate(t))?.[0] ?? null;
  if (!id) return null;
  if (p.preco && ["menor-preco", "mudar-preco", "promocao-abaixo"].includes(id)) return null;
  // Com o nome do produto a ficha dele explica mais que a regra geral.
  if (p.doProduto && ["menor-preco", "promocao-abaixo", "venda-caiu", "campanha-nova", "comprar"].includes(id)) return null;
  if (id === "venda-caiu" && p.outraConta) return null;
  // "Baixo o preço da tigela?": a conta dela diz até quanto dá.
  if (id === "mudar-preco" && ((p.doProduto && RE_DESCE.test(t)) || p.noAds)) return null;
  return id;
}

/** Reconhecidas pela frase inteira: palavra que o robô não conhece ("WhatsApp", "brinde") aqui não é um porém. */
export const REGRAS_DA_LOJA: ReadonlySet<string> = new Set(PELA_ORDEM.map(([id]) => id));
