import { storagePending } from "@/lib/hosted";
import Dashboard from "@/components/dashboard";

export default function Demo() {
  return <Dashboard sample pending={storagePending()} />;
}
