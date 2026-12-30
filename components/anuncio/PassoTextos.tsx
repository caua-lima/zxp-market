"use client";

import { useId, useState } from "react";
import type { Achado } from "@/lib/domain/anuncio/achado";
import { especificacoes } from "@/lib/domain/anuncio/conferencia";
import { aceitarSobra, sobrasDaCopia, trocarSobra } from "@/lib/domain/anuncio/copia";
import { aConfirmar, confirmados } from "@/lib/domain/anuncio/dados";
import { lerPerguntas, montarDescricao, perguntasEmLinhas } from "@/lib/domain/anuncio/descricao";
import { ESQUEMA_DO_ANUNCIO, esquemaDaParte, ETAPAS_DA_COMPRA, lerAnuncio, pedidoDoAnuncio, type EtapaDaCompra, type ParteDoAnuncio } from "@/lib/domain/anuncio/ia";
import { juntarAnuncio } from "@/lib/domain/anuncio/juntar";
import { montarModelo, ROTULO_FORA } from "@/lib/domain/anuncio/modelo";
import { entradaDoAnuncio } from "@/lib/domain/anuncio/pedidos";
import { partesCompletas, type PartesEscritas } from "@/lib/domain/anuncio/rascunho";
import { LIMITE_TITULO } from "@/lib/domain/anuncio/titulo";
import { AcaoDaIA } from "./AcaoDaIA";
import { useMontagem } from "./contexto";
import { Achados, Campo, CampoLista, Cartao, Travado } from "./pecas";
import s from "./anuncio.module.css";
import x from "./textos.module.css";

/** Passo 3: título, campo Modelo e descrição. */
export function PassoTextos() {
  const { oficina, anuncio, conferencia, textos, mudar, irPara } = useMontagem();
  const refazendo = (parte: string) => textos.rodando.includes(parte) || textos.esperando.includes(parte);
  // Refazendo, o título já vem do anúncio: isso não quer dizer que a IA escreveu.
  const escrito = Boolean((!anuncio.refaz && anuncio.titulo) || anuncio.descricao || anuncio.descricaoLivre), abertos = aConfirmar(anuncio.dados).filter((d) => d.valor).length;
  // Sem fato nenhum a IA só consegue falar do nome do produto: melhor dizer antes do que entregar texto fraco.
  const semFatos = !confirmados(anuncio.dados).length;
  const de = (...prefixos: string[]) => conferencia.passos.textos.filter((a) => prefixos.some((p) => a.codigo.startsWith(p)));

  /** Número que ninguém confirmou, ou a cor que ficou do anúncio copiado: resolve ali mesmo ou diz que está certo. */
  function resolver(a: Achado) {
    const sobra = a.codigo === "texto_copia" ? sobrasDaCopia(anuncio).find((o) => o.de === a.trecho) : undefined;
    const aceitar = sobra && anuncio.copia ? { copia: aceitarSobra(anuncio.copia, sobra) } : { numerosOk: [...anuncio.numerosOk, a.trecho ?? ""] };
    return (
      <span className={x.resolver}>
        {sobra?.para && <button type="button" className="btn btn-primary btn-xs" onClick={() => mudar(trocarSobra(anuncio, sobra))}>Trocar por {sobra.para} em tudo</button>}
        <button type="button" className="btn btn-ghost btn-xs" onClick={() => mudar(aceitar)}>Está certo</button>
      </span>
    );
  }

  return (
    <>
      <p className={s.abertura}>A IA escreve o anúncio inteiro com o que você confirmou na ficha, inclusive os textos das oito imagens. Você revisa e muda o que quiser.</p>
      <AcaoDaIA
        tarefa="escrever" titulo={escrito ? "Anúncio escrito" : anuncio.refaz ? "Escrever o anúncio de novo" : "Escrever o anúncio"} compacta={escrito} feita={escrito}
        texto={semFatos ? <>Nenhum dado confirmado na Ficha: o texto sai curto e fraco. {abertos > 0 && `${abertos === 1 ? "1 dado já está" : `${abertos} dados já estão`} lá, só esperando o seu sim. `}<button type="button" className="btn btn-ghost btn-xs" onClick={() => irPara("ficha")}>Ir pra Ficha</button></>
          : abertos ? `Há ${abertos} ${abertos === 1 ? "dado esperando" : "dados esperando"} você confirmar na Ficha. O que não estiver confirmado fica fora do texto.` : escrito ? "Mudou a ficha ou a foto? Escreva de novo. O que você editou à mão é trocado." : anuncio.refaz ? `A IA lê o que está no ar, aproveita o que é bom e refaz ${anuncio.refaz.vendeu ? "as" : "o título, as"} palavras de busca, a descrição e o roteiro das imagens.` : "Título, palavras de busca, descrição e o roteiro das imagens, de uma vez."}
        rotulo={escrito ? "Escrever tudo de novo" : "Escrever o anúncio"} andando="Pensando no comprador e escrevendo…" costuma={70}
        falta={anuncio.produto.nome ? undefined : "Escreva o nome do produto no primeiro passo."} aoRodar={() => oficina.escrever()}
        copiar={{ pedido: () => pedidoDoAnuncio(entradaDoAnuncio(anuncio)), esquema: ESQUEMA_DO_ANUNCIO, aoColar: (r) => { const a = lerAnuncio(r, anuncio.categoria?.limiteTitulo); if (!a) return "A resposta veio sem os textos do anúncio. Peça de novo no ChatGPT."; mudar(juntarAnuncio(anuncio, a)); return null; }, deuCerto: "Pronto. Os textos estão logo abaixo, e o roteiro das imagens no próximo passo." }}
      >
        {anuncio.estrategia && <Estrategia />}
      </AcaoDaIA>

      {escrito && (
        <Travado enquanto={refazendo("escrever")}>
          <Achados lista={de("texto_")} acao={resolver} />
          <div className={s.duas}>
            <Travado enquanto={refazendo("descricao")}><Descricao achados={de("descricao_")} /></Travado>
            <div className={s.coluna}>
              <Travado enquanto={refazendo("titulos")}><Titulo achados={de("titulo_")} /></Travado>
              <Travado enquanto={refazendo("palavras")}><Modelo achados={de("modelo_", "ficha_falta_MODEL")} /></Travado>
            </div>
          </div>
        </Travado>
      )}
      {!escrito && <p className={s.vazio}>Prefere escrever você? <button type="button" className="btn btn-ghost btn-xs" onClick={() => mudar({ titulo: anuncio.produto.nome || "Título do anúncio", descricao: { abertura: anuncio.produto.nome || "Nome do produto", apresentacao: "", beneficios: [], comoUsar: [], perguntas: [], fechamento: "", chamada: "" } })}>Começar em branco</button></p>}
    </>
  );
}

/** Refazer um pedaço, com o que a pessoa quer diferente. */
export function Refazer({ parte, imagem, titulo, exemplo }: { parte: ParteDoAnuncio; imagem?: number; titulo: string; exemplo: string }) {
  const { oficina, anuncio, mudar } = useMontagem();
  const [aberto, setAberto] = useState(false), [pedido, setPedido] = useState("");
  const tarefa = `${parte}${imagem ? `:${imagem}` : ""}`, refazer = { parte, imagem, ...(pedido.trim() ? { pedido: pedido.trim() } : {}) };
  if (!aberto) return <span><button type="button" className="btn btn-ghost btn-sm" onClick={() => setAberto(true)}>{titulo}</button></span>;
  return (
    <AcaoDaIA
      tarefa={tarefa} titulo={titulo} rotulo="Refazer" andando="Escrevendo outra versão…" costuma={25} compacta aoRodar={() => oficina.escrever(refazer)}
      copiar={{ pedido: () => pedidoDoAnuncio(entradaDoAnuncio(anuncio, refazer)), esquema: esquemaDaParte(parte), aoColar: (r) => { const a = lerAnuncio(r, anuncio.categoria?.limiteTitulo); if (!a) return "A resposta veio sem este pedaço. Peça de novo no ChatGPT."; mudar(juntarAnuncio(anuncio, a, { parte, imagem })); return null; }, deuCerto: "Pronto, já está no lugar." }}
    >
      <Campo rotulo="O que você quer diferente" opcional valor={pedido} maximo={600} placeholder={exemplo} aoMudar={setPedido} />
    </AcaoDaIA>
  );
}

const NOME_DA_ETAPA: Record<EtapaDaCompra, string> = { descoberta: "Descobre", comparacao: "Compara", validacao: "Confere", decisao: "Decide" };

function Estrategia() {
  const e = useMontagem().anuncio.estrategia!;
  const itens: [string, string | string[]][] = [
    ["Ideia central", e.conceito], ["Por que este produto", e.propostaDeValor], ["Quem compra", e.persona || e.publico], ["A dor que resolve", e.dor],
    ["Como falar com essa pessoa", [e.tom, e.vocabulario.join(", ")].filter(Boolean)], ["O que ela quer", e.desejos],
    ["O caminho até a compra", ETAPAS_DA_COMPRA.filter((etapa) => e.jornada[etapa]).map((etapa) => `${NOME_DA_ETAPA[etapa]}: ${e.jornada[etapa]}`)],
    ["O que trava a compra", e.objecoes.map((o) => `${o.objecao} → ${o.resposta}`)], ["Dúvidas antes de comprar", e.duvidas],
    ["Argumentos, em ordem", e.argumentos], ["Gatilhos que combinam", e.gatilhos], ["Onde dá pra ser melhor que a referência", e.referencia.oportunidades],
  ];
  return (
    <details className={s.dobra}>
      <summary>Ver como a IA pensou o anúncio</summary>
      <dl className={x.estrategia}>
        {itens.filter(([, v]) => v.length).map(([nome, v]) => <div key={nome}><dt>{nome}</dt><dd>{Array.isArray(v) ? <ul>{v.map((i) => <li key={i}>{i}</li>)}</ul> : v}</dd></div>)}
      </dl>
    </details>
  );
}

function Titulo({ achados }: { achados: Achado[] }) {
  const { anuncio, mudar } = useMontagem();
  const limite = anuncio.categoria?.limiteTitulo ?? LIMITE_TITULO, tamanho = [...anuncio.titulo].length;
  const opcoes = anuncio.titulos.filter((t) => t !== anuncio.titulo);
  if (anuncio.refaz?.vendeu) return <Cartao titulo="Título" explica="Este anúncio já vendeu, e o Mercado Livre não deixa mais trocar o título. O de hoje fica."><p className={s.rotulo}>{anuncio.refaz.noAr.titulo}</p></Cartao>;
  return (
    <Cartao titulo="Título" explica="O Mercado Livre monta o título final a partir deste e pode acrescentar a cor ou o tamanho no fim.">
      <Campo rotulo="Título do anúncio" valor={anuncio.titulo} maximo={200} aoMudar={(titulo) => mudar({ titulo })} aoLado={<span className={s.contador} data-tom={tamanho > limite ? "erro" : undefined}>{tamanho} de {limite}</span>} />
      {opcoes.length > 0 && (
        <div className={s.campo}>
          <span className={s.ajuda}>Outras opções. Toque pra usar:</span>
          <ul className={x.opcoes}>{opcoes.map((t) => <li key={t}><button type="button" onClick={() => mudar({ titulo: t, titulos: [t, ...anuncio.titulos.filter((o) => o !== t), ...(anuncio.titulos.includes(anuncio.titulo) || !anuncio.titulo ? [] : [anuncio.titulo])].slice(0, 6), ...(anuncio.titulo2 === t ? { titulo2: anuncio.titulo } : {}) })}><span>{t}</span><small>{[...t].length}</small></button></li>)}</ul>
        </div>
      )}
      <Achados lista={achados} />
      <Refazer parte="titulos" titulo="Quero outras opções" exemplo="Ex.: comece com squeeze" />
    </Cartao>
  );
}

function Modelo({ achados }: { achados: Achado[] }) {
  const { anuncio, categoria, conferencia, mudar } = useMontagem();
  const ficha = categoria.lida?.ficha;
  if (ficha && !ficha.modelo.existe) return null;
  const montado = montarModelo({ palavras: anuncio.palavras, titulo: anuncio.titulo, limite: ficha?.modelo.limite, modeloReal: anuncio.produto.modeloReal });
  const texto = conferencia.textos.modelo, fora = montado.fora.filter((f) => f.motivo !== "no_titulo");
  return (
    <Cartao titulo="Campo Modelo" explica="São as palavras que o comprador digita e que não couberam no título. Ajudam o anúncio a ser achado." acao={anuncio.modeloLivre ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => mudar({ modeloLivre: "" })}>Voltar ao automático</button> : undefined}>
      <Campo rotulo="Palavras de busca" linhas={4} valor={texto} maximo={600} aoMudar={(modeloLivre) => mudar({ modeloLivre })} aoLado={<span className={s.contador} data-tom={texto.length > montado.limite ? "erro" : undefined}>{texto.length} de {montado.limite}</span>} />
      {!anuncio.modeloLivre && fora.length > 0 && (
        <details className={s.dobra}>
          <summary>{`${fora.length} palavras ficaram de fora`}</summary>
          <p className={s.ajuda}>{fora.map((f) => `${f.palavra} (${ROTULO_FORA[f.motivo]})`).join(", ")}</p>
        </details>
      )}
      <Achados lista={achados} />
      <Refazer parte="palavras" titulo="Quero outras palavras" exemplo="Ex.: inclua usos na academia" />
    </Cartao>
  );
}

function Descricao({ achados }: { achados: Achado[] }) {
  const { anuncio, conferencia, mudar } = useMontagem();
  const id = useId(), [editando, setEditando] = useState(false);
  const partes = anuncio.descricao, texto = conferencia.textos.descricao;
  const completas = partesCompletas(anuncio, especificacoes(anuncio));
  const mudarParte = (m: Partial<PartesEscritas>) => { if (partes) mudar({ descricao: { ...partes, ...m }, descricaoLivre: "" }); };
  return (
    <Cartao
      titulo="Descrição" explica={anuncio.descricaoLivre ? "Você editou o texto direto: mudanças na ficha não entram mais sozinhas." : "Itens da caixa e especificações vêm da ficha. Mudou lá, muda aqui."}
      acao={anuncio.descricaoLivre && completas ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => mudar({ descricaoLivre: "" })}>Voltar ao automático</button> : partes ? <button type="button" className="btn btn-ghost btn-sm" aria-expanded={editando} onClick={() => setEditando((v) => !v)}>{editando ? "Ver pronta" : "Editar"}</button> : undefined}
    >
      {editando && partes && !anuncio.descricaoLivre ? (
        <div className={s.coluna}>
          <Campo rotulo="Abertura" linhas={2} valor={partes.abertura} maximo={300} aoMudar={(abertura) => mudarParte({ abertura })} ajuda="Nome do produto e o principal benefício." />
          <Campo rotulo="Apresentação" linhas={4} valor={partes.apresentacao} maximo={1200} aoMudar={(apresentacao) => mudarParte({ apresentacao })} />
          <CampoLista rotulo="Benefícios" linhas={7} valor={partes.beneficios} aoMudar={(beneficios) => mudarParte({ beneficios })} ajuda="Um por linha: característica – o que muda pra quem usa." />
          <CampoLista rotulo="Como usar" linhas={4} valor={partes.comoUsar} aoMudar={(comoUsar) => mudarParte({ comoUsar })} ajuda="Um passo por linha." />
          <Campo rotulo="Perguntas frequentes" linhas={6} valor={perguntasEmLinhas(partes.perguntas)} aoMudar={(t) => mudarParte({ perguntas: lerPerguntas(t) })} ajuda="Uma por linha, com a resposta depois do ponto de interrogação." />
          <Campo rotulo="Fechamento" linhas={2} valor={partes.fechamento} maximo={300} aoMudar={(fechamento) => mudarParte({ fechamento })} />
          <Campo rotulo="Chamada final" linhas={2} valor={partes.chamada} maximo={700} aoMudar={(chamada) => mudarParte({ chamada })} />
          <span><button type="button" className="btn btn-quiet btn-sm" onClick={() => { mudar({ descricaoLivre: completas ? montarDescricao(completas) : texto }); setEditando(false); }}>Prefiro editar o texto corrido</button></span>
        </div>
      ) : anuncio.descricaoLivre ? (
        <Campo rotulo="Texto da descrição" linhas={22} valor={anuncio.descricaoLivre} maximo={20_000} aoMudar={(descricaoLivre) => mudar({ descricaoLivre })} />
      ) : (
        <pre id={id} className={x.previa} tabIndex={0} aria-label="Descrição pronta">{texto || "A descrição aparece aqui."}</pre>
      )}
      <Achados lista={achados} />
      <Refazer parte="descricao" titulo="Quero outra descrição" exemplo="Ex.: mais curta, fale do uso no trabalho" />
    </Cartao>
  );
}
