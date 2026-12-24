"use client";

import { useEffect, useState } from "react";
import type { DegrauDoDia } from "@/lib/domain/meta-diaria";
import s from "./DegrausDoDia.module.css";

/**
 * Os degraus da meta de hoje (Meta 1 · 2 · 3) — o que já foi batido fica com o
 * ✓ o dia inteiro, o da vez fica aceso e os próximos esperam.
 *
 * `chips` mostra o alvo de cada degrau (Dashboard e painel ao vivo); `pontos` é
 * a versão de relance, pro mini painel.
 */
export default function DegrausDoDia({
  degraus, batidos, subiu = null, variante = "chips", className,
}: {
  degraus: readonly DegrauDoDia[];
  batidos: number;
  /** O degrau que acabou de ser batido (ver useDegrauSubiu): ganha a passada de luz. */
  subiu?: number | null;
  variante?: "chips" | "pontos";
  className?: string;
}) {
  if (degraus.length < 2) return null;
  const estadoDe = (i: number) => (i < batidos ? "batido" : i === batidos ? "atual" : "proximo");

  if (variante === "pontos") {
    return (
      <span className={`${s.pontos} ${className ?? ""}`} aria-hidden>
        {degraus.map((d, i) => (
          <span key={d.num} className={s.ponto} data-estado={estadoDe(i)} data-subiu={subiu === i + 1 ? "true" : undefined} />
        ))}
      </span>
    );
  }

  return (
    <ol className={`${s.escada} ${className ?? ""}`} aria-label="Metas de hoje">
      {degraus.map((d, i) => {
        const estado = estadoDe(i);
        return (
          <li key={d.num} className={s.degrau} data-estado={estado} data-subiu={subiu === i + 1 ? "true" : undefined}>
            <span className={s.marca} aria-hidden>
              {estado === "batido" ? <Visto /> : d.num}
            </span>
            <span className={s.texto}>
              <span className={s.nome}>Meta {d.num}</span>
              <span className={s.valor}>{d.alvo > 0 ? reais(d.alvo) : "já no mês"}</span>
            </span>
            <span className="sr-only">
              {estado === "batido" ? ", batida" : estado === "atual" ? ", valendo agora" : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * A frase da comemoração quando o dia sobe de degrau. Só na tela: nenhum push
 * novo sai por causa disto.
 */
export function AvisoDeDegrau({ subiu, total, className }: { subiu: number | null; total: number; className?: string }) {
  return (
    // A região de aviso existe sempre (vazia não ocupa espaço): o leitor de tela
    // só anuncia mudança em região que já estava na página.
    <p className={`${s.aviso} ${className ?? ""}`} role="status">
      {subiu != null && (
        <span key={subiu} className={s.avisoTexto}>
          {subiu >= total
            ? <><b>Meta {subiu} de hoje batida ✓</b> Todas as metas do dia batidas.</>
            : <><b>Meta {subiu} de hoje batida ✓</b> Agora vale a Meta {subiu + 1}.</>}
        </span>
      )}
    </p>
  );
}

/**
 * O maior número de degraus já visto, por tela e dia, enquanto o app está
 * aberto. Fica fora do componente porque o card some e volta (o Dashboard troca
 * tudo por "Carregando dados…" ao atualizar): com a memória dentro dele, a
 * subida que chegasse junto com a recarga nunca seria comemorada.
 */
const maiorVisto = new Map<string, number>();

/**
 * Qual degrau acabou de ser batido, por alguns segundos — `null` no resto do
 * tempo. Só comemora subida vista com o app aberto: abrir o app com a Meta 1
 * já batida não comemora. E só comemora o que passa do maior já visto: uma
 * venda cancelada que desce um degrau e outra que sobe de volta não repetem a
 * festa. `chave` separa a tela e o dia; `batidos` undefined = ainda carregando
 * (não conta como visto).
 */
export function useDegrauSubiu(batidos: number | null | undefined, chave: string, duracaoMs = 6000): number | null {
  const [subiu, setSubiu] = useState<{ n: number; chave: string } | null>(null);
  const [lido, setLido] = useState<{ chave: string; batidos: number } | null>(null);

  // Compara na renderização (ler a memória é puro); gravar fica pro efeito.
  if (batidos != null && (lido == null || lido.chave !== chave || lido.batidos !== batidos)) {
    setLido({ chave, batidos });
    const antes = maiorVisto.get(chave);
    if (antes != null && batidos > antes) setSubiu({ n: batidos, chave });
  }

  useEffect(() => {
    if (batidos == null) return;
    const antes = maiorVisto.get(chave);
    if (antes == null || batidos > antes) maiorVisto.set(chave, batidos);
  }, [batidos, chave]);

  useEffect(() => {
    if (subiu == null) return;
    const t = setTimeout(() => setSubiu(null), duracaoMs);
    return () => clearTimeout(t);
  }, [subiu, duracaoMs]);

  return subiu != null && subiu.chave === chave ? subiu.n : null;
}

const reais = (v: number) => `R$ ${Math.round(v).toLocaleString("pt-BR")}`;

function Visto() {
  return (
    <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}
