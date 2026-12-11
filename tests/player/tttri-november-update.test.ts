import { readFile } from "node:fs/promises";
import path from "node:path";

import { loadPbres } from "@pbdh/contract-runtime";
import { describe, expect, test } from "vitest";

import { validateResourcePackageCandidate } from "../../apps/player/src/resources/resource-package-validator.ts";

const root = path.resolve("apps/player/public/system-packages/tttri");
const domainCardsRoot = "领域卡";

const loaded = await loadPbres(
  new Uint8Array(await readFile(path.join(root, "resources/tttri.pbres"))),
  validateResourcePackageCandidate,
);
if (!loaded.candidate) throw new Error(JSON.stringify(loaded.diagnostics, null, 2));
const resources = loaded.candidate.document.resources;
const assets = loaded.candidate.document.assets;
const modules = JSON.parse(await readFile(path.join(root, "modules.json"), "utf8")) as Array<{
  ID: string;
  选项?: string[];
}>;

type Data = Record<string, unknown>;

const findResource = (id: string) => resources.find((resource) => resource.id === id);
const dataOf = (id: string) => findResource(id)?.data as Data;

describe("TTTRI 2026-11-26 次选领域与近卫分支", () => {
  test("暗流与聚焦各 21 张领域卡，等级与回想与文档卡片头一致", () => {
    for (const domain of ["暗流", "聚焦"]) {
      const cards = resources.filter((resource) => resource.template.id === "领域卡" && resource.path.startsWith(`${domainCardsRoot}/${domain}/`));
      expect(cards).toHaveLength(21);
      expect(cards.filter((resource) => dataOf(resource.id)!["等级"] === "1")).toHaveLength(3);
      for (let level = 2; level <= 10; level += 1) {
        expect(cards.filter((resource) => dataOf(resource.id)!["等级"] === String(level))).toHaveLength(2);
      }
      expect(cards.every((resource) => resource.presentation?.mode === "image")).toBe(true);
      expect(cards.every((resource) => typeof (resource.media as Record<string, string> | undefined)?.portrait === "string")).toBe(true);
    }
    expect(findResource("领域卡:暗流:大红按钮")?.data).toMatchObject({
      名称: "大红按钮", 类型: "领域卡", 领域: "暗流", 等级: "1", 属性: "能力", 回想: "1", 简介: "",
      特性描述: expect.stringContaining("将掷骰结果转变为恐惧成功"),
    });
    expect(dataOf("领域卡:聚焦:日暮寻路")!["回想"]).toBe("0");
    expect(dataOf("领域卡:暗流:旧日重燃")).toMatchObject({ 等级: "10", 属性: "法术", 回想: "4" });
    expect(dataOf("领域卡:聚焦:明暗虚实")).toMatchObject({ 等级: "8", 属性: "法术" });
    expect(String(dataOf("领域卡:暗流:洞见当下")!["特性描述"])).toContain("缓速填装");
    expect(String(dataOf("领域卡:聚焦:“我已挥剑”")!["特性描述"])).toContain("你的当下将重拾过往");
  });

  test("卡面资产按 750×1050 webp 登记，且与卡片一一对应", () => {
    const domainCards = resources.filter((resource) => resource.template.id === "领域卡" && /^领域卡\/(暗流|聚焦)\//u.test(resource.path));
    const portraits = domainCards.map((resource) => (resource.media as Record<string, string>).portrait);
    expect(new Set(portraits).size).toBe(42);
    for (const portrait of portraits) {
      const asset = assets.find((candidate) => candidate.id === portrait);
      expect(asset).toMatchObject({ mediaType: "image/webp", width: "750", height: "1050" });
    }
  });

  test("新增近卫三支子职各五阶，染色与镜像字段按既有约定落盘", () => {
    const names = ["解放者", "撼地者", "本源近卫"];
    const subclasses = resources.filter((resource) => resource.template.id === "罗德岛子职" && names.includes(String(dataOf(resource.id)!["名称"])));
    expect(subclasses).toHaveLength(15);
    for (const name of names) {
      const stages = subclasses.filter((resource) => dataOf(resource.id)!["名称"] === name);
      expect(stages.map((resource) => dataOf(resource.id)!["阶段"]).sort()).toEqual(["T1", "T2", "T3", "T4X", "T4Y"]);
      expect(stages.every((resource) => dataOf(resource.id)!["主职"] === "近卫")).toBe(true);
    }
    expect(dataOf("子职:近卫:解放者:T2")).toMatchObject({
      等级: "正式", 推荐次领域: "聚焦、远见", 武器原型: "带鞘的剑 近距离/双手 d8+3/物理",
      特性: [{ 特性名称: "剑锋所指+", 特性描述: expect.stringContaining(":red[**任意敌人**]") }],
    });
    expect(dataOf("子职:近卫:解放者:T3")).toMatchObject({
      子职特性: expect.stringContaining("剑锋所指++："),
      职业特性: expect.stringContaining("*\\*孤立：只能成为攻击、恐惧动作或反应动作的目标。*"),
    });
    expect(dataOf("子职:近卫:解放者:T4Y")).toMatchObject({
      职业特性: expect.stringContaining("亮剑时刻："),
      武器原型: "带鞘的剑 近距离/双手 d8+9/物理",
    });
    expect(dataOf("子职:近卫:撼地者:T1")).toMatchObject({
      推荐次领域: "暗流、迅攻", 武器原型: "战锤 近距离/双手 d12/物理",
    });
    // 本源近卫每阶元素损伤表数值不同，保留原文而不是灰色指引。
    expect(String(dataOf("子职:近卫:本源近卫:T2")!["子职提升"])).toContain("*:gray[***神经损伤：");
    expect(String(dataOf("子职:近卫:本源近卫:T2")!["子职提升"])).toContain(":red[**获得-7减值**]");
    expect(String(dataOf("子职:近卫:本源近卫:T4Y")!["子职提升"])).toContain(":purple[**d10+4**]");
  });

  test("次领域选项补入暗流与聚焦，否则选卡会被领域筛选掉", () => {
    const secondary = modules.find((module) => module.ID === "secondary-domain");
    expect(secondary?.选项).toEqual([
      "暗流", "奥术", "工业", "攻坚", "坚阵", "精准", "聚焦", "秘行", "奇迹", "心界", "迅攻", "远见", "支柱",
    ]);
  });
});
