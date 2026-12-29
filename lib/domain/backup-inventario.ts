/**
 * O que se perde se o banco sumir hoje.
 *
 * ─── POR QUE ISTO É CÓDIGO E NÃO UM DOCUMENTO ────────────────────────────
 *
 * Um documento de backup envelhece em silêncio: alguém cria uma coleção nova,
 * ninguém lembra de abrir o .md, e seis meses depois o backup cobre 11 de 14
 * coleções sem que nada tenha avisado.
 *
 * Aqui o inventário é uma estrutura, e o teste compara a lista com as
 * coleções declaradas em `firestore.rules`. Coleção nova sem decisão de
 * backup QUEBRA O TESTE — a decisão passa a ser obrigatória em vez de
 * lembrada.
 *
 * ─── A CLASSIFICAÇÃO QUE IMPORTA ─────────────────────────────────────────
 *
 * Não é "importante / não importante". É de onde o dado voltaria:
 *
 *   irrecuperavel — só existe aqui. Foi digitado por uma pessoa ou é o
 *                   histórico do que aconteceu. Perdeu, acabou.
 *   rebuscavel    — o Mercado Livre é a fonte; dá pra sincronizar de novo,
 *                   pagando tempo e chamadas de API.
 *   efemero       — se perder, o app recria sozinho no uso normal.
 *
 * Só o primeiro grupo justifica RPO curto. Tratar os três do mesmo jeito é
 * como um backup fica caro demais pra rodar na frequência que precisaria.
 */

export type ClasseDeDado = "irrecuperavel" | "rebuscavel" | "efemero";

export type ItemDeBackup = {
  /** Nome da coleção, exatamente como em firestore.rules. */
  colecao: string;
  classe: ClasseDeDado;
  /** O que é, em uma linha. */
  conteudo: string;
  /** O que acontece com o app se este dado sumir. */
  perda: string;
};

export const INVENTARIO: readonly ItemDeBackup[] = [
  {
    colecao: "estoque",
    classe: "irrecuperavel",
    conteudo: "Produtos: custo médio, alíquota de imposto, faixas de vigência de custo, vínculo com o MLB.",
    perda:
      "O CMV vira zero e TODO lucro do app fica inflado. É o cadastro que " +
      "mais custou tempo humano e o único que nenhuma API devolve.",
  },
  {
    colecao: "estoque_movimentos",
    classe: "irrecuperavel",
    conteudo: "Entradas e ajustes de estoque, com o saldo anterior — o razão que reconstrói o custo médio.",
    perda:
      "Sem o razão, o custo médio atual não pode ser auditado nem recalculado: " +
      "o número continua lá, sem nada que explique como chegou nele.",
  },
  {
    colecao: "custos",
    classe: "irrecuperavel",
    conteudo: "Despesas cadastradas à mão: pró-labore, contador, aluguel, com vigência.",
    perda: "A DRE passa a mostrar resultado otimista, sem nenhum aviso de que faltam despesas.",
  },
  {
    colecao: "full_remessas",
    classe: "irrecuperavel",
    conteudo: "Custo das coletas pro Full informado manualmente.",
    perda:
      "O ML NÃO expõe esse valor pela API — foi por isso que ele é digitado. " +
      "Perdido, só voltaria conferindo envio por envio no painel do ML.",
  },
  {
    colecao: "full_envios_agendados",
    classe: "irrecuperavel",
    conteudo: "Envios agendados pro Full: produto, quantidade e dia combinado.",
    perda:
      "O ML não expõe o agendamento pela API. Perdido, as agências voltam a anunciar " +
      "unidades que já têm destino no Full, até alguém refazer a lista de cabeça.",
  },
  {
    colecao: "vendas_presenciais",
    classe: "irrecuperavel",
    conteudo: "Vendas do PDV (presencial): itens, preço cobrado, custo do dia, pagamento e cancelamentos.",
    perda:
      "Não existem em lugar nenhum fora daqui — não passam pelo ML nem têm nota. Perdidas, " +
      "o faturamento e o lucro do presencial somem dos números e as baixas do estoque ficam sem explicação.",
  },
  {
    colecao: "fin_contas",
    classe: "irrecuperavel",
    conteudo: "Financeiro (só o owner): contas acompanhadas e o saldo de abertura comprovado de cada uma.",
    perda: "Sem a abertura, nenhuma conta volta a ter saldo — só movimentação solta.",
  },
  {
    colecao: "fin_movimentos",
    classe: "irrecuperavel",
    conteudo: "Financeiro (só o owner): entradas, saídas, transferências e pagamentos registrados.",
    perda: "O que foi lançado à mão não existe em outro lugar; o caixa do período some.",
  },
  {
    colecao: "fin_obrigacoes",
    classe: "irrecuperavel",
    conteudo: "Financeiro (só o owner): contas a pagar, vencimentos e baixas parciais.",
    perda: "Some o que falta pagar e quando — vencimento perdido vira multa.",
  },
  {
    colecao: "fin_recorrencias",
    classe: "irrecuperavel",
    conteudo: "Financeiro (só o owner): despesas que se repetem todo mês.",
    perda: "As contas do mês seguinte deixam de aparecer sozinhas.",
  },
  {
    colecao: "fin_config",
    classe: "irrecuperavel",
    conteudo: "Financeiro (só o owner): ajustes da DRE Real (empréstimo, custos pagos por fora, receita de serviços) e a receita por mês.",
    perda: "Os ajustes foram digitados à mão: sem eles a DRE Real perde os juros e o imposto real fica baixo. A receita por mês se refaz dos pedidos.",
  },
  {
    colecao: "metas",
    classe: "irrecuperavel",
    conteudo: "Metas de faturamento e margem em vigor.",
    perda: "Todo indicador de progresso perde o denominador.",
  },
  {
    colecao: "metasHistorico",
    classe: "irrecuperavel",
    conteudo: "Metas de períodos passados — o que se prometeu, na época em que se prometeu.",
    perda:
      "Some a capacidade de dizer se um mês passado bateu a meta DAQUELE mês. " +
      "Recriar com a meta de hoje reescreveria o passado.",
  },
  {
    colecao: "controleAcesso",
    classe: "irrecuperavel",
    conteudo: "Quem entra e com que papel.",
    perda:
      "NINGUÉM entra — nem o dono. É a coleção que precisa voltar PRIMEIRO " +
      "numa restauração, porque sem ela não há como usar o app pra conferir o resto.",
  },
  {
    colecao: "controleAcessoMeta",
    classe: "irrecuperavel",
    conteudo: "Marca de que o bootstrap do primeiro owner já aconteceu.",
    perda:
      "Sem ela o bootstrap reabre. Não é perda de informação, é perda de " +
      "trava — e por isso volta junto com controleAcesso, nunca depois.",
  },
  {
    colecao: "tarefas",
    classe: "irrecuperavel",
    conteudo: "Tarefas da operação, abertas e concluídas.",
    perda: "O que estava combinado pra fazer.",
  },
  {
    colecao: "ads_alteracoes",
    classe: "irrecuperavel",
    conteudo: "Registro de mudanças feitas em campanha e quando.",
    perda:
      "Some a única forma de ligar uma virada no ROAS à mudança que a causou. " +
      "O ML não guarda esse histórico pra gente.",
  },
  {
    colecao: "auditLog",
    classe: "irrecuperavel",
    conteudo: "Trilha de quem fez o quê.",
    perda: "Uma trilha de auditoria restaurável a partir de outra coisa não seria uma trilha de auditoria.",
  },
  {
    colecao: "dias",
    classe: "irrecuperavel",
    conteudo: "Fechamento por dia, com anotação de contexto.",
    perda:
      "Os números se recalculam do ML; a ANOTAÇÃO do dia, não. É o único " +
      "lugar onde fica registrado por que um dia foi fora da curva.",
  },
  {
    colecao: "rascunho",
    classe: "irrecuperavel",
    conteudo: "Texto em edição ainda não publicado.",
    perda: "Trabalho em andamento de quem estava escrevendo.",
  },
  {
    colecao: "anuncios_novos",
    classe: "irrecuperavel",
    conteudo: "Anúncios em montagem na aba Criar anúncio: dados confirmados, textos, roteiro das imagens e preço.",
    perda: "O que a equipe confirmou e escreveu à mão antes de publicar. Depois de publicado, está no Mercado Livre.",
  },
  {
    colecao: "alertasDispensados",
    classe: "irrecuperavel",
    conteudo: "Alertas que alguém marcou como já tratados.",
    perda:
      "Não é grave, é irritante do jeito que faz abandonar o recurso: todo " +
      "alerta já resolvido volta de uma vez.",
  },
  {
    colecao: "usuarios",
    classe: "irrecuperavel",
    conteudo: "Preferências por usuário, sob usuarios/{uid}/preferences.",
    perda: "Cada pessoa reconfigura a tela dela.",
  },
  {
    colecao: "full_agenda_vigias",
    classe: "efemero",
    conteudo: "Envios do Full vigiados até o ML abrir data pra agendar, e o que o ML respondeu na última consulta.",
    perda: "Basta ligar a vigia de novo na aba Full com o número do envio.",
  },
  {
    colecao: "devolucoes_ml",
    classe: "efemero",
    conteudo: "Casos da aba Devoluções: categoria, dinheiro do Mercado Pago, frete de volta, custo do produto e a marca de avariado.",
    perda: "A aba relê o ML e o Mercado Pago no próximo \"Atualizar\"; só a marca manual de avariado se perde.",
  },
  {
    colecao: "ads_diario",
    classe: "irrecuperavel",
    conteudo: "Gasto, venda e lucro de cada campanha e anúncio, dia a dia, com o preço da manhã.",
    perda: "O ML só devolve 90 dias de Ads: o que é mais antigo que isso não volta, e o robô perde a comparação de antes e depois.",
  },
  {
    colecao: "ads_campanhas_foto",
    classe: "efemero",
    conteudo: "Última configuração lida de cada campanha de Ads (orçamento, ROAS, status, data da alteração).",
    perda: "A próxima leitura da aba Ads grava de novo; só a próxima alteração sai sem o valor de antes.",
  },
  {
    colecao: "trava_estoque",
    classe: "efemero",
    conteudo: "Trava de devolução: última quantidade lida de cada anúncio de agência e aumentos ainda sem explicação.",
    perda: "A próxima rodada grava as quantidades de novo; só se perde a atribuição de um aumento ainda sem dono.",
  },
  {
    colecao: "devolucoes_a_caminho",
    classe: "efemero",
    conteudo: "Devoluções a caminho: unidades, quanto o ML repôs, quanto a trava tirou e quanto o dono confirmou que chegou.",
    perda: "A lista se refaz a partir dos pedidos de depois de uma nova ativação; confirmações antigas se perdem (o auditLog guarda as mudanças no anúncio).",
  },
  {
    colecao: "full_entrada_avisos",
    classe: "efemero",
    conteudo: "O que já foi avisado sobre a entrada de cada envio no Full e a foto do estoque antes dela.",
    perda: "O envio em andamento pode avisar o início de novo; envios já terminados ficam calados.",
  },
  {
    colecao: "full_envios_ml",
    classe: "efemero",
    conteudo: "Envios pro Full como o painel do ML mostra (agenda, prazo de editar, recebido, custo da coleta), lidos pela extensão.",
    perda: "A extensão relê o painel do ML na próxima rodada.",
  },
  {
    colecao: "anuncios_novos_imagens",
    classe: "efemero",
    conteudo: "Fotos e imagens dos anúncios em montagem, em pedaços de até 900 KB.",
    perda: "A pessoa põe as fotos de novo e gera as imagens outra vez; as de anúncio publicado estão no Mercado Livre.",
  },
  {
    colecao: "anuncios_no_ar",
    classe: "efemero",
    conteudo: "Resultado da conferência das descrições no ar, e o texto de antes de cada descrição trocada pelo Dash.",
    perda: "Conferir de novo refaz a lista. O que se perde é o botão de voltar ao texto antigo.",
  },
  {
    colecao: "ia_config",
    classe: "efemero",
    conteudo: "Chave da OpenAI (cifrada), limite de gasto e o contador de uso de cada mês.",
    perda: "O dono cola a chave de novo; o contador do mês recomeça e a fatura certa continua no painel da OpenAI.",
  },
  {
    colecao: "robo_config",
    classe: "irrecuperavel",
    conteudo: "O que o dono ensinou ao robô, as dúvidas da equipe com as respostas, e o frete de cada faixa de preço.",
    perda: "O robô volta a saber só as regras escritas: tudo que o dono respondeu tem que ser ensinado de novo. O frete se refaz sozinho.",
  },
  {
    colecao: "provas_treinamento",
    classe: "irrecuperavel",
    conteudo: "As provas do treinamento da equipe, com as respostas e a nota de quem fez.",
    perda: "As questões têm que ser criadas de novo, e a nota de quem já fez se perde.",
  },
  {
    colecao: "senhas_cofre",
    classe: "efemero",
    conteudo: "Cópia cifrada das senhas de acesso, pro \"Ver senha\" da aba Acesso.",
    perda: "O \"Ver senha\" fica vazio até cada senha ser definida de novo; o login continua funcionando.",
  },
  {
    colecao: "ao_vivo",
    classe: "efemero",
    conteudo: "O sinal da última venda, que a barra ao vivo escuta pra somar na hora.",
    perda: "Nada — a próxima venda escreve outro, e a barra continua relendo o ML.",
  },
  {
    colecao: "notification_events",
    classe: "efemero",
    conteudo: "Fila e histórico de eventos de notificação já entregues.",
    perda: "Nada operacional — o histórico de avisos já lidos.",
  },
  {
    colecao: "notification_events_publico",
    classe: "efemero",
    conteudo: "A versão sem dado financeiro dos mesmos eventos, pra quem não vê custo nem margem.",
    perda: "Nada operacional — some junto com notification_events e pelo mesmo motivo.",
  },
  {
    colecao: "notification_feed",
    classe: "efemero",
    conteudo: "O feed de avisos direcionados de cada pessoa: tarefa atribuída, lembrete de prazo e testes.",
    perda: "Nada operacional — a tarefa em si está em tarefas; só o histórico do aviso se perde.",
  },
  {
    colecao: "notification_janelas",
    classe: "efemero",
    conteudo: "A janela de vendas rápidas em curso e as anteriores: quais vendas entraram em cada rajada.",
    perda: "Nada operacional — a próxima venda abre uma janela nova; só o resumo de uma rajada em andamento se perderia.",
  },
  {
    colecao: "notification_limites",
    classe: "efemero",
    conteudo: "Contadores de taxa das rotas de notificação (quantas atribuições de tarefa uma pessoa disparou na janela).",
    perda: "Nada — o contador recomeça do zero.",
  },
  {
    colecao: "notification_outbox",
    classe: "efemero",
    conteudo: "O que cada push agendado precisa pra ser enviado: payload completo, audiência e validade.",
    perda: "Nada operacional — avisos pendentes deixam de ser reenviados; o histórico está em notification_events.",
  },
  {
    colecao: "notification_entregas",
    classe: "efemero",
    conteudo: "O estado de entrega de cada aviso em cada aparelho (pendente, aceito, suprimido, vencido, falha).",
    perda: "Nada operacional — só o rastro de quem recebeu o quê; é apagado sozinho depois de 14 dias.",
  },
  {
    colecao: "notification_push_lapides",
    classe: "efemero",
    conteudo: "Memória mínima de cada push já entregue cuja fila foi limpa: identidade, datas e um resumo da entrega (N01).",
    perda: "Nada operacional — a validade contada do fato já impede reenviar evento antigo; perde-se só a auditoria de entregas limpas.",
  },
  {
    colecao: "widget_tokens",
    classe: "efemero",
    conteudo: "Hash dos códigos do widget do iPhone (Scriptable), com a pessoa e a empresa de cada um.",
    perda: "A pessoa gera outro código no painel ao vivo e cola o script de novo no Scriptable.",
  },
  {
    colecao: "pushTokens",
    classe: "efemero",
    conteudo: "Tokens de push por dispositivo.",
    perda: "O app registra de novo no próximo acesso de cada aparelho.",
  },
  {
    colecao: "ml_oauth_transacoes",
    classe: "efemero",
    conteudo: "State e verifier de autorizações em voo, com validade de minutos.",
    perda:
      "Nenhuma — e restaurar seria PIOR que perder: revive state já usado. " +
      "Esta coleção é excluída do backup de propósito.",
  },
  /**
   * ─── FUNDAÇÃO MULTI-TENANT (S01) — ainda não usada pelo app ────────────
   *
   * `tenants`/`members` existem só nas regras (firestore.rules), aditivas,
   * sem nenhuma rota ou tela escrevendo nelas ainda — ver
   * docs/saas/PROGRESSO.md. Classificadas já agora porque o teste logo
   * abaixo (`toda coleção de firestore.rules tem decisão de backup`) não
   * distingue "existe na regra" de "tem dado de verdade": a decisão
   * precisa existir ANTES da coleção começar a ser usada, não depois que
   * alguém notar que ela não está no backup.
   */
  {
    colecao: "tenants",
    classe: "irrecuperavel",
    conteudo: "Metadado do tenant: nome, plano, estado da assinatura.",
    perda: "A empresa perde a própria identidade no sistema — nome, plano, tudo que a distingue de outro tenant.",
  },
  {
    colecao: "members",
    classe: "irrecuperavel",
    conteudo: "Subcoleção de tenants/{id}: quem pertence ao tenant e com que papel — o controleAcesso multi-tenant.",
    perda: "NINGUÉM entra naquele tenant — mesma gravidade e mesma prioridade de restauração de controleAcesso hoje.",
  },
  {
    colecao: "memberships",
    classe: "irrecuperavel",
    conteudo: "Ponteiro reverso e-mail → tenantId, só lido pelo servidor (ver firestore.rules).",
    perda:
      "Tecnicamente reconstruível varrendo tenants/*/members/* inteiro, mas até existir uma " +
      "ferramenta que faça isso automaticamente, tratar como irrecuperável é o lado seguro do erro.",
  },
  {
    colecao: "connections",
    classe: "rebuscavel",
    conteudo: "Subcoleção de tenants/{id}: a conexão OAuth com o Mercado Livre (token de acesso/refresh, sellerId, siteId).",
    perda:
      "O tenant reconecta a conta ML (novo OAuth) — chato, não catastrófico. Diferente de " +
      "ml_oauth_transacoes (state de UMA autorização em voo, nunca restaurável), aqui o " +
      "token já emitido PODE continuar válido se restaurado — por isso não entra em NUNCA_RESTAURAR.",
  },
];

/** Coleções que NÃO devem ser restauradas nunca, mesmo se estiverem no dump. */
export const NUNCA_RESTAURAR: readonly string[] = ["ml_oauth_transacoes"];

/**
 * A ordem em que as coleções voltam.
 *
 * `controleAcesso` primeiro não é preferência: sem ela ninguém entra no app
 * pra conferir se a restauração deu certo. Uma restauração que termina com o
 * dono do lado de fora não terminou.
 */
export const ORDEM_DE_RESTAURACAO: readonly string[] = [
  "controleAcesso",
  "controleAcessoMeta",
  // Ainda não usadas pelo app (ver o comentário no INVENTARIO) — na ordem
  // certa desde já, pra não precisar lembrar disto quando a migração ligar
  // a fundação multi-tenant de verdade. tenants antes de members (a
  // subcoleção pressupõe o documento pai) e memberships por último (é só
  // um ponteiro pra members, reconstruível a partir dele).
  "tenants",
  "members",
  "memberships",
  "connections",
  "estoque",
  "estoque_movimentos",
  "custos",
  "full_remessas",
  "full_envios_agendados",
  "vendas_presenciais",
  "fin_contas",
  "fin_movimentos",
  "fin_obrigacoes",
  "fin_recorrencias",
  "fin_config",
  "metas",
  "metasHistorico",
  "dias",
  "ads_alteracoes",
  "ads_diario",
  "tarefas",
  "alertasDispensados",
  "rascunho",
  "anuncios_novos",
  "robo_config",
  "provas_treinamento",
  "usuarios",
  "auditLog",
];

export function classeDe(colecao: string): ClasseDeDado | null {
  return INVENTARIO.find((i) => i.colecao === colecao)?.classe ?? null;
}

/** O que precisa entrar no backup: tudo que não é efêmero. */
export function colecoesParaBackup(): string[] {
  return INVENTARIO.filter((i) => i.classe !== "efemero").map((i) => i.colecao);
}

export function podeRestaurar(colecao: string): boolean {
  return !NUNCA_RESTAURAR.includes(colecao);
}

/**
 * Onde o dump pode ser restaurado.
 *
 * ─── POR QUE ISTO É UMA FUNÇÃO E NÃO UM AVISO NO README ──────────────────
 *
 * "Uma cópia no mesmo banco não resolve todos os cenários de perda" — e o
 * cenário que ela não resolve é o mais provável de todos: não é o data center
 * pegar fogo, é um script de migração apagar a coleção errada. Uma cópia
 * dentro do mesmo projeto morre junto com o original.
 *
 * Restaurar POR CIMA do projeto de produção também é um cenário de perda: se
 * o dump estiver velho, a restauração apaga o que veio depois dele. Por isso
 * o destino padrão é outro projeto, e escrever em produção exige um sinal
 * explícito de quem está restaurando — não uma flag esquecida num script.
 */
export function avaliarDestino(args: {
  projetoDeOrigem: string;
  projetoDeDestino: string;
  confirmouProducao: boolean;
  /**
   * O destino é um emulador local?
   *
   * ─── POR QUE ISTO PRECISOU EXISTIR ────────────────────────────────────
   *
   * O ensaio no emulador usa o MESMO id de projeto de propósito: o id é o que
   * separa os dados dentro do emulador, e o app só encontra o que foi
   * restaurado se os dois combinarem.
   *
   * Só que a regra olhava o id e concluía "é produção" — recusando justamente
   * o ensaio, que é a coisa que ela existe pra viabilizar. Emulador não tem
   * produção pra proteger: nada nele sai da máquina.
   */
  emulador?: boolean;
}): { permitido: boolean; motivo: string } {
  if (!args.projetoDeDestino) {
    return { permitido: false, motivo: "destino_ausente" };
  }

  // Antes da comparação de id: o emulador é isolado por construção, e o id
  // igual ali é requisito, não risco.
  if (args.emulador) {
    return { permitido: true, motivo: "destino_emulador" };
  }
  if (args.projetoDeDestino !== args.projetoDeOrigem) {
    return { permitido: true, motivo: "destino_isolado" };
  }
  if (!args.confirmouProducao) {
    return { permitido: false, motivo: "producao_sem_confirmacao" };
  }
  return { permitido: true, motivo: "producao_confirmada" };
}

export function explicarDestino(motivo: string): string {
  if (motivo === "destino_emulador") {
    return "Destino é um emulador local — nada sai desta máquina, e o id igual ao de produção é requisito do ensaio.";
  }
  if (motivo === "destino_isolado") {
    return "Restaurando num projeto separado — o original fica intacto.";
  }
  if (motivo === "producao_confirmada") {
    return "Restaurando SOBRE a produção, com confirmação explícita. Tudo que foi criado depois do dump será sobrescrito.";
  }
  if (motivo === "producao_sem_confirmacao") {
    return "O destino é o mesmo projeto de origem. Restaurar aqui sobrescreve dados de produção — repita com --confirmar-producao se é isso mesmo.";
  }
  return "Nenhum projeto de destino foi informado.";
}

/**
 * Quantos dias de backup guardar.
 *
 * ─── O RACIOCÍNIO ───────────────────────────────────────────────────────
 *
 * A perda que a retenção precisa cobrir não é a que se descobre no mesmo dia
 * — essa o backup de ontem resolve. É a silenciosa: um custo médio corrompido
 * por importação errada só aparece quando alguém estranha a margem, e isso
 * leva semanas.
 *
 * Por isso a escada: diários cobrem o acidente óbvio, e os mensais existem
 * pra poder voltar a um mês fechado depois de descobrir tarde. 12 mensais dão
 * um ano — o bastante pra comparar com o mesmo mês do ano anterior, que é
 * quando a diferença fica evidente.
 */
export const RETENCAO = {
  diarios: 14,
  semanais: 8,
  mensais: 12,
} as const;

/** Decide se um backup de certa data ainda deve ser guardado. */
export function manterBackup(args: {
  /** Idade do backup, em dias. */
  idadeEmDias: number;
  /** É o backup do último dia do mês? */
  fimDeMes: boolean;
  /** É de domingo? */
  fimDeSemana: boolean;
}): boolean {
  if (args.idadeEmDias <= RETENCAO.diarios) return true;
  if (args.fimDeMes && args.idadeEmDias <= RETENCAO.mensais * 31) return true;
  if (args.fimDeSemana && args.idadeEmDias <= RETENCAO.semanais * 7) return true;
  return false;
}
