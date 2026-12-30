"use client";

import { useEffect, useState, type ReactNode } from "react";
import Modal from "@/components/Modal";
import { junto } from "@/components/robo/Fichas";
import { useLeituraDoAds } from "@/components/robo/leitura";
import { lerSaber, useSaber } from "@/components/robo/saber";
import { chaveDa, igual, lerNumero, mudancaDaDecisao, NOME_DO_CAMPO, recusaDoValor, saltoGrande, valorEmTexto, type CampoDoAds, type MotivoDaMudanca, type MudancaDeAds, type ResultadoDaMudanca } from "@/lib/domain/ads-mudar";
import { aplicar, fecharMudancas, marca, useMudar, type CampanhaNaMao, type Sugerida } from "./mudar";
import s from "./mudar.module.css";

/** A janela que muda o Ads no Mercado Livre. Fica montada uma vez só, na tela principal. */
export default function JanelaDeMudanca() {
  const { janela } = useMudar();
  if (!janela) return null;
  return janela.tipo === "lista" ? <Lista mudancas={janela.mudancas} motivo={janela.motivo} /> : <NaMao campanha={janela.campanha} />;
}

const DeePara = ({ m }: { m: MudancaDeAds }) => (
  <span className={s.valores}><span className={s.campo}>{NOME_DO_CAMPO[m.campo]}</span> <span>{m.de > 0 ? junto(valorEmTexto(m.campo, m.de)) : "sem valor"}</span> <span aria-label="para">→</span> <b>{junto(valorEmTexto(m.campo, m.para))}</b></span>
);

/** O que é igual nas duas janelas: as confirmações, o envio e o que aconteceu. */
function useEnvio(motivo: MotivoDaMudanca) {
  const { emTreino } = useSaber();
  const [falei, setFalei] = useState(false), /** O que foi confirmado, com o valor: trocou o número, confirma de novo. */ [confirmado, setConfirmado] = useState(""), [indo, setIndo] = useState(false), [erro, setErro] = useState(""), [volta, setVolta] = useState<{ resultados: ResultadoDaMudanca[]; aviso?: string; como: MotivoDaMudanca } | null>(null);
  useEffect(() => { void lerSaber(); }, []);
  const grandes = (l: readonly MudancaDeAds[]) => l.filter((m) => saltoGrande(m)), assinatura = (l: readonly MudancaDeAds[]) => grandes(l).map(marca).join(";");
  async function enviar(mudancas: readonly MudancaDeAds[], como = motivo) {
    const certeza = confirmado !== "" && confirmado === assinatura(mudancas);
    setIndo(true); setErro("");
    const r = await aplicar(mudancas, como, { ...(certeza ? { certeza } : {}), ...(falei ? { falei } : {}) });
    setIndo(false);
    if (!r.ok) setErro(r.texto); else setVolta({ ...r, como });
  }
  const confirmacoes = (mudancas: readonly MudancaDeAds[]) => {
    const saltos = motivo === "desfazer" ? [] : grandes(mudancas), certeza = confirmado === assinatura(mudancas), outras = new Set(mudancas.map((m) => m.id)).size > 1;
    return {
      falta: (saltos.length > 0 && !certeza) || (emTreino && !falei),
      tela: <>
        {saltos.length > 0 && <label className={s.marcar}><input type="checkbox" checked={certeza} onChange={(e) => setConfirmado(e.target.checked ? assinatura(mudancas) : "")} /><span>{saltos.map((m) => `${outras ? `${m.nome}. ` : ""}${junto(saltoGrande(m)!)}`).join(" ")} É isso mesmo.</span></label>}
        {emTreino && <label className={s.marcar}><input type="checkbox" checked={falei} onChange={(e) => setFalei(e.target.checked)} /><span>Já falei com o Cauã sobre {mudancas.length > 1 ? "estas mudanças" : "esta mudança"}.</span></label>}
      </>,
    };
  };
  return { indo, erro, volta, enviar, confirmacoes };
}

const SINAL = { feito: "✓", ja_estava: "✓", recusado: "✕", sem_confirmar: "!", nao_tentou: "–" } as const;

function OQueAconteceu({ envio }: { envio: ReturnType<typeof useEnvio> }) {
  const { resultados, aviso } = envio.volta!, feitas = resultados.filter((r) => r.situacao === "feito"), quietas = resultados.filter((r) => r.situacao === "ja_estava").length;
  const desfeito = envio.volta!.como === "desfazer" || feitas.some((r) => r.de <= 0), faltou = resultados.length - feitas.length - quietas;
  return (
    <>
      <div className="modal-title" role="status">{faltou === 0 ? (resultados.length === 1 ? "Pronto" : "Tudo pronto") : feitas.length ? `${feitas.length} de ${resultados.length} mudaram` : "Não mudou"}</div>
      <div className="modal-sub">{feitas.length ? "Conferi no Mercado Livre depois de mudar." : "Nada foi alterado agora."}</div>
      {aviso && <p className={s.erro} role="alert">{aviso}</p>}
      <ul className={s.lista}>
        {resultados.map((r) => (
          <li key={chaveDa(r)} className={s.item} data-situacao={r.situacao}>
            <span className={s.sinal} aria-hidden>{SINAL[r.situacao]}</span>
            <span className={s.texto}><span className={s.nome}>{r.nome}</span><DeePara m={r} /><span className={s.porque}>{junto(r.texto)}</span></span>
          </li>
        ))}
      </ul>
      {envio.erro && <p className={s.erro} role="alert">{envio.erro}</p>}
      <div className="modal-btns">
        {feitas.length > 0 && !desfeito && <button type="button" className="btn btn-ghost" disabled={envio.indo} onClick={() => void envio.enviar(feitas.map((r) => ({ ...r, de: r.para, para: r.de })), "desfazer")}>{envio.indo ? "Desfazendo…" : feitas.length === 1 ? "Desfazer" : `Desfazer as ${feitas.length}`}</button>}
        <button type="button" className="btn btn-primary" onClick={fecharMudancas}>Fechar</button>
      </div>
    </>
  );
}

const Quadro = ({ indo, children }: { indo: boolean; children: ReactNode }) => <Modal open onClose={() => { if (!indo) fecharMudancas(); }}>{children}</Modal>;

function Lista({ mudancas, motivo }: { mudancas: Sugerida[]; motivo: MotivoDaMudanca }) {
  const envio = useEnvio(motivo), [fora, setFora] = useState<ReadonlySet<string>>(new Set());
  const uma = mudancas.length === 1, vao = mudancas.filter((m) => !fora.has(chaveDa(m))), { falta, tela } = envio.confirmacoes(vao);
  const trocar = (k: string) => setFora((f) => { const n = new Set(f); if (!n.delete(k)) n.add(k); return n; });
  if (envio.volta) return <Quadro indo={envio.indo}><OQueAconteceu envio={envio} /></Quadro>;
  return (
    <Quadro indo={envio.indo}>
      <div className="modal-title">{motivo === "desfazer" ? "Desfazer a mudança" : uma ? "Aplicar no Mercado Livre" : `Aplicar ${mudancas.length} sugestões`}</div>
      <div className="modal-sub">{motivo === "desfazer" ? "A campanha volta para o valor de antes. O aprendizado dela recomeça." : uma ? "A campanha muda na hora, e o aprendizado dela recomeça." : "Desmarque o que não quer mudar. As campanhas mudam na hora, e o aprendizado delas recomeça."}</div>
      <ul className={s.lista}>
        {mudancas.map((m) => {
          const k = chaveDa(m), texto = <span className={s.texto}><span className={s.nome}>{m.nome}</span><DeePara m={m} />{m.porque && uma && <span className={s.porque}>{junto(m.porque)}</span>}{m.avisos?.map((a) => <span key={a} className={s.aviso}>{junto(a)}</span>)}</span>;
          return <li key={k}>{uma ? <div className={s.item}>{texto}</div> : <label className={s.item}><input type="checkbox" checked={!fora.has(k)} disabled={envio.indo} onChange={() => trocar(k)} />{texto}</label>}</li>;
        })}
      </ul>
      {tela}
      {envio.erro && <p className={s.erro} role="alert">{envio.erro}</p>}
      <div className="modal-btns">
        <button type="button" className="btn btn-ghost" disabled={envio.indo} onClick={fecharMudancas}>Cancelar</button>
        <button type="button" className="btn btn-primary" disabled={envio.indo || falta || !vao.length} onClick={() => void envio.enviar(vao)}>{envio.indo ? "Mudando no Mercado Livre…" : motivo === "desfazer" ? "Desfazer" : vao.length > 1 ? `Aplicar ${vao.length} no Mercado Livre` : "Aplicar no Mercado Livre"}</button>
      </div>
    </Quadro>
  );
}

const PASSO: Record<CampoDoAds, number> = { roas: 0.5, verba: 5 };
const noCampo = (v: number) => (v > 0 ? v.toLocaleString("pt-BR", { maximumFractionDigits: 2, useGrouping: false }) : "");

function Numero({ campo, rotulo, hoje, texto, mudar, parado }: { campo: CampoDoAds; rotulo: string; hoje: number; texto: string; mudar: (t: string) => void; parado: boolean }) {
  const n = lerNumero(texto), recusa = texto.trim() === "" ? (hoje > 0 ? "Escreva um número." : null) : n == null ? "Escreva só o número, como 17,5." : igual(n, hoje) ? null : recusaDoValor(campo, n);
  const andar = (d: number) => { const novo = Math.round(((n ?? hoje) + d * PASSO[campo]) * 100) / 100; if (!recusaDoValor(campo, novo)) mudar(noCampo(novo)); };
  return (
    <div className={s.numero}>
      <label htmlFor={`mudar-${campo}`}>{rotulo}</label>
      <div className={s.linha}>
        <button type="button" className="btn btn-ghost btn-icon" aria-label={`Baixar ${rotulo}`} disabled={parado} onClick={() => andar(-1)}>−</button>
        <input id={`mudar-${campo}`} className="inp" inputMode="decimal" autoComplete="off" value={texto} disabled={parado} aria-invalid={Boolean(recusa)} aria-describedby={`mudar-${campo}-hoje`} onChange={(e) => mudar(e.target.value)} />
        <button type="button" className="btn btn-ghost btn-icon" aria-label={`Subir ${rotulo}`} disabled={parado} onClick={() => andar(1)}>+</button>
      </div>
      <span id={`mudar-${campo}-hoje`} className={recusa ? s.aviso : s.porque}>{recusa ? junto(recusa) : hoje > 0 ? `Hoje: ${junto(valorEmTexto(campo, hoje))}` : "Hoje: sem valor"}</span>
    </div>
  );
}

function NaMao({ campanha: c }: { campanha: CampanhaNaMao }) {
  const envio = useEnvio("mao"), { pronta } = useLeituraDoAds(), [roas, setRoas] = useState(noCampo(c.roas)), [verba, setVerba] = useState(noCampo(c.verba));
  const d = pronta?.analise.decisoes.find((x) => x.id === c.id), sugestao = d && mudancaDaDecisao(d);
  const campos = [["roas", roas, c.roas], ["verba", verba, c.verba]] as const;
  const mudancas = campos.flatMap(([campo, t, de]): MudancaDeAds[] => { const n = lerNumero(t); return n == null || igual(n, de) || recusaDoValor(campo, n) ? [] : [{ id: c.id, nome: c.nome, campo, de, para: n }]; });
  const errado = campos.some(([campo, t, de]) => { const n = lerNumero(t); return n == null ? t.trim() !== "" || de > 0 : !igual(n, de) && recusaDoValor(campo, n) != null; });
  const { falta, tela } = envio.confirmacoes(mudancas);
  if (envio.volta) return <Quadro indo={envio.indo}><OQueAconteceu envio={envio} /></Quadro>;
  return (
    <Quadro indo={envio.indo}>
      <form onSubmit={(e) => { e.preventDefault(); if (!envio.indo && !falta && !errado && mudancas.length) void envio.enviar(mudancas); }}>
        <div className="modal-title">Mudar a campanha</div>
        <div className="modal-sub">{c.nome}</div>
        {d && (
          <div className={s.robo} data-grupo={d.grupo}>
            <span><b>Robô:</b> {junto(d.titulo)}</span>
            {d.grupo !== "mexer" && <span className={s.porque}>{junto(d.regra || d.porque)}</span>}
            {sugestao && <button type="button" className="btn btn-ghost btn-xs" disabled={envio.indo} onClick={() => (sugestao.campo === "roas" ? setRoas : setVerba)(noCampo(sugestao.para))}>Usar a do robô</button>}
          </div>
        )}
        <div className={s.campos}>
          <Numero campo="roas" rotulo="ROAS objetivo" hoje={c.roas} texto={roas} mudar={setRoas} parado={envio.indo} />
          <Numero campo="verba" rotulo="Verba por dia (R$)" hoje={c.verba} texto={verba} mudar={setVerba} parado={envio.indo} />
        </div>
        {mudancas.length > 0 && <p className={s.porque}>A campanha muda na hora no Mercado Livre, e o aprendizado dela recomeça.</p>}
        {tela}
        {envio.erro && <p className={s.erro} role="alert">{envio.erro}</p>}
        <div className="modal-btns">
          <button type="button" className="btn btn-ghost" disabled={envio.indo} onClick={fecharMudancas}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={envio.indo || falta || errado || !mudancas.length}>{envio.indo ? "Mudando no Mercado Livre…" : "Aplicar no Mercado Livre"}</button>
        </div>
      </form>
    </Quadro>
  );
}
