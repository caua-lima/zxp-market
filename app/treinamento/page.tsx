"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import LoginCard from "@/components/LoginCard";
import NomeDoApp from "@/components/NomeDoApp";
import AoVivo from "@/components/prova/AoVivo";
import Resultado from "@/components/prova/Resultado";
import { AccessGuard, useAccess } from "@/components/tabs/AccessGuard";
import { authedFetch } from "@/lib/api/authed-fetch";
import { notaDe, type Andamento, type Entrega, type Prova } from "@/lib/domain/prova";
import { useAuth } from "@/lib/firebase/auth-context";

/** /treinamento: as provas da equipe e o resultado de cada uma. Só Master. */
export default function PaginaDoTreinamento() {
  const { user, loading } = useAuth();
  if (loading) return <div className="empty-state">Carregando…</div>;
  if (!user) return <LoginCard />;
  return <AccessGuard><Tela /></AccessGuard>;
}

type Linha = Prova & { id: string };
const quando = (ms: number) => new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
async function chamar<T>(corpo?: object): Promise<T> {
  const r = await authedFetch("/api/provas", corpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : {});
  const j = (await r.json().catch(() => null)) as (T & { details?: string }) | null;
  if (!r.ok || !j) throw new Error(j?.details || "Não consegui falar com o servidor. Tente de novo.");
  return j;
}

function Tela() {
  const { papel } = useAccess();
  const master = papel === "owner";
  const [provas, setProvas] = useState<Linha[] | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  /** "acao:id" esperando o segundo clique. */
  const [certeza, setCerteza] = useState<string | null>(null);
  /** A prova aberta no acompanhamento ao vivo. */
  const [vendo, setVendo] = useState<string | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  /** A prova que o próximo arquivo corrige. null = cria outra. */
  const corrigindo = useRef<string | null>(null);
  const escolher = (id: string | null) => { corrigindo.current = id; arquivo.current?.click(); };

  const ler = useCallback(() => chamar<{ provas: Linha[] }>().then((r) => setProvas(r.provas), (e: Error) => setAviso(e.message)), []);
  useEffect(() => { if (master) void ler(); }, [master, ler]);
  if (!master) return <div className="empty-state" style={{ marginTop: 40 }}>Só o Master vê o treinamento. <Link href="/">Voltar</Link></div>;

  async function fazer(corpo: object, feito: string) {
    setOcupado(true); setCerteza(null);
    try { await chamar(corpo); await ler(); setAviso(feito); } catch (e) { setAviso((e as Error).message); } finally { setOcupado(false); }
  }
  async function abrir(f: File | undefined) {
    const id = corrigindo.current;
    corrigindo.current = null;
    if (!f) return;
    let prova: unknown;
    try { prova = JSON.parse(await f.text()); } catch { setAviso("Este arquivo não é de uma prova."); return; }
    await (id ? fazer({ acao: "corrigir", id, prova }, "Questões corrigidas. O link continua o mesmo.") : fazer({ acao: "criar", prova }, "Prova criada. O link está pronto para copiar."));
  }
  const link = (id: string) => `${window.location.origin}/prova/${id}`;
  const copiar = (id: string) => navigator.clipboard.writeText(link(id)).then(() => setAviso("Link copiado."), () => setAviso(link(id)));
  const confirmar = (acao: "reabrir" | "apagar", id: string, rotulo: string, feito: string) => {
    const k = `${acao}:${id}`;
    return <button type="button" className={certeza === k ? "btn btn-danger btn-sm" : "btn btn-ghost btn-sm"} disabled={ocupado} onClick={() => (certeza === k ? void fazer({ acao, id }, feito) : setCerteza(k))}>{certeza === k ? "Tem certeza?" : rotulo}</button>;
  };

  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "calc(env(safe-area-inset-top) + 10px) 16px 10px", background: "var(--surface)", borderBottom: "1px solid var(--border)" }}>
        <NomeDoApp app="Treinamento" />
        <Link className="btn btn-ghost btn-sm" href="/">Painel</Link>
      </header>
      <main style={{ maxWidth: 860, margin: "0 auto", padding: "20px 16px 60px", display: "grid", gap: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <h1 style={{ fontSize: "1.5rem", margin: 0 }}>Provas</h1>
          <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => escolher(null)}>Criar prova por arquivo</button>
          <input ref={arquivo} type="file" hidden aria-label="Arquivo da prova" accept=".json,application/json" onChange={(e) => { void abrir(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
        {aviso && <div className="note note-accent" role="status" style={{ overflowWrap: "anywhere" }}>{aviso}</div>}
        {!provas ? !aviso && <div className="empty-state">Carregando…</div> : !provas.length && <div className="empty-state">Nenhuma prova ainda.</div>}
        {provas?.map((p) => (
          <section key={p.id} className="panel" style={{ display: "grid", gap: 12 }}>
            <div>
              <b>{p.titulo}</b>
              <div style={{ color: "var(--muted)", fontSize: ".875rem", marginTop: 4 }}>{p.aluno} · {p.questoes.length} questões · criada em {quando(p.criadaEm)}</div>
            </div>
            {p.entrega
              ? <div><b style={{ fontSize: "1.3rem" }}>Nota {notaDe(p.entrega.acertos, p.questoes.length)}</b> · acertou {p.entrega.acertos} de {p.questoes.length} · entregue em {quando(p.entrega.em)}</div>
              : <div style={{ color: "var(--yellow)" }}>{Object.keys(p.andamento?.respostas ?? {}).length ? `Fazendo agora: ${Object.keys(p.andamento!.respostas).length} de ${p.questoes.length} respondidas.` : "Ainda não entregou."}</div>}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void copiar(p.id)}>Copiar link</button>
              {!p.entrega && <button type="button" className="btn btn-ghost btn-sm" aria-expanded={vendo === p.id} onClick={() => setVendo(vendo === p.id ? null : p.id)}>{vendo === p.id ? "Fechar ao vivo" : "Acompanhar ao vivo"}</button>}
              {!p.entrega && <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => escolher(p.id)}>Corrigir por arquivo</button>}
              {p.entrega && confirmar("reabrir", p.id, "Deixar fazer de novo", "Pronto: a nota saiu e a prova está aberta de novo.")}
              {confirmar("apagar", p.id, "Apagar", "Prova apagada.")}
            </div>
            {!p.entrega && vendo === p.id && <AoVivo aluno={p.aluno} questoes={p.questoes} inicial={p.andamento ?? null} ler={() => chamar<{ andamento: Andamento | null; entrega: Entrega | null }>({ acao: "acompanhar", id: p.id })} aoEntregar={() => { setVendo(null); void ler(); setAviso(`${p.aluno} acabou de entregar.`); }} />}
            {p.entrega && <details><summary style={{ cursor: "pointer" }}>Ver as respostas</summary><Resultado deQuem={`${p.aluno} marcou`} questoes={p.questoes.map((q) => ({ ...q, marcada: p.entrega!.respostas[q.id] }))} /></details>}
          </section>
        ))}
      </main>
    </div>
  );
}
