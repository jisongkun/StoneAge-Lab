package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/http/httputil"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
)

type settingsAdmin struct {
	mu             sync.Mutex
	configPath     string
	workerPath     string
	roots          adminPaths
	auth           [sha256.Size]byte
	battleSpeedMax float64
	log            *slog.Logger
	trustedProxy   bool
	nativeWorker   bool

	cfg      Config
	revision string
	worker   *gameProcess
	proxy    atomic.Pointer[httputil.ReverseProxy]
}

const (
	workerTokenEnv = "STONEAGE_ADMIN_WORKER_TOKEN"
	workerAuth     = "X-Stoneage-Worker-Token"
	workerIP       = "X-Stoneage-Client-IP"
	workerHealth   = "/_stoneage_worker_status"
)

func gameWorkerHandler(handler http.Handler) http.Handler {
	token := os.Getenv(workerTokenEnv)
	if token == "" {
		return handler
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		trusted := subtle.ConstantTimeCompare([]byte(r.Header.Get(workerAuth)), []byte(token)) == 1
		if r.URL.Path == workerHealth {
			if trusted && r.Method == http.MethodGet {
				w.WriteHeader(http.StatusNoContent)
			} else {
				http.NotFound(w, r)
			}
			return
		}
		if trusted {
			if ip := net.ParseIP(r.Header.Get(workerIP)); ip != nil {
				r.RemoteAddr = net.JoinHostPort(ip.String(), "0")
			}
		}
		r.Header.Del(workerAuth)
		r.Header.Del(workerIP)
		handler.ServeHTTP(w, r)
	})
}

type gameProcess struct {
	cmd  *exec.Cmd
	done chan struct{}
	err  error // read only after done is closed
}

func runSettingsAdmin(addr string, log *slog.Logger) error {
	path, err := findConfig()
	if err != nil {
		return err
	}
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	dir := filepath.Dir(path)
	admin := &settingsAdmin{
		configPath:     path,
		workerPath:     envOr("STONEAGE_ADMIN_WORKER", executable),
		log:            log,
		battleSpeedMax: 16,
		trustedProxy:   os.Getenv("STONEAGE_ADMIN_TRUST_FORWARDED_FOR") == "1",
		nativeWorker:   os.Getenv("STONEAGE_ADMIN_WORKER") == "",
		roots: adminPaths{
			game:  envOr("STONEAGE_ADMIN_GAME_ROOT", dir),
			state: envOr("STONEAGE_ADMIN_STATE_ROOT", filepath.Join(dir, "bin")),
			tls:   envOr("STONEAGE_ADMIN_TLS_ROOT", filepath.Join(dir, "tls")),
		},
	}
	if value := os.Getenv("STONEAGE_ADMIN_BATTLE_SPEED_MAX"); value != "" {
		admin.battleSpeedMax, err = strconv.ParseFloat(value, 64)
		if err != nil || !(admin.battleSpeedMax >= 0.25 && admin.battleSpeedMax <= 16) {
			return errors.New("STONEAGE_ADMIN_BATTLE_SPEED_MAX 要在 0.25..16")
		}
	}
	hashFile := envOr("STONEAGE_ADMIN_PASSWORD_HASH_FILE", filepath.Join(dir, "admin.password.sha256"))
	data, err := os.ReadFile(hashFile)
	if err != nil {
		return fmt.Errorf("读取管理员凭据摘要：%w", err)
	}
	hash, err := hex.DecodeString(strings.TrimSpace(string(data)))
	if err != nil || len(hash) != sha256.Size {
		return errors.New("管理员凭据文件需要一行 SHA-256 十六进制摘要")
	}
	copy(admin.auth[:], hash)

	if err := recoverOverride(overridePath(path)); err != nil {
		return fmt.Errorf("恢复上次中断的 Apply：%w", err)
	}
	base, local, err := readConfigFiles(path)
	if err != nil {
		return err
	}
	admin.cfg, err = decodeConfig(path, base, local)
	if err != nil {
		return err
	}
	admin.revision = configRevision(base, local)

	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	defer listener.Close()
	if err := admin.startGame(admin.cfg); err != nil {
		log.Error("游戏进程未启动，可在管理页检查配置", "err", err)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go admin.watchWorker(ctx)
	httpServer := &http.Server{
		Handler:           http.HandlerFunc(admin.serve),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       2 * time.Minute,
	}
	shutdownDone := make(chan struct{})
	go func() {
		defer close(shutdownDone)
		<-ctx.Done()
		timeout, cancel := context.WithTimeout(context.Background(), 40*time.Second)
		defer cancel()
		_ = httpServer.Shutdown(timeout)
	}()
	log.Info("游戏入口与配置管理页已启动", "addr", addr, "admin", "/admin/")
	err = httpServer.Serve(listener)
	stop()
	<-shutdownDone
	admin.mu.Lock()
	admin.stopGame()
	admin.mu.Unlock()
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func envOr(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

func (a *settingsAdmin) startGame(cfg Config) error {
	proxy, err := a.prepareGame(cfg)
	if err == nil {
		a.proxy.Store(proxy)
	}
	return err
}

func (a *settingsAdmin) prepareGame(cfg Config) (*httputil.ReverseProxy, error) {
	target, tlsConfig, err := validateManagedConfig(cfg, a.roots, a.battleSpeedMax)
	if err != nil {
		return nil, err
	}
	port, err := net.Listen("tcp", cfg.Addr)
	if err != nil {
		return nil, fmt.Errorf("游戏监听地址不可用：%w", err)
	}
	port.Close()
	cmd := exec.Command(a.workerPath)
	cmd.Dir = filepath.Dir(a.configPath)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	for _, v := range os.Environ() {
		if !strings.HasPrefix(v, "STONEAGE_ADMIN_") {
			cmd.Env = append(cmd.Env, v)
		}
	}
	token := ""
	if a.nativeWorker {
		token = rand.Text()
		cmd.Env = append(cmd.Env, workerTokenEnv+"="+token)
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	p := &gameProcess{cmd: cmd, done: make(chan struct{})}
	a.worker = p
	go func() {
		p.err = cmd.Wait()
		close(p.done)
	}()

	transport := &http.Transport{
		DialContext:     (&net.Dialer{Timeout: 3 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
		TLSClientConfig: tlsConfig,
		IdleConnTimeout: 90 * time.Second,
	}
	if err := waitForGame(p, target.String(), token, transport); err != nil {
		a.stopGame()
		transport.CloseIdleConnections()
		return nil, err
	}
	proxy := httputil.NewSingleHostReverseProxy(target)
	proxy.Transport = transport
	direct := proxy.Director
	proxy.Director = func(r *http.Request) {
		direct(r)
		r.Header.Del(workerAuth)
		r.Header.Del(workerIP)
		if token != "" {
			ip, _, _ := net.SplitHostPort(r.RemoteAddr)
			if forwarded := net.ParseIP(strings.TrimSpace(r.Header.Get("X-Forwarded-For"))); a.trustedProxy && forwarded != nil {
				ip = forwarded.String()
			}
			r.Header.Set(workerAuth, token)
			r.Header.Set(workerIP, ip)
		}
	}
	return proxy, nil
}

func waitForGame(p *gameProcess, endpoint string, token string, transport *http.Transport) error {
	path, status := "/", http.StatusOK
	if token != "" {
		path, status = workerHealth, http.StatusNoContent
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	client := &http.Client{Transport: transport, Timeout: time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	ticker := time.NewTicker(150 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-p.done:
			return fmt.Errorf("游戏进程在检查通过前退出：%v", p.err)
		case <-ctx.Done():
			return errors.New("游戏进程启动后未通过 HTTP 健康检查")
		case <-ticker.C:
			req, _ := http.NewRequestWithContext(ctx, http.MethodGet, endpoint+path, nil)
			if token != "" {
				req.Header.Set(workerAuth, token)
			}
			response, err := client.Do(req)
			if err == nil {
				response.Body.Close()
				if response.StatusCode == status {
					select {
					case <-p.done:
						return fmt.Errorf("游戏进程已退出：%v", p.err)
					default:
						return nil
					}
				}
			}
		}
	}
}

func (a *settingsAdmin) stopGame() {
	if proxy := a.proxy.Swap(nil); proxy != nil {
		proxy.Transport.(*http.Transport).CloseIdleConnections()
	}
	p := a.worker
	if p == nil {
		return
	}
	a.worker = nil
	select {
	case <-p.done:
		return
	default:
	}
	_ = p.cmd.Process.Signal(os.Interrupt)
	select {
	case <-p.done:
	case <-time.After(8 * time.Second):
		_ = p.cmd.Process.Kill()
		<-p.done
	}
}

func (a *settingsAdmin) watchWorker(ctx context.Context) {
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()
	var nextRetry time.Time
	backoff := 3 * time.Second
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			a.mu.Lock()
			if p := a.worker; p != nil {
				select {
				case <-p.done:
					a.log.Error("游戏进程意外退出", "err", p.err)
					a.stopGame()
				default:
					backoff = 3 * time.Second
					nextRetry = time.Time{}
				}
			}
			if a.worker == nil && ctx.Err() == nil && !time.Now().Before(nextRetry) {
				base, local, err := readConfigFiles(a.configPath)
				if err == nil && configRevision(base, local) != a.revision {
					err = errors.New("磁盘配置与已应用配置不同")
				}
				if err == nil {
					err = a.startGame(a.cfg)
				}
				if err != nil {
					a.log.Error("重新启动游戏进程失败", "err", err)
					nextRetry = time.Now().Add(backoff)
					backoff = min(backoff*2, time.Minute)
				}
			}
			a.mu.Unlock()
		}
	}
}

func (a *settingsAdmin) apply(cfg Config, revision string) (int, string, bool) {
	a.mu.Lock()
	defer a.mu.Unlock()

	base, current, err := readConfigFiles(a.configPath)
	if err != nil {
		return http.StatusInternalServerError, "无法读取当前设定：" + err.Error(), false
	}
	if revision != a.revision || configRevision(base, current) != a.revision {
		return http.StatusConflict, "设定版本已变化，请重新读取。若从服务器上修改了文件，请重启服务以加载文件。", false
	}
	proposed, err := encodeSettings(cfg)
	if err != nil {
		return http.StatusBadRequest, err.Error(), false
	}
	next, err := decodeConfig(a.configPath, base, proposed)
	if err != nil {
		return http.StatusBadRequest, err.Error(), false
	}
	if _, _, err := validateManagedConfig(next, a.roots, a.battleSpeedMax); err != nil {
		return http.StatusBadRequest, err.Error(), false
	}
	if active, err := encodeSettings(a.cfg); err == nil && string(active) == string(proposed) && a.proxy.Load() != nil {
		return http.StatusOK, "设定已是当前值", false
	}
	path := overridePath(a.configPath)
	if err := rememberOverride(path, current); err != nil {
		return http.StatusInternalServerError, err.Error(), false
	}
	if err := atomicConfigWrite(path, proposed); err != nil {
		_ = os.Remove(pendingPath(path))
		return http.StatusInternalServerError, err.Error(), false
	}
	a.stopGame()
	proxy, err := a.prepareGame(next)
	if err == nil {
		err = os.Rename(pendingPath(path), path+".previous")
	}
	if err == nil {
		a.cfg = next
		a.revision = configRevision(base, proposed)
		a.proxy.Store(proxy)
		a.log.Info("管理员已应用新的服务端设定")
		return http.StatusOK, "设定已应用，游戏服务已重新上线", false
	}

	a.stopGame()
	if restoreErr := recoverOverride(path); restoreErr != nil {
		return http.StatusServiceUnavailable, fmt.Sprintf("应用失败：%v。恢复配置失败：%v", err, restoreErr), false
	}
	if restartErr := a.startGame(a.cfg); restartErr != nil {
		return http.StatusServiceUnavailable, fmt.Sprintf("应用失败：%v。原配置已恢复，游戏启动失败：%v", err, restartErr), true
	}
	a.log.Warn("设定未生效，已恢复上一次的游戏设定", "err", err)
	return http.StatusUnprocessableEntity, "应用失败，已恢复上一份设定并重启游戏：" + err.Error(), true
}
