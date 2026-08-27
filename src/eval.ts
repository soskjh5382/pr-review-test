// ============================================================
// eval.ts
// 역할: 평가셋(evaluation set) 실행기.
//   미리 정의한 테스트 케이스들을 봇에게 돌려서,
//   봇이 "기대한 대로" 판단하는지 자동으로 채점한다.
//
// 왜 필요한가:
//   프롬프트를 바꿀 때마다 "전체적으로 좋아졌나 나빠졌나"를
//   눈이 아니라 숫자(N/M 통과)로 확인하기 위해서.
//   유닛 테스트의 AI 버전이라고 보면 된다.
//
// 실행: npm run eval
// ============================================================

import Anthropic from "@anthropic-ai/sdk"; // Claude API 라이브러리
import "dotenv/config"; // .env에서 API 키 로딩

const client = new Anthropic();

// ------------------------------------------------------------
// 프롬프트 생성 함수.
// review.ts의 것과 동일한 규칙을 사용한다.
// (주의: 지금은 두 파일에 프롬프트가 중복되어 있음.
//  나중에 공통 파일로 빼면 한 곳만 고치면 되어 더 좋다.)
// ------------------------------------------------------------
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

// ------------------------------------------------------------
// 테스트 케이스 하나의 형태 정의.
// ------------------------------------------------------------
type TestCase = {
    name: string;              // 케이스 이름 (로그에 표시)
    diff: string;              // 리뷰시킬 코드 diff
    expectFindings: boolean;   // 기대: 지적이 있어야 하면 true, 없어야 하면 false
    mustMention?: string[];    // (선택) 지적에 반드시 포함돼야 할 키워드들.
                               //  ?가 붙어 없어도 되는 항목. 있으면 내용까지 검증.
};

// ------------------------------------------------------------
// 실제 테스트 케이스 목록.
// 다양한 상황을 담아 봇이 두루 잘 하는지 확인한다.
// ------------------------------------------------------------
const testCases: TestCase[] = [
    {
        // 상황1: 에러 처리가 전혀 없는 코드 → 반드시 지적해야 함
        name: "에러 처리 전혀 없음",
        expectFindings: true,
        mustMention: ["fetch", "json"], // 네트워크와 파싱 둘 다 짚어야 진짜 통과
        diff: `
+export async function getUser(id) {
+  const res = await fetch("/api/users/" + id);
+  return res.json();
+}`,
    },
    {
        // 상황2: 에러 처리가 완벽한 코드 → "없음"이 나와야 함
        name: "에러 처리 완벽",
        expectFindings: false, // mustMention 없음: 지적 자체가 없어야 하니까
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
        // 상황3: 일부만 처리 (상태코드는 보는데 JSON 파싱 오류는 안 잡음)
        //        → JSON 부분을 지적해야 함 (봇이 대충 "없음" 하면 실패)
        name: "일부만 처리 (JSON 파싱 누락)",
        expectFindings: true,
        mustMention: ["json"], // 반드시 JSON 파싱 문제를 짚어야 통과
        diff: `
+export async function getUser(id) {
+  const res = await fetch("/api/users/" + id);
+  if (!res.ok) throw new Error("HTTP error: " + res.status);
+  return res.json();
+}`,
    },
    {
        // 상황4: 에러 처리와 무관한 코드 (그냥 덧셈) → "없음"이 나와야 함
        //        봇이 억지로 트집 잡지 않는지 확인
        name: "에러와 무관한 코드",
        expectFindings: false,
        diff: `
+export function add(a, b) {
+  return a + b;
+}`,
    },
];

// ------------------------------------------------------------
// 봇 응답이 "없음"인지 판정하는 함수.
// 응답 앞 30자 안에 "없음"이 있으면 지적이 없다고 본다.
// (단순한 방식이지만 지금 목적엔 충분)
// ------------------------------------------------------------
function isNoFindings(response: string): boolean {
    const trimmed = response.trim();
    return trimmed.slice(0, 30).includes("없음");
}

// ------------------------------------------------------------
// 케이스 하나를 실행하고 통과 여부를 돌려주는 함수.
// ------------------------------------------------------------
async function runOne(tc: TestCase): Promise<boolean> {
    // 봇에게 이 케이스의 diff를 리뷰 요청
    const message = await client.messages.create({
        model: "claude-sonnet-4-6",
        max_tokens: 1500,
        messages: [{ role: "user", content: buildPrompt(tc.diff) }],
    });

    // 응답에서 텍스트 추출 (안전하게 undefined 체크)
    const block = message.content[0];
    const text = block && block.type === "text" ? block.text : "";

    // 봇이 지적을 했는지 판정
    const foundNothing = isNoFindings(text);
    const actualFindings = !foundNothing; // "없음"이 아니면 지적한 것

    // 1차 판정: 지적 유무가 기대와 일치하는가
    let passed = actualFindings === tc.expectFindings;

    // 2차 판정: mustMention이 있으면, 그 키워드들이 응답에 다 들어있는지 확인
    //           (지적은 했는데 엉뚱한 걸 지적하는 경우를 걸러냄)
    let missingKeywords: string[] = [];
    if (passed && tc.mustMention) {
        const lower = text.toLowerCase(); // 대소문자 무시 비교
        missingKeywords = tc.mustMention.filter(
            (kw) => !lower.includes(kw.toLowerCase())
        );
        if (missingKeywords.length > 0) {
            passed = false; // 핵심 키워드를 빠뜨렸으면 실패 처리
        }
    }

    // 결과 출력
    console.log(`\n${passed ? "✅ PASS" : "❌ FAIL"} | ${tc.name}`);
    console.log(
        `   기대: ${tc.expectFindings ? "지적 있음" : "없음"} / 실제: ${actualFindings ? "지적 있음" : "없음"}`
    );
    // 키워드를 빠뜨렸으면 어떤 걸 놓쳤는지 표시
    if (missingKeywords.length > 0) {
        console.log(`   누락된 키워드: ${missingKeywords.join(", ")}`);
    }
    // 실패한 경우엔 봇의 실제 응답을 통째로 보여줌 (원인 파악용)
    if (!passed) {
        console.log(`   --- 봇 응답 ---\n${text.split("\n").map((l) => "   " + l).join("\n")}`);
    }

    return passed;
}

// ------------------------------------------------------------
// 전체 케이스를 순서대로 돌리고 최종 점수를 내는 함수.
// ------------------------------------------------------------
async function main() {
    console.log("평가 시작...\n" + "=".repeat(50));
    let passCount = 0; // 통과한 개수

    // 케이스를 하나씩 실행
    for (const tc of testCases) {
        const passed = await runOne(tc);
        if (passed) passCount++;
    }

    // 최종 결과 (예: "결과: 4/4 통과")
    console.log("\n" + "=".repeat(50));
    console.log(`결과: ${passCount}/${testCases.length} 통과`);
}

// 프로그램 시작
main();