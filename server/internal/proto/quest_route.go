package proto

import (
	"encoding/json"
	"fmt"
)

// UnmarshalJSON rejects incomplete coordinate objects rather than silently
// treating an omitted field as a valid zero coordinate.
func (m *QuestRouteReq) UnmarshalJSON(b []byte) error {
	var raw struct {
		Request int             `json:"request"`
		Quest   string          `json:"quest"`
		Goal    json.RawMessage `json:"goal"`
	}
	if err := json.Unmarshal(b, &raw); err != nil {
		return err
	}
	*m = QuestRouteReq{Request: raw.Request, Quest: raw.Quest}
	if len(raw.Goal) == 0 || string(raw.Goal) == "null" {
		return nil
	}
	var point struct {
		Floor *int `json:"floor"`
		X     *int `json:"x"`
		Y     *int `json:"y"`
	}
	if err := json.Unmarshal(raw.Goal, &point); err != nil {
		return err
	}
	if point.Floor == nil || point.X == nil || point.Y == nil {
		return fmt.Errorf("incomplete route goal")
	}
	m.Goal = &RoutePoint{Floor: *point.Floor, X: *point.X, Y: *point.Y}
	return nil
}
