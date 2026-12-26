/**
 * O que cada papel pode fazer — a matriz única de capacidades.
 *
 * ─── POR QUE ISTO PRECISOU EXISTIR ──────────────────────────────────────
 *
 * O portão das APIs (`lib/api-auth.ts`) tinha só dois papéis: `owner` e
 * `user`. Qualquer papel diferente de owner virava `user`, e com isso a
 * restrição de `member` — que existe justamente pra NÃO ver custo, margem,
 * preço e estoque — sumia no servidor.
 *
 * O efeito era concreto: as regras do Firestore barravam o member de ler a
 * coleção `custos` pelo SDK, mas `/api/ml/metrics` respondia a ele o
 * faturamento, o CMV, a margem e o detalhe de despesas — porque ali o papel
 * já tinha sido achatado. Esconder no frontend não resolve: a resposta da API
 * é pública pra quem tem o token.
 *
 * ─── POR QUE PURO, E SEPARADO DO PORTÃO ─────────────────────────────────
 *
 * A mesma decisão precisa valer em três lugares: o portão das APIs, as regras
 * do Firestore e a navegação da interface. Com três cópias, elas divergem — e
 * divergência aqui é vazamento, não inconveniência. Aqui fica a regra; os
 * outros dois a espelham, e o teste trava o espelho.
 */

import { papelDe, type AccessEntry, type Papel, type PermissionTab } from "./types";

export type Capacidade =
  /** O resultado consolidado: Dashboard e notificações. Todo autorizado tem. */
  | "ver_resumo"
  /** Estoque, pedidos, Full, Ads, metas, tarefas — o dia a dia da operação. */
  | "ver_operacao"
  /** Custo, margem, preço, DRE — o núcleo do negócio. */
  | "ver_financeiro"
  | "editar_custos"
  | "editar_metas"
  | "editar_estoque"
  | "editar_ads"
  /** Integração com o ML, usuários, rotinas, diagnósticos e backup. */
  | "administrar"
  /**
   * Financeiro PRIVADO (extratos, recebíveis, contas a pagar do módulo
   * Financeiro): só o owner. Não é o `ver_financeiro`, que o Sócio também tem
   * (DRE, custos) — reaproveitar aquele abriria o caixa pro Sócio.
   */
  | "ver_financeiro_privado"
  /**
   * Etiquetas: converter, marcar a sigla e tirar a lista de separação. O
   * Colaborador usa (é quem separa) sem ganhar operação, financeiro nem
   * catálogo; o Sócio também (pedido do dono em 18/11/2026).
   */
  | "usar_etiquetas"
  /**
   * Atendimento: ler perguntas e mensagens pós-venda de compradores e
   * RESPONDER pelo app — a resposta sai pela API oficial, em nome da loja, e
   * é pública (pergunta) ou vai direto ao comprador (mensagem). Liberado a
   * TODOS os papéis, e principalmente à Colaboradora (decisão do dono em
   * 08/12/2026): atender é trabalho do time inteiro. Continua sendo uma
   * capacidade própria pra poder ser restringida sem caçar `if` pelo código.
   */
  | "atender_clientes"
  /**
   * Criar anúncio: montar o rascunho (fotos, ficha, textos, imagens). A equipe
   * monta sem ver custo, margem nem preço (decisão do dono em 25/12/2026).
   */
  | "criar_anuncio"
  /** Mandar o anúncio pro Mercado Livre e mudar descrição que está no ar: só o owner. */
  | "publicar_anuncio";

/** As capacidades de edição, e a aba que cada uma libera. */
const EDICAO: Record<string, PermissionTab> = {
  editar_custos: "custos",
  editar_metas: "metas",
  editar_estoque: "estoque",
  editar_ads: "ads",
};

/**
 * Este papel tem esta capacidade?
 *
 * @param permissoesEdicao abas que o dono liberou pra este partner. Ignorado
 *   pro owner (edita tudo) e pro member — uma conta rebaixada a member pode
 *   ter a lista sobrando de quando era partner, e o PAPEL manda sobre ela.
 *   Essa precedência é a mesma de `podeEditar` em firestore.rules.
 */
export function podeCapacidade(
  papel: Papel,
  permissoesEdicao: PermissionTab[] | undefined,
  cap: Capacidade,
): boolean {
  if (papel === "owner") return true;
  // Todo mundo do time atende — ver o comentário da capacidade.
  if (cap === "atender_clientes") return true;
  // Exclusivo do owner — nenhuma lista de permissões abre.
  if (cap === "ver_financeiro_privado" || cap === "publicar_anuncio") return false;
  if (cap === "criar_anuncio") return papel === "equipe" || papel === "partner";
  if (cap === "usar_etiquetas") {
    if (papel === "equipe") return true;
    if (papel === "partner") return true;
    return false;
  }

  if (papel === "member") {
    // O ponto inteiro do papel: só o resultado, nada do núcleo do negócio.
    return cap === "ver_resumo";
  }

  // Equipe (funcionário) não tem NENHUMA capacidade da operação nem do
  // resultado: só as próprias tarefas, que a regra do Firestore libera direto
  // (assignedTo == e-mail). As rotas sem capacidade (vincular push, diretório)
  // continuam abertas a qualquer acesso, e é o que o app /tarefas usa.
  if (papel === "equipe") return false;

  // partner
  if (cap === "administrar") return false;
  if (cap === "ver_resumo" || cap === "ver_operacao" || cap === "ver_financeiro") return true;

  const aba = EDICAO[cap];
  return Boolean(aba && (permissoesEdicao ?? []).includes(aba));
}

/** A mesma decisão, partindo do documento de acesso como ele está gravado. */
export function podeCapacidadeDoRegistro(
  registro: Pick<AccessEntry, "role" | "permissoesEdicao"> | null | undefined,
  cap: Capacidade,
): boolean {
  if (!registro) return false;
  return podeCapacidade(papelDe(registro.role), registro.permissoesEdicao, cap);
}

/**
 * A capacidade mínima pra VER cada aba — o espelho de `podeVerAba`.
 *
 * Existe pra o portão da API poder exigir, numa linha, o mesmo que a
 * navegação já exige pra mostrar a aba.
 */
export function capacidadeDaAba(aba: string): Capacidade {
  if (aba === "acesso") return "administrar";
  if (aba === "financeiro") return "ver_financeiro_privado";
  if (aba === "etiquetas") return "usar_etiquetas";
  if (aba === "atendimento") return "atender_clientes";
  if (aba === "criar-anuncio") return "criar_anuncio";
  if (aba === "dashboard") return "ver_resumo";
  // PDV mostra custo e lucro de cada venda.
  if (aba === "dre" || aba === "devolucoes" || aba === "custos" || aba === "preco" || aba === "pdv") return "ver_financeiro";
  return "ver_operacao";
}
