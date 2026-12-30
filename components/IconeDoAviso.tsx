import type { NotificationEventType } from "@/lib/domain/notifications";
import { categoriaVisual } from "@/lib/domain/categoria-notificacao";

/**
 * O desenho de cada tipo de aviso, um só para a Central, o cartão que sobe na tela e o
 * menu de teste. Antes cada um tinha a sua cópia, e a do cartão não conhecia conquista,
 * estoque nem Full: caíam todos na sacola de venda.
 */
export function IconeDoAviso({ type, tamanho = 16 }: { type: NotificationEventType | string; tamanho?: number }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable={false}>
      <Traco type={type} />
    </svg>
  );
}

/** O ícone dentro do quadradinho com a cor da categoria (globals.css `.notif-cat-*`). */
export function SeloDoAviso({ type }: { type: NotificationEventType | string }) {
  return <span className={`aviso-selo notif-cat-${categoriaVisual(type)}`} aria-hidden><IconeDoAviso type={type} tamanho={18} /></span>;
}

function Traco({ type }: { type: string }) {
  switch (type) {
    case "sale_high_value": return <path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z" />;
    case "sale_low_margin": case "sale_negative_margin": return <><path d="M3 20h18" /><path d="M6 20V10M12 20V4M18 20v-7" /></>;
    case "sale_cancelled": return <><circle cx="12" cy="12" r="9" /><path d="M9 9l6 6M15 9l-6 6" /></>;
    case "return_opened": case "return_completed": return <><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /></>;
    case "sales_summary": return <><path d="M4 6h16M4 12h16M4 18h10" /></>;
    case "sync_warning": return <><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 2.4 18a1.5 1.5 0 0 0 1.3 2.3h16.6a1.5 1.5 0 0 0 1.3-2.3L13.7 3.9a1.5 1.5 0 0 0-2.6 0z" /></>;
    case "task_assigned": case "task_due": case "task_done": case "task_blocked": case "task_unblocked": return <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 8h6M9 12h6M9 16h3" /></>;
    case "question_new": return <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.4M12 17h.01" /></>;
    case "order_same_day": return <><path d="M3 7l9-4 9 4-9 4-9-4z" /><path d="M3 7v10l9 4 9-4V7" /><path d="M16 15l2 2 3-4" /></>;
    case "listing_ready": return <><path d="M20 12.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19V6a1.5 1.5 0 0 1 1.5-1.5H12" /><path d="M8 12.5l3 3 9-10" /></>;
    case "robot_question": case "robot_answer": case "ads_changed": return <><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 8V4.5M9 13h.01M15 13h.01M10 16h4" /></>;
    case "bill_due": return <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></>;
    case "message_new": return <><path d="M4 5h16v11H9l-5 4V5z" /><path d="M8 9h8M8 12.5h5" /></>;
    case "milestone": return <><path d="M7 4h10v5a5 5 0 0 1-10 0V4z" /><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v4M8.5 20.5h7" /></>;
    case "stock_low": return <><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9z" /><path d="M3 7.5l9 4.5 9-4.5M12 12v9" /></>;
    case "full_agenda": case "full_entrada": case "full_agenda_status": return <><path d="M3 6h11v10H3zM14 10h4l3 3v3h-7z" /><circle cx="7.5" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></>;
    case "test": return <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" />;
    default: return <><path d="M6 8h12l-1 12H7L6 8z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></>;
  }
}
