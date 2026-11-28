// knowledge-export writes directory volumes from exactly the records loaded by the game.
package main

import (
	"encoding/json"
	"fmt"
	"log"
	"maps"
	"os"
	"slices"
	"strings"

	"sa/server/internal/data"
	"sa/server/internal/world"
)

type section struct {
	Title string `json:"title"`
	Text  string `json:"text"`
}
type source struct {
	Label string `json:"label"`
	URL   string `json:"url"`
}
type volume struct {
	ID       string    `json:"id"`
	Category string    `json:"category"`
	Era      string    `json:"era"`
	Title    string    `json:"title"`
	Aliases  []string  `json:"aliases"`
	Summary  string    `json:"summary"`
	Sections []section `json:"sections"`
	Sources  []source  `json:"sources"`
}
type directory struct {
	category, prefix, path, summary string
	volumes                         map[int]*volume
}

func (d *directory) add(id int, name, detail string) {
	page := id / 50
	v := d.volumes[page]
	if v == nil {
		start := page * 50
		v = &volume{ID: fmt.Sprintf("game-%s-%d", d.prefix, start), Category: d.category, Era: "本服 8.0",
			Title: fmt.Sprintf("%s目录 · 编号 %d–%d", d.category, start, start+49), Aliases: []string{},
			Summary: d.summary, Sources: []source{{"本服数据 · " + d.path, "repo:/" + d.path}}}
		d.volumes[page] = v
	}
	v.Sections = append(v.Sections, section{fmt.Sprintf("%s（%d）", name, id), detail})
}

func main() {
	if len(os.Args) != 2 {
		log.Fatal("usage: knowledge-export GAMEDATA")
	}
	g, err := data.Load(os.Args[1])
	if err != nil {
		log.Fatal(err)
	}
	newDir := func(cat, key, path, summary string) *directory {
		return &directory{cat, key, path, summary, map[int]*volume{}}
	}
	items := newDir("物品装备", "items", "gamedata/item/itemset6.txt", "按物品编号查效果、基础价格和成分。商店可另外定价。")
	food := newDir("料理", "food", "gamedata/item/itemset6.txt", "本服类型为料理的道具。成分是加工数据，具体配料与产物有随机性。")
	magic := newDir("精灵魔法", "magic", "gamedata/battle/magic.txt", "各级咒术的作用及使用场合。装备附带的咒术消耗取决于所穿道具。")
	pets := newDir("宠物", "pets", "gamedata/battle/enemybase1.txt", "敌宠模板包含可驯养宠物及战斗专用敌人。属性按地、水、火、风列出，技能格数来自模板。")
	skills := newDir("技能", "skills", "gamedata/battle/petskill2.txt", "宠物技能效果和基础学费。实际教学项目与费用取决于技能店。")
	rides := newDir("骑乘", "rides", "gamedata/ride/familyridefunction.lua", "按宠物原形象查骑乘按钮名单。骑乘需忠诚度达到 100，宠物最多比人物高 10 级，还需满足认证等级及对应形象或骑乘书条件。")
	floors := newDir("地图", "maps", "gamedata/map", "各楼层的地图尺寸及本服加载的换图格数。原文件中无法识别的字标为“字迹无法识别”；剧情传送可能另有条件。")
	shops := newDir("商店", "shops", "gamedata/npc", "按楼层查店员位置及配置名称。道具店最多显示前 32 项；开店条件、价格和可购项目以游戏窗口为准。坐标为 NPC 出生区域中心。")
	merged := newDir("合成", "merge", "gamedata/item/itematom.txt", "服务端加工识别这些成分，使用材料前可在物品目录核对数值。")
	for _, id := range slices.Sorted(maps.Keys(g.Items)) {
		i := g.Items[id]
		d := items
		if i.Type == data.ItemDish {
			d = food
		}
		memo := strings.Join(strings.Fields(i.Memo), " ")
		detail := fmt.Sprintf("%s　基础价格 %d 石币。", memo, i.Cost)
		var ingredients []string
		for _, ing := range i.Ings {
			ingredients = append(ingredients, fmt.Sprintf("%s %d", ing.Name, ing.Value))
		}
		if len(ingredients) > 0 {
			detail += " 成分：" + strings.Join(ingredients, "、") + "。"
		}
		if i.MagicID >= 0 && g.Battle.Magics[i.MagicID] != nil {
			detail += fmt.Sprintf(" 附带%s，消耗 %d 气力。", g.Battle.Magics[i.MagicID].Name, i.MagicMP)
		}
		if i.CanMergeTo {
			detail += " 可由加工产出。"
		}
		if i.NeedProfession > 0 {
			detail += " 需要相应职业。"
		}
		d.add(id, i.Name, strings.TrimSpace(detail))
	}
	field := func(code int) string { return map[int]string{0: "平时和战斗", 1: "战斗", 2: "平时"}[code] }
	for _, id := range slices.Sorted(maps.Keys(g.Battle.Magics)) {
		m := g.Battle.Magics[id]
		magic.add(id, m.Name, fmt.Sprintf("%s　使用场合：%s。", m.Comment, field(m.Field)))
	}
	for _, id := range slices.Sorted(maps.Keys(g.Battle.Skills)) {
		s := g.Battle.Skills[id]
		skills.add(id, s.Name, fmt.Sprintf("%s　场合：%s。基础学费 %d 石币。", s.Comment, field(s.Field), s.Price))
	}
	for _, id := range slices.Sorted(maps.Keys(g.Battle.Temps)) {
		p := g.Battle.Temps[id]
		pets.add(id, p.Name, fmt.Sprintf("地 %d、水 %d、火 %d、风 %d。技能栏 %d，形象 %d。成长参数（体、腕、耐、敏）为 %d、%d、%d、%d。", p.Attr[0], p.Attr[1], p.Attr[2], p.Attr[3], p.Slot, p.Image, p.Base[0], p.Base[1], p.Base[2], p.Base[3]))
	}
	for n, id := range g.Ride.RidePets {
		name := "骑宠"
		if n < len(g.Ride.PetNames) {
			name = g.Ride.PetNames[n]
		}
		detail := "人物和宠物形象须能在骑乘表中配对。"
		if bit := slices.Index(g.Ride.PetList, id); bit >= 0 {
			detail = fmt.Sprintf("对应骑宠证书位 %d（从零计）。", bit)
		}
		if g.Ride.ManorIndex(id) >= 0 {
			detail = "庄园骑宠，需学会对应骑乘书。"
		}
		rides.add(id, name, detail)
	}
	for _, id := range slices.Sorted(maps.Keys(g.Floors)) {
		f := g.Floors[id]
		floors.add(id, strings.ReplaceAll(f.Name, "�", "［字迹无法识别］"), fmt.Sprintf("地图宽 %d 格、高 %d 格。已加载 %d 个传送格，%d 条 NPC 配置。", f.W, f.H, len(g.Warps[id]), len(g.NPCs[id])))
		for _, n := range g.NPCs[id] {
			key := ""
			switch n.Function {
			case "ItemShop":
				key = "ItemList"
			case "PetSkillShop":
				key = "pet_skill"
			default:
				continue
			}
			list, _ := data.ArgField(n.Arg, key)
			detail := fmt.Sprintf("%s (%d,%d)。", f.Name, n.X, n.Y)
			if list != "" {
				detail += fmt.Sprintf(" %s 配置编号：%s。", map[string]string{"ItemList": "商品", "pet_skill": "技能"}[key], list)
			} else {
				detail += " 配置中无固定销售编号。"
			}
			var names []string
			if n.Function == "ItemShop" {
				for _, item := range world.KnowledgeShopItems(g, n.Arg) {
					names = append(names, fmt.Sprintf("%s（%d）", item.Name, item.ID))
				}
			} else {
				for _, skill := range world.KnowledgeShopSkills(g, n.Arg) {
					names = append(names, fmt.Sprintf("%s（%d）", skill.Name, skill.ID))
				}
			}
			if len(names) > 0 {
				detail += " 可识别的配置名称：" + strings.Join(names, "、") + "。"
			}
			shops.add(id, n.Name, detail)
		}
	}
	for _, v := range shops.volumes {
		v.Sources = append(v.Sources,
			source{"本服物品名称", "repo:/gamedata/item/itemset6.txt"},
			source{"本服宠物技能名称", "repo:/gamedata/battle/petskill2.txt"})
	}
	// Atoms are keyed by name rather than a numeric game ID.
	atoms := slices.Sorted(maps.Keys(g.Atoms))
	out := []*volume{{ID: "game-merge-atoms", Category: merged.category, Era: "本服 8.0", Title: "合成素材与成分", Aliases: []string{"加工", "配方"}, Summary: merged.summary,
		Sections: []section{{"素材名录", strings.Join(atoms, "、")}, {"加工与料理", "选取能用于加工的材料，再用宠物的加工或料理技能。料理和普通道具混用会消耗材料。成分数值受宠物与随机浮动影响，目标道具须允许加工产出。"}},
		Sources:  []source{{"本服成分表", "repo:/" + merged.path}, {"本服合成判定", "repo:/server/internal/world/merge.go"}}}}
	for _, d := range []*directory{items, food, magic, pets, skills, rides, floors, shops} {
		for _, k := range slices.Sorted(maps.Keys(d.volumes)) {
			out = append(out, d.volumes[k])
		}
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(out); err != nil {
		log.Fatal(err)
	}
}
