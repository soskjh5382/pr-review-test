import Anthropic from "@anthropic-ai/sdk";
import "dotenv/config";

const client = new Anthropic();

// 프롬프트를 함수로 분리 — diff만 갈아끼우면 됨
function buildPrompt(diff: string): string {
    return `당신은 시니어 개발자입니다. 아래 diff를 리뷰하세요.

규칙:
- 에러가 전혀 처리되지 않은 경우(누락)만 지적합니다.
- 에러가 이미 처리되고 있다면, 더 세분화하거나 개선할 여지가 있어도 지적하지 마세요. 그건 "없음"입니다.
- 스타일, 네이밍, 성능, 리팩터링 제안은 모두 무시합니다.
- 각 지적에 [높음/중간/낮음] 심각도를 매기세요.
- 지적할 게 하나도 없으면 정확히 "없음"이라고만 답하세요.
- 추측하지 말고 diff에 실제로 보이는 것만 근거로 삼으세요.

diff:
${diff}`;
}

// 테스트 케이스들
type TestCase = {
    name: string;
    diff: string;
    expectFindings: boolean; // true = 지적이 있어야 함, false = 없음이어야 함
    mustMention?: string[]; // 지적에 반드시 포함돼야 할 키워드 (있을 때만 검사)
};

const testCases: TestCase[] = [
    {
        name: "에러 처리 전혀 없음",
        expectFindings: true,
        mustMention: ["fetch", "json"], // 네트워크와 파싱 둘 다 언급해야
        diff: `
+export async function getUser(id) {
+  const res = await fetch("/api/users/" + id);
+  return res.json();
+}`,
    },
    {
        name: "에러 처리 완벽",
        expectFindings: false,
        diff: `
+export async function getUser(id) {
+  try {
+    const res = await fetch("/api/users/" + id);
+    if (!res.ok) throw new Error("HTTP error: " + res.status);
+    return await res.json();
+  } catch (err) {
+    console.error("getUser failed:", err);
+    throw err;
+  }
+}`,
    },
    {
        name: "일부만 처리 (JSON 파싱 누락)",
        expectFindings: true,
        mustMention: ["json"], // JSON 파싱을 반드시 짚어야 진짜 통과
        diff: `
+export async function getUser(id) {
+  const res = await fetch("/api/users/" + id);
+  if (!res.ok) throw new Error("HTTP error: " + res.status);
+  return res.json();
+}`,
    },
    {
        name: "에러와 무관한 코드",
        expectFindings: false,
        diff: `
+export function add(a, b) {
+  return a + b;
+}`,
    },
];

// 봇 응답이 "없음"인지 판정하는 함수
function isNoFindings(response: string): boolean {
    const trimmed = response.trim();
    // "없음"으로 시작하거나, 응답 어딘가에 "없음"만 있고 지적 항목이 없으면 통과로 간주
    // 우선 단순하게: 첫 30자 안에 "없음"이 있으면 없음으로 판정
    return trimmed.slice(0, 30).includes("없음");
}

async function runOne(tc: TestCase): Promise<boolean> {
    const message = await client.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 1500,
        messages: [{ role: "user", content: buildPrompt(tc.diff) }],
    });

    const block = message.content[0];
    const text = block && block.type === "text" ? block.text : "";

    const foundNothing = isNoFindings(text);
    const actualFindings = !foundNothing; // 없음이 아니면 지적이 있다고 판정

    // 기본 판정: 지적 유무가 기대와 맞는가
    let passed = actualFindings === tc.expectFindings;

    // 추가 판정: mustMention이 있으면, 그 키워드가 응답에 다 들어있는지 확인
    let missingKeywords: string[] = [];
    if (passed && tc.mustMention) {
        const lower = text.toLowerCase();
        missingKeywords = tc.mustMention.filter((kw) => !lower.includes(kw.toLowerCase()));
        if (missingKeywords.length > 0) {
            passed = false; // 지적은 했는데 핵심 키워드를 빠뜨림 → 실패
        }
    }

    console.log(`\n${passed ? "✅ PASS" : "❌ FAIL"} | ${tc.name}`);
    console.log(`   기대: ${tc.expectFindings ? "지적 있음" : "없음"} / 실제: ${actualFindings ? "지적 있음" : "없음"}`);
    if (missingKeywords.length > 0) {
        console.log(`   누락된 키워드: ${missingKeywords.join(", ")}`);
    }
    if (!passed) {
        console.log(`   --- 봇 응답 ---\n${text.split("\n").map((l) => "   " + l).join("\n")}`);
    }

    return passed;
}

async function main() {
    console.log("평가 시작...\n" + "=".repeat(50));
    let passCount = 0;

    for (const tc of testCases) {
        const passed = await runOne(tc);
        if (passed) passCount++;
    }

    console.log("\n" + "=".repeat(50));
    console.log(`결과: ${passCount}/${testCases.length} 통과`);
}

main();