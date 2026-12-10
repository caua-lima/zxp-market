"use client";

import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/firebase/auth-context";
import { assistirFeed, marcarDispensado } from "@/lib/firebase/notificacoes";
import type { NotificationEvent } from "@/lib/domain/notifications";
import { horaNoFuso, pedidosPraHojeNaTela } from "@/lib/domain/pedido-pra-hoje";

/**
 * A faixa "Caiu pra hoje": os pedidos de agência que entraram depois das
 * etiquetas impressas e precisam sair HOJE (lib/domain/pedido-pra-hoje).
 *
 * Lê o feed pessoal de quem está logado — o aviso é direcionado a quem usa
 * Etiquetas, então a Colaboradora vê os dela no /tarefas e no /etiquetas, e o
 * dono na aba Etiquetas. "Já imprimi" dispensa o item só pra quem tocou.
 *
 * `previa` mostra exemplos fixos, sem banco — é a tela de demonstração.
 */
export type ItemPraHoje = Pick<NotificationEvent, "id" | "orderId" | "productName" | "quantity" | "prazoDeDespacho" | "tempo" | "dismissedBy"> & { type?: string };

export function ListaCaiuPraHoje({ itens, onFeito, ocupado }: { itens: ItemPraHoje[]; onFeito?: (id: string) => void; ocupado?: string | null }) {
  if (itens.length === 0) return null;
  return (
    <section className="pra-hoje" aria-live="polite" aria-label="Pedidos que caíram pra hoje">
      <div className="pra-hoje-cabeca">
        <span className="pra-hoje-selo" aria-hidden>!</span>
        <div>
          <div className="pra-hoje-titulo">
            {itens.length === 1 ? "1 pedido caiu pra hoje" : `${itens.length} pedidos caíram pra hoje`}
          </div>
          <div className="pra-hoje-sub">Entraram depois das etiquetas impressas: imprimir e despachar hoje.</div>
        </div>
      </div>
      <ul className="pra-hoje-lista">
        {itens.map((e) => {
          const quando = e.tempo?.ocorreuEm ?? e.tempo?.detectadoEm;
          return (
            <li key={e.id} className="pra-hoje-item">
              <div className="pra-hoje-hora"><span>caiu</span>{quando ? horaNoFuso(quando) : "—"}</div>
              <div className="pra-hoje-info">
                <div className="pra-hoje-produto">
                  {e.productName || "Pedido"}{e.quantity ? <span className="pra-hoje-qtd"> ×{e.quantity}</span> : null}
                </div>
                <div className="pra-hoje-pedido">Pedido {e.orderId}</div>
                {e.prazoDeDespacho ? <div className="pra-hoje-prazo">Despachar até {horaNoFuso(e.prazoDeDespacho)}</div> : null}
              </div>
              {onFeito && (
                <button type="button" className="btn btn-sm pra-hoje-feito" disabled={ocupado === e.id} onClick={() => onFeito(e.id)}>
                  {ocupado === e.id ? "…" : "Já imprimi"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function CaiuPraHoje() {
  const { user } = useAuth();
  const email = String(user?.email ?? "").toLowerCase();
  const [itens, setItens] = useState<NotificationEvent[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [agora, setAgora] = useState(() => Date.now());

  useEffect(() => {
    if (!email) return;
    // 40 basta: o feed pessoal é pequeno, e o que importa é só o de hoje.
    return assistirFeed({ tipo: "pessoal", email }, (p) => setItens(p.itens), () => setItens([]), 40);
  }, [email]);

  // Vira o dia com a tela aberta: a faixa de ontem some sozinha.
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const visiveis = useMemo(() => pedidosPraHojeNaTela(itens, email, agora), [itens, email, agora]);

  const feito = async (id: string) => {
    setOcupado(id);
    try { await marcarDispensado({ id, origem: "pessoal" }, email); } catch { /* fica na lista: tocar de novo */ }
    finally { setOcupado(null); }
  };

  return <ListaCaiuPraHoje itens={visiveis} onFeito={feito} ocupado={ocupado} />;
}
