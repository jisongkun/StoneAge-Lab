package proto

import (
	"encoding/json"
	"testing"
)

func TestQuestRouteRequestRetainsCoordinateGoal(t *testing.T) {
	msg, err := DecodeClient([]byte(`{"t":"QuestRouteReq","request":42,"quest":"","goal":{"floor":2009,"x":25,"y":37}}`))
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(msg)
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		Goal *struct {
			Floor int `json:"floor"`
			X     int `json:"x"`
			Y     int `json:"y"`
		} `json:"goal"`
	}
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if got.Goal == nil || got.Goal.Floor != 2009 || got.Goal.X != 25 || got.Goal.Y != 37 {
		t.Fatalf("coordinate goal lost in decoding: %s", raw)
	}
}

func TestQuestRouteRequestRejectsIncompleteGoal(t *testing.T) {
	for _, goal := range []string{`{}`, `{"floor":2009,"x":0}`, `{"floor":2009,"y":0}`, `{"x":0,"y":0}`, `{"floor":2009,"x":null,"y":0}`} {
		_, err := DecodeClient([]byte(`{"t":"QuestRouteReq","goal":` + goal + `}`))
		if err == nil {
			t.Errorf("accepted incomplete goal %s", goal)
		}
	}
	if _, err := DecodeClient([]byte(`{"t":"QuestRouteReq","goal":{"floor":2009,"x":0,"y":0}}`)); err != nil {
		t.Fatalf("zero coordinates are valid fields: %v", err)
	}
}
