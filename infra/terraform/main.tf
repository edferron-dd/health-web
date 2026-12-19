locals {
  common_tags = {
    ts_creator  = "ed.ferron@datadoghq.com"
    ts_purpose  = "demo"
    ts_industry = "healthcare"
    ts_team     = "psa"
  }

  suffix              = random_string.suffix.result
  node_resource_group = "${var.resource_group_name}-aks-nodes"
  aks_name            = "aks-healthweb-${var.env}"
  acr_name            = "acrhealthweb${local.suffix}"
  sql_server_name     = "sql-hw-${local.suffix}" # "sql-healthweb-<suffix>" is held by a failed eastus2 create
  key_vault_name      = "kv-hw-${local.suffix}"
  sql_database_name   = "healthweb"
}

resource "random_string" "suffix" {
  length  = 6
  upper   = false
  special = false
}

resource "azurerm_resource_group" "main" {
  name     = var.resource_group_name
  location = var.location
  tags     = local.common_tags

  lifecycle {
    precondition {
      condition     = data.azurerm_subscription.current.display_name == var.expected_subscription_name
      error_message = "Selected subscription is '${data.azurerm_subscription.current.display_name}', expected '${var.expected_subscription_name}'. Set ARM_SUBSCRIPTION_ID."
    }
  }
}
