"use client";

import { useEffect, useId, useState } from "react";
import Modal from "@/components/Modal";
import { temBloqueio } from "@/lib/domain/anuncio/achado";
import { corrigirDescricao, lacunasDaDescricao, pedacosDaDescricao, type PromessaNoTexto } from "@/lib/domain/anuncio/descricao";
import { achadosNoAr, ondeEstao, type ConferenciaNoAr, type GrupoNoAr } from "@/lib/domain/anuncio/no-ar";
import { api, type SaidaDaTroca } from "./api";
import { Achados, Andando, Campo, Escolha } from "./pecas";
import s from "./anuncio.module.css";
import n from "./noar.module.css";

/** O texto de hoje, o conserto pronto e o botão que troca no Mercado Livre. */
export function CorrigirDescricao({ grupo, aoFechar, aoMudar }: { grupo: GrupoNoAr | null; aoFechar: () => void; aoMudar: (c: ConferenciaNoAr | null) => void }) {
  const [mexeu, setMexeu] = useState(false);
  const fechar = () => { setMexeu(false); aoFechar(); };
  return (
    <Modal open={Boolean(grupo)} onClose={fechar} wide titulo="Corrigir a descrição" confirmarDescarte={mexeu}>
      {grupo && <Conteudo key={grupo.marca} grupo={grupo} aoFechar={fechar} aoMudar={aoMudar} aoMexer={setMexeu} />}
    </Modal>
  );
}

/** Abre o texto de hoje já no primeiro erro, que pode estar bem embaixo. */
const irAoErro = (caixa: HTMLDivElement | null) => { const erro = caixa?.querySelector("mark"); if (caixa && erro) caixa.scrollTop = erro.offsetTop - caixa.clientHeight / 3; };

const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function Conteudo({ grupo, aoFechar, aoMudar, aoMexer }: { grupo: GrupoNoAr; aoFechar: () => void; aoMudar: (c: ConferenciaNoAr | null) => void; aoMexer: (sim: boolean) => void }) {
  const { anuncios } = grupo, varios = anuncios.length > 1;
  const [lido, setLido] = useState<{ texto: string; doCatalogo: string } | null>(null), [erro, setErro] = useState(""), [tentativa, setTentativa] = useState(0);
  const [respostas, setRespostas] = useState<string[]>([]), [saem, setSaem] = useState<Record<string, boolean>>({}), [aMao, setAMao] = useState<string | null>(null);
  const [vendo, setVendo] = useState<"fica" | "hoje">("fica"), [indo, setIndo] = useState(false), [saida, setSaida] = useState<SaidaDaTroca | null>(null), [copiou, setCopiou] = useState(false);

  useEffect(() => {
    let vale = true;
    api.noAr.ler(anuncios[0].mlb, anuncios[0].catalogo).then((t) => { if (vale) { setLido(t); setErro(""); } }, (e: Error) => { if (vale) setErro(e.message); });
    return () => { vale = false; };
  }, [anuncios, tentativa]);

  if (!lido) return (
    <div className={s.coluna}>
      <Topo grupo={grupo} />
      {erro ? <p className={s.falha} role="alert">{erro} <button type="button" className="btn btn-ghost btn-xs" onClick={() => { setErro(""); setTentativa((t) => t + 1); }}>Tentar de novo</button></p> : <Andando texto="Lendo o texto que está no ar…" costuma={2} />}
    </div>
  );

  // Sem descrição própria, o ponto de partida é a do catálogo, que é a que o comprador vê.
  const hoje = lido.texto, doCatalogo = !hoje && Boolean(lido.doCatalogo), base = hoje || lido.doCatalogo;
  const lacunas = lacunasDaDescricao(base), corrigida = corrigirDescricao(base, respostas, (p) => saem[p.frase] ?? p.tipo === "doenca"), { promessas } = corrigida;
  const mudancas = [...(doCatalogo ? ["trouxe a descrição que o catálogo do Mercado Livre usa neste produto"] : []), ...corrigida.mudancas];
  const texto = aMao ?? corrigida.texto, achados = achadosNoAr(texto);
  const feitas = saida?.trocas.filter((t) => t.ok).length ?? 0, recusadas = saida?.trocas.filter((t) => !t.ok) ?? [];

  async function aplicar() {
    setIndo(true); setErro("");
    try { const r = await api.noAr.trocar(anuncios.map((a) => a.mlb), hoje, texto); setSaida(r); aoMexer(false); if (r.conferencia) aoMudar(r.conferencia); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui trocar."); }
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
          {aMao === null && lacunas.length > 0 && (
            <div className={n.bloco}>
              <h3 className={s.cartaoTitulo}>Preencha o que faltou</h3>
              <p className={s.explica}>O comprador vê o [CONFIRMAR] escrito. O que você deixar em branco sai do texto, com a linha.</p>
              {lacunas.map((c, i) => <Campo key={i} rotulo={maiuscula(c.oQue)} opcional valor={respostas[i] ?? ""} maximo={120} ajuda={<>{c.antes} <b>{respostas[i]?.trim() || "…"}</b> {c.depois}</>} aoMudar={(v) => { aoMexer(true); setRespostas(lacunas.map((_, j) => (j === i ? v : respostas[j] ?? ""))); }} />)}
            </div>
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
          <button type="button" className="btn btn-primary" disabled={indo || temBloqueio(achados) || texto === hoje} onClick={() => void aplicar()}>{indo ? "Trocando no Mercado Livre…" : varios ? `Aplicar nos ${anuncios.length} anúncios` : "Aplicar no anúncio"}</button>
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
