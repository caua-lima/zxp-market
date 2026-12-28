import { NOME_DO_CERTO, type Barrado, type TextoDoAviso } from "@/lib/etiquetas/arquivo-errado";

/**
 * O aviso grande de arquivo na aba errada (pedido do dono, 28/12/2026): diz o
 * que é o arquivo aberto, qual é o certo e traz os botões que resolvem. Fica no
 * lugar das etiquetas — com ele na tela não há o que imprimir.
 */
export default function AvisoDeArquivoErrado({ texto, barrados, children }: { texto: TextoDoAviso; barrados: readonly Barrado[]; children: React.ReactNode }) {
  const [antes, depois] = texto.certo.split(NOME_DO_CERTO);
  return (
    <section className="arq-errado" role="alert">
      <span className="arq-errado-selo" aria-hidden>!</span>
      <div className="arq-errado-corpo">
        <div className="arq-errado-titulo">{texto.titulo}</div>
        <p>{texto.explica}</p>
        <p>{antes}{depois !== undefined && <><b>{NOME_DO_CERTO}</b>{depois}</>}</p>
        <div className="arq-errado-nome">
          Você abriu: {barrados.map((b) => (b.tipo === "outro" && b.motivo ? `${b.nome} (${b.motivo})` : b.nome)).join(", ")}
        </div>
        <div className="arq-errado-botoes">{children}</div>
      </div>
    </section>
  );
}
