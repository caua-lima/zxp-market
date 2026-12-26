"use client";

import { useId, useState } from "react";
import { lerRespostaColada, pedidoParaColar, type Esquema } from "@/lib/domain/anuncio/esquema";
import { baixarFoto, copiarFoto } from "./fotos";
import s from "./anuncio.module.css";

/** O aviso nasce embaixo do campo, que pode estar atrás do rodapé da janela. */
const trazerPraVista = (e: HTMLElement | null) => e?.scrollIntoView({ block: "center" });

/**
 * O caminho de quem não ligou o automático: copiar o pedido, levar pro ChatGPT
 * que a pessoa já paga e colar a resposta de volta.
 *
 * `aoColar` devolve o que está errado na resposta, ou `null` quando serviu.
 */
export function PeloChatGPT({ pedido, esquema, fotos = [], aoColar, aoReceber, aoFechar }: {
  pedido: () => string; esquema: Esquema;
  /** As fotos que o pedido precisa. Sem nenhuma, é só texto. */
  fotos?: readonly string[];
  aoColar: (resposta: unknown) => string | null | Promise<string | null>; aoReceber: () => void; aoFechar: () => void;
}) {
  const id = useId();
  const [copiado, setCopiado] = useState(""), [semCopia, setSemCopia] = useState("");
  const [colado, setColado] = useState(""), [erro, setErro] = useState(""), [lendo, setLendo] = useState(false);

  async function copiarPedido() {
    const texto = pedidoParaColar(pedido(), esquema);
    try { await navigator.clipboard.writeText(texto); setCopiado("pedido"); setSemCopia(""); } catch { setSemCopia(texto); }
  }
  async function copiarAFoto(foto: string) {
    try { await copiarFoto(foto); setCopiado(foto); } catch { await baixarFoto(foto, "produto.jpg").then(() => setCopiado(`baixada:${foto}`), () => setErro("Não consegui copiar a foto. Anexe pelo ChatGPT mesmo.")); }
  }
  async function usar(texto: string) {
    setColado(texto);
    if (texto.trim().length < 20) { setErro(""); return; }
    const resposta = lerRespostaColada(texto);
    if (resposta === null) { setErro("Não achei a resposta neste texto. No ChatGPT, use o botão de copiar embaixo da mensagem e cole ela inteira aqui."); return; }
    setLendo(true); setErro("");
    const problema = await aoColar(resposta);
    setLendo(false);
    if (problema) setErro(problema);
    else aoReceber();
  }

  return (
    <ol className={s.colar}>
      <li><div>
        <p>Copie o pedido. {fotos.length ? "Ele já leva tudo que você preencheu." : "Ele já diz qual é o produto e o que falta."}</p>
        <span className={s.botoes}><button type="button" className="btn btn-ghost btn-sm" onClick={() => void copiarPedido()}>{copiado === "pedido" ? "Pedido copiado ✓" : "Copiar pedido"}</button></span>
        {semCopia && <textarea className={`inp ${s.area}`} readOnly value={semCopia} rows={5} aria-label="Pedido pra copiar à mão" onFocus={(e) => e.target.select()} />}
      </div></li>
      <li><div>
        <p>Abra uma conversa nova no ChatGPT e cole o pedido{fotos.length > 1 ? ", junto com as fotos do produto" : fotos.length ? ", junto com a foto do produto" : ". Ele pesquisa na internet e demora um ou dois minutos"}.</p>
        <span className={s.botoes}>
          <a className="btn btn-ghost btn-sm" href="https://chatgpt.com/" target="_blank" rel="noreferrer">Abrir o ChatGPT ↗</a>
          {fotos.map((f, i) => <button key={f} type="button" className="btn btn-ghost btn-sm" onClick={() => void copiarAFoto(f)}>{copiado === f ? `Foto ${i + 1} copiada ✓` : copiado === `baixada:${f}` ? `Foto ${i + 1} baixada ✓` : `Copiar foto ${i + 1}`}</button>)}
        </span>
      </div></li>
      <li><div>
        <label htmlFor={id} style={{ fontSize: ".88rem", lineHeight: 1.5 }}>Copie a resposta inteira dele e cole aqui. O Dash separa cada coisa no lugar.</label>
        <textarea id={id} className={`inp ${s.area}`} rows={4} value={colado} disabled={lendo} placeholder="Cole a resposta do ChatGPT" onChange={(e) => void usar(e.target.value)} />
        {lendo && <p className={s.vazio} role="status">Conferindo a resposta…</p>}
        {erro && <p className={s.falha} role="alert" ref={trazerPraVista}>{erro}</p>}
        <span className={s.botoes}><button type="button" className="btn btn-quiet btn-sm" onClick={aoFechar}>Cancelar</button></span>
      </div></li>
    </ol>
  );
}
