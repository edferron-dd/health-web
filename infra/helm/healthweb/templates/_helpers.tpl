{{- define "healthweb.image" -}}
{{- required "global.imageRegistry is required" .root.Values.global.imageRegistry }}/{{ .image }}:{{ .tag }}
{{- end -}}

{{- define "healthweb.labels" -}}
app.kubernetes.io/part-of: healthweb
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end -}}
