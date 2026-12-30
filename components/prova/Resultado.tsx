import type { QuestaoCorrigida } from "@/lib/domain/prova";
import s from "./prova.module.css";

const LETRAS = "ABCDEF";
/** Sem número de telefone: o WhatsApp abre e a pessoa escolhe a conversa. */
const linkDaDuvida = (titulo: string, q: QuestaoCorrigida, n: number) =>
  `https://wa.me/?text=${encodeURIComponent(`Cauã, fiquei com dúvida na questão ${n} da ${titulo}:\n\n"${q.pergunta}"\n\nEu marquei: ${q.opcoes[q.marcada]}\nO certo é: ${q.opcoes[q.certa]}\n\nMinha dúvida: `)}`;

/** As questões corrigidas: primeiro as erradas, depois as certas. Todas abertas e explicadas opção por opção. */
export default function Resultado({ questoes, deQuem, duvidaDe }: { questoes: readonly QuestaoCorrigida[]; deQuem: string; /** Título da prova: mostra o botão de tirar dúvida, só para quem fez. */ duvidaDe?: string }) {
  const numeradas = questoes.map((q, i) => ({ q, n: i + 1 }));
  const erradas = numeradas.filter(({ q }) => q.marcada !== q.certa), certas = numeradas.filter(({ q }) => q.marcada === q.certa);
  const cartao = ({ q, n }: { q: QuestaoCorrigida; n: number }) => {
    const acertou = q.marcada === q.certa;
    return (
      <article key={q.id} id={`questao-${n}`} className={s.corrigida}>
        <div className={s.andamento}><b>Questão {n}</b><span>{q.tema}</span><em className={acertou ? s.selo : s.seloErro}>{acertou ? "Acertou" : "Errou"}</em></div>
        <h3>{q.pergunta}</h3>
        <ul className={s.gabarito}>
          {q.opcoes.map((o, i) => {
            const certa = i === q.certa, marcada = i === q.marcada;
            return (
              <li key={i} className={certa ? s.certa : marcada ? s.errada : ""}>
                <i aria-hidden>{certa ? "✓" : marcada ? "✕" : LETRAS[i]}</i>
                <div>
                  {(certa || marcada) && <small>{certa ? (marcada ? `${deQuem}, e é a certa` : "Resposta certa") : deQuem}</small>}
                  <span>{o}</span>
                  {q.erros?.[i] && <p><b>Por que não:</b> {q.erros[i]}</p>}
                </div>
              </li>
            );
          })}
        </ul>
        <div className={s.porque}><b>Por que a certa é a certa</b><p>{q.porque}</p></div>
        {q.guarde && <div className={s.guarde}><b>Guarde isto</b><p>{q.guarde}</p></div>}
        <div className={s.pe}>
          <small>Está na página {q.pagina} do material.</small>
          {duvidaDe && <a className="btn btn-ghost btn-sm" href={linkDaDuvida(duvidaDe, q, n)} target="_blank" rel="noopener noreferrer">Ficou com dúvida? Pergunte ao Cauã</a>}
        </div>
      </article>
    );
  };
  return (
    <div className={s.resultado}>
      <nav className={s.mapa} aria-label="Ir para a questão">
        {numeradas.map(({ q, n }) => <a key={q.id} href={`#questao-${n}`} className={q.marcada === q.certa ? s.ok : s.nao} aria-label={`Questão ${n}, ${q.marcada === q.certa ? "acertou" : "errou"}`}><b>{n}</b><span aria-hidden>{q.marcada === q.certa ? "✓" : "✕"}</span></a>)}
      </nav>
      {erradas.length > 0 && <h2>Para rever ({erradas.length})</h2>}
      {erradas.map(cartao)}
      {certas.length > 0 && <h2>Acertos ({certas.length})</h2>}
      {certas.map(cartao)}
    </div>
  );
}
