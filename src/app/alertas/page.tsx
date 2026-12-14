import { connection } from "next/server";
import { PainelAlertas } from "@/components/PainelAlertas";
import { lerConfig, REGRAS } from "@/lib/alertas/config";
import { statusGrok } from "@/lib/alertas/grok";
import { incidentes, regrasAtivas, statusMotor } from "@/lib/alertas/motor";
import { statusSlack } from "@/lib/alertas/slack";

export const metadata = {
  title: "Alertas — MovingPay DataBridge",
};

export default async function AlertasPage() {
  await connection();
  const config = lerConfig();
  return (
    <PainelAlertas
      config={config}
      regras={REGRAS}
      incidentes={incidentes()}
      status={{ slack: statusSlack(), grok: statusGrok(), motor: statusMotor(), regrasAtivas: regrasAtivas(config) }}
    />
  );
}
