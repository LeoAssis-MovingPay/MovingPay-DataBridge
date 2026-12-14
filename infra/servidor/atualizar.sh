#!/usr/bin/env bash
# Atualiza o DataBridge quando a main do GitHub muda. Roda pelo timer databridge-atualizar (a cada 5 min).
#   sudo /home/administrador/docker/MovingPay-DataBridge/infra/servidor/atualizar.sh            # só se tiver commit novo
#   sudo /home/administrador/docker/MovingPay-DataBridge/infra/servidor/atualizar.sh --forcar   # reconstrói mesmo sem commit novo
#
# Ordem: busca a main -> testa o commit novo (build do Next, que confere os tipos) num build à parte
# -> sobe a imagem nova -> confere se responde. Se o build falha, nada muda no ar. Se não responde
# depois de subir, volta ao commit anterior. (O app não guarda dados, então não há backup.)
set -Eeuo pipefail

DIR="${DATABRIDGE_DIR:-/home/administrador/docker/MovingPay-DataBridge}"
RAMO="${DATABRIDGE_RAMO:-main}"
ESTADO="${DATABRIDGE_ESTADO:-/var/lib/movingpay-databridge}"
URL_TESTE="${DATABRIDGE_URL_TESTE:-http://30.0.10.201:8095/api/health}"
COMPOSE=(docker compose -f docker-compose.yml -f infra/servidor/docker-compose.servidor.yml)

log() { echo "[$(date '+%F %T')] $*"; }

mkdir -p "$ESTADO"
exec 9>"$ESTADO/atualizar.lock"
flock -n 9 || { log "outra atualização em andamento, saindo"; exit 0; }

cd "$DIR"
git fetch --quiet origin "$RAMO"
# Compara com o que está NO AR (não com a pasta): um `git pull` manual não pode esconder um commit novo.
atual="$(cat "$ESTADO/no-ar" 2>/dev/null || git rev-parse HEAD)"
novo="$(git rev-parse "origin/$RAMO")"

if [[ "${1:-}" != "--forcar" ]]; then
  [[ "$atual" == "$novo" ]] && exit 0
  if [[ -f "$ESTADO/falhou" && "$(cat "$ESTADO/falhou")" == "$novo" ]]; then
    exit 0 # este commit já falhou; espera o próximo push
  fi
fi

if ! git diff --quiet || ! git diff --cached --quiet; then
  log "ERRO: há alterações locais em $DIR (o servidor não deve ser editado à mão). Nada feito."
  exit 1
fi

log "atualizando ${atual:0:7} -> ${novo:0:7}"
git -c advice.detachedHead=false checkout --quiet --detach "$novo"

voltar() {
  log "voltando para ${atual:0:7}"
  git -c advice.detachedHead=false checkout --quiet --detach "$atual"
}

log "testando (build do Next + tipos)..."
if ! docker build --quiet --target builder -t movingpay-databridge-verifica . >/dev/null; then
  log "ERRO: o commit ${novo:0:7} não passou no build. Continua no ar a versão ${atual:0:7}."
  echo "$novo" >"$ESTADO/falhou"
  voltar
  exit 1
fi

log "subindo imagem nova..."
export GIT_COMMIT="$(git rev-parse --short HEAD)"
mkdir -p dados && chown 1000:1000 dados   # volume dos alertas (usuário node do container)
if ! "${COMPOSE[@]}" up -d --build --remove-orphans; then
  log "ERRO ao subir ${novo:0:7}."
  echo "$novo" >"$ESTADO/falhou"
  voltar
  "${COMPOSE[@]}" up -d --build --remove-orphans || true
  exit 1
fi

for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null "$URL_TESTE"; then
    log "ok: no ar com ${novo:0:7}"
    rm -f "$ESTADO/falhou"
    echo "$novo" >"$ESTADO/no-ar"
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 2
done

log "ERRO: não respondeu em $URL_TESTE depois de subir ${novo:0:7}."
"${COMPOSE[@]}" logs --tail 40 app || true
echo "$novo" >"$ESTADO/falhou"
voltar
"${COMPOSE[@]}" up -d --build --remove-orphans || true
exit 1
