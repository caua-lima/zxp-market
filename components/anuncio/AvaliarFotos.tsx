"use client";

import { IMAGENS, type NumeroDaImagem } from "@/lib/domain/anuncio/imagens";
import { anotarFoto, ESQUEMA_DA_AVALIACAO, lerNotas, pedidoDaAvaliacao, type FotoNoAr } from "@/lib/domain/anuncio/refazer";
import { AcaoDaIA } from "./AcaoDaIA";
import { useMontagem } from "./contexto";
import { useFoto } from "./fotos";
import { Escolha } from "./pecas";
import s from "./anuncio.module.css";
import r from "./refazer.module.css";

/** As fotos que o anúncio tem hoje: a IA diz qual fica e qual refaz, e a pessoa tem a palavra final. */
export function AvaliarFotos() {
  const { oficina, anuncio, mudar } = useMontagem(), { refaz, avaliacao } = anuncio;
  if (!refaz) return null;
  const { fotos } = refaz, feita = avaliacao.length > 0, ficam = avaliacao.filter((a) => a.boa).length;
  return (
    <AcaoDaIA
      tarefa="avaliar_fotos" feita={feita} titulo={feita ? `Das ${fotos.length} fotos de hoje, ${ficam === 1 ? "1 fica" : `${ficam} ficam`}` : "Primeiro, veja o que as fotos de hoje têm de bom"}
      texto={feita ? "A que fica já está no lugar dela, logo abaixo. As outras dão lugar a uma nova. Discordou? Mude aqui." : `São ${fotos.length}. A IA olha uma por uma e diz qual fica, qual refazer e por quê. Se preferir, marque você.`}
      rotulo={feita ? "Avaliar de novo" : "Avaliar as fotos"} andando="Olhando foto por foto…" costuma={45} aoRodar={oficina.avaliarFotos} fotosDoPedido={fotos.map((f) => f.id)}
      copiar={{ pedido: () => pedidoDaAvaliacao({ nome: anuncio.produto.nome, quantas: fotos.length }), esquema: ESQUEMA_DA_AVALIACAO, deuCerto: "Pronto. A nota de cada foto está logo abaixo.", aoColar: (x) => {
        const notas = lerNotas(x, fotos);
        if (!notas) return "A resposta não trouxe a nota das fotos. Confira se as fotos foram junto, na ordem.";
        mudar({ avaliacao: notas }); return null;
      } }}
    >
      <ul className={r.fotos}>{fotos.map((f, i) => <Foto key={f.id} foto={f} numero={i + 1} />)}</ul>
    </AcaoDaIA>
  );
}

const NOTAS = [{ valor: "fica" as const, nome: "Fica" }, { valor: "refazer" as const, nome: "Refazer" }];

function Foto({ foto, numero }: { foto: FotoNoAr; numero: number }) {
  const { anuncio: { avaliacao }, mudar } = useMontagem(), { url, falhou } = useFoto(foto.id);
  const nota = avaliacao.find((a) => a.foto === foto.id);
  return (
    <li className={r.foto} data-nota={nota ? (nota.boa ? "fica" : "refazer") : undefined}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <span className={r.mini}>{url ? <img src={url} alt={`Foto ${numero} do anúncio`} /> : falhou ? "Não abriu" : numero}</span>
      <div className={r.nota}>
        <select className="inp" aria-label={`Lugar da foto ${numero}`} value={nota?.n ?? 0} onChange={(e) => mudar({ avaliacao: anotarFoto(avaliacao, foto.id, { n: Number(e.target.value) as NumeroDaImagem | 0 }) })}>
          <option value={0}>{nota ? "Não usar" : "Que foto é esta?"}</option>
          {IMAGENS.map((t) => <option key={t.n} value={t.n}>{t.n}. {t.nome}</option>)}
        </select>
        {nota && nota.n > 0 && <Escolha rotulo={`O que fazer com a foto ${numero}`} opcoes={NOTAS} valor={nota.boa ? "fica" : "refazer"} aoMudar={(v) => mudar({ avaliacao: anotarFoto(avaliacao, foto.id, { boa: v === "fica" }) })} />}
        {nota?.porque && <p className={s.ajuda}>{nota.porque}</p>}
      </div>
    </li>
  );
}
