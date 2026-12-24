import type { ReactNode } from "react";
import ArteOrbital from "@/components/ArteOrbital";
import { LogoDaMarca } from "@/components/Marca";
import s from "./TelaDeAviso.module.css";

/**
 * A tela de parada do app (página inexistente, erro numa tela): o logo da
 * marca da tela (VX para a operação, neutro para outra empresa) sobre a curva,
 * um título, uma frase e as saídas. Usada por app/not-found.tsx e app/error.tsx.
 */
export default function TelaDeAviso({ codigo, titulo, texto, acoes, referencia }: {
  codigo: string;
  titulo: string;
  texto: string;
  acoes: ReactNode;
  /** O identificador do erro no servidor (digest), quando houver — pra quem for olhar os logs. */
  referencia?: string;
}) {
  return (
    <main className={s.tela}>
      <ArteOrbital variante="boas-vindas" className={s.arte} />
      <div className={s.caixa}>
        <LogoDaMarca largura={190} />
        <span className={s.codigo}>{codigo}</span>
        <h1 className={s.titulo}>{titulo}</h1>
        <p className={s.texto}>{texto}</p>
        <div className={s.acoes}>{acoes}</div>
        {referencia && <p className={s.ref}>Referência: {referencia}</p>}
      </div>
    </main>
  );
}
