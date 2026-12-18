locals {
  env_tag     = "env:${var.env}"
  common_tags = [local.env_tag, "project:healthweb", "team:psa"]
  api_services = [
    "healthweb-auth-api",
    "healthweb-member-api",
    "healthweb-provider-api",
  ]
}

resource "datadog_monitor" "api_error_rate" {
  name    = "[HealthWeb ${var.env}] API error rate above ${var.api_error_rate_pct}%"
  type    = "query alert"
  message = "Error rate for HealthWeb APIs is above ${var.api_error_rate_pct}% (availability SLO 99.5%). ${var.notify}"
  query   = "sum(last_15m):(sum:trace.http.request.errors{${local.env_tag},service:(${join(" OR ", local.api_services)})} by {service}.as_count() / sum:trace.http.request.hits{${local.env_tag},service:(${join(" OR ", local.api_services)})} by {service}.as_count()) * 100 > ${var.api_error_rate_pct}"

  monitor_thresholds {
    critical = var.api_error_rate_pct
  }

  notify_no_data      = false
  require_full_window = false
  tags                = local.common_tags
}

resource "datadog_monitor" "api_p95_latency" {
  name    = "[HealthWeb ${var.env}] API p95 latency above ${var.api_p95_latency_seconds}s"
  type    = "query alert"
  message = "p95 latency for {{service.name}} is above ${var.api_p95_latency_seconds}s (target < 500 ms). ${var.notify}"
  query   = "avg(last_10m):p95:trace.http.request{${local.env_tag},service:(${join(" OR ", local.api_services)})} by {service} > ${var.api_p95_latency_seconds}"

  monitor_thresholds {
    critical = var.api_p95_latency_seconds
  }

  notify_no_data      = false
  require_full_window = false
  tags                = local.common_tags
}

resource "datadog_monitor" "chat_first_token" {
  name    = "[HealthWeb ${var.env}] Chat first token p95 above ${var.chat_first_token_p95_ms} ms"
  type    = "query alert"
  message = "Chat first-token p95 is above ${var.chat_first_token_p95_ms} ms. ${var.notify}"
  query   = "avg(last_10m):p95:healthweb.chat.first_token_ms{${local.env_tag}} > ${var.chat_first_token_p95_ms}"

  monitor_thresholds {
    critical = var.chat_first_token_p95_ms
  }

  notify_no_data      = false
  require_full_window = false
  tags                = local.common_tags
}

resource "datadog_monitor" "chat_error_rate" {
  name    = "[HealthWeb ${var.env}] Chat error rate above ${var.chat_error_rate_pct}%"
  type    = "query alert"
  message = "Chat error rate is above ${var.chat_error_rate_pct}%. ${var.notify}"
  query   = "sum(last_15m):(sum:trace.http.request.errors{${local.env_tag},service:healthweb-chatbot}.as_count() / sum:trace.http.request.hits{${local.env_tag},service:healthweb-chatbot}.as_count()) * 100 > ${var.chat_error_rate_pct}"

  monitor_thresholds {
    critical = var.chat_error_rate_pct
  }

  notify_no_data      = false
  require_full_window = false
  tags                = local.common_tags
}

resource "datadog_monitor" "llm_token_spend_anomaly" {
  name    = "[HealthWeb ${var.env}] LLM input token spend anomaly"
  type    = "query alert"
  message = "Input token volume for the chatbot is anomalous compared with the recent baseline. ${var.notify}"
  query   = "avg(last_4h):anomalies(sum:healthweb.chat.tokens.input{${local.env_tag}}.as_count(), 'basic', 2, direction='above', alert_window='last_15m', interval=60, count_default_zero='true') >= 1"

  monitor_thresholds {
    critical = 1
  }

  notify_no_data      = false
  require_full_window = false
  tags                = local.common_tags
}

resource "datadog_monitor" "login_failure_spike" {
  name    = "[HealthWeb ${var.env}] Login failure spike"
  type    = "query alert"
  message = "More than ${var.login_failure_threshold} failed logins in 5 minutes. Possible credential stuffing or a broken client. ${var.notify}"
  query   = "sum(last_5m):sum:healthweb.auth.login{${local.env_tag},result:failure}.as_count() > ${var.login_failure_threshold}"

  monitor_thresholds {
    critical = var.login_failure_threshold
  }

  notify_no_data      = false
  require_full_window = false
  tags                = local.common_tags
}
