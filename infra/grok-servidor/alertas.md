# Tarefa: contexto dos alertas do DataBridge

Leia `entrada/alertas.json`. Ele vem do **DataBridge** (monitor de arquivos EDI, bancos via Warpgate, API Backoffice com mTLS
e certificado). As **regras do DataBridge já decidiram** o alerta e já avisaram o grupo no Slack; você só escreve o texto
que ajuda quem vai olhar.

O arquivo tem:
- `instrucoes`: o que o DataBridge espera do texto.
- `incidentes`: cada um com `chave`, `regra`, `severidade`, `titulo`, `detalhe`, `abertoEm`.
- `resumo`: `null`, ou `{ data, fatos }` quando é a hora do resumo da manhã.
- `log`: os últimos avisos e erros do DataBridge (`em`, `nivel`, `origem`, `mensagem`).

## O que escrever

Escreva **só** `saida/alertas.json`, exatamente neste formato:

```json
{
  "contextos": [ { "chave": "<a mesma chave do incidente>", "texto": "<no máximo 2 frases>" } ],
  "resumo": "<até 4 frases, ou null se resumo veio null>"
}
```

- Um item em `contextos` para **cada** incidente da entrada, com a **mesma** `chave`.
- `texto`: causa mais provável + o que olhar primeiro, usando só `titulo`, `detalhe` e `log`. Exemplos de raciocínio:
  vários subadquirentes atrasados ao mesmo tempo apontam para a origem (SFTP/adquirente) e não para um subadquirente;
  `ETIMEDOUT`/`access denied` no log de banco apontam para Warpgate/rede; "certificado" aponta para renovar o mTLS.
- `resumo`: a partir de `resumo.fatos`, o que aconteceu desde ontem e o que segue aberto, em tom de passagem de turno.
- Português do Brasil, frases curtas, **sem markdown e sem emoji** dentro dos textos.
- Se os dados não bastam para apontar uma causa, diga isso ("Sem sinal claro no log; conferir …") em vez de inventar.

## Não faça

- Não invente incidentes nem chaves; não repita o título como se fosse a causa.
- Não cite pessoas, e-mails, telefones, CPF/CNPJ, IPs, tokens ou valores de transação.
- Não recomende reiniciar, apagar ou alterar nada por conta própria: no máximo sugira o que o Leo deve conferir.
- Não escreva nenhum outro arquivo.
