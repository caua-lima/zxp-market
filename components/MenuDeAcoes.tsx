"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Menu de ações secundárias (o "⋯" de uma tela ou de uma linha de tabela).
 *
 * É um DISCLOSURE, não um `role="menu"` (ver TelaHeader): botões comuns, Tab
 * anda entre eles, Escape fecha e devolve o foco ao gatilho, foco saindo do
 * menu também fecha.
 *
 * Abre num portal com posição fixa porque mora dentro de tabelas com rolagem
 * horizontal: um menu absoluto ali seria cortado pelo `overflow` do contêiner.
 */
export type ItemDeMenu = {
  rotulo: string;
  onClick: () => void;
  titulo?: string;
  desabilitado?: boolean;
  /** Ação destrutiva: vai separada das demais e em vermelho. */
  perigo?: boolean;
};

export default function MenuDeAcoes({
  itens, rotulo = "⋯", rotuloAcessivel, className = "btn btn-ghost btn-xs",
}: {
  itens: ItemDeMenu[];
  /** O que aparece no gatilho. */
  rotulo?: React.ReactNode;
  /** Nome do gatilho para leitor de tela (obrigatório quando o rótulo é só "⋯"). */
  rotuloAcessivel: string;
  className?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; acima: boolean } | null>(null);
  const id = useId();
  const gatilho = useRef<HTMLButtonElement>(null);
  const caixa = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!aberto || !gatilho.current) return;
    const posicionar = () => {
      const r = gatilho.current!.getBoundingClientRect();
      const largura = 230;
      const altura = caixa.current?.offsetHeight ?? 200;
      const acima = r.bottom + altura + 12 > window.innerHeight && r.top > altura + 12;
      const left = Math.max(8, Math.min(r.right - largura, window.innerWidth - largura - 8));
      setPos({ top: acima ? r.top - altura - 6 : r.bottom + 6, left, acima });
    };
    posicionar();
    window.addEventListener("resize", posicionar);
    window.addEventListener("scroll", posicionar, true);
    return () => { window.removeEventListener("resize", posicionar); window.removeEventListener("scroll", posicionar, true); };
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    // Foco no primeiro item: quem abriu pelo teclado segue dali.
    caixa.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { setAberto(false); gatilho.current?.focus(); } };
    const foco = (e: FocusEvent) => {
      const alvo = e.target as Node;
      if (caixa.current?.contains(alvo) || gatilho.current?.contains(alvo)) return;
      setAberto(false);
    };
    document.addEventListener("keydown", tecla);
    document.addEventListener("focusin", foco);
    return () => { document.removeEventListener("keydown", tecla); document.removeEventListener("focusin", foco); };
  }, [aberto]);

  const comuns = itens.filter((i) => !i.perigo);
  const perigosos = itens.filter((i) => i.perigo);
  const item = (i: ItemDeMenu) => (
    <button
      key={i.rotulo}
      type="button"
      className={`menu-acoes-item${i.perigo ? " is-perigo" : ""}`}
      title={i.titulo}
      disabled={i.desabilitado}
      onClick={() => { setAberto(false); i.onClick(); }}
    >
      {i.rotulo}
    </button>
  );

  return (
    <>
      <button
        ref={gatilho}
        type="button"
        className={className}
        aria-expanded={aberto}
        aria-controls={aberto ? id : undefined}
        aria-label={rotuloAcessivel}
        onClick={() => setAberto((v) => !v)}
      >
        {rotulo}
      </button>
      {aberto && typeof document !== "undefined" && createPortal(
        <>
          <div className="menu-acoes-fundo" aria-hidden="true" onClick={() => setAberto(false)} />
          <div
            id={id}
            ref={caixa}
            className="menu-acoes"
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
          >
            {comuns.map(item)}
            {perigosos.length > 0 && comuns.length > 0 && <div className="menu-acoes-sep" aria-hidden="true" />}
            {perigosos.map(item)}
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
