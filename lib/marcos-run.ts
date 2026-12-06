import { log } from "@/lib/log";
import "server-only";
import { fetchML } from "@/lib/ml/fetch-ml";
import { getAdminDb } from "@/lib/firebase/admin";
import { getMlAccessToken } from "@/app/api/ml/token";
import { DEGRAUS_DIA, DEGRAUS_FATURAMENTO, avaliarReputacao, marcosDeFaturamento, marcosDoDia, type LeituraDoNivel, type Marco } from "@/lib/domain/marcos";
import { FRESCOR_MARCOS_MS, planejarDegraus, type EstadoDoPeriodo } from "@/lib/domain/marcos-periodo";
import { RECORDES_VAZIOS, avaliarRecordes, semear, type Recordes } from "@/lib/domain/recordes";
import { notificarMarco } from "@/lib/ml/notificar-venda";
import { sellerIdAtual } from "@/lib/ml/vendedor";

const ML_API = "https://api.mercadolibre.com";

/**
 * Verifica e avisa os marcos comemorativos.
 *
 * Quatro famílias, todas com a mesma regra de dedupe por chave estável:
 *   · degraus de faturamento do MÊS (de 5 em 5 mil)
 *   · degraus de faturamento do DIA (de 1 em 1 mil)
 *   · RECORDES da empresa (melhor dia, melhor mês, primeira vez num degrau)
 *   · subida de nível no MercadoLíder
 *
 * ─── POR QUE ISTO NÃO CALCULA O FATURAMENTO ─────────────────────────────
 *
 * Recebe os números prontos de quem chama, em vez de somar por conta própria.
 * Recalcular aqui criaria uma SEGUNDA definição de faturamento no app — e
 * definição duplicada foi a origem de quase todo número errado nesta base. O
 * marco tem que comemorar o mesmo número que o Dashboard mostra.
 *
 * Best-effort por construção: nenhum erro aqui pode derrubar o sync ou o cron,
 * que é o que mantém o painel correto.
 *
 * ─── O QUE MUDOU (auditoria de notificações, N03–N05) ───────────────────
 *
 *  - Degraus: o estado por período (maior degrau, último valor, hora) decide
 *    se o cruzamento é RECENTE (push) ou histórico (só Central). Bootstrap e
 *    reconciliação não fazem festa retroativa; vários degraus viram um aviso.
 *  - Reputação: "não deu pra saber" não é "não tem nível". Falha de consulta
 *    não grava nada; e a consulta não segura mais a comemoração do faturamento
 *    (o selo do texto usa o último nível CONFIRMADO).
 *  - Recordes: falha de LEITURA não vira semeadura; falha de PUBLICAÇÃO não
 *    consome o recorde; e duas avaliações simultâneas não regridem o estado.
 */

const ESTADO = "marcos_estado";
const DOC_PERIODOS = "periodos";

/** Erro de leitura do estado — distinto de "o documento não existe". */
class LeituraFalhou extends Error {}

async function lerUltimoNivel(): Promise<{ nivel: string | null; conhecido: boolean }> {
  const d = await getAdminDb().collection(ESTADO).doc("reputacao").get();
  if (!d.exists) return { nivel: null, conhecido: false };
  const x = d.data() ?? {};
  // Documento gravado por versão antiga sem saber se a leitura deu certo: só
  // vale como referência se marcado como confirmado (ou se tem nível de fato).
  const conhecido = x.confirmado === true || typeof x.powerSellerStatus === "string";
  return { nivel: (x.powerSellerStatus as string | null) ?? null, conhecido };
}

async function salvarNivel(nivel: string | null): Promise<void> {
  await getAdminDb().collection(ESTADO).doc("reputacao").set(
    { powerSellerStatus: nivel, confirmado: true, em: Date.now() },
    { merge: true },
  );
}

/**
 * A reputação agora, direto do ML, dizendo se a resposta é confiável (N04).
 * Com limite de tempo: o ML lento não segura o resto da avaliação.
 */
export async function consultarNivelMercadoLider(timeoutMs = 6_000): Promise<LeituraDoNivel> {
  try {
    const token = await getMlAccessToken();
    if (!token) return { estado: "desconhecido", motivo: "sem_token" };
    const r = await fetchML(`${ML_API}/users/${await sellerIdAtual()}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return { estado: "desconhecido", motivo: `http_${r.status}` };
    const j = (await r.json()) as { seller_reputation?: { power_seller_status?: string | null } };
    if (!j.seller_reputation) return { estado: "desconhecido", motivo: "sem_reputacao_na_resposta" };
    return { estado: "conhecido", nivel: j.seller_reputation.power_seller_status ?? null };
  } catch {
    return { estado: "desconhecido", motivo: "falha_de_rede" };
  }
}

/** Compatível com quem só quer o texto do selo (resumo da manhã): `null` quando não se sabe. */
export async function lerNivelMercadoLider(): Promise<string | null> {
  const l = await consultarNivelMercadoLider();
  return l.estado === "conhecido" ? l.nivel : null;
}

async function lerRecordes(): Promise<{ recordes: Recordes; existia: boolean; versao: number }> {
  let d: FirebaseFirestore.DocumentSnapshot;
  try {
    d = await getAdminDb().collection(ESTADO).doc("recordes").get();
  } catch (err) {
    // N05: falha de leitura NÃO é "não existe" — semear agora apagaria a história.
    throw new LeituraFalhou(String((err as { code?: unknown })?.code ?? "leitura"));
  }
  if (!d.exists) return { recordes: RECORDES_VAZIOS, existia: false, versao: 0 };
  const x = d.data() ?? {};
  return {
    recordes: {
      melhorDia: x.melhorDia ?? null,
      melhorMes: x.melhorMes ?? null,
      maisPedidosNumDia: x.maisPedidosNumDia ?? null,
      primeiraVezMensal: x.primeiraVezMensal ?? {},
    },
    existia: true,
    versao: Number(x.versao ?? 0) || 0,
  };
}

/**
 * Grava os recordes SÓ se ninguém gravou desde a leitura (versão). Duas
 * avaliações simultâneas partiam do mesmo estado e a última sobrescrevia a
 * primeira; agora a segunda desiste e a próxima rodada reavalia do estado novo.
 */
async function salvarRecordes(r: Recordes, versaoLida: number, existia: boolean): Promise<boolean> {
  const db = getAdminDb();
  const ref = db.collection(ESTADO).doc("recordes");
  return db.runTransaction(async (tx) => {
    const atual = await tx.get(ref);
    const versaoAtual = atual.exists ? Number(atual.data()?.versao ?? 0) || 0 : 0;
    if (atual.exists !== existia || versaoAtual !== versaoLida) return false;
    tx.set(ref, { ...r, versao: versaoLida + 1, em: Date.now() });
    return true;
  });
}

type EstadoDosPeriodos = { periodos: Record<string, EstadoDoPeriodo>; ultimaAvaliacao: number | null };

async function lerPeriodos(): Promise<EstadoDosPeriodos> {
  let d: FirebaseFirestore.DocumentSnapshot;
  try {
    d = await getAdminDb().collection(ESTADO).doc(DOC_PERIODOS).get();
  } catch (err) {
    // Sem estado legível não dá pra saber o que é recente: não avisa nada agora.
    throw new LeituraFalhou(String((err as { code?: unknown })?.code ?? "leitura"));
  }
  const x = d.exists ? d.data() ?? {} : {};
  return {
    periodos: (x.periodos as Record<string, EstadoDoPeriodo>) ?? {},
    ultimaAvaliacao: Number(x.ultimaAvaliacao) || null,
  };
}

/**
 * Avança o estado dos períodos sem nunca regredir: o maior degrau só sobe, e
 * uma avaliação mais velha não sobrescreve uma mais nova (duas execuções ao
 * mesmo tempo). Períodos com mais de 70 dias saem — o estado não cresce pra sempre.
 */
async function avancarPeriodos(novos: Record<string, EstadoDoPeriodo>, agora: number): Promise<void> {
  const db = getAdminDb();
  const ref = db.collection(ESTADO).doc(DOC_PERIODOS);
  await db.runTransaction(async (tx) => {
    const atual = await tx.get(ref);
    const x = atual.exists ? atual.data() ?? {} : {};
    const periodos = { ...((x.periodos as Record<string, EstadoDoPeriodo>) ?? {}) };
    for (const [k, e] of Object.entries(novos)) {
      const antes = periodos[k];
      if (antes && antes.avaliadoEm > e.avaliadoEm) {
        periodos[k] = { ...antes, maiorDegrau: Math.max(antes.maiorDegrau, e.maiorDegrau) };
      } else {
        periodos[k] = { ...e, maiorDegrau: Math.max(antes?.maiorDegrau ?? 0, e.maiorDegrau) };
      }
    }
    const limite = agora - 70 * 24 * 3600_000;
    for (const [k, e] of Object.entries(periodos)) if (e.avaliadoEm < limite) delete periodos[k];
    tx.set(ref, { periodos, ultimaAvaliacao: Math.max(Number(x.ultimaAvaliacao) || 0, agora) });
  });
}

export type ResultadoMarcos = {
  faturamento: string[];
  dia: string[];
  recordes: string[];
  reputacao: string | null;
  nivelAtual: string | null;
  /** Primeira execução: registrou o passado sem comemorar. */
  semeou: boolean;
  /** Marcos registrados só na Central (descobertos tarde ou no bootstrap). */
  historicos: string[];
  /** Etapas que não puderam ser avaliadas agora (ficam pra próxima rodada). */
  pendentes: string[];
};

export type FatosParaMarcos = {
  /** Faturamento do mês corrente. `null` = não deu pra apurar agora. */
  faturamentoMes: number | null;
  mes: string;
  /** Faturamento do dia de hoje. `null` = não apurado. */
  faturamentoHoje?: number | null;
  hoje?: string;
  /**
   * Faturamento por dia do mês. Só os dias FECHADOS entram nos recordes —
   * o filtro é feito aqui, ver abaixo.
   */
  serieDiaria?: { data: string; faturamento: number }[];
  /** Relógio injetável (testes). */
  agora?: number;
};

/**
 * @param fatos os números já apurados por quem chama. A REPUTAÇÃO é verificada
 *   mesmo quando o faturamento falha, de propósito: as duas conquistas são
 *   independentes, e amarrá-las foi exatamente o bug que segurou o aviso de
 *   MercadoLíder.
 */
export async function verificarMarcos(fatos: FatosParaMarcos): Promise<ResultadoMarcos> {
  const { faturamentoMes, mes, faturamentoHoje = null, hoje = "", serieDiaria = [] } = fatos;
  const agora = fatos.agora ?? Date.now();
  const res: ResultadoMarcos = {
    faturamento: [], dia: [], recordes: [], reputacao: null, nivelAtual: null,
    semeou: false, historicos: [], pendentes: [],
  };

  /**
   * A consulta ao ML começa JÁ e corre em paralelo (N04): antes ela vinha
   * primeiro e um ML lento segurava a comemoração do faturamento, que não
   * depende dela. O selo do texto usa o último nível CONFIRMADO.
   */
  const consulta = consultarNivelMercadoLider();
  const anterior = await lerUltimoNivel().catch(() => ({ nivel: null, conhecido: false }));
  const nivelDoTexto = anterior.conhecido ? anterior.nivel : null;
  res.nivelAtual = nivelDoTexto;

  /** Publica; devolve se TODOS saíram (evento + intenção de push gravados). */
  const avisar = async (
    marcos: Marco[], destino: string[], opcoes: { comPush: boolean; ocorreuDepoisDe?: number | null },
  ): Promise<boolean> => {
    let tudoCerto = true;
    for (const m of marcos) {
      try {
        if (await notificarMarco(m, { ...opcoes, agora })) (opcoes.comPush ? destino : res.historicos).push(m.chave);
      } catch (err) {
        tudoCerto = false;
        log.error("marcos", { mensagem: "falhou ao avisar", alvo: m.chave, erro: err });
      }
    }
    return tudoCerto;
  };

  // ── Degraus do mês e do dia (N03) ──
  try {
    const estado = await lerPeriodos();
    const avancos: Record<string, EstadoDoPeriodo> = {};
    const periodos: { chave: string; valor: number | null; degraus: number[]; marcos: (v: number) => Marco[]; destino: string[] }[] = [
      { chave: `mes:${mes}`, valor: faturamentoMes, degraus: DEGRAUS_FATURAMENTO, marcos: (v) => marcosDeFaturamento(v, mes, nivelDoTexto), destino: res.faturamento },
      ...(hoje ? [{ chave: `dia:${hoje}`, valor: faturamentoHoje, degraus: DEGRAUS_DIA, marcos: (v: number) => marcosDoDia(v, hoje, nivelDoTexto), destino: res.dia }] : []),
    ];
    for (const p of periodos) {
      // Sem número apurado agora: não avança nada (null não é zero).
      if (p.valor == null) continue;
      const plano = planejarDegraus({
        degraus: p.degraus, valorAtual: p.valor, estado: estado.periodos[p.chave] ?? null,
        ultimaAvaliacaoGlobal: estado.ultimaAvaliacao, agora, frescorMs: FRESCOR_MARCOS_MS,
      });
      if (plano.degrau == null) { avancos[p.chave] = plano.proximoEstado; continue; }
      const marco = p.marcos(p.valor).find((m) => m.chave.endsWith(`:${plano.degrau}`));
      const ok = marco
        ? await avisar([marco], p.destino, {
          comPush: plano.comPush,
          ocorreuDepoisDe: estado.periodos[p.chave]?.avaliadoEm ?? estado.ultimaAvaliacao,
        })
        : true;
      // Publicação falhou: o estado NÃO avança — a próxima rodada tenta de novo
      // (a publicação é idempotente, e a validade conta do fato).
      if (ok) avancos[p.chave] = plano.proximoEstado;
      else res.pendentes.push(p.chave);
      if (plano.motivo === "bootstrap") res.semeou = true;
    }
    await avancarPeriodos(avancos, agora);
  } catch (err) {
    res.pendentes.push("degraus");
    log.error("marcos", { mensagem: "degraus nao avaliados", erro: err });
  }

  // ── Recordes da empresa (N05) ──
  try {
    /**
     * Só dias FECHADOS. Um dia pela metade sempre perderia pro recorde e, se
     * ganhasse, seria batido de novo à tarde pelo mesmo dia.
     */
    const dias = serieDiaria
      .filter((d) => d?.data && (!hoje || d.data < hoje))
      .map((d) => ({ dia: d.data, valor: Number(d.faturamento) || 0 }));

    const fato = { dias, mes, faturamentoMes: faturamentoMes ?? 0 };
    const { recordes, existia, versao } = await lerRecordes();

    if (!existia) {
      // Primeira execução DE VERDADE (documento inexistente, não leitura falha):
      // registra o passado e não comemora.
      if (await salvarRecordes(semear(fato), 0, false)) res.semeou = true;
    } else if (faturamentoMes != null || dias.length > 0) {
      const { novos, marcos } = avaliarRecordes(recordes, fato, nivelDoTexto);
      const ok = await avisar(marcos, res.recordes, { comPush: true });
      // Falha ao publicar: o recorde não é consumido — a próxima rodada o vê de novo.
      if (!ok) res.pendentes.push("recordes");
      else if (marcos.length > 0 || JSON.stringify(novos) !== JSON.stringify(recordes)) {
        if (!(await salvarRecordes(novos, versao, true))) res.pendentes.push("recordes_concorrencia");
      }
    }
  } catch (err) {
    res.pendentes.push("recordes");
    log.error("marcos", { mensagem: "recordes nao avaliados", erro: err instanceof LeituraFalhou ? err.message : err });
  }

  // ── Subida de nível (N04) ──
  try {
    const leitura = await consulta;
    if (leitura.estado === "conhecido") res.nivelAtual = leitura.nivel;
    const { marco, gravar } = avaliarReputacao(leitura, anterior);
    let publicou = true;
    if (marco) {
      try {
        if (await notificarMarco(marco, { agora })) res.reputacao = marco.chave;
      } catch (err) {
        publicou = false;
        log.error("marcos", { mensagem: "falhou ao avisar", alvo: marco.chave, erro: err });
      }
    }
    // Grava a referência só com leitura confirmada e aviso publicado: a falha
    // não apaga o Gold, e a subida que não saiu é tentada de novo.
    if (gravar && publicou) await salvarNivel(gravar.nivel);
    if (leitura.estado !== "conhecido") res.pendentes.push(`reputacao:${leitura.motivo}`);
  } catch (err) {
    res.pendentes.push("reputacao");
    log.error("marcos", { mensagem: "reputação indisponível", erro: err });
  }

  return res;
}
