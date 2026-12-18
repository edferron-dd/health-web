output "resource_group_name" {
  value = azurerm_resource_group.main.name
}

output "aks_name" {
  value = azurerm_kubernetes_cluster.main.name
}

output "aks_node_resource_group" {
  value = azurerm_kubernetes_cluster.main.node_resource_group
}

output "oidc_issuer_url" {
  value = azurerm_kubernetes_cluster.main.oidc_issuer_url
}

output "get_credentials_command" {
  value = "az aks get-credentials -g ${azurerm_resource_group.main.name} -n ${azurerm_kubernetes_cluster.main.name}"
}

output "acr_login_server" {
  value = azurerm_container_registry.main.login_server
}

output "sql_server_fqdn" {
  value = azurerm_mssql_server.main.fully_qualified_domain_name
}

output "sql_database_name" {
  value = azurerm_mssql_database.healthweb.name
}

output "sql_admin_login" {
  value = var.sql_admin_login
}

output "key_vault_name" {
  value = azurerm_key_vault.main.name
}

output "key_vault_uri" {
  value = azurerm_key_vault.main.vault_uri
}

output "tenant_id" {
  value = data.azurerm_client_config.current.tenant_id
}

output "workload_identity_client_id" {
  value = azurerm_user_assigned_identity.workload.client_id
}

output "ingress_public_ip" {
  value = azurerm_public_ip.ingress.ip_address
}

output "egress_public_ip" {
  value = azurerm_public_ip.egress.ip_address
}

output "github_deployer_client_id" {
  value = var.github_repository == null ? null : azurerm_user_assigned_identity.github_deployer[0].client_id
}

output "ingress_fqdn" {
  value = azurerm_public_ip.ingress.fqdn
}
