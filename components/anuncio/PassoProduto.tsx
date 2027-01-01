"use client";

import { useId, useMemo, useRef, useState } from "react";
import { filtrarOpcoes, opcoesDoEstoque, type OpcaoDoEstoque, type ProdutoParaAnunciar } from "@/lib/domain/anuncio/do-estoque";
import { ESQUEMA_DA_LEITURA, lerLeitura, pedidoDaLeitura } from "@/lib/domain/anuncio/ia";
import { juntarLeitura } from "@/lib/domain/anuncio/juntar";
import { ligarNaFicha } from "@/lib/domain/anuncio/ligar-ficha";
import { entradaDaLeitura } from "@/lib/domain/anuncio/pedidos";
import { MAX_FOTOS, type FotoDoProduto, type Rascunho } from "@/lib/domain/anuncio/rascunho";
import { AcaoDaIA } from "./AcaoDaIA";
import { api } from "./api";
import { useMontagem } from "./contexto";
import { imagensDe, lembrarFoto, miniaturaDe, prepararFoto, useColarImagem, useFoto } from "./fotos";
import { Campo, Cartao } from "./pecas";
import s from "./anuncio.module.css";
import p from "./produto.module.css";

/** Passo 1: o que é o produto, as fotos reais e o que a pessoa sabe dele. */
export function PassoProduto() {
  const { oficina, anuncio, categoria, mudarProduto } = useMontagem();
  const { produto } = anuncio;

  const aoColar = useColarLeitura();

  return (
    <>
      {anuncio.refaz ? <p className={s.abertura}>Este rascunho veio de um anúncio que está no ar. A foto abaixo é a capa de hoje: se você tem uma foto real do produto, nítida e inteira, ponha e deixe como principal. As imagens novas saem dela.</p> : anuncio.copia
        ? <p className={s.abertura}>Cópia de <b>{anuncio.copia.de}</b>. Ponha as fotos deste, confirme na Ficha o que muda{anuncio.copia.antes.length > 0 && ` (${anuncio.copia.antes.map((a) => a.nome.toLowerCase()).join(", ")})`} e escolha o SKU no fim. O título fica igual de propósito: é ele que junta os dois na mesma página do Mercado Livre.</p>
        : <p className={s.abertura}>Conte o que é o produto e ponha as fotos reais. O resto do anúncio sai daqui.</p>}
      <div className={s.duas}>
        <div className={s.coluna}>
          <Cartao titulo="Fotos reais do produto" explica={`De 1 a ${MAX_FOTOS}. A principal é a mais importante: a IA copia o produto dela, então use uma nítida, de frente e com o produto inteiro.`}>
            <Fotos />
          </Cartao>
        </div>
        <div className={s.coluna}>
          <Cartao titulo="O que é" acao={<EscolherDoEstoque />}>
            <Campo rotulo="Nome do produto" valor={produto.nome} maximo={120} placeholder="Ex.: Garrafa Térmica 500ml" aoMudar={(nome) => mudarProduto({ nome })} />
            <div className={s.linha}>
              <Campo rotulo="Marca" valor={produto.marca} maximo={60} aoMudar={(marca) => mudarProduto({ marca })} ajuda='Sem marca? Escreva "Genérica".' />
              <Campo rotulo="Modelo de fábrica" opcional valor={produto.modeloReal} maximo={60} aoMudar={(modeloReal) => mudarProduto({ modeloReal })} ajuda="O código ou nome que o fabricante usa." />
            </div>
          </Cartao>
          <Cartao titulo="O que você sabe dele" explica="Cole o texto do fornecedor, o que está escrito na caixa, as medidas. Quanto mais, menos a IA precisa perguntar.">
            <Campo rotulo="Informações do produto" opcional linhas={6} valor={produto.sobre} maximo={6000} aoMudar={(sobre) => mudarProduto({ sobre })} />
            <details className={s.dobra}>
              <summary>Tem um anúncio de referência?</summary>
              <div className={s.coluna}>
                <Campo rotulo="Link" opcional valor={produto.referenciaLink} maximo={600} placeholder="https://" aoMudar={(referenciaLink) => mudarProduto({ referenciaLink })} ajuda="Só pra você achar depois." />
                <Campo rotulo="Texto do anúncio" opcional linhas={4} valor={produto.referencia} maximo={8000} aoMudar={(referencia) => mudarProduto({ referencia })} ajuda="Cole a descrição dele. A IA usa pra entender o que o comprador procura e nunca copia." />
              </div>
            </details>
          </Cartao>
        </div>
      </div>
      <AcaoDaIA
        tarefa="ler_fotos" feita={Boolean(produto.descricaoVisual)} titulo={produto.descricaoVisual ? "Fotos lidas" : "Deixe a IA olhar as fotos"}
        texto={produto.descricaoVisual ? "Trocou a foto ou colou informação nova? Leia de novo: o que você já confirmou não muda." : "Ela descreve o produto, acha a categoria e sugere a ficha. Você confere tudo no próximo passo."}
        rotulo={produto.descricaoVisual ? "Ler de novo" : "Ler as fotos"} andando="Olhando as fotos e procurando a categoria…" costuma={35}
        falta={anuncio.fotos.length ? undefined : "Ponha pelo menos uma foto do produto."} aoRodar={oficina.lerFotos}
        copiar={{ pedido: () => pedidoDaLeitura(entradaDaLeitura(anuncio, categoria.lida?.ficha ?? null)), esquema: ESQUEMA_DA_LEITURA, aoColar, deuCerto: "Pronto. Os dados estão no passo Ficha, esperando você confirmar." }}
      >
        {produto.descricaoVisual && (
          <details className={s.dobra}>
            <summary>Como a IA descreveu o produto</summary>
            <Campo rotulo="Aparência" linhas={4} valor={produto.descricaoVisual} maximo={1200} aoMudar={(descricaoVisual) => mudarProduto({ descricaoVisual })} ajuda="Todas as imagens saem desta descrição e da foto principal. Se algo estiver errado, corrija aqui." />
          </details>
        )}
      </AcaoDaIA>
    </>
  );
}

/** A leitura colada do ChatGPT segue o mesmo caminho do automático. Devolve o que está errado nela. */
export function useColarLeitura(aoAchar?: () => void): (resposta: unknown) => string | null {
  const { oficina, anuncio, categoria, mudar } = useMontagem();
  return (resposta) => {
    const leitura = lerLeitura(resposta);
    if (!leitura) return "O ChatGPT respondeu, mas não veio nenhum dado do produto. Confira se a foto foi junto e peça de novo.";
    const m = juntarLeitura(anuncio, leitura);
    if (categoria.lida) m.dados = ligarNaFicha(m.dados as Rascunho["dados"], categoria.lida.ficha);
    mudar(m);
    if (anuncio.categoria) aoAchar?.();
    else void acharCategoria(leitura.buscaDeCategoria || leitura.nome).then((c) => {
      if (!c) return;
      oficina.salvador.mudar({ categoria: { id: c.id, nome: c.nome, caminho: c.caminho, limiteTitulo: c.limiteTitulo, sugerida: true }, dados: ligarNaFicha(oficina.salvador.ler().anuncio.dados, c.ficha) });
      aoAchar?.();
    });
    return null;
  };
}

/** A primeira categoria sugerida que aceita anúncio direto. */
async function acharCategoria(busca: string) {
  try {
    for (const c of (await api.buscarCategorias(busca)).slice(0, 3)) { const lida = await api.categoria(c.id); if (lida.aceitaAnuncio) return lida; }
  } catch { /* a pessoa escolhe na ficha */ }
  return null;
}

// ── fotos ───────────────────────────────────────────────────────────────

export function Fotos() {
  const { oficina, anuncio, mudar } = useMontagem();
  const id = useId(), entrada = useRef<HTMLInputElement>(null);
  const [subindo, setSubindo] = useState(0), [erro, setErro] = useState(""), [sobre, setSobre] = useState(false);
  const cheio = anuncio.fotos.length + subindo >= MAX_FOTOS;

  async function mandar(arquivos: File[]) {
    const cabem = arquivos.slice(0, MAX_FOTOS - anuncio.fotos.length - subindo);
    setErro(arquivos.length > cabem.length ? `São no máximo ${MAX_FOTOS} fotos: ${arquivos.length - cabem.length} ficaram de fora.` : "");
    if (!cabem.length) return;
    setSubindo((n) => n + cabem.length);
    let primeira = anuncio.fotos.length === 0;
    for (const arquivo of cabem) {
      try {
        const pronta = await prepararFoto(arquivo, "foto");
        const salva = (await api.mandarImagem(anuncio.id, "foto", pronta)) as FotoDoProduto;
        lembrarFoto(salva.id, pronta);
        if (primeira) { primeira = false; const miniatura = await miniaturaDe(pronta).catch(() => ""); if (miniatura) mudar({ miniatura }); }
        await oficina.atualizar();
      } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui enviar esta foto."); }
      setSubindo((n) => n - 1);
    }
  }
  useColarImagem((f) => void mandar(f));

  async function principal(foto: string) {
    mudar({ fotoPrincipal: foto });
    try { const m = await miniaturaDe(await api.baixarImagem(foto)); if (m) mudar({ miniatura: m }); } catch { /* a lista fica com a miniatura antiga */ }
  }
  async function tirar(foto: string) {
    setErro("");
    try { await api.tirarImagem(anuncio.id, foto); await oficina.atualizar(); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui tirar esta foto."); }
  }

  return (
    <>
      <div
        className={p.solta} data-sobre={sobre || undefined} data-cheio={cheio || undefined}
        onDragOver={(e) => { e.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)}
        onDrop={(e) => { e.preventDefault(); setSobre(false); void mandar(imagensDe(e.dataTransfer)); }}
      >
        <input ref={entrada} id={id} type="file" accept="image/*" multiple className={s.soLeitor} tabIndex={-1} onChange={(e) => { void mandar([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <button type="button" className="btn btn-ghost" disabled={cheio} onClick={() => entrada.current?.click()}>Escolher fotos</button>
        {cheio ? <span className={s.ajuda}>Limite de fotos atingido.</span> : <span className={`${s.ajuda} ${s.soComMouse}`}>ou arraste pra cá, ou cole com Ctrl+V</span>}
      </div>
      {(anuncio.fotos.length > 0 || subindo > 0) && (
        <ul className={p.fotos}>
          {anuncio.fotos.map((f, i) => <FotoReal key={f.id} foto={f} numero={i + 1} principal={f.id === anuncio.fotoPrincipal} aoEscolher={() => void principal(f.id)} aoTirar={() => void tirar(f.id)} />)}
          {Array.from({ length: subindo }, (_, i) => <li key={`subindo-${i}`} className={p.foto} data-subindo role="status"><span className={p.moldura}>Enviando…</span></li>)}
        </ul>
      )}
      {erro && <p className={s.falha} role="alert">{erro}</p>}
    </>
  );
}

function FotoReal({ foto, numero, principal, aoEscolher, aoTirar }: { foto: FotoDoProduto; numero: number; principal: boolean; aoEscolher: () => void; aoTirar: () => void }) {
  const { url, falhou } = useFoto(foto.id);
  return (
    <li className={p.foto} data-principal={principal || undefined}>
      <span className={p.moldura}>
        {url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={url} alt={`Foto ${numero} do produto`} />
          : falhou ? "Não abriu" : "Abrindo…"}
      </span>
      <span className={p.fotoAcoes}>
        {principal ? <b>Principal</b> : <button type="button" className="btn btn-quiet btn-xs" onClick={aoEscolher}>Usar como principal</button>}
        <button type="button" className="btn btn-quiet btn-xs" onClick={aoTirar} aria-label={`Tirar a foto ${numero}`}>Tirar</button>
      </span>
    </li>
  );
}

// ── Estoque ─────────────────────────────────────────────────────────────

export function EscolherDoEstoque() {
  const { anuncio, produtos, mudar } = useMontagem();
  const id = useId();
  const [aberto, setAberto] = useState(false), [busca, setBusca] = useState("");
  const [lidos, setLidos] = useState<ProdutoParaAnunciar[] | null>(produtos ?? null), [erro, setErro] = useState("");
  const opcoes = useMemo(() => opcoesDoEstoque(lidos ?? []), [lidos]);
  const achadas = filtrarOpcoes(opcoes, busca);
  const atual = opcoes.find((o) => o.estoqueId === anuncio.produto.estoqueId);

  async function abrir() {
    setAberto(true); setErro("");
    if (!lidos) try { setLidos(await api.produtos()); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui ler o Estoque."); }
  }
  function escolher(o: OpcaoDoEstoque) {
    mudar({ campos: { estoqueId: o.estoqueId, nome: anuncio.produto.nome || o.nome }, skus: o.skus });
    setAberto(false); setBusca("");
  }
  return (
    <div className={p.estoque}>
      <button type="button" className="btn btn-ghost btn-sm" aria-expanded={aberto} onClick={() => (aberto ? setAberto(false) : void abrir())}>{atual ? `Estoque: ${atual.nome}` : "Escolher do Estoque"}</button>
      {aberto && (
        <div className={p.busca} onKeyDown={(e) => { if (e.key === "Escape") setAberto(false); }}>
          <label className={s.soLeitor} htmlFor={id}>Buscar no Estoque</label>
          <input id={id} className="inp" autoFocus value={busca} placeholder="Nome ou SKU" autoComplete="off" onChange={(e) => setBusca(e.target.value)} />
          {erro ? <p className={s.falha}>{erro}</p> : !lidos ? <p className={s.vazio}>Lendo o Estoque…</p> : (
            <ul>
              {achadas.slice(0, 40).map((o) => (
                <li key={o.chave}><button type="button" onClick={() => escolher(o)}><b>{o.nome}</b><span>{[o.skus.full && `Full ${o.skus.full}`, o.skus.agencias && o.skus.agencias !== o.skus.full && `Agências ${o.skus.agencias}`].filter(Boolean).join(" · ") || "sem SKU"}{o.mlbs.length > 0 && ` · já tem ${o.mlbs.length} ${o.mlbs.length === 1 ? "anúncio" : "anúncios"}`}</span></button></li>
              ))}
              {!achadas.length && <li className={s.vazio}>Nada com esse nome. Pode escrever o produto à mão.</li>}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
