"use client";

import { useEffect, useId, useState } from "react";
import { confirmados, deOndeVeio, responder, valorNoTexto, type DadoDoProduto, type SituacaoDoDado } from "@/lib/domain/anuncio/dados";
import { respostaPronta } from "@/lib/domain/anuncio/ficha-de-parecidos";
import { buscaDeParecidos, juntarParecidos } from "@/lib/domain/anuncio/juntar-parecidos";
import { gtinValido, medidaDigitada, resolverAtributo, type CampoDaFicha, type FichaDaCategoria, type Pacote } from "@/lib/domain/anuncio/ficha";
import { ligarNaFicha, linhasDaFicha, type LinhaDaFicha } from "@/lib/domain/anuncio/ligar-ficha";
import { jaPesquisou, juntarPesquisaDaFicha, nomePesquisado, oQuePesquisar, pedidoDaPesquisaDaFicha, sugestoesDaPesquisa, ESQUEMA_DA_PESQUISA_DA_FICHA, type PerguntaDaFicha } from "@/lib/domain/anuncio/pesquisa-da-ficha";
import type { Garantia } from "@/lib/domain/anuncio/rascunho";
import { AcaoDaIA } from "./AcaoDaIA";
import { api } from "./api";
import { useMontagem } from "./contexto";
import { usePrograma } from "./programa";
import { Achados, Andando, Campo, CampoLista, Cartao, Escolha } from "./pecas";
import s from "./anuncio.module.css";
import f from "./ficha.module.css";

/** Passo 2: categoria, ficha técnica, o que vem na caixa, código de barras, pacote e garantia. */
export function PassoFicha() {
  const { conferencia } = useMontagem();
  return (
    <>
      <p className={s.abertura}>Só entra no anúncio o que alguém confirmou. O que a IA viu na foto espera o seu sim aqui; o que você não souber, marque e siga.</p>
      <Categoria />
      <Dados />
      <div className={s.duas}>
        <div className={s.coluna}><NaCaixa /><CodigoDeBarras /></div>
        <div className={s.coluna}><PacoteDeEnvio /><GarantiaDoProduto /></div>
      </div>
      <Cartao titulo="Como está a ficha"><Achados lista={conferencia.passos.ficha} semNada="Ficha completa." /></Cartao>
    </>
  );
}

// ── categoria ───────────────────────────────────────────────────────────

type Sugestao = { id: string; nome: string; dominio: string };

/** `simples`: a conferência é de tudo junto, num botão só. Aqui não se pergunta item por item. */
export function Categoria({ simples }: { simples?: boolean }) {
  const { oficina, anuncio, categoria, mudar } = useMontagem();
  const atual = anuncio.categoria;
  const [trocando, setTrocando] = useState(false), [busca, setBusca] = useState(anuncio.produto.nome);
  const [achadas, setAchadas] = useState<Sugestao[] | null>(null), [erro, setErro] = useState(""), [abrindo, setAbrindo] = useState("");
  const aberto = trocando || !atual;

  // Procura sozinho pelo nome do produto, e de novo quando a pessoa para de digitar.
  useEffect(() => {
    if (!aberto || busca.trim().length < 3) return;
    let vale = true;
    const t = setTimeout(() => { api.buscarCategorias(busca.trim()).then((r) => { if (vale) { setAchadas(r); setErro(""); } }, (e: Error) => { if (vale) setErro(e.message); }); }, 500);
    return () => { vale = false; clearTimeout(t); };
  }, [aberto, busca]);

  async function escolher(c: Sugestao) {
    setAbrindo(c.id); setErro("");
    try {
      const lida = await api.categoria(c.id);
      if (!lida.aceitaAnuncio) setErro(`O Mercado Livre não deixa anunciar direto em "${lida.nome}". Escolha outra.`);
      else if (lida.id === atual?.id) { mudar({ categoria: { ...atual, sugerida: undefined } }); setTrocando(false); }
      else { mudar({ categoria: { id: lida.id, nome: lida.nome, caminho: lida.caminho, limiteTitulo: lida.limiteTitulo }, dados: ligarNaFicha(oficina.salvador.ler().anuncio.dados.filter((d) => !respostaPronta(d)), lida.ficha) }); setTrocando(false); }
    } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui abrir esta categoria."); }
    setAbrindo("");
  }

  return (
    <Cartao
      titulo="Categoria no Mercado Livre" explica={atual && !aberto ? undefined : "É ela que decide o que a ficha pede, a comissão e onde o anúncio aparece."}
      acao={atual ? <button type="button" className="btn btn-ghost btn-sm" aria-expanded={trocando} onClick={() => setTrocando((v) => !v)}>{trocando ? "Deixar como está" : "Trocar"}</button> : undefined}
    >
      {atual && <p className={f.categoria}><b>{atual.nome}</b><span>{atual.caminho || atual.id}</span></p>}
      {atual?.sugerida && !aberto && !simples && (
        <div className={f.conferir}>
          <p>Foi a IA que escolheu. Leia o caminho acima: é aí que o comprador vai achar este produto?</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => mudar({ categoria: { ...atual, sugerida: undefined } })}>É esta</button>
        </div>
      )}
      {categoria.erro && <p className={s.falha} role="alert">{categoria.erro} <button type="button" className="btn btn-ghost btn-xs" onClick={categoria.tentar}>Tentar de novo</button></p>}
      {aberto && (
        <>
          <Campo rotulo="Procurar" valor={busca} placeholder="Ex.: garrafa térmica" aoMudar={setBusca} />
          {erro && <p className={s.falha} role="alert">{erro}</p>}
          {achadas && (achadas.length
            ? <ul className={f.categorias}>{achadas.map((c) => <li key={c.id}><button type="button" onClick={() => void escolher(c)} disabled={Boolean(abrindo)}><b>{abrindo === c.id ? "Abrindo…" : c.nome}</b>{c.dominio && <span>{c.dominio}</span>}</button></li>)}</ul>
            : <p className={s.vazio}>O Mercado Livre não sugeriu nada pra isso. Escreva como o comprador procura, com menos palavras.</p>)}
        </>
      )}
    </Cartao>
  );
}

// ── dados do produto ────────────────────────────────────────────────────

const ESTADO: Record<SituacaoDoDado | "vazio", { icone: string; nome: string }> = {
  confirmado: { icone: "✓", nome: "Confirmado" }, a_confirmar: { icone: "?", nome: "Falta confirmar" }, nao_sei: { icone: "–", nome: "Não sei" }, nao_se_aplica: { icone: "–", nome: "Não se aplica" }, vazio: { icone: "", nome: "Em branco" },
};

/**
 * O que produtos parecidos dizem no Mercado Livre entra como sugestão, sem ninguém
 * pedir: quem cadastra não sabe de cabeça se o saco tem válvula. Procura uma vez por
 * produto e categoria, e de novo se o nome ou o código de barras mudar.
 */
function useParecidos() {
  const { oficina, anuncio, categoria: { lida }, mudar } = useMontagem();
  const [falha, setFalha] = useState({ chave: "", texto: "" }), [feita, setFeita] = useState("");
  const { nome, gtin, chave } = buscaDeParecidos(anuncio);
  const falta = anuncio.situacao === "montando" && nome.length >= 3 && Boolean(lida) && lida?.id === anuncio.categoria?.id && anuncio.categoria?.procurada !== chave && feita !== `${anuncio.categoria?.id} ${chave}`, parou = falha.chave === chave;
  useEffect(() => {
    if (!falta || !lida || parou) return;
    let vale = true;
    api.parecidos({ nome, dominio: lida.dominio ?? "", gtin }).then((fontes) => {
      const agora = oficina.salvador.ler().anuncio;
      if (!vale || agora.categoria?.id !== lida.id) return;
      setFeita(`${lida.id} ${chave}`);
      mudar(juntarParecidos(agora, lida.ficha, fontes));
    }, (e: Error) => { if (vale) setFalha({ chave, texto: e.message }); });
    return () => { vale = false; };
  }, [falta, parou, lida, nome, gtin, chave, oficina, mudar]);
  return { procurando: falta && !parou, falha: falta && parou ? falha.texto : "", tentar: () => setFalha({ chave: "", texto: "" }) };
}

/** "largura, peso, material e mais 4". */
function nomesDe(perguntas: readonly PerguntaDaFicha[]): string {
  const nomes = perguntas.slice(0, 4).map((p) => p.rotulo.charAt(0).toLowerCase() + p.rotulo.slice(1)), mais = perguntas.length - nomes.length;
  return mais > 0 ? `${nomes.join(", ")} e mais ${mais}` : nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0] ?? "";
}

/**
 * O que nem o nome nem os parecidos responderam, a IA procura na internet.
 *
 * Pelo plano começa sozinha, uma vez por produto. Pela chave, que é cobrada, espera
 * o clique. Numa cópia também: a ficha já veio do outro anúncio.
 */
function Pesquisa({ ficha, pronta }: { ficha: FichaDaCategoria; /** O Mercado Livre já respondeu o que tinha. */ pronta: boolean }) {
  const { oficina, anuncio, textos, andamento, manual, mudar } = useMontagem();
  const noPlano = usePrograma() === "ligado", ja = jaPesquisou(anuncio), perguntas = oQuePesquisar(anuncio, ficha), nome = nomePesquisado(anuncio);
  const falhou = Boolean(andamento.falhas.pesquisar), rodando = textos.rodando.includes("pesquisar") || textos.esperando.includes("pesquisar"), lendoFotos = textos.rodando.includes("ler_fotos") || textos.esperando.includes("ler_fotos");
  const sozinha = pronta && noPlano && !ja && !falhou && !rodando && !lendoFotos && !anuncio.copia && anuncio.situacao === "montando" && nome.length >= 3 && perguntas.length > 0;
  useEffect(() => { if (sozinha) oficina.pesquisar(); }, [sozinha, oficina]);
  if (!perguntas.length && !rodando && manual !== "pesquisar") return null;
  return (
    <AcaoDaIA
      tarefa="pesquisar" compacta feita={ja} semFotos rotulo={ja ? "Pesquisar de novo" : "Pesquisar"} andando={noPlano ? "O seu ChatGPT está pesquisando na internet…" : "Pesquisando na internet…"} costuma={75}
      titulo={rodando ? "Procurando o que ficou em branco" : ja ? "O que nenhuma página diz" : "Ainda tem campo em branco"}
      texto={rodando ? `Pode ir confirmando o resto. Falta: ${nomesDe(perguntas)}.` : ja ? `Procurei na internet e não achei: ${nomesDe(perguntas)}. Se tiver o produto à mão, meça e preencha.` : `Falta: ${nomesDe(perguntas)}. O ChatGPT procura na internet, e cada resposta vem com o link da página e espera o seu sim.`}
      falta={nome.length >= 3 ? undefined : "Escreva o nome do produto no primeiro passo."} aoRodar={() => oficina.pesquisar()}
      copiar={{ pedido: () => pedidoDaPesquisaDaFicha(anuncio, perguntas), esquema: ESQUEMA_DA_PESQUISA_DA_FICHA, deuCerto: "Pronto. O que ele achou está logo abaixo, esperando o seu sim.", aoColar: (r) => {
        const achou = sugestoesDaPesquisa(r, { perguntas, marca: anuncio.produto.marca });
        if (!achou.length) return "A resposta não trouxe nenhum dado com o link da página. Peça pro ChatGPT pesquisar na internet e mandar os links.";
        mudar(juntarPesquisaDaFicha(anuncio, achou)); return null;
      } }}
    />
  );
}

/** De onde veio a resposta. Com página, é nela que se confere. */
const DeOnde = ({ dado }: { dado: DadoDoProduto }) => <small>{dado.link ? <a href={dado.link} target="_blank" rel="noreferrer">{deOndeVeio(dado)} ↗</a> : deOndeVeio(dado)}</small>;

function Dados() {
  const { anuncio, categoria, mudar } = useMontagem();
  const { procurando, falha, tentar } = useParecidos();
  const ficha = categoria.lida?.ficha;
  const { linhas, avulsos } = ficha ? linhasDaFicha(anuncio.dados, ficha) : { linhas: [], avulsos: anuncio.dados };
  // Quais linhas aparecem abertas, e quais vêm primeiro, é decidido ao entrar no passo.
  const [desdeInicio, setDesdeInicio] = useState<{ categoria: string; ids: string[]; esperavam: string[] }>({ categoria: "", ids: [], esperavam: [] });
  const idDaCategoria = categoria.lida?.id ?? "";
  if (ficha && desdeInicio.categoria !== idDaCategoria) setDesdeInicio({ categoria: idDaCategoria, ids: linhas.filter(precisa).map((l) => l.campo.id), esperavam: linhas.filter(espera).map((l) => l.campo.id) });
  // O que for sugerido depois também sobe, e fica: quando a pessoa responde, a linha não some no meio da digitação.
  const chegaram = desdeInicio.categoria === idDaCategoria ? linhas.filter((l) => l.dado && l.dado.origem !== "pessoa" && !desdeInicio.ids.includes(l.campo.id)).map((l) => l.campo.id) : [];
  if (chegaram.length) setDesdeInicio({ ...desdeInicio, ids: [...desdeInicio.ids, ...chegaram] });
  const abertas = linhas.filter((l) => desdeInicio.ids.includes(l.campo.id));
  // Numa cópia só a cor está em aberto: ela aparece em cima, e não no meio das que já estão certas.
  const principais = [...abertas.filter((l) => desdeInicio.esperavam.includes(l.campo.id)), ...abertas.filter((l) => !desdeInicio.esperavam.includes(l.campo.id))];
  const outros = linhas.filter((l) => !principais.includes(l));

  const mudarDado = (alvo: { id?: string; nome: string; atributo?: string }, r: { valor?: string; situacao?: SituacaoDoDado }) => mudar({ dados: responder(anuncio.dados, alvo, r) });
  const doTexto = anuncio.dados.filter((d) => d.situacao === "a_confirmar" && d.valor && d.origem === "fornecedor");
  const noAr = anuncio.dados.filter((d) => d.situacao === "a_confirmar" && d.valor && d.origem === "anuncio");
  const esperando = anuncio.dados.filter((d) => d.situacao === "a_confirmar" && d.valor).length, prontas = anuncio.dados.filter(respostaPronta);

  return (
    <Cartao
      titulo="Dados do produto" explica={`${confirmados(anuncio.dados).length} confirmados${esperando ? ` · ${esperando} esperando você confirmar` : ""}`}
      acao={doTexto.length > 1 ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => mudar({ dados: anuncio.dados.map((d) => (doTexto.includes(d) ? { ...d, situacao: "confirmado" } : d)) })}>{`Confirmar os ${doTexto.length} que vieram do que você escreveu`}</button> : undefined}
    >
      {!ficha && anuncio.categoria && !categoria.erro && <p className={s.vazio} role="status">Lendo o que o Mercado Livre pede nesta categoria…</p>}
      {!anuncio.categoria && <p className={s.vazio}>Escolha a categoria acima pra ver o que o Mercado Livre pede.</p>}
      {procurando && <Andando texto="Vendo o que produtos parecidos dizem no Mercado Livre…" costuma={3} />}
      {falha && <p className={s.vazio} role="status">Não consegui ver a ficha de produtos parecidos. {falha} <button type="button" className="btn btn-ghost btn-xs" onClick={tentar}>Tentar de novo</button></p>}
      {prontas.length > 0 && (
        <div className={f.conferir}>
          <p>{prontas.length === 1 ? "Uma resposta já veio pronta" : `${prontas.length} respostas já vieram prontas`}, do nome do produto, de parecidos no Mercado Livre ou da internet. Corrija ou tire o que não for do seu e confirme o resto. Medida tirada de um produto parecido sai com &ldquo;aprox.&rdquo; no texto.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => mudar({ dados: anuncio.dados.map((d) => (respostaPronta(d) ? { ...d, situacao: "confirmado" } : d)) })}>{prontas.length === 1 ? "Confirmar" : `Confirmar as ${prontas.length}`}</button>
        </div>
      )}
      {noAr.length > 1 && (
        <div className={f.conferir}>
          <p>{noAr.length} respostas já estão no anúncio de hoje. Corrija o que estiver errado e confirme o resto.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => mudar({ dados: anuncio.dados.map((d) => (noAr.includes(d) ? { ...d, situacao: "confirmado" } : d)) })}>Confirmar as {noAr.length}</button>
        </div>
      )}
      {ficha && <Pesquisa ficha={ficha} pronta={!procurando && !falha} />}
      {principais.length > 0 && <ul className={f.linhas}>{principais.map((l) => <Linha key={l.campo.id} linha={l} aoMudar={mudarDado} />)}</ul>}
      {avulsos.length > 0 && (
        <>
          <p className={s.rotulo}>Outros dados <em>(entram na descrição)</em></p>
          <ul className={f.linhas}>{avulsos.map((d) => <LinhaAvulsa key={d.id} dado={d} aoMudar={mudarDado} aoTirar={() => mudar({ dados: anuncio.dados.filter((x) => x !== d) })} />)}</ul>
        </>
      )}
      <Acrescentar aoPor={(nome, valor) => mudarDado({ nome }, { valor })} />
      {outros.length > 0 && (
        <details className={s.dobra}>
          <summary>{`Mais ${outros.length} campos que o Mercado Livre aceita`}</summary>
          <p className={s.explica} style={{ marginBottom: 10 }}>Ficha mais completa aparece em mais filtros da busca. Responda só o que tiver certeza.</p>
          <ul className={f.linhas}>{outros.map((l) => <Linha key={l.campo.id} linha={l} aoMudar={mudarDado} />)}</ul>
        </details>
      )}
    </Cartao>
  );
}

const precisa = (l: LinhaDaFicha) => l.campo.obrigatorio || l.campo.condicional || Boolean(l.dado);
const espera = ({ campo, dado }: LinhaDaFicha) => (dado?.valor ? dado.situacao === "a_confirmar" : campo.obrigatorio && dado?.situacao !== "nao_se_aplica");

export type AoMudar = (alvo: { id?: string; nome: string; atributo?: string }, r: { valor?: string; situacao?: SituacaoDoDado }) => void;

export function Linha({ linha: { campo, dado }, aoMudar, simples }: { linha: LinhaDaFicha; aoMudar: AoMudar; simples?: boolean }) {
  const id = useId(), alvo = { nome: campo.nome, atributo: campo.id };
  const situacao = dado?.situacao ?? "vazio", fora = situacao === "nao_sei" || situacao === "nao_se_aplica";
  const problema = dado?.valor && !fora ? resolverAtributo(campo, dado.valor) : null, sugerida = situacao === "a_confirmar" && Boolean(dado?.valor);
  return (
    <li className={f.linha} data-situacao={situacao} data-sugerida={sugerida || undefined} data-simples={simples || undefined}>
      <span className={f.estado} title={ESTADO[situacao].nome}><span aria-hidden="true">{ESTADO[situacao].icone}</span><span className={s.soLeitor}>{ESTADO[situacao].nome}</span></span>
      <span className={f.nome}>
        {campo.tipo === "sim_nao" ? <b>{campo.nome}{campo.obrigatorio && <em> obrigatório</em>}</b> : <label htmlFor={id}>{campo.nome}{campo.obrigatorio && <em> obrigatório</em>}</label>}
        {dado && !fora && (sugerida || dado.link) && <DeOnde dado={dado} />}
        {situacao === "confirmado" && dado && valorNoTexto(dado) !== dado.valor && <small>No texto: {valorNoTexto(dado)}. Mediu o seu? Digite por cima.</small>}
        {problema && !problema.ok && <small data-erro>{problema.motivo[0].toUpperCase() + problema.motivo.slice(1)}.</small>}
      </span>
      <span className={f.resposta}>
        {fora ? <span className={f.fora}>{ESTADO[situacao].nome}</span> : <Resposta id={id} campo={campo} valor={dado?.valor ?? ""} aoMudar={(valor) => aoMudar(alvo, { valor })} />}
        {!fora && !dado?.valor && dado?.opcoes?.length ? <span className={s.sugestoes}>{dado.opcoes.map((o) => <button key={o} type="button" className={s.sugestao} onClick={() => aoMudar(alvo, { valor: o })}>{o}</button>)}</span> : null}
      </span>
      <span className={f.saida}>
        {sugerida && !simples && (!problema || problema.ok) && <button type="button" className="btn btn-success btn-xs" onClick={() => aoMudar(alvo, { situacao: "confirmado" })}>Está certo</button>}
        {fora
          ? <button type="button" className="btn btn-quiet btn-xs" onClick={() => aoMudar(alvo, { situacao: "a_confirmar" })}>Responder</button>
          : simples ? !campo.obrigatorio && Boolean(dado?.valor) && <button type="button" className="btn btn-quiet btn-xs" aria-label={`Tirar ${campo.nome}`} onClick={() => aoMudar(alvo, { situacao: "nao_sei" })}>Tirar</button>
          : situacao !== "confirmado" && !campo.obrigatorio && <><button type="button" className="btn btn-quiet btn-xs" onClick={() => aoMudar(alvo, { situacao: "nao_sei" })}>Não sei</button><button type="button" className="btn btn-quiet btn-xs" onClick={() => aoMudar(alvo, { situacao: "nao_se_aplica" })}>Não tem</button></>}
      </span>
    </li>
  );
}

/** O controle certo pra cada tipo de campo. O valor é sempre um texto: "24 cm", "Sim", "Inox". */
function Resposta({ id, campo, valor, aoMudar }: { id: string; campo: CampoDaFicha; valor: string; aoMudar: (v: string) => void }) {
  const [digitando, setDigitando] = useState<string | null>(null);
  if (campo.tipo === "sim_nao") return <Escolha rotulo={campo.nome} opcoes={[{ valor: "Sim", nome: "Sim" }, { valor: "Não", nome: "Não" }]} valor={/^s/i.test(valor) ? "Sim" : /^n/i.test(valor) ? "Não" : null} aoMudar={aoMudar} />;
  if (campo.tipo === "lista" && !campo.varios) {
    const casada = resolverAtributo(campo, valor);
    const escolhida = casada.ok ? casada.atributo.value_name ?? "" : "";
    return (
      <select id={id} className="inp" value={escolhida} onChange={(e) => aoMudar(e.target.value)}>
        <option value="">{valor && !escolhida ? `A IA disse "${valor}": escolha` : "Escolha"}</option>
        {campo.valores.map((v) => <option key={v.id || v.nome} value={v.nome}>{v.nome}</option>)}
      </select>
    );
  }
  if (campo.tipo === "numero_unidade") {
    const m = valor.match(/^([\d.,]*)\s*(.*)$/), numero = m?.[1] ?? "", unidade = campo.unidades.find((u) => u.toLowerCase() === (m?.[2] ?? "").toLowerCase()) ?? campo.unidadePadrao ?? campo.unidades[0] ?? "";
    const juntar = (n: string, u: string) => aoMudar(n.trim() ? `${n.trim()} ${u}` : "");
    return (
      <span className={f.comUnidade}>
        <input id={id} className="inp" inputMode="decimal" autoComplete="off" value={digitando ?? numero} onFocus={() => setDigitando(numero)} onBlur={() => setDigitando(null)} onChange={(e) => { const n = e.target.value.replace(/[^\d.,]/g, ""); setDigitando(n); juntar(n, unidade); }} />
        <select className="inp" aria-label={`Unidade de ${campo.nome}`} value={unidade} onChange={(e) => juntar(numero, e.target.value)}>{campo.unidades.map((u) => <option key={u}>{u}</option>)}</select>
      </span>
    );
  }
  const lista = campo.valores.length ? `${id}-opcoes` : undefined;
  return (
    <>
      <input id={id} className="inp" list={lista} inputMode={campo.tipo === "numero" ? "decimal" : undefined} autoComplete="off" maxLength={campo.limite} placeholder={campo.varios ? "Separe por vírgula" : undefined} value={digitando ?? valor} onFocus={() => setDigitando(valor)} onBlur={() => setDigitando(null)} onChange={(e) => { setDigitando(e.target.value); aoMudar(e.target.value); }} />
      {lista && <datalist id={lista}>{campo.valores.slice(0, 200).map((v) => <option key={v.id || v.nome} value={v.nome} />)}</datalist>}
    </>
  );
}

export function LinhaAvulsa({ dado, aoMudar, aoTirar, simples }: { dado: DadoDoProduto; aoMudar: AoMudar; aoTirar: () => void; simples?: boolean }) {
  const id = useId(), [digitando, setDigitando] = useState<string | null>(null), sugerida = dado.situacao === "a_confirmar" && Boolean(dado.valor);
  return (
    <li className={f.linha} data-situacao={dado.situacao} data-sugerida={sugerida || undefined} data-simples={simples || undefined}>
      <span className={f.estado} title={ESTADO[dado.situacao].nome}><span aria-hidden="true">{ESTADO[dado.situacao].icone}</span><span className={s.soLeitor}>{ESTADO[dado.situacao].nome}</span></span>
      <span className={f.nome}>
        <label htmlFor={id}>{dado.nome}</label>
        {(sugerida || dado.link) && <DeOnde dado={dado} />}
        {dado.situacao === "confirmado" && valorNoTexto(dado) !== dado.valor && <small>No texto: {valorNoTexto(dado)}. Mediu o seu? Digite por cima.</small>}
      </span>
      <span className={f.resposta}>
        <input id={id} className="inp" autoComplete="off" value={digitando ?? dado.valor} onFocus={() => setDigitando(dado.valor)} onBlur={() => setDigitando(null)} onChange={(e) => { setDigitando(e.target.value); aoMudar(dado, { valor: e.target.value }); }} />
        {!dado.valor && dado.opcoes?.length ? <span className={s.sugestoes}>{dado.opcoes.map((o) => <button key={o} type="button" className={s.sugestao} onClick={() => aoMudar(dado, { valor: o })}>{o}</button>)}</span> : null}
      </span>
      <span className={f.saida}>
        {sugerida && !simples && <button type="button" className="btn btn-success btn-xs" onClick={() => aoMudar(dado, { situacao: "confirmado" })}>Está certo</button>}
        <button type="button" className="btn btn-quiet btn-xs" aria-label={`Tirar ${dado.nome}`} onClick={aoTirar}>Tirar</button>
      </span>
    </li>
  );
}

function Acrescentar({ aoPor }: { aoPor: (nome: string, valor: string) => void }) {
  const [aberto, setAberto] = useState(false), [nome, setNome] = useState(""), [valor, setValor] = useState("");
  if (!aberto) return <span><button type="button" className="btn btn-quiet btn-sm" onClick={() => setAberto(true)}>+ Acrescentar um dado</button></span>;
  const por = () => { if (!nome.trim() || !valor.trim()) return; aoPor(nome.trim(), valor.trim()); setNome(""); setValor(""); };
  return (
    <form className={f.novo} onSubmit={(e) => { e.preventDefault(); por(); }}>
      <Campo rotulo="O que é" valor={nome} maximo={60} placeholder="Ex.: Comprimento do cabo" aoMudar={setNome} />
      <Campo rotulo="Quanto ou qual" valor={valor} maximo={300} placeholder="Ex.: 1,5 m" aoMudar={setValor} />
      <span className={s.botoes}><button type="submit" className="btn btn-ghost btn-sm" disabled={!nome.trim() || !valor.trim()}>Acrescentar</button><button type="button" className="btn btn-quiet btn-sm" onClick={() => setAberto(false)}>Fechar</button></span>
    </form>
  );
}

// ── caixa, código, pacote e garantia ────────────────────────────────────

function NaCaixa() {
  const { anuncio, mudar } = useMontagem();
  return (
    <Cartao titulo="O que vem na caixa" explica="Um item por linha, com a quantidade.">
      <CampoLista rotulo="Itens" valor={anuncio.acompanha} placeholder={"1x Garrafa\n1x Manual"} aoMudar={(acompanha) => mudar({ acompanha })} />
      {anuncio.acompanhaSugerido.length > 0 && (
        <div className={s.campo}>
          <span className={s.ajuda}>A IA acha que vem junto. Toque no que for verdade:</span>
          <div className={s.sugestoes}>{anuncio.acompanhaSugerido.map((i) => <button key={i} type="button" className={s.sugestao} onClick={() => mudar({ acompanha: [...anuncio.acompanha, i], acompanhaSugerido: anuncio.acompanhaSugerido.filter((x) => x !== i) })}>+ {i}</button>)}</div>
        </div>
      )}
    </Cartao>
  );
}

export function CodigoDeBarras() {
  const { anuncio, categoria, mudar } = useMontagem();
  const id = useId(), { gtin, motivoSemGtin } = anuncio.codigo, regra = categoria.lida?.ficha.gtin;
  return (
    <Cartao titulo="Código de barras" explica={regra?.obrigatorio ? "Esta categoria exige." : "Os números embaixo das listras da embalagem."}>
      <Campo rotulo="Número" valor={gtin} modo="numeric" maximo={20} placeholder="7891234567895" aoMudar={(v) => mudar({ codigo: { gtin: v, motivoSemGtin } })} ajuda={gtin ? (gtinValido(gtin) ? "✓ Número confere." : "Não confere: olhe de novo na embalagem.") : undefined} />
      {!gtin && Boolean(regra?.motivos.length) && (
        <div className={s.campo}>
          <label className={s.rotulo} htmlFor={id}>Não tem? Diga por quê</label>
          <select id={id} className="inp" value={motivoSemGtin} onChange={(e) => mudar({ codigo: { gtin: "", motivoSemGtin: e.target.value } })}>
            <option value="">Escolha</option>
            {regra!.motivos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
          </select>
        </div>
      )}
    </Cartao>
  );
}

const MEDIDAS: { campo: keyof Pacote; nome: string; unidade: "cm" | "g" }[] = [{ campo: "altura", nome: "Altura", unidade: "cm" }, { campo: "largura", nome: "Largura", unidade: "cm" }, { campo: "comprimento", nome: "Comprimento", unidade: "cm" }, { campo: "peso", nome: "Peso", unidade: "g" }];

export function PacoteDeEnvio() {
  const { anuncio, mudar } = useMontagem();
  const atual = anuncio.pacote ?? { altura: 0, largura: 0, comprimento: 0, peso: 0 };
  return (
    <Cartao titulo="Pacote pronto pra enviar" explica="Meça já embalado. O Mercado Livre cobra o frete por estas medidas, e arredonda pra cima.">
      <div className={s.linhaCurta}>
        {MEDIDAS.map((m) => <Campo key={m.campo} rotulo={m.nome} sufixo={m.unidade} modo="decimal" valor={atual[m.campo] ? String(atual[m.campo]) : ""} aoMudar={(v) => mudar({ pacote: { ...atual, [m.campo]: medidaDigitada(v, m.unidade) } })} />)}
      </div>
    </Cartao>
  );
}

const TIPOS: { valor: Garantia["tipo"]; nome: string }[] = [{ valor: "vendedor", nome: "Da loja" }, { valor: "fabrica", nome: "De fábrica" }, { valor: "sem", nome: "Sem garantia" }];

function GarantiaDoProduto() {
  const { anuncio: { garantia }, mudar } = useMontagem();
  const id = useId();
  return (
    <Cartao titulo="Garantia" explica={garantia.tipo === "sem" ? "Sem garantia o anúncio converte menos, e o comprador ainda tem os direitos da lei." : undefined}>
      <Escolha rotulo="Quem dá a garantia" opcoes={TIPOS} valor={garantia.tipo} aoMudar={(tipo) => mudar({ garantia: { ...garantia, tipo } })} />
      {garantia.tipo !== "sem" && (
        <div className={s.linha}>
          <Campo rotulo="Tempo" valor={String(garantia.prazo)} modo="numeric" aoMudar={(v) => { const prazo = Number(v.replace(/\D/g, "")); if (prazo) mudar({ garantia: { ...garantia, prazo } }); }} />
          <div className={s.campo}>
            <label className={s.rotulo} htmlFor={id}>Unidade</label>
            <select id={id} className="inp" value={garantia.unidade} onChange={(e) => mudar({ garantia: { ...garantia, unidade: e.target.value } })}><option value="dias">dias</option><option value="meses">meses</option><option value="anos">anos</option></select>
          </div>
        </div>
      )}
    </Cartao>
  );
}
