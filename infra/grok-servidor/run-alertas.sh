#!/usr/bin/env bash
# Alertas do DataBridge (cron a cada 2 min). Custo de IA ZERO quando não há nada pendente:
#   1) GET /api/v1/alertas/pendentes no DataBridge -> agente/entrada/alertas.json (mascarado)
#   2) sem incidente novo e sem resumo pendente: registra e sai (o grok não é chamado)
#   3) com pendência: o Grok lê alertas.json e escreve saida/alertas.json (contexto curto; sem executar nada)
#   4) este script valida e envia: POST /api/v1/alertas/contexto (cada incidente) e /api/v1/alertas/resumo
# Quem decide e manda o alerta no Slack é o DataBridge; aqui só entra o texto do Grok.
# Opções: --forcar-agente (chama o grok mesmo sem pendência, para teste)
set -Eeuo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
iniciar alertas
FORCAR=0
[[ "${1:-}" == "--forcar-agente" ]] && FORCAR=1

DB_URL="${DATABRIDGE_URL:-http://127.0.0.1:8095}"
[[ -n "${DATABRIDGE_TOKEN_GROK:-}" ]] || abortar "$E_COLETA" "DATABRIDGE_TOKEN_GROK vazio no .env"

entrada="$GS_AGENTE/entrada/alertas.json"
saida="$GS_AGENTE/saida/alertas.json"
bruto="$(mktemp)"
trap 'rm -f "$bruto"' EXIT

curl -fsS -m 20 -H "Authorization: Bearer $DATABRIDGE_TOKEN_GROK" "$DB_URL/api/v1/alertas/pendentes" >"$bruto" ||
  abortar "$E_COLETA" "DataBridge não respondeu em $DB_URL/api/v1/alertas/pendentes"
jq -e '.ok == true' "$bruto" >/dev/null || abortar "$E_COLETA" "resposta inesperada do DataBridge"
python3 "$GS_PY/mascarar.py" <"$bruto" >"$entrada"
jq -e . "$entrada" >/dev/null || cp "$bruto" "$entrada" # se a máscara quebrar o JSON, usa o original (o DataBridge não manda dado de cliente)

n="$(jq '.incidentes | length' "$entrada")"
tem_resumo="$(jq -r 'if .resumo then "sim" else "nao" end' "$entrada")"
GS_RESUMO="incidentes=$n resumo=$tem_resumo"
GS_RESUMO_JSON="\"incidentes\":$n,\"resumo\":\"$tem_resumo\""
if [[ $n -eq 0 && "$tem_resumo" == "nao" && $FORCAR -eq 0 ]]; then
  exit 0
fi

rm -f "$saida"
if ! rodar_grok "$GS_RAIZ/prompts/alertas.md" "${GROK_MAX_TURNOS_ALERTAS:-6}" "${GROK_TIMEOUT_ALERTAS_S:-180}" \
  >"$GS_LOGS/grok-alertas-ultimo.json" 2>>"$GS_LOGS/grok-alertas.err" || ! jq -e . "$saida" >/dev/null 2>&1; then
  log "grok indisponível ou saída inválida; o DataBridge segue sem contexto (o resumo sai sozinho em 15 min)"
  enviar_log aviso "" "alertas: grok sem saída válida ($n incidente(s), resumo=$tem_resumo)"
  exit 1
fi

enviados=0
falhas=0
# só aceita chaves que vieram na entrada; texto limpo e curto
while IFS= read -r item; do
  chave="$(jq -r '.chave' <<<"$item")"
  texto="$(jq -r '.texto' <<<"$item" | tr -s '[:space:]' ' ' | cut -c1-600)"
  jq -e --arg c "$chave" '.incidentes | any(.chave == $c)' "$entrada" >/dev/null || continue
  [[ -n "${texto// /}" ]] || continue
  codigo="$(jq -n --arg c "$chave" --arg t "$texto" '{chave:$c, texto:$t}' |
    curl -sS -m 20 -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $DATABRIDGE_TOKEN_GROK" \
      -H 'Content-Type: application/json' -d @- "$DB_URL/api/v1/alertas/contexto" || echo 000)"
  if [[ "$codigo" == 200 || "$codigo" == 409 ]]; then enviados=$((enviados + 1)); else falhas=$((falhas + 1)); fi
done < <(jq -c '.contextos // [] | .[] | select(.chave and .texto)' "$saida")

resumo_ok="nao"
if [[ "$tem_resumo" == "sim" ]]; then
  texto="$(jq -r '.resumo // empty' "$saida" | cut -c1-1400)"
  if [[ -n "${texto// /}" ]]; then
    codigo="$(jq -n --arg t "$texto" '{texto:$t}' |
      curl -sS -m 20 -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $DATABRIDGE_TOKEN_GROK" \
        -H 'Content-Type: application/json' -d @- "$DB_URL/api/v1/alertas/resumo" || echo 000)"
    [[ "$codigo" == 200 || "$codigo" == 409 ]] && resumo_ok="sim" || falhas=$((falhas + 1))
  fi
fi

log "contextos enviados=$enviados falhas=$falhas resumo=$resumo_ok"
enviar_log "$([[ $falhas -eq 0 ]] && echo info || echo aviso)" "" "alertas: $enviados contexto(s), resumo=$resumo_ok, falhas=$falhas"
GS_RESUMO="incidentes=$n contextos=$enviados resumo=$resumo_ok falhas=$falhas"
GS_RESUMO_JSON="\"incidentes\":$n,\"contextos\":$enviados,\"resumo\":\"$resumo_ok\",\"falhas\":$falhas"
[[ $falhas -eq 0 ]]
