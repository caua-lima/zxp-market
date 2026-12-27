/** O rosto do robô no botão do canto: desenhado, para não depender do emoji de cada aparelho. */
export default function IconeDoRobo({ tamanho = 24 }: { tamanho?: number }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.2v3.1" /><circle cx="12" cy="2.6" r="1.1" fill="currentColor" stroke="none" />
      <rect x="4.2" y="6.4" width="15.6" height="12.2" rx="4" /><path d="M2 11.2v3M22 11.2v3" />
      <circle cx="9" cy="11.6" r="1.35" fill="currentColor" stroke="none" /><circle cx="15" cy="11.6" r="1.35" fill="currentColor" stroke="none" />
      <path d="M9.4 15.2c1.6 1 3.6 1 5.2 0" />
    </svg>
  );
}
