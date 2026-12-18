"use client";

import type { ControleDoDestaque } from "./useJanelaDestacada";
import s from "./Destaque.module.css";

/**
 * O botão "Destacar painel" e os avisos dele — os mesmos na barra e no painel
 * completo. Nenhum aviso é sobreposição flutuante: cada um entra no fluxo de
 * quem o desenha (dentro do painel quando o painel está aberto, porque o
 * diálogo deixa o resto da página inerte).
 */

const IconeDestacar = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="3" y="5" width="13" height="11" rx="2" />
    <path d="M8 19h11a2 2 0 0 0 2-2V10" />
  </svg>
);

export function BotaoDestacar({ controle, className }: { controle: ControleDoDestaque; className?: string }) {
  if (controle.suporte === "nenhum") return null;
  const aberta = controle.aberta !== null;
  const rotulo = aberta ? "Mostrar a janela destacada" : "Destacar painel";
  const aoClicar = () => {
    if (aberta) { controle.focar(); return; }
    // Sem janela flutuante neste navegador, `destacar` só explica: a janela comum sai num clique a mais.
    controle.destacar();
  };
  return (
    <button
      type="button"
      className={className}
      onClick={aoClicar}
      aria-label={rotulo}
      title={rotulo}
      aria-busy={controle.abrindo || undefined}
      disabled={controle.abrindo}
      data-destacado={aberta ? "true" : undefined}
    >
      <IconeDestacar />
    </button>
  );
}

/** O aviso do momento (tela cheia, janela comum, pop-up bloqueado), com a saída de cada um. */
export function AvisoDoDestaque({ controle, className }: { controle: ControleDoDestaque; className?: string }) {
  const { aviso } = controle;
  if (!aviso) return null;
  const classe = [s.aviso, className].filter(Boolean).join(" ");

  if (aviso === "tela-cheia") {
    return (
      <div className={classe} role="status">
        <p className={s.texto}>Em tela cheia a janela flutuante não abre. Saia da tela cheia e clique de novo em Destacar painel.</p>
        <div className={s.acoes}>
          <button type="button" className={s.acao} onClick={() => { void document.exitFullscreen?.().catch(() => {}); controle.dispensarAviso(); }}>Sair da tela cheia</button>
          <button type="button" className={s.fechar} onClick={controle.dispensarAviso} aria-label="Fechar aviso">×</button>
        </div>
      </div>
    );
  }

  if (aviso === "bloqueada") {
    return (
      <div className={classe} role="alert">
        <p className={s.texto}>
          O navegador bloqueou a janela. Clique no ícone de pop-up bloqueado, à direita da barra de endereço,
          escolha permitir pop-ups deste site e tente de novo.
        </p>
        <div className={s.acoes}>
          <button type="button" className={s.acao} onClick={controle.abrirComum}>Tentar de novo</button>
          <button type="button" className={s.fechar} onClick={controle.dispensarAviso} aria-label="Fechar aviso">×</button>
        </div>
      </div>
    );
  }

  // "sem-suporte" ou "falhou": a janela comum, num clique a mais e com o aviso honesto.
  return (
    <div className={classe} role="status">
      <p className={s.texto}>
        {aviso === "falhou" ? "Não deu pra abrir a janela flutuante agora." : "Este navegador não abre janela flutuante."}{" "}
        <span className={s.fraco}>A janela comum pode ficar atrás de outros aplicativos.</span>
      </p>
      <div className={s.acoes}>
        <button type="button" className={s.acao} onClick={controle.abrirComum}>Abrir janela comum</button>
        <button type="button" className={s.fechar} onClick={controle.dispensarAviso} aria-label="Fechar aviso">×</button>
      </div>
    </div>
  );
}

/** "Destacado · mantenha esta aba aberta" — a janela depende desta aba. */
export function SeloDestacado({ className }: { className?: string }) {
  return (
    <span className={[s.selo, className].filter(Boolean).join(" ")} title="A janela destacada recebe os números desta aba: se fechar ou sair do ZXP aqui, ela fecha também.">
      Destacado · mantenha esta aba aberta
    </span>
  );
}
