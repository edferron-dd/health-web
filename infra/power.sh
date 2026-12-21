#!/usr/bin/env bash
# Pause, resume, or rebuild the HealthWeb Azure environment to save cost. See infra/COST.md.
#
#   infra/power.sh status                    show what is running and what it costs
#   infra/power.sh down [--keep-sql]         stop AKS (nodes deallocated), scale SQL to Basic
#   infra/power.sh down --delete-cluster     also delete the AKS cluster (Terraform); keeps IPs, ACR, Key Vault, SQL
#   infra/power.sh up                        start AKS, scale SQL back to S0, wait for pods, smoke-check the site
#   infra/power.sh rebuild [--yes]           terraform apply + platform install + deploy-dev workflow
#
# down schedules a Datadog downtime on the HealthWeb monitors; up and rebuild cancel it once the site is
# back. Needs DD_API_KEY (or TF_VAR_datadog_api_key) and DD_APP_KEY; --no-downtime skips this.
# Works with macOS bash 3.2. Needs az and jq; rebuild also needs terraform, helm, kubectl, gh.
set -euo pipefail

RG="${RESOURCE_GROUP:-healthweb-ferron-rg}"
AKS="${AKS_NAME:-aks-healthweb-dev}"
SUBSCRIPTION="${AZ_SUBSCRIPTION:-datadog-psa-sandbox}"
NS="${NAMESPACE:-healthweb-dev}"
DB="${SQL_DATABASE:-healthweb}"
INGRESS_PIP="${INGRESS_PIP:-pip-healthweb-ingress}"
# S0 must match var.sql_database_sku in infra/terraform, so Terraform sees no drift after "up".
SQL_SKU_ON="${SQL_SKU_ON:-S0}"
SQL_MAX_SIZE_ON="${SQL_MAX_SIZE_ON:-250GB}"
# Downtime targets monitors carrying all of these tags (see infra/datadog/monitors.tf).
DD_SITE="${DD_SITE:-datadoghq.com}"
DD_DOWNTIME_SCOPE="${DD_DOWNTIME_SCOPE:-env:dev}"
DD_MONITOR_TAGS="${DD_MONITOR_TAGS:-project:healthweb,env:dev}"
# Marks downtimes this script owns, so up only cancels those and never one set by hand.
DD_MARKER="[healthweb-power]"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TF_DIR="$ROOT/infra/terraform"

KEEP_SQL=false
DELETE_CLUSTER=false
YES=false
DOWNTIME=true

log()  { printf '\n==> %s\n' "$*"; }
warn() { printf 'WARN: %s\n' "$*" >&2; }
die()  { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

usage() { sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

need() { for t in "$@"; do command -v "$t" >/dev/null 2>&1 || die "'$t' is not installed"; done; }

az_ctx() {
  need az
  az account show >/dev/null 2>&1 || die "not signed in to Azure: run 'az login'"
  az account set --subscription "$SUBSCRIPTION"
}

confirm() {
  $YES && return 0
  printf '%s [y/N] ' "$1"
  read -r reply
  [[ "$reply" == "y" || "$reply" == "Y" ]] || die "cancelled"
}

aks_state() {
  az aks show -g "$RG" -n "$AKS" --query powerState.code -o tsv 2>/dev/null || echo "Missing"
}

sql_server() {
  az sql server list -g "$RG" --query "[0].name" -o tsv
}

ingress_fqdn() {
  az network public-ip show -g "$RG" -n "$INGRESS_PIP" --query dnsSettings.fqdn -o tsv 2>/dev/null || true
}

ENV_LOADED=false
load_env() {
  $ENV_LOADED && return 0
  ENV_LOADED=true
  local f
  for f in "$ROOT/.env.azure" "$ROOT/apps/.env.azure"; do
    if [[ -f "$f" ]]; then
      # shellcheck disable=SC1090
      source "$f"
      return 0
    fi
  done
}

# The Datadog org follows the DD_ORG repository variable (see infra/README.md, "Switching Datadog orgs"),
# unless DD_ORG is set in the shell or .env.azure. For org X, DD_API_KEY_X and DD_APP_KEY_X replace
# DD_API_KEY and DD_APP_KEY.
DD_ORG_RESOLVED=false
resolve_dd_org() {
  $DD_ORG_RESOLVED && return 0
  DD_ORG_RESOLVED=true
  load_env
  if [[ -z "${DD_ORG+x}" ]] && command -v gh >/dev/null 2>&1; then
    DD_ORG="$(cd "$ROOT" && gh variable get DD_ORG 2>/dev/null || true)"
  fi
  DD_ORG="${DD_ORG:-}"
  [[ -z "$DD_ORG" ]] && return 0
  [[ "$DD_ORG" =~ ^[A-Z0-9_]+$ ]] || die "DD_ORG must be upper-case letters, digits or _ (got '$DD_ORG')"
  local api="DD_API_KEY_$DD_ORG" app="DD_APP_KEY_$DD_ORG"
  DD_API_KEY="${!api:-}"
  DD_APP_KEY="${!app:-}"
  echo "Datadog org: $DD_ORG"
}

# Terraform needs the API keys and subscription even for a targeted destroy.
tf_env() {
  need terraform
  load_env
  resolve_dd_org
  # Key Vault's dd-api-key (read by install-platform.sh) follows the selected org.
  if [[ -n "$DD_ORG" ]]; then
    [[ -n "${DD_API_KEY:-}" ]] || die "DD_ORG=$DD_ORG but DD_API_KEY_$DD_ORG is not set (put it in .env.azure)"
    export TF_VAR_datadog_api_key="$DD_API_KEY"
  fi
  [[ -n "${TF_VAR_anthropic_api_key:-}" && -n "${TF_VAR_datadog_api_key:-}" ]] \
    || die "TF_VAR_anthropic_api_key and TF_VAR_datadog_api_key must be set (put them in .env.azure)"
  ARM_SUBSCRIPTION_ID="$(az account show --query id -o tsv)"
  export ARM_SUBSCRIPTION_ID
  terraform -chdir="$TF_DIR" init -input=false >/dev/null
}

# Sends a Datadog API request. Keys go to curl on stdin, so they never appear in process arguments.
dd_api() {
  local method="$1" path="$2" body="${3:-}"
  local args=(-sS -f -X "$method" "https://api.$DD_SITE$path" -K -)
  [[ -n "$body" ]] && args+=(-H "Content-Type: application/json" --data "$body")
  printf 'header = "DD-API-KEY: %s"\nheader = "DD-APPLICATION-KEY: %s"\n' "$DD_API_KEY" "$DD_APP_KEY" \
    | curl "${args[@]}"
}

# Returns 1 (and warns) when downtimes are disabled or the keys are missing; never fails the run.
dd_ready() {
  $DOWNTIME || return 1
  load_env
  resolve_dd_org
  local sfx=""
  [[ -n "$DD_ORG" ]] && sfx="_$DD_ORG"
  [[ -z "$DD_ORG" ]] && DD_API_KEY="${DD_API_KEY:-${TF_VAR_datadog_api_key:-}}"
  if [[ -z "${DD_API_KEY:-}" || -z "${DD_APP_KEY:-}" ]]; then
    warn "DD_API_KEY$sfx or DD_APP_KEY$sfx not set (add them to .env.azure); skipping Datadog downtime"
    return 1
  fi
}

dd_power_downtime_ids() {
  dd_api GET "/api/v2/downtime?current_only=true&page%5Blimit%5D=100" \
    | jq -r --arg m "$DD_MARKER" \
        '.data[] | select((.attributes.message // "") | contains($m))
                 | select(.attributes.status == "active" or .attributes.status == "scheduled") | .id'
}

dd_downtime_start() {
  dd_ready || return 0
  local existing body id
  if ! existing="$(dd_power_downtime_ids)"; then
    warn "could not reach the Datadog API; no downtime scheduled"
    return 0
  fi
  if [[ -n "$existing" ]]; then
    echo "Datadog downtime already active: $(echo "$existing" | tr '\n' ' ')"
    return 0
  fi
  log "Scheduling Datadog downtime on monitors tagged $DD_MONITOR_TAGS"
  body="$(jq -nc --arg scope "$DD_DOWNTIME_SCOPE" --arg tags "$DD_MONITOR_TAGS" \
    --arg msg "$DD_MARKER HealthWeb is paused to save cost (infra/power.sh down by $(whoami)). Cancelled by infra/power.sh up." \
    '{data: {type: "downtime", attributes: {
        scope: $scope,
        monitor_identifier: {monitor_tags: ($tags | split(","))},
        message: $msg,
        mute_first_recovery_notification: true}}}')"
  if id="$(dd_api POST /api/v2/downtime "$body" | jq -r '.data.id')"; then
    echo "Datadog downtime $id is active (no end time; up or rebuild cancels it)"
  else
    warn "could not create the Datadog downtime; monitors may alert while the cluster is down"
  fi
}

dd_downtime_cancel() {
  dd_ready || return 0
  local ids id
  if ! ids="$(dd_power_downtime_ids)"; then
    warn "could not reach the Datadog API; cancel the '$DD_MARKER' downtime by hand"
    return 0
  fi
  [[ -n "$ids" ]] || { echo "No Datadog downtime from this script to cancel"; return 0; }
  log "Cancelling Datadog downtime"
  for id in $ids; do
    if dd_api DELETE "/api/v2/downtime/$id" >/dev/null; then
      echo "Cancelled downtime $id"
    else
      warn "could not cancel downtime $id; cancel it in Datadog"
    fi
  done
}

sql_scale_down() {
  local server bytes
  server="$(sql_server)"
  [[ -n "$server" ]] || { warn "no SQL server in $RG, skipping"; return; }
  if [[ "$(az sql db show -g "$RG" -s "$server" -n "$DB" --query currentServiceObjectiveName -o tsv)" == "Basic" ]]; then
    echo "SQL $server/$DB is already Basic"
    return
  fi
  # Basic caps the database at 2 GB; refuse rather than fail half-way.
  bytes="$(az sql db list-usages -g "$RG" -s "$server" -n "$DB" --query "[?name=='database_size'].currentValue | [0]" -o tsv)"
  if [[ -n "$bytes" ]] && (( ${bytes%.*} > 1800000000 )); then
    warn "database uses ${bytes%.*} bytes, too close to Basic's 2 GB limit; leaving it on $SQL_SKU_ON"
    return
  fi
  log "Scaling SQL $server/$DB to Basic"
  az sql db update -g "$RG" -s "$server" -n "$DB" \
    --edition Basic --service-objective Basic --max-size 2GB -o none
}

sql_scale_up() {
  local server current
  server="$(sql_server)"
  [[ -n "$server" ]] || { warn "no SQL server in $RG, skipping"; return; }
  current="$(az sql db show -g "$RG" -s "$server" -n "$DB" --query currentServiceObjectiveName -o tsv)"
  if [[ "$current" == "$SQL_SKU_ON" ]]; then
    echo "SQL $server/$DB is already $SQL_SKU_ON"
    return
  fi
  log "Scaling SQL $server/$DB from $current to $SQL_SKU_ON"
  az sql db update -g "$RG" -s "$server" -n "$DB" \
    --edition Standard --service-objective "$SQL_SKU_ON" --max-size "$SQL_MAX_SIZE_ON" -o none
}

wait_for_workloads() {
  need kubectl
  az aks get-credentials -g "$RG" -n "$AKS" --overwrite-existing -o none
  log "Waiting for workloads to become ready"
  local ns
  for ns in ingress-nginx datadog "$NS"; do
    if kubectl get ns "$ns" >/dev/null 2>&1; then
      for r in $(kubectl -n "$ns" get deployment,daemonset -o name); do
        kubectl -n "$ns" rollout status "$r" --timeout=10m || warn "$r in $ns is not ready"
      done
    else
      warn "namespace $ns not found (run '$0 rebuild' if the platform was never installed)"
    fi
  done
}

smoke() {
  local fqdn code
  fqdn="$(ingress_fqdn)"
  [[ -n "$fqdn" ]] || { warn "no ingress FQDN found"; return; }
  log "Smoke check http://$fqdn/"
  for _ in $(seq 1 30); do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://$fqdn/" || true)"
    if [[ "$code" == "200" ]]; then
      echo "Site is up: http://$fqdn/"
      return
    fi
    sleep 10
  done
  warn "http://$fqdn/ did not return 200 (last status: ${code:-none})"
}

cmd_status() {
  az_ctx
  local state server fqdn
  state="$(aks_state)"
  echo "Subscription:  $SUBSCRIPTION"
  echo "AKS $AKS:      $state"
  if [[ "$state" != "Missing" ]]; then
    az aks nodepool list -g "$RG" --cluster-name "$AKS" \
      --query "[].{pool:name,vm:vmSize,count:count,state:powerState.code}" -o table
  fi
  server="$(sql_server)"
  if [[ -n "$server" ]]; then
    echo "SQL $server/$DB: $(az sql db show -g "$RG" -s "$server" -n "$DB" --query currentServiceObjectiveName -o tsv)"
  fi
  fqdn="$(ingress_fqdn)"
  [[ -n "$fqdn" ]] && echo "Site:          http://$fqdn/"
  case "$state" in
    Running) echo "Approx cost:   ~\$450/month (see infra/COST.md)" ;;
    Stopped) echo "Approx cost:   ~\$20-35/month while stopped" ;;
    Missing) echo "Approx cost:   ~\$15-20/month with the cluster deleted" ;;
  esac
}

cmd_down() {
  az_ctx
  need jq
  local state
  state="$(aks_state)"
  # Before the stop, so the shutdown itself does not alert.
  dd_downtime_start
  if $DELETE_CLUSTER; then
    tf_env
    confirm "Delete AKS cluster $AKS (IPs, ACR, Key Vault and SQL are kept)?"
    log "Deleting AKS cluster with Terraform"
    # Destroys the cluster and what hangs off it (node pool, federated credentials, cluster role
    # assignments). 'rebuild' recreates them. The ingress and egress IPs live outside the cluster.
    terraform -chdir="$TF_DIR" destroy -input=false -auto-approve \
      -target=azurerm_kubernetes_cluster.main
  elif [[ "$state" == "Running" ]]; then
    log "Stopping AKS $AKS (deallocates all nodes; takes a few minutes)"
    az aks stop -g "$RG" -n "$AKS" -o none
  else
    echo "AKS $AKS is $state, nothing to stop"
  fi
  $KEEP_SQL || sql_scale_down
  log "Down. Bring it back with: $0 up"
}

cmd_up() {
  az_ctx
  need jq
  local state
  state="$(aks_state)"
  case "$state" in
    Missing) die "AKS $AKS does not exist; run '$0 rebuild'" ;;
    Stopped)
      log "Starting AKS $AKS (usually 5-10 minutes)"
      az aks start -g "$RG" -n "$AKS" -o none ;;
    Running) echo "AKS $AKS is already running" ;;
    *) warn "AKS $AKS is in state '$state'; trying to start it"
       az aks start -g "$RG" -n "$AKS" -o none ;;
  esac
  sql_scale_up
  wait_for_workloads
  smoke
  dd_downtime_cancel
}

cmd_rebuild() {
  az_ctx
  need helm kubectl gh jq
  tf_env

  if [[ "$(aks_state)" == "Stopped" ]]; then
    log "AKS is stopped; starting it before Terraform touches it"
    az aks start -g "$RG" -n "$AKS" -o none
  fi

  log "terraform apply (recreates anything missing, restores SQL to $SQL_SKU_ON)"
  local approve=()
  $YES && approve=(-auto-approve)
  terraform -chdir="$TF_DIR" apply -input=false ${approve[@]+"${approve[@]}"}

  local out
  out="$(terraform -chdir="$TF_DIR" output -json)"
  tfo() { jq -r --arg k "$1" '.[$k].value' <<<"$out"; }

  log "Installing cluster components (ingress-nginx, Datadog Agent)"
  RESOURCE_GROUP="$(tfo resource_group_name)" AKS_NAME="$(tfo aks_name)" \
  KV_NAME="$(tfo key_vault_name)" INGRESS_IP="$(tfo ingress_public_ip)" \
    "$ROOT/infra/helm/install-platform.sh"

  log "Triggering the deploy-dev workflow (builds images and installs the chart)"
  local before after
  before="$(gh run list --workflow deploy-dev.yml --limit 1 --json databaseId -q '.[0].databaseId' 2>/dev/null || true)"
  gh workflow run deploy-dev.yml --ref main
  for _ in $(seq 1 30); do
    after="$(gh run list --workflow deploy-dev.yml --limit 1 --json databaseId -q '.[0].databaseId')"
    [[ -n "$after" && "$after" != "$before" ]] && break
    sleep 2
  done
  [[ -n "$after" && "$after" != "$before" ]] || die "could not find the new deploy-dev run; check 'gh run list'"
  gh run watch "$after" --exit-status

  wait_for_workloads
  smoke
  dd_downtime_cancel
}

[[ $# -ge 1 ]] || usage 1
cmd="$1"; shift
while [[ $# -gt 0 ]]; do
  case "$1" in
    --keep-sql)       KEEP_SQL=true ;;
    --delete-cluster) DELETE_CLUSTER=true ;;
    --yes|-y)         YES=true ;;
    --no-downtime)    DOWNTIME=false ;;
    -h|--help)        usage ;;
    *) die "unknown option: $1" ;;
  esac
  shift
done

case "$cmd" in
  status)  cmd_status ;;
  down)    cmd_down ;;
  up)      cmd_up ;;
  rebuild) cmd_rebuild ;;
  -h|--help|help) usage ;;
  *) usage 1 ;;
esac
