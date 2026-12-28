"use client";

import type { ReactNode } from "react";
import { fmtBRL } from "@/lib/domain/calc";
import type { FichaDoRobo } from "@/lib/domain/robo/ficha";
import type { FichaDePromocao } from "@/lib/domain/robo/promocoes";
import { pctBR, type GrupoDaDecisao } from "@/lib/domain/robo/regras-ads";
import s from "./robo.module.css";

/** O "R$" não fica sozinho no fim da linha. */
export const junto = (t: string) => t.replace(/R\$ /g, "R$\u00a0");

/** A resposta sobre uma campanha, promoção ou produto: a ordem em destaque, o motivo com os números e a regra que decidiu. `naLista`: o histórico fica a um toque, para caberem mais fichas na tela. */
export function Ficha({ d, acoes, naLista }: { d: FichaDoRobo; acoes?: ReactNode; naLista?: boolean }) {
  const historico = d.historico?.map((x) => <span key={x}>{junto(x)}</span>);
  return (
    <div className={s.ficha} data-grupo={d.grupo}>
      <span className={s.nome}>{d.nome}</span>
      <span className={s.ordem}>{junto(d.titulo)}</span>
      <span className={s.porque}>{junto(d.porque)}</span>
      {d.avisos.map((a) => <span key={a} className={s.aviso}>{junto(a)}</span>)}
      {historico?.length ? naLista ? <details className={s.contas}><summary>O que o histórico mostra</summary><div className={s.historico}>{historico}</div></details> : <div className={s.historico}><b>O que o histórico mostra</b>{historico}</div> : null}
      {d.regra && <span className={s.regra}>Regra: {d.regra}</span>}
      {acoes && <div className={s.acoes}>{acoes}</div>}
    </div>
  );
}

const TITULOS: Record<GrupoDaDecisao, string> = { mexer: "Mexer agora", esperar: "Esperar", conferir: "Conferir antes", deixar: "Não mexer" };
const TITULOS_DE_PROMOCAO: Record<GrupoDaDecisao, string> = { mexer: "Fazer agora", esperar: "Esperar", conferir: "Conferir antes", deixar: "Deixar como está" };
const ORDEM: GrupoDaDecisao[] = ["mexer", "esperar", "conferir", "deixar"];

/** Muitas fichas, por grupo. Só o que pede ação vem aberto. */
export function ListaDeFichas<F extends FichaDoRobo>({ fichas, abertos, titulos = TITULOS, acoesDe }: { fichas: readonly F[]; abertos: readonly GrupoDaDecisao[]; titulos?: Record<GrupoDaDecisao, string>; acoesDe?: (d: F) => ReactNode }) {
  return (
    <div className={s.bloco}>
      {ORDEM.map((g) => ({ g, delas: fichas.filter((f) => f.grupo === g) })).filter((x) => x.delas.length > 0).map(({ g, delas }) => (
        <details key={g} className={s.grupo} open={abertos.includes(g)}>
          <summary><span>{titulos[g]} ({delas.length})</span></summary>
          <div className={s.dentro}>{delas.map((d) => <Ficha key={d.id} d={d} acoes={acoesDe?.(d)} naLista />)}</div>
        </details>
      ))}
    </div>
  );
}

const SITUACAO = { ativa: "Ativa", programada: "Programada", oferecida: "O ML oferece", perguntada: "" } as const;
const VEREDICTO = { pode: "Vale", nao: "Não vale", limite: "No limite" } as const;

/** A conta de cada promoção, para conferir com a tela do Mercado Livre. */
function Contas({ contas }: { contas: NonNullable<FichaDePromocao["contas"]> }) {
  const linha = (nome: string, valor: string, forte = false) => <div className={s.linhaCurta} data-forte={forte || undefined}><span>{nome}</span><span>{valor}</span></div>;
  return (
    <details className={s.contas}>
      <summary>{contas.length === 1 ? "Ver a conta" : `Ver a conta das ${contas.length} promoções`}</summary>
      {contas.map((c, i) => (
        <div key={i} className={s.conta}>
          <div className={s.linhaCurta} data-forte><span>{c.nome}</span>{c.veredicto && <span className={s.veredicto} data-veredicto={c.veredicto}>{VEREDICTO[c.veredicto]}</span>}</div>
          {SITUACAO[c.situacao] && <span className={s.regra}>{SITUACAO[c.situacao]}</span>}
          {c.conta ? <>
            {linha("Preço", fmtBRL(c.conta.preco))}
            {linha("Tarifa do ML", `− ${fmtBRL(c.conta.partes.tarifa)}`)}
            {linha(c.conta.certa ? "Envio (das suas vendas)" : "Envio (tabela do ML)", `− ${fmtBRL(c.conta.partes.envio)}`)}
            {linha("Você recebe", fmtBRL(c.conta.recebe), true)}
            {linha("Custo do produto", `− ${fmtBRL(c.conta.partes.custo)}`)}
            {linha("Imposto", `− ${fmtBRL(c.conta.partes.imposto)}`)}
            {linha(c.conta.lucro < 0 ? "Você perde" : "Sobra", `${fmtBRL(Math.abs(c.conta.lucro))} (${pctBR(c.conta.margem)})`, true)}
          </> : <span className={s.regra}>{c.aberta ? "Quem escolhe o preço é a loja." : "Não deu para fazer a conta agora."}</span>}
        </div>
      ))}
    </details>
  );
}

const contasDe = (f: FichaDePromocao) => (f.contas?.length ? <Contas contas={f.contas} /> : undefined);

/** As promoções: de um produto, todas à vista; da loja inteira, por grupo. */
export function FichasDePromocao({ fichas }: { fichas: readonly FichaDePromocao[] }) {
  return fichas.length > 4 ? <ListaDeFichas fichas={fichas} abertos={["mexer"]} titulos={TITULOS_DE_PROMOCAO} acoesDe={contasDe} /> : <>{fichas.map((f) => <Ficha key={f.id} d={f} acoes={contasDe(f)} />)}</>;
}
