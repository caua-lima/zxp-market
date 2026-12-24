import Link from "next/link";
import TelaDeAviso from "@/components/TelaDeAviso";

export default function NaoEncontrada() {
  return (
    <TelaDeAviso
      codigo="Erro 404"
      titulo="Esta página não existe"
      texto="O endereço pode ter mudado ou sido digitado errado. O painel continua no mesmo lugar."
      acoes={<Link href="/" className="btn btn-primary">Voltar ao painel</Link>}
    />
  );
}
