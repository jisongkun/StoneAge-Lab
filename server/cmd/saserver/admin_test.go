package main

import (
	"bytes"
	"crypto/sha256"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestAdminSettingsPreserveExplicitValues(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.yaml")
	cfg := defaultConfig()
	cfg.GMs = []string{"keeper"}
	cfg.Rules.ShareExp = false
	cfg.Rules.EncounterRate = 0
	cfg.Rules.NoEscape = []int{}
	encoded, err := encodeSettings(cfg)
	if err != nil {
		t.Fatal(err)
	}
	got, err := decodeConfig(path, []byte("gms: [old]\nrules: {shareExp: true, encounterRate: 4, noEscapeFloors: [1006]}\n"), encoded)
	if err != nil {
		t.Fatal(err)
	}
	if got.Rules.ShareExp || got.Rules.EncounterRate != 0 || len(got.Rules.NoEscape) != 0 || got.GMs[0] != "keeper" {
		t.Fatalf("settings changed across an Apply round trip: %+v", got)
	}
}

func TestAdminRequiresAuthenticationAndSameOrigin(t *testing.T) {
	user := "admin"
	password := "test-admin-password"
	admin := &settingsAdmin{auth: sha256.Sum256([]byte(password))}
	for _, tc := range []struct {
		name, origin string
		authorized   bool
		want         int
	}{
		{"anonymous", "", false, http.StatusUnauthorized},
		{"cross origin", "http://other.test", true, http.StatusForbidden},
		{"no origin", "", true, http.StatusForbidden},
		{"same origin", "http://game.test", true, http.StatusBadRequest},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest("PUT", "http://game.test/admin/api/config", bytes.NewBufferString("{"))
			r.Header.Set("Origin", tc.origin)
			r.Header.Set("Content-Type", "application/json")
			if tc.authorized {
				r.SetBasicAuth(user, password)
			}
			w := httptest.NewRecorder()
			admin.serveAdmin(w, r)
			if w.Code != tc.want {
				t.Fatalf("status = %d, want %d", w.Code, tc.want)
			}
		})
	}
}

func TestAdminRecoversAnInterruptedApply(t *testing.T) {
	for _, original := range [][]byte{nil, []byte("# original override\nrules: {expRate: 2}\n")} {
		path := filepath.Join(t.TempDir(), "config.local.yaml")
		if err := os.WriteFile(path, []byte("rules: {expRate: 9}\n"), 0600); err != nil {
			t.Fatal(err)
		}
		if err := rememberOverride(path, original); err != nil {
			t.Fatal(err)
		}
		if err := recoverOverride(path); err != nil {
			t.Fatal(err)
		}
		got, err := os.ReadFile(path)
		if original == nil && !os.IsNotExist(err) || original != nil && (err != nil || !bytes.Equal(got, original)) {
			t.Fatalf("recovered override = %q, %v", got, err)
		}
		if _, err := os.Stat(pendingPath(path)); !os.IsNotExist(err) {
			t.Fatalf("pending file remains: %v", err)
		}
	}
}

func TestWorkerAcceptsAddressOnlyFromSupervisor(t *testing.T) {
	t.Setenv(workerTokenEnv, "local-test-worker")
	handler := gameWorkerHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get(workerAuth) != "" || r.Header.Get(workerIP) != "" {
			t.Error("internal proxy headers reached the game")
		}
		_, _ = w.Write([]byte(r.RemoteAddr))
	}))
	for _, tc := range []struct {
		path, token string
		status      int
		address     string
	}{
		{"/ws", "local-test-worker", http.StatusOK, "10.0.2.50:0"},
		{"/ws", "forged-token", http.StatusOK, "127.0.0.1:3210"},
		{workerHealth, "local-test-worker", http.StatusNoContent, ""},
		{workerHealth, "", http.StatusNotFound, ""},
	} {
		r := httptest.NewRequest(http.MethodGet, tc.path, nil)
		r.RemoteAddr = "127.0.0.1:3210"
		r.Header.Set(workerAuth, tc.token)
		r.Header.Set(workerIP, "10.0.2.50")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != tc.status || tc.address != "" && w.Body.String() != tc.address {
			t.Fatalf("%s got status %d and body %q", tc.path, w.Code, w.Body.String())
		}
	}
}
