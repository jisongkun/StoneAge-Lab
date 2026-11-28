package main

import (
	"bytes"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
)

func encodeSettings(cfg Config) ([]byte, error) {
	return yaml.Marshal(cfg)
}

func settingsFromRequest(data []byte) (Config, error) {
	var cfg Config
	decoder := yaml.NewDecoder(bytes.NewReader(data))
	decoder.KnownFields(true)
	if err := decoder.Decode(&cfg); err != nil {
		return cfg, err
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return cfg, errors.New("只接受一份设定")
	}
	return cfg, nil
}

func configRevision(base, local []byte) string {
	h := sha256.New()
	h.Write(base)
	h.Write([]byte{0})
	h.Write(local)
	return hex.EncodeToString(h.Sum(nil))
}

func pendingPath(path string) string { return path + ".pending" }

func atomicConfigWrite(path string, data []byte) error {
	file, err := os.CreateTemp(filepath.Dir(path), ".settings-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	defer file.Close()
	if _, err := file.Write(data); err != nil {
		return err
	}
	if err := file.Sync(); err != nil {
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	return os.Rename(file.Name(), path)
}

// A nil slice records that config.local.yaml did not exist before Apply.
func rememberOverride(path string, previous []byte) error {
	saved, err := json.Marshal(previous)
	if err != nil {
		return err
	}
	return atomicConfigWrite(pendingPath(path), saved)
}

func recoverOverride(path string) error {
	saved, err := os.ReadFile(pendingPath(path))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var previous []byte
	if err := json.Unmarshal(saved, &previous); err != nil {
		return err
	}
	if previous != nil {
		err = atomicConfigWrite(path, previous)
	} else if err = os.Remove(path); errors.Is(err, os.ErrNotExist) {
		err = nil
	}
	if err != nil {
		return err
	}
	return os.Remove(pendingPath(path))
}

type adminPaths struct {
	game, state, tls string
}

func validateManagedConfig(cfg Config, roots adminPaths, battleSpeedMax float64) (*url.URL, *tls.Config, error) {
	for _, rate := range []float64{cfg.Rules.ExpRate, cfg.Rules.DropRate, cfg.Rules.EncounterRate, cfg.Rules.WalkSpeed, cfg.Rules.BattleSpeed, cfg.Rules.EnemyGuard, cfg.Rules.PetDeathLoss} {
		if math.IsNaN(rate) || math.IsInf(rate, 0) {
			return nil, nil, errors.New("倍率必须是有限数字")
		}
	}
	if cfg.Rules.BattleSpeed > battleSpeedMax {
		return nil, nil, fmt.Errorf("当前游戏构建的战斗演出倍率最高为 %g", battleSpeedMax)
	}
	for _, duration := range []int{cfg.Rules.GroundItem, cfg.Rules.GroundPet, cfg.Rules.GroundGold} {
		if int64(duration) > math.MaxInt64/int64(time.Second) {
			return nil, nil, errors.New("地面物品保留时间超出范围")
		}
	}
	if err := new(slog.LevelVar).UnmarshalText([]byte(cfg.Log)); err != nil {
		return nil, nil, fmt.Errorf("log：%w", err)
	}
	host, port, err := net.SplitHostPort(cfg.Addr)
	portNumber, portErr := strconv.Atoi(port)
	ip := net.ParseIP(host)
	if err != nil || portErr != nil || portNumber < 1 || portNumber > 65535 || (host != "" && host != "localhost" && ip == nil) {
		return nil, nil, errors.New("addr 要使用本机 IP 或 localhost，端口为 1–65535")
	}
	switch {
	case host == "" || host == "0.0.0.0":
		host = "127.0.0.1"
	case host == "::":
		host = "::1"
	}
	target := &url.URL{Scheme: "http", Host: net.JoinHostPort(host, port)}

	for _, field := range []struct{ name, path, root string }{
		{"data", cfg.Data, filepath.Join(roots.game, "gamedata")},
		{"assets", cfg.Assets, filepath.Join(roots.game, "assets")},
		{"client", cfg.Client, filepath.Join(roots.game, "client")},
	} {
		if err := checkManagedPath(field.path, field.root, true, false); err != nil {
			return nil, nil, fmt.Errorf("%s：%w", field.name, err)
		}
	}
	if _, err := os.Stat(filepath.Join(cfg.Client, "index.html")); err != nil {
		return nil, nil, fmt.Errorf("client 缺少可用的 index.html：%w", err)
	}
	if strings.ContainsAny(cfg.DB, "?#%") {
		return nil, nil, errors.New("db 路径不能包含 ?、# 或 %")
	}
	if err := checkManagedPath(cfg.DB, roots.state, false, true); err != nil {
		return nil, nil, fmt.Errorf("db：%w", err)
	}
	if cfg.TLSCert == "" {
		return target, nil, nil
	}
	for _, p := range []string{cfg.TLSCert, cfg.TLSKey} {
		if err := checkManagedPath(p, roots.tls, false, false); err != nil {
			return nil, nil, fmt.Errorf("TLS：%w", err)
		}
	}
	pair, err := tls.LoadX509KeyPair(cfg.TLSCert, cfg.TLSKey)
	if err != nil {
		return nil, nil, fmt.Errorf("TLS 证书与私钥：%w", err)
	}
	if now := time.Now(); now.Before(pair.Leaf.NotBefore) || now.After(pair.Leaf.NotAfter) {
		return nil, nil, errors.New("TLS 证书不在有效期内")
	}
	target.Scheme = "https"
	fingerprint := sha256.Sum256(pair.Certificate[0])
	return target, &tls.Config{
		// The local worker can use a private CA. Authenticate it with the configured leaf certificate.
		InsecureSkipVerify: true,
		VerifyConnection: func(state tls.ConnectionState) error {
			if len(state.PeerCertificates) == 0 || sha256.Sum256(state.PeerCertificates[0].Raw) != fingerprint {
				return errors.New("游戏进程返回了不同的 TLS 证书")
			}
			return nil
		},
	}, nil
}

func checkManagedPath(path, root string, directory, allowMissing bool) error {
	if path == "" {
		return errors.New("路径不能为空")
	}
	realRoot, err := filepath.EvalSymlinks(root)
	if err != nil {
		return err
	}
	realPath, err := filepath.EvalSymlinks(path)
	if allowMissing && errors.Is(err, os.ErrNotExist) {
		if _, err := os.Lstat(path); !errors.Is(err, os.ErrNotExist) {
			return errors.New("SQLite 路径必须指向可用文件")
		}
		parent, err := filepath.EvalSymlinks(filepath.Dir(path))
		if err != nil {
			return err
		}
		realPath = filepath.Join(parent, filepath.Base(path))
	} else if err != nil {
		return err
	}
	rel, err := filepath.Rel(realRoot, realPath)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return fmt.Errorf("路径须位于 %s 下", root)
	}
	info, err := os.Stat(realPath)
	if allowMissing && errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if directory && !info.IsDir() || !directory && !info.Mode().IsRegular() {
		return errors.New("路径类型不正确")
	}
	return nil
}
