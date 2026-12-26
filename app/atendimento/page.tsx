"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/firebase/auth-context";
import LoginCard from "@/components/LoginCard";
import { AccessGuard, useAccess } from "@/components/tabs/AccessGuard";
import AtendimentoTab, { type ItemAberto } from "@/components/tabs/AtendimentoTab";
import { PushNotificationToggle } from "@/components/PushNotificationToggle";
import { BotaoMinhaSenha } from "@/components/VerSenhaModal";
import { useAbrirDoServiceWorker } from "@/components/useAbrirDoServiceWorker";
import { initForegroundPush } from "@/lib/firebase/push";
import { lerContexto } from "@/lib/domain/contexto-url";
import { itemDoAtendimento } from "@/lib/domain/destino-notificacao";
import NomeDoApp from "@/components/NomeDoApp";

/**
 * /atendimento — perguntas e mensagens de comprador fora do painel.
 *
 * A Colaboradora mora no /tarefas e o Partner só vê a barra ao vivo; os dois
 * atendem (decisão do dono, 08/12/2026). Mesma tela da aba Atendimento, mesma
 * regra (`atender_clientes`). O link da notificação (`/?tab=atendimento…`) traz
 * quem não usa o painel pra cá com o mesmo item aberto (ver app/page.tsx).
 */
export default function PaginaDoAtendimento() {
  const { user, loading } = useAuth();
  if (loading) {
    return <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", color: "var(--muted)" }}>Carregando…</div>;
  }
  if (!user) return <LoginCard />;
  return (
    <AccessGuard>
      <Suspense fallback={null}>
        <TelaDoAtendimento />
      </Suspense>
    </AccessGuard>
  );
}

const ABAS = ["atendimento"] as const;
const enderecoDo = (item: ItemAberto) => (item ? `/atendimento?item=${encodeURIComponent(item.id)}&tipo=${item.tipo}` : "/atendimento");

function TelaDoAtendimento() {
  const { signOut } = useAuth();
  const { papel, podeVer } = useAccess();
  const parametros = useSearchParams();
  const [inicial] = useState(() => lerContexto(parametros.toString(), ABAS));
  const [aberto, setAberto] = useState<ItemAberto>(() => itemDoAtendimento(inicial));
  const [navKey, setNavKey] = useState(0);
  const filtroInicial = inicial.filtros.includes("mensagens") ? "mensagens" : inicial.filtros.includes("perguntas") ? "perguntas" : null;

  function ir(item: ItemAberto) {
    setAberto(item);
    setNavKey((n) => n + 1);
    if (enderecoDo(item) !== `${window.location.pathname}${window.location.search}`) window.history.pushState(null, "", enderecoDo(item));
  }

  // Voltar/Avançar do aparelho fecha e reabre o item, como no painel.
  useEffect(() => {
    function aoVoltar() {
      setAberto(itemDoAtendimento(lerContexto(window.location.search, ABAS)));
      setNavKey((n) => n + 1);
    }
    window.addEventListener("popstate", aoVoltar);
    return () => window.removeEventListener("popstate", aoVoltar);
  }, []);

  // Aviso com o app aberto: toast pelo Service Worker; o toque abre aqui mesmo.
  useEffect(() => { void initForegroundPush(); }, []);
  useAbrirDoServiceWorker((destino) => {
    const item = itemDoAtendimento(lerContexto(new URL(destino, window.location.origin).searchParams, ABAS));
    if (item) ir(item);
    // Outro tipo de aviso (tarefa, venda): o painel decide — e manda a Colaboradora pro /tarefas.
    else window.location.assign(destino);
  });

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)" }}>
      <header
        className="topo-app-equipe"
        style={{
          display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
          gap: 10, padding: "calc(env(safe-area-inset-top) + 10px) 16px 10px", background: "var(--surface)", borderBottom: "1px solid var(--border)",
        }}
      >
        <NomeDoApp app="Atendimento" />
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", justifyContent: "flex-end", marginLeft: "auto" }}>
          <PushNotificationToggle />
          {podeVer("tarefas") && <Link className="btn btn-ghost btn-sm" href="/tarefas">Tarefas</Link>}
          {podeVer("etiquetas") && <Link className="btn btn-ghost btn-sm" href="/etiquetas">Etiquetas</Link>}
          {podeVer("criar-anuncio") && <Link className="btn btn-ghost btn-sm" href="/anuncios">Anúncios</Link>}
          {papel !== "equipe" && <Link className="btn btn-ghost btn-sm" href={papel === "member" ? "/" : "/?tab=atendimento"}>Painel</Link>}
          <BotaoMinhaSenha className="btn btn-ghost btn-sm" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void signOut()}>Sair</button>
        </div>
      </header>
      <main style={{ maxWidth: 1400, margin: "0 auto", padding: "12px 16px 48px" }}>
        {podeVer("atendimento")
          ? (
            <AtendimentoTab
              aberto={aberto}
              chaveDeNavegacao={navKey}
              filtroInicial={filtroInicial}
              onAbrir={ir}
              onFechar={() => ir(null)}
            />
          )
          : <div className="empty-state" style={{ marginTop: 40 }}>Este acesso não inclui o atendimento. <Link href="/">Voltar</Link></div>}
      </main>
    </div>
  );
}
