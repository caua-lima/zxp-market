"use client";

import { useEffect, useState } from "react";
import Modal from "@/components/Modal";
import { useAuth } from "@/lib/firebase/auth-context";
import { useAccess } from "@/components/tabs/AccessGuard";
import { SeloDoAviso } from "@/components/IconeDoAviso";
import { IconeAtencao } from "@/components/IconesDoTopo";
import { SimboloDaMarca } from "@/components/Marca";
import s from "@/components/avisos.module.css";
import { saveNotificationPreferences, watchNotificationPreferences } from "@/lib/firebase/data";
import {
  CRITICAL_NOTIFICATION_TYPES,
  DEFAULT_NOTIFICATION_PREFERENCES,
  FUSO_DA_OPERACAO,
  interpretarPreferencias,
  preferenciasParaGravar,
  TOGGLES_DA_EXPEDICAO,
  TOGGLES_DO_ATENDIMENTO,
  TOGGLES_GRAVADOS_SO_SE_DESLIGADOS,
  type NotificationPreferences,
  type NotificationTogglesKey,
} from "@/lib/domain/notification-preferences";

const TOGGLE_LABEL: Record<NotificationTogglesKey, string> = {
  sale_paid: "Venda padrão",
  sale_high_value: "Venda de alto valor",
  sale_low_margin: "Venda com margem baixa",
  sale_negative_margin: "Venda com prejuízo estimado",
  sale_cancelled: "Pedido cancelado",
  return_opened: "Devolução aberta",
  return_completed: "Devolução concluída",
  sales_summary: "Resumo de vendas agrupadas",
  sync_warning: "Alertas de sincronização",
  task_assigned: "Tarefas: atribuídas a mim, prazos, concluídas, travadas e anúncio pronto pra publicar",
  stock_low: "Full no mínimo (agendar coleta)",
  milestone: "Marcos e conquistas",
  question_new: "Pergunta nova de comprador",
  message_new: "Mensagem pós-venda nova",
  order_same_day: "Pedido de agência que caiu pra hoje depois das etiquetas",
};

/** Os fusos oferecidos: os do Brasil e Lisboa. Qualquer nome IANA válido gravado antes continua funcionando. */
const FUSOS: { id: string; rotulo: string }[] = [
  { id: "America/Sao_Paulo", rotulo: "Brasília (São Paulo, Rio, Belo Horizonte…)" },
  { id: "America/Manaus", rotulo: "Amazonas (Manaus)" },
  { id: "America/Cuiaba", rotulo: "Mato Grosso (Cuiabá)" },
  { id: "America/Fortaleza", rotulo: "Nordeste (Fortaleza, Recife, Salvador)" },
  { id: "America/Rio_Branco", rotulo: "Acre (Rio Branco)" },
  { id: "America/Noronha", rotulo: "Fernando de Noronha" },
  { id: "Europe/Lisbon", rotulo: "Lisboa" },
];

/** Os tipos que atravessam o silêncio, em português — vem da MESMA lista que o servidor usa. */
const CRITICOS_EM_TEXTO = [...CRITICAL_NOTIFICATION_TYPES]
  .map((t) => ({ sale_negative_margin: "venda com prejuízo", sale_cancelled: "pedido cancelado", return_completed: "devolução concluída", order_same_day: "pedido que caiu pra hoje", bill_due: "conta a pagar vencendo" } as Record<string, string>)[t])
  .filter(Boolean)
  .join(", ");

/** Uma opção: o texto à esquerda, a chave à direita. A linha inteira é o alvo do toque. */
function Opcao({ ligada, aoMudar, icone, titulo, children }: { ligada: boolean; aoMudar: () => void; icone?: string; titulo: string; children?: React.ReactNode }) {
  return (
    <label className={s.opcao}>
      {icone && <SeloDoAviso type={icone} />}
      <span className={s.dizer}>{titulo}{children && <small>{children}</small>}</span>
      <input type="checkbox" checked={ligada} onChange={aoMudar} />
    </label>
  );
}

const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/**
 * Área de configurações de notificação — "Configurações" no menu de notificações abre
 * isto. Cada usuário (owner e colaborador) tem a própria preferência,
 * gravada em usuarios/{uid}/preferences/notifications e aplicada pelo
 * backend na hora de decidir quem recebe cada push (ver
 * lib/notification-preferences.ts). Sem preferência salva ainda, os campos
 * já nascem preenchidos com o DEFAULT — mudar aqui é sempre uma escolha
 * explícita, nunca some nada por padrão.
 */
export default function NotificationSettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  // Hoje todo o time atende; se a capacidade for restringida, quem não atende nem vê estes toggles.
  const acesso = useAccess();
  const atende = acesso.podeVer("atendimento");
  // O aviso de pedido que caiu pra hoje é de quem separa (Etiquetas).
  const separa = acesso.podeVer("etiquetas");
  const [prefs, setPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  /** A leitura falhou: NÃO se sabe o que está salvo, então salvar por cima seria apagar às cegas. */
  const [erroDeLeitura, setErroDeLeitura] = useState(false);
  const [erroAoSalvar, setErroAoSalvar] = useState("");
  /** Campos salvos que estavam inválidos e voltaram ao padrão. */
  const [camposCorrigidos, setCamposCorrigidos] = useState<string[]>([]);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    if (!open || !user?.uid) return;
    const unsub = watchNotificationPreferences(user.uid, (data) => {
      // A MESMA validação que o servidor aplica ao enviar: o que a tela mostra é o que vale.
      const leitura = interpretarPreferencias(data);
      setPrefs(leitura.prefs);
      setCamposCorrigidos(leitura.estado === "invalida" ? leitura.problemas : []);
      setErroDeLeitura(false);
      setLoaded(true);
    }, () => setErroDeLeitura(true));
    return unsub;
  }, [open, user?.uid, tentativa]);

  function toggle(key: NotificationTogglesKey) {
    setPrefs((p) => ({ ...p, toggles: { ...p.toggles, [key]: !p.toggles[key] } }));
  }

  async function salvar() {
    if (!user?.uid) return;
    setSaving(true);
    setErroAoSalvar("");
    try {
      // Só grava o que passa na validação — campo inválido nunca chega ao banco.
      const valida = interpretarPreferencias(prefs);
      await saveNotificationPreferences(user.uid, preferenciasParaGravar(valida.prefs));
      onClose();
    } catch (err) {
      const recusado = (err as { code?: string } | null)?.code === "permission-denied";
      const desligouNovo = [...TOGGLES_GRAVADOS_SO_SE_DESLIGADOS].some((k) => prefs.toggles[k] === false);
      // Antes o erro sumia: o modal ficava aberto sem dizer que nada foi salvo.
      setErroAoSalvar(recusado && desligouNovo
        // As regras do Firestore ainda não conhecem os avisos de Atendimento (firestore.rules não publicado).
        ? "Ainda não dá para desligar os avisos novos (Atendimento, pedido que caiu pra hoje): falta publicar as regras novas do banco. O resto pode ser salvo com eles ligados."
        : "Não consegui salvar agora. Suas alterações continuam aqui — tente de novo.");
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <Modal open={open} onClose={onClose} wide>
      <div className={s.topo}>
        <SimboloDaMarca largura={52} />
        <div>
          <div className="modal-title">Configurações de notificação</div>
          <div className={s.situacao}>Só valem pra você: cada pessoa configura as suas.</div>
        </div>
      </div>

      {erroDeLeitura ? (
        <div role="alert">
          <div className={`${s.caixa} ${s.problema}`}>
            <b><IconeAtencao tamanho={16} />Não consegui ler suas preferências</b>
            Sem isso não dá pra mostrar o que você configurou, e salvar agora apagaria as suas escolhas sem
            você ver. Confira a conexão e tente de novo. Enquanto isso, o servidor segue usando o que está salvo.
          </div>
          <div className="modal-btns">
            <button type="button" className="btn btn-primary" onClick={() => { setErroDeLeitura(false); setLoaded(false); setTentativa((n) => n + 1); }}>Tentar de novo</button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Fechar</button>
          </div>
        </div>
      ) : !loaded ? (
        <div className="empty-state" role="status">Carregando…</div>
      ) : (
        <div className={s.corpo}>
          {camposCorrigidos.length > 0 && (
            <div role="status" className={`${s.caixa} ${s.atencao}`}>
              Alguns campos salvos estavam inválidos e voltaram ao padrão ({camposCorrigidos.join(", ")}). Salvar corrige de vez.
            </div>
          )}
          <div className={s.secao}>Quais avisos você quer receber</div>
          <div className={s.grupo}>
            {/* Sem chave de propósito: é o aviso que não pode ser esquecido (lib/financeiro/lembretes.ts). */}
            {acesso.isOwner && (
              <div className={s.opcao} style={{ cursor: "default" }}>
                <SeloDoAviso type="bill_due" />
                <span className={s.dizer}>Boleto e conta a pagar<small>3 dias antes e no dia do vencimento, mesmo no horário silencioso</small></span>
                <span className={s.sempre}>Sempre ligado</span>
              </div>
            )}
            {(Object.keys(TOGGLE_LABEL) as NotificationTogglesKey[])
              .filter((key) => atende || !TOGGLES_DO_ATENDIMENTO.has(key))
              .filter((key) => separa || !TOGGLES_DA_EXPEDICAO.has(key))
              .map((key) => <Opcao key={key} icone={key} titulo={TOGGLE_LABEL[key]} ligada={prefs.toggles[key]} aoMudar={() => toggle(key)} />)}
          </div>

          <div className={s.secao}>Como eles chegam</div>
          <div className={s.grupo}>
            <Opcao titulo="Somente os avisos críticos" ligada={prefs.onlyCritical} aoMudar={() => setPrefs((p) => ({ ...p, onlyCritical: !p.onlyCritical }))}>
              O resto continua na Central, só não toca no aparelho. São críticos: {CRITICOS_EM_TEXTO}.
            </Opcao>
            <Opcao titulo="Agrupar vendas rápidas" ligada={prefs.groupFastSales} aoMudar={() => setPrefs((p) => ({ ...p, groupFastSales: !p.groupFastSales }))}>
              As 3 primeiras vendas de uma rajada (90 s) chegam uma a uma; da 4ª em diante você recebe um resumo,
              atualizado com o número final. Precisa de &quot;Resumo de vendas agrupadas&quot; ligado acima.
            </Opcao>
            <Opcao titulo="Mostrar valores no aviso" ligada={prefs.showFinancialValuesInPush} aoMudar={() => setPrefs((p) => ({ ...p, showFinancialValuesInPush: !p.showFinancialValuesInPush }))}>
              Desligado, a tela de bloqueio mostra só o aviso e o produto, sem valor, lucro nem margem. Dentro do app
              você continua vendo tudo.
            </Opcao>
          </div>

          <div className={`config-field ${s.campo}`}>
            <label htmlFor="notifcfg-1">Venda de alto valor a partir de (R$)</label>
            <input id="notifcfg-1"
              type="number" min="0" step="10" value={prefs.highValueThreshold}
              onChange={(e) => setPrefs((p) => ({ ...p, highValueThreshold: parseFloat(e.target.value) || 0 }))}
            />
            <div className="hint">
              Vale só pra você e só pro aviso no aparelho: desse valor pra cima, a venda chega como &quot;alto valor&quot;.
              A Central guarda a classificação da operação e não muda.
            </div>
          </div>

          <div className={s.secao}>Horário silencioso</div>
          <div className={s.grupo}>
            <Opcao titulo="Ativar horário silencioso" ligada={prefs.quietHoursEnabled} aoMudar={() => setPrefs((p) => ({ ...p, quietHoursEnabled: !p.quietHoursEnabled }))}>
              Dentro do horário, os avisos comuns ficam só na Central e não são reenviados depois.
            </Opcao>
            {prefs.quietHoursEnabled && (
              <Opcao titulo="Avisos críticos atravessam o silêncio" ligada={prefs.quietHoursCriticalBypass} aoMudar={() => setPrefs((p) => ({ ...p, quietHoursCriticalBypass: !p.quietHoursCriticalBypass }))}>
                Críticos: {CRITICOS_EM_TEXTO}. Se você desligou aquele aviso lá em cima, ele não chega nem assim.
              </Opcao>
            )}
          </div>
          {prefs.quietHoursEnabled && (
            <>
              <div className="form-grid">
                <div className={`config-field ${s.campo}`}>
                  <label htmlFor="notifcfg-2">Início</label>
                  <input id="notifcfg-2" type="time" value={prefs.quietHoursStart} onChange={(e) => setPrefs((p) => ({ ...p, quietHoursStart: e.target.value }))} />
                </div>
                <div className={`config-field ${s.campo}`}>
                  <label htmlFor="notifcfg-3">Fim</label>
                  <input id="notifcfg-3" type="time" value={prefs.quietHoursEnd} onChange={(e) => setPrefs((p) => ({ ...p, quietHoursEnd: e.target.value }))} />
                </div>
              </div>
              {prefs.quietHoursStart === prefs.quietHoursEnd && (
                <div role="status" className={`${s.caixa} ${s.atencao}`}>
                  Início e fim iguais não silenciam nada. Para cobrir a noite, use por exemplo 22:30 → 07:30.
                </div>
              )}
              <div className={`config-field ${s.campo}`}>
                <label htmlFor="notifcfg-4">Fuso do horário</label>
                <select id="notifcfg-4"
                  value={prefs.quietHoursTimezone}
                  onChange={(e) => setPrefs((p) => ({ ...p, quietHoursTimezone: e.target.value }))}
                >
                  {!FUSOS.some((f) => f.id === prefs.quietHoursTimezone) && (
                    <option value={prefs.quietHoursTimezone}>{prefs.quietHoursTimezone}</option>
                  )}
                  {FUSOS.map((f) => <option key={f.id} value={f.id}>{f.rotulo}{f.id === FUSO_DA_OPERACAO ? " — padrão" : ""}</option>)}
                </select>
              </div>
              <div role="group" aria-label="Dias em que a noite começa">
                <div className={s.secao}>Dias em que a noite começa</div>
                <div className={s.dias} style={{ marginTop: 12 }}>
                  {DIAS.map((label, idx) => (
                    <label key={idx} className={s.dia}>
                      <input
                        type="checkbox"
                        checked={prefs.quietHoursDays.includes(idx)}
                        onChange={() => setPrefs((p) => ({
                          ...p,
                          quietHoursDays: p.quietHoursDays.includes(idx) ? p.quietHoursDays.filter((d) => d !== idx) : [...p.quietHoursDays, idx],
                        }))}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </>
          )}

          {erroAoSalvar && <div role="alert" className={`${s.caixa} ${s.problema}`}>{erroAoSalvar}</div>}
          <div className="modal-btns">
            <button type="button" className="btn btn-primary" onClick={salvar} disabled={saving}>{saving ? "Salvando…" : "Salvar preferências"}</button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
