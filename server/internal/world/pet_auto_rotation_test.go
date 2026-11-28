package world

import (
	"context"
	"sa/server/internal/proto"
	"testing"
	"time"
)

type automaticPetState interface{ PetStateAutomatic(int, int) }

func TestAutomaticPetRotationUsesGuardedNativeState(t *testing.T) {
	w, db, g := setup(t)
	c, cl := petOwner(t, w, db, "autopet", 20, 100)
	id := int(c.ID)
	enemy := petEnemy(t, g, 1)
	old := givePet(t, w, id, enemy, 140)
	next := givePet(t, w, id, enemy, 10)
	w.PetState(id, old, "battle")
	w.PetState(id, next, "standby")
	cl.take()
	rotate, ok := any(w).(automaticPetState)
	if !ok {
		t.Fatal("missing guarded automatic pet rotation")
	}
	rotate.PetStateAutomatic(id, next)
	p, ok := find[*proto.Pets](cl.take())
	if !ok || p.Battle != next {
		t.Fatalf("应确认新出战宠物：%+v", p)
	}
	deadline := time.Now().Add(2 * time.Second)
	for {
		stored, err := db.GetCharacter(context.Background(), c.AccountID, c.ID)
		if err == nil && parsePets(stored.Pets).Battle == next {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("换宠状态未保存：%v", err)
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestAutomaticPetRotationRejectsBusyAndInvalidCandidates(t *testing.T) {
	w, db, g := setup(t)
	c, cl := petOwner(t, w, db, "autopetguard", 20, 100)
	id := int(c.ID)
	enemy := petEnemy(t, g, 1)
	old := givePet(t, w, id, enemy, 140)
	next := givePet(t, w, id, enemy, 10)
	w.PetState(id, old, "battle")
	w.PetState(id, next, "standby")
	rotate, ok := any(w).(automaticPetState)
	if !ok {
		t.Fatal("missing guarded automatic pet rotation")
	}
	checks := []struct {
		name    string
		setup   func(*entity)
		cleanup func(*entity)
	}{
		{"fight", func(e *entity) { e.fight = &fight{} }, func(e *entity) { e.fight = nil }},
		{"watch", func(e *entity) { e.watch = &battleRoom{} }, func(e *entity) { e.watch = nil }},
		{"trade", func(e *entity) { e.trade = &trade{} }, func(e *entity) { e.trade = nil }},
		{"buying", func(e *entity) { e.buying = e }, func(e *entity) { e.buying = nil }},
		{"vendor", func(e *entity) { e.stall = &vendorStall{} }, func(e *entity) { e.stall = nil }},
		{"away", func(e *entity) { e.pets.Pets[next].Away = true }, func(e *entity) { e.pets.Pets[next].Away = false }},
		{"max level", func(e *entity) { e.pets.Pets[next].Level = 140 }, func(e *entity) { e.pets.Pets[next].Level = 10 }},
		{"zero hp", func(e *entity) { e.pets.Pets[next].HP = 0 }, func(e *entity) { e.pets.Pets[next].HP = 10 }},
		{"riding", func(e *entity) { e.pets.Ride = next }, func(e *entity) { e.pets.Ride = -1 }},
		{"not standby", func(e *entity) { e.pets.Standby &^= 1 << next }, func(e *entity) { e.pets.Standby |= 1 << next }},
		{"current fainted", func(e *entity) { e.pets.Pets[old].HP = 0 }, func(e *entity) { e.pets.Pets[old].HP = 10 }},
		{"current riding", func(e *entity) { e.pets.Ride = old }, func(e *entity) { e.pets.Ride = -1 }},
		{"not capped", func(e *entity) { e.pets.Pets[old].Level = 139 }, func(e *entity) { e.pets.Pets[old].Level = 140 }},
	}
	for _, check := range checks {
		w.Do(func() { check.setup(w.players[id]) })
		cl.take()
		rotate.PetStateAutomatic(id, next)
		var battle int
		w.Do(func() { e := w.players[id]; battle = e.pets.Battle; check.cleanup(e) })
		if battle != old {
			t.Errorf("%s：不应改变出战宠，得到 %d", check.name, battle)
		}
		if _, ok := find[*proto.Pets](cl.take()); ok {
			t.Errorf("%s：不应确认换宠", check.name)
		}
	}
}

// 自动化保护只改变新路径，原来的宠物状态指令仍走已有处理。
func TestAutomaticGuardDoesNotChangeManualPetState(t *testing.T) {
	w, db, g := setup(t)
	c, _ := petOwner(t, w, db, "manualpet", 20, 100)
	id := int(c.ID)
	slot := givePet(t, w, id, petEnemy(t, g, 1), 10)
	w.Do(func() { w.players[id].trade = &trade{} })
	w.PetState(id, slot, "battle")
	var actual int
	w.Do(func() { e := w.players[id]; actual = e.pets.Battle; e.trade = nil })
	if actual != slot {
		t.Fatalf("原手动指令行为改变：%d", actual)
	}
}
