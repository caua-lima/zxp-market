"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { INTERVALO_DE_CHECAGEM_MS, decidirAtualizacao, type DecisaoDeAtualizacao } from "@/lib/domain/atualizacao-app";
import { haEdicaoEmAndamento } from "@/lib/edicao-em-andamento";
import { haJanelaDestacada } from "@/lib/janela-destacada";

const VERSAO_CARREGADA = process.env.NEXT_PUBLIC_VERSAO_DO_APP ?? "desconhecida";

/**
 * Leva a versão nova até quem está com o app aberto — sem reinstalar e sem
 * recarregar por cima de edição. A regra está em lib/domain/atualizacao-app.ts.
 *
 * Também pede ao Service Worker de push que confira se há versão nova dele
 * (`registration.update()`): ele já assume sozinho quando muda (skipWaiting),
 * mas só depois que o navegador o baixa de novo. Nunca registra nem remove o
 * SW aqui — a inscrição de push fica intacta.
 */
export default function AtualizacaoDoApp() {
  const [aviso, setAviso] = useState<DecisaoDeAtualizacao>("nada");
  const adiada = useRef<string | null>(null);
  const publicada = useRef<string | null>(null);

  const checar = useCallback(async () => {
    try {
      const r = await fetch("/api/versao", { cache: "no-store" });
      if (r.ok) publicada.current = String((await r.json()).versao ?? "") || null;
    } catch { /* sem rede: tenta na próxima */ }
    try {
      const reg = await navigator.serviceWorker?.getRegistration("/firebase-messaging-sw.js");
      await reg?.update();
    } catch { /* sem SW ou offline: nada a fazer */ }

    const d = decidirAtualizacao({
      versaoCarregada: VERSAO_CARREGADA,
      versaoPublicada: publicada.current,
      editando: haEdicaoEmAndamento(),
      visivel: document.visibilityState === "visible",
      emUsoForaDaAba: haJanelaDestacada(),
      adiadaPelaPessoa: adiada.current != null && adiada.current === publicada.current,
    });
    if (d === "recarregar") { window.location.reload(); return; }
    setAviso(d);
  }, []);

  useEffect(() => {
    const primeira = window.setTimeout(() => { void checar(); }, 20_000);
    const intervalo = window.setInterval(() => { void checar(); }, INTERVALO_DE_CHECAGEM_MS);
    // Saiu da tela: momento seguro pra aplicar. Voltou: confere se algo mudou enquanto estava fora.
    const aoMudarVisibilidade = () => { void checar(); };
    const aoReconectar = () => { void checar(); };
    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    window.addEventListener("online", aoReconectar);
    return () => {
      window.clearTimeout(primeira);
      window.clearInterval(intervalo);
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
      window.removeEventListener("online", aoReconectar);
    };
  }, [checar]);

  if (aviso === "nada") return null;
  const editando = aviso === "oferecer_depois_de_salvar";

  return (
    <div className="app-update" role="status" aria-live="polite">
      <span className="app-update-texto">
        {editando
          ? "Há uma versão nova do ZXP Market. Salve o que está editando — dá pra atualizar depois."
          : "Há uma versão nova do ZXP Market."}
      </span>
      <span className="app-update-acoes">
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={() => {
            if (haEdicaoEmAndamento() && !window.confirm("Há algo sendo editado. Atualizar agora descarta o que não foi salvo. Atualizar mesmo assim?")) return;
            window.location.reload();
          }}
        >
          Atualizar
        </button>
        <button
          type="button"
          className="btn btn-quiet btn-xs"
          onClick={() => { adiada.current = publicada.current; setAviso("nada"); }}
        >
          Depois
        </button>
      </span>
    </div>
  );
}
