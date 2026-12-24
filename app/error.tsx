"use client"; // Limites de erro são componentes de cliente.

import TelaDeAviso from "@/components/TelaDeAviso";

/**
 * Um erro numa tela (não no layout raiz — esse é o global-error.tsx). `retry`
 * busca e desenha de novo o trecho que quebrou; nada é gravado nem enviado.
 */
export default function ErroNaTela({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <TelaDeAviso
      codigo="Algo falhou"
      titulo="Esta tela não carregou"
      texto="Pode ter sido uma falha passageira de conexão. Tente de novo; se continuar, recarregue o app."
      referencia={error.digest}
      acoes={
        <>
          <button type="button" className="btn btn-primary" onClick={() => retry()}>Tentar de novo</button>
          <button type="button" className="btn btn-ghost" onClick={() => window.location.assign("/")}>Recarregar o app</button>
        </>
      }
    />
  );
}
