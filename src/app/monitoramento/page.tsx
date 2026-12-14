import { connection } from "next/server";
import { PainelMonitoramento } from "@/components/PainelMonitoramento";
import { verificarSaude } from "@/lib/saude";

export const metadata = {
  title: "Monitoramento — MovingPay DataBridge",
};

export default async function MonitoramentoPage() {
  await connection();
  const saude = await verificarSaude();
  return <PainelMonitoramento inicial={saude} />;
}
