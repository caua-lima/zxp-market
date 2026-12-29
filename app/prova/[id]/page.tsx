import type { Metadata } from "next";
import FazerProva from "@/components/prova/FazerProva";

export const metadata: Metadata = { title: "Prova | VAZXPRESS", description: "Prova do treinamento", robots: { index: false, follow: false } };

export default async function PaginaDaProva({ params }: { params: Promise<{ id: string }> }) {
  return <FazerProva id={(await params).id} />;
}
