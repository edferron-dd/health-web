resource "random_password" "sql_admin" {
  length           = 32
  special          = true
  override_special = "!#%*+-_"
  min_upper        = 2
  min_lower        = 2
  min_numeric      = 2
  min_special      = 2
}

resource "azurerm_mssql_server" "main" {
  name                          = local.sql_server_name
  resource_group_name           = azurerm_resource_group.main.name
  location                      = coalesce(var.sql_location, azurerm_resource_group.main.location)
  version                       = "12.0"
  administrator_login           = var.sql_admin_login
  administrator_login_password  = random_password.sql_admin.result
  minimum_tls_version           = "1.2"
  public_network_access_enabled = true
  tags                          = local.common_tags
}

resource "azurerm_mssql_database" "healthweb" {
  name      = local.sql_database_name
  server_id = azurerm_mssql_server.main.id
  sku_name  = var.sql_database_sku
  tags      = local.common_tags
}

# Traffic from AKS leaves through the static egress IP, so this is the only rule the cluster needs.
resource "azurerm_mssql_firewall_rule" "aks_egress" {
  name             = "aks-egress"
  server_id        = azurerm_mssql_server.main.id
  start_ip_address = azurerm_public_ip.egress.ip_address
  end_ip_address   = azurerm_public_ip.egress.ip_address
}

resource "azurerm_mssql_firewall_rule" "client" {
  for_each         = var.sql_client_ips
  name             = each.key
  server_id        = azurerm_mssql_server.main.id
  start_ip_address = each.value
  end_ip_address   = each.value
}
