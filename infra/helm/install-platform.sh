#!/usr/bin/env bash
# Installs cluster-wide components (ingress-nginx, Datadog Agent) into an AKS cluster provisioned by infra/terraform.
set -euo pipefail

: "${RESOURCE_GROUP:?set RESOURCE_GROUP (terraform output resource_group_name)}"
: "${AKS_NAME:?set AKS_NAME (terraform output aks_name)}"
: "${INGRESS_IP:?set INGRESS_IP (terraform output ingress_public_ip)}"
: "${KV_NAME:?set KV_NAME (terraform output key_vault_name)}"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

az aks get-credentials --resource-group "$RESOURCE_GROUP" --name "$AKS_NAME" --overwrite-existing

helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx >/dev/null
helm repo add datadog https://helm.datadoghq.com >/dev/null
helm repo update >/dev/null

helm upgrade --install ingress-nginx ingress-nginx/ingress-nginx \
  --namespace ingress-nginx --create-namespace \
  -f "$HERE/ingress-nginx/values.yaml" \
  --set-string controller.service.loadBalancerIP="$INGRESS_IP" \
  --wait

kubectl create namespace datadog --dry-run=client -o yaml | kubectl apply -f -

# Streams the key from Key Vault into kubectl via stdin so it never appears in process arguments or shell history.
az keyvault secret show --vault-name "$KV_NAME" --name dd-api-key --query value -o tsv \
  | kubectl -n datadog create secret generic datadog-api-key --from-file=api-key=/dev/stdin \
      --dry-run=client -o yaml \
  | kubectl apply -f -

dd_version_args=()
if [[ -n "${DATADOG_CHART_VERSION:-}" ]]; then
  dd_version_args=(--version "$DATADOG_CHART_VERSION")
fi

helm upgrade --install datadog datadog/datadog \
  --namespace datadog \
  ${dd_version_args[@]+"${dd_version_args[@]}"} \
  -f "$HERE/datadog/values.yaml" \
  --wait

echo "Platform components installed. Ingress IP: $INGRESS_IP"
