import { cookies } from "next/headers";
import { storagePending } from "@/lib/hosted";
import Dashboard from "@/components/dashboard";

export default async function Home() {
  const pending = storagePending();
  const session = (await cookies()).get("relay_session")?.value;
  const localGuest =
    !process.env.VERCEL &&
    !process.env.DATABASE_URL &&
    process.env.RELAY_DEMO !== "false";
  // This only selects the initial screen. API routes authenticate every request.
  const signedOut =
    !pending && (session === "out" || (!session && !localGuest));
  return <Dashboard sample={pending} pending={pending} signedOut={signedOut} />;
}
