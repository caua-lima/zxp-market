"use client";

import { useRef, useState } from "react";
import { temBloqueio, type Achado } from "@/lib/domain/anuncio/achado";
import { emDolar, ESTIMATIVA_USD } from "@/lib/domain/anuncio/custo-ia";
import { conferirRoteiro, IMAGENS, LETRAS, montarPrompt, QUANTAS_IMAGENS, ROTULO_ESTILO, type EstiloDaImagem, type NumeroDaImagem, type RoteiroDaImagem, type TipoDeImagem } from "@/lib/domain/anuncio/imagens";
import { itensDeMedida } from "@/lib/domain/anuncio/juntar";
import { comObjecoes, lerObjecoes, objecoesEmLinhas } from "@/lib/domain/anuncio/objecoes";
import { anotarFoto } from "@/lib/domain/anuncio/refazer";
import { trabalhando, type SlotDeImagem, type VersaoDaImagem } from "@/lib/domain/anuncio/rascunho";
import { api } from "./api";
import { AvaliarFotos } from "./AvaliarFotos";
import { useMontagem } from "./contexto";
import { baixarFoto, copiarFoto, imagensDe, lembrarFoto, lerImagemCopiada, prepararFoto, useColarImagem, useFoto } from "./fotos";
import { Achados, Andando, Campo, CampoLista, Cartao, Escolha, Travado, useAgora, useAtualAVista } from "./pecas";
import { Refazer } from "./PassoTextos";
import s from "./anuncio.module.css";
import m from "./imagens.module.css";

type Estado = "vazia" | "fila" | "gerando" | "falhou" | "pronta" | "confira";
const ROTULO_ESTADO: Record<Estado, string> = { vazia: "Falta", fila: "Na fila", gerando: "Gerando…", falhou: "Não deu certo", pronta: "Pronta", confira: "Confira" };
const ESTILOS = (Object.keys(ROTULO_ESTILO) as EstiloDaImagem[]).map((valor) => ({ valor, nome: ROTULO_ESTILO[valor].nome }));
/** Gerar e conferir: é o que cada imagem gasta. */
const CUSTO_DE_UMA = ESTIMATIVA_USD.imagem + ESTIMATIVA_USD.conferir_imagem;

/**
 * Passo 4: as oito imagens. A tira mostra o conjunto, como o comprador vê; a mesa
 * trabalha em uma por vez.
 */
export function PassoImagens() {
  const { oficina, anuncio, ia, imagens, andamento, conferencia, mudar, irPara } = useMontagem();
  const agora = useAgora();
  const [n, setN] = useState<NumeroDaImagem>(() => IMAGENS.find((t) => !anuncio.imagens[t.n].escolhida)?.n ?? 1);
  const [manual, setManual] = useState(!ia.ligada), tira = useAtualAVista<HTMLOListElement>(n);
  const [enviando, setEnviando] = useState<NumeroDaImagem | null>(null);
  const [erro, setErro] = useState<{ n: NumeroDaImagem; texto: string } | null>(null);

  const falhaDe = (k: NumeroDaImagem) => {
    const slot = anuncio.imagens[k], f = andamento.falhas[`imagem:${k}`];
    return f && f.ultima === (slot.versoes[0]?.id ?? "") ? f.texto : slot.trabalho?.erro ?? "";
  };
  const achadosDe = (k: NumeroDaImagem) => conferencia.passos.imagens.filter((a) => a.codigo.endsWith(`_${k}`));
  const estadoDe = (k: NumeroDaImagem): Estado => {
    const slot = anuncio.imagens[k];
    if (imagens.esperando.includes(k)) return "fila";
    if (imagens.rodando.includes(k) || trabalhando(slot.trabalho, agora)) return "gerando";
    if (falhaDe(k)) return "falhou";
    return slot.escolhida ? (achadosDe(k).length ? "confira" : "pronta") : "vazia";
  };

  const semTexto = !IMAGENS.some((t) => t.comTexto && anuncio.imagens[t.n].roteiro.titulo);
  const faltam = IMAGENS.filter((t) => !anuncio.imagens[t.n].escolhida && !["fila", "gerando"].includes(estadoDe(t.n)));
  const saindo = IMAGENS.filter((t) => ["fila", "gerando"].includes(estadoDe(t.n))).length;
  const daPraGerar = faltam.filter((t) => !temBloqueio(conferirRoteiro(t.n, anuncio.imagens[t.n].roteiro)));

  /** A imagem que a pessoa trouxe do ChatGPT (ou de qualquer lugar) entra na posição aberta. */
  async function trazer(arquivo: Blob | undefined) {
    if (!arquivo || enviando) return;
    const alvo = n;
    setEnviando(alvo); setErro(null);
    try {
      const pronta = await prepararFoto(arquivo, "arte");
      const salva = await api.mandarImagem(anuncio.id, alvo, pronta);
      lembrarFoto(salva.id, pronta);
      await oficina.atualizar();
    } catch (e) { setErro({ n: alvo, texto: e instanceof Error ? e.message : "Não consegui pôr esta imagem." }); }
    setEnviando(null);
  }
  useColarImagem((f) => void trazer(f[0]));

  const antesDeTudo = anuncio.refaz && !anuncio.avaliacao.length;
  if (!anuncio.fotos.length) return (
    <Cartao titulo="Falta a foto real do produto" explica="As oito imagens são feitas em cima dela. Sem foto, a IA inventaria o produto.">
      <span><button type="button" className="btn btn-primary" onClick={() => irPara("produto")}>Pôr a foto</button></span>
    </Cartao>
  );

  const tipo = IMAGENS.find((t) => t.n === n)!;
  return (
    <>
      <p className={s.abertura}>Oito imagens, todas feitas em cima da sua foto principal. Compare cada uma com a foto real antes de publicar: a IA pode mudar um detalhe do produto.</p>
      {anuncio.refaz && <AvaliarFotos />}
      {!antesDeTudo && <Cartao titulo="Estilo" explica={ROTULO_ESTILO[anuncio.estilo].descricao} acao={<Escolha rotulo="Estilo das imagens" opcoes={ESTILOS} valor={anuncio.estilo} aoMudar={(estilo) => mudar({ estilo })} />}>
        {semTexto ? (
          <p className={s.vazio}>As imagens 2 a 8 levam texto. Escreva o anúncio primeiro e os textos delas vêm juntos. <button type="button" className="btn btn-ghost btn-xs" onClick={() => irPara("textos")}>Ir pros textos</button></p>
        ) : ia.ligada ? (
          <div className={s.botoes}>
            {daPraGerar.length > 0 && <button type="button" className="btn btn-primary" onClick={() => daPraGerar.forEach((t) => oficina.gerar(t.n))}>{daPraGerar.length === 1 ? "Gerar a que falta" : `Gerar as ${daPraGerar.length} que faltam`}</button>}
            {imagens.esperando.length > 0 && <button type="button" className="btn btn-ghost" onClick={() => oficina.imagens.limpar()}>Parar a fila</button>}
            <span className={s.ajuda}>{
              daPraGerar.length > 0 ? `De 1 a 2 minutos cada, quatro por vez.${ia.limiteUsd !== undefined ? ` Gasta perto de ${emDolar(daPraGerar.length * CUSTO_DE_UMA)}.` : ""} Pode sair desta tela que elas continuam.`
                : saindo ? `${saindo === 1 ? "Uma imagem está saindo" : `${saindo} imagens estão saindo`}. Pode sair desta tela que ${saindo === 1 ? "ela continua" : "elas continuam"}.`
                  : faltam.length ? "As que faltam ainda não têm texto." : "As oito estão aqui. Agora compare cada uma com a foto real."
            }</span>
          </div>
        ) : <p className={s.vazio}>Faça uma por vez pelo ChatGPT: escolha a imagem, copie o pedido e traga o resultado. O estilo muda o pedido, então escolha antes.</p>}
      </Cartao>}

      {(anuncio.estrategia || !semTexto) && <Objecoes />}

      <ol className={m.tira} ref={tira} aria-label="As oito imagens">
        {IMAGENS.map((t) => <NaTira key={t.n} tipo={t} estado={estadoDe(t.n)} escolhida={anuncio.imagens[t.n].escolhida} atual={t.n === n} aoAbrir={() => setN(t.n)} />)}
      </ol>

      <Mesa
        key={n} tipo={tipo} estado={estadoDe(n)} falha={falhaDe(n)} achados={achadosDe(n)} enviando={enviando === n} erro={erro?.n === n ? erro.texto : ""}
        manual={manual} aoTrocarManual={() => setManual((v) => !v)} aoTrazer={(f) => void trazer(f)} aoErrar={(texto) => setErro({ n, texto })} aoSeguir={n < QUANTAS_IMAGENS ? () => setN((n + 1) as NumeroDaImagem) : undefined}
      />
    </>
  );
}

/** A lista que manda nas fotos 3 e 8. Fica à vista: é a pessoa que ouve o comprador, e não a IA. */
function Objecoes() {
  const { anuncio, textos, mudar } = useMontagem();
  const lista = anuncio.estrategia?.objecoes ?? [], refazendo = ["objecoes", "escrever"].some((t) => textos.rodando.includes(t) || textos.esperando.includes(t));
  return (
    <Cartao titulo="O que trava a compra" explica="A primeira dúvida vira a foto 3. As duas ou três seguintes viram a foto 8. Confira antes de fazer as imagens.">
      <Travado enquanto={refazendo}>
        <CampoLista rotulo="Dúvidas, da mais forte pra mais fraca" linhas={Math.max(3, lista.length)} valor={objecoesEmLinhas(lista)} maximo={3000} placeholder="Será que risca o vidro? → Não, o apoio é de borracha" aoMudar={(l) => mudar({ estrategia: comObjecoes(anuncio.estrategia, lerObjecoes(l)) })} ajuda="Uma por linha, com a resposta depois da seta (→ ou ->). Só responda o que o produto faz de verdade." />
      </Travado>
      {lista.length > 0 && <Refazer parte="objecoes" titulo="Mudei a lista: refazer os textos das fotos 3 e 8" exemplo="Ex.: fale primeiro do peso" />}
    </Cartao>
  );
}

function NaTira({ tipo, estado, escolhida, atual, aoAbrir }: { tipo: TipoDeImagem; estado: Estado; escolhida: string; atual: boolean; aoAbrir: () => void }) {
  const { url } = useFoto(escolhida);
  return (
    <li>
      <button type="button" className={m.daTira} data-estado={estado} aria-current={atual || undefined} onClick={aoAbrir}>
        <span className={m.mini}>
          {url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={url} alt="" />
            : <span aria-hidden="true">{tipo.n}</span>}
        </span>
        <span className={m.miniNome}>{tipo.n}. {tipo.nome}</span>
        <span className={m.miniEstado}>{ROTULO_ESTADO[estado]}</span>
      </button>
    </li>
  );
}

// ── a mesa ──────────────────────────────────────────────────────────────

type DaMesa = {
  tipo: TipoDeImagem; estado: Estado; falha: string; achados: Achado[]; enviando: boolean; erro: string; manual: boolean;
  aoTrocarManual: () => void; aoTrazer: (arquivo: Blob | undefined) => void; aoErrar: (texto: string) => void; aoSeguir?: () => void;
};

function Mesa({ tipo, estado, falha, achados, enviando, erro, manual, aoTrocarManual, aoTrazer, aoErrar, aoSeguir }: DaMesa) {
  const { oficina, anuncio, ia, andamento, ligarIA } = useMontagem();
  const { n } = tipo, slot = anuncio.imagens[n], doRoteiro = conferirRoteiro(n, slot.roteiro);
  const ocupada = estado === "gerando" || estado === "fila", travada = temBloqueio(doRoteiro);
  const [ajuste, setAjuste] = useState("");
  const proxima = IMAGENS.find((t) => t.n === n + 1);

  return (
    <section className={m.mesa} aria-label={`Imagem ${n}: ${tipo.nome}`}>
      <Visor tipo={tipo} slot={slot} enviando={enviando} ocupada={ocupada} aoSoltar={aoTrazer} />
      <div className={m.painel}>
        <div>
          <h3 className={m.nome}>{n}. {tipo.nome}</h3>
          <p className={s.explica}>{tipo.objetivo}</p>
        </div>
        {ocupada
          ? <Andando texto={estado === "fila" ? "Na fila: vai quando uma terminar." : "Gerando e comparando com a foto real…"} desde={andamento.desde[`imagem:${n}`] ?? slot.trabalho?.desde} costuma={100} />
          : (
            <div className={s.botoes}>
              {ia.ligada && <button type="button" className={`btn ${slot.escolhida ? "btn-ghost" : "btn-primary"}`} disabled={travada} title={travada ? "Falta texto nesta imagem" : undefined} onClick={() => oficina.gerar(n)}>{slot.escolhida ? "Gerar outra versão" : "Gerar esta imagem"}</button>}
              <button type="button" className={`btn ${ia.ligada || slot.escolhida ? "btn-ghost" : "btn-primary"}`} aria-expanded={manual} onClick={aoTrocarManual}>Fazer pelo ChatGPT</button>
              {!ia.ligada && ligarIA && <button type="button" className="btn btn-quiet btn-sm" onClick={ligarIA}>Fazer o Dash gerar sozinho</button>}
            </div>
          )}
        {falha && !ocupada && <p className={s.falha} role="alert">{falha}</p>}
        {erro && <p className={s.falha} role="alert">{erro}</p>}
        {manual && !ocupada && <PeloChatGPT tipo={tipo} travada={travada} aoTrazer={aoTrazer} aoErrar={aoErrar} />}
        <Achados lista={achados} />
        {ia.ligada && slot.escolhida && !ocupada && (
          <form className={m.ajuste} onSubmit={(e) => { e.preventDefault(); if (ajuste.trim()) { oficina.gerar(n, ajuste.trim()); setAjuste(""); } }}>
            <Campo rotulo="Quer mudar uma coisa só?" valor={ajuste} maximo={600} placeholder="Ex.: deixe a tampa preta, como na foto" aoMudar={setAjuste} />
            <button type="submit" className="btn btn-ghost" disabled={!ajuste.trim()}>Ajustar</button>
          </form>
        )}
        <Roteiro tipo={tipo} roteiro={slot.roteiro} achados={doRoteiro} aberto={!slot.escolhida} />
        {proxima && aoSeguir && <span className={m.seguir}><button type="button" className={`btn btn-sm ${slot.escolhida ? "btn-primary" : "btn-quiet"}`} onClick={aoSeguir}>Próxima: {proxima.n}. {proxima.nome} ›</button></span>}
      </div>
    </section>
  );
}

const VISTAS = [{ valor: "arte" as const, nome: "Imagem do anúncio" }, { valor: "real" as const, nome: "Foto real" }];

function Visor({ tipo, slot, enviando, ocupada, aoSoltar }: { tipo: TipoDeImagem; slot: SlotDeImagem; enviando: boolean; ocupada: boolean; aoSoltar: (f: File | undefined) => void }) {
  const { oficina, anuncio, mudar } = useMontagem();
  const [vista, setVista] = useState<"arte" | "real">("arte"), [sobre, setSobre] = useState(false), [erro, setErro] = useState("");
  const { n } = tipo, id = slot.escolhida, arte = useFoto(id), real = useFoto(vista === "real" ? anuncio.fotoPrincipal : "");
  const doNoAr = slot.versoes.some((v) => v.id === id && v.origem === "no_ar");
  const mostrada = vista === "real" ? real : arte;

  async function apagar() {
    setErro("");
    try { await api.tirarImagem(anuncio.id, id); await oficina.atualizar(); } catch (e) { setErro(e instanceof Error ? e.message : "Não consegui apagar."); }
  }
  return (
    <div className={m.visor}>
      {id && <Escolha rotulo="O que mostrar" opcoes={VISTAS} valor={vista} aoMudar={setVista} />}
      <div
        className={m.quadro} data-sobre={sobre || undefined} data-vazio={!id || undefined}
        onDragOver={(e) => { e.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)} onDrop={(e) => { e.preventDefault(); setSobre(false); aoSoltar(imagensDe(e.dataTransfer)[0]); }}
      >
        {!id ? <Esboco tipo={tipo} roteiro={slot.roteiro} />
          : mostrada.url
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={mostrada.url} alt={vista === "real" ? "Foto real do produto" : `Imagem ${n}: ${tipo.nome}`} />
            : <span>{mostrada.falhou ? "Não consegui abrir" : "Abrindo…"}</span>}
        {(enviando || (ocupada && id)) && <span className={m.pilula} role="status">{enviando ? "Pondo no lugar…" : "Fazendo outra versão…"}</span>}
      </div>
      {id && (
        <div className={s.botoes}>
          <button type="button" className="btn btn-quiet btn-xs" onClick={() => void baixarFoto(id, `${n}-${tipo.nome.toLowerCase().replace(/\s+/g, "-")}.jpg`).catch(() => setErro("Não consegui baixar."))}>Baixar</button>
          {doNoAr
            ? <button type="button" className="btn btn-quiet btn-xs" onClick={() => mudar({ avaliacao: anotarFoto(anuncio.avaliacao, id, { boa: false }) })}>Refazer esta</button>
            : <button type="button" className="btn btn-quiet btn-xs" onClick={() => void apagar()}>Apagar esta</button>}
          {doNoAr && <span className={s.ajuda}>É a que está no anúncio hoje.</span>}
        </div>
      )}
      {(slot.versoes.length > 1 || (slot.versoes.length > 0 && !id)) && (
        <>
          <span className={s.ajuda}>{id ? `${slot.versoes.length} versões. A marcada é a que vai pro anúncio:` : "A que está no anúncio hoje foi marcada pra refazer. Toque nela pra usar assim mesmo:"}</span>
          <ul className={m.versoes}>{slot.versoes.map((v, i) => <Versao key={v.id} versao={v} numero={slot.versoes.length - i} escolhida={v.id === id} aoUsar={() => { setVista("arte"); mudar({ escolhidas: { [n]: v.id }, ...(v.origem === "no_ar" ? { avaliacao: anotarFoto(anuncio.avaliacao, v.id, { boa: true }) } : {}) }); }} />)}</ul>
        </>
      )}
      {erro && <p className={s.falha} role="alert">{erro}</p>}
    </div>
  );
}

function Versao({ versao, numero, escolhida, aoUsar }: { versao: VersaoDaImagem; numero: number; escolhida: boolean; aoUsar: () => void }) {
  const { url } = useFoto(versao.id);
  return (
    <li>
      <button type="button" className={m.versao} aria-pressed={escolhida} aria-label={versao.origem === "no_ar" ? "Usar a que está no anúncio hoje" : `Usar a versão ${numero}`} onClick={aoUsar}>
        {url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={url} alt="" />
          : numero}
      </button>
    </li>
  );
}

/** Antes de existir imagem, o quadro mostra o que vai escrito nela. */
function Esboco({ tipo, roteiro }: { tipo: TipoDeImagem; roteiro: RoteiroDaImagem }) {
  if (!tipo.comTexto) return <div className={m.esboco}><small>Só o produto, inteiro, em fundo branco. Sem nada escrito.</small></div>;
  if (!roteiro.titulo) return <div className={m.esboco}><small>Ainda sem texto. Escreva ao lado, ou deixe a IA escrever no passo Textos.</small></div>;
  return (
    <div className={m.esboco}>
      <b>{roteiro.titulo}</b>
      {roteiro.subtitulo && <span>{roteiro.subtitulo}</span>}
      {roteiro.itens.length > 0 && <ul>{roteiro.itens.map((i) => <li key={i}>{i}</li>)}</ul>}
      {roteiro.cena && <small>{roteiro.cena}</small>}
    </div>
  );
}

function PeloChatGPT({ tipo, travada, aoTrazer, aoErrar }: { tipo: TipoDeImagem; travada: boolean; aoTrazer: (f: Blob | undefined) => void; aoErrar: (texto: string) => void }) {
  const { anuncio } = useMontagem();
  const { n } = tipo, entrada = useRef<HTMLInputElement>(null);
  const [copiado, setCopiado] = useState(""), [semCopia, setSemCopia] = useState("");

  async function copiarPedido() {
    const texto = montarPrompt({ n, produto: anuncio.produto, roteiro: anuncio.imagens[n].roteiro, estilo: anuncio.estilo });
    try { await navigator.clipboard.writeText(texto); setCopiado("pedido"); setSemCopia(""); } catch { setSemCopia(texto); }
  }
  async function copiarAFoto() {
    try { await copiarFoto(anuncio.fotoPrincipal); setCopiado("foto"); }
    catch { await baixarFoto(anuncio.fotoPrincipal, "produto.jpg").then(() => setCopiado("baixada"), () => aoErrar("Não consegui copiar a foto. Anexe direto no ChatGPT.")); }
  }
  async function colar() {
    try {
      const imagem = await lerImagemCopiada();
      if (imagem) aoTrazer(imagem); else aoErrar("O que está copiado não é uma imagem. No ChatGPT, abra a imagem e use Copiar imagem.");
    } catch { aoErrar("O navegador não deixou colar pelo botão. Use Ctrl+V (no Mac, ⌘V), ou baixe a imagem e escolha o arquivo."); }
  }
  return (
    <ol className={s.colar}>
      <li><div>
        <p>{travada ? "Escreva os textos desta imagem (logo abaixo) e copie o pedido." : "Copie o pedido desta imagem."}</p>
        <span className={s.botoes}><button type="button" className="btn btn-ghost btn-sm" disabled={travada} onClick={() => void copiarPedido()}>{copiado === "pedido" ? "Pedido copiado ✓" : "Copiar pedido"}</button></span>
        {semCopia && <textarea className={`inp ${s.area}`} readOnly value={semCopia} rows={5} aria-label="Pedido pra copiar à mão" onFocus={(e) => e.target.select()} />}
      </div></li>
      <li><div>
        <p>Cole no ChatGPT junto com a foto do produto. Na mesma conversa, a foto só precisa ir uma vez.</p>
        <span className={s.botoes}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copiarAFoto()}>{copiado === "foto" ? "Foto copiada ✓" : copiado === "baixada" ? "Foto baixada ✓" : "Copiar a foto"}</button>
          <a className="btn btn-ghost btn-sm" href="https://chatgpt.com/" target="_blank" rel="noreferrer">Abrir o ChatGPT ↗</a>
        </span>
      </div></li>
      <li><div>
        <p>Traga a imagem pronta: copie lá e cole aqui, ou baixe e escolha o arquivo.</p>
        <span className={s.botoes}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void colar()}>Colar a imagem</button>
          <input ref={entrada} type="file" accept="image/*" className={s.soLeitor} tabIndex={-1} aria-label={`Arquivo da imagem ${n}`} onChange={(e) => { aoTrazer(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => entrada.current?.click()}>Escolher arquivo</button>
        </span>
      </div></li>
    </ol>
  );
}

function Roteiro({ tipo, roteiro, achados, aberto }: { tipo: TipoDeImagem; roteiro: RoteiroDaImagem; achados: Achado[]; aberto: boolean }) {
  const { anuncio, textos, mudar } = useMontagem();
  const { n } = tipo, refazendo = [`imagens:${n}`, "escrever"].some((t) => textos.rodando.includes(t) || textos.esperando.includes(t));
  if (!tipo.comTexto) return null;
  const trocar = (p: Partial<RoteiroDaImagem>) => mudar({ roteiros: { [n]: { ...roteiro, ...p } } });
  const daFicha = n === 5 ? itensDeMedida(anuncio.dados) : [], mudouNaFicha = daFicha.length > 0 && daFicha.join("|") !== roteiro.itens.join("|");
  const contar = (texto: string, max: number) => <span className={s.contador} data-tom={texto.length > max ? "atencao" : undefined}>{texto.length} de {max}</span>;
  return (
    <details className={s.dobra} open={aberto || temBloqueio(achados)}>
      <summary>O que vai nesta imagem</summary>
      <Travado enquanto={refazendo}>
        <Campo rotulo="Título" valor={roteiro.titulo} maximo={80} aoMudar={(titulo) => trocar({ titulo })} aoLado={contar(roteiro.titulo, LETRAS.titulo)} />
        <Campo rotulo="Frase de apoio" opcional valor={roteiro.subtitulo} maximo={120} aoMudar={(subtitulo) => trocar({ subtitulo })} aoLado={contar(roteiro.subtitulo, LETRAS.subtitulo)} />
        {tipo.itens && <CampoLista rotulo={n === 5 ? "Medidas e dados" : `${tipo.itens.rotulo}s`} linhas={tipo.itens.max} valor={roteiro.itens} aoMudar={(itens) => trocar({ itens })} ajuda={n === 5 ? "Um por linha. Só o que está confirmado na ficha." : `Um por linha, ${tipo.itens.min === tipo.itens.max ? `${tipo.itens.min} no total` : `de ${tipo.itens.min} a ${tipo.itens.max}`}.`} aoLado={mudouNaFicha ? <button type="button" className="btn btn-ghost btn-xs" onClick={() => trocar({ itens: daFicha })}>Trazer da ficha</button> : undefined} />}
        <Campo rotulo="Cena" opcional linhas={3} valor={roteiro.cena} maximo={900} aoMudar={(cena) => trocar({ cena })} ajuda="O lugar, a luz, quem usa. Mudou o texto ou a cena, gere de novo." />
        <Achados lista={achados} />
        <Refazer parte="imagens" imagem={n} titulo="Quero outra ideia" exemplo="Ex.: mostre num escritório" />
      </Travado>
    </details>
  );
}
