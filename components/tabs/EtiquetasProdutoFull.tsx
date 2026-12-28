"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AvisoDeArquivoErrado from "@/components/etiquetas/AvisoDeArquivoErrado";
import { AVISO_NA_ABA_PRODUTO, lerParaAbaProduto, NOME_DO_CERTO, textosPraOutraAba } from "@/lib/etiquetas/arquivo-errado";
import { lerArquivos, lerBytes, type LeituraDeArquivos, type TextoZpl } from "@/lib/etiquetas/arquivos";
import { base64ParaBytes, renderizarEtiqueta } from "@/lib/etiquetas/motor-cliente";
import { pdfDeTesteDoRolo, pdfDoRoloDeProdutos } from "@/lib/etiquetas/pdf";
import {
  ETIQUETA_A_MM, ETIQUETA_L_MM, ROLO_PADRAO, errosDoRolo, linhasDoRolo, posicoesDasColunas, resumoPorProduto, type Rolo,
} from "@/lib/etiquetas/produto-full";
import { gravarChaveApp, lerChaveApp } from "@/lib/storage";

/**
 * ETIQUETAS DE PRODUTO DO FULL (pedido do dono, 29/11/2026): joga o arquivo ZPL
 * do ML aqui, sai o PDF no tamanho do rolo térmico (40×25 mm, 2 colunas), pronto
 * pra imprimir. Cada página do PDF é uma linha do rolo. Tudo no navegador.
 */
const CHAVE_ROLO = "etiquetas-produto:rolo";
const TAMANHO = { larguraMm: ETIQUETA_L_MM, alturaMm: ETIQUETA_A_MM };

function lerRoloSalvo(): Rolo {
  try {
    const r = JSON.parse(lerChaveApp(CHAVE_ROLO) || "null") as Partial<Rolo> | null;
    if (r && typeof r.larguraMm === "number") return { ...ROLO_PADRAO, ...r };
  } catch { /* usa o padrão */ }
  return ROLO_PADRAO;
}

const carimbo = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

function baixar(bytes: Uint8Array, nome: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function imprimir(bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;width:0;height:0;border:0;";
  f.src = url;
  f.onload = () => { try { f.contentWindow?.focus(); f.contentWindow?.print(); } catch { window.open(url, "_blank"); } };
  document.body.appendChild(f);
  setTimeout(() => { f.remove(); URL.revokeObjectURL(url); }, 10 * 60_000);
}

export default function EtiquetasProdutoFull({ inicial, aoAbrirNaDeEnvio }: {
  /** Arquivo aberto por engano na aba Agências: já entra carregado. */
  inicial?: TextoZpl[];
  aoAbrirNaDeEnvio: (textos: TextoZpl[]) => void;
}) {
  const [{ etiquetas, arquivos, avisos, barrados }, setLeitura] = useState(() => lerParaAbaProduto({ textos: inicial ?? [], ignorados: [] }));
  const avisar = (aviso: string) => setLeitura((l) => ({ ...l, avisos: [aviso], barrados: [] }));
  const [lendo, setLendo] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [rolo, setRolo] = useState<Rolo>(() => (typeof window === "undefined" ? ROLO_PADRAO : lerRoloSalvo()));
  /** Produtos fora da impressão (pelo SKU+código). */
  const [fora, setFora] = useState<Set<string>>(new Set());
  const [pngs, setPngs] = useState<Record<string, string>>({});
  const [erroRender, setErroRender] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<null | "pdf" | "imprimir" | "teste">(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const mudarRolo = (patch: Partial<Rolo>) => setRolo((r) => {
    const n = { ...r, ...patch };
    gravarChaveApp(CHAVE_ROLO, JSON.stringify(n));
    return n;
  });

  const carregar = useCallback((lidos: LeituraDeArquivos) => {
    setLeitura(lerParaAbaProduto(lidos));
    setFora(new Set());
    setErroRender(null);
  }, []);

  const abrir = useCallback(async (files: FileList | File[] | null) => {
    if (!files || !files.length) return;
    setLendo(true);
    try {
      carregar(await lerArquivos([...files]));
    } catch (e) {
      avisar(`Não consegui ler o arquivo: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLendo(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }, [carregar]);

  const colar = async () => {
    try {
      const texto = await navigator.clipboard.readText();
      carregar(lerBytes("texto colado", new TextEncoder().encode(texto)));
    } catch {
      avisar("Não consegui ler a área de transferência — abra o arquivo.");
    }
  };

  // Desenha cada etiqueta DIFERENTE uma vez só (148 etiquetas = 3 desenhos).
  const unicas = useMemo(() => [...new Set(etiquetas.map((e) => e.zpl))], [etiquetas]);
  useEffect(() => {
    let vivo = true;
    (async () => {
      for (const z of unicas) {
        if (!vivo) return;
        try {
          const png = await renderizarEtiqueta(z, TAMANHO);
          if (vivo) setPngs((p) => (p[z] ? p : { ...p, [z]: png }));
        } catch (e) {
          if (vivo) setErroRender(e instanceof Error ? e.message : String(e));
        }
      }
    })();
    return () => { vivo = false; };
  }, [unicas]);

  const resumo = useMemo(() => resumoPorProduto(etiquetas), [etiquetas]);
  const chaveDe = (e: { codigo: string; sku: string }) => `${e.codigo}|${e.sku}`;
  const imprimiveis = useMemo(() => etiquetas.filter((e) => !fora.has(chaveDe(e))), [etiquetas, fora]);
  const linhas = useMemo(() => linhasDoRolo(imprimiveis, rolo.colunas), [imprimiveis, rolo.colunas]);
  const erros = errosDoRolo(rolo);
  const prontas = unicas.length > 0 && unicas.every((z) => pngs[z]);
  const pagina = { larguraMm: rolo.larguraMm, alturaMm: ETIQUETA_A_MM, colunasMm: posicoesDasColunas(rolo), etiquetaL: ETIQUETA_L_MM, etiquetaA: ETIQUETA_A_MM };

  async function gerar(modo: "pdf" | "imprimir") {
    setOcupado(modo);
    try {
      const bytesPor = new Map<string, Uint8Array>();
      for (const z of unicas) bytesPor.set(z, base64ParaBytes(pngs[z]));
      const bytes = await pdfDoRoloDeProdutos(linhas.map((l) => l.map((e) => bytesPor.get(e.zpl)!)), pagina);
      if (modo === "pdf") baixar(bytes, `etiquetas-produto-full-${carimbo()}.pdf`);
      else imprimir(bytes);
    } catch (e) {
      alert(`Não consegui gerar o PDF: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setOcupado(null);
    }
  }

  async function teste() {
    setOcupado("teste");
    try { baixar(await pdfDeTesteDoRolo(pagina), `teste-alinhamento-rolo-${carimbo()}.pdf`); }
    finally { setOcupado(null); }
  }

  const campoRolo = (rotulo: string, chave: "larguraMm" | "vaoMm" | "margemEsqMm", passo = 0.5) => (
    <label style={{ fontSize: ".8rem", display: "grid", gap: 4 }}>
      {rotulo}
      <input type="number" step={passo} min={0} value={rolo[chave]} onChange={(e) => mudarRolo({ [chave]: Number(e.target.value) } as Partial<Rolo>)}
        style={{ width: 110, background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 8, padding: "7px 10px", color: "var(--text)" }} />
    </label>
  );

  // Prévia: a primeira linha do rolo de cada produto, na proporção real.
  const ESCALA = 5; // px por mm
  const previas = resumo.map((r) => ({ r, zpl: etiquetas.find((e) => chaveDe(e) === chaveDe(r))!.zpl }));

  const praOutraAba = textosPraOutraAba(barrados);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {barrados.length > 0 && (
        <AvisoDeArquivoErrado texto={AVISO_NA_ABA_PRODUTO[barrados[0].tipo]} barrados={barrados}>
          <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()}>Abrir outro arquivo</button>
          {praOutraAba.length > 0 && (
            <button type="button" className="btn btn-ghost" onClick={() => aoAbrirNaDeEnvio(praOutraAba)}>É este mesmo: abrir na aba Agências / envio</button>
          )}
        </AvisoDeArquivoErrado>
      )}
      <input ref={inputRef} type="file" multiple hidden accept=".zip,.txt,.zpl,application/zip,text/plain" onChange={(e) => void abrir(e.target.files)} />

      <div
        role="button" tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") inputRef.current?.click(); }}
        onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => { e.preventDefault(); setArrastando(false); void abrir(e.dataTransfer.files); }}
        className="panel" style={{ textAlign: "center", cursor: "pointer", padding: etiquetas.length ? 16 : 36, borderStyle: "dashed", borderColor: arrastando ? "var(--accent)" : undefined }}
      >
        <b>{lendo ? "Lendo…" : etiquetas.length ? "Abrir outro arquivo" : "Solte aqui o arquivo das etiquetas de PRODUTO do Full"}</b>
        <div style={{ fontSize: ".8rem", color: "var(--muted)", marginTop: 4 }}>ou clique pra escolher · o nome tem <b>{NOME_DO_CERTO}</b> (.txt, .zpl ou .zip)</div>
      </div>
      <button type="button" className="btn btn-ghost btn-xs" style={{ alignSelf: "flex-start" }} onClick={() => void colar()}>Colar o ZPL copiado</button>

      {avisos.map((a) => <div key={a} className="note note-warn">{a}</div>)}
      {erroRender && <div className="note note-danger">O motor não desenhou a etiqueta: {erroRender}</div>}

      {etiquetas.length > 0 && (
        <>
          <section className="panel">
            <div className="panel-head">
              <span className="panel-title">Produtos neste arquivo</span>
              <span className="panel-sub">{arquivos.join(", ")} · {etiquetas.length} etiqueta(s)</span>
            </div>
            <div style={{ display: "grid", gap: 10 }}>
              {previas.map(({ r, zpl }) => {
                const k = chaveDe(r);
                const excluido = fora.has(k);
                return (
                  <div key={k} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", opacity: excluido ? 0.45 : 1 }}>
                    <div style={{ width: ETIQUETA_L_MM * ESCALA, height: ETIQUETA_A_MM * ESCALA, background: "#fff", borderRadius: 4, flexShrink: 0 }}>
                      {pngs[zpl]
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={`data:image/png;base64,${pngs[zpl]}`} alt={`Etiqueta ${r.sku}`} style={{ width: "100%", height: "100%" }} />
                        : <span style={{ color: "#888", fontSize: ".75rem" }}>desenhando…</span>}
                    </div>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <div style={{ fontWeight: 700, fontSize: ".9rem" }}>{r.quantidade} etiquetas · {r.sku || "sem SKU"}</div>
                      <div style={{ fontSize: ".78rem", color: "var(--muted)" }}>{r.nome} · {r.codigo}</div>
                    </div>
                    <button type="button" className={excluido ? "btn btn-primary btn-xs" : "btn btn-ghost btn-xs"}
                      onClick={() => setFora((a) => { const n = new Set(a); if (n.has(k)) n.delete(k); else n.add(k); return n; })}>
                      {excluido ? "Fora da impressão · voltar" : "Não imprimir este"}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <span className="panel-title">Rolo e impressora</span>
              <span className="panel-sub">etiqueta {ETIQUETA_L_MM}×{ETIQUETA_A_MM} mm</span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "end" }}>
              <label style={{ fontSize: ".8rem", display: "grid", gap: 4 }}>
                Colunas
                <select value={rolo.colunas} onChange={(e) => mudarRolo({ colunas: Number(e.target.value) as 1 | 2 })}
                  style={{ background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 8, padding: "7px 10px", color: "var(--text)" }}>
                  <option value={2}>2 por linha</option>
                  <option value={1}>1 por linha</option>
                </select>
              </label>
              {campoRolo("Largura do rolo (mm)", "larguraMm")}
              {rolo.colunas === 2 && campoRolo("Vão entre colunas (mm)", "vaoMm")}
              {campoRolo("Margem esquerda (mm)", "margemEsqMm")}
              <button type="button" className="btn btn-ghost btn-sm" disabled={!!ocupado || erros.length > 0} onClick={() => void teste()}>
                {ocupado === "teste" ? "Gerando…" : "Baixar 1 linha de teste"}
              </button>
            </div>
            {erros.map((e) => <div key={e} className="note note-danger" style={{ marginTop: 10 }}>{e}</div>)}
            <div className="note" style={{ marginTop: 10, fontSize: ".82rem" }}>
              No diálogo de impressão: <b>papel {String(rolo.larguraMm).replace(".", ",")} × {ETIQUETA_A_MM} mm</b>, <b>escala 100%</b> (tamanho real, nunca &quot;ajustar à página&quot;), sem margens.
              Imprima a <b>linha de teste</b> primeiro: o contorno de cada caixa tem de ficar dentro de uma etiqueta.
            </div>
          </section>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <button type="button" className="btn btn-primary" disabled={!prontas || !linhas.length || erros.length > 0 || !!ocupado} onClick={() => void gerar("imprimir")}>
              {ocupado === "imprimir" ? "Preparando…" : "Imprimir etiquetas"}
            </button>
            <button type="button" className="btn btn-ghost" disabled={!prontas || !linhas.length || erros.length > 0 || !!ocupado} onClick={() => void gerar("pdf")}>
              {ocupado === "pdf" ? "Gerando…" : "Baixar PDF"}
            </button>
            <span style={{ fontSize: ".82rem", color: "var(--muted)" }}>
              {prontas ? `${imprimiveis.length} etiqueta(s) em ${linhas.length} linha(s) do rolo` : "Desenhando…"}
              {imprimiveis.length % rolo.colunas ? " · a última linha sai com uma etiqueta" : ""}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
