import { fmtBRL } from "./calc";

/**
 * O que a JANELA DESTACADA do Ao vivo mostra — as decisões, sem tela.
 *
 * A janela é pequena (340 × 230 de partida) e fica por cima de outros apps: cada
 * linha tem que caber e dizer a verdade. Nunca "R$ 0,00" por falta de resposta,
 * nunca o dia de ontem como se fosse hoje, nunca um percentual que estoura a
 * barra.
 */

export type TamanhoDoMini = "compacto" | "padrao" | "amplo";

/**
 * Pelo tamanho REAL da janela (o navegador decide o final; o zoom também
 * muda): compacto ≈ 288 × 158, padrão ≈ 340 × 230, amplo ≈ 404 × 284.
 */
export function tamanhoDoMini(largura: number, altura: number): TamanhoDoMini {
  if (largura < 316 || altura < 196) return "compacto";
  if (largura >= 390 && altura >= 270) return "amplo";
  return "padrao";
}

export type EstadoDaConexaoMini = "ok" | "sem-rede" | "falhando";

export type EstadoDoMini = {
  /** O que o selo escreve. */
  rotulo: "Ao vivo" | "Último sync" | "Sem rede" | "Desatualizado" | "Novo dia";
  tom: "vivo" | "parado" | "alerta";
  /** "às 14:32" — quando o dado é de antes. */
  detalhe: string | null;
  /** false = não mostrar os números (é de ontem). */
  mostrarValores: boolean;
};

/** A fonte ML sem confirmação há mais que isto fica "Desatualizado". */
export const VENCIDO_MS = 180_000;

const FUSO_MS = 3 * 3600 * 1000;
const diaBR = (ms: number) => new Date(ms - FUSO_MS).toISOString().slice(0, 10);
const horaBR = (ms: number) => new Date(ms - FUSO_MS).toISOString().slice(11, 16);

export function estadoDoMini(e: {
  dia: string;
  fonte: "ml" | "banco";
  atualizadoEm: number;
  agora: number;
  conexao: EstadoDaConexaoMini;
}): EstadoDoMini {
  const as = `às ${horaBR(e.atualizadoEm)}`;
  // Passou da meia-noite em Brasília e o dado ainda é de ontem: nada de mostrar ontem como hoje.
  if (e.dia !== diaBR(e.agora)) return { rotulo: "Novo dia", tom: "parado", detalhe: "atualizando…", mostrarValores: false };
  if (e.conexao === "sem-rede") return { rotulo: "Sem rede", tom: "alerta", detalhe: as, mostrarValores: true };
  if (e.fonte === "banco") return { rotulo: "Último sync", tom: "parado", detalhe: as, mostrarValores: true };
  if (e.agora - e.atualizadoEm > VENCIDO_MS) return { rotulo: "Desatualizado", tom: "alerta", detalhe: as, mostrarValores: true };
  return { rotulo: "Ao vivo", tom: "vivo", detalhe: null, mostrarValores: true };
}

export type MetaDoMini =
  | { tipo: "progresso"; rotulo: string; texto: string; preenchimento: number; batida: boolean; acessivel: string }
  | { tipo: "conquista"; texto: string; acessivel: string };

/** "R$ 5.000" — o alvo do dia em reais inteiros (a legenda é de relance; o exato vai no leitor de tela). */
export const fmtReaisInteiros = (v: number) => `R$ ${Math.round(v).toLocaleString("pt-BR")}`;

/**
 * A linha da meta. Sem meta, nada (null). Mês já batido: a conquista, sem
 * dividir por zero. Acima de 100%: o texto diz o real (203%), a barra para em 100.
 * Com mais de uma meta no mês, a legenda diz qual degrau vale agora ("Meta 2 de
 * hoje") e o leitor de tela ouve as que já foram batidas.
 */
export function metaDoMini(
  m: { alvo: number; pct: number; batida: boolean; mesBatido: boolean; metaIndex: number; degraus?: readonly { num: number }[]; batidos?: number } | null | undefined,
  vendido: number,
): MetaDoMini | null {
  if (!m) return null;
  if (m.mesBatido || !(m.alvo > 0)) {
    const texto = `Meta ${m.metaIndex} do mês batida ✓`;
    return { tipo: "conquista", texto, acessivel: texto };
  }
  const pct = Number.isFinite(m.pct) ? Math.max(m.pct, 0) : 0;
  const texto = `${Math.round(pct)}%`;
  const degraus = m.degraus ?? [];
  const nome = degraus.length > 1 ? `Meta ${m.metaIndex} de hoje` : "Meta de hoje";
  const batidas = degraus.slice(0, Math.min(m.batidos ?? 0, degraus.length)).filter((d) => d.num !== m.metaIndex).map((d) => d.num);
  const jaBatidas = batidas.length === 0 ? "" : `. ${batidas.length === 1 ? `Meta ${batidas[0]} de hoje já batida` : `Metas ${batidas.join(" e ")} de hoje já batidas`}`;
  return {
    tipo: "progresso",
    rotulo: `${nome} · ${fmtReaisInteiros(m.alvo)}`,
    texto,
    preenchimento: Math.min(pct, 100),
    batida: m.batida,
    acessivel: `${texto} da ${degraus.length > 1 ? nome : "meta de hoje"}: ${fmtBRL(vendido)} de ${fmtBRL(m.alvo)}${m.batida ? ", batida" : ""}${jaBatidas}`,
  };
}

/** "R$ 3.842,50" → o "R$" pequeno e o número grande, como na tela. */
export function partesDoValor(formatado: string): { moeda: string; numero: string } {
  const m = /^(R\$)\s*(.*)$/.exec(formatado.trim());
  return m ? { moeda: m[1], numero: m[2] } : { moeda: "", numero: formatado };
}

/** "↑ 18% vs ontem até 15:42" → o "↑ 18%" em destaque e o resto discreto. */
export function partesDoRitmo(texto: string): { destaque: string; resto: string } {
  const m = /^(.+?)\s((?:vs|a)\s.+)$/.exec(texto);
  return m ? { destaque: m[1], resto: m[2] } : { destaque: texto, resto: "" };
}

/** O que o modo privado põe no lugar de cada número (texto e leitor de tela). */
export const OCULTO = { valor: "R$ •••", pct: "••%", contagem: "•••", acessivel: "Valores ocultos" } as const;
