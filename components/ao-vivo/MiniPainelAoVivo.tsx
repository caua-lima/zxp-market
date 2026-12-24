"use client";

import { useEffect, useState } from "react";
import { fmtBRL } from "@/lib/domain/calc";
import { haQuantoTempo, relogioBR, ritmoVsOntem } from "@/lib/domain/ao-vivo";
import {
  estadoDoMini, metaDoMini, OCULTO, partesDoRitmo, partesDoValor, tamanhoDoMini,
  type EstadoDaConexaoMini, type TamanhoDoMini,
} from "@/lib/domain/ao-vivo-mini";
import type { DadosAoVivo } from "@/components/PainelAoVivo";
import ArteOrbital from "@/components/ArteOrbital";
import DegrausDoDia, { useDegrauSubiu } from "@/components/DegrausDoDia";
import { SimboloDaMarca } from "@/components/Marca";
import s from "./MiniPainelAoVivo.module.css";

/**
 * O Ao vivo em miniatura, desenhado DENTRO da janela destacada (Picture-in-
 * Picture). Só o dia de hoje: valor, ritmo contra ontem, pedidos, meta. Nada de
 * menu, Dashboard, lucro, Ads, estoque ou cliente.
 *
 * Não busca nada: recebe o mesmo `dados` da barra (o mesmo número da barra e do
 * painel). Os timers, o tamanho e o tema vêm da PRÓPRIA janela (`janela`) — a
 * aba do ZXP pode estar escondida, com os timers estrangulados.
 */

export type PropsMiniPainel = {
  dados: DadosAoVivo;
  janela: Window;
  conexao: EstadoDaConexaoMini;
  /** Sobe a cada venda nova (o mesmo contador do pulso da barra). */
  pulso: number;
  /** O que o leitor de tela anuncia na venda nova (com valores; o modo privado troca aqui). */
  anuncio: string;
  oculto: boolean;
  onAlternarOculto: () => void;
  onVoltar: () => void;
};

/** O relógio da janela: anda nos timers dela, só pra textos ("há 3 min", "Desatualizado"). */
function useAgora(janela: Window, passoMs: number): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = janela.setInterval(() => setAgora(Date.now()), passoMs);
    return () => { try { janela.clearInterval(t); } catch { /* janela já fechada */ } };
  }, [janela, passoMs]);
  return agora;
}

/** O tamanho REAL da janela (o navegador decide; o zoom também conta). */
function useTamanho(janela: Window): TamanhoDoMini {
  const medir = () => tamanhoDoMini(janela.innerWidth, janela.innerHeight);
  const [t, setT] = useState<TamanhoDoMini>(medir);
  useEffect(() => {
    const aoMudar = () => setT(tamanhoDoMini(janela.innerWidth, janela.innerHeight));
    janela.addEventListener("resize", aoMudar);
    aoMudar();
    return () => { try { janela.removeEventListener("resize", aoMudar); } catch { /* fechada */ } };
  }, [janela]);
  return t;
}

const OlhoIcone = ({ fechado }: { fechado: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {fechado ? (
      <>
        <path d="M3 3l18 18" />
        <path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c5.5 0 9 5.5 9.5 7-.3.8-1.2 2.4-2.7 3.9M6.6 6.6C4.4 8 3 10.4 2.5 12c.7 2 4.2 7 9.5 7 1.7 0 3.2-.5 4.5-1.2" />
        <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
      </>
    ) : (
      <>
        <path d="M2.5 12C3.2 10 6.7 5 12 5s8.8 5 9.5 7c-.7 2-4.2 7-9.5 7s-8.8-5-9.5-7z" />
        <circle cx="12" cy="12" r="3" />
      </>
    )}
  </svg>
);

const VoltarIcone = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M7 17L17 7M9 7h8v8" />
  </svg>
);


export default function MiniPainelAoVivo({ dados, janela, conexao, pulso, anuncio, oculto, onAlternarOculto, onVoltar }: PropsMiniPainel) {
  const agora = useAgora(janela, 15_000);
  const tamanho = useTamanho(janela);
  // O pulso só pra venda que chega com a janela aberta — abrir não pulsa.
  const [pulsoAoAbrir] = useState(pulso);

  const estado = estadoDoMini({ dia: dados.dia, fonte: dados.fonte, atualizadoEm: dados.atualizadoEm, agora, conexao });
  const { hoje, ontemAteAgora } = dados;
  const ritmo = ritmoVsOntem(hoje.vendas, ontemAteAgora.vendas, relogioBR(dados.atualizadoEm));
  const partesRitmo = ritmo ? partesDoRitmo(ritmo.texto) : null;
  const meta = metaDoMini(dados.metaDoDia, hoje.vendas);
  const vendaNova = pulso > pulsoAoAbrir;
  const pulsar = !oculto && estado.mostrarValores && vendaNova;
  // Só anuncia venda que chegou com a janela aberta (abrir não repete o último anúncio).
  const fala = !vendaNova || !anuncio ? "" : oculto
    ? `Nova venda${dados.ultimaVenda ? ` às ${relogioBR(dados.ultimaVenda.em)}` : ""}.`
    : anuncio;

  const valor = partesDoValor(oculto ? OCULTO.valor : fmtBRL(hoje.vendas));
  const valorAcessivel = !estado.mostrarValores ? "Virando o dia, atualizando" : oculto ? OCULTO.acessivel : `Vendas de hoje: ${fmtBRL(hoje.vendas)}`;
  const pedidos = oculto ? OCULTO.contagem : String(hoje.pedidos);
  const unidades = oculto ? OCULTO.contagem : String(hoje.unidades);
  const ultima = dados.ultimaVenda ? haQuantoTempo(dados.ultimaVenda.em, agora) : null;
  // Subiu de degrau com a janela aberta: por alguns segundos a legenda comemora.
  const subiu = useDegrauSubiu(dados.metaDoDia?.batidos, `mini|${dados.dia}`);
  const degrausDaMeta = dados.metaDoDia?.degraus ?? [];
  const rotuloMeta = meta?.tipo === "progresso"
    ? (oculto ? "Meta de hoje · R$ •••" : subiu != null ? `Meta ${subiu} de hoje batida ✓` : meta.rotulo)
    : "";

  return (
    <div className={s.mini} data-tamanho={tamanho} data-oculto={oculto ? "true" : undefined}>
      {/* A curva do VX atrás de tudo: um reflexo curto a cada venda nova (pulso). */}
      <ArteOrbital variante="mini" pulso={vendaNova ? pulso : 0} className={s.cenario} />

      <header className={s.topo}>
        <span className={s.marca} aria-hidden><SimboloDaMarca largura={tamanho === "amplo" ? 34 : 30} /></span>
        <span className={s.estado} data-tom={estado.tom}>
          <span className={s.ponto} aria-hidden />
          <span className={s.rotulo}>{estado.rotulo}</span>
          {estado.detalhe && <span className={s.detalhe}>{estado.detalhe}</span>}
        </span>
        <span className={s.acoes}>
          <button
            type="button"
            className={s.icone}
            onClick={onAlternarOculto}
            aria-pressed={oculto}
            aria-label={oculto ? "Mostrar valores" : "Ocultar valores"}
            title={oculto ? "Mostrar valores" : "Ocultar valores"}
          >
            <OlhoIcone fechado={oculto} />
          </button>
          <button type="button" className={s.icone} onClick={onVoltar} aria-label="Voltar ao painel" title="Voltar ao painel">
            <VoltarIcone />
          </button>
        </span>
      </header>

      <main className={s.corpo}>
        <p className={s.titulo}>Vendas de hoje</p>
        <p className={s.valor}>
          {/* A `key` troca a cada venda nova e reinicia a animação. */}
          <span key={pulso} className={s.valorTexto} data-pulso={pulsar ? "true" : undefined} aria-hidden>
            {estado.mostrarValores
              ? <>{valor.moeda && <span className={s.moeda}>{valor.moeda}</span>}<span className={s.numero}>{valor.numero}</span></>
              : <span className={s.numero}>Virando o dia…</span>}
          </span>
          <span className={s.srOnly}>{valorAcessivel}</span>
        </p>

        {estado.mostrarValores && partesRitmo && ritmo && (
          <p className={s.ritmo}>
            {oculto
              ? <span className={s.ritmoResto}>Ritmo oculto</span>
              : <><strong className={s.ritmoDestaque} data-tom={ritmo.tom}>{partesRitmo.destaque}</strong> <span className={s.ritmoResto}>{partesRitmo.resto}</span></>}
          </p>
        )}

        {estado.mostrarValores && (
          <p className={s.contagem}>
            <span><b>{pedidos}</b> {hoje.pedidos === 1 && !oculto ? "pedido" : "pedidos"}</span>
            <span className={s.divisor} aria-hidden />
            <span><b>{unidades}</b> {hoje.unidades === 1 && !oculto ? "unidade" : "unidades"}</span>
          </p>
        )}

        {estado.mostrarValores && meta?.tipo === "progresso" && (
          <div className={s.meta} data-batida={meta.batida && !oculto ? "true" : undefined}>
            <div className={s.metaLinha} aria-hidden>
              {!oculto && degrausDaMeta.length > 1 && (
                <DegrausDoDia variante="pontos" degraus={degrausDaMeta} batidos={dados.metaDoDia?.batidos ?? 0} subiu={subiu} className={s.metaPontos} />
              )}
              <span className={s.metaRotulo} data-subiu={subiu != null && !oculto ? "true" : undefined}>{rotuloMeta}</span>
              <span className={s.pct}>{oculto ? OCULTO.pct : meta.texto}</span>
            </div>
            <div
              className={s.trilho}
              role="progressbar"
              aria-label="Meta de hoje"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={oculto ? undefined : Math.round(meta.preenchimento)}
              aria-valuetext={oculto ? "Meta oculta" : meta.acessivel}
            >
              {!oculto && <span className={s.preenchido} style={{ width: `${meta.preenchimento}%` }} />}
            </div>
          </div>
        )}
        {estado.mostrarValores && meta?.tipo === "conquista" && (
          <p className={s.conquista}>{oculto ? "Meta oculta" : meta.texto}</p>
        )}

        {tamanho === "amplo" && estado.mostrarValores && (
          <p className={s.rodape}>
            Atualizado às {relogioBR(dados.atualizadoEm)}
            {ultima && !oculto && <> · última venda {ultima}</>}
          </p>
        )}
      </main>

      {/* Um só anúncio por venda: com a janela aberta ele mora aqui, não na barra. */}
      <span className={s.srOnly} role="status" aria-live="polite">{fala}</span>
    </div>
  );
}
