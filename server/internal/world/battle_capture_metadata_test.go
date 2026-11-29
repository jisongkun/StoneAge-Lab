package world

import (
	"encoding/json"
	"testing"

	"sa/server/internal/battle"
	"sa/server/internal/proto"
)

func TestBattleCaptureEligibilityMessages(t *testing.T) {
	w, db, _ := setup(t)
	a := newChar(t, db, "capturemetadataa", 1000, 47, 82)
	b := newChar(t, db, "capturemetadatab", 1000, 48, 82)
	c := newChar(t, db, "capturemetadatac", 1000, 49, 82)
	ca, cb, cc := &fakeClient{}, &fakeClient{}, &fakeClient{}
	w.Enter(a, ca)
	w.Enter(b, cb)
	w.Enter(c, cc)
	ca.take()
	cb.take()
	cc.take()
	w.Do(func() {
		enemies := []*battle.Fighter{
			{Slot: 10, Name: "eligible", HP: 100, MaxHP: 100, Seed: &battle.PetSeed{Capture: true}},
			{Slot: 11, Name: "ineligible", HP: 100, MaxHP: 100, Seed: &battle.PetSeed{Capture: false}},
			{Slot: 12, Name: "unknown", HP: 100, MaxHP: 100},
		}
		w.startBattleWith(w.players[int(a.ID)], enemies, nil, func(string, []*entity) {})
	})
	check := func(msg proto.Message, expected map[int]string) {
		t.Helper()
		raw, err := proto.Encode(msg)
		if err != nil {
			t.Fatal(err)
		}
		var payload struct {
			Fighters []map[string]any `json:"fighters"`
		}
		if err := json.Unmarshal(raw, &payload); err != nil {
			t.Fatal(err)
		}
		found := make(map[int]bool)
		for _, f := range payload.Fighters {
			slot, _ := f["slot"].(float64)
			want, ok := expected[int(slot)]
			if !ok {
				continue
			}
			found[int(slot)] = true
			got, present := f["captureEligibility"]
			if want == "" {
				if present {
					t.Errorf("slot %d: expected unknown, got %v", int(slot), got)
				}
			} else if !present || got != want {
				t.Errorf("slot %d: got %v, want %s", int(slot), got, want)
			}
		}
		for slot := range expected {
			if !found[slot] {
				t.Errorf("slot %d missing from %s", slot, raw)
			}
		}
	}
	start, ok := find[*proto.BattleStart](ca.take())
	if !ok {
		t.Fatal("missing initial BattleStart")
	}
	check(start, map[int]string{0: "", 10: "eligible", 11: "ineligible", 12: ""})
	w.Do(func() {
		owner := w.players[int(a.ID)]
		w.startWatch(w.players[int(c.ID)], owner.fight.room)
		// A late entrant must receive the current fighter data, not a stale initial snapshot.
		owner.fight.b.F[10].Seed.Capture = false
		w.rescueEntry(w.players[int(b.ID)], owner)
	})
	watched, ok := find[*proto.BattleStart](cc.take())
	if !ok {
		t.Fatal("missing watcher BattleStart")
	}
	check(watched, map[int]string{10: "eligible", 11: "ineligible", 12: ""})
	joined, ok := find[*proto.BattleStart](cb.take())
	if !ok {
		t.Fatal("missing rescue entrant BattleStart")
	}
	check(joined, map[int]string{10: "ineligible", 11: "ineligible", 12: ""})
	notice, ok := find[*proto.BattleJoin](ca.take())
	if !ok {
		t.Fatal("missing BattleJoin")
	}
	check(notice, map[int]string{1: ""})
}

func TestCaptureEligibilityDoesNotExposeNonEnemySeed(t *testing.T) {
	for _, f := range []*battle.Fighter{
		{Player: true, Seed: &battle.PetSeed{Capture: true}},
		{Pet: true, Seed: &battle.PetSeed{Capture: false}},
	} {
		info := (&World{}).fighterInfo(&battleRoom{}, f)
		raw, err := json.Marshal(info)
		if err != nil {
			t.Fatal(err)
		}
		var fields map[string]any
		if err := json.Unmarshal(raw, &fields); err != nil {
			t.Fatal(err)
		}
		if _, ok := fields["captureEligibility"]; ok {
			t.Errorf("non-enemy eligibility must be unknown: %s", raw)
		}
	}
}
