import type { Metadata } from "next";
import { Suspense } from "react";
import { CatchUpPage } from "@/components/classes/catch-up";
import { Spinner } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Ponte al día" };

export default function Page() {
  return (
    <Suspense fallback={<Spinner />}>
      <CatchUpPage />
    </Suspense>
  );
}
