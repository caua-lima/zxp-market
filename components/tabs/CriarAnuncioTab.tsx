"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import TelaHeader from "@/components/TelaHeader";
import { api, type EstadoDaIA, type PodeNaTela } from "@/components/anuncio/api";
import { LigarIA } from "@/components/anuncio/LigarIA";
import { ListaDeAnuncios } from "@/components/anuncio/ListaDeAnuncios";
import { Montagem } from "@/components/anuncio/Montagem";
import { NoAr } from "@/components/anuncio/NoAr";
import { EscolherPraRefazer } from "@/components/anuncio/EscolherPraRefazer";
import { miniaturaDe } from "@/components/anuncio/fotos";
import { descartarVazios, fecharOficina, useResumosVivos } from "@/components/anuncio/oficina";
import { useAutomatico, useProcurarPrograma } from "@/components/anuncio/programa";
import s from "@/components/anuncio/anuncio.module.css";
import { useAccess } from "@/components/tabs/AccessGuard";
import { podeCapacidade } from "@/lib/domain/capacidades";
import type { ProdutoParaAnunciar } from "@/lib/domain/anuncio/do-estoque";
import type { ConferenciaNoAr } from "@/lib/domain/anuncio/no-ar";
import { AVISO_DO_PROGRAMA } from "@/lib/domain/anuncio/programa";
import type { Rascunho, ResumoDoRascunho } from "@/lib/domain/anuncio/rascunho";

/** O programa do ChatGPT manda pra cá depois do login, já na janela de conectar. */
const LINK_DE_LIGAR = "#ligar-chatgpt";

/**
 * Criar anúncio: a lista do que está sendo montado e o anúncio aberto por cima.
 * Serve ao painel e à página da equipe (/anuncios).
 *
 * Quem diz qual anúncio está aberto é o endereço da página (`item`): o Voltar do
 * navegador fecha o anúncio, e o link leva outra pessoa pro mesmo lugar.
 */
export default function CriarAnuncioTab({ item, aoMudarItem, produtos }: { item: string | null; aoMudarItem: (id: string | null) => void; produtos?: ProdutoParaAnunciar[] }) {
  const [lista, setLista] = useState<ResumoDoRascunho[] | null>(null);
  const [daConta, setPode] = useState<PodeNaTela>({ preco: false, publicar: false }), [ia, setIa] = useState<EstadoDaIA>({ ligada: false });
  const [aberto, setAberto] = useState<Rascunho | null>(null), [fazendo, setFazendo] = useState(""), [erro, setErro] = useState("");
  const [janela, setJanela] = useState(() => typeof window !== "undefined" && window.location.hash === LINK_DE_LIGAR), [noAr, setNoAr] = useState<ConferenciaNoAr | null>(null);

  // "Ver como": o servidor responde por quem entrou, que é o Master. A tela corta pro que a pessoa vista teria.
  const { visao } = useAccess(), visto = visao?.papel;
  const pode = useMemo((): PodeNaTela => (visto ? { preco: daConta.preco && podeCapacidade(visto, [], "ver_financeiro"), publicar: daConta.publicar && podeCapacidade(visto, [], "publicar_anuncio") } : daConta), [visto, daConta]);

  const [escolhendo, setEscolhendo] = useState(false), vivos = useResumosVivos();
  useProcurarPrograma();
  const { automatico, plano } = useAutomatico(ia), avisoDoPlano = AVISO_DO_PROGRAMA[plano];

  const carregar = useCallback(() => api.listar().then((r) => { setLista(r.anuncios); setPode(r.pode); setIa(r.ia); setNoAr(r.noAr ?? null); setErro(""); }, (e: Error) => setErro(e.message)), []);
  useEffect(() => { void carregar(); }, [carregar]);
  useEffect(() => { descartarVazios(item); }, [item]);

  // Saiu do anúncio (‹ Anúncios ou o Voltar do navegador): da próxima vez ele vem do servidor de novo.
  if (aberto && aberto.id !== item) setAberto(null);
  const falta = item && aberto?.id !== item ? item : null;
  useEffect(() => {
    if (!falta) return;
    let vale = true;
    api.abrir(falta).then((r) => { if (vale) { setErro(""); setAberto(r); } }, (e: Error) => { if (vale) { setErro(e.message); aoMudarItem(null); } });
    return () => { vale = false; };
  }, [falta, aoMudarItem]);
  useEffect(() => { if (aberto?.id) window.scrollTo({ top: 0 }); }, [aberto?.id]);

  async function comecar(chave: string, chamar: () => Promise<Rascunho>) {
    setFazendo(chave); setErro("");
    try { const r = await chamar(); setAberto(r); aoMudarItem(r.id); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui abrir."); }
    setFazendo("");
  }
  async function apagar(id: string, nome: string, publicado: boolean, refeito = false) {
    const pergunta = publicado ? `Tirar "${nome}" da lista? O anúncio continua no Mercado Livre.` : `Apagar "${nome}"? As fotos e as imagens dele vão junto, e não dá pra desfazer.${refeito ? " O anúncio no Mercado Livre não muda, mas o Dash perde a cópia do que ele era antes." : ""}`;
    if (!window.confirm(pergunta)) return;
    setErro("");
    try { await api.apagar(id); fecharOficina(id); setLista((l) => (l ?? []).filter((a) => a.id !== id)); if (item === id) aoMudarItem(null); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui apagar."); }
  }

  async function trazer(mlb: string) {
    let r = await api.refazer.trazer(mlb);
    const miniatura = await api.baixarImagem(r.fotoPrincipal).then(miniaturaDe).catch(() => "");
    if (miniatura) r = await api.salvar(r.id, { miniatura }).catch(() => r);
    setEscolhendo(false); setAberto(r); aoMudarItem(r.id);
  }
  const criar = () => void comecar("novo", () => api.criar({}));
  const duplicar = (id: string) => void comecar(id, () => api.duplicar(id));
  const ligarIA = pode.publicar ? () => setJanela(true) : undefined, abrindo = fazendo || falta || "";
  function fecharJanela() {
    setJanela(false);
    if (window.location.hash === LINK_DE_LIGAR) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }

  return (
    <div className={s.tela}>
      {aberto && aberto.id === item && lista ? (
        <>
          {erro && <p className={s.falha} role="alert">{erro}</p>}
          <Montagem key={aberto.id} inicial={aberto} pode={pode} ia={ia} produtos={produtos} ligarIA={ligarIA} aoVoltar={() => aoMudarItem(null)}
            aoDuplicar={(r) => duplicar(r.id)} aoApagar={(r) => void apagar(r.id, r.produto.nome || "este anúncio", r.situacao === "publicado", Boolean(r.refaz))} />
        </>
      ) : (
        <>
          <TelaHeader titulo="Criar anúncio" subtitulo="Da foto ao anúncio pausado no Mercado Livre" extra={<button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(abrindo) || !lista} onClick={() => setEscolhendo(true)}>Refazer anúncio</button>} acao={{ rotulo: fazendo === "novo" ? "Abrindo…" : "Novo anúncio", onClick: criar, desabilitada: Boolean(abrindo) }}
            secundarias={ligarIA ? [{ rotulo: automatico ? "ChatGPT automático: ligado" : "Ligar o ChatGPT automático", onClick: ligarIA }] : []} />
          {erro && <p className={s.falha} role="alert">{erro}{!lista && <> <button type="button" className="btn btn-ghost btn-xs" onClick={() => void carregar()}>Tentar de novo</button></>}</p>}
          {!lista && !erro && <p className={s.vazio} role="status">Carregando os anúncios…</p>}
          {lista && ligarIA && !automatico && plano !== "procurando" && (
            <div className={`${s.ia} ${s.iaCompacta}`}>
              <div className={s.iaLinha}>
                <div className={s.iaTexto}><p className={s.iaTitulo}>{avisoDoPlano ?? "O ChatGPT automático está desligado"}</p><p className={s.explica}>{avisoDoPlano ? "Enquanto isso, dá pra fazer tudo copiando e colando." : "Dá pra fazer tudo copiando e colando. Ligado, o Dash escreve e pesquisa sozinho pelo seu plano Plus, sem pagar a mais."}</p></div>
                <button type="button" className="btn btn-ghost" onClick={ligarIA}>{avisoDoPlano ? "Resolver" : "Ver como ligar"}</button>
              </div>
            </div>
          )}
          {lista && <ListaDeAnuncios anuncios={lista} abrindo={abrindo} dono={pode.publicar} aoCriar={criar} aoAbrir={aoMudarItem} aoDuplicar={duplicar} aoApagar={(a) => void apagar(a.id, a.nome || "este anúncio", a.situacao === "publicado", Boolean(a.refaz))} />}
          {lista && pode.publicar && <NoAr conferencia={noAr} produtos={produtos} ligada={automatico} aoMudar={setNoAr} />}
        </>
      )}
      {escolhendo && lista && <EscolherPraRefazer rascunhos={[...vivos.values(), ...lista.filter((a) => !vivos.has(a.id))]} aoFechar={() => setEscolhendo(false)} aoContinuar={(id) => { setEscolhendo(false); aoMudarItem(id); }} aoTrazer={trazer} />}
      <LigarIA ia={ia} aberto={janela && pode.publicar} aoFechar={fecharJanela} aoMudar={setIa} />
    </div>
  );
}
