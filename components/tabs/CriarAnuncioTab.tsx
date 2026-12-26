"use client";

import { useCallback, useEffect, useState } from "react";
import TelaHeader from "@/components/TelaHeader";
import { api, type EstadoDaIA, type PodeNaTela } from "@/components/anuncio/api";
import { LigarIA } from "@/components/anuncio/LigarIA";
import { ComoFunciona, ListaDeAnuncios } from "@/components/anuncio/ListaDeAnuncios";
import { Montagem } from "@/components/anuncio/Montagem";
import { fecharOficina } from "@/components/anuncio/oficina";
import s from "@/components/anuncio/anuncio.module.css";
import type { ProdutoParaAnunciar } from "@/lib/domain/anuncio/do-estoque";
import { resumir, type Rascunho, type ResumoDoRascunho } from "@/lib/domain/anuncio/rascunho";

/**
 * Criar anúncio: a lista do que está sendo montado e, por cima dela, o anúncio
 * aberto. Serve ao painel e à página da equipe (/anuncios).
 *
 * A lista é lida uma vez. Voltando de um anúncio, a linha dele é atualizada com o
 * que já está na tela, sem perguntar ao banco de novo.
 */
export default function CriarAnuncioTab({ produtos }: { produtos?: ProdutoParaAnunciar[] }) {
  const [lista, setLista] = useState<ResumoDoRascunho[] | null>(null);
  const [pode, setPode] = useState<PodeNaTela>({ preco: false, publicar: false }), [ia, setIa] = useState<EstadoDaIA>({ ligada: false });
  const [aberto, setAberto] = useState<Rascunho | null>(null), [abrindo, setAbrindo] = useState(""), [erro, setErro] = useState("");
  const [janela, setJanela] = useState(false);

  const carregar = useCallback(() => api.listar().then((r) => { setLista(r.anuncios); setPode(r.pode); setIa(r.ia); setErro(""); }, (e: Error) => setErro(e.message)), []);
  useEffect(() => { void carregar(); }, [carregar]);

  const naLista = (r: Rascunho) => setLista((l) => [resumir(r), ...(l ?? []).filter((a) => a.id !== r.id)].sort((a, z) => z.atualizadoEm - a.atualizadoEm));
  const foraDaLista = (id: string) => { fecharOficina(id); setLista((l) => (l ?? []).filter((a) => a.id !== id)); };

  async function abrir(chave: string, chamar: () => Promise<Rascunho>) {
    setAbrindo(chave); setErro("");
    try { const r = await chamar(); naLista(r); setAberto(r); window.scrollTo({ top: 0 }); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui abrir."); }
    setAbrindo("");
  }
  async function apagar(id: string, nome: string, publicado: boolean) {
    const pergunta = publicado ? `Tirar "${nome}" da lista? O anúncio continua no Mercado Livre.` : `Apagar "${nome}"? As fotos e as imagens dele vão junto, e não dá pra desfazer.`;
    if (!window.confirm(pergunta)) return;
    setErro("");
    try { await api.apagar(id); foraDaLista(id); setAberto(null); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui apagar."); }
  }
  function voltar(r: Rascunho) {
    setAberto(null);
    // Abriu, não escreveu nada e voltou: não deixa um rascunho vazio pra trás.
    const vazio = r.situacao === "montando" && !r.fotos.length && !Object.values(r.produto).some((v) => v.length);
    if (vazio) { foraDaLista(r.id); void api.apagar(r.id).catch(() => {}); } else naLista(r);
  }

  const criar = () => void abrir("novo", () => api.criar({}));
  const duplicar = (id: string) => void abrir(id, () => api.duplicar(id));
  const ligarIA = pode.publicar ? () => setJanela(true) : undefined;

  return (
    <div className={s.tela}>
      {aberto ? (
        <>
          {erro && <p className={s.falha} role="alert">{erro}</p>}
          <Montagem key={aberto.id} inicial={aberto} pode={pode} ia={ia} produtos={produtos} ligarIA={ligarIA} aoVoltar={voltar}
            aoDuplicar={(r) => { naLista(r); duplicar(r.id); }} aoApagar={(r) => void apagar(r.id, r.produto.nome || "este anúncio", r.situacao === "publicado")} />
        </>
      ) : (
        <>
          <TelaHeader titulo="Criar anúncio" subtitulo="Da foto ao anúncio pausado no Mercado Livre" acao={{ rotulo: abrindo === "novo" ? "Abrindo…" : "Novo anúncio", onClick: criar, desabilitada: Boolean(abrindo) }}
            secundarias={ligarIA ? [{ rotulo: ia.ligada ? "ChatGPT automático: ligado" : "Ligar o ChatGPT automático", onClick: ligarIA }] : []} />
          {erro && <p className={s.falha} role="alert">{erro} <button type="button" className="btn btn-ghost btn-xs" onClick={() => void carregar()}>Tentar de novo</button></p>}
          {!lista && !erro && <p className={s.vazio} role="status">Carregando os anúncios…</p>}
          {lista && ligarIA && !ia.ligada && (
            <div className={`${s.ia} ${s.iaCompacta}`}>
              <div className={s.iaLinha}>
                <div className={s.iaTexto}><p className={s.iaTitulo}>O ChatGPT automático está desligado</p><p className={s.explica}>Dá pra fazer tudo copiando e colando no seu ChatGPT Plus. Ligado, o Dash escreve e gera as imagens sozinho, por volta de US$ 0,60 por anúncio.</p></div>
                <button type="button" className="btn btn-ghost" onClick={ligarIA}>Ver como ligar</button>
              </div>
            </div>
          )}
          {lista && (lista.length
            ? <ListaDeAnuncios anuncios={lista} abrindo={abrindo} dono={pode.publicar} aoAbrir={(id) => void abrir(id, () => api.abrir(id))} aoDuplicar={duplicar} aoApagar={(a) => void apagar(a.id, a.nome || "este anúncio", a.situacao === "publicado")} />
            : <ComoFunciona aoCriar={criar} criando={abrindo === "novo"} />)}
        </>
      )}
      <LigarIA ia={ia} aberto={janela} aoFechar={() => setJanela(false)} aoMudar={setIa} />
    </div>
  );
}
