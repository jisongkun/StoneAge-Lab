package world

import "sa/server/internal/proto"

// RefreshRole resends the current role's normal snapshots on its own session.
func (w *World) RefreshRole(id int, client Client, request int) {
	w.Do(func() {
		result := &proto.RoleRefreshResult{Request: request}
		e := w.players[id]
		if request <= 0 || e == nil || e.client != client || e.fight != nil || e.watch != nil {
			result.Message = "角色当前无法刷新资料"
			client.Send(result)
			return
		}
		client.Send(w.statusOf(e))
		client.Send(w.inventoryOf(e))
		w.sendPets(e)
		w.sendQuests(e)
		result.OK = true
		client.Send(result)
	})
}
