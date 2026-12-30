"use client";

import { useCallback, useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import { useFormularioSujo } from "@/components/useFormularioSujo";
import { mensagemDeErroDeSalvamento } from "@/lib/domain/salvar-formulario";
import { useDeepLinkConsumido } from "@/components/useDeepLinkConsumido";
import {
  DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import Modal from "@/components/Modal";
import { appendAtividade, isTaskAtrasada, type Task, type TaskAtividade, type TaskPriority, type TaskStatus } from "@/lib/domain/types";
import { atualizarAndamentoDaTarefa, carregarTarefasAnteriores, deleteTask, upsertTask, watchTasks } from "@/lib/firebase/data";
import AvisoMaisAntigos from "@/components/AvisoMaisAntigos";
import { useMaisAntigos } from "@/components/useMaisAntigos";
import { useAccess } from "@/components/tabs/AccessGuard";
import { authedFetch } from "@/lib/api/authed-fetch";
import TelaHeader from "@/components/TelaHeader";
import { resumirEstadoDaTela } from "@/lib/domain/estado-da-tela";
import { fonteCarregada, FONTE_CARREGANDO } from "@/lib/domain/estado-fonte";
import { gravarChaveApp, lerChaveApp } from "@/lib/storage";
import { rastroAoSalvar } from "@/lib/domain/atribuicao-de-tarefa";
import { travamentoDe } from "@/lib/domain/andamento-de-tarefa";
import TravamentoDaTarefa from "@/components/tabs/tarefas/TravamentoDaTarefa";
import SemanaDeTarefas from "@/components/tabs/tarefas/SemanaDeTarefas";
import { isoLocal, tarefaVisivel } from "@/lib/domain/semana-tarefas";

/**
 * Só e-mail e nome — o que o seletor de responsável precisa. Vem de
 * GET /api/acesso/diretorio (Admin SDK), não de `watchAccessList`: a
 * coleção completa (`controleAcesso`, com papel e permissão granular) só é
 * listável pelo owner nas regras do Firestore, e um colaborador atribuindo
 * tarefa pra outro colaborador nunca teria dado ali (S19 da auditoria SaaS).
 */
type PessoaDiretorio = { email: string; displayName: string | null };

const PRIORIDADE_META: Record<TaskPriority, { label: string; cor: string; peso: number }> = {
  critica: { label: "Crítica", cor: "var(--danger,var(--red))", peso: 3 },
  alta: { label: "Alta", cor: "var(--warning)", peso: 2 },
  media: { label: "Média", cor: "var(--info-2,var(--info))", peso: 1 },
  baixa: { label: "Baixa", cor: "var(--text-muted,var(--muted))", peso: 0 },
};
/** Tarefa sem prioridade definida (dado antigo) lê como "média" — nunca inventa "crítica" nem "baixa" por omissão. */
function prioridadeDe(t: Task): TaskPriority {
  return t.priority ?? "media";
}

const ATIVIDADE_LABEL: Record<TaskAtividade["tipo"], string> = {
  criada: "Criada", atribuida: "Atribuída", movida: "Movida", concluida: "Concluída",
  travou: "Travou", destravou: "Liberada",
};

/**
 * Concluiu, travou ou liberou: avisa a outra ponta. Só o id vai; quem recebe e o
 * texto o servidor lê da tarefa. Falha aqui não desfaz o que já foi gravado.
 */
function avisarAndamento(t: Pick<Task, "id" | "createdBy" | "assignedTo">, eu: string) {
  if ((!t.createdBy || t.createdBy === eu) && (!t.assignedTo || t.assignedTo === eu)) return;
  authedFetch("/api/notify/task-progress", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskId: t.id }),
  }).catch(() => {});
}

/**
 * Quem recebe a tarefa nunca vê quem criou (pedido do dono, 30/12/2026): nem na
 * tela, nem no rastro, nem no aviso do celular.
 */
function ocultaQuemCriou(t: Task, eu: string): boolean {
  return t.assignedTo === eu && t.createdBy !== eu;
}

function newId() {
  return "t" + Date.now() + Math.random().toString(36).slice(2, 6);
}

const COLS: { status: TaskStatus; label: string; dot: string }[] = [
  { status: "todo", label: "A Fazer", dot: "var(--accent)" },
  { status: "doing", label: "Fazendo", dot: "var(--destaque)" },
  { status: "done", label: "Concluído", dot: "var(--green)" },
];

function fmtData(iso?: string): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y.slice(2)}`;
}

const isAtrasada = isTaskAtrasada;

type Filtro = "todas" | "pra-mim" | "criei-eu";
type Vista = "semana" | "quadro" | "lista";

export default function TarefasTab({ openTaskId, chaveDeNavegacao = 0 }: { openTaskId?: string; chaveDeNavegacao?: number } = {}) {
  const { email: emailReal, emailVisto, isOwner, papel } = useAccess();
  /** De quem são as tarefas mostradas (no "ver como" do Master, as da pessoa olhada). */
  const email = emailVisto;
  /**
   * Colaborador (papel "equipe", o funcionário): vê as tarefas atribuídas a ele
   * e só mexe no andamento — concluir, reabrir, travar. Criar, editar,
   * atribuir e excluir são de quem gerencia (a regra do Firestore garante).
   */
  const colaborador = papel === "equipe";
  const [primeiraPagina, setTasks] = useState<Task[]>([]);
  /** O quadro bateu o teto de leitura (S22 da auditoria SaaS) — tarefa mais antiga pode estar faltando. */
  const [tasksTruncadas, setTasksTruncadas] = useState(false);
  // Paginação de verdade (S22): as tarefas mais antigas vêm sob demanda.
  // Página seguinte só pro dono: ela lê o quadro inteiro, e a regra só deixa o dono fazer isso.
  const maisAntigas = useMaisAntigos(primeiraPagina, isOwner && tasksTruncadas, (t) => t.createdAt, carregarTarefasAnteriores);
  const tasks = maisAntigas.itens;
  const [pessoas, setPessoas] = useState<PessoaDiretorio[]>([]);
  const [loading, setLoading] = useState(true);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  // Etapa 6: quadro OU lista (a lista é a alternativa ao arrastar — teclado,
  // leitor de tela, celular). A escolha fica por pessoa+empresa (S23).
  // A semana (o desenho do dono) é a vista padrão; quadro e lista continuam a um clique.
  const [vista, setVista] = useState<Vista>(() => {
    const salva = lerChaveApp("tarefas:vista");
    return salva === "lista" || salva === "quadro" ? salva : "semana";
  });
  const [falha, setFalha] = useState<string | null>(null);
  function trocarVista(v: Vista) {
    setVista(v);
    gravarChaveApp("tarefas:vista", v);
  }
  const [responsavelFiltro, setResponsavelFiltro] = useState("");
  const [prioridadeFiltro, setPrioridadeFiltro] = useState<TaskPriority | "">("");
  const [somenteAtrasadas, setSomenteAtrasadas] = useState(false);
  const [editTask, setEditTask] = useState<Task | null>(null);
  /** Nova tarefa aberta (com o prazo do dia em que se clicou "＋", quando foi na semana). */
  const [nova, setNova] = useState<{ prazo?: string } | null>(null);

  // Deep link de uma notificação de tarefa (?tab=tarefas&task=...) — abre o
  // modal de edição assim que a tarefa aparecer na lista carregada. Mesmo
  // padrão/mesma ressalva de PedidosTab.tsx (setState síncrono no efeito é
  // sincronizar com um prop que só fica pronto depois da lista carregar).
  /**
   * Mesmo caso do deep link de PedidosTab, e pelo mesmo motivo: é um
   * evento (chegou o link, a tarefa apareceu na lista), não espelhamento
   * de prop. `editTask` também é do usuário — ele fecha o modal, e uma
   * derivação o reabriria no render seguinte.
   */
  /**
   * ─── AGORA O LINK É CONSUMIDO, NÃO REPETIDO ──────────────────────────
   *
   * Este efeito dependia de `[openTaskId, tasks]`: enquanto o id ficasse na
   * URL, cada snapshot da lista abria o modal DE NOVO — a pessoa fechava e ele
   * voltava sozinho. Agora `useDeepLinkConsumido` abre uma vez por navegação
   * (dado novo não é intenção nova), e um novo clique no mesmo link, ou
   * Voltar/Avançar, muda `chaveDeNavegacao` e abre outra vez.
   */
  const abrirTarefaDoLink = useCallback((id: string) => {
    const alvo = tasks.find((x) => x.id === id);
    if (alvo) setEditTask(alvo);
  }, [tasks]);
  useDeepLinkConsumido(openTaskId, chaveDeNavegacao, !!openTaskId && tasks.some((x) => x.id === openTaskId), abrirTarefaDoLink);

  useEffect(() => {
    if (!email) return;
    // O dono lê o quadro todo; o resto do time só as suas (é o que a regra deixa).
    return watchTasks((ts, truncado) => { setTasks(ts); setTasksTruncadas(truncado); setLoading(false); }, { email, todas: isOwner, soAtribuidas: colaborador });
  }, [email, isOwner, colaborador]);

  useEffect(() => {
    // O Colaborador não atribui tarefa: não precisa da lista do time.
    if (colaborador) return;
    let vivo = true;
    authedFetch("/api/acesso/diretorio")
      .then((r) => (r.ok ? r.json() : { pessoas: [] }))
      .then((j) => { if (vivo) setPessoas(Array.isArray(j?.pessoas) ? j.pessoas : []); })
      .catch(() => { /* seletor de responsável fica vazio; o resto da aba segue normal */ });
    return () => { vivo = false; };
  }, [colaborador]);

  /**
   * O DIA DE HOJE COMO ESTADO, E NÃO COMO LEITURA DO RELÓGIO.
   *
   * `isAtrasada` chama `new Date()` lá dentro pra comparar com o prazo. Num
   * `useMemo`, isso é ler algo que muda sem estar nas dependências: o memo
   * guarda o resultado de quando rodou, e a lista de atrasadas passa a
   * responder à última mudança de filtro em vez de responder ao relógio.
   *
   * Numa aba de tarefas que costuma ficar aberta o dia inteiro isso é
   * visível: a tarefa que venceu à meia-noite continua fora do filtro
   * "atrasadas" até alguém recarregar a página.
   *
   * Com o dia num estado que vira à meia-noite, a impureza sai do render e
   * a lista recalcula quando o dia muda — que é quando ela deveria mudar.
   */
  const [hoje, setHoje] = useState(() => isoLocal(new Date()));

  useEffect(() => {
    // Confere de minuto em minuto. A alternativa — um timeout calculado até
    // a meia-noite — erra quando a máquina dorme e acorda no dia seguinte.
    const t = setInterval(() => {
      const d = isoLocal(new Date());
      setHoje((atual) => (atual === d ? atual : d));
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  /** O que esta pessoa pode ver: o dono, tudo; o resto, as suas (a regra do banco garante o mesmo). */
  const minhasVisiveis = useMemo(() => tasks.filter((t) => tarefaVisivel(t, email, isOwner)), [tasks, email, isOwner]);

  const visiveis = useMemo(() => {
    let lista = minhasVisiveis;
    if (filtro === "pra-mim") lista = lista.filter((t) => t.assignedTo === email);
    else if (filtro === "criei-eu") lista = lista.filter((t) => t.createdBy === email);
    if (responsavelFiltro) lista = lista.filter((t) => t.assignedTo === responsavelFiltro);
    if (prioridadeFiltro) lista = lista.filter((t) => prioridadeDe(t) === prioridadeFiltro);
    if (somenteAtrasadas) lista = lista.filter((t) => !!t.dueDate && t.status !== "done" && t.dueDate < hoje);
    return lista;
  }, [minhasVisiveis, filtro, email, responsavelFiltro, prioridadeFiltro, somenteAtrasadas, hoje]);

  const porColuna = (status: TaskStatus) => visiveis.filter((t) => t.status === status);

  async function mover(t: Task, status: TaskStatus) {
    if (t.status === status) return;
    const evento: TaskAtividade = {
      tipo: status === "done" ? "concluida" : "movida",
      // por evento (clique/arraste); a regra a trata como render porque ela
      // é declarada no corpo do componente. Carimbar a hora é o trabalho
      // desta função, e tirar o relógio daqui só empurraria a impureza pra
      // quem chama.
      // eslint-disable-next-line react-hooks/purity -- `mover` so e chamada por evento (clique/arraste); ver o comentario acima
      por: emailReal, em: Date.now(),
      detalhe: `${COLS.find((c) => c.status === t.status)?.label} → ${COLS.find((c) => c.status === status)?.label}`,
    };
    setFalha(null);
    // Falhou (sem rede, sem permissão): o card volta pra coluna de antes — e
    // agora a tela DIZ por quê, em vez de parecer que o arrasto não pegou.
    await atualizarAndamentoDaTarefa(t.id, { status, atividade: appendAtividade(t.atividade, evento) })
      .then(() => { if (status === "done" && t.createdBy !== emailReal) avisarAndamento(t, emailReal); })
      .catch((err) => setFalha(`Não consegui mover "${t.title}": ${mensagemDeErroDeSalvamento(err)}`));
  }

  /** Travou (com o motivo) ou foi liberada (com a resposta): fica no rastro e a outra ponta é avisada. */
  async function travarOuLiberar(t: Task, tipo: "travou" | "destravou", texto: string): Promise<boolean> {
    setFalha(null);
    try {
      await atualizarAndamentoDaTarefa(t.id, {
        atividade: appendAtividade(t.atividade, { tipo, por: emailReal, em: Date.now(), detalhe: texto || undefined }),
      });
    } catch (err) {
      setFalha(`Não consegui salvar em "${t.title}": ${mensagemDeErroDeSalvamento(err)}`);
      return false;
    }
    avisarAndamento(t, emailReal);
    return true;
  }

  /** Arrastou pra outro dia da semana (ou pra "sem prazo"): muda o prazo; se estava concluída, reabre. */
  async function moverParaDia(t: Task, dia: string | null) {
    const reabre = t.status === "done";
    const evento: TaskAtividade = {
      tipo: "movida",
      por: emailReal, em: Date.now(),
      detalhe: `prazo ${t.dueDate ? fmtData(t.dueDate) : "sem prazo"} → ${dia ? fmtData(dia) : "sem prazo"}${reabre ? " (reaberta)" : ""}`,
    };
    setFalha(null);
    await atualizarAndamentoDaTarefa(t.id, { dueDate: dia, status: reabre ? "todo" : t.status, atividade: appendAtividade(t.atividade, evento) })
      .catch((err) => setFalha(`Não consegui mudar o prazo de "${t.title}": ${mensagemDeErroDeSalvamento(err)}`));
  }

  /**
   * Excluir tarefa é SÓ do Master (pedido do dono, 27/11/2026: "só pra mim").
   * Antes era de todo mundo menos o Colaborador, e a vista Semana — a padrão —
   * nem tinha o botão. Agora: quadro, lista e a janela de editar, só pro dono.
   */
  async function excluir(t: Task): Promise<boolean> {
    if (!isOwner) return false;
    if (!confirm(`Excluir a tarefa "${t.title}"? Não dá pra desfazer.`)) return false;
    setFalha(null);
    try {
      await deleteTask(t.id);
      return true;
    } catch (err) {
      setFalha(`Não consegui excluir "${t.title}": ${mensagemDeErroDeSalvamento(err)}`);
      return false;
    }
  }

  // Só o que está em aberto: contando as concluídas, "Pra mim" crescia pra sempre.
  const minhas = minhasVisiveis.filter((t) => t.assignedTo === email && t.status !== "done").length;
  const criadas = minhasVisiveis.filter((t) => t.createdBy === email && t.status !== "done").length;
  const abertas = minhasVisiveis.filter((t) => t.status !== "done").length;
  // Passou do prazo e nao foi concluida. Usa `hoje` (estado que vira a
  // meia-noite) e nao `new Date()`, pelo mesmo motivo do memo dos visiveis.
  const atrasadas = minhasVisiveis.filter((t) => !!t.dueDate && t.status !== "done" && t.dueDate < hoje).length;

  const travadas = minhasVisiveis.filter((t) => travamentoDe(t)).length;

  // Distância mínima antes de considerar arrasto (não clique) — sem isso, um
  // toque simples pra abrir "Editar" já dispararia um drag. PointerSensor
  // cobre mouse e toque igual, então funciona no celular também.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [draggingTask, setDraggingTask] = useState<Task | null>(null);

  function onDragStart(e: DragStartEvent) {
    const t = tasks.find((x) => x.id === e.active.id) ?? null;
    setDraggingTask(t);
  }

  async function onDragEnd(e: DragEndEvent) {
    setDraggingTask(null);
    const overStatus = e.over?.id as TaskStatus | undefined;
    const t = tasks.find((x) => x.id === e.active.id);
    if (!t || !overStatus) return;
    await mover(t, overStatus);
  }

  return (
    <div className="dash">
      <TelaHeader
        titulo="Tarefas"
        subtitulo={isOwner ? `${abertas} em aberto de ${minhasVisiveis.length} · todas do time` : `${abertas} em aberto · só as suas`}
        estado={resumirEstadoDaTela({
          fontes: { tarefas: loading ? FONTE_CARREGANDO : fonteCarregada() },
          essenciais: ["tarefas"],
          // Atrasada não é erro de dado — é uma pendência da operação, e é
          // exatamente o que o selo do cabeçalho deve carregar pra fora.
          pendencias: [...(travadas > 0 ? [{
            chave: "tarefas-travadas",
            titulo: `${travadas} tarefa(s) travada(s)`,
            detalhe: "Alguém parou e escreveu o motivo. Abra a tarefa pra responder.",
            efeito: "indefinido" as const,
          }] : []), ...(atrasadas > 0 ? [{
            chave: "tarefas-atrasadas",
            titulo: `${atrasadas} tarefa(s) passaram do prazo`,
            detalhe: "O prazo combinado já venceu. Reveja o prazo ou conclua.",
            efeito: "indefinido" as const,
          }] : [])],
        })}
        acao={colaborador ? undefined : { rotulo: "＋ Nova Tarefa", onClick: () => setNova({}) }}
      />

      <AvisoMaisAntigos
        total={tasks.length}
        rotulo="tarefas"
        nota="As mais antigas normalmente já estão concluídas."
        temMais={maisAntigas.temMais}
        carregando={maisAntigas.carregando}
        erro={maisAntigas.erro}
        extras={maisAntigas.extras}
        onCarregar={() => void maisAntigas.carregarMais()}
      />

      <div className="kpi-grid kpi-tarefas">
        <div className="kpi k-acc"><div className="k-lbl">Em aberto</div><div className="k-val">{abertas}</div><div className="k-sub">{minhasVisiveis.length} no total</div></div>
        <div className="kpi k-dest"><div className="k-lbl">Pra mim</div><div className="k-val" style={{ color: "var(--destaque)" }}>{minhas}</div><div className="k-sub">em aberto com você</div></div>
        {colaborador
          ? <div className="kpi k-neg"><div className="k-lbl">Atrasadas</div><div className="k-val" style={{ color: atrasadas ? "var(--red-text)" : undefined }}>{atrasadas}</div></div>
          : <div className="kpi k-pos"><div className="k-lbl">Criadas por mim</div><div className="k-val" style={{ color: "var(--green)" }}>{criadas}</div><div className="k-sub">ainda em aberto</div></div>}
      </div>

      {!colaborador && <div className="seg" style={{ alignSelf: "flex-start" }}>
        <button type="button" className={`seg-btn ${filtro === "todas" ? "active" : ""}`} onClick={() => setFiltro("todas")}>{isOwner ? "Todas" : "Todas as minhas"}</button>
        <button type="button" className={`seg-btn ${filtro === "pra-mim" ? "active" : ""}`} onClick={() => setFiltro("pra-mim")}>Pra mim</button>
        <button type="button" className={`seg-btn ${filtro === "criei-eu" ? "active" : ""}`} onClick={() => setFiltro("criei-eu")}>Criei eu</button>
      </div>}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {isOwner && (
          <select value={responsavelFiltro} onChange={(e) => setResponsavelFiltro(e.target.value)} aria-label="Filtrar por responsável" style={{ background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 8, padding: "6px 10px", color: "var(--text)", fontSize: ".82rem", outline: "none" }}>
            <option value="">Todos os responsáveis</option>
            {pessoas.map((p) => <option key={p.email} value={p.email}>{p.displayName || p.email}</option>)}
          </select>
        )}
        <select value={prioridadeFiltro} onChange={(e) => setPrioridadeFiltro(e.target.value as TaskPriority | "")} aria-label="Filtrar por prioridade" style={{ background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 8, padding: "6px 10px", color: "var(--text)", fontSize: ".82rem", outline: "none" }}>
          <option value="">Todas as prioridades</option>
          {(["critica", "alta", "media", "baixa"] as const).map((p) => <option key={p} value={p}>{PRIORIDADE_META[p].label}</option>)}
        </select>
        <button
          type="button" onClick={() => setSomenteAtrasadas((v) => !v)}
          style={{
            fontSize: ".82rem", fontWeight: 600, padding: "5px 12px", borderRadius: 20, cursor: "pointer",
            background: somenteAtrasadas ? "var(--red)" : "var(--surface2)", color: somenteAtrasadas ? "var(--on-brand)" : "var(--muted)",
            border: `1px solid ${somenteAtrasadas ? "var(--red)" : "var(--border)"}`,
          }}
        >
          Só atrasadas
        </button>
        {(responsavelFiltro || prioridadeFiltro || somenteAtrasadas) && (
          <button type="button" className="btn btn-xs btn-ghost" onClick={() => { setResponsavelFiltro(""); setPrioridadeFiltro(""); setSomenteAtrasadas(false); }}>Limpar</button>
        )}
      </div>

      <div className="seg" role="group" aria-label="Como ver as tarefas" style={{ alignSelf: "flex-start" }}>
        <button type="button" className={`seg-btn ${vista === "semana" ? "active" : ""}`} aria-pressed={vista === "semana"} onClick={() => trocarVista("semana")}>Semana</button>
        <button type="button" className={`seg-btn ${vista === "quadro" ? "active" : ""}`} aria-pressed={vista === "quadro"} onClick={() => trocarVista("quadro")}>Quadro</button>
        <button type="button" className={`seg-btn ${vista === "lista" ? "active" : ""}`} aria-pressed={vista === "lista"} onClick={() => trocarVista("lista")}>Lista</button>
      </div>

      {falha && <div className="note note-danger" role="alert">{falha}</div>}

      {loading ? (
        <div className="empty-state">Carregando…</div>
      ) : vista === "semana" ? (
        <SemanaDeTarefas
          tarefas={visiveis}
          hoje={hoje}
          mostrarResponsavel={isOwner}
          onMoverParaDia={colaborador ? undefined : moverParaDia}
          onConcluir={(t) => mover(t, "done")}
          onReabrir={(t) => mover(t, "todo")}
          onEditar={setEditTask}
          rotuloEditar={colaborador ? "Ver" : "Editar"}
          onNova={colaborador ? undefined : (prazo) => setNova({ prazo })}
        />
      ) : vista === "lista" ? (
        <ListaDeTarefas
          tarefas={visiveis}
          nomeDe={(e) => pessoas.find((p) => p.email === e)?.displayName || e || "—"}
          onMover={mover}
          onEditar={setEditTask}
          onExcluir={isOwner ? (t) => void excluir(t) : undefined}
          rotuloEditar={colaborador ? "Ver" : "Editar"}
        />
      ) : (
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd}>
          <div className="kanban-board">
            {COLS.map((col) => {
              const itens = porColuna(col.status);
              return (
                <KanbanColuna key={col.status} status={col.status} label={col.label} dot={col.dot} count={itens.length}>
                  {itens.length === 0 ? (
                    <div className="kanban-empty">Nenhuma tarefa aqui{draggingTask ? " · solte pra mover" : ""}</div>
                  ) : (
                    itens.map((t) => (
                      <DraggableTaskCard
                        key={t.id}
                        task={t}
                        eu={email}
                        onMover={(s) => mover(t, s)}
                        onEditar={() => setEditTask(t)}
                        onExcluir={isOwner ? () => void excluir(t) : undefined}
                        rotuloEditar={colaborador ? "Ver" : "Editar"}
                      />
                    ))
                  )}
                </KanbanColuna>
              );
            })}
          </div>
          <DragOverlay>
            {draggingTask ? <TaskCard task={draggingTask} eu={email} onMover={() => {}} onEditar={() => {}} onExcluir={() => {}} arrastando /> : null}
          </DragOverlay>
        </DndContext>
      )}

      {nova && !colaborador && (
        <TaskModal pessoas={pessoas} minhaEmail={emailReal} task={null} prazoInicial={nova.prazo} onClose={() => setNova(null)} />
      )}
      {editTask && (colaborador
        ? <DetalheDaTarefa task={editTask} eu={email} onTravamento={(tipo, texto) => { void travarOuLiberar(editTask, tipo, texto); setEditTask(null); }} onMover={(s) => { void mover(editTask, s); setEditTask(null); }} onClose={() => setEditTask(null)} />
        : <TaskModal pessoas={pessoas} minhaEmail={emailReal} task={editTask} onClose={() => setEditTask(null)}
            onTravamento={(tipo, texto) => { void travarOuLiberar(editTask, tipo, texto); setEditTask(null); }}
            onExcluir={isOwner ? async () => { if (await excluir(editTask)) setEditTask(null); } : undefined} />
      )}
    </div>
  );
}

/**
 * A lista (Etapa 6): tabela com o status num seletor — mover sem arrastar,
 * pelo teclado ou leitor de tela. As concluídas ficam recolhidas: são o que
 * mais acumula e o que menos se consulta.
 */
function ListaDeTarefas({ tarefas, nomeDe, onMover, onEditar, onExcluir, rotuloEditar = "Editar" }: {
  tarefas: Task[];
  nomeDe: (email?: string) => string;
  onMover: (t: Task, s: TaskStatus) => void;
  onEditar: (t: Task) => void;
  /** Sem excluir (Colaborador): o botão some. */
  onExcluir?: (t: Task) => void;
  rotuloEditar?: string;
}) {
  const [verConcluidas, setVerConcluidas] = useState(false);
  const peso = (t: Task) => (t.status === "doing" ? 0 : t.status === "todo" ? 1 : 2);
  const ordenadas = [...tarefas].sort((a, b) => peso(a) - peso(b) || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
  const abertas = ordenadas.filter((t) => t.status !== "done");
  const concluidas = ordenadas.filter((t) => t.status === "done");
  const linhas = verConcluidas ? [...abertas, ...concluidas] : abertas;

  if (tarefas.length === 0) return <div className="empty-state">Nenhuma tarefa com estes filtros.</div>;
  return (
    <div>
      <div className="table-wrapper" role="region" aria-label="Tarefas em lista" tabIndex={0}>
        {/* tbl-cards: no celular cada linha vira cartão (padrão do app, globals.css) —
            tabela de 6 colunas em 320 px alargava a página inteira. */}
        <table className="tbl-modern tbl-cards">
          <thead>
            <tr><th>Tarefa</th><th>Responsável</th><th>Prazo</th><th>Prioridade</th><th>Status</th><th><span className="sr-only">Ações</span></th></tr>
          </thead>
          <tbody>
            {linhas.map((t) => (
              <tr key={t.id}>
                <td data-label="Tarefa" style={{ fontWeight: 600, textDecoration: t.status === "done" ? "line-through" : undefined }}>{t.title}{travamentoDe(t) && <span className="chip chip-red" style={{ marginLeft: 8 }}>✋ travada</span>}</td>
                <td data-label="Responsável">{nomeDe(t.assignedTo)}</td>
                <td data-label="Prazo" style={{ color: isTaskAtrasada(t) ? "var(--red-text)" : undefined, whiteSpace: "nowrap" }}>
                  {t.dueDate ? fmtData(t.dueDate) : "—"}{isTaskAtrasada(t) ? " · atrasada" : ""}
                </td>
                <td data-label="Prioridade">{t.priority ? PRIORIDADE_META[t.priority].label : "—"}</td>
                <td data-label="Status">
                  <select value={t.status} aria-label={`Status de ${t.title}`} onChange={(e) => onMover(t, e.target.value as TaskStatus)}>
                    {COLS.map((c) => <option key={c.status} value={c.status}>{c.label}</option>)}
                  </select>
                </td>
                <td data-label="Ações" style={{ whiteSpace: "nowrap" }}>
                  <button type="button" className="btn btn-ghost btn-xs" onClick={() => onEditar(t)} aria-label={`${rotuloEditar} ${t.title}`}>{rotuloEditar}</button>{" "}
                  {onExcluir && <button type="button" className="btn btn-ghost btn-xs" onClick={() => onExcluir(t)} aria-label={`Excluir ${t.title}`}>Excluir</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {concluidas.length > 0 && (
        <button type="button" className="btn btn-ghost btn-xs" style={{ marginTop: 8 }} aria-expanded={verConcluidas} onClick={() => setVerConcluidas((v) => !v)}>
          {verConcluidas ? "Esconder concluídas" : `Mostrar concluídas (${concluidas.length})`}
        </button>
      )}
    </div>
  );
}

/** Coluna do quadro — é o alvo do "solte aqui" do drag-and-drop. */
function KanbanColuna({ status, label, dot, count, children }: {
  status: TaskStatus; label: string; dot: string; count: number; children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div className="kanban-col" ref={setNodeRef} style={isOver ? { borderColor: "var(--accent)", background: "rgba(var(--brand-rgb),.05)" } : undefined}>
      <div className="kanban-col-head">
        <span className="kanban-col-title">
          <span className="kanban-dot" style={{ background: dot }} />{label} ({count})
        </span>
      </div>
      <div className="kanban-cards">{children}</div>
    </div>
  );
}

/**
 * Envolve o card com o arrasto — o card INTEIRO é a área de arrastar agora
 * (antes só um grip de 12x16px no canto era arrastável, fácil de não achar).
 * Continua seguro clicar em Editar/Excluir/mover: o PointerSensor do
 * DndContext (ver activationConstraint mais abaixo) só considera "arrasto"
 * depois de 6px de movimento — um clique parado num botão nunca dispara o
 * drag, só o clique normal do botão.
 */
/** O ponteiro principal é o dedo? (lido do navegador, sem estado espelhado) */
function usePonteiroDeToque(): boolean {
  return useSyncExternalStore(
    (avisar) => {
      const m = window.matchMedia("(pointer: coarse)");
      m.addEventListener("change", avisar);
      return () => m.removeEventListener("change", avisar);
    },
    () => window.matchMedia("(pointer: coarse)").matches,
    () => false,
  );
}

/**
 * ─── DOIS MODOS DE ARRASTAR, E NENHUM ATRAPALHA O RESTO ─────────────────────
 *
 * O card inteiro era arrastável com `touch-action: none` e ainda herdava
 * `role="button"` do dnd-kit — com os botões Editar/Excluir/←/→ DENTRO dele.
 * Duas coisas erradas: (1) no celular, tocar num card e arrastar o dedo pra rolar a
 * página não rolava nada (o gesto era do arrasto); (2) botão dentro de botão.
 *
 * Mouse: o card inteiro continua arrastável (seguro clicar nos botões: o sensor só
 * considera arrasto depois de 6px), mas sem virar um "botão" pro leitor de tela.
 * Toque: o card rola normalmente e só a ALÇA (44px, com nome) arrasta. Em qualquer
 * dos dois, ←/→ movem a tarefa sem arrastar — é a alternativa por teclado e toque.
 */
function DraggableTaskCard({ task, eu, onMover, onEditar, onExcluir, rotuloEditar }: {
  task: Task;
  eu: string;
  onMover: (s: TaskStatus) => void;
  onEditar: () => void;
  onExcluir?: () => void;
  rotuloEditar?: string;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id: task.id });
  const toque = usePonteiroDeToque();
  if (toque) {
    const alca = (
      <button
        type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
        className="kanban-alca" aria-label={`Arrastar a tarefa ${task.title} para outra coluna`}
        title="Segure e arraste para outra coluna"
      >
        <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden>
          <circle cx="3" cy="2" r="1.4" /><circle cx="9" cy="2" r="1.4" />
          <circle cx="3" cy="8" r="1.4" /><circle cx="9" cy="8" r="1.4" />
          <circle cx="3" cy="14" r="1.4" /><circle cx="9" cy="14" r="1.4" />
        </svg>
      </button>
    );
    return (
      <div ref={setNodeRef} style={{ opacity: isDragging ? 0.35 : 1 }}>
        <TaskCard task={task} eu={eu} onMover={onMover} onEditar={onEditar} onExcluir={onExcluir} rotuloEditar={rotuloEditar} alca={alca} />
      </div>
    );
  }
  return (
    <div ref={setNodeRef} {...listeners} style={{ opacity: isDragging ? 0.35 : 1, cursor: "grab", touchAction: "none" }}>
      <TaskCard task={task} eu={eu} onMover={onMover} onEditar={onEditar} onExcluir={onExcluir} rotuloEditar={rotuloEditar} arrastavel />
    </div>
  );
}

function TaskCard({ task, eu, onMover, onEditar, onExcluir, rotuloEditar = "Editar", arrastavel, arrastando, alca }: {
  task: Task;
  eu: string;
  onMover: (s: TaskStatus) => void;
  onEditar: () => void;
  /** Sem excluir (Colaborador): o botão some. */
  onExcluir?: () => void;
  rotuloEditar?: string;
  /** Só visual (ícone de grip) — quem de fato liga o arrasto é o wrapper em DraggableTaskCard. */
  arrastavel?: boolean;
  arrastando?: boolean;
  /** No toque: a alça de arrastar (um botão com nome), no lugar do ícone decorativo. */
  alca?: React.ReactNode;
}) {
  const idx = COLS.findIndex((c) => c.status === task.status);
  const atrasada = isAtrasada(task);
  return (
    <div className={`kanban-card pri-${task.status}`} title={arrastavel ? "Arraste o card pra mover entre colunas" : undefined} style={arrastando ? { boxShadow: "0 10px 30px rgba(0,0,0,.45)", cursor: "grabbing" } : undefined}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
        {alca}
        {arrastavel && (
          <span aria-hidden style={{ color: "var(--muted)", flexShrink: 0, marginTop: 2, padding: "2px 2px" }}>
            <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden>
              <circle cx="3" cy="2" r="1.4" /><circle cx="9" cy="2" r="1.4" />
              <circle cx="3" cy="8" r="1.4" /><circle cx="9" cy="8" r="1.4" />
              <circle cx="3" cy="14" r="1.4" /><circle cx="9" cy="14" r="1.4" />
            </svg>
          </span>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
      <div className="kanban-card-title">{task.title}</div>
      {task.description && <div className="kanban-card-desc">{task.description}</div>}
      <div className="kanban-card-meta">
        <span className="severity-chip" style={{ color: PRIORIDADE_META[prioridadeDe(task)].cor, background: "transparent", border: `1px solid ${PRIORIDADE_META[prioridadeDe(task)].cor}` }}>
          {PRIORIDADE_META[prioridadeDe(task)].label}
        </span>
        {travamentoDe(task) && <span className="chip chip-red">✋ travada</span>}
        {task.assignedToName && <span className="chip chip-accent">👤 {task.assignedToName}</span>}
        {task.dueDate && <span className={`chip ${atrasada ? "chip-red" : "chip-muted"}`}>{atrasada ? "atrasada · " : ""}{fmtData(task.dueDate)}</span>}
      </div>
      <div className="kanban-card-foot">
        <span style={{ fontSize: ".75rem", color: "var(--muted)" }}>
          {task.createdByName && !ocultaQuemCriou(task, eu) ? `por ${task.createdByName}` : ""}
        </span>
        <div className="row-actions">
          <div className="kanban-move-btns">
            <button type="button" className="btn btn-ghost btn-xs" title="Mover pra trás" aria-label="Mover pra trás" disabled={idx <= 0} onClick={() => onMover(COLS[idx - 1].status)}>←</button>
            <button type="button" className="btn btn-ghost btn-xs" title="Mover pra frente" aria-label="Mover pra frente" disabled={idx >= COLS.length - 1} onClick={() => onMover(COLS[idx + 1].status)}>→</button>
          </div>
          <button type="button" className="btn btn-warning btn-xs" onClick={onEditar}>{rotuloEditar}</button>
          {onExcluir && <button type="button" className="btn btn-danger btn-xs" onClick={onExcluir}>Excluir</button>}
        </div>
      </div>
        </div>
      </div>
    </div>
  );
}

/**
 * A tarefa aberta pelo Colaborador: só leitura (prazo, prioridade,
 * detalhes) e os dois botões que ele pode usar — concluir ou reabrir.
 */
function DetalheDaTarefa({ task, eu, onMover, onTravamento, onClose }: {
  task: Task;
  eu: string;
  onMover: (s: TaskStatus) => void;
  onTravamento: (tipo: "travou" | "destravou", texto: string) => void;
  onClose: () => void;
}) {
  const feita = task.status === "done";
  const atrasada = isAtrasada(task);
  const linha = (rotulo: string, valor: React.ReactNode) => (
    <div style={{ display: "flex", gap: 10, padding: "6px 0", borderTop: "1px solid var(--border)" }}>
      <span style={{ minWidth: 92, color: "var(--muted)", fontSize: ".82rem" }}>{rotulo}</span>
      <span style={{ fontSize: ".9rem" }}>{valor}</span>
    </div>
  );
  return (
    <Modal open onClose={onClose} titulo="Tarefa">
      <div className="modal-title" style={{ textDecoration: feita ? "line-through" : undefined }}>{task.title}</div>
      {task.description && <p style={{ margin: "0 0 10px", whiteSpace: "pre-wrap" }}>{task.description}</p>}
      {linha("Prazo", task.dueDate ? <span style={{ color: atrasada ? "var(--red-text)" : undefined }}>{fmtData(task.dueDate)}{atrasada ? " · atrasada" : ""}</span> : "sem prazo")}
      {linha("Prioridade", PRIORIDADE_META[prioridadeDe(task)].label)}
      {linha("Situação", COLS.find((c) => c.status === task.status)?.label ?? task.status)}
      <TravamentoDaTarefa task={task} eu={eu} onTravamento={onTravamento} />
      <div className="modal-btns" style={{ marginTop: 14 }}>
        {feita
          ? <button type="button" className="btn btn-ghost" onClick={() => onMover("todo")}>↩ Reabrir</button>
          : <button type="button" className="btn btn-primary" onClick={() => onMover("done")}>✓ Concluir</button>}
        {!feita && task.status !== "doing" && <button type="button" className="btn btn-ghost" onClick={() => onMover("doing")}>Comecei a fazer</button>}
        <button type="button" className="btn btn-ghost" onClick={onClose}>Fechar</button>
      </div>
    </Modal>
  );
}

function TaskModal({ pessoas, minhaEmail, task, prazoInicial, onClose, onExcluir, onTravamento }: {
  /** Só em tarefa que já existe. */
  onTravamento?: (tipo: "travou" | "destravou", texto: string) => void;
  /** Só o Master recebe: aparece "Excluir tarefa" no rodapé da janela. */
  onExcluir?: () => Promise<void>;
  pessoas: PessoaDiretorio[];
  minhaEmail: string;
  task: Task | null;
  /** "＋" num dia da semana: a tarefa nova já nasce com esse prazo. */
  prazoInicial?: string;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [assignedTo, setAssignedTo] = useState(task?.assignedTo ?? minhaEmail);
  const [dueDate, setDueDate] = useState(task?.dueDate ?? prazoInicial ?? "");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "todo");
  const [priority, setPriority] = useState<TaskPriority>(task ? prioridadeDe(task) : "media");
  const [saving, setSaving] = useState(false);
  /** Falha do salvamento fica no formulário; antes o erro virava rejeição sem tratamento e a tela não dizia nada. */
  const [erro, setErro] = useState<string | null>(null);
  const [semTitulo, setSemTitulo] = useState(false);
  const sujo = useFormularioSujo({ title, description, assignedTo, dueDate, status, priority });
  const uid = useId();
  const id = (campo: string) => `tarefa-${uid}-${campo}`;

  async function onSave() {
    if (saving) return;
    if (!title.trim()) { setSemTitulo(true); return; }
    setSaving(true);
    setErro(null);
    try {
      const pessoa = pessoas.find((p) => p.email === assignedTo);
      const eu = pessoas.find((p) => p.email === minhaEmail);

      // Atribuição NOVA pra alguém (não vazio, diferente de antes) — é o
      // gatilho da notificação abaixo.
      const atribuicaoMudou = (task?.assignedTo ?? "") !== (assignedTo || "") && !!assignedTo;
      const atividade = rastroAoSalvar(task, { assignedTo, status }, {
        por: minhaEmail, em: Date.now(), nomeDoResponsavel: pessoa?.displayName || undefined,
      });

      const next: Task = {
        id: task?.id || newId(),
        title: title.trim(),
        description: description.trim() || undefined,
        status,
        priority,
        assignedTo: assignedTo || undefined,
        assignedToName: pessoa?.displayName || assignedTo || undefined,
        dueDate: dueDate || undefined,
        createdBy: task?.createdBy ?? minhaEmail,
        createdByName: task?.createdByName ?? (eu?.displayName || minhaEmail),
        createdAt: task?.createdAt ?? Date.now(),
        lastEditedBy: minhaEmail,
        atividade,
      };
      await upsertTask(next);

      // Notifica quem recebeu a tarefa — só quando a atribuição é nova e não
      // é a própria pessoa se auto-atribuindo (a rota também garante isso,
      // aqui é só pra não gastar um round-trip à toa). Fire-and-forget: uma
      // falha aqui não pode travar o salvamento da tarefa, que já aconteceu.
      if (atribuicaoMudou && assignedTo !== minhaEmail) {
        authedFetch("/api/notify/task-assigned", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // Só o id: quem recebe, o texto e a prioridade o SERVIDOR lê da tarefa gravada
          // (ver app/api/notify/task-assigned) — o navegador não decide o que o outro vê.
          body: JSON.stringify({ taskId: next.id }),
        }).catch(() => {});
      } else if (task && task.status !== "done" && status === "done" && next.createdBy !== minhaEmail) {
        avisarAndamento(next, minhaEmail);
      }

      onClose();
    } catch (err) {
      setErro(mensagemDeErroDeSalvamento(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} titulo={task ? "Editar tarefa" : "Nova tarefa"} confirmarDescarte={sujo && !saving}>
      <div className="modal-title">{task ? "Editar Tarefa" : "Nova Tarefa"}</div>
      {task && onTravamento && (
        <TravamentoDaTarefa task={task} eu={minhaEmail} onTravamento={(tipo, texto) => {
          if (sujo && !confirm("O que você mudou nos campos abaixo ainda não foi salvo e será descartado. Continuar?")) return;
          onTravamento(tipo, texto);
        }} />
      )}

      <div className="config-field">
        <label htmlFor={id("titulo")}>Título</label>
        <input
          id={id("titulo")} type="text" placeholder="Ex: Responder cliente sobre devolução" value={title}
          onChange={(e) => { setTitle(e.target.value); if (semTitulo) setSemTitulo(false); }}
          // Só na nova: abrindo uma que já existe, o foco descia a janela e escondia o "Travei".
          autoFocus={!task}
          aria-invalid={semTitulo || undefined} aria-describedby={semTitulo ? id("titulo-erro") : undefined}
        />
        {semTitulo && <div id={id("titulo-erro")} className="hint" role="alert" style={{ color: "var(--red-text)" }}>Dê um título pra tarefa.</div>}
      </div>

      <div className="config-field">
        <label htmlFor={id("desc")}>Descrição (opcional)</label>
        {/* Várias linhas: Enter pula de linha (pedido do dono, 27/11/2026 — passo a passo numerado). */}
        <textarea id={id("desc")} rows={5} placeholder={"Detalhes da tarefa…\n1. Primeiro passo\n2. Segundo passo"} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>

      <div className="form-grid">
        <div className="config-field" style={{ margin: 0 }}>
          <label htmlFor={id("resp")}>Atribuir pra</label>
          <select id={id("resp")} value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
            <option value="">— ninguém —</option>
            {pessoas.map((p) => (
              <option key={p.email} value={p.email}>
                {p.displayName || p.email}{p.email === minhaEmail ? " (eu)" : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="config-field" style={{ margin: 0 }}>
          <label htmlFor={id("prazo")}>Prazo (opcional)</label>
          <input id={id("prazo")} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </div>
      </div>

      <div className="config-field">
        <label htmlFor={id("prio")}>Prioridade</label>
        <select id={id("prio")} value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
          {(["critica", "alta", "media", "baixa"] as const).map((p) => (
            <option key={p} value={p}>{PRIORIDADE_META[p].label}</option>
          ))}
        </select>
      </div>

      <div className="config-field">
        <label htmlFor={id("status")}>Status</label>
        <select id={id("status")} value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)}>
          {COLS.map((c) => <option key={c.status} value={c.status}>{c.label}</option>)}
        </select>
      </div>

      {task?.atividade && task.atividade.length > 0 && (
        <details style={{ marginTop: 4, marginBottom: 10 }}>
          <summary style={{ cursor: "pointer", fontSize: ".82rem", color: "var(--text-secondary,var(--muted))" }}>Atividade ({task.atividade.length})</summary>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
            {[...task.atividade].reverse().map((ev, i) => (
              <div key={i} style={{ fontSize: ".8rem", color: "var(--text-secondary,var(--muted))" }}>
                <b style={{ color: "var(--text-primary,var(--text))" }}>{ATIVIDADE_LABEL[ev.tipo]}</b>
                {ev.detalhe ? ` — ${ev.detalhe}` : ""}{ocultaQuemCriou(task, minhaEmail) && ev.por !== minhaEmail ? "" : ` · ${ev.por}`} · {new Date(ev.em).toLocaleString("pt-BR")}
              </div>
            ))}
          </div>
        </details>
      )}

      {erro && <div className="note note-danger" role="alert" style={{ marginBottom: 10 }}>{erro}</div>}

      <div className="modal-btns">
        <button type="button" className="btn btn-primary" onClick={onSave} disabled={saving}>
          {saving ? "Salvando…" : erro ? "Tentar salvar de novo" : "Salvar Tarefa"}
        </button>
        <button
          type="button" className="btn btn-ghost" disabled={saving}
          onClick={() => { if (sujo && !confirm("Descartar as alterações não salvas?")) return; onClose(); }}
        >
          Cancelar
        </button>
        {task && onExcluir && (
          <button type="button" className="btn btn-danger" disabled={saving} onClick={() => void onExcluir()} style={{ marginLeft: "auto" }}>
            Excluir tarefa
          </button>
        )}
      </div>
    </Modal>
  );
}
