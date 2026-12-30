"use client";

import { useEffect, useState } from "react";
import type { Andamento, Entrega, Questao } from "@/lib/domain/prova";
import s from "./prova.module.css";

/** De quanto em quanto pergunta ao servidor. Só com a tela à vista: cada pergunta é uma leitura no banco. */
const INTERVALO_MS = 5000;

/** As respostas chegando enquanto a pessoa faz a prova. */
export default function AoVivo({ aluno, questoes, inicial, ler, aoEntregar }: {
  aluno: string; questoes: readonly Questao[]; inicial: Andamento | null;
  ler: () => Promise<{ andamento: Andamento | null; entrega: Entrega | null }>; aoEntregar: () => void;
}) {
  const [andamento, setAndamento] = useState(inicial);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    let vivo = true, relogio: ReturnType<typeof setTimeout>;
    const olhar = async () => {
      if (document.visibilityState === "visible") {
        try {
          const r = await ler();
          if (!vivo) return;
          if (r.entrega) { aoEntregar(); return; }
          setAndamento(r.andamento); setFalhou(false);
        } catch { if (vivo) setFalhou(true); }
      }
      if (vivo) relogio = setTimeout(olhar, INTERVALO_MS);
    };
    void olhar();
    return () => { vivo = false; clearTimeout(relogio); };
    // Um relógio só por prova aberta: `ler` e `aoEntregar` mudam a cada desenho da tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const r = andamento?.respostas ?? {}, feitas = questoes.filter((q) => r[q.id] != null), certas = feitas.filter((q) => r[q.id] === q.certa).length;
  return (
    <div className={s.aovivo}>
      <div role="status"><b>{feitas.length} de {questoes.length} respondidas</b>{feitas.length > 0 && ` · ${certas} certa${certas === 1 ? "" : "s"} e ${feitas.length - certas} errada${feitas.length - certas === 1 ? "" : "s"} até agora`}</div>
      <small style={{ color: "var(--muted)" }}>{falhou ? "Sem conexão. Tentando de novo…" : andamento ? `Última resposta às ${new Date(andamento.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. Atualiza sozinho, e ${aluno} ainda pode trocar.` : `Esperando ${aluno} responder a primeira. Atualiza sozinho.`}</small>
      <ol>
        {questoes.map((q, i) => {
          const m = r[q.id];
          return (
            <li key={q.id} className={m == null ? s.falta : m === q.certa ? s.ok : s.nao}>
              <i>{i + 1}</i>
              <div><b>{q.pergunta}</b>{m == null ? <p>Sem resposta ainda</p> : <><p>Marcou: {q.opcoes[m]}</p>{m !== q.certa && <p>O certo é: {q.opcoes[q.certa]}</p>}</>}</div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
