"use client";

import { useState } from "react";
import EtiquetasTab from "@/components/tabs/EtiquetasTab";
import EtiquetasProdutoFull from "@/components/tabs/EtiquetasProdutoFull";
import { gravarChaveApp, lerChaveApp } from "@/lib/storage";
import CaiuPraHoje from "@/components/CaiuPraHoje";

/** A aba Etiquetas com as duas ferramentas: a de envio (agências) e a de produto (Full). */
const CHAVE = "etiquetas:modo";
type Modo = "envio" | "produto";

export default function EtiquetasHub() {
  const [modo, setModo] = useState<Modo>(() => (typeof window !== "undefined" && lerChaveApp(CHAVE) === "produto" ? "produto" : "envio"));
  const trocar = (m: Modo) => { setModo(m); gravarChaveApp(CHAVE, m); };
  return (
    <>
      <CaiuPraHoje />
      <div className="seg" role="group" aria-label="Tipo de etiqueta" style={{ marginBottom: 12, alignSelf: "flex-start" }}>
        <button type="button" className={`seg-btn ${modo === "envio" ? "active" : ""}`} aria-pressed={modo === "envio"} onClick={() => trocar("envio")}>Agências / envio</button>
        <button type="button" className={`seg-btn ${modo === "produto" ? "active" : ""}`} aria-pressed={modo === "produto"} onClick={() => trocar("produto")}>Produtos do Full (40×25)</button>
      </div>
      {modo === "envio" ? <EtiquetasTab /> : (
        <div className="dash">
          <EtiquetasProdutoFull />
        </div>
      )}
    </>
  );
}
