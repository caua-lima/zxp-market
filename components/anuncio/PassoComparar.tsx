"use client";

import { useId, useState, type ReactNode } from "react";
import { compararRefaz, partesPraVoltar, partesProntas } from "@/lib/domain/anuncio/comparar-refaz";
import { NOME_DA_PARTE_DO_REFAZ, PARTES_DO_REFAZ, type ParteDoRefaz } from "@/lib/domain/anuncio/refazer";
import { haQuantoTempo } from "@/lib/domain/ao-vivo";
import type { ResultadoDoRefaz } from "@/lib/ml/refazer";
import { api } from "./api";
import { useMontagem } from "./contexto";
import { useFoto } from "./fotos";
import { DaEquipe, Falta } from "./PassoPublicar";
import { Achados, Andando, Cartao, useAgora } from "./pecas";
import s from "./anuncio.module.css";
import u from "./publicar.module.css";
import r from "./refazer.module.css";

const juntar = (partes: readonly ParteDoRefaz[]) => { const n = partes.map((p) => NOME_DA_PARTE_DO_REFAZ[p].toLowerCase()); return n.length > 1 ? `${n.slice(0, -1).join(", ")} e ${n.at(-1)}` : n[0] ?? ""; };

/** Último passo de um anúncio refeito: o de hoje ao lado do novo, e o que vai ou não pro Mercado Livre. */
export function PassoComparar() {
  const { oficina, anuncio, categoria, conferencia, pode } = useMontagem(), agora = useAgora(30_000);
  const [marcas, setMarcas] = useState<Partial<Record<ParteDoRefaz, boolean>>>({}), [conferi, setConferi] = useState(false);
  const [andando, setAndando] = useState(""), [erro, setErro] = useState(""), [saida, setSaida] = useState<ResultadoDoRefaz | null>(null);
  const refaz = anuncio.refaz, comparar = (a: typeof anuncio) => compararRefaz(a, categoria.lida?.ficha ?? null, conferencia, categoria.lida?.maxFotos);
  const c = comparar(anuncio);
  if (!refaz || !c) return null;
  // Menos fotos que hoje quase sempre é imagem que ainda não foi feita: só vai se a pessoa marcar.
  const hoje = refaz.noAr.fotos.length, depois = c.fotos.depois.length, novas = c.fotos.depois.filter((f) => !f.ml || !refaz.noAr.fotos.includes(f.ml)).length, menos = depois < hoje;
  const prontas = partesProntas(c), vao = prontas.filter((p) => marcas[p] ?? !(p === "fotos" && menos)), mudou = PARTES_DO_REFAZ.some((p) => c[p].mudou), voltam = partesPraVoltar(refaz);

  async function fazer(texto: string, chamar: () => Promise<void>) {
    setAndando(texto); setErro(""); setSaida(null);
    try {
      if (!(await oficina.salvador.salvar())) throw new Error(oficina.salvador.ler().erro || "Não consegui salvar. Confira a internet.");
      await chamar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Algo deu errado. Tente de novo.");
      await oficina.atualizar().catch(() => {});
    }
    setAndando("");
  }
  const receber = (x: ResultadoDoRefaz) => { oficina.salvador.receber(x.anuncio); setSaida(x); setConferi(false); };
  const aplicar = () => fazer("Mudando o anúncio no Mercado Livre…", async () => {
    const salvo = oficina.salvador.ler().anuncio;
    // Outra pessoa pode ter mexido enquanto esta tela estava aberta: só vai o que foi comparado.
    if (JSON.stringify(comparar(salvo)) !== JSON.stringify(c)) throw new Error("O rascunho mudou agora há pouco. Compare de novo antes de aplicar.");
    receber(await api.refazer.aplicar(anuncio.id, vao, salvo.rev));
  });
  function voltar() {
    if (window.confirm(`Voltar o anúncio ao que era antes? Muda no Mercado Livre: ${juntar(voltam)}. O que você fez aqui continua salvo no Dash.`)) void fazer("Voltando o anúncio ao que era…", async () => receber(await api.refazer.voltar(anuncio.id)));
  }
  const lerDeNovo = () => fazer("Lendo o anúncio no Mercado Livre…", async () => oficina.salvador.receber(await api.refazer.lerDeNovo(anuncio.id)));
  const parte = (p: ParteDoRefaz) => ({ nome: NOME_DA_PARTE_DO_REFAZ[p], mudou: c[p].mudou, impede: c[p].impede, vai: vao.includes(p), pode: pode.publicar, aoMudar: (vai: boolean) => { setConferi(false); setMarcas({ ...marcas, [p]: vai }); } });

  return (
    <>
      <p className={s.abertura}>Compare como está hoje com como vai ficar. É o mesmo anúncio: vendas, avaliações, preço e estoque não mudam. {refaz.link && <a className={r.link} href={refaz.link} target="_blank" rel="noreferrer">Ver no Mercado Livre ↗</a>}</p>
      <Parte {...parte("fotos")} explica={c.fotos.mudou ? `Hoje são ${hoje}. Vão ficar ${depois}: ${novas === 0 ? "nenhuma nova" : novas === 1 ? "1 nova" : `${novas} novas`} e ${depois - novas} de hoje.` : undefined} aviso={c.fotos.mudou && menos ? `O anúncio ficaria com menos fotos que hoje. Faça as que faltam em Imagens, ou marque Aplicar se é isso mesmo.` : undefined}
        antes={<Fotos lista={refaz.noAr.fotos.map((ml, i) => ({ id: refaz.fotos.find((f) => f.ml === ml)?.id ?? versaoDe(refaz.enviadas, ml), nome: `Foto ${i + 1}` }))} />}
        depois={<Fotos lista={c.fotos.depois.map((f) => ({ id: f.id, nome: `${f.n}. ${f.nome}`, fica: Boolean(f.ml) }))} />} />
      <Parte {...parte("descricao")} antes={<pre className={u.descricao}>{c.descricao.antes || "Sem descrição."}</pre>} depois={<pre className={u.descricao}>{c.descricao.depois || "Sem descrição."}</pre>} />
      <Parte {...parte("ficha")} explica={!categoria.lida ? "Lendo a ficha no Mercado Livre…" : c.ficha.mudou ? "Só os campos que mudam. O resto da ficha fica como está." : undefined}
        antes={<dl className={r.ficha}>{c.ficha.mudancas.map((m) => <div key={m.id}><dt>{m.nome}</dt><dd>{m.antes || "vazio"}</dd></div>)}</dl>}
        depois={<dl className={r.ficha}>{c.ficha.mudancas.map((m) => <div key={m.id}><dt>{m.nome}</dt><dd>{m.valor}</dd></div>)}</dl>} />
      <Parte {...parte("titulo")} antes={<p className={r.titulo}>{c.titulo.antes}</p>} depois={<p className={r.titulo}>{c.titulo.depois || c.titulo.antes}</p>} />

      <div className={s.duas}>
        <div className={s.coluna}><Falta /></div>
        <div className={s.coluna}>
          {pode.publicar ? (
            <Cartao titulo="Aplicar no anúncio" explica={mudou ? `${vao.length ? `Vai mudar: ${juntar(vao)}.` : "Vai só o que você marcar acima."} O de antes fica guardado, e dá pra voltar.` : "O anúncio no ar já está igual a este rascunho."}>
              {vao.length > 0 && !andando && (
                <>
                  <label className={u.conferi}><input type="checkbox" checked={conferi} onChange={(e) => setConferi(e.target.checked)} /><span>Comparei tudo, e o produto nas imagens é igual ao real.</span></label>
                  <span><button type="button" className="btn btn-primary" disabled={!conferi || !categoria.lida} onClick={() => void aplicar()}>Aplicar no anúncio</button></span>
                </>
              )}
              {mudou && !vao.length && !andando && <p className={s.ajuda}>{prontas.length ? "Marque acima o que você quer aplicar." : "Resolva o que está como \"Falta\" na revisão."}</p>}
              {andando && <Andando texto={andando} costuma={20} />}
              {saida?.partes.map((p) => <p key={p.parte} className={p.ok ? s.ok : s.falha} role={p.ok ? "status" : "alert"}><b>{NOME_DA_PARTE_DO_REFAZ[p.parte]}:</b> {p.ok ? "pronto, já está no anúncio." : p.texto}</p>)}
              {saida?.avisos.map((a) => <p key={a} className={s.falha} role="alert">{a}</p>)}
              {erro && <p className={s.falha} role="alert">{erro}</p>}
              {refaz.aplicado && <p className={s.ajuda}>Aplicado {haQuantoTempo(refaz.aplicado.em, agora)}: {juntar(refaz.aplicado.partes)}.</p>}
              {!andando && (
                <span className={s.botoes}>
                  {voltam.length > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={voltar}>Voltar ao que era</button>}
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => void lerDeNovo()}>Ler o anúncio de novo</button>
                </span>
              )}
            </Cartao>
          ) : <DaEquipe />}
        </div>
      </div>
    </>
  );
}

const versaoDe = (enviadas: Record<string, string>, ml: string) => Object.entries(enviadas).find(([, x]) => x === ml)?.[0] ?? "";

function Parte({ nome, mudou, impede, vai, pode, explica, aviso, antes, depois, aoMudar }: { nome: string; mudou: boolean; impede?: string; vai: boolean; pode: boolean; explica?: string; aviso?: string; antes: ReactNode; depois: ReactNode; aoMudar: (vai: boolean) => void }) {
  const id = useId();
  return (
    <Cartao titulo={nome} explica={explica ?? (mudou ? undefined : "Nada muda aqui.")} acao={mudou && !impede && pode ? <label className={r.vai} htmlFor={id}><input id={id} type="checkbox" checked={vai} onChange={(e) => aoMudar(e.target.checked)} aria-label={`Aplicar: ${nome}`} /> Aplicar</label> : undefined}>
      {impede && (mudou || nome === NOME_DA_PARTE_DO_REFAZ.titulo) && <p className={s.vazio}>{impede}</p>}
      {aviso && !impede && <Achados nomes={{ bloqueia: "Falta", avisa: "Atenção" }} lista={[{ nivel: "avisa", codigo: "menos_fotos", texto: aviso }]} />}
      {mudou && !(impede && nome === NOME_DA_PARTE_DO_REFAZ.titulo) && (
        <div className={r.lados}>
          <div><span className={s.rotulo}>Hoje</span>{antes}</div>
          <div><span className={s.rotulo}>Como vai ficar</span>{depois}</div>
        </div>
      )}
    </Cartao>
  );
}

const Fotos = ({ lista }: { lista: { id: string; nome: string; fica?: boolean }[] }) => <ul className={r.tira}>{lista.map((f, i) => <Mini key={`${f.id}${i}`} {...f} />)}</ul>;
function Mini({ id, nome, fica }: { id: string; nome: string; fica?: boolean }) {
  const { url } = useFoto(id);
  return (
    <li>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <span className={r.mini}>{url && <img src={url} alt={nome} />}</span>
      <small>{nome}{fica && " · a mesma"}</small>
    </li>
  );
}
