resource "azurerm_public_ip" "egress" {
  name                = "pip-healthweb-egress"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  allocation_method   = "Static"
  sku                 = "Standard"
  tags                = local.common_tags
}

resource "azurerm_public_ip" "ingress" {
  name                = "pip-healthweb-ingress"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  allocation_method   = "Static"
  sku                 = "Standard"
  # Gives the site a stable name: <label>.<region>.cloudapp.azure.com
  domain_name_label = var.ingress_dns_label
  tags              = local.common_tags
}

resource "azurerm_user_assigned_identity" "aks_control_plane" {
  name                = "id-healthweb-aks"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  tags                = local.common_tags
}

# Needed so AKS can attach the BYO egress and ingress public IPs in this resource group.
resource "azurerm_role_assignment" "aks_network_contributor" {
  scope                = azurerm_resource_group.main.id
  role_definition_name = "Network Contributor"
  principal_id         = azurerm_user_assigned_identity.aks_control_plane.principal_id
}

resource "azurerm_user_assigned_identity" "workload" {
  name                = "id-healthweb-workload"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  tags                = local.common_tags
}

locals {
  workload_service_accounts = {
    for pair in flatten([
      for ns in var.k8s_namespaces : [
        for sa in ["healthweb", "healthweb-db-init"] : { key = "${ns}-${sa}", namespace = ns, sa = sa }
      ]
    ]) : pair.key => pair
  }
}

resource "azurerm_federated_identity_credential" "workload" {
  for_each            = local.workload_service_accounts
  name                = "k8s-${each.key}"
  resource_group_name = azurerm_resource_group.main.name
  parent_id           = azurerm_user_assigned_identity.workload.id
  audience            = ["api://AzureADTokenExchange"]
  issuer              = azurerm_kubernetes_cluster.main.oidc_issuer_url
  subject             = "system:serviceaccount:${each.value.namespace}:${each.value.sa}"
}

resource "azurerm_user_assigned_identity" "github_deployer" {
  count               = var.github_repository == null ? 0 : 1
  name                = "id-healthweb-github-deployer"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  tags                = local.common_tags
}

resource "azurerm_federated_identity_credential" "github_deployer" {
  count               = var.github_repository == null ? 0 : 1
  name                = "github-main"
  resource_group_name = azurerm_resource_group.main.name
  parent_id           = azurerm_user_assigned_identity.github_deployer[0].id
  audience            = ["api://AzureADTokenExchange"]
  issuer              = "https://token.actions.githubusercontent.com"
  subject             = coalesce(var.github_oidc_subject, "repo:${var.github_repository}:ref:refs/heads/main")
}
