"use client";

import { useParams } from "next/navigation";
import { Logo } from "@/components/ui";
import { StatusReport, useStatusPage } from "@/components/operations";

export default function PublicPage() {
  const { id } = useParams<{ id: string }>();
  const { page, error } = useStatusPage(id);
  return (
    <div className="ops-public stack">
      {page ? (
        <>
          <h1>
            {page.name} <span className="muted">/ Status</span>
          </h1>
          <StatusReport status={page} />
        </>
      ) : (
        <h1>{error || "Checking service status…"}</h1>
      )}
      <div className="ops-credit">
        <Logo />
      </div>
    </div>
  );
}
