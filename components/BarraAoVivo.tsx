"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { authedFetch } from "@/lib/api/authed-fetch";
import { onForegroundPush } from "@/lib/firebase/push";
import { watchSinalAoVivo } from "@/lib/firebase/data";
import { lerConfigDeDados } from "@/lib/firebase/caminhos";
import { fmtBRL } from "@/lib/domain/calc";
import { relogioBR, ritmoVsOntem, type MetaDoDia } from "@/lib/domain/ao-vivo";
import { comVendasNovas, type VendaNova } from "@/lib/domain/ao-vivo-tempo-real";
import type { DonoAoVivo, EstadoDaRede, HostDeTimer, JanelaDestacada, VisibilidadeAoVivo } from "@/lib/ao-vivo/dono-ao-vivo";
import { criarBuscaAoVivo, EVENTO_PDV_MUDOU as PDV_MUDOU, ligarAoVivo } from "@/lib/ao-vivo/ligar-ao-vivo";
import { gravarChaveApp, lerChaveApp } from "@/lib/storage";
import { useAccess } from "@/components/tabs/AccessGuard";
import PainelAoVivo, { type DadosAoVivo } from "@/components/PainelAoVivo";
import MiniPainelAoVivo from "@/components/ao-vivo/MiniPainelAoVivo";
import { useJanelaDestacada } from "@/components/ao-vivo/useJanelaDestacada";
import { AvisoDoDestaque, BotaoDestacar, SeloDestacado } from "@/components/ao-vivo/Destaque";
import s from "./BarraAoVivo.module.css";

/**
 * A barra "Ao vivo": uma linha, logo abaixo do topo, em todas as telas — o dia
 * de hoje de relance. Tocar nela abre o painel completo (PainelAoVivo), o do
 * Mercado Livre: valor do dia, métricas, tendência por hora e produtos.
 *
 * ─── TEMPO REAL ─────────────────────────────────────────────────────────
 *
 * A venda aparece NA HORA: o webhook do ML grava o pedido e publica um sinal
 * (`ao_vivo/sinal`) que esta barra escuta. A venda entra no número no mesmo
 * instante (somada ao que a rota já tinha — ver comVendasNovas) e a rota é
 * relida logo em seguida já com aquele pedido, trocando o número "otimista"
 * pelo oficial. O aviso de venda (push com o app aberto) faz o mesmo, pra quem
 * ainda não tem o sinal. Sem nenhum dos dois, a barra continua relendo sozinha
 * (a cada minuto, a cada 30 s com o painel aberto).
 *
 * Some enquanto não há dado: uma faixa com "R$ 0,00" por falha de rede seria
 * pior que faixa nenhuma.
 *
 * ─── QUEM BUSCA ─────────────────────────────────────────────────────────
 *
 * Só esta barra, e por um "dono" único (lib/ao-vivo/dono-ao-vivo.ts): uma
 * busca no ar por vez, um timer só, os eventos agrupados. A janela destacada
 * (o Ao vivo em janela flutuante, como o miniplayer do Spotify) não busca
 * nada — é desenhada daqui, por portal, com o mesmo número.
 */

const CHAVE_RECOLHIDA = "ao-vivo-recolhida";
/** O app abre direto no painel ao vivo com ?tipo=ao_vivo (é pra onde o toque no widget do iPhone leva). */
export const EVENTO_ABRIR_AO_VIVO = "zxp:abrir-ao-vivo";
/** O PDV avisa que registrou ou cancelou uma venda presencial: a barra relê na hora. */
export const EVENTO_PDV_MUDOU = PDV_MUDOU;

/** A empresa deste navegador, pra chave da sessão do Ao vivo. */
function empresaAtual(): string {
  try {
    const c = lerConfigDeDados();
    return c.modo === "raiz" ? "raiz" : c.tenantId;
  } catch {
    return "?";
  }
}

/** Timers de cada janela, um objeto estável por janela (o dono compara por identidade). */
const hosts = new WeakMap<Window, HostDeTimer>();
function hostDe(w: Window): HostDeTimer {
  let h = hosts.get(w);
  if (!h) {
    h = { setTimeout: (fn, ms) => w.setTimeout(fn, ms), clearTimeout: (id) => w.clearTimeout(id as number) };
    hosts.set(w, h);
  }
  return h;
}

/**
 * `fixo`: em vez da barra, o painel aberto o tempo todo — é a tela inteira
 * do acesso Partner ("só o dashboard do dia"). Mesmos números, mesmo tempo real.
 *
 * Trocou quem está logado, a empresa, o papel ou o "Ver como": tudo recomeça
 * do zero (dados, assinaturas, janela destacada) — nada da sessão anterior fica.
 */
export default function BarraAoVivo(props: { fixo?: boolean; extras?: React.ReactNode } = {}) {
  const { email, papel, emailVisto } = useAccess();
  const chave = `${email}|${papel}|${emailVisto}|${empresaAtual()}`;
  return <BarraAoVivoDaSessao key={chave} {...props} />;
}

function BarraAoVivoDaSessao({ fixo = false, extras }: { fixo?: boolean; extras?: React.ReactNode }) {
  const [dadosServidor, setDadosServidor] = useState<DadosAoVivo | null>(null);
  /** Vendas que chegaram pelo sinal/push e que a rota ainda não confirmou. */
  const [pendentes, setPendentes] = useState<VendaNova[]>([]);
  const [conexao, setConexao] = useState<EstadoDaRede>("ok");
  const [aberto, setAberto] = useState(false);
  const [recolhida, setRecolhida] = useState(() => lerChaveApp(CHAVE_RECOLHIDA) === "1");
  /** Sobe a cada venda nova: reinicia a animação e alimenta o aviso do leitor de tela. */
  const [venda, setVenda] = useState<{ n: number; texto: string }>({ n: 0, texto: "" });
  const pedidosAntes = useRef<{ dia: string; pedidos: number } | null>(null);
  const abrirQuandoChegar = useRef(false);
  /** O olho da janela destacada: só enquanto ela está aberta, volta a mostrar na próxima. */
  const [oculto, setOculto] = useState(false);
  const [origemVisivel, setOrigemVisivel] = useState(true);

  // A janela abriu: só AGORA o painel (se foi de lá que veio o clique) fecha.
  const aoPronta = useCallback(() => { setOculto(false); setAberto(false); }, []);
  const destaque = useJanelaDestacada({ aoPronta });
  const { aberta: janela, fechar: fecharJanela } = destaque;

  const dono = useRef<DonoAoVivo | null>(null);
  const vis = useRef<VisibilidadeAoVivo>({ origem: true, janela: "fechada", painelAberto: false });
  const janelaRef = useRef<Window | null>(null);

  // O número na tela: o oficial + o que chegou depois dele.
  const dados = useMemo(
    () => (dadosServidor ? comVendasNovas(dadosServidor, pendentes) : null),
    [dadosServidor, pendentes],
  );

  // UMA assinatura por aba: não remonta quando a janela abre, fecha ou muda de tamanho.
  useEffect(() => {
    const { dono: d, desligar } = ligarAoVivo<DadosAoVivo>({
      fontes: { watchSinal: watchSinalAoVivo, onPush: onForegroundPush, alvo: window },
      buscar: criarBuscaAoVivo<DadosAoVivo>((url, init) => authedFetch(url, init)),
      agora: () => Date.now(),
      online: () => navigator.onLine !== false,
      // Com só a janela destacada na tela, os timers são os dela (a aba escondida é estrangulada).
      host: () => {
        const w = janelaRef.current;
        return !vis.current.origem && vis.current.janela === "visivel" && w && !w.closed ? hostDe(w) : hostDe(window);
      },
      aoDados: setDadosServidor,
      aoPendentes: setPendentes,
      aoRede: setConexao,
      // Sessão que não vale mais: nada do que foi mostrado fica na tela.
      aoRevogado: () => {
        setDadosServidor(null);
        fecharJanela();
      },
    });
    dono.current = d;
    d.definirVisibilidade(vis.current);
    d.iniciar();
    return () => {
      desligar();
      dono.current = null;
    };
  }, [fecharJanela]);

  // A aba do ZXP na tela ou não.
  useEffect(() => {
    const ler = () => setOrigemVisivel(document.visibilityState === "visible");
    ler();
    document.addEventListener("visibilitychange", ler);
    return () => document.removeEventListener("visibilitychange", ler);
  }, []);

  // O que está na tela (aba, janela, painel) → a política de releitura. Abrir, fechar ou
  // esconder a janela não busca nada quando o dado está em dia.
  const estadoJanela: JanelaDestacada = janela ? (janela.visivel ? "visivel" : "oculta") : "fechada";
  useEffect(() => {
    janelaRef.current = janela?.janela ?? null;
    vis.current = { origem: origemVisivel, janela: estadoJanela, painelAberto: aberto };
    dono.current?.definirVisibilidade(vis.current);
  }, [origemVisivel, estadoJanela, aberto, janela]);

  // Venda NOVA (pelo sinal, pelo aviso ou pela releitura): pulso no valor e aviso pro leitor de tela.
  // Não na primeira leitura nem na virada do dia.
  useEffect(() => {
    if (!dados) return;
    const antes = pedidosAntes.current;
    if (antes && antes.dia === dados.dia && dados.hoje.pedidos > antes.pedidos && dados.ultimaVenda) {
      const texto = `Nova venda de ${fmtBRL(dados.ultimaVenda.valor)}. Vendas hoje: ${fmtBRL(dados.hoje.vendas)}.`;
      setVenda((v) => ({ n: v.n + 1, texto }));
    }
    pedidosAntes.current = { dia: dados.dia, pedidos: dados.hoje.pedidos };
  }, [dados]);

  // Abrir direto no ao vivo — com o app já aberto (evento) ou recém-aberto (?tipo=ao_vivo, o toque no widget).
  useEffect(() => {
    const abrir = () => setAberto(true);
    window.addEventListener(EVENTO_ABRIR_AO_VIVO, abrir);
    const p = new URLSearchParams(window.location.search);
    if (p.get("tipo") === "ao_vivo" && !p.get("item")) {
      abrirQuandoChegar.current = true;
      p.delete("tipo");
      window.history.replaceState(null, "", window.location.pathname + (p.toString() ? `?${p}` : "") + window.location.hash);
    }
    return () => window.removeEventListener(EVENTO_ABRIR_AO_VIVO, abrir);
  }, []);
  useEffect(() => {
    if (dados && abrirQuandoChegar.current) { abrirQuandoChegar.current = false; setAberto(true); }
  }, [dados]);

  // "Voltar ao painel" (dentro da janela): traz o ZXP pra frente, fecha a janela e mostra o painel.
  // No acesso Partner o painel já é a tela: só volta.
  const voltarDaJanela = () => {
    destaque.voltar();
    if (!fixo) setAberto(true);
  };

  // A janela destacada: o MESMO estado React, desenhado no documento dela.
  const mini = janela && dados
    ? createPortal(
      <MiniPainelAoVivo
        dados={dados}
        janela={janela.janela}
        conexao={conexao}
        pulso={venda.n}
        anuncio={venda.texto}
        oculto={oculto}
        onAlternarOculto={() => setOculto((o) => !o)}
        onVoltar={voltarDaJanela}
      />,
      janela.alvo,
    )
    : null;

  // No painel completo: o botão ao lado de Tela cheia, e os avisos dentro dele (o diálogo deixa o resto inerte).
  const destaqueNoPainel = {
    botao: <BotaoDestacar controle={destaque} className={s.destacarNoPainel} />,
    aviso: (
      <>
        {janela && <div className={s.avisoNoPainel}><SeloDestacado /></div>}
        <AvisoDoDestaque controle={destaque} />
      </>
    ),
  };

  if (fixo) {
    if (!dados) {
      return <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--muted)" }}>Carregando as vendas de hoje…</div>;
    }
    return (
      <>
        <PainelAoVivo dados={dados} onFechar={() => {}} fixo extras={extras} destaque={destaqueNoPainel} />
        {mini}
      </>
    );
  }

  if (!dados) return null;

  const { hoje, ontemAteAgora } = dados;
  const ritmo = ritmoVsOntem(hoje.vendas, ontemAteAgora.vendas, relogioBR(dados.atualizadoEm));
  const doBanco = dados.fonte === "banco";

  const alternarRecolhida = () => {
    setRecolhida((r) => {
      gravarChaveApp(CHAVE_RECOLHIDA, r ? "0" : "1");
      return !r;
    });
  };

  return (
    <>
      <section className={s.barra} aria-label="Vendas de hoje, ao vivo" data-recolhida={recolhida ? "true" : undefined}>
        <button
          type="button"
          className={s.corpo}
          onClick={() => setAberto(true)}
          aria-haspopup="dialog"
          title={doBanco
            ? "Sem resposta do Mercado Livre agora: estes são os pedidos já sincronizados. Abrir o painel"
            : `Atualizado às ${relogioBR(dados.atualizadoEm)}. Abrir o painel ao vivo`}
        >
          <span className={s.selo} data-parado={doBanco ? "true" : undefined}>
            <span className={s.ponto} aria-hidden />
            {doBanco ? "Último sync" : "Ao vivo"}
          </span>
          {/* A `key` troca a cada venda nova e reinicia a animação do valor. */}
          <span className={s.valor} key={venda.n} data-pulso={venda.n > 0 ? "true" : undefined}>{fmtBRL(hoje.vendas)}</span>
          {/* Meta de hoje em %: a pergunta "já bati o dia?" sem abrir o painel. */}
          {/* Em degraus: bater a Meta 1 de hoje passa a contar a Meta 2. */}
          {dados.metaDoDia && !dados.metaDoDia.mesBatido && (
            <span className={s.meta} data-batida={dados.metaDoDia.batida ? "true" : undefined} title={tituloDaMeta(dados.metaDoDia)}>
              {Math.round(dados.metaDoDia.pct)}% da {(dados.metaDoDia.degraus?.length ?? 0) > 1 ? `Meta ${dados.metaDoDia.metaIndex}` : "meta"} do dia
            </span>
          )}
          {!recolhida && ritmo && <span className={s.ritmo} data-tom={ritmo.tom}>{ritmo.texto}</span>}
          {!recolhida && (
            <span className={s.contagem}>
              {hoje.pedidos} {hoje.pedidos === 1 ? "venda" : "vendas"} · {hoje.unidades} un
            </span>
          )}
          {janela
            ? <SeloDestacado className={s.abrir} />
            : <span className={s.abrir} aria-hidden>Ver painel ›</span>}
        </button>

        <BotaoDestacar controle={destaque} className={s.destacar} />

        <button
          type="button"
          className={s.recolher}
          onClick={alternarRecolhida}
          aria-expanded={!recolhida}
          aria-label={recolhida ? "Mostrar os detalhes da barra ao vivo" : "Recolher a barra ao vivo"}
          title={recolhida ? "Mostrar detalhes" : "Recolher"}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d={recolhida ? "M6 9l6 6 6-6" : "M6 15l6-6 6 6"} />
          </svg>
        </button>

        {/* Um anúncio por venda: com a janela destacada aberta, ele mora nela. */}
        <span className="sr-only" role="status" aria-live="polite">{janela ? "" : venda.texto}</span>
      </section>
      {!aberto && <AvisoDoDestaque controle={destaque} />}

      {aberto && <PainelAoVivo dados={dados} onFechar={() => setAberto(false)} destaque={destaqueNoPainel} />}
      {mini}
    </>
  );
}

/** "Meta 2 de hoje: R$ 2.500,00 · Meta 1 batida ✓" — o que a dica da barra diz. */
function tituloDaMeta(m: MetaDoDia): string {
  const degraus = m.degraus ?? [];
  if (degraus.length < 2) return `Meta de hoje: ${fmtBRL(m.alvo)}`;
  const batidas = degraus.slice(0, m.batidos ?? 0).map((d) => `Meta ${d.num} batida ✓`);
  return [`Meta ${m.metaIndex} de hoje: ${fmtBRL(m.alvo)}`, ...batidas].join(" · ");
}
