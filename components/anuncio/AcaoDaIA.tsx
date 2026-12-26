"use client";

import { useId, useState, type ReactNode } from "react";
import { lerRespostaColada, pedidoParaColar, type Esquema } from "@/lib/domain/anuncio/esquema";
import type { TarefaDeTexto } from "./oficina";
import { useMontagem } from "./contexto";
import { baixarFoto, copiarFoto } from "./fotos";
import { Andando } from "./pecas";
import s from "./anuncio.module.css";

/** Onde a caixa deste trabalho está na tela, pro rodapé levar até ela. */
export const idDaAcao = (tarefa: TarefaDeTexto) => `ia-${tarefa.replace(":", "-")}`;

/**
 * Um trabalho da IA, pelos dois caminhos.
 *
 * Com a chave da OpenAI ligada, um botão faz tudo. Sem ela (ou sem crédito), o
 * mesmo pedido é copiado pro ChatGPT que a pessoa já paga e a resposta volta
 * colada: o resultado passa pelas mesmas travas.
 */
export function AcaoDaIA({ tarefa, titulo, texto, rotulo, andando, costuma, falta, aoRodar, copiar, compacta, feita, children }: {
  tarefa: TarefaDeTexto;
  titulo: string; texto?: ReactNode; rotulo: string;
  andando: string; costuma: number;
  /** O que impede de começar ("Ponha uma foto antes"). */
  falta?: string;
  aoRodar: () => void;
  copiar: { pedido: () => string; esquema: Esquema; aoColar: (resposta: unknown) => string | null; deuCerto: string };
  compacta?: boolean;
  /** Já foi feito: repetir vira opção, não o próximo passo. */
  feita?: boolean;
  children?: ReactNode;
}) {
  const { ia, textos, andamento, ligarIA, manual: aberto, abrirManual } = useMontagem();
  const manual = aberto === tarefa, [recebido, setRecebido] = useState(false);
  const rodando = textos.rodando.includes(tarefa) || textos.esperando.includes(tarefa);
  const falha = andamento.falhas[tarefa];
  const semAutomatico = !ia.ligada;

  return (
    <div id={idDaAcao(tarefa)} className={`${s.ia} ${compacta ? s.iaCompacta : ""}`}>
      <div className={s.iaLinha}>
        <div className={s.iaTexto}>
          <p className={s.iaTitulo}>{titulo}</p>
          {texto && <p className={s.explica}>{texto}</p>}
        </div>
        {!rodando && (
          <div className={s.botoes}>
            {!semAutomatico && <button type="button" className={`btn ${feita ? "btn-ghost" : "btn-primary"}`} onClick={() => { setRecebido(false); aoRodar(); }} disabled={Boolean(falta)} title={falta}>{rotulo}</button>}
            <button type="button" className={`btn ${semAutomatico && !feita ? "btn-primary" : "btn-ghost"}`} aria-expanded={manual} disabled={Boolean(falta)} title={falta} onClick={() => { setRecebido(false); abrirManual(manual ? "" : tarefa); }}>
              {semAutomatico ? `${rotulo} pelo ChatGPT` : "Fazer pelo ChatGPT"}
            </button>
            {semAutomatico && ligarIA && !compacta && !feita && <button type="button" className="btn btn-quiet btn-sm" onClick={ligarIA}>Fazer o Dash gerar sozinho</button>}
          </div>
        )}
      </div>
      {recebido && !rodando && <p className={s.ok} role="status">{copiar.deuCerto}</p>}
      {children}
      {falta && !rodando && <p className={s.vazio}>{falta}</p>}
      {rodando && <Andando texto={textos.esperando.includes(tarefa) ? "Na fila…" : andando} desde={andamento.desde[tarefa]} costuma={costuma} />}
      {falha && !rodando && <p className={s.falha} role="alert">{falha.texto}</p>}
      {manual && !rodando && !falta && <PeloChatGPT {...copiar} aoReceber={() => { setRecebido(true); abrirManual(""); }} aoFechar={() => abrirManual("")} />}
    </div>
  );
}

function PeloChatGPT({ pedido, esquema, aoColar, aoReceber, aoFechar }: { pedido: () => string; esquema: Esquema; aoColar: (resposta: unknown) => string | null; aoReceber: () => void; aoFechar: () => void }) {
  const { anuncio } = useMontagem();
  const id = useId();
  const [copiado, setCopiado] = useState(""), [semCopia, setSemCopia] = useState("");
  const [colado, setColado] = useState(""), [erro, setErro] = useState("");
  const fotos = [anuncio.fotoPrincipal, ...anuncio.fotos.map((f) => f.id).filter((f) => f !== anuncio.fotoPrincipal)].filter(Boolean).slice(0, 3);

  async function copiarPedido() {
    const texto = pedidoParaColar(pedido(), esquema);
    try { await navigator.clipboard.writeText(texto); setCopiado("pedido"); setSemCopia(""); } catch { setSemCopia(texto); }
  }
  async function copiarAFoto(foto: string) {
    try { await copiarFoto(foto); setCopiado(foto); } catch { await baixarFoto(foto, "produto.jpg").then(() => setCopiado(`baixada:${foto}`), () => setErro("Não consegui copiar a foto. Anexe pelo ChatGPT mesmo.")); }
  }
  function usar(texto: string) {
    setColado(texto);
    if (texto.trim().length < 20) { setErro(""); return; }
    const resposta = lerRespostaColada(texto);
    const problema = resposta === null ? "Não achei a resposta neste texto. No ChatGPT, use o botão de copiar embaixo da mensagem e cole ela inteira aqui." : aoColar(resposta);
    if (problema) setErro(problema);
    else aoReceber();
  }

  return (
    <ol className={s.colar}>
      <li><div>
        <p>Copie o pedido. Ele já leva tudo que você preencheu.</p>
        <span className={s.botoes}><button type="button" className="btn btn-ghost btn-sm" onClick={() => void copiarPedido()}>{copiado === "pedido" ? "Pedido copiado ✓" : "Copiar pedido"}</button></span>
        {semCopia && <textarea className={`inp ${s.area}`} readOnly value={semCopia} rows={5} aria-label="Pedido pra copiar à mão" onFocus={(e) => e.target.select()} />}
      </div></li>
      <li><div>
        <p>Abra uma conversa nova no ChatGPT, cole o pedido e junte {fotos.length > 1 ? "as fotos" : "a foto"} do produto.</p>
        <span className={s.botoes}>
          <a className="btn btn-ghost btn-sm" href="https://chatgpt.com/" target="_blank" rel="noreferrer">Abrir o ChatGPT ↗</a>
          {fotos.map((f, i) => <button key={f} type="button" className="btn btn-ghost btn-sm" onClick={() => void copiarAFoto(f)}>{copiado === f ? `Foto ${i + 1} copiada ✓` : copiado === `baixada:${f}` ? `Foto ${i + 1} baixada ✓` : `Copiar foto ${i + 1}`}</button>)}
        </span>
      </div></li>
      <li><div>
        <label htmlFor={id} style={{ fontSize: ".88rem", lineHeight: 1.5 }}>Copie a resposta inteira dele e cole aqui. O Dash separa cada coisa no lugar.</label>
        <textarea id={id} className={`inp ${s.area}`} rows={4} value={colado} placeholder="Cole a resposta do ChatGPT" onChange={(e) => usar(e.target.value)} />
        {erro && <p className={s.falha} role="alert">{erro}</p>}
        <span className={s.botoes}><button type="button" className="btn btn-quiet btn-sm" onClick={aoFechar}>Cancelar</button></span>
      </div></li>
    </ol>
  );
}
