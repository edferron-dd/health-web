resource "datadog_service_level_objective" "api_availability" {
  name        = "[HealthWeb ${var.env}] API availability"
  type        = "monitor"
  description = "Share of 30-day time the HealthWeb API error rate stays within budget. Target 99.5%."
  monitor_ids = [datadog_monitor.api_error_rate.id]
  tags        = local.common_tags

  thresholds {
    timeframe = "30d"
    target    = 99.5
    warning   = 99.9
  }
}

resource "datadog_service_level_objective" "api_latency" {
  name        = "[HealthWeb ${var.env}] API p95 latency"
  type        = "monitor"
  description = "Share of 30-day time API p95 latency stays under 500 ms."
  monitor_ids = [datadog_monitor.api_p95_latency.id]
  tags        = local.common_tags

  thresholds {
    timeframe = "30d"
    target    = 99.0
    warning   = 99.5
  }
}

resource "datadog_service_level_objective" "chat_first_token" {
  name        = "[HealthWeb ${var.env}] Chat first token p95 under 2 s"
  type        = "monitor"
  description = "Share of 30-day time chat first-token p95 stays under 2 s."
  monitor_ids = [datadog_monitor.chat_first_token.id]
  tags        = local.common_tags

  thresholds {
    timeframe = "30d"
    target    = 99.0
    warning   = 99.5
  }
}

resource "datadog_service_level_objective" "chat_error_rate" {
  name        = "[HealthWeb ${var.env}] Chat error rate under 2%"
  type        = "monitor"
  description = "Share of 30-day time chat error rate stays under 2%."
  monitor_ids = [datadog_monitor.chat_error_rate.id]
  tags        = local.common_tags

  thresholds {
    timeframe = "30d"
    target    = 99.0
    warning   = 99.5
  }
}
