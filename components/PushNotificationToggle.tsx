"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/firebase/auth-context";
import { useAccess } from "@/components/tabs/AccessGuard";
import { authedFetch } from "@/lib/api/authed-fetch";
import {
  aguardarRecebimento,
  aoMudarVinculoDoPush,
  coletarDiagnosticoLocal,
  disablePushNotifications,
  enablePushNotifications,
  getDeviceId,
  getPushStatus,
  precisaDeOrientacaoIOS,
} from "@/lib/firebase/push";
import {
  montarDiagnostico,
  type DiagnosticoLocal,
  type DiagnosticoServidor,
  type SecaoDoDiagnostico,
} from "@/lib/domain/diagnostico-push";
import NotificationSettings from "@/components/NotificationSettings";
import Modal from "@/components/Modal";
import {
  IconeAjustes, IconeAparelho, IconeAparelhoBloqueado, IconeAtencao, IconeCerto, IconeDuvida, IconeErrado, IconeExame, IconeSeta, IconeSino,
} from "@/components/IconesDoTopo";
import { SeloDoAviso } from "@/components/IconeDoAviso";
import { SimboloDaMarca } from "@/components/Marca";
import s from "@/components/avisos.module.css";

/** `tipo` é o do aviso de verdade: dá o mesmo ícone e a mesma cor. */
const CENARIOS: { id: string; label: string; tipo?: string; soDono?: boolean }[] = [
  { id: "bill_due", label: "Boleto a vencer", soDono: true },
  { id: "task_assigned", label: "Nova tarefa" },
  { id: "sale_paid", label: "Venda padrão" },
  { id: "sale_high_value", label: "Venda de alto valor" },
  { id: "sale_low_margin", label: "Venda com margem baixa" },
  { id: "sale_negative_margin", label: "Venda com prejuízo" },
  { id: "sale_cancelled", label: "Cancelamento" },
  { id: "return_completed", label: "Devolução concluída" },
  { id: "sales_summary", label: "Resumo agrupado" },
  { id: "unavailable", label: "Venda ainda sem o lucro", tipo: "sale_paid" },
];

type ResultadoTeste = {
  ok: boolean;
  scenario: string;
  eventId?: string;
  title?: string; body?: string; horario?: string;
  resultado?: "aceito" | "pendente" | "suprimido" | "falha" | "sem_registro";
  explicacao?: string;
  error?: string;
};

/** O que o SERVICE WORKER deste aparelho viu do push do teste. */
type Observacao =
  | { estado: "aguardando" }
  | { estado: "exibido"; em: number }
  | { estado: "recebido_sem_exibir"; erro: string }
  | { estado: "nao_observado" };

/** Cor E ícone por nível: a cor nunca é o único sinal. */
const NIVEL: Record<SecaoDoDiagnostico["nivel"], { classe: string; Icone: typeof IconeCerto; dito: string }> = {
  ok: { classe: s.ok, Icone: IconeCerto, dito: "Certo: " },
  atencao: { classe: s.atencao, Icone: IconeAtencao, dito: "Atenção: " },
  problema: { classe: s.problema, Icone: IconeErrado, dito: "Problema: " },
  desconhecido: { classe: s.neutro, Icone: IconeDuvida, dito: "Não sei: " },
};
const VEREDITO: Record<NonNullable<ResultadoTeste["resultado"]>, { nivel: SecaoDoDiagnostico["nivel"]; titulo: string }> = {
  aceito: { nivel: "ok", titulo: "O servidor entregou ao Firebase" },
  pendente: { nivel: "atencao", titulo: "O Firebase não aceitou ainda" },
  suprimido: { nivel: "problema", titulo: "O servidor não enviou" },
  sem_registro: { nivel: "problema", titulo: "Este aparelho não está registrado" },
  falha: { nivel: "problema", titulo: "O envio falhou" },
};

function Caixa({ nivel, titulo, papel, children }: { nivel: SecaoDoDiagnostico["nivel"]; titulo?: string; papel?: "status" | "alert"; children: React.ReactNode }) {
  const { classe, Icone, dito } = NIVEL[nivel];
  return (
    <div className={`${s.caixa} ${classe}`} role={papel}>
      {titulo && <b><Icone tamanho={16} /><span><span className="sr-only">{dito}</span>{titulo}</span></b>}
      {children}
    </div>
  );
}

/**
 * Botão pra ligar/desligar notificação de venda NESTE dispositivo, mais um
 * menu único com os cenários de teste e o atalho pra configurações — os
 * dois viviam em botões separados, e somados ao sino da Central de
 * Notificações (componente irmão, no topbar) a barra ficava com dois ícones
 * de sino visualmente idênticos e sem espaço pra todo mundo no celular
 * (ver globals.css .topbar-actions). Reduzido pra 2 botões: o toggle em si
 * (ícone de aparelho, não de sino — não é a Central, é "neste dispositivo")
 * e um "⋯" que abre tanto o teste quanto as configurações.
 *
 * Tem um indicador visual sempre visível (a bolinha no canto do ícone)
 * porque o rótulo de texto some no celular pra não estourar a barra — sem a
 * bolinha, não sobraria nenhum jeito de ver o estado lá.
 */
export function PushNotificationToggle() {
  const { user } = useAuth();
  const { isOwner, papel } = useAccess();
  /** O funcionário não vê venda: os textos e o teste falam de tarefa. */
  const equipe = papel === "equipe";
  const cenarioDoBotao = equipe ? "task_assigned" : "sale_paid";
  const [status, setStatus] = useState<"unsupported" | "off" | "on" | "denied" | "loading">("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [menuAberto, setMenuAberto] = useState(false);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoTeste | null>(null);
  const [observacao, setObservacao] = useState<Observacao | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [diagnosticando, setDiagnosticando] = useState(false);
  const [diagnostico, setDiagnostico] = useState<{ secoes: SecaoDoDiagnostico[]; bruto: Record<string, unknown> } | null>(null);
  const [admin, setAdmin] = useState<{ carregando: boolean; dados: Record<string, unknown> | null } | null>(null);

  // O estado é DA PESSOA na tela neste aparelho: recalcula quando ela muda e
  // quando o registro é reconciliado (login, troca de conta, token rodado).
  const emailAtual = user?.email ?? null;
  useEffect(() => {
    let vivo = true;
    const atualizar = () => { getPushStatus(emailAtual).then((s) => { if (vivo) setStatus(s); }); };
    atualizar();
    const solta = aoMudarVinculoDoPush(atualizar);
    return () => { vivo = false; solta(); };
  }, [emailAtual]);

  async function toggle() {
    if (!user?.email || busy) return;
    setBusy(true);
    setError("");
    setResultado(null);
    try {
      if (status === "on") {
        const res = await disablePushNotifications(user.email.toLowerCase());
        if (res.ok) {
          setStatus("off");
          if (res.pendente) setError("Desativado neste aparelho. O servidor será atualizado quando houver conexão.");
        } else {
          // Continua ativo: dizer "desligado" com o registro ainda no servidor
          // era o que fazia o push seguir chegando depois de a pessoa desligar.
          setError(res.error);
        }
      } else {
        const res = await enablePushNotifications(user.email.toLowerCase());
        if (res.ok) {
          setStatus("on");
        } else {
          setError(res.error);
          setStatus(await getPushStatus(user.email));
        }
      }
    } finally {
      setBusy(false);
    }
  }

  /**
   * Diagnóstico por CAMADA: aparelho, vínculo, conta, outros aparelhos, servidor e
   * o que este aparelho observou. Cada uma diz o que sabe e o que não sabe — e
   * nenhuma manda reinstalar como primeiro passo (isso apaga o armazenamento do
   * aparelho e não corrige erro do servidor).
   */
  async function rodarDiagnostico() {
    if (diagnosticando || !user?.email) return;
    setDiagnosticando(true);
    setMenuAberto(false);
    try {
      const local: DiagnosticoLocal = await coletarDiagnosticoLocal(user.email);
      let servidor: DiagnosticoServidor | null = null;
      try {
        const res = await authedFetch(`/api/push/diagnostico?deviceId=${encodeURIComponent(getDeviceId())}`, { cache: "no-store" });
        if (res.ok) servidor = (await res.json()) as DiagnosticoServidor;
        // 403: o servidor recusou por falta de acesso — é uma resposta, e é a certa.
        else if (res.status === 403) servidor = { acesso: "sem_acesso", preferencias: "ausente", aparelhos: { total: 0, esteRegistrado: null }, ultimosEnvios: [] };
      } catch { /* sem resposta: as camadas do servidor ficam "desconhecido" */ }
      setDiagnostico({ secoes: montarDiagnostico(local, servidor), bruto: { aparelho: local, servidor } });
    } catch (err) {
      setDiagnostico({
        secoes: [{ id: "aparelho", titulo: "Diagnóstico", nivel: "desconhecido", linhas: [err instanceof Error ? err.message : "Falha ao diagnosticar."] }],
        bruto: {},
      });
    } finally {
      setDiagnosticando(false);
    }
  }

  /** Só o dono: o diagnóstico da CADEIA de vendas (webhook do ML, cron, aparelhos do time). Não é sobre este aparelho. */
  async function rodarDiagnosticoDoSistema() {
    setAdmin({ carregando: true, dados: null });
    try {
      const res = await authedFetch("/api/ml/diagnostico-push", { cache: "no-store" });
      setAdmin({ carregando: false, dados: res.ok ? await res.json() : { erro: `HTTP ${res.status}` } });
    } catch {
      setAdmin({ carregando: false, dados: { erro: "sem resposta" } });
    }
  }

  /**
   * Dispara um push de TESTE — só pro aparelho que você está usando —, e mostra o
   * que aconteceu com ESSE aparelho: o que o servidor fez, e depois o que o
   * aparelho observou (o Service Worker recebeu? exibiu?). Não é uma venda: é um
   * aviso do tipo "teste", marcado como TESTE, que não vai pra Central do time.
   */
  async function testarCenario(scenario: string) {
    if (enviando) return;
    setEnviando(scenario);
    setMenuAberto(false);
    setObservacao(null);
    try {
      const res = await authedFetch("/api/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario, deviceId: getDeviceId() }),
      });
      const json = (await res.json().catch(() => null)) as ResultadoTeste | null;
      setResultado(json ?? { ok: false, scenario, error: "Resposta inválida" });

      // O servidor só sabe que o Firebase ACEITOU. Quem sabe se chegou é o aparelho.
      if (json?.ok && json.resultado === "aceito" && json.eventId) {
        setObservacao({ estado: "aguardando" });
        const visto = await aguardarRecebimento(json.eventId);
        setObservacao(!visto ? { estado: "nao_observado" }
          : visto.erro ? { estado: "recebido_sem_exibir", erro: visto.erro }
          : { estado: "exibido", em: visto.exibidoEm ?? visto.recebidoEm });
      }
    } catch (err) {
      setResultado({ ok: false, scenario, error: err instanceof Error ? err.message : "Falha ao enviar" });
    } finally {
      setEnviando(null);
      // Sem auto-fechar: é um Modal de verdade (não a caixinha flutuante de antes,
      // que sumia sozinha em 12s e podia levar o usuário a achar que "não apareceu
      // nada" quando na real só piscou rápido demais). Fecha só quando tocar em "Fechar".
    }
  }

  if (status === "unsupported" || status === "loading") return null;

  // O aparelho, não o sino — o sino já é o ícone da Central de Notificações
  // (histórico de vendas/alertas). Este botão é sobre ESTE aparelho
  // especificamente; o mesmo glifo dos dois lado a lado parecia sino duplicado.
  const icone = status === "denied" ? <IconeAparelhoBloqueado tamanho={16} /> : <IconeAparelho tamanho={16} />;
  const texto = status === "on" ? "Notificações ativas" : status === "denied" ? "Avisos bloqueados" : "Ativar notificações";
  const title = status === "denied"
    ? "Notificações bloqueadas nas configurações do navegador/site — libere lá antes de tentar de novo."
    : status === "on"
      ? `Você recebe uma notificação neste dispositivo a cada ${equipe ? "tarefa" : "venda"} nova. Clique pra desativar.`
      : `Ativa notificação neste dispositivo a cada ${equipe ? "tarefa" : "venda"} nova.`;

  // Cor da bolinha: verde = ativo, vermelho = bloqueado, cinza = ainda não ativado.
  const cor = { "--cor": status === "on" ? "var(--success)" : status === "denied" ? "var(--danger)" : "var(--muted)" } as React.CSSProperties;
  const situacao = status === "on" ? "Ligadas neste aparelho" : status === "denied" ? "Bloqueadas neste aparelho" : "Desligadas neste aparelho";
  const veredito = VEREDITO[resultado?.resultado ?? "falha"];
  const fecharResultado = () => { setResultado(null); setObservacao(null); };
  const fecharDiagnostico = () => { setDiagnostico(null); setAdmin(null); };

  return (
    <div className={s.botoes}>
      <div className={s.ancora}>
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={toggle}
          disabled={busy || status === "denied"}
          title={title}
          aria-label={`${texto} — clique pra ${status === "on" ? "desativar" : "ativar"}`}
        >
          {busy ? "…" : (
            <>
              <span className={s.aparelho}>
                {icone}
                {/* Indicador sempre visível — sobrevive ao rótulo de texto
                    sumindo no celular (.push-label, ver globals.css). */}
                <span aria-hidden className={s.bolinha} style={cor} />
              </span>
              <span className="push-label">{texto}</span>
            </>
          )}
        </button>
        {error && <div className={s.erroDoBotao} role="alert">{error}</div>}
      </div>

      <button
        type="button"
        className="btn btn-ghost btn-xs"
        onClick={() => setMenuAberto(true)}
        disabled={!!enviando}
        title="Testar notificação e configurações"
        aria-label="Mais ações de notificação"
        aria-expanded={menuAberto}
      >
        {enviando ? "…" : "⋯"}
      </button>

      {/* Modal em vez de dropdown ancorado no botão: no celular, a barra de
          ações do topo tem overflow-x:auto (pra poder rolar quando não cabe
          tudo) — e por regra do CSS, definir overflow só num eixo faz o
          navegador cortar o outro eixo também (overflow-y vira "auto"
          escondido). O menu abria, mas ficava CORTADO pelo container,
          invisível mesmo estando no DOM. Modal usa position:fixed, que
          escapa desse corte. */}
      {menuAberto && (
        <Modal open onClose={() => setMenuAberto(false)}>
          <div className={s.topo}>
            <SimboloDaMarca largura={52} />
            <div>
              <div className="modal-title">Notificações</div>
              <div className={s.situacao} style={cor}><i aria-hidden />{situacao}</div>
            </div>
          </div>
          {/* iOS: o web push só existe no app instalado E pede um gesto na hora de ativar (WebKit). */}
          {precisaDeOrientacaoIOS() && (
            <div role="note" className={`${s.caixa} ${s.atencao}`}>
              <b><IconeAtencao tamanho={16} />iPhone e iPad</b>
              As notificações só funcionam com o app na Tela de Início. Toque em Compartilhar →
              <i> Adicionar à Tela de Início</i>, abra o app por lá e toque no ícone do celular, no topo — o iOS só permite ativar
              notificações a partir de um toque seu dentro do app instalado (iOS 16.4 ou superior).
            </div>
          )}
          <button type="button" onClick={() => testarCenario(cenarioDoBotao)} disabled={!!enviando} className={`btn btn-primary ${s.testar}`}>
            {enviando === cenarioDoBotao ? "Enviando…" : <><IconeSino tamanho={17} /> Testar neste aparelho</>}
          </button>
          <p className={s.nota}>
            Só este aparelho recebe, marcado como TESTE. Não entra na Central do time.
            {status !== "on" && " Aqui as notificações ainda não estão ligadas: o teste roda mesmo assim e diz o motivo se não chegar."}
          </p>

          <div className={s.secao}>Ajustes</div>
          <div className={s.ferramentas}>
            <button type="button" onClick={() => { setMenuAberto(false); setSettingsOpen(true); }} className={s.linha}>
              <IconeAjustes tamanho={20} />
              <span>Configurações<small>Quais avisos você recebe e o horário silencioso</small></span>
              <IconeSeta tamanho={16} className={s.seta} />
            </button>
            <button type="button" onClick={rodarDiagnostico} disabled={diagnosticando} className={s.linha}>
              <IconeExame tamanho={20} />
              <span>{diagnosticando ? "Verificando…" : "Diagnosticar notificações"}<small>Não chegou? Mostra onde o aviso parou</small></span>
              <IconeSeta tamanho={16} className={s.seta} />
            </button>
          </div>

          <div className={s.secao}>Ver como fica cada tipo de aviso</div>
          <div className={s.modelos}>
            {CENARIOS.filter((c) => (!c.soDono || isOwner) && (!equipe || c.id === "task_assigned")).map((c) => (
              <button key={c.id} type="button" onClick={() => testarCenario(c.id)} disabled={!!enviando} className={s.modelo}>
                <SeloDoAviso type={c.tipo ?? c.id} />
                {enviando === c.id ? "Enviando…" : c.label}
              </button>
            ))}
          </div>
          <div className="modal-btns">
            <button type="button" className="btn btn-ghost" onClick={() => setMenuAberto(false)}>Fechar</button>
          </div>
        </Modal>
      )}

      {/* Modal em vez de caixinha flutuante perto do botão: no celular, com a
          barra de topo lotada, uma caixinha ancorada no botão facilmente saía
          da tela ou ficava atrás de outro elemento — resultado do teste
          parecia "não aparece nada" mesmo quando o servidor respondeu certo. */}
      {resultado && (
        <Modal open onClose={fecharResultado}>
          <div className={s.topo}>
            <SimboloDaMarca largura={52} />
            <div>
              <div className="modal-title">{resultado.ok ? "Resultado do teste" : "Falha no teste"}</div>
              {resultado.horario && <div className={s.situacao}>Enviado às {new Date(resultado.horario).toLocaleTimeString("pt-BR")}</div>}
            </div>
          </div>
          {resultado.ok ? (
            <>
              <div className={s.amostra}>
                <SeloDoAviso type={CENARIOS.find((c) => c.id === resultado.scenario)?.tipo ?? resultado.scenario} />
                <span><b>{resultado.title}</b>{resultado.body}</span>
              </div>
              <Caixa nivel={veredito.nivel} titulo={veredito.titulo}>{resultado.explicacao}</Caixa>

              {/* O que ESTE APARELHO viu. É a única prova de que chegou — o servidor só sabe que o Firebase aceitou. */}
              {observacao?.estado === "aguardando" && <Caixa nivel="desconhecido" papel="status">Aguardando este aparelho confirmar o recebimento…</Caixa>}
              {observacao?.estado === "exibido" && (
                <Caixa nivel="ok" titulo="Este aparelho recebeu e exibiu" papel="status">Às {new Date(observacao.em).toLocaleTimeString("pt-BR")}.</Caixa>
              )}
              {observacao?.estado === "recebido_sem_exibir" && (
                <Caixa nivel="problema" titulo="O aparelho recebeu, mas o sistema não deixou exibir" papel="alert">
                  Confira a permissão de notificações do app nas configurações do sistema ({observacao.erro}).
                </Caixa>
              )}
              {observacao?.estado === "nao_observado" && (
                <Caixa nivel="atencao" titulo="Este aparelho não confirmou em 12 segundos" papel="status">
                  O Firebase aceitou. Pode ter demorado (rede, economia de bateria) ou o Service Worker está antigo: rode
                  &quot;Diagnosticar notificações&quot; antes de qualquer outra coisa.
                </Caixa>
              )}
            </>
          ) : (
            <Caixa nivel="problema" titulo="Não consegui enviar">{resultado.error}</Caixa>
          )}
          <div className="modal-btns">
            <button type="button" className="btn btn-ghost" onClick={fecharResultado}>Fechar</button>
          </div>
        </Modal>
      )}

      {diagnostico && (
        <Modal open onClose={fecharDiagnostico}>
          <div className={s.topo}>
            <SimboloDaMarca largura={52} />
            <div className="modal-title">Diagnóstico das notificações</div>
          </div>
          {diagnostico.secoes.map((x) => (
            <Caixa key={x.id} nivel={x.nivel} titulo={x.titulo}>{x.linhas.map((l, i) => <div key={i}>{l}</div>)}</Caixa>
          ))}

          {isOwner && (
            <div className={s.ferramentas}>
              <button type="button" className={s.linha} onClick={rodarDiagnosticoDoSistema} disabled={admin?.carregando}>
                <IconeExame tamanho={20} />
                <span>{admin?.carregando ? "Consultando…" : "Diagnóstico do sistema"}<small>Mercado Livre, rotinas do dia, avisos de boleto e o time. Só Master vê.</small></span>
              </button>
              {admin?.dados && <pre className={s.bruto}>{JSON.stringify(admin.dados, null, 2)}</pre>}
            </div>
          )}

          <details className={s.dados}>
            <summary>Dados completos (pra copiar num relato)</summary>
            <pre>{JSON.stringify(diagnostico.bruto, null, 2)}</pre>
          </details>
          <div className="modal-btns">
            <button type="button" className="btn btn-ghost" onClick={fecharDiagnostico}>Fechar</button>
          </div>
        </Modal>
      )}

      <NotificationSettings open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
