"use client";

import { useState } from "react";
import EtiquetasTab from "@/components/tabs/EtiquetasTab";
import EtiquetasProdutoFull from "@/components/tabs/EtiquetasProdutoFull";
import { gravarChaveApp, lerChaveApp } from "@/lib/storage";
import type { TextoZpl } from "@/lib/etiquetas/arquivos";
import CaiuPraHoje from "@/components/CaiuPraHoje";

/** A aba Etiquetas com as duas ferramentas: a de envio (agências) e a de produto (Full). */
const CHAVE = "etiquetas:modo";
type Modo = "envio" | "produto";

export default function EtiquetasHub() {
  const [modo, setModo] = useState<Modo>(() => (typeof window !== "undefined" && lerChaveApp(CHAVE) === "produto" ? "produto" : "envio"));
  /** Arquivo aberto na aba errada: a outra aba já abre com ele, sem escolher de novo. */
  const [entregue, setEntregue] = useState<TextoZpl[] | undefined>(undefined);
  const trocar = (m: Modo, textos?: TextoZpl[]) => { setEntregue(textos); setModo(m); gravarChaveApp(CHAVE, m); };
  return (
    <>
      <CaiuPraHoje />
      <div className="seg" role="group" aria-label="Tipo de etiqueta" style={{ marginBottom: 12, alignSelf: "flex-start" }}>
        <button type="button" className={`seg-btn ${modo === "envio" ? "active" : ""}`} aria-pressed={modo === "envio"} onClick={() => trocar("envio")}>Agências / envio</button>
        <button type="button" className={`seg-btn ${modo === "produto" ? "active" : ""}`} aria-pressed={modo === "produto"} onClick={() => trocar("produto")}>Produtos do Full (40×25)</button>
      </div>
      {modo === "envio" ? <EtiquetasTab inicial={entregue} aoAbrirNaDeProduto={(t) => trocar("produto", t)} /> : (
        <div className="dash">
          <EtiquetasProdutoFull inicial={entregue} aoAbrirNaDeEnvio={(t) => trocar("envio", t)} />
        </div>
      )}
    </>
  );
}
