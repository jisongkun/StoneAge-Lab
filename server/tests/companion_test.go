package tests

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"sa/server/internal/proto"
)

func TestCompanionPairingKeepsTheOriginalCharacterOnline(t *testing.T) {
	url := startServer(t)
	owner := dial(t, url)
	t.Cleanup(func() { owner.conn.CloseNow() })
	owner.send(&proto.CompanionCreate{})
	owner.expect("Error")
	owner.login("companion_owner", "双屏测试", 1)

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	write := func(conn *websocket.Conn, message map[string]any) {
		t.Helper()
		if err := wsjson.Write(ctx, conn, message); err != nil {
			t.Fatal(err)
		}
	}
	read := func(conn *websocket.Conn, kind string) map[string]any {
		t.Helper()
		var message map[string]any
		if err := wsjson.Read(ctx, conn, &message); err != nil {
			t.Fatal(err)
		}
		if message["t"] != kind {
			t.Fatalf("wanted %q, received %v", kind, message)
		}
		return message
	}
	open := func(kind, token string) *websocket.Conn {
		t.Helper()
		conn, _, err := websocket.Dial(ctx, url+"/companion/ws", nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.CloseNow() })
		write(conn, map[string]any{"t": kind, "token": token})
		return conn
	}

	snapshot := map[string]any{
		"name": "假名", "map": "村庄", "hp": 22, "maxHp": 36, "canStart": true,
		"tasks": []map[string]any{{"id": "herb", "title": "塔姆塔姆的药草"}},
	}
	write(owner.conn, map[string]any{"t": "CompanionCreate", "state": snapshot})
	link := owner.expect("CompanionLink")
	invite, ok := link["token"].(string)
	if !ok || invite == "" {
		t.Fatalf("authenticated character did not receive invite: %v", link)
	}

	companion := open("pair", invite)
	ready := read(companion, "ready")
	state := ready["state"].(map[string]any)
	if state["name"] != "双屏测试" || state["map"] != "村庄" || num(state, "hp") != 22 {
		t.Fatalf("wrong initial state or character identity: %v", state)
	}
	resume := ready["token"].(string)
	read(open("pair", invite), "ended")

	write(companion, map[string]any{"t": "command", "seq": 1, "action": "start", "quest": "herb"})
	command := owner.expect("CompanionCommand")
	if command["quest"] != "herb" || command["action"] != "start" || num(command, "seq") != 1 {
		t.Fatalf("wrong command: %v", command)
	}
	result := map[string]any{"t": "CompanionResult", "id": command["id"], "seq": 1, "ok": true, "message": "已启动任务"}
	write(owner.conn, result)
	if ack := read(companion, "result"); ack["ok"] != true || ack["message"] != "已启动任务" {
		t.Fatalf("wrong command result: %v", ack)
	}

	write(companion, map[string]any{"t": "command", "seq": 1, "action": "start", "quest": "herb"})
	if ack := read(companion, "result"); ack["ok"] == true {
		t.Fatalf("duplicate sequence accepted: %v", ack)
	}

	snapshot["running"] = "herb"
	snapshot["current"] = "正在执行"
	write(owner.conn, map[string]any{"t": "CompanionState", "id": command["id"], "state": snapshot})
	read(companion, "state")
	companion.CloseNow()
	var reconnected *websocket.Conn
	for {
		reconnected = open("resume", resume)
		var response map[string]any
		if err := wsjson.Read(ctx, reconnected, &response); err != nil {
			t.Fatal(err)
		}
		if response["t"] == "retry" {
			reconnected.CloseNow()
			continue
		}
		restored, _ := response["state"].(map[string]any)
		if response["t"] != "ready" || restored["running"] != "herb" {
			t.Fatalf("reconnect state: %v", response)
		}
		break
	}

	write(reconnected, map[string]any{"t": "command", "seq": 2, "action": "chat", "quest": "herb"})
	if ack := read(reconnected, "result"); ack["ok"] == true {
		t.Fatalf("unsupported action accepted: %v", ack)
	}
	write(reconnected, map[string]any{"t": "command", "seq": 3, "action": "stop"})
	stop := owner.expect("CompanionCommand")
	if stop["action"] != "stop" || num(stop, "seq") != 3 {
		t.Fatalf("wrong or unexpected command: %v", stop)
	}
	write(owner.conn, map[string]any{"t": "CompanionResult", "id": command["id"], "seq": 3, "ok": true, "message": "已停止"})
	if ack := read(reconnected, "result"); ack["ok"] != true {
		t.Fatalf("stop was not confirmed: %v", ack)
	}

	_, denied, err := websocket.Dial(ctx, url+"/companion/ws", &websocket.DialOptions{
		HTTPHeader: http.Header{"Origin": {"https://other.example"}},
	})
	if err == nil || denied == nil || denied.StatusCode != http.StatusForbidden {
		t.Fatalf("unrelated origin should be forbidden: %v, %v", denied, err)
	}
	owner.send(&proto.Ping{Seq: 17})
	owner.expect("Pong", func(m map[string]any) bool { return num(m, "seq") == 17 })
	owner.send(&proto.Logout{})
	owner.expect("CharListResult")
	read(open("resume", resume), "ended")
}
