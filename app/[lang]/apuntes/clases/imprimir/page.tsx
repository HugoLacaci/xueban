import type { Metadata } from "next";
import { Suspense } from "react";
import { PrintSheetsPage } from "@/components/classes/print-sheets";
import { Spinner } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Hojas para imprimir" };

export default function Page() {
  return (
    <Suspense fallback={<Spinner />}>
      <PrintSheetsPage />
    </Suspense>
  );
}
