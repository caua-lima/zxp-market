import { describe, expect, it } from "vitest";
import { promessasDeSaude, trechosDeSaude } from "./saude";

const doencas = (t: string) => trechosDeSaude(t, "doenca");
const corpo = (t: string) => trechosDeSaude(t, "corpo");

describe("promessa contra doença", () => {
  it("acha as de um anúncio de erva, com e sem marcador", () => {
    const t = "BENEFÍCIOS DA ERVA:\n\nANTIDIABÉTICO - reduz o índice glicêmico do sangue;\nANTIOBESIDADE - ajuda na perda de peso;\nANTICANCERÍGENO - ajuda na prevenção de cânceres;\nANTIFÚNGICO - previne doenças micóticas;\nANTI-INFLAMATÓRIO - ajuda a combater inflamações;\nHIPOCOLESTEROLÊMICO - reduz o colesterol no sangue;\n- Regulariza a respiração e previne contra gripes e resfriados\n- Elimina estados depressivos\n- Regula as funções sexuais\n- Sabor suave e refrescante";
    expect(doencas(t)).toEqual([
      "ANTIDIABÉTICO - reduz o índice glicêmico do sangue", "ANTIOBESIDADE - ajuda na perda de peso", "ANTICANCERÍGENO - ajuda na prevenção de cânceres", "ANTIFÚNGICO - previne doenças micóticas", "ANTI-INFLAMATÓRIO - ajuda a combater inflamações",
      "HIPOCOLESTEROLÊMICO - reduz o colesterol no sangue", "Regulariza a respiração e previne contra gripes e resfriados", "Elimina estados depressivos", "Regula as funções sexuais",
    ]);
  });

  it("não confunde aviso, negação e uso comum com promessa", () => {
    for (const t of [
      "Este produto não previne nem cura doenças.", "Não deve ser usado para tratar diabetes.", "Pessoas com pressão alta devem moderar o consumo.", "Contraindicado para quem tem gastrite.", "Contra indicações: hipertensão.",
      "Trata-se de uma erva para quem controla tudo.", "Tampa que previne vazamentos e evita queimaduras.", "Tábua antibacteriana, fácil de lavar.", "Protege contra luz e umidade.", "Combate o mofo do armário.", "Consulte seu médico em caso de doenças crônicas.",
    ]) expect([t, doencas(t)]).toEqual([t, []]);
    expect(doencas("Não contém açúcar e previne diabetes.")).toHaveLength(1);
    expect(doencas("Ajuda no diabetes.")).toEqual(["Ajuda no diabetes"]);
  });
});

describe("promessa no corpo", () => {
  it("acha o que mexe com o organismo", () => {
    for (const t of ["Ajuda a emagrecer", "Fortalece a imunidade", "Aumenta o gasto calórico", "Estimulante de atividade física e mental", "Facilita a digestão e favorece a evacuação", "Melhora a memória", "Aumenta a circulação e o ritmo cardíaco", "Ajuda na digestão", "Auxilia o metabolismo"]) expect(corpo(`${t}.`)).toEqual([t]);
  });
  it("curar cuia não é curar gente, e circulação de ar não é a do sangue", () => {
    for (const t of ["Como curar a cuia: encha de erva e espere.", "A cura da panela leva dez minutos.", "Tempo de cura: 24 horas.", "Leve e resistente.", "Procura um varal?", "Melhora a circulação de ar no armário.", "Aumenta a memória do aparelho.", "Ajuda a organizar a gaveta."]) expect([t, corpo(t)]).toEqual([t, []]);
  });
  it("frase comprida mostra o pedaço em volta, uma vez só", () => {
    expect(corpo("Rico em antocianinas, este alimento oferece um potente efeito antioxidante, ajudando a combater os radicais livres e prevenir o envelhecimento precoce da pele.")).toEqual(["…ajudando a combater os radicais livres e prevenir o envelhecimento precoce da pele"]);
  });
  it("as posições são as do texto original, com acento", () => {
    const t = "É ótima e previne câncer.", [p] = promessasDeSaude(t);
    expect(t.slice(p.inicio, p.fim)).toBe("previne câncer");
  });
});
