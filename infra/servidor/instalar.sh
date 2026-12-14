#!/usr/bin/env bash
# Instala o MovingPay DataBridge num servidor Linux com Docker, já com atualização automática pelo GitHub e nginx.
# Rode como root (ou com sudo). Pode rodar quantas vezes precisar; ele para e explica o que falta.
#
#   sudo bash /home/administrador/docker/MovingPay-DataBridge/infra/servidor/instalar.sh
#
# Variáveis opcionais (antes do "bash"): DATABRIDGE_DIR, DATABRIDGE_REPO, DATABRIDGE_PORTA, DATABRIDGE_DNS
set -Eeuo pipefail

REPO="${DATABRIDGE_REPO:-LeoAssis-MovingPay/MovingPay-DataBridge}"
DIR="${DATABRIDGE_DIR:-/home/administrador/docker/MovingPay-DataBridge}"
PORTA="${DATABRIDGE_PORTA:-8095}"
DNS="${DATABRIDGE_DNS:-databridge.movingpay.corp}"
IP="${DATABRIDGE_IP:-30.0.10.201}"
PROXY="${DATABRIDGE_PROXY:-/home/administrador/docker/proxy}"
UNIDADES=/etc/systemd/system

ok() { echo -e "\e[32m✔\e[0m $*"; }
aviso() { echo -e "\e[33m! $*\e[0m"; }
passo() { echo -e "\n\e[1;33m▶ $*\e[0m"; }
erro() { echo -e "\e[31m✘ $*\e[0m" >&2; exit 1; }
valor() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- | tr -d '"'"'"; }

[[ $EUID -eq 0 ]] || erro "Rode como root: sudo bash $0"

passo "1/7 Conferindo o servidor"
command -v docker >/dev/null || erro "Docker não instalado (curl -fsSL https://get.docker.com | sh)"
docker compose version >/dev/null 2>&1 || erro "Falta o plugin 'docker compose'"
command -v git >/dev/null || apt-get install -y git >/dev/null
command -v curl >/dev/null || apt-get install -y curl >/dev/null
command -v flock >/dev/null || apt-get install -y util-linux >/dev/null
ok "$(docker --version) · $(docker compose version --short)"
if ss -ltn "( sport = :$PORTA )" 2>/dev/null | grep -q LISTEN && [[ ! -f "$DIR/.env" ]]; then
  erro "A porta $PORTA já está em uso neste servidor. Rode de novo com DATABRIDGE_PORTA=<outra>"
fi

passo "2/7 Código ($REPO)"
if [[ -d "$DIR/.git" ]]; then
  ok "já clonado em $DIR"
else
  CHAVE=/root/.ssh/databridge_deploy
  if [[ ! -f $CHAVE ]]; then
    mkdir -p /root/.ssh && chmod 700 /root/.ssh
    ssh-keygen -q -t ed25519 -N "" -C "databridge-servidor" -f "$CHAVE"
  fi
  grep -q "Host github-databridge" /root/.ssh/config 2>/dev/null || cat >>/root/.ssh/config <<CFG
Host github-databridge
  HostName github.com
  User git
  IdentityFile $CHAVE
  IdentitiesOnly yes
  StrictHostKeyChecking accept-new
CFG
  if ! git ls-remote "github-databridge:$REPO.git" >/dev/null 2>&1; then
    echo
    echo "O repositório é privado. Cadastre esta chave no GitHub:"
    echo "  github.com/$REPO → Settings → Deploy keys → Add deploy key (SEM 'Allow write access')"
    echo
    cat "$CHAVE.pub"
    echo
    erro "Depois de cadastrar, rode o mesmo comando de novo."
  fi
  mkdir -p "$(dirname "$DIR")"
  git clone --quiet "github-databridge:$REPO.git" "$DIR"
  ok "clonado com a deploy key"
fi
cd "$DIR"
git config core.fileMode false
chmod +x infra/servidor/*.sh

passo "3/7 Configuração (.env e certificados)"
if [[ ! -f .env ]]; then
  sed -e "s/^AUTH_SECRET=.*/AUTH_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')/" \
      -e "s/^DATABRIDGE_PORTA=.*/DATABRIDGE_PORTA=$PORTA\nDATABRIDGE_IP=$IP/" \
      -e "s#databridge.movingpay.corp#$DNS#g" \
      infra/servidor/env.example >.env
  chmod 600 .env
  erro ".env criado em $DIR/.env. Preencha os campos PREENCHER (nano $DIR/.env) e rode este comando de novo."
fi
chmod 600 .env
grep -q "PREENCHER" .env && erro "Ainda há campos PREENCHER em $DIR/.env. Preencha e rode de novo."
ok ".env completo"
mkdir -p certs dados
chown 1000:1000 dados
if [[ -f certs/client.pem && -f certs/client.key ]]; then
  chown -R 1000:1000 certs && chmod 700 certs && chmod 600 certs/*
  ok "certificados do mTLS em certs/"
else
  aviso "Faltam certs/client.pem e certs/client.key: o painel sobe, mas as chamadas à API do backoffice vão falhar."
fi

passo "4/7 Rede (o servidor precisa alcançar o Warpgate e o Keycloak)"
for alvo in "$(valor EDI_DB_HOST):$(valor EDI_DB_PORT)" "$(valor EDI_DB_AUTH_HOST):$(valor EDI_DB_AUTH_PORT)"; do
  h=${alvo%:*}; p=${alvo##*:}
  if timeout 5 bash -c "</dev/tcp/$h/$p" 2>/dev/null; then ok "alcança $h:$p"; else erro "Não alcança $h:$p (firewall/rota). Peça ao TI para liberar a saída deste servidor."; fi
done
ISSUER=$(valor KEYCLOAK_ISSUER)
curl -fsS -o /dev/null --max-time 10 "$ISSUER/.well-known/openid-configuration" && ok "alcança o Keycloak" || aviso "Não alcançou $ISSUER (o login vai falhar)"

passo "5/7 Build e subida no Docker (primeira vez leva alguns minutos)"
docker build --quiet --target builder -t movingpay-databridge-verifica . >/dev/null || erro "O build falhou. Nada foi para o ar."
ok "build passou"
C=(docker compose -f docker-compose.yml -f infra/servidor/docker-compose.servidor.yml)
export GIT_COMMIT="$(git rev-parse --short HEAD)"
"${C[@]}" up -d --build --remove-orphans
for _ in $(seq 1 30); do
  curl -fsS -o /dev/null "http://$IP:$PORTA/api/health" && break
  sleep 2
done
curl -fsS "http://$IP:$PORTA/api/health" >/dev/null || { "${C[@]}" logs --tail 40 app; erro "Não respondeu na porta $PORTA"; }
ok "no ar em http://$IP:$PORTA"
mkdir -p /var/lib/movingpay-databridge && git rev-parse HEAD >/var/lib/movingpay-databridge/no-ar

passo "6/7 Atualização automática (a cada 5 min)"
for f in infra/servidor/databridge-*.service infra/servidor/databridge-*.timer; do
  sed "s#/home/administrador/docker/MovingPay-DataBridge#$DIR#g" "$f" >"$UNIDADES/$(basename "$f")"
done
cat >/etc/default/movingpay-databridge <<CFG
DATABRIDGE_DIR=$DIR
DATABRIDGE_URL_TESTE=http://$IP:$PORTA/api/health
CFG
systemctl daemon-reload
systemctl enable --now databridge-atualizar.timer >/dev/null
ok "timer: $(systemctl list-timers 'databridge-*' --no-legend | wc -l) ativo"

passo "7/7 nginx do proxy ($DNS)"
CONF="$PROXY/conf.d/databridge.conf"
if [[ -d "$PROXY/conf.d" ]]; then
  if [[ -f $CONF ]]; then
    ok "nginx: $CONF já existe (mantido)"
  else
    sed -e "s#http://30.0.10.201:8095#http://$IP:$PORTA#" -e "s/databridge.movingpay.corp/$DNS/g" infra/nginx-empresa.conf.example >"$CONF"
    ok "nginx: criado $CONF"
  fi
  NGINX=""
  for n in $(docker ps --format '{{.Names}}'); do
    if docker inspect -f '{{range .Mounts}}{{.Source}} {{end}}' "$n" | grep -qF "$PROXY"; then NGINX=$n; break; fi
  done
  if [[ -z $NGINX ]]; then
    aviso "Não achei o container do nginx que usa $PROXY. Recarregue ele à mão: docker exec <nginx> nginx -s reload"
  elif docker exec "$NGINX" nginx -t 2>/dev/null; then
    docker exec "$NGINX" nginx -s reload
    ok "nginx ($NGINX): $DNS -> $IP:$PORTA (recarregado)"
  else
    mv "$CONF" "$CONF.erro"
    docker exec "$NGINX" nginx -t || true
    erro "nginx -t falhou com o site novo; renomeei para $CONF.erro. Veja a mensagem acima."
  fi
else
  aviso "Não achei $PROXY/conf.d. Use infra/nginx-empresa.conf.example no nginx da empresa."
fi
echo
echo "Falta o Keycloak: no client $(valor KEYCLOAK_ID), Valid redirect URIs: $(valor AUTH_URL)/api/auth/callback/keycloak"
echo "(DNS não precisa: o *.movingpay.corp já aponta para o proxy.)"
echo
ok "Pronto! Cada push na main entra no ar sozinho em até 5 minutos (se o build passar)."
echo "   Acompanhar: journalctl -u databridge-atualizar -f"
