"use client";

import { useEffect, useId, useState } from "react";
import Modal from "@/components/Modal";
import { temBloqueio } from "@/lib/domain/anuncio/achado";
import type { DadosDaDescricao } from "@/lib/domain/anuncio/achar-dados";
import { perguntasDasLacunas, respostasDasLacunas, type Resposta } from "@/lib/domain/anuncio/dados-que-faltam";
import { corrigirDescricao, lacunasDaDescricao, pedacosDaDescricao, type PromessaNoTexto } from "@/lib/domain/anuncio/descricao";
import { irmaosDoAnuncio, type ProdutoParaAnunciar } from "@/lib/domain/anuncio/do-estoque";
import { achadosNoAr, ondeEstao, type ConferenciaNoAr, type GrupoNoAr } from "@/lib/domain/anuncio/no-ar";
import { api, type SaidaDaTroca } from "./api";
import { DadosQueFaltam, useProcura } from "./DadosQueFaltam";
import { Achados, Andando, Campo, Escolha } from "./pecas";
import s from "./anuncio.module.css";
import n from "./noar.module.css";

/** O texto de hoje, o conserto pronto e o botão que troca no Mercado Livre. */
export function CorrigirDescricao({ grupo, produtos, ligada, aoFechar, aoMudar }: {
  grupo: GrupoNoAr | null;
  /** Os do Estoque, quando a tela já tem: dizem quais são os outros anúncios do mesmo produto. */
  produtos?: readonly ProdutoParaAnunciar[];
  /** O automático está ligado (plano ou chave): o que o Mercado Livre não tiver, a IA pesquisa. */
  ligada: boolean;
  aoFechar: () => void; aoMudar: (c: ConferenciaNoAr | null) => void;
}) {
  const [mexeu, setMexeu] = useState(false);
  const fechar = () => { setMexeu(false); aoFechar(); };
  return (
    <Modal open={Boolean(grupo)} onClose={fechar} wide="colunas" titulo="Corrigir a descrição" confirmarDescarte={mexeu}>
      {grupo && <Abrir key={grupo.marca} grupo={grupo} produtos={produtos ?? []} ligada={ligada} aoFechar={fechar} aoMudar={aoMudar} aoMexer={setMexeu} />}
    </Modal>
  );
}

/** Abre o texto de hoje já no primeiro erro, que pode estar bem embaixo. */
const irAoErro = (caixa: HTMLDivElement | null) => { const erro = caixa?.querySelector("mark"); if (caixa && erro) caixa.scrollTop = erro.offsetTop - caixa.clientHeight / 3; };

const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

type Lido = { texto: string; doCatalogo: string; dados: DadosDaDescricao | null };
type DaJanela = { grupo: GrupoNoAr; produtos: readonly ProdutoParaAnunciar[]; ligada: boolean; aoFechar: () => void; aoMudar: (c: ConferenciaNoAr | null) => void; aoMexer: (sim: boolean) => void };

/** Lê o texto que está no ar agora e só então abre a correção. */
function Abrir(e: DaJanela) {
  const { grupo } = e, { anuncios } = grupo;
  const [lido, setLido] = useState<Lido | null>(null), [erro, setErro] = useState(""), [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vale = true;
    api.noAr.ler(anuncios[0].mlb, anuncios[0].catalogo).then((t) => { if (vale) { setLido(t); setErro(""); } }, (e: Error) => { if (vale) setErro(e.message); });
    return () => { vale = false; };
  }, [anuncios, tentativa]);

  if (lido) return <Correcao {...e} lido={lido} />;
  return (
    <div className={s.coluna}>
      <Topo grupo={grupo} />
      {erro ? <p className={s.falha} role="alert">{erro} <button type="button" className="btn btn-ghost btn-xs" onClick={() => { setErro(""); setTentativa((t) => t + 1); }}>Tentar de novo</button></p> : <Andando texto="Lendo o texto que está no ar…" costuma={2} />}
    </div>
  );
}

function Correcao({ grupo, produtos, ligada, lido, aoFechar, aoMudar, aoMexer }: DaJanela & { lido: Lido }) {
  const { anuncios } = grupo, varios = anuncios.length > 1, ids = anuncios.map((a) => a.mlb), { titulo } = anuncios[0];
  /** O que a pessoa escreveu por cima do que o Dash achou, por pergunta. */
  const [digitadas, setDigitadas] = useState<Record<number, string | undefined>>({}), [saem, setSaem] = useState<Record<string, boolean>>({}), [aMao, setAMao] = useState<string | null>(null);
  const [vendo, setVendo] = useState<"fica" | "hoje">("fica"), [indo, setIndo] = useState(false), [saida, setSaida] = useState<SaidaDaTroca | null>(null), [copiou, setCopiou] = useState(false), [erro, setErro] = useState("");

  // Sem descrição própria, o ponto de partida é a do catálogo, que é a que o comprador vê.
  const hoje = lido.texto, doCatalogo = !hoje && Boolean(lido.doCatalogo), base = hoje || lido.doCatalogo;
  const lacunas = lacunasDaDescricao(base), perguntas = perguntasDasLacunas(lacunas);
  const procura = useProcura({ ids, irmaos: irmaosDoAnuncio(produtos, ids), titulo, texto: base, perguntas, guardados: lido.dados, ligada });
  const resposta = (i: number): Resposta | null => { const v = digitadas[i]; return v !== undefined ? { valor: v, aproximado: false } : procura.dados?.dados[i] ?? null; };
  const corrigida = corrigirDescricao(base, respostasDasLacunas(lacunas, perguntas, perguntas.map((_, i) => resposta(i))), (p) => saem[p.frase] ?? p.tipo === "doenca"), { promessas } = corrigida;
  const mudancas = [...(doCatalogo ? ["trouxe a descrição que o catálogo do Mercado Livre usa neste produto"] : []), ...corrigida.mudancas];
  const texto = aMao ?? corrigida.texto, achados = achadosNoAr(texto);
  const feitas = saida?.trocas.filter((t) => t.ok).length ?? 0, recusadas = saida?.trocas.filter((t) => !t.ok) ?? [];
  const procurando = aMao === null && Boolean(procura.onde), aproximados = aMao === null ? perguntas.filter((_, i) => resposta(i)?.aproximado).length : 0;

  async function aplicar() {
    setIndo(true); setErro("");
    try { const r = await api.noAr.trocar(ids, hoje, texto); setSaida(r); aoMexer(false); if (r.conferencia) aoMudar(r.conferencia); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui trocar."); }
    setIndo(false);
  }
  const copiar = () => void navigator.clipboard.writeText(texto).then(() => setCopiou(true), () => setErro("O navegador não deixou copiar. Selecione o texto e copie."));

  if (saida && !recusadas.length) return (
    <div className={s.coluna}>
      <Topo grupo={grupo} />
      <p className={s.ok} role="status">Pronto. A descrição nova já está {feitas > 1 ? `nos ${feitas} anúncios` : "no anúncio"}.{hoje && <> O texto de antes ficou guardado: pra voltar, abra &quot;trocadas por aqui&quot;, no fim da lista.</>}</p>
      <div className={s.botoes}><button type="button" className="btn btn-primary" onClick={aoFechar}>Fechar</button></div>
    </div>
  );

  return (
    <div className={s.coluna}>
      <Topo grupo={grupo} />
      <div className={n.lados}>
        <div className={s.coluna}>
          {aMao === null && perguntas.length > 0 && (
            <DadosQueFaltam lacunas={lacunas} perguntas={perguntas} procura={procura} resposta={resposta} digitou={(i) => digitadas[i] !== undefined} titulo={titulo} texto={base} ligada={ligada}
              aoDigitar={(i, v) => { aoMexer(true); setDigitadas({ ...digitadas, [i]: v }); }} />
          )}
          {aMao === null && promessas.length > 0 && <Promessas lista={promessas} aoMudar={(frases, sai) => { aoMexer(true); setSaem({ ...saem, ...Object.fromEntries(frases.map((f) => [f, sai])) }); }} />}
          <div className={n.bloco}>
            <h3 className={s.cartaoTitulo}>{aMao === null && !mudancas.length ? "O que falta fazer" : "O que mudou"}</h3>
            {aMao !== null
              ? <p className={s.vazio}>O texto agora é o seu. <button type="button" className="btn btn-ghost btn-xs" onClick={() => setAMao(null)}>Voltar pra correção do Dash</button></p>
              : mudancas.length > 0
                ? <><ul className={n.mudancas}>{mudancas.map((m) => <li key={m}>{maiuscula(m)}.</li>)}</ul>{doCatalogo && <p className={s.explica}>O texto é igual pra todo mundo que vende este produto. Confira se vale pro seu e ponha o que ele tem de diferente.</p>}</>
                : <p className={s.vazio}>{promessas.length ? "Nada saiu ainda. Marque acima o que não está no rótulo, ou mude direto no texto." : hoje ? "Este erro precisa de você: o Dash não corta no meio da frase. Mude no texto." : "Este anúncio está sem descrição. Escreva no campo do texto."}</p>}
          </div>
          <Achados lista={achados} semNada="O comprador não vê mais nenhum erro." nomes={{ bloqueia: "Falta", avisa: "Olhe" }} />
        </div>

        <div className={n.bloco}>
          <Escolha rotulo="Qual texto mostrar" valor={vendo} aoMudar={setVendo} opcoes={[{ valor: "fica", nome: "Como fica" }, { valor: "hoje", nome: "Como está hoje" }]} />
          {vendo === "fica"
            ? <Campo rotulo="Descrição nova" valor={texto} linhas={20} aoMudar={(v) => { aoMexer(true); setAMao(v); }} />
            : <div className={n.hoje} tabIndex={0} role="region" aria-label="Descrição de hoje" ref={irAoErro}>{pedacosDaDescricao(hoje).map((p, i) => (p.ruim ? <mark key={i}>{p.texto}</mark> : <span key={i}>{p.texto}</span>))}{!hoje && "Sem descrição."}</div>}
        </div>
      </div>

      <div className={n.rodape}>
        {recusadas.length > 0 && (
          <div className={s.falha} role="alert">
            {feitas > 0 && <p className={n.solto}>Entrou em {feitas} de {anuncios.length}.</p>}
            {recusadas.map((r) => <p key={r.mlb} className={n.solto}><b>{r.mlb}:</b> {r.texto}</p>)}
          </div>
        )}
        {erro && <p className={s.falha} role="alert">{erro}</p>}
        <div className={s.botoes}>
          <button type="button" className="btn btn-primary" disabled={indo || procurando || temBloqueio(achados) || texto === hoje} onClick={() => void aplicar()}>
            {indo ? "Trocando no Mercado Livre…" : procurando ? "Procurando os dados…" : `${varios ? `Aplicar nos ${anuncios.length} anúncios` : "Aplicar no anúncio"}${aproximados ? ` com ${aproximados} ${aproximados === 1 ? "dado aproximado" : "dados aproximados"}` : ""}`}
          </button>
          <button type="button" className="btn btn-ghost" onClick={copiar}>{copiou ? "Copiado" : "Copiar"}</button>
          <span className={s.ajuda}>Só a descrição muda. Preço, fotos e estoque ficam como estão.</span>
        </div>
      </div>
    </div>
  );
}

/** Cada promessa de saúde, com a caixa que tira ou deixa a frase. */
function Promessas({ lista, aoMudar }: { lista: readonly PromessaNoTexto[]; aoMudar: (frases: string[], sai: boolean) => void }) {
  const id = useId(), ficam = lista.filter((p) => !p.saiu);
  return (
    <div className={n.bloco} role="group" aria-labelledby={id}>
      <h3 id={id} className={s.cartaoTitulo}>Promessas de saúde</h3>
      <p className={s.explica}>O que estiver marcado sai do texto. Contra doença já vem marcado: a Anvisa proíbe em alimento. O resto só deve ficar se estiver no rótulo.</p>
      <ul className={n.promessas}>
        {lista.map((p, i) => (
          <li key={i}>
            <label>
              <input type="checkbox" checked={p.saiu} onChange={(e) => aoMudar([p.frase], e.target.checked)} />
              <span><span className={n.frase}>{p.frase.replace(/[;.]$/, "")}</span><span className={s.ajuda}>{p.tipo === "doenca" ? "Contra doença" : "Efeito no corpo"}</span></span>
            </label>
          </li>
        ))}
      </ul>
      {lista.length > 1 && ficam.length > 0 && <div className={s.botoes}><button type="button" className="btn btn-ghost btn-sm" onClick={() => aoMudar(ficam.map((p) => p.frase), true)}>Tirar todas</button></div>}
    </div>
  );
}

function Topo({ grupo }: { grupo: GrupoNoAr }) {
  return (
    <div>
      <h2 className={s.cartaoTitulo} data-modal-title>{grupo.anuncios[0].titulo}</h2>
      <p className={`${s.explica} ${n.links}`}>{ondeEstao(grupo.anuncios)}{grupo.anuncios.map((a) => <a key={a.mlb} href={a.link || "https://www.mercadolivre.com.br/anuncios/lista"} target="_blank" rel="noreferrer">{a.mlb} ↗</a>)}</p>
    </div>
  );
}
