"use client";

import { useEffect, useRef, useState } from "react";
import { SimboloDaMarca } from "@/components/Marca";
import { notaDe, type ProvaNaTela, type QuestaoAberta } from "@/lib/domain/prova";
import Resultado from "./Resultado";
import s from "./prova.module.css";

/**
 * A prova, uma questão por tela. O que já foi marcado fica guardado neste
 * aparelho: fechar a página no meio não perde nada. Só o "Entregar" é definitivo.
 * Cada resposta também vai para o servidor, para quem aplica acompanhar ao vivo; se
 * esse envio falhar, a prova segue igual.
 */
type Marcadas = Record<string, number>;
const chave = (id: string) => `prova:${id}`;
function lerGuardadas(id: string): Marcadas {
  try { return (JSON.parse(localStorage.getItem(chave(id)) || "{}") as Marcadas) ?? {}; } catch { return {}; }
}
function guardar(id: string, m: Marcadas | null) {
  try { if (m) localStorage.setItem(chave(id), JSON.stringify(m)); else localStorage.removeItem(chave(id)); } catch { /* sem armazenamento: segue só na memória */ }
}

const LETRAS = "ABCDEF";
const avisarAndamento = (id: string, respostas: Marcadas) => void fetch(`/api/provas/${encodeURIComponent(id)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ respostas }), keepalive: true }).catch(() => {});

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
  const envio = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let vivo = true;
    chamar(id).then(
      (p) => {
        if (!vivo) return;
        setProva(p);
        if (p.feita) return;
        const antes = lerGuardadas(id);
        setMarcadas(antes);
        if (Object.keys(antes).length) avisarAndamento(id, antes);
      },
      (e: Error) => { if (vivo) setErro(e.message); },
    );
    return () => { vivo = false; };
  }, [id]);

  const ir = (n: number) => { setPasso(n); setErro(null); window.scrollTo({ top: 0 }); requestAnimationFrame(() => topo.current?.focus({ preventScroll: true })); };
  const marcar = (q: QuestaoAberta, i: number) => { const m = { ...marcadas, [q.id]: i }; setMarcadas(m); guardar(id, m);
    // Trocar de ideia em seguida vira um envio só.
    if (envio.current) clearTimeout(envio.current);
    envio.current = setTimeout(() => avisarAndamento(id, m), 700);
  };
  async function entregar() {
    if (envio.current) clearTimeout(envio.current);
    setEnviando(true); setErro(null);
    try { const p = await chamar(id, marcadas); guardar(id, null); setProva(p); window.scrollTo({ top: 0 }); }
    catch (e) { setErro((e as Error).message); }
    finally { setEnviando(false); }
  }

  // No computador: A a D marca, Enter segue.
  const naQuestao = prova && !prova.feita && passo >= 0 && passo < prova.questoes.length ? prova.questoes[passo] : null;
  useEffect(() => {
    if (!naQuestao) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const i = e.key.length === 1 ? LETRAS.indexOf(e.key.toUpperCase()) : -1;
      if (i >= 0 && i < naQuestao.opcoes.length) { e.preventDefault(); marcar(naQuestao, i); }
      else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement) && marcadas[naQuestao.id] != null) { e.preventDefault(); ir(passo + 1); }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  });

  const casca = (corpo: React.ReactNode, direita?: React.ReactNode) => (
    <div className={s.tela}>
      <header className={s.marca}><SimboloDaMarca largura={38} /><b>VAZXPRESS</b><span>Treinamento</span>{direita && <em>{direita}</em>}</header>
      <main className={s.miolo}>{corpo}</main>
    </div>
  );
  if (!prova) return casca(erro ? <div className={s.cartao}><h1>Não deu para abrir</h1><p>{erro}</p><button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Tentar de novo</button></div> : <p className={s.leve} role="status">Abrindo a prova…</p>);

  const total = prova.questoes.length;
  if (prova.feita) {
    const erros = total - prova.acertos;
    return casca(<>
      <section className={s.nota}>
        <Anel valor={prova.acertos / total} texto={notaDe(prova.acertos, total)} />
        <div>
          <small>{prova.titulo}</small>
          <h1>{erros === 0 ? `${prova.aluno}, você acertou tudo` : `${prova.aluno}, você acertou ${prova.acertos} de ${total}`}</h1>
          <p>{erros === 0 ? "Leia as explicações mesmo assim: elas mostram como o Cauã pensa em cada caso." : `Comece ${erros === 1 ? "pela questão que você errou" : `pelas ${erros} que você errou`}. Cada questão explica por que a certa é a certa e por que as outras não são.`}</p>
        </div>
      </section>
      <Resultado questoes={prova.questoes} deQuem="Você marcou" duvidaDe={prova.titulo} />
    </>);
  }

  const faltam = prova.questoes.map((q, i) => ({ q, i })).filter(({ q }) => marcadas[q.id] == null), feitas = total - faltam.length;
  if (passo < 0) {
    return casca(<div className={`${s.cartao} ${s.abertura}`}>
      <div><small>Oi, {prova.aluno}</small><h1>{prova.titulo}</h1></div>
      <div className={s.fatos}><div><b>{total}</b><span>questões</span></div><div><b>1</b><span>tentativa</span></div><div><b>Todas</b><span>explicadas no final</span></div></div>
      <ul>
        <li>Quase todas são situações do dia a dia da loja. Leia com calma: não tem tempo para acabar.</li>
        <li>Dá para voltar e trocar a resposta até clicar em <b>Entregar a prova</b>.</li>
        <li>Se precisar parar, continue neste mesmo aparelho. O que você marcou fica guardado.</li>
        <li>O Cauã consegue acompanhar as suas respostas enquanto você faz.</li>
      </ul>
      <button type="button" className={`btn btn-primary ${s.grande}`} onClick={() => ir(feitas ? faltam[0]?.i ?? total : 0)}>{feitas ? `Continuar de onde parei (${feitas} de ${total})` : "Começar"}</button>
    </div>);
  }
  if (passo >= total) {
    return casca(<div className={s.cartao}>
      <h1 ref={topo} tabIndex={-1}>{faltam.length ? `Falta${faltam.length > 1 ? "m" : ""} ${faltam.length}` : "Tudo respondido"}</h1>
      <p>{faltam.length ? "Clique no número para responder." : "Quer rever alguma? Clique no número. Depois de entregar, não dá mais para mudar."}</p>
      <div className={s.numeros}>{prova.questoes.map((q, i) => <button key={q.id} type="button" className={marcadas[q.id] == null ? s.vazia : ""} aria-label={`Questão ${i + 1}, ${marcadas[q.id] == null ? "sem resposta" : `respondida: ${LETRAS[marcadas[q.id]]}`}`} onClick={() => ir(i)}><b>{i + 1}</b><span>{marcadas[q.id] == null ? "falta" : LETRAS[marcadas[q.id]]}</span></button>)}</div>
      {erro && <div className="note note-danger" role="alert">{erro}</div>}
      <button type="button" className={`btn btn-primary ${s.grande}`} disabled={faltam.length > 0 || enviando} onClick={() => void entregar()}>{enviando ? "Entregando…" : "Entregar a prova"}</button>
    </div>, `${feitas} de ${total}`);
  }

  const q = prova.questoes[passo];
  return casca(<>
    <div className={s.trilha} aria-hidden>{prova.questoes.map((x, i) => <i key={x.id} className={i === passo ? s.aqui : marcadas[x.id] != null ? s.feita : ""} />)}</div>
    <div className={s.cartao} key={q.id}>
      <div className={s.andamento}><b>Questão {passo + 1}</b><span>{q.tema}</span></div>
      <h1 ref={topo} tabIndex={-1} id="pergunta" className={s.pergunta}>{q.pergunta}</h1>
      <div role="radiogroup" aria-labelledby="pergunta" className={s.opcoes}>
        {q.opcoes.map((o, i) => (
          <label key={`${q.id}-${i}`} className={marcadas[q.id] === i ? s.marcada : ""}>
            <input type="radio" name={q.id} checked={marcadas[q.id] === i} onChange={() => marcar(q, i)} />
            <i aria-hidden>{LETRAS[i]}</i>
            <span>{o}</span>
          </label>
        ))}
      </div>
    </div>
    <div className={s.botoes}>
      <button type="button" className="btn btn-ghost" onClick={() => ir(passo - 1)}>Voltar</button>
      <button type="button" className="btn btn-primary" disabled={marcadas[q.id] == null} onClick={() => ir(passo + 1)}>{passo + 1 === total ? "Conferir" : "Próxima"}</button>
    </div>
  </>, `${passo + 1} de ${total}`);
}

/** A nota dentro de um anel que enche conforme os acertos. */
function Anel({ valor, texto }: { valor: number; texto: string }) {
  const volta = 2 * Math.PI * 52;
  return (
    <svg className={s.anel} viewBox="0 0 120 120" role="img" aria-label={`Nota ${texto} de 10`}>
      <circle cx="60" cy="60" r="52" />
      <circle cx="60" cy="60" r="52" className={s.cheio} strokeDasharray={`${volta * valor} ${volta}`} transform="rotate(-90 60 60)" />
      <text x="60" y="66" textAnchor="middle">{texto}</text>
      <text x="60" y="86" textAnchor="middle" className={s.de}>nota</text>
    </svg>
  );
}
