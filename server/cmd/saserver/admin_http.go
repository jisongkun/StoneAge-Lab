package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"embed"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"strings"

	"gopkg.in/yaml.v3"
)

//go:embed admin/index.html admin/settings.css admin/settings.js
var adminFiles embed.FS

func (a *settingsAdmin) serve(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.URL.Path == workerHealth:
		http.NotFound(w, r)
	case r.URL.Path == "/admin":
		http.Redirect(w, r, "/admin/", http.StatusPermanentRedirect)
	case strings.HasPrefix(r.URL.Path, "/admin/"):
		a.serveAdmin(w, r)
	default:
		proxy := a.proxy.Load()
		if proxy == nil {
			w.Header().Set("Retry-After", "3")
			http.Error(w, "游戏服务正在启动", http.StatusServiceUnavailable)
			return
		}
		proxy.ServeHTTP(w, r)
	}
}

func (a *settingsAdmin) serveAdmin(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")

	user, password, hasAuth := r.BasicAuth()
	digest := sha256.Sum256([]byte(password))
	if !hasAuth || user != "admin" || subtle.ConstantTimeCompare(digest[:], a.auth[:]) != 1 {
		w.Header().Set("WWW-Authenticate", `Basic realm="StoneAge Lab Admin", charset="UTF-8"`)
		http.Error(w, "需要管理员登录", http.StatusUnauthorized)
		return
	}
	if r.URL.Path == "/admin/api/config" {
		switch r.Method {
		case http.MethodGet:
			a.serveSettings(w)
		case http.MethodPut:
			a.serveApply(w, r)
		default:
			w.Header().Set("Allow", "GET, PUT")
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		}
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	filename := strings.TrimPrefix(r.URL.Path, "/")
	switch r.URL.Path {
	case "/admin/":
		filename = "admin/index.html"
	case "/admin/settings.css", "/admin/settings.js":
	default:
		http.NotFound(w, r)
		return
	}
	http.ServeFileFS(w, r, adminFiles, filename)
}

func (a *settingsAdmin) serveSettings(w http.ResponseWriter) {
	a.mu.Lock()
	defer a.mu.Unlock()
	raw, err := encodeSettings(a.cfg)
	var settings map[string]any
	if err == nil {
		err = yaml.Unmarshal(raw, &settings)
	}
	if err != nil {
		writeAdminJSON(w, http.StatusInternalServerError, map[string]string{"message": err.Error()})
		return
	}
	writeAdminJSON(w, http.StatusOK, map[string]any{
		"settings": settings, "revision": a.revision, "online": a.proxy.Load() != nil,
		"warnings": a.cfg.Warnings, "battleSpeedMax": a.battleSpeedMax,
	})
}

func (a *settingsAdmin) serveApply(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if origin != "http://"+r.Host && origin != "https://"+r.Host {
		writeAdminJSON(w, http.StatusForbidden, map[string]string{"message": "请从管理页所在的地址提交"})
		return
	}
	mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if mediaType != "application/json" {
		writeAdminJSON(w, http.StatusUnsupportedMediaType, map[string]string{"message": "需要 JSON 设置"})
		return
	}
	body := http.MaxBytesReader(w, r.Body, 128<<10)
	decoder := json.NewDecoder(body)
	decoder.DisallowUnknownFields()
	var request struct {
		Revision string          `json:"revision"`
		Settings json.RawMessage `json:"settings"`
	}
	if err := decoder.Decode(&request); err != nil || request.Revision == "" || len(request.Settings) == 0 {
		writeAdminJSON(w, http.StatusBadRequest, map[string]string{"message": "设置请求格式错误"})
		return
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		writeAdminJSON(w, http.StatusBadRequest, map[string]string{"message": "只接受一份设置"})
		return
	}
	next, err := settingsFromRequest(request.Settings)
	if err != nil {
		writeAdminJSON(w, http.StatusBadRequest, map[string]string{"message": err.Error()})
		return
	}
	status, message, restored := a.apply(next, request.Revision)
	writeAdminJSON(w, status, map[string]any{"message": message, "restored": restored})
}

func writeAdminJSON(w http.ResponseWriter, status int, body any) {
	data, err := json.Marshal(body)
	if err != nil {
		http.Error(w, "配置无法编码为 JSON", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(data)
}
