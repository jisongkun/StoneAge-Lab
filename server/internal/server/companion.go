package server

import (
	"context"
	"crypto/rand"
	"net/http"
	"slices"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"sa/server/internal/proto"
)

const (
	companionInviteTTL = 2 * time.Minute
	companionReplyTTL  = 8 * time.Second
)

type companionHub struct {
	mu     sync.Mutex
	owners map[*session]*companionRoom
	tokens map[string]*companionRoom
}

type companionRoom struct {
	owner   *session
	id      string
	resume  string
	expires time.Time
	state   proto.CompanionSnapshot
	viewer  *companionViewer
	seq     int
	waiting *time.Timer
	last    *companionFrame
}

type companionViewer struct {
	cancel context.CancelFunc
	out    chan companionFrame
}

type companionFrame struct {
	Type    string                   `json:"t"`
	Token   string                   `json:"token,omitempty"`
	State   *proto.CompanionSnapshot `json:"state,omitempty"`
	Seq     int                      `json:"seq,omitempty"`
	Busy    bool                     `json:"busy,omitempty"`
	Last    *companionFrame          `json:"last,omitempty"`
	OK      bool                     `json:"ok,omitempty"`
	Message string                   `json:"message,omitempty"`
}

type companionInput struct {
	Type   string `json:"t"`
	Token  string `json:"token"`
	Seq    int    `json:"seq"`
	Action string `json:"action"`
	Quest  string `json:"quest"`
}

func companionString(s string, max int) string {
	if utf8.RuneCountInString(s) > max {
		return string([]rune(s)[:max])
	}
	return s
}

func companionState(owner *session, state proto.CompanionSnapshot) proto.CompanionSnapshot {
	state.Name = owner.char.Name
	state.Map = companionString(state.Map, 80)
	state.Current = companionString(state.Current, 120)
	state.Status = companionString(state.Status, 260)
	state.Running = companionString(state.Running, 32)
	state.MaxHp = max(0, state.MaxHp)
	state.HP = max(0, min(state.HP, state.MaxHp))
	tasks := make([]proto.CompanionTask, 0, min(32, len(state.Tasks)))
	for _, task := range state.Tasks[:cap(tasks)] {
		if task.ID != "" && len(task.ID) <= 32 && utf8.ValidString(task.ID) {
			tasks = append(tasks, proto.CompanionTask{ID: task.ID, Title: companionString(task.Title, 80)})
		}
	}
	state.Tasks = tasks
	return state
}

func (p *companionViewer) enqueue(frame companionFrame) {
	if p == nil {
		return
	}
	select {
	case p.out <- frame:
	default:
		p.cancel()
	}
}

func (h *companionHub) end(owner *session, id string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if room := h.owners[owner]; room != nil && (id == "" || room.id == id) {
		h.remove(room)
	}
}

// remove is called with the hub lock held.
func (h *companionHub) remove(room *companionRoom) {
	delete(h.owners, room.owner)
	delete(h.tokens, room.id)
	delete(h.tokens, room.resume)
	if room.waiting != nil {
		room.waiting.Stop()
	}
	room.viewer.enqueue(companionFrame{Type: "ended", Message: "游戏页面已退出角色或断开双屏助手。"})
}

func (h *companionHub) create(owner *session, state proto.CompanionSnapshot) {
	room := &companionRoom{owner: owner, id: rand.Text(), expires: time.Now().Add(companionInviteTTL), state: companionState(owner, state)}
	h.mu.Lock()
	if h.owners == nil {
		h.owners = make(map[*session]*companionRoom)
		h.tokens = make(map[string]*companionRoom)
	}
	if previous := h.owners[owner]; previous != nil {
		h.remove(previous)
	}
	h.owners[owner], h.tokens[room.id] = room, room
	h.mu.Unlock()
	owner.Send(&proto.CompanionLink{Token: room.id, TtlSeconds: int(companionInviteTTL / time.Second)})
}

func (h *companionHub) update(owner *session, m *proto.CompanionState) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if room := h.owners[owner]; room != nil && m.ID == room.id {
		room.state = companionState(owner, m.State)
		state := room.state
		room.viewer.enqueue(companionFrame{Type: "state", State: &state})
	}
}

func (h *companionHub) finish(owner *session, m *proto.CompanionResult) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if room := h.owners[owner]; room != nil && m.ID == room.id && m.Seq == room.seq && room.waiting != nil {
		h.complete(room, m.OK, companionString(m.Message, 260))
	}
}

// complete is called with the hub lock held.
func (h *companionHub) complete(room *companionRoom, ok bool, message string) {
	room.waiting.Stop()
	room.waiting = nil
	frame := companionFrame{Type: "result", Seq: room.seq, OK: ok, Message: message}
	room.last = &frame
	room.viewer.enqueue(frame)
}

func (h *companionHub) attach(m companionInput, viewer *companionViewer) (*companionRoom, companionFrame) {
	h.mu.Lock()
	defer h.mu.Unlock()
	room := h.tokens[m.Token]
	if room == nil || (m.Type != "pair" && m.Type != "resume") ||
		(m.Type == "pair" && (m.Token != room.id || !time.Now().Before(room.expires))) ||
		(m.Type == "resume" && m.Token != room.resume) {
		return nil, companionFrame{Type: "ended", Message: "链接已过期或使用，请在游戏页面生成新的助手链接。"}
	}
	if room.viewer != nil {
		return nil, companionFrame{Type: "retry"}
	}
	if m.Type == "pair" {
		delete(h.tokens, room.id)
		room.resume = rand.Text()
		h.tokens[room.resume] = room
	}
	room.viewer = viewer
	state := room.state
	return room, companionFrame{Type: "ready", Token: room.resume, State: &state, Seq: room.seq, Busy: room.waiting != nil, Last: room.last}
}

func (h *companionHub) detach(room *companionRoom, viewer *companionViewer) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if room.viewer == viewer {
		room.viewer = nil
	}
}

func (h *companionHub) command(room *companionRoom, viewer *companionViewer, m companionInput) {
	h.mu.Lock()
	if h.owners[room.owner] != room || room.viewer != viewer {
		h.mu.Unlock()
		return
	}
	var reject string
	switch {
	case m.Seq <= room.seq || m.Seq > 1<<31-1:
		reject = "这个请求已处理。"
	case room.waiting != nil:
		reject = "上一条请求仍在处理。"
	case m.Action == "start" && room.state.CanStart && room.state.Running == "" &&
		slices.ContainsFunc(room.state.Tasks, func(task proto.CompanionTask) bool { return task.ID == m.Quest }):
	case m.Action == "stop" && m.Quest == "" && room.state.Running != "":
	default:
		reject = "角色当前无法执行此操作。"
	}
	if reject != "" {
		viewer.enqueue(companionFrame{Type: "result", Seq: m.Seq, Message: reject})
		h.mu.Unlock()
		return
	}
	room.seq = m.Seq
	room.last = nil
	room.waiting = time.AfterFunc(companionReplyTTL, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		if h.owners[room.owner] == room && room.seq == m.Seq && room.waiting != nil {
			h.complete(room, false, "游戏页面未回应，请查看任务状态后再试。")
		}
	})
	h.mu.Unlock()
	room.owner.Send(&proto.CompanionCommand{ID: room.id, Seq: m.Seq, Action: m.Action, Quest: m.Quest})
}

func (s *Server) serveCompanion(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	conn.SetReadLimit(2048)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	handshake, finish := context.WithTimeout(ctx, 5*time.Second)
	var intro companionInput
	err = wsjson.Read(handshake, conn, &intro)
	finish()
	if err != nil {
		return
	}
	viewer := &companionViewer{cancel: cancel, out: make(chan companionFrame, 8)}
	room, ready := s.companions.attach(intro, viewer)
	if room != nil {
		defer s.companions.detach(room, viewer)
	}
	write := func(frame companionFrame) error {
		deadline, done := context.WithTimeout(ctx, 5*time.Second)
		defer done()
		return wsjson.Write(deadline, conn, frame)
	}
	if write(ready) != nil || room == nil {
		return
	}
	go func() {
		defer cancel()
		for {
			select {
			case <-ctx.Done():
				return
			case frame := <-viewer.out:
				if write(frame) != nil || frame.Type == "ended" {
					return
				}
			}
		}
	}()
	for {
		var input companionInput
		if err := wsjson.Read(ctx, conn, &input); err != nil {
			break
		}
		if input.Type != "command" {
			continue
		}
		s.companions.command(room, viewer, input)
	}
}
