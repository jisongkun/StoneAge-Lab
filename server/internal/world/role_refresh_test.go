package world

import (
	"reflect"
	"testing"

	"sa/server/internal/proto"
)

func TestRoleRefreshOnlyReturnsSnapshotsToCurrentClient(t *testing.T) {
	w, db, _ := setup(t)
	role := newChar(t, db, "role-refresh", 1006, 15, 22)
	client, stranger := &fakeClient{}, &fakeClient{}
	w.Enter(role, client)
	client.take()

	w.RefreshRole(int(role.ID), stranger, 11)
	denied := stranger.take()
	result, ok := find[*proto.RoleRefreshResult](denied)
	if len(denied) != 1 || !ok || result.OK || result.Request != 11 || len(client.take()) != 0 {
		t.Fatalf("refresh disclosed snapshots to another client: %#v", denied)
	}

	w.RefreshRole(int(role.ID), client, 12)
	snapshots := client.take()
	var types []reflect.Type
	for _, msg := range snapshots {
		types = append(types, reflect.TypeOf(msg))
	}
	want := []reflect.Type{reflect.TypeFor[*proto.Status](), reflect.TypeFor[*proto.Inventory](),
		reflect.TypeFor[*proto.Pets](), reflect.TypeFor[*proto.QuestLog](), reflect.TypeFor[*proto.RoleRefreshResult]()}
	if !reflect.DeepEqual(types, want) {
		t.Fatalf("refresh messages %v, want %v", types, want)
	}
	status, _ := find[*proto.Status](snapshots)
	result, _ = find[*proto.RoleRefreshResult](snapshots)
	if status.Name != role.Name || !result.OK || result.Request != 12 {
		t.Fatalf("unexpected role or receipt: %+v %+v", status, result)
	}
}
