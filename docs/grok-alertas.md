# Grok Bot ⇄ DataBridge: contexto dos alertas e resumo da manhã

O DataBridge decide **quando** avisar (regras) e manda os alertas no Slack sozinho. O Grok Bot do servidor só
**escreve texto**: 2 frases de provável causa para cada incidente novo e o resumo da manhã. O alerta nunca espera o
Grok: o contexto chega depois, como resposta na thread do Slack.

## Acesso

- Base: `http://30.0.10.201:8095` (no próprio servidor) ou `https://databridge.movingpay.corp`.
- Todo pedido leva `Authorization: Bearer <DATABRIDGE_TOKEN_GROK>` (o mesmo valor do `.env` do DataBridge).
- Respostas em JSON, sempre com `ok`.

## Ciclo (a cada 1 minuto)

1. `GET /api/v1/alertas/pendentes`
2. Para cada item de `incidentes`: escrever o texto e enviar `POST /api/v1/alertas/contexto`.
3. Se `resumo` não for `null`: escrever o resumo e enviar `POST /api/v1/alertas/resumo`.
4. Nada pendente: não fazer nada. Cada incidente pede contexto uma vez só; depois de respondido ele sai da lista.

### `GET /api/v1/alertas/pendentes`

```json
{
  "ok": true,
  "instrucoes": "Para cada incidente, escreva no máximo 2 frases…",
  "incidentes": [
    {
      "chave": "geral",
      "regra": "geral",
      "severidade": "critico",
      "titulo": "Problema geral de EDI: 7 de 18 subadquirentes (39%)",
      "detalhe": "Sub A (erro de layout), Sub B, …",
      "abertoEm": "2026-12-14T11:10:00.000Z"
    }
  ],
  "resumo": { "data": "2026-12-14", "fatos": "Abertos agora (1): …\nResolvidos nas últimas 24 h (3): …\nErros no log nas últimas 24 h: 12" },
  "log": [{ "em": "2026-12-14T11:09:58.000Z", "nivel": "erro", "origem": "banco · réplica", "mensagem": "ETIMEDOUT…" }]
}
```

### `POST /api/v1/alertas/contexto`

```json
{ "chave": "geral", "texto": "Todos os atrasos são de EDI de vendas e começaram juntos: aponta para a origem (SFTP/adquirente). Olhar a pasta SFTP do adquirente primeiro." }
```

`409` = o incidente já foi resolvido; pode ignorar.

### `POST /api/v1/alertas/resumo`

```json
{ "texto": "Noite tranquila: 3 incidentes resolvidos, todos de atraso de EDI que chegou até 07:10. Segue aberto o certificado mTLS, que vence em 7 dias." }
```

Se o resumo não chegar em 15 minutos, o DataBridge manda os fatos sem o texto do Grok.

## Regras do texto

- Português do Brasil, sem markdown e sem emoji.
- Incidente: no máximo 2 frases (causa mais provável + o que olhar primeiro). Resumo: até 4 frases.
- Só com base em `titulo`, `detalhe`, `fatos` e `log`. Se não der para saber, dizer isso, sem inventar.
- Não buscar nem mandar dados de cliente (EC, CPF/CNPJ de EC, valores de transação).
