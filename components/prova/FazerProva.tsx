"use client";

import { useEffect, useRef, useState } from "react";
import { SimboloDaMarca } from "@/components/Marca";
import { notaDe, type ProvaNaTela, type QuestaoAberta } from "@/lib/domain/prova";
import Resultado from "./Resultado";
import s from "./prova.module.css";

/**
 * A prova, uma questão por tela. O que já foi marcado fica guardado neste
 * aparelho: fechar a página no meio não perde nada. Só o "Entregar" é definitivo.
 */
type Marcadas = Record<string, number>;
const chave = (id: string) => `prova:${id}`;
function lerGuardadas(id: string): Marcadas {
  try { return (JSON.parse(localStorage.getItem(chave(id)) || "{}") as Marcadas) ?? {}; } catch { return {}; }
}
function guardar(id: string, m: Marcadas | null) {
  try { if (m) localStorage.setItem(chave(id), JSON.stringify(m)); else localStorage.removeItem(chave(id)); } catch { /* sem armazenamento: segue só na memória */ }
}

async function chamar(id: string, respostas?: Marcadas): Promise<ProvaNaTela> {
  const r = await fetch(`/api/provas/${encodeURIComponent(id)}`, respostas ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ respostas }) } : { cache: "no-store" });
  const j = (await r.json().catch(() => null)) as { prova?: ProvaNaTela; details?: string } | null;
  if (!r.ok || !j?.prova) throw new Error(j?.details || "Não consegui falar com o site. Confira a internet e tente de novo.");
  return j.prova;
}

export default function FazerProva({ id }: { id: string }) {
  const [prova, setProva] = useState<ProvaNaTela | null>(null);
  const [marcadas, setMarcadas] = useState<Marcadas>({});
  /** -1 = abertura; igual ao total = conferência antes de entregar. */
  const [passo, setPasso] = useState(-1);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const topo = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let vivo = true;
    chamar(id).then(
      (p) => { if (vivo) { setProva(p); if (!p.feita) setMarcadas(lerGuardadas(id)); } },
      (e: Error) => { if (vivo) setErro(e.message); },
    );
    return () => { vivo = false; };
  }, [id]);

  const ir = (n: number) => { setPasso(n); setErro(null); window.scrollTo({ top: 0 }); requestAnimationFrame(() => topo.current?.focus({ preventScroll: true })); };
  const marcar = (q: QuestaoAberta, i: number) => { const m = { ...marcadas, [q.id]: i }; setMarcadas(m); guardar(id, m); };
  async function entregar() {
    setEnviando(true); setErro(null);
    try { const p = await chamar(id, marcadas); guardar(id, null); setProva(p); window.scrollTo({ top: 0 }); }
    catch (e) { setErro((e as Error).message); }
    finally { setEnviando(false); }
  }

  const casca = (corpo: React.ReactNode) => (
    <div className={s.tela}>
      <header className={s.marca}><SimboloDaMarca largura={34} /><b>VAZXPRESS</b><span>Treinamento</span></header>
      <main className={s.miolo}>{corpo}</main>
    </div>
  );
  if (!prova) return casca(erro ? <div className={s.cartao}><h1>Não deu para abrir</h1><p>{erro}</p><button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Tentar de novo</button></div> : <p className={s.leve} role="status">Abrindo a prova…</p>);

  const total = prova.questoes.length;
  if (prova.feita) {
    return casca(<>
      <section className={s.nota}>
        <div><h1>{prova.aluno}, sua nota é {notaDe(prova.acertos, total)}</h1><p>Você acertou <b>{prova.acertos} de {total}</b>. {prova.acertos === total ? "Acertou tudo. Vale reler as explicações mesmo assim." : "Leia com calma as que errou: cada uma diz o porquê e a página do material."}</p></div>
        <div className={s.barra} aria-hidden><i style={{ width: `${(prova.acertos / total) * 100}%` }} /></div>
      </section>
      <Resultado questoes={prova.questoes} deQuem="Você marcou" />
    </>);
  }

  const faltam = prova.questoes.map((q, i) => ({ q, i })).filter(({ q }) => marcadas[q.id] == null);
  if (passo < 0) {
    const comecou = faltam.length < total;
    return casca(<div className={s.cartao}>
      <h1>{prova.titulo}</h1>
      <p>Oi, {prova.aluno}. São <b>{total} questões</b>, quase todas com situações do dia a dia da loja.</p>
      <ul>
        <li>Você faz <b>uma vez só</b>. Vale a primeira entrega.</li>
        <li>Dá para voltar e trocar a resposta até clicar em Entregar.</li>
        <li>Se precisar parar, continue neste mesmo aparelho: o que você marcou fica guardado.</li>
        <li>No fim aparecem a nota e a explicação de cada questão.</li>
      </ul>
      <button type="button" className={`btn btn-primary ${s.grande}`} onClick={() => ir(comecou ? faltam[0]?.i ?? total : 0)}>{comecou ? "Continuar de onde parei" : "Começar"}</button>
    </div>);
  }
  if (passo >= total) {
    return casca(<div className={s.cartao}>
      <h1 ref={topo} tabIndex={-1}>{faltam.length ? `Falta${faltam.length > 1 ? "m" : ""} ${faltam.length}` : "Tudo respondido"}</h1>
      <p>{faltam.length ? "Clique no número para responder." : "Quer rever alguma? Clique no número. Depois de entregar, não dá mais para mudar."}</p>
      <div className={s.numeros}>{prova.questoes.map((q, i) => <button key={q.id} type="button" className={marcadas[q.id] == null ? s.vazia : ""} aria-label={`Questão ${i + 1}, ${marcadas[q.id] == null ? "sem resposta" : "respondida"}`} onClick={() => ir(i)}>{i + 1}</button>)}</div>
      {erro && <div className="note note-danger" role="alert">{erro}</div>}
      <button type="button" className={`btn btn-primary ${s.grande}`} disabled={faltam.length > 0 || enviando} onClick={() => void entregar()}>{enviando ? "Entregando…" : "Entregar a prova"}</button>
    </div>);
  }

  const q = prova.questoes[passo];
  return casca(<div className={s.cartao}>
    <div className={s.andamento}><span>Questão {passo + 1} de {total}</span><span>{q.tema}</span></div>
    <div className={s.barra} aria-hidden><i style={{ width: `${((passo + 1) / total) * 100}%` }} /></div>
    <h1 ref={topo} tabIndex={-1} id="pergunta" className={s.pergunta}>{q.pergunta}</h1>
    <div role="radiogroup" aria-labelledby="pergunta" className={s.opcoes}>
      {q.opcoes.map((o, i) => (
        <label key={`${q.id}-${i}`} className={marcadas[q.id] === i ? s.marcada : ""}>
          <input type="radio" name={q.id} checked={marcadas[q.id] === i} onChange={() => marcar(q, i)} />
          <span>{o}</span>
        </label>
      ))}
    </div>
    <div className={s.botoes}>
      <button type="button" className="btn btn-ghost" onClick={() => ir(passo - 1)}>Voltar</button>
      <button type="button" className="btn btn-primary" disabled={marcadas[q.id] == null} onClick={() => ir(passo + 1)}>{passo + 1 === total ? "Conferir" : "Próxima"}</button>
    </div>
  </div>);
}
