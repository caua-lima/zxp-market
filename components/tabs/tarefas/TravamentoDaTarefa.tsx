"use client";

import { useId, useState } from "react";
import { respostaDe, TEXTO_MAX, travamentoDe } from "@/lib/domain/andamento-de-tarefa";
import type { Task } from "@/lib/domain/types";

/**
 * "Travei": quem executa diz o que está impedindo, quem pediu responde ali mesmo.
 * Serve às duas janelas da tarefa (a de ver, do Colaborador, e a de editar).
 */
export default function TravamentoDaTarefa({ task, eu, onTravamento }: {
  task: Task;
  eu: string;
  onTravamento: (tipo: "travou" | "destravou", texto: string) => void;
}) {
  const [abrindo, setAbrindo] = useState(false);
  const [texto, setTexto] = useState("");
  const id = useId();
  const travada = travamentoDe(task);
  const resposta = respostaDe(task);
  const ehMinha = !!eu && task.assignedTo === eu;
  if (task.status === "done") return null;

  const quem = task.assignedToName?.split(/[ @]/)[0] || "A pessoa";
  const campo = (rotulo: string, exemplo: string) => (
    <div className="config-field" style={{ margin: "8px 0" }}>
      <label htmlFor={id}>{rotulo}</label>
      <textarea id={id} rows={3} maxLength={TEXTO_MAX} placeholder={exemplo} value={texto} onChange={(e) => setTexto(e.target.value)} />
    </div>
  );

  if (travada) {
    return (
      <div className="note note-danger" style={{ margin: "12px 0" }}>
        <b>✋ {ehMinha ? "Você travou aqui" : `${quem} travou aqui`}</b>
        {travada.motivo && <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{travada.motivo}</div>}
        {ehMinha
          ? <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => onTravamento("destravou", "")}>Já resolvi, vou continuar</button>
          : <>
            {campo("Sua resposta", "Ex: Pode usar a caixa menor.")}
            <button type="button" className="btn btn-primary btn-sm" disabled={!texto.trim()} onClick={() => onTravamento("destravou", texto.trim())}>Responder e liberar</button>
          </>}
      </div>
    );
  }
  return (
    <>
      {resposta && <div className="note" style={{ margin: "12px 0" }}><b>Resposta</b><div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{resposta}</div></div>}
      {ehMinha && task.createdBy !== eu && (abrindo
        ? <div style={{ margin: "12px 0" }}>
          {campo("O que está te travando?", "Ex: Acabou a fita e não consigo fechar as caixas.")}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-primary btn-sm" disabled={!texto.trim()} onClick={() => onTravamento("travou", texto.trim())}>Avisar quem pediu</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAbrindo(false)}>Cancelar</button>
          </div>
        </div>
        : <button type="button" className="btn btn-ghost btn-sm" style={{ margin: "12px 0" }} onClick={() => setAbrindo(true)}>✋ Travei</button>)}
    </>
  );
}
