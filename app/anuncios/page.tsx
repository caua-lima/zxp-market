"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/firebase/auth-context";
import LoginCard from "@/components/LoginCard";
import { AccessGuard, useAccess } from "@/components/tabs/AccessGuard";
import CriarAnuncioTab from "@/components/tabs/CriarAnuncioTab";
import NomeDoApp from "@/components/NomeDoApp";
import { lerContexto } from "@/lib/domain/contexto-url";
import { paginaDoAnuncio } from "@/lib/domain/destino-notificacao";

/**
 * /anuncios — montar anúncio pra quem não entra no painel.
 *
 * O Colaborador (papel "equipe") mora no /tarefas e não vê as abas do painel.
 * Aqui ele monta o anúncio inteiro e marca como pronto; preço e publicação são
 * do dono (decisão de 25/12/2026). Mesma tela da aba Criar anúncio.
 */
export default function PaginaDeAnuncios() {
  const { user, loading } = useAuth();
  if (loading) {
    return <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "100vh", color: "var(--muted)" }}>Carregando…</div>;
  }
  if (!user) return <LoginCard />;
  return (
    <AccessGuard>
      <Suspense fallback={null}>
        <TelaDeAnuncios />
      </Suspense>
    </AccessGuard>
  );
}

const itemDo = (query: string) => { const c = lerContexto(query, ["criar-anuncio"]); return c.tipoDoItem === "anuncio" ? c.item : null; };

function TelaDeAnuncios() {
  const { signOut } = useAuth();
  const { papel, podeVer } = useAccess();
  const parametros = useSearchParams();
  const [item, setItem] = useState<string | null>(() => itemDo(parametros.toString()));

  const ir = useCallback((id: string | null) => {
    setItem(id);
    const endereco = paginaDoAnuncio(id);
    if (endereco !== `${window.location.pathname}${window.location.search}`) window.history.pushState(null, "", endereco);
  }, []);
  // Voltar/Avançar do aparelho fecha e reabre o anúncio, como no painel.
  useEffect(() => {
    const aoVoltar = () => setItem(itemDo(window.location.search));
    window.addEventListener("popstate", aoVoltar);
    return () => window.removeEventListener("popstate", aoVoltar);
  }, []);

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)" }}>
      <header
        className="topo-app-equipe"
        style={{
          display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
          gap: 10, padding: "calc(env(safe-area-inset-top) + 10px) 16px 10px", background: "var(--surface)", borderBottom: "1px solid var(--border)",
        }}
      >
        <NomeDoApp app="Anúncios" />
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", justifyContent: "flex-end", marginLeft: "auto" }}>
          {podeVer("tarefas") && <Link className="btn btn-ghost btn-sm" href="/tarefas">Tarefas</Link>}
          {podeVer("atendimento") && <Link className="btn btn-ghost btn-sm" href="/atendimento">Atendimento</Link>}
          {podeVer("etiquetas") && <Link className="btn btn-ghost btn-sm" href="/etiquetas">Etiquetas</Link>}
          {papel !== "equipe" && <Link className="btn btn-ghost btn-sm" href="/?tab=criar-anuncio">Painel</Link>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void signOut()}>Sair</button>
        </div>
      </header>
      <main style={{ maxWidth: 1400, margin: "0 auto", padding: "12px 16px 48px" }}>
        {podeVer("criar-anuncio")
          ? <CriarAnuncioTab item={item} aoMudarItem={ir} />
          : <div className="empty-state" style={{ marginTop: 40 }}>Este acesso não inclui criar anúncio. <Link href="/">Voltar</Link></div>}
      </main>
    </div>
  );
}
