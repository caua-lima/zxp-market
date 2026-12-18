"use client";

import { useEffect, useState } from "react";
import { fmtBRL } from "@/lib/domain/calc";
import { haQuantoTempo, relogioBR, ritmoVsOntem } from "@/lib/domain/ao-vivo";
import {
  estadoDoMini, metaDoMini, OCULTO, partesDoRitmo, partesDoValor, tamanhoDoMini,
  type EstadoDaConexaoMini, type TamanhoDoMini,
} from "@/lib/domain/ao-vivo-mini";
import type { DadosAoVivo } from "@/components/PainelAoVivo";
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

/**
 * Uma folha de coqueiro: de `de` até `ate`, curvada pra baixo (o peso da folha).
 * Coordenadas no viewBox do cenário (150 × 130).
 */
function folha(de: readonly [number, number], ate: readonly [number, number], largura: number, queda: number): string {
  const [x0, y0] = de, [x1, y1] = ate;
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const dx = x1 - x0, dy = y1 - y0;
  const n = Math.hypot(dx, dy) || 1;
  const nx = -dy / n, ny = dx / n;
  const f = (v: number) => v.toFixed(1);
  const c1 = [mx + nx * largura, my + ny * largura + queda];
  const c2 = [mx - nx * largura * 0.35, my - ny * largura * 0.35 + queda * 1.35];
  return `M${f(x0)} ${f(y0)}Q${f(c1[0])} ${f(c1[1])} ${f(x1)} ${f(y1)}Q${f(c2[0])} ${f(c2[1])} ${f(x0)} ${f(y0)}Z`;
}

type Folha = readonly [readonly [number, number], number, number];
const COPA_GRANDE = [114, 31] as const;
const COPA_PEQUENA = [88, 51] as const;
const FOLHAS_GRANDE: Folha[] = [
  [[152, 15], 9.5, -1], [[157, 37], 9.5, 4], [[150, 61], 8.5, 7], [[127, 69], 7, 6],
  [[77, 27], 9.5, 3], [[81, 51], 8.5, 7], [[97, 8], 7.5, 0], [[128, 4], 7, -1],
];
const FOLHAS_PEQUENA: Folha[] = [
  [[60, 43], 8, 3], [[62, 68], 7, 6], [[77, 80], 6, 5], [[116, 43], 8, 3],
  [[114, 69], 7, 6], [[97, 28], 6.5, 0], [[72, 30], 6.5, 1],
];
const FOLHAS = [
  ...FOLHAS_GRANDE.map(([ate, l, q]) => folha(COPA_GRANDE, ate, l, q)),
  ...FOLHAS_PEQUENA.map(([ate, l, q]) => folha(COPA_PEQUENA, ate, l, q)),
];

/** O detalhe tropical: sol listrado no horizonte, ilha e dois coqueiros. Sempre atrás, nunca disputa com o número. */
function PorDoSol() {
  return (
    <svg className={s.cenario} viewBox="0 0 150 130" preserveAspectRatio="xMaxYMid meet" aria-hidden focusable="false">
      <defs>
        <radialGradient id="mini-brilho" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#FF5A8A" stopOpacity="0.28" />
          <stop offset="1" stopColor="#FF5A8A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="mini-sol" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFA24A" />
          <stop offset="0.5" stopColor="#FF6B5E" />
          <stop offset="1" stopColor="#E2337F" />
        </linearGradient>
        <linearGradient id="mini-ilha" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#170822" stopOpacity="0.6" />
          <stop offset="1" stopColor="#170822" stopOpacity="0" />
        </linearGradient>
        {/* A ilha some pra esquerda: nunca um bloco escuro atrás do número. */}
        <linearGradient id="mini-ilha-borda" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask id="mini-ilha-mascara">
          <rect width="150" height="130" fill="url(#mini-ilha-borda)" />
        </mask>
        <mask id="mini-listras">
          <rect width="150" height="130" fill="#fff" />
          <rect x="40" y="52.5" width="90" height="1.6" fill="#000" />
          <rect x="40" y="58.5" width="90" height="2.4" fill="#000" />
          <rect x="40" y="65" width="90" height="3.2" fill="#000" />
          <rect x="40" y="72" width="90" height="4.2" fill="#000" />
        </mask>
      </defs>
      <circle cx="85" cy="50" r="62" fill="url(#mini-brilho)" />
      <circle cx="85" cy="50" r="44" fill="rgba(255,123,57,0.05)" stroke="rgba(255,140,100,0.22)" strokeWidth="0.8" />
      <circle cx="85" cy="50" r="32" fill="url(#mini-sol)" opacity="0.82" mask="url(#mini-listras)" />
      <g mask="url(#mini-ilha-mascara)">
        <path d="M14 130Q28 92 62 87L150 85V130Z" fill="url(#mini-ilha)" />
        <path d="M30 98Q42 89 62 87L150 85" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="0.8" />
      </g>
      <g fill="#1B0A28" opacity="0.94">
        <path d="M122.5 122Q119 76 112.5 32L116 32Q125 76 129.5 122Z" />
        <path d="M98.5 122Q95 88 86.5 52L89.5 52Q100 88 104.5 122Z" />
        {FOLHAS.map((d) => <path key={d} d={d} />)}
      </g>
    </svg>
  );
}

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
  const rotuloMeta = meta?.tipo === "progresso" ? (oculto ? "Meta de hoje · R$ •••" : meta.rotulo) : "";

  return (
    <div className={s.mini} data-tamanho={tamanho} data-oculto={oculto ? "true" : undefined}>
      <PorDoSol />

      <header className={s.topo}>
        <span className={s.marca} aria-hidden>Z<span className={s.marcaX}>X</span>P</span>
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
              <span className={s.metaRotulo}>{rotuloMeta}</span>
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
