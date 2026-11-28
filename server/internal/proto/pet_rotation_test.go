package proto

import "testing"

func TestPetStateAutomaticIsOptional(t *testing.T) {
	for _, tc := range []struct {
		input     string
		automatic bool
	}{
		{`{"t":"PetState","slot":1,"state":"battle"}`, false},
		{`{"t":"PetState","slot":1,"state":"battle","automatic":true}`, true},
	} {
		decoded, err := DecodeClient([]byte(tc.input))
		if err != nil {
			t.Fatal(err)
		}
		message, ok := decoded.(*PetState)
		if !ok || message.Automatic != tc.automatic || message.Slot != 1 || message.State != "battle" {
			t.Fatalf("PetState 解码错误：%+v", decoded)
		}
	}
}
