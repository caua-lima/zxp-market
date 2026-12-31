/**
 * As regras do dono em palavras: o que o robô responde quando a pergunta é sobre a regra
 * ("quando eu subo o ROAS?"), o que aparece em "O que eu sei" e o que vai para a IA.
 *
 * O texto sai dos MESMOS números que decidem (regras-ads.ts): mudar a regra muda a
 * explicação junto, e as duas nunca discordam.
 */
import { DIAS_DE_APRENDIZADO } from "../ads-aprendizado";
import { MUDAR_ADS_PELO_DASH } from "../ads-mudar";
import { MINUTOS_DA_RESPOSTA, regrasDaLoja } from "./regras-da-loja";
import { REGRAS_FULL as F } from "./reposicao-full";
import { roasBR, verbaBR, type RegrasAds } from "./regras-ads";

export type AssuntoDaRegra = "ads" | "promocao" | "margem" | "estoque" | "vendas" | "clientes" | "financeiro" | "geral";
export type RegraEscrita = { id: string; assunto: AssuntoDaRegra; pergunta: string; resposta: string; /** Sem acento, minúsculas. */ termos: string[]; /** Explica uma palavra: só responde "o que é…" e "qual a diferença…". */ definicao?: true; /** Quem reconhece a pergunta é regras-da-loja.ts, pela frase. */ pelaFrase?: true };
export type MetasDoRobo = { liquida: number; bruta: number };

const pc = (fracao: number) => `${Math.round(fracao * 100)}%`;

export function regrasEscritas(r: RegrasAds, metas: MetasDoRobo, /** Quem pergunta ainda está em treinamento. */ emTreino = false): RegraEscrita[] {
  return [
    {
      id: "o-que-olhar", assunto: "ads", pergunta: "Que número eu olho no Ads?",
      termos: ["que numero", "qual numero", "o que olhar", "qual margem olho", "margem direta", "venda direta", "como analisar", "como analiso", "margem do anuncio inteiro", "analisar"],
      resposta: `A margem da venda direta da publicidade nos últimos ${r.dias} dias, contando hoje. Venda direta é a de quem clicou no anúncio e comprou aquele produto.\n\nA margem do anúncio inteiro não entra na decisão, nem a venda indireta: elas escondem a campanha que não se paga.${r.dias === r.espera ? `\n\nSão sempre ${r.dias} dias porque é o mesmo tempo que se espera depois de mudar o ROAS. Assim a conta fica toda com o ROAS novo.` : ""}`,
    },
    {
      id: "subir-roas", assunto: "ads", pergunta: "Quando eu subo o ROAS, e quanto?",
      termos: ["quando subir roas", "quando subo roas", "quanto subir", "quanto subo", "subir o roas", "aumentar o roas", "margem ruim", "margem baixa", "quando aumento o roas", "de quanto em quanto", "de uma vez", "subir mais de", "posso subir pontos"],
      resposta: `Quando a margem da venda direta dos últimos ${r.dias} dias está em ${r.margemRuim}% ou menos:\n\n• de ${r.margemApertada}% a ${r.margemRuim}%: sobe ${roasBR(r.subida.ruim)}\n• de 0% até ${r.margemApertada}%: sobe ${roasBR(r.subida.apertada)}\n• dando prejuízo: sobe ${roasBR(r.subida.prejuizo)}\n\nDepois de subir, espera ${r.espera} dias.\n\nSe ela também gasta ${pc(r.pertoDoLimite)} da verba do dia ou mais, a subida é forte: ${roasBR(r.subidaForte.ruim)} pontos de 0% a ${r.margemRuim}%, e ${roasBR(r.subidaForte.prejuizo)} dando prejuízo. A verba fica como está, e não precisa esperar os ${r.espera} dias: se no dia seguinte continuar assim, sobe de novo.`,
    },
    {
      id: "nao-mexer", assunto: "ads", pergunta: "Quando eu não mexo na campanha?",
      termos: ["quando nao mexer", "quando nao mexo", "nao mexer", "deixar como esta", "margem boa", "so acompanhar", "acompanhar"],
      resposta: `Quando a margem da venda direta está acima de ${r.margemRuim}% e até ${r.margemBoa}%. Só acompanha e olha de novo na próxima análise.`,
    },
    {
      id: "baixar-roas", assunto: "ads", pergunta: "Quando eu baixo o ROAS?",
      termos: ["quando baixar roas", "quando baixo roas", "baixar o roas", "diminuir o roas", "reduzir o roas", "soltar", "vender mais", "escalar"],
      resposta: `Em dois casos:\n\n• Margem da venda direta de ${r.margemComFolga}% ou mais, com ${r.vendasParaSoltar} vendas ou mais em ${r.dias} dias e sem bater no limite da verba: baixa ${roasBR(r.descida)} para o anúncio aparecer mais. Com menos folga ou menos venda, mantém: o ganho é pequeno e o aprendizado recomeça. Se a baixa anterior não trouxe mais lucro por dia, também mantém. Não precisa guardar estoque: só não mexe quando ele está acabando. Se a margem cair para ${r.margemRuim}% ou menos, volta.\n• Produto novo, nos primeiros ${r.diasDeProdutoNovo} dias, que quase não aparece: baixa ${roasBR(r.descida)}.`,
    },
    {
      id: "subir-verba", assunto: "ads", pergunta: "Quando eu aumento a verba?",
      termos: ["quando aumentar verba", "quando aumento a verba", "aumentar a verba", "subir a verba", "aumentar o orcamento", "subir orcamento", "limite do dia", "bateu no limite", "verba acabou", "orcamento", "verba ideal", "qual verba"],
      resposta: `Quando a margem da venda direta passa de ${r.margemBoa}% e a campanha gasta quase toda a verba do dia (${pc(r.bateNoLimite)} ou mais). Aí é a verba que está segurando: aumenta ${verbaBR(r.passoDaVerba)} por dia e espera ${r.esperaBoa} dias. Se a verba já é de ${verbaBR(r.verbaGrande)} ou mais, aumenta ${verbaBR(r.passoDaVerbaGrande)}.\n\nCom margem de ${r.margemBoa}% ou menos, não aumenta. Sem bater no limite, a verba não muda nada: com margem de ${r.margemComFolga}% ou mais, é o ROAS que baixa ${roasBR(r.descida)}.`,
    },
    {
      id: "cortar-verba", assunto: "ads", pergunta: "Quando eu corto a verba?",
      termos: ["quando cortar verba", "quando corto a verba", "cortar a verba", "baixar a verba", "diminuir a verba", "reduzir a verba", "baixar orcamento", "diminuir orcamento"],
      resposta: `Só em um caso: a margem da venda direta está em ${r.margemRuim}% ou menos e o ROAS já está em ${roasBR(r.roasMaximo)}, o máximo do Mercado Livre. Aí baixa a verba para menos do que ela gasta por dia. Só assim o corte faz efeito.\n\nFora disso, o certo é subir o ROAS e deixar a verba como está. Se ela gasta ${pc(r.pertoDoLimite)} da verba ou mais, a subida é forte: ${roasBR(r.subidaForte.ruim)} pontos, ou ${roasBR(r.subidaForte.prejuizo)} dando prejuízo.`,
    },
    {
      id: "esperar", assunto: "ads", pergunta: "Quantos dias eu espero depois de mexer?",
      termos: ["quantos dias", "quanto tempo", "quando mexer de novo", "esperar", "espero", "depois de mexer", "mexer de novo", "mexo de novo"],
      resposta: `Depende da margem da venda direta:\n\n• ${r.margemBoa}% ou menos: ${r.espera} dias inteiros, para os números serem todos com o ROAS novo\n• acima de ${r.margemBoa}%: ${r.esperaBoa} dias, até sair o selo “Aprendendo” do Mercado Livre. Está dando lucro, então não tem pressa\n\nA exceção: margem em ${r.margemRuim}% ou menos e gasto de ${pc(r.pertoDoLimite)} da verba ou mais. Aí sobe o ROAS de novo no dia seguinte, sem esperar.`,
    },
    {
      id: "aprendizado", assunto: "ads", pergunta: "O que é a campanha “Aprendendo”?",
      termos: ["aprendendo", "aprendizado", "fase de aprendizado", "estabilizar", "campanha aprendendo"],
      resposta: `É o Mercado Livre se ajustando depois de uma mudança. Ele leva ${DIAS_DE_APRENDIZADO} dias, e o selo “Aprendendo” conta os dias que faltam.\n\nCom margem acima de ${r.margemBoa}%, espere o selo sair. Com menos que isso a espera é de ${r.espera} dias inteiros, contados da hora da mudança: depois deles pode seguir a regra, mesmo com o selo ainda na campanha.`,
    },
    {
      id: "rotina", assunto: "ads", pergunta: "Quantas vezes por dia eu olho o Ads?",
      termos: ["quantas vezes", "vezes por dia", "que horas", "todo dia", "todos os dias", "olhar todo dia", "quando olho de novo", "de quanto em quanto tempo"],
      resposta: `Uma vez por dia. A conta é sempre dos últimos ${r.dias} dias, então a lista muda todo dia.\n\nFicou um dia sem olhar? Siga a lista de hoje.\n\nPode mexer no mesmo dia em todas que a lista mandar. Campanha em que você mexeu só volta para a lista depois de ${r.espera} dias, ou ${r.esperaBoa} se a margem está boa.`,
    },
    {
      id: "sem-venda", assunto: "ads", pergunta: "Gastou e não vendeu nada. O que eu faço?",
      termos: ["nao vendeu", "nao vende", "sem venda", "sem vender", "nenhuma venda", "gastou e nao", "zero venda", "so gasta", "nao vendeu nada"],
      resposta: `Compara o gasto dos ${r.dias} dias com o que 1 venda desse produto deixa antes do Ads.\n\n• O gasto passou disso: sobe o ROAS em ${roasBR(r.subida.prejuizo)}.\n• Ainda não passou: espera, uma venda ainda paga o que foi gasto.`,
    },
    {
      id: "nao-aparece", assunto: "ads", pergunta: "A campanha quase não aparece. O que eu faço?",
      termos: ["nao aparece", "quase nao aparece", "sem clique", "poucos cliques", "nao gasta", "sem impressao", "parada", "nao roda", "produto novo"],
      resposta: `Depende da idade do produto. Quase não aparece é ter menos de ${r.poucosCliques} cliques em ${r.dias} dias.\n\n• Produto novo, nos primeiros ${r.diasDeProdutoNovo} dias: baixa o ROAS em ${roasBR(r.descida)}, porque ele precisa aparecer para começar a vender.\n• Produto antigo: deixa como está.`,
    },
    {
      id: "pausar", assunto: "ads", pergunta: "Quando eu pauso uma campanha?",
      termos: ["quando pausar", "quando pauso", "pausar", "desligar", "parar campanha", "tirar do ar", "desativar", "acabou o estoque", "sem estoque"],
      resposta: `Você não pausa.\n\n• Margem ruim: sobe o ROAS.\n• Estoque acabando: tira da promoção, deixa no preço cheio e o Ads continua ligado.\n• Estoque já acabou: o Mercado Livre para o anúncio sozinho, e a campanha volta junto com o estoque.\n\nSe achar que é caso de pausar, fale com o Cauã.`,
    },
    {
      id: "estoque-acabando", assunto: "promocao", pergunta: "O estoque está acabando. O que eu faço?",
      termos: ["estoque acabando", "acabando o estoque", "estoque baixo", "pouco estoque", "poucas unidades", "vai acabar", "preco cheio", "deixar no preco cheio", "tirar da promocao", "tiro da promocao", "sair da promocao", "voltar para a promocao"],
      resposta: `Acabando é ter menos de ${r.estoqueAcabando} dias de venda no canal (Full ou agências) e nada chegando antes de acabar.\n\n• Tire da promoção e deixe no preço cheio.\n• Deixe o Ads ligado, sem mexer no ROAS nem na verba.\n\nSe vender no preço cheio, a margem é bem alta. Se não vender, o estoque dura até chegar mais.\n\nQuando o estoque novo já estiver à venda, ele pode voltar para uma promoção que deixe ${metas.liquida}% ou mais.`,
    },
    {
      id: "vendas-de-ontem", assunto: "ads", pergunta: "As vendas de ontem ainda não entraram. Posso mexer?",
      termos: ["ontem nao entrou", "ontem nao entraram", "ainda nao entrou", "ainda nao entraram", "faltando ontem", "faltam vendas ontem", "sem as vendas de ontem", "consolidar"],
      resposta: "Se a margem está ruim, ainda não. O gasto de ontem já está na conta e a venda não, então ela parece pior do que é. Olhe de novo mais tarde, no mesmo dia.",
    },
    {
      id: "reativar", assunto: "ads", pergunta: "Posso ativar uma campanha pausada?",
      termos: ["ativar", "reativar", "despausar", "ligar de novo", "voltar campanha", "pausada", "campanha pausada"],
      resposta: "Só depois de falar com o Cauã. Se ela foi pausada, teve um motivo.\n\nSe foi por falta de estoque e ele já chegou, diga isso para ele. O produto já pode voltar para uma promoção que deixe " + metas.liquida + "% ou mais.",
    },
    {
      id: "promocao", assunto: "promocao", pergunta: "Quando eu entro numa promoção?",
      termos: ["entrar promocao", "entrar na promocao", "quando entrar", "quando entro", "promocao", "promocoes", "oferta", "oferta relampago", "aceitar promocao", "participar", "cupom", "desconto"],
      resposta: `Quando a margem fica em ${metas.liquida}% ou mais com o preço da promoção, depois da tarifa, do envio, do custo e do imposto. Abaixo de ${metas.liquida}%, não entra: nem por pouco, nem quando o Mercado Livre paga parte.\n\nTem mais de uma boa? Entre na que deixa mais. Se é a loja que escolhe o preço, comece mais perto do maior e só desça se não vender.\n\nCom o estoque acabando e nada chegando a tempo, também não: fica no preço cheio.\n\nCupom fica fora dessa conta.`,
    },
    {
      id: "tarifa", assunto: "promocao", pergunta: "Por que a tarifa do Mercado Livre muda?",
      termos: ["tarifa do ml", "tarifa mudou", "tarifa subiu", "taxa do mercado livre", "taxa subiu", "comissao subiu"],
      resposta: `Quase sempre é promoção. Em algumas, o Mercado Livre paga parte do desconto, e faz isso cobrando menos tarifa. Enquanto ela vale, sobra mais em cada venda.\n\nQuando acaba, a tarifa volta ao normal e a margem cai com o mesmo preço. Não é culpa do ROAS.\n\nSe foi isso, veja se tem outra promoção que deixa ${metas.liquida}% ou mais.`,
    },
    {
      id: "metas-de-margem", assunto: "margem", pergunta: "Qual margem é boa?",
      termos: ["qual margem boa", "margem boa", "meta de margem", "margem minima", "margem bruta", "margem liquida", "diferenca margem", "margem ideal"],
      resposta: `São duas margens, e elas não se misturam:\n\n• Bruta, na aba Pedidos, antes do Ads: a meta é ${metas.bruta}%.\n• Líquida, no Dashboard, no Ads e nas promoções, depois do Ads: a meta é ${metas.liquida}%.\n\nAs duas já descontam a tarifa, o envio, o custo do produto e o imposto.`,
    },
    {
      id: "margem-do-mes", assunto: "margem", pergunta: "Onde eu vejo a margem do mês?",
      termos: ["margem do mes", "lucro do mes", "resultado do mes", "margem da semana", "vendas do mes"],
      resposta: "No Dashboard: escolha o período no alto da tela.\n\nEu explico um dia de cada vez. Pergunte de hoje, de ontem ou de uma data, como 12/03.",
    },
    {
      id: "roas-ideal", assunto: "ads", pergunta: "Qual é o ROAS ideal?",
      termos: ["roas ideal", "roas bom", "roas certo", "roas minimo", "roas maximo", "maximo de roas", "qual roas", "melhor roas"],
      resposta: `Não tem um número que sirva para todas. O ROAS certo é o que deixa a campanha com mais de ${r.margemRuim}% de margem na venda direta, e isso muda de produto para produto.\n\nPor isso quem decide é a margem dos últimos ${r.dias} dias:\n\n• ${r.margemRuim}% ou menos: sobe o ROAS\n• de ${r.margemRuim}% a ${r.margemBoa}%: não mexe\n• acima de ${r.margemBoa}%: pode baixar\n\nO máximo que o Mercado Livre aceita é ${roasBR(r.roasMaximo)}. Chegou nele e a margem continua ruim: corta a verba.\n\nPara saber o de uma campanha, pergunte com o nome dela: qual o melhor ROAS da campanha tal? Eu olho o que já deu certo nela.`,
    },
    {
      id: "outros-numeros", assunto: "ads", pergunta: "O CPC, o CTR ou a conversão mudou. O que eu faço?",
      termos: ["cpc alto", "cpc caro", "ctr baixo", "conversao baixa", "conversao caiu", "cpc subiu"],
      resposta: `Nenhum deles decide sozinho. Quem decide é a margem da venda direta dos últimos ${r.dias} dias: com ${r.margemRuim}% ou menos, sobe o ROAS.\n\nEles explicam por que a margem mudou. Pergunte com o nome da campanha: por que a margem dela caiu?`,
    },
    {
      id: "como-mudar", assunto: "ads", pergunta: "Onde eu mudo o ROAS e a verba no Mercado Livre?",
      termos: ["como mudar o roas", "onde muda o roas", "onde mudar a verba", "como mexer na campanha", "onde fica o roas"],
      resposta: "Na Central de vendedores, abra Publicidade e toque em Ir para campanhas. Na linha da campanha:\n\n• ROAS: toque no lápis ao lado do ROAS Objetivo\n• Verba: toque no lápis ao lado do Orçamento diário\n\nEu vejo a mudança sozinho. Se não aparecer, toque em Atualizar daqui a pouco.",
    },
    {
      id: "grupos-da-lista", assunto: "ads", definicao: true, pergunta: "O que quer dizer “Mexer agora”, “Esperar” e “Não mexer”?",
      termos: ["mexer agora", "esperar", "conferir antes", "nao mexer", "grupos da lista"],
      resposta: `É o que a regra manda para cada campanha hoje.\n\n• Mexer agora: mude hoje. A ficha diz o quê e para quanto\n• Esperar: ainda não é hora. Ela foi mudada há menos de ${r.espera} dias (${r.esperaBoa} se a margem está boa), ou falta chegar estoque ou venda\n• Conferir antes: falta um dado, ou é assunto do Cauã. A ficha diz qual\n• Não mexer: está como tem que estar. Só acompanhe`,
    },
    {
      id: "o-que-e-roas", assunto: "ads", definicao: true, pergunta: "O que é ROAS?",
      termos: ["roas", "roas objetivo"],
      resposta: "É quanto a publicidade vendeu para cada R$ 1 gasto. ROAS 10 são R$ 10 de venda para cada R$ 1.\n\nO ROAS objetivo é o que a gente pede na campanha. Mais alto, ela aparece menos e gasta menos. Mais baixo, ela aparece mais e gasta mais.\n\nROAS alto não quer dizer lucro. Quem diz isso é a margem da venda direta.",
    },
    {
      id: "acos-e-tacos", assunto: "ads", definicao: true, pergunta: "O que é ACOS e TACOS?",
      termos: ["acos", "tacos"],
      resposta: "ACOS é o gasto da publicidade dividido pela venda que veio dela. TACOS é o gasto dividido por toda a venda da loja. Nos dois, menor é melhor.\n\nPara decidir numa campanha, o que vale é a margem da venda direta.",
    },
    {
      id: "roas-do-ml", assunto: "ads", definicao: true, pergunta: "Por que o ROAS daqui é diferente do Mercado Livre?",
      termos: ["roas mercado livre", "roas ml", "roas painel", "venda indireta", "venda atribuida", "roas daqui"],
      resposta: "O Mercado Livre soma a venda direta com a indireta, que é quando a pessoa clica num anúncio e compra outro produto da loja. Aqui só entra a venda direta, por isso o ROAS daqui é menor.",
    },
    {
      id: "cliques-e-conversao", assunto: "ads", definicao: true, pergunta: "O que são CTR, CPC e conversão?",
      termos: ["ctr", "cpc", "conversao", "impressao", "impressoes"],
      resposta: "• Impressão: cada vez que o anúncio aparece.\n• CTR: de cada 100 vezes que ele aparece, quantas viram clique.\n• CPC: quanto custa cada clique.\n• Conversão: de cada 100 cliques, quantos viram venda.",
    },
    {
      id: "reposicao-full", assunto: "estoque", pergunta: "Quando eu mando produto para o Full, e quanto?",
      termos: ["agendar coleta", "mandar para o full", "repor o full", "coleta do full"],
      resposta: `Quando o estoque no Full dá para ${F.coletar} dias ou menos, agende a coleta. Conta o que já está a caminho.\n\n• Quanto: o bastante para ter ${F.alvo} dias de venda quando chegar. Entre agendar e ficar à venda, conto ${F.chegada} dias\n• Quem vai junto: na mesma coleta, os que têm até ${F.juntar} dias\n• O que fica em casa: ${F.reserva} dias de venda das agências\n• Não tem em casa: é compra, e compra é com o Cauã\n\nEu faço a conta: pergunte o que mandar para o Full.`,
    },
    {
      id: "reclamacao", assunto: "clientes", pergunta: "Chegou uma reclamação. O que eu faço?",
      termos: ["chegou reclamacao", "abriram reclamacao", "responder reclamacao"],
      resposta: "Mostre para o Cauã no mesmo dia, antes de responder. Reclamação pesa na reputação da loja.\n\n1. Abra a reclamação e leia o que o cliente pediu\n2. Mande para o Cauã, com o prazo que o Mercado Livre deu e a saída que você faria\n3. Só responda depois de falar com ele\n\nA saída certa é a que resolve para o cliente e dá o menor prejuízo. Se o Mercado Livre pagar do bolso dele, o custo é zero.",
    },
    {
      id: "responder-cliente", assunto: "clientes", pergunta: "Como eu respondo um cliente?",
      termos: ["responder cliente", "responder pergunta", "responder mensagem"],
      resposta: `Na aba Atendimento do Dash. Toque na pergunta ou na mensagem, escreva e envie. Comece pelas mais antigas.\n\n• Pergunta: em até ${MINUTOS_DA_RESPOSTA} minutos, e só o que está no anúncio. Cada uma aceita uma resposta só: se não sabe, pergunte para o Cauã antes de responder\n• Mensagem de quem já comprou: dúvida simples, responda. Problema ou desconto, fale com ele primeiro\n• Reclamação: mostre para ele antes de responder`,
    },
    {
      id: "o-que-sei", assunto: "geral", pergunta: "O que você sabe responder?",
      termos: ["o que voce sabe", "o que voce faz", "o que voce responde", "para que voce serve", "como voce funciona", "como funciona o robo", "o que perguntar", "me ajuda", "quem e voce", "voce e o caua", "voce e robo"],
      resposta: "O dia da loja, do jeito que o Cauã decide:\n\n• Por onde começar: o que está pendente em cada assunto, na ordem dele.\n• Clientes: quem espera resposta, e o que fazer numa reclamação.\n• Ads: o que fazer em cada campanha, com os números dos últimos 5 dias.\n• O que já deu certo: o resultado de cada mudança de ROAS e de verba, e por que a margem de uma campanha mudou.\n• Promoções: entrar, sair ou não mexer, e por qual preço ainda vale.\n• Margem do dia: por que caiu ou subiu, e em qual produto.\n• Full: o que mandar, quanto e quando.\n• Meta, reputação e as suas tarefas.\n• Financeiro: como lançar despesa e registrar pagamento.\n\nTambém digo quanto tem no estoque e como usar o Dash. O que eu não sei, pergunto para o Cauã e aprendo.",
    },
    {
      id: "confiar", assunto: "geral", pergunta: "Posso confiar no robô?",
      termos: ["posso confiar", "confiar em voce", "voce erra", "voce pode errar", "caua concorda", "caua faria isso", "e isso que o caua faz"],
      resposta: "No Ads, nas promoções, na margem do dia e no Full, sim: a resposta sai das regras que o Cauã ditou e dos números de agora.\n\nO que ele não ditou eu não decido: digo que não sei e pergunto para ele.\n\nSe uma resposta parecer estranha, não mexa e mande para ele.",
    },
    {
      id: "quem-mexe", assunto: "geral", pergunta: "O robô muda a campanha sozinho?",
      termos: ["voce mexe sozinho", "voce muda sozinho", "robo mexe", "robo muda", "mexe pra mim", "faz pra mim", "como mudo o roas", "como mudar o roas", "como mudo a verba", "mudar roas pelo dash", "aplicar sugestao", "como aplico", "desfazer mudanca"],
      resposta: !MUDAR_ADS_PELO_DASH ? "Não. Eu digo o que fazer e para quanto, e quem muda é você, no Mercado Livre.\n\nDepois eu vejo a mudança sozinho e conto os dias de espera."
        : "Sozinho, não. Eu digo para quanto, e você toca em Aplicar no Mercado Livre na sugestão. A campanha muda na hora, e eu confiro se ficou certo.\n\n• Várias de uma vez: Aplicar sugestões, no alto da aba Ads\n• Outro valor: Mudar, embaixo da verba da campanha\n• Voltar atrás: Desfazer, logo depois ou em Alterações de campanha\n\nDaqui só mudam o ROAS e a verba. Promoção, preço e pausar campanha continuam no Mercado Livre.",
    },
    {
      id: "autonomia", assunto: "geral", pergunta: "O que eu posso fazer sem falar com o Cauã?",
      termos: ["posso fazer sozinha", "preciso perguntar", "sem falar", "autonomia", "posso decidir", "falar com o caua", "permissao", "pedir autorizacao", "que posso fazer sozinha"],
      resposta: `${emTreino ? "Por enquanto você está em treinamento. Veja o que a regra manda e fale com o Cauã antes de mudar qualquer coisa. Quando o treinamento acabar, você faz sozinha." : "Tudo que a regra manda. Se o robô diz para fazer, pode fazer, sem pedir autorização."}\n\nO que está fora da regra é sempre com ele: compra, reclamação, desconto, devolução de dinheiro, preço cheio, dinheiro guardado e campanha nova ou pausada.\n\nRecomendação que aparece no Mercado Livre não é a regra: só faça se o robô mandar a mesma coisa.`,
    },
    ...regrasDaLoja(metas, { espera: r.espera, chegada: F.chegada }),
  ];
}
