package tests

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"sa/server/internal/proto"
	"sa/server/internal/server"
	"sa/server/internal/store"
	"sa/server/internal/world"
)

// 正常账号经 WebSocket 进入临时 SQLite 存档；宠物等级与待命状态为测试预置。
func TestAutomaticPetRotationOverSession(t *testing.T) {
	var db store.Store
	url := startServerWith(t, func(s *server.Server) { db = s.Store })
	c := dial(t, url)
	register(t, c, "petrotation")
	c.send(&proto.SelectLine{ID: 1})
	c.expect("LineSelected")
	c.send(validCreate("轮换测试"))
	c.expect("CharCreateResult")
	list := c.expect("CharListResult")
	id := int(list["chars"].([]any)[0].(map[string]any)["id"].(float64))
	ctx := context.Background()
	account, err := db.Authenticate(ctx, "petrotation", testPw)
	if err != nil {
		t.Fatal(err)
	}
	character, err := db.GetCharacter(ctx, account.ID, int64(id))
	if err != nil {
		t.Fatal(err)
	}
	pet := func(level int) *world.Pet {
		return &world.Pet{TempNo: 1, EnemyID: 140, Name: "乌力", Owner: character.ID, Sprite: 100250,
			Level: level, HP: 20, Vital: 1000, Str: 1000, Tgh: 1000, Dex: 1000,
			Skills: [7]int{-1, -1, -1, -1, -1, -1, -1}, Attr: [4]int{80, 20, 0, 0}}
	}
	encoded, err := json.Marshal(map[string]any{"pets": []*world.Pet{pet(140), pet(10), nil, nil, nil}, "battle": 0, "standby": 2, "ride": -1})
	if err != nil {
		t.Fatal(err)
	}
	character.Pets = string(encoded)
	if err = db.SaveProgress(ctx, character); err != nil {
		t.Fatal(err)
	}
	c.send(&proto.CharEnter{ID: id})
	c.expect("Pets", func(m map[string]any) bool { return num(m, "battle") == 0 && len(m["pets"].([]any)) == 2 })
	c.expect("EnterFloor")
	c.send(&proto.PetState{Slot: 1, State: "battle", Automatic: true})
	c.expect("Pets", func(m map[string]any) bool { return num(m, "battle") == 1 })
	deadline := time.Now().Add(2 * time.Second)
	for {
		saved, err := db.GetCharacter(ctx, account.ID, int64(id))
		var bag struct {
			Battle int `json:"battle"`
		}
		if err == nil && json.Unmarshal([]byte(saved.Pets), &bag) == nil && bag.Battle == 1 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("换宠后存档未更新：%v", err)
		}
		time.Sleep(5 * time.Millisecond)
	}
}
