{{- define "healthweb.image" -}}
{{- /* With a digest the reference is repo:tag@digest: a rebuild under the same tag changes the pod spec and rolls out. */ -}}
{{- required "global.imageRegistry is required" .root.Values.global.imageRegistry }}/{{ .image }}:{{ .tag }}{{ with .digest }}@{{ . }}{{ end }}
{{- end -}}

{{- define "healthweb.labels" -}}
app.kubernetes.io/part-of: healthweb
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end -}}
