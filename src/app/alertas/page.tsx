import { connection } from "next/server";
import { PainelAlertas } from "@/components/PainelAlertas";
import { lerConfig, REGRAS } from "@/lib/alertas/config";
import { statusGrok } from "@/lib/alertas/grok";
import { incidentes, regrasAtivas, statusMotor } from "@/lib/alertas/motor";
import { statusSlack } from "@/lib/alertas/slack";
import { mensagemIncidente, mensagemResumo, thread } from "@/lib/alertas/mensagens";
import type { ExemploSlack } from "@/components/PreviaSlack";

function exemplos(url: string): ExemploSlack[] {
  const agora = Date.now();
  const ha = (min: number) => new Date(agora - min * 60_000).toISOString();
  const geral = mensagemIncidente(
    {
      severidade: "critico",
      titulo: "Problema geral de EDI: 7 de 18 subadquirentes (39%)",
      detalhe: "Subadquirente A (erro de layout), Subadquirente B, Subadquirente C, Subadquirente D e mais 3",
      contexto: "Todos os atrasos são de EDI de vendas e começaram juntos: aponta para a origem (SFTP ou adquirente). Olhar a pasta SFTP primeiro.",
      abertoEm: ha(32),
      nomeRegra: "Problema geral",
    },
    url,
    "<!subteam^S0PLANTAO>",
    agora,
  );
  const edi = mensagemIncidente(
    {
      severidade: "alto",
      titulo: "2 EDIs não chegaram no horário",
      detalhe: "Subadquirente B EDI_VENDAS (2 h 41 min de atraso), Subadquirente F EDI_FINANC (2 h 05 min de atraso)",
      abertoEm: ha(161),
      nomeRegra: "EDI não chegou",
    },
    url,
    "",
    agora,
  );
  const cert = mensagemIncidente(
    {
      severidade: "alto",
      titulo: "Certificado mTLS vence em 7 dias",
      detalhe: "Gere chave e CSR novos e peça a renovação ao suporte (suporte@movingpay.com.br).",
      abertoEm: ha(5),
      nomeRegra: "Certificado mTLS",
    },
    url,
    "",
    agora,
  );
  const resumo = mensagemResumo(
    {
      data: new Date(agora).toISOString().slice(0, 10),
      textoGrok: "Noite tranquila: 3 incidentes resolvidos, todos de EDI que chegou até 07:10. Segue aberto o certificado mTLS, que vence em 7 dias.",
      abertos: [{ severidade: "alto", titulo: "Certificado mTLS vence em 7 dias", abertoEm: ha(600) }],
      resolvidos: ["2 EDIs não chegaram no horário", "Fila travada: 1 arquivo", "Banco réplica · ebdb sem resposta"],
      erros: 4,
      urlPainel: url,
    },
    agora,
  );
  return [
    { id: "geral", nome: "Problema geral", blocos: geral.blocos ?? [], respostas: [thread.reconhecido("Leonardo"), thread.atualizacao("Problema geral de EDI: 8 de 18 subadquirentes (44%)", "Subadquirente A, Subadquirente B, Subadquirente C e mais 5")] },
    { id: "edi", nome: "EDI não chegou", blocos: edi.blocos ?? [], respostas: [thread.grok("O EDI de vendas desses dois chega pelo mesmo adquirente; conferir se o arquivo foi gerado na origem."), thread.resolvido(174)] },
    { id: "cert", nome: "Certificado", blocos: cert.blocos ?? [], respostas: [] },
    { id: "resumo", nome: "Resumo da manhã", blocos: resumo.blocos ?? [], respostas: [] },
  ];
}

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
      exemplos={exemplos(config.urlPainel)}
    />
  );
}
