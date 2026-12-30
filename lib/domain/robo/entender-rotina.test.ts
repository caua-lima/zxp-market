import { describe, expect, it } from "vitest";
import { entender } from "./entender";
import { REGRAS_ADS } from "./regras-ads";
import { regrasEscritas } from "./regras-escritas";

const regras = regrasEscritas(REGRAS_ADS, { liquida: 10, bruta: 15 });
const CAMPANHAS = [{ id: "1", nome: "Tigela - Full", produtos: ["Tigela"], canal: "full" as const }];
const ler = (q: string, aba = "dashboard", saber: { id: string; pergunta: string }[] = []) => entender(q, { hoje: "2026-03-20", aba, campanhas: aba === "ads" ? CAMPANHAS : [], produtos: ["Caneca Preta", "Tigela", "Garfo"], regras, saber, antes: null });
const nas2 = (perguntas: string[], e: object) => { for (const p of perguntas) for (const aba of ["dashboard", "ads"]) expect(ler(p, aba), `${aba}: ${p}`).toMatchObject(e); };

describe("as perguntas do dia", () => {
  it("por onde começar", () => {
    for (const p of ["bom dia, o que eu faço agora?", "por onde eu começo o dia?", "o que tenho pra fazer hoje?", "o que eu faço primeiro?", "Por onde eu começo hoje?", "oi, o que tem para hoje?"]) expect(ler(p), p).toEqual({ assunto: "rotina", qual: "manha" });
    // Na aba Ads, "o que eu faço?" continua sendo do Ads. "O dia" é a loja toda.
    expect(ler("o que eu faço hoje?", "ads")).toMatchObject({ assunto: "lista", recorte: "tudo" });
    nas2(["por onde eu começo o dia?", "me dá o resumo da manhã"], { assunto: "rotina", qual: "manha" });
  });
  it("clientes e reclamações", () => {
    nas2(["quem está esperando resposta?", "tem cliente esperando resposta?", "tem pergunta para responder?", "quantas mensagens novas tem?", "tem alguma pergunta sem resposta?"], { assunto: "rotina", qual: "clientes" });
    nas2(["tem reclamação aberta?", "quantas reclamações abertas?"], { assunto: "rotina", qual: "reclamacao" });
    nas2(["como respondo uma reclamação?", "chegou uma reclamação, o que eu faço?", "Chegou uma reclamação. O que eu faço?"], { assunto: "regra", id: "reclamacao" });
    nas2(["como eu respondo um cliente?", "como respondo as perguntas?"], { assunto: "regra", id: "responder-cliente" });
    // Um caso, e não a fila: é com o dono.
    for (const p of ["o cliente pediu desconto, o que eu falo?", "o cliente perguntou se tem nota, o que respondo?"]) expect(ler(p).assunto, p).not.toBe("rotina");
  });
  it("o que mandar para o Full", () => {
    nas2(["o que mando pro full?", "O que mando para o Full?", "preciso mandar alguma coisa pro full hoje?", "quais produtos eu envio para o full?", "preciso agendar coleta?", "o que preciso repor?"], { assunto: "rotina", qual: "reposicao" });
    nas2(["quando eu agendo a coleta?", "quando mandar produto pro full?"], { assunto: "regra", id: "reposicao-full" });
    nas2(["quanto mando da tigela pro full?", "quantas unidades da tigela eu envio pro full?"], { assunto: "rotina", qual: "reposicao", produto: "tigela" });
    nas2(["posso mandar a tigela pro full?", "coloco a tigela no full?"], { assunto: "outro" });
    expect(ler("quanto custou a coleta do full?").assunto).not.toBe("rotina");
  });
  it("meta, reputação e tarefas", () => {
    nas2(["como está a meta?", "quanto falta para a meta?", "estamos batendo a meta?", "vamos bater a meta do mês?", "qual a meta de hoje?"], { assunto: "rotina", qual: "metas" });
    for (const p of ["qual a meta de margem?", "como cadastro a meta?", "a campanha bateu a meta?", "a meta é 10%?"]) expect(ler(p).assunto, p).not.toBe("rotina");
    nas2(["como está a reputação?", "a reputação está boa?", "qual nosso selo de mercadolíder?"], { assunto: "rotina", qual: "reputacao" });
    nas2(["quais são as minhas tarefas?", "tenho tarefa hoje?", "tem tarefa atrasada?"], { assunto: "rotina", qual: "tarefas" });
    for (const p of ["como crio uma tarefa?", "pra que serve a aba tarefas?"]) expect(ler(p).assunto, p).not.toBe("rotina");
  });
  it("a palavra do dono vem antes", () => {
    expect(ler("o que mando pro full?", "dashboard", [{ id: "s", pergunta: "O que mando pro Full?" }])).toEqual({ assunto: "saber", id: "s" });
    // Parecida, mas de um produto só: não responde pela loja toda.
    for (const aba of ["dashboard", "ads"]) expect(ler("O que mando para o Full?", aba, [{ id: "s", pergunta: "Posso mandar o Garfo para o Full?" }])).toEqual({ assunto: "rotina", qual: "reposicao" });
  });
});
