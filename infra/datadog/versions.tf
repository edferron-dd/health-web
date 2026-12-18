terraform {
  required_version = ">= 1.6.0"

  required_providers {
    datadog = {
      source  = "DataDog/datadog"
      version = "~> 3.40"
    }
  }
}

# Reads DD_API_KEY and DD_APP_KEY from the environment; keys are never stored in this directory.
provider "datadog" {
  api_url = var.datadog_api_url
}

variable "datadog_api_url" {
  type    = string
  default = "https://api.datadoghq.com/"
}

variable "env" {
  type    = string
  default = "dev"
}

variable "notify" {
  description = "Monitor notification handles, e.g. \"@slack-healthweb-alerts\" or \"@you@example.com\"."
  type        = string
  default     = ""
}

variable "login_failure_threshold" {
  description = "Failed logins in 5 minutes that trigger the login failure spike monitor."
  type        = number
  default     = 20
}

variable "chat_first_token_p95_ms" {
  type    = number
  default = 2000
}

variable "chat_error_rate_pct" {
  type    = number
  default = 2
}

variable "api_error_rate_pct" {
  description = "Error rate (percent) that breaks the 99.5% availability target."
  type        = number
  default     = 0.5
}

variable "api_p95_latency_seconds" {
  type    = number
  default = 0.5
}
