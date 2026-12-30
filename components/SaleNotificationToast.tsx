"use client";

import { categoriaVisual, rotuloDaAcaoDoAviso } from "@/lib/domain/categoria-notificacao";
import { useState } from "react";
import { SeloDoAviso } from "@/components/IconeDoAviso";
import { SimboloDaMarca } from "@/components/Marca";
import { NOME_DA_OPERACAO_LEGADA, marcaNaTela } from "@/lib/marca";
import type { ForegroundPushEvent } from "@/lib/firebase/push";

type ItemPedido = { title: string; quantity: number };

/** Nunca deixa um JSON malformado (ou ausente) derrubar o toast — sem itens é só "sem detalhe pra expandir", não erro. */
function parseItens(json: string | undefined): ItemPedido[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((i) => i && typeof i.title === "string") : [];
  } catch {
    return [];
  }
}

type Tone = "success" | "warning" | "danger" | "info";

function toneDeTipo(type: string): Tone {
  switch (type) {
    case "sale_high_value": return "success";
    case "sale_low_margin": return "warning";
    case "sale_negative_margin": case "sale_cancelled": case "return_completed": case "return_opened": return "danger";
    case "sale_paid": case "task_done": return "success";
    // task_assigned: o payload de push não carrega a severidade (warning só
    // pra prioridade alta/crítica) — isso é decidido no evento persistido,
    // visível na Central. Aqui, no toast, fica sempre "info" por simplicidade.
    case "task_assigned": return "info";
    case "task_due": case "task_blocked": case "bill_due": return "warning";
    default: return "info";
  }
}

/** "14:32". Vazio se a hora não veio legível: hora inventada é pior que nenhuma. */
function horaDoAviso(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function fmtBRL(v: string | undefined): string | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Vendas com classificação financeira — as únicas em que "resultado em atualização" faz sentido. */
const TIPOS_DE_VENDA = new Set(["sale_paid", "sale_high_value", "sale_low_margin", "sale_negative_margin"]);

/** O rótulo do botão principal: descreve pra ONDE ele leva, em vez de todo aviso virar "Ver pedido". */
export function SaleNotificationToast({
  event,
  onClose,
  onNavigate,
  onPausar,
  onRetomar,
}: {
  event: ForegroundPushEvent;
  onClose: () => void;
  onNavigate: (deepLink: string) => void;
  /** Mouse ou foco em cima: o prazo de fechamento congela pra o botão não sumir enquanto se estende a mão. */
  onPausar?: () => void;
  onRetomar?: () => void;
}) {
  const tone = toneDeTipo(event.type);
  // role="alert" interrompe leitor de tela na hora (prejuízo/cancelamento —
  // o usuário precisa saber já); venda normal usa "status", que só anuncia
  // na próxima pausa natural, sem atropelar o que a pessoa estava lendo.
  const role = tone === "danger" ? "alert" : "status";
  const grossFmt = fmtBRL(event.grossAmount);
  const lucroFmt = fmtBRL(event.estimatedProfit);
  // "Em atualização" só quando o cálculo financeiro de uma VENDA está mesmo indisponível. Antes valia
  // pra qualquer aviso sem lucro — tarefa, marco, teste e a versão sem financeiro de um member
  // (que não tem lucro por PRIVACIDADE, não por atraso) diziam "resultado financeiro em atualização".
  const emAtualizacao = TIPOS_DE_VENDA.has(event.type) && event.financialState === "unavailable";
  const rotulo = rotuloDaAcaoDoAviso(event.type, { orderId: event.orderId, deepLink: event.deepLink });
  const conquista = categoriaVisual(event.type) === "conquista";
  const ehTeste = event.type === "test";
  const itens = parseItens(event.itensJson);
  const [expandido, setExpandido] = useState(false);

  return (
    <div
      className={`sale-toast sale-toast-${tone}${conquista ? " sale-toast-conquista" : ""}`}
      role={role}
      aria-live={tone === "danger" ? "assertive" : "polite"}
      onPointerEnter={onPausar}
      onPointerLeave={onRetomar}
      // Foco de teclado também pausa: quem navega por Tab precisa do mesmo tempo que quem usa o mouse.
      onFocusCapture={onPausar}
      onBlurCapture={onRetomar}
    >
      {/* A assinatura de quem avisa, como a do sistema: marca, hora e fechar. */}
      <div className="sale-toast-marca">
        <SimboloDaMarca largura={26} />
        <span className="sale-toast-nome">{marcaNaTela() === "vazxpress" ? NOME_DA_OPERACAO_LEGADA : "ZXP Market"}</span>
        <span className="sale-toast-hora tabular-nums">{horaDoAviso(event.timestamp)}</span>
        <button type="button" className="sale-toast-close" onClick={onClose} aria-label="Fechar notificação">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <div className="sale-toast-head">
        <SeloDoAviso type={event.type} />
        <div className="sale-toast-texto">
          <div className="sale-toast-title">
            {ehTeste && !/^TESTE/i.test(event.title) && <span className="aviso-teste">TESTE</span>}
            {event.title}
          </div>
          {event.productName && <div className="sale-toast-product">{event.productName}</div>}
          {/* Conta, tarefa, Full, conquista: o texto é o aviso. Sem ele, "Vence hoje: Aluguel" saía sem o valor. */}
          {!event.productName && event.body && <div className="sale-toast-body">{event.body}</div>}
          {event.orderId && <div className="sale-toast-sub">Pedido #{event.orderId}</div>}
        </div>
      </div>

      {itens.length > 1 && (
        <>
          <button
            type="button"
            className="sale-toast-expand-btn"
            onClick={() => setExpandido((v) => !v)}
            aria-expanded={expandido}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ transform: expandido ? "rotate(90deg)" : "none", transition: "transform .15s" }}><path d="M9 6l6 6-6 6" /></svg>
            {expandido ? "Ocultar itens" : `Ver ${itens.length} itens`}
          </button>
          {expandido && (
            <ul className="sale-toast-itens">
              {itens.map((it, i) => (
                <li key={i}>
                  <span>{it.title}</span>
                  <span className="tabular-nums">{it.quantity > 1 ? `×${it.quantity}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {grossFmt && <div className="sale-toast-value tabular-nums">{grossFmt}</div>}

      {emAtualizacao ? (
        <span className="sale-toast-updating">Resultado financeiro em atualização</span>
      ) : (
        lucroFmt && (
          <div className="sale-toast-finance tabular-nums">
            Lucro estimado <b>{lucroFmt}</b>
            {event.estimatedMargin && <> · margem <b>{event.estimatedMargin.replace(".", ",")}%</b></>}
          </div>
        )
      )}

      {rotulo && (
        <div className="sale-toast-actions">
          <button type="button" className="btn btn-primary btn-xs" onClick={() => onNavigate(event.deepLink)}>{rotulo}</button>
          {event.orderId && <button type="button" className="btn btn-ghost btn-xs" onClick={() => onNavigate("/")}>Ver dashboard</button>}
        </div>
      )}
    </div>
  );
}
