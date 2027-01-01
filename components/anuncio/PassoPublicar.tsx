"use client";

import { Fragment, useState } from "react";
import { fmtBRL } from "@/lib/domain/calc";
import { passosDe, type Passo } from "@/lib/domain/anuncio/conferencia";
import { QUANTAS_IMAGENS } from "@/lib/domain/anuncio/imagens";
import type { ErroDoML } from "@/lib/domain/anuncio/publicacao";
import { CANAIS, precoCheio, ROTULO_CANAL, type CanalDoAnuncio, type Publicacao } from "@/lib/domain/anuncio/rascunho";
import { LIMITE_TITULO } from "@/lib/domain/anuncio/titulo";
import { api, FalhaDaApi, type SaidaDaPublicacao } from "./api";
import { useMontagem } from "./contexto";
import { useFoto } from "./fotos";
import { Achados, Andando, Campo, Cartao } from "./pecas";
import s from "./anuncio.module.css";
import u from "./publicar.module.css";

/** Passo 6: onde vender, a última olhada e o botão. A equipe marca como pronto; o dono publica pausado. */
export function PassoPublicar() {
  const { anuncio, pode } = useMontagem();
  if (anuncio.situacao === "publicado") return <Publicado />;
  return (
    <>
      <p className={s.abertura}>{pode.publicar ? "O anúncio entra pausado, com estoque zero. Ninguém consegue comprar até você pôr estoque." : "Confira tudo e marque como pronto. Quem publica é o dono."}</p>
      {anuncio.publicacoes.length > 0 && <Publicado parcial />}
      <div className={s.duas}>
        <div className={s.coluna}><OndeVender /><Falta /></div>
        <div className={s.coluna}><Previa />{pode.publicar ? <DoDono /> : <DaEquipe />}</div>
      </div>
    </>
  );
}

// ── onde vender ─────────────────────────────────────────────────────────

const EXPLICA: Record<CanalDoAnuncio, string> = { full: "O estoque fica no Mercado Livre, e ele envia.", agencias: "Você separa e leva na agência." };

export function OndeVender() {
  const { anuncio, conferencia, mudar } = useMontagem();
  const { canais, skus, titulo, titulo2 } = anuncio, limite = anuncio.categoria?.limiteTitulo ?? LIMITE_TITULO, tamanho = [...titulo2].length;
  const feitos = new Set(anuncio.publicacoes.map((p) => p.canal)), outros = anuncio.titulos.filter((t) => t !== titulo && t !== titulo2);
  return (
    <Cartao titulo="Onde vender" explica="Marcando os dois, o Dash cria dois anúncios, cada um com o seu SKU.">
      <div className={u.canais}>
        {CANAIS.map((c) => (
          <label key={c} className={u.canal} data-marcado={canais.includes(c) || undefined}>
            <input type="checkbox" checked={canais.includes(c)} disabled={feitos.has(c)} onChange={(e) => mudar({ canais: e.target.checked ? [...canais, c] : canais.filter((x) => x !== c) })} />
            <span><b>{ROTULO_CANAL[c]}</b><small>{EXPLICA[c]}</small></span>
          </label>
        ))}
      </div>
      {canais.length > 0 && (
        <div className={u.skus}>
          {canais.map((c) => <Campo key={c} rotulo={canais.length > 1 ? `SKU de ${ROTULO_CANAL[c]}` : "SKU"} valor={skus[c]} maximo={60} desligado={feitos.has(c)} aoMudar={(v) => mudar({ skus: { ...skus, [c]: v } })} />)}
        </div>
      )}
      {canais.length > 1 && (
        <>
          <Campo rotulo={`Título do anúncio de ${ROTULO_CANAL[canais[1]]}`} valor={titulo2} maximo={200} desligado={feitos.has(canais[1])} aoMudar={(v) => mudar({ titulo2: v })}
            aoLado={<span className={s.contador} data-tom={tamanho > limite ? "erro" : undefined}>{tamanho} de {limite}</span>}
            ajuda="Precisa ser diferente do outro. Com títulos iguais o Mercado Livre junta os dois anúncios e o estoque do Full e das Agências vira um só." />
          {outros.length > 0 && !feitos.has(canais[1]) && <div className={s.sugestoes}>{outros.map((t) => <button key={t} type="button" className={s.sugestao} onClick={() => mudar({ titulo2: t })}>{t}</button>)}</div>}
        </>
      )}
      <Achados lista={conferencia.passos.publicar} />
    </Cartao>
  );
}

// ── prévia ──────────────────────────────────────────────────────────────

export function Previa() {
  const { anuncio, conferencia, irPara } = useMontagem();
  const { url } = useFoto(anuncio.imagens[1].escolhida), { preco } = anuncio;
  const prontas = Object.values(anuncio.imagens).filter((i) => i.escolhida).length;
  return (
    <Cartao titulo="Como vai ficar">
      <div className={u.previa}>
        <button type="button" className={u.capa} onClick={() => irPara("imagens")} aria-label="Ver as imagens">
          {url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={url} alt="Capa do anúncio" />
            : <span>Sem capa</span>}
        </button>
        <div className={u.previaTexto}>
          <b>{conferencia.textos.titulo || "Sem título"}</b>
          {preco && <span className={u.valor}>{preco.desconto > 0 && <s>{fmtBRL(precoCheio(preco))}</s>}{fmtBRL(preco.venda)}{preco.desconto > 0 && <em>{preco.desconto}% com a promoção</em>}</span>}
          <span className={s.ajuda}>{prontas} de {QUANTAS_IMAGENS} imagens · {anuncio.categoria?.nome ?? "sem categoria"}</span>
        </div>
      </div>
      <details className={s.dobra}><summary>Ler a descrição inteira</summary><pre className={u.descricao}>{conferencia.textos.descricao || "Ainda sem descrição."}</pre></details>
    </Cartao>
  );
}

// ── o que falta nos outros passos ───────────────────────────────────────

/** `soOQueFalta`: no jeito fácil o opcional não aparece, só o que impede de seguir. */
export function Falta({ soOQueFalta, aoAbrir }: { soOQueFalta?: boolean; aoAbrir?: (p: Passo) => void }) {
  const { anuncio, conferencia, irPara, pode } = useMontagem();
  const de = (p: Passo) => conferencia.passos[p].filter((a) => !soOQueFalta || a.nivel === "bloqueia");
  const passos = passosDe(anuncio).filter((p) => p.id !== "publicar" && de(p.id).length && (p.id !== "preco" || pode.preco));
  if (!passos.length) return <Cartao titulo="Revisão"><Achados lista={[]} semNada={soOQueFalta ? "Está tudo pronto." : "Nada faltando nos outros passos."} /></Cartao>;
  return (
    <Cartao titulo={soOQueFalta ? "Ainda falta" : "Revisão"} explica={soOQueFalta ? undefined : "O que falta impede de seguir. O que dá pra melhorar é opcional."}>
      {passos.map((p) => (
        <div key={p.id} className={s.campo}>
          <span className={s.cartaoCabeca}><span className={s.rotulo}>{p.nome}</span>{!(aoAbrir && p.id === "preco") && <button type="button" className="btn btn-ghost btn-xs" onClick={() => (aoAbrir ?? irPara)(p.id)}>Abrir</button>}</span>
          <Achados lista={de(p.id)} />
        </div>
      ))}
    </Cartao>
  );
}

// ── equipe ──────────────────────────────────────────────────────────────

export function DaEquipe() {
  const { oficina, anuncio, conferencia } = useMontagem();
  const [indo, setIndo] = useState(false), [erro, setErro] = useState("");
  const pronto = anuncio.situacao === "pronto";
  async function marcar(situacao: "pronto" | "montando") {
    setIndo(true); setErro("");
    try { await oficina.salvador.salvar(); oficina.salvador.receber(await api.mudarSituacao(anuncio.id, situacao)); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui marcar."); }
    setIndo(false);
  }
  return (
    <Cartao titulo={pronto ? "Está com o dono" : "Entregar pro dono"} explica={anuncio.refaz ? (pronto ? "Ele compara e aplica. Se precisar mudar algo, pode mexer: ele vê na hora." : "Ele compara o antes e o depois e aplica no anúncio. Você pode deixar tudo pronto.") : pronto ? "Ele define o preço e publica. Se precisar mudar algo, pode mexer: ele vê na hora." : "Ele define o preço, dá a última olhada e publica pausado."}>
      <span>
        {pronto
          ? <button type="button" className="btn btn-ghost" disabled={indo} onClick={() => void marcar("montando")}>Voltar pra montagem</button>
          : <button type="button" className="btn btn-primary" disabled={indo || !conferencia.podeMarcarPronto} onClick={() => void marcar("pronto")}>{indo ? "Marcando…" : "Marcar como pronto"}</button>}
      </span>
      {!pronto && !conferencia.podeMarcarPronto && <p className={s.ajuda}>Resolva o que está como &quot;Falta&quot; na revisão.</p>}
      {erro && <p className={s.falha} role="alert">{erro}</p>}
    </Cartao>
  );
}

// ── dono ────────────────────────────────────────────────────────────────

type Andamento = "" | "conferindo" | "publicando";

export function DoDono() {
  const { oficina, anuncio, conferencia, irPara } = useMontagem();
  const [conferi, setConferi] = useState(false), [andando, setAndando] = useState<Andamento>("");
  const [conferido, setConferido] = useState<{ canal: CanalDoAnuncio; erros: ErroDoML[] }[] | null>(null);
  const [saida, setSaida] = useState<SaidaDaPublicacao | null>(null), [falha, setFalha] = useState<{ texto: string; codigo: string } | null>(null);
  const duvida = anuncio.publicando?.duvida || falha?.codigo === "publicacao_em_duvida";

  async function fazer(o: Exclude<Andamento, "">, chamar: () => Promise<void>) {
    setAndando(o); setFalha(null);
    try {
      if (!(await oficina.salvador.salvar())) throw new Error(oficina.salvador.ler().erro || "Não consegui salvar. Confira a internet.");
      await chamar();
    } catch (e) {
      setFalha({ texto: e instanceof Error ? e.message : "Algo deu errado. Tente de novo.", codigo: e instanceof FalhaDaApi ? e.codigo : "" });
      // Pode ter publicado e só a resposta não ter chegado: o servidor é quem sabe.
      if (o === "publicando") await oficina.atualizar().catch(() => {});
    }
    setAndando("");
  }
  const conferir = () => fazer("conferindo", async () => { setSaida(null); setConferido(await api.conferirNoML(anuncio.id)); });
  const publicar = (mesmoAssim = false) => fazer("publicando", async () => {
    setConferido(null);
    const r = await api.publicar(anuncio.id, mesmoAssim);
    setSaida(r);
    if (r.anuncio) oficina.salvador.receber(r.anuncio);
  });

  const recusados = saida?.resultados.filter((r) => r.erros.length) ?? [];
  return (
    <Cartao titulo="Publicar pausado" explica="As imagens e os textos vão pro Mercado Livre, e o anúncio fica pausado até você pôr estoque.">
      {conferencia.podePublicar && !andando && (
        <span><button type="button" className="btn btn-ghost btn-sm" onClick={() => void conferir()}>Perguntar ao Mercado Livre se está tudo certo</button></span>
      )}
      {conferido?.map((c) => (
        <Fragment key={c.canal}>
          {c.erros.length > 0 && <Recusa titulo={ROTULO_CANAL[c.canal]} erros={c.erros} aoAbrir={irPara} />}
          {c.erros.every((e) => e.aviso) && <p className={s.ok} role="status">{ROTULO_CANAL[c.canal]}: o Mercado Livre aceita este anúncio{c.erros.length ? ", mesmo com o que está acima" : ""}.</p>}
        </Fragment>
      ))}

      <label className={u.conferi}>
        <input type="checkbox" checked={conferi} onChange={(e) => setConferi(e.target.checked)} />
        <span>Olhei as imagens uma por uma e o produto é igual ao real.</span>
      </label>

      {andando
        ? <Andando texto={andando === "conferindo" ? "Perguntando ao Mercado Livre…" : "Mandando as imagens e criando o anúncio pausado…"} costuma={andando === "conferindo" ? 6 : 25} />
        : !duvida && <span><button type="button" className="btn btn-primary" disabled={!conferi || !conferencia.podePublicar} onClick={() => void publicar()}>Publicar pausado</button></span>}
      {!conferencia.podePublicar && <p className={s.ajuda}>Resolva o que está como &quot;Falta&quot; na revisão pra liberar o botão.</p>}

      {saida?.geral && <p className={s.falha} role="alert">{saida.geral.texto}</p>}
      {recusados.map((r) => <Recusa key={r.canal} titulo={ROTULO_CANAL[r.canal]} erros={r.erros} aoAbrir={irPara} />)}
      {falha && <p className={s.falha} role="alert">{falha.texto}</p>}
      {duvida && !andando && (
        <div className={s.campo}>
          {!falha && !saida?.geral && <p className={s.falha}>{anuncio.publicando?.duvida}. Ele pode ter sido criado: confira em Anúncios, no Mercado Livre.</p>}
          <span><button type="button" className="btn btn-danger" disabled={!conferi || !conferencia.podePublicar} onClick={() => void publicar(true)}>Conferi lá e não foi criado. Publicar de novo</button></span>
        </div>
      )}
    </Cartao>
  );
}

function Recusa({ titulo, erros, aoAbrir }: { titulo: string; erros: readonly ErroDoML[]; aoAbrir: (p: Passo) => void }) {
  return (
    <div className={s.campo}>
      <span className={s.rotulo}>{titulo}</span>
      <Achados nomes={{ bloqueia: "Recusado", avisa: "Atenção" }} lista={erros.map((e) => ({ nivel: e.aviso ? "avisa" as const : "bloqueia" as const, codigo: `${e.codigo}:${e.texto}`, texto: e.texto }))} acao={(a) => {
        const passo = erros.find((e) => `${e.codigo}:${e.texto}` === a.codigo)?.passo;
        return passo && passo !== "publicar" ? <button type="button" className="btn btn-ghost btn-xs" onClick={() => aoAbrir(passo)}>Resolver</button> : null;
      }} />
    </div>
  );
}

// ── depois de publicar ──────────────────────────────────────────────────

export function Publicado({ parcial }: { parcial?: boolean }) {
  const { anuncio, duplicar } = useMontagem();
  const temFull = anuncio.publicacoes.some((p) => p.canal === "full"), temAgencias = anuncio.publicacoes.some((p) => p.canal === "agencias"), { preco } = anuncio;
  return (
    <Cartao titulo={parcial ? "Já publicado" : anuncio.publicacoes.length > 1 ? "Os dois anúncios estão no Mercado Livre, pausados" : "O anúncio está no Mercado Livre, pausado"}>
      <ul className={u.publicados}>{anuncio.publicacoes.map((p) => <NoAr key={p.mlb} p={p} />)}</ul>
      {!parcial && (
        <>
          <ol className={u.depois}>
            <li>Abra o anúncio e confira o título, as fotos e a ficha.</li>
            {temAgencias && <li>Agências: ponha o estoque. O anúncio ativa sozinho.</li>}
            {temFull && <li>Full: mande o estoque pro centro do Mercado Livre. Ele vira Full e ativa quando o estoque chegar lá.</li>}
            {preco && preco.desconto > 0 && <li>{`Crie a promoção de ${preco.desconto}%. O anúncio está por ${fmtBRL(precoCheio(preco))}, e com ela o comprador paga ${fmtBRL(preco.venda)}.`}</li>}
          </ol>
          <div className={s.campo}>
            <span className={s.ajuda}>Tem outra cor ou outro sabor deste produto? O título fica igual, e o Mercado Livre junta os dois na mesma página.</span>
            <span><button type="button" className="btn btn-ghost" onClick={duplicar}>Duplicar pra outra cor ou sabor</button></span>
          </div>
        </>
      )}
    </Cartao>
  );
}

function NoAr({ p }: { p: Publicacao }) {
  return (
    <li>
      <span className={u.noArTexto}><b>{ROTULO_CANAL[p.canal]}</b><span>{p.titulo || p.mlb}</span><small>{p.mlb}</small></span>
      {p.link && <a className="btn btn-ghost btn-sm" href={p.link} target="_blank" rel="noreferrer">Abrir no Mercado Livre ↗</a>}
      {p.avisos.length > 0 && <div className={u.avisos}><Achados nomes={{ bloqueia: "Falta", avisa: "Atenção" }} lista={p.avisos.map((texto) => ({ nivel: "avisa" as const, codigo: texto, texto }))} /></div>}
    </li>
  );
}
