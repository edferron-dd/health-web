variable "subscription_id" {
  description = "Azure subscription ID. Leave null to use the ARM_SUBSCRIPTION_ID environment variable."
  type        = string
  default     = null
}

variable "expected_subscription_name" {
  description = "Guardrail: apply fails if the selected subscription has a different display name."
  type        = string
  default     = "datadog-psa-sandbox"
}

variable "location" {
  description = "Azure region for all resources."
  type        = string
  default     = "eastus2"
}

variable "sql_location" {
  description = "Region for the Azure SQL server. Null uses var.location. Set when Azure SQL provisioning is restricted in the main region for this subscription."
  type        = string
  default     = null
}

variable "resource_group_name" {
  description = "Single resource group for every Azure resource."
  type        = string
  default     = "healthweb-ferron-rg"
}

variable "env" {
  description = "Environment name used in resource names and the Kubernetes namespace."
  type        = string
  default     = "dev"
}

variable "k8s_namespaces" {
  description = "Kubernetes namespaces whose service accounts may use the workload identity."
  type        = list(string)
  default     = ["healthweb-dev"]
}

variable "system_node_vm_size" {
  type    = string
  default = "Standard_D2s_v5"
}

variable "system_node_count" {
  type    = number
  default = 1
}

variable "user_node_vm_size" {
  type    = string
  default = "Standard_D4s_v5"
}

variable "user_node_count" {
  type    = number
  default = 2
}

variable "sql_admin_login" {
  type    = string
  default = "sqladmin"
}

variable "sql_database_sku" {
  description = "Azure SQL database SKU. S0 is sufficient for the demo."
  type        = string
  default     = "S0"
}

variable "sql_client_ips" {
  description = "Optional extra client IPs (e.g. your workstation) allowed through the SQL firewall. Map of rule name to IPv4."
  type        = map(string)
  default     = {}
}

variable "anthropic_api_key" {
  description = "Anthropic API key. Stored in Key Vault; never committed. Supply via TF_VAR_anthropic_api_key."
  type        = string
  sensitive   = true
}

variable "datadog_api_key" {
  description = "Datadog API key. Stored in Key Vault; never committed. Supply via TF_VAR_datadog_api_key."
  type        = string
  sensitive   = true
}

variable "github_repository" {
  description = "owner/repo allowed to deploy via GitHub OIDC. Null disables the GitHub deployer identity."
  type        = string
  default     = null
}

variable "github_oidc_subject" {
  description = "Exact OIDC subject GitHub presents for pushes to main. Null uses repo:<github_repository>:ref:refs/heads/main. Repos on GitHub's immutable-ID subject format present repo:<owner>@<owner_id>/<repo>@<repo_id>:ref:refs/heads/main; copy it from a failed azure/login log (AADSTS700213)."
  type        = string
  default     = null
}

variable "ingress_dns_label" {
  description = "Azure DNS label for the ingress public IP; the site is served at <label>.<location>.cloudapp.azure.com."
  type        = string
  default     = "healthweb-ferron"
}
