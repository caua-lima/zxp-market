import type { QuestaoCorrigida } from "@/lib/domain/prova";
import s from "./prova.module.css";

/** As questões corrigidas: primeiro as erradas, abertas; depois as certas, fechadas. */
export default function Resultado({ questoes, deQuem }: { questoes: readonly QuestaoCorrigida[]; deQuem: string }) {
  const numeradas = questoes.map((q, i) => ({ q, n: i + 1 }));
  const erradas = numeradas.filter(({ q }) => q.marcada !== q.certa), certas = numeradas.filter(({ q }) => q.marcada === q.certa);
  return (
    <div className={s.resultado}>
      {erradas.length > 0 && <h2>Para rever ({erradas.length})</h2>}
      {erradas.map(({ q, n }) => (
        <article key={q.id} className={s.errada}>
          <small>Questão {n} · {q.tema}</small>
          <h3>{q.pergunta}</h3>
          <p className={s.foi}><b>{deQuem}:</b> {q.opcoes[q.marcada]}</p>
          <p className={s.era}><b>O certo é:</b> {q.opcoes[q.certa]}</p>
          <p>{q.porque}</p>
          <small>Está na página {q.pagina} do material.</small>
        </article>
      ))}
      {certas.length > 0 && <h2>Acertos ({certas.length})</h2>}
      {certas.map(({ q, n }) => (
        <details key={q.id} className={s.certa}>
          <summary><span>{n}.</span> {q.pergunta}</summary>
          <p className={s.era}><b>Resposta:</b> {q.opcoes[q.certa]}</p>
          <p>{q.porque}</p>
        </details>
      ))}
    </div>
  );
}
