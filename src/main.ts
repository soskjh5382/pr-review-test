// ============================================================
// main.ts
// 역할: 전체를 지휘하는 진입점(entry point).
//   GitHub에서 diff 읽기 → Claude로 리뷰 → 비용 집계 → PR에 코멘트
// 실행: npm run review (내부적으로 tsx src/main.ts)
// ============================================================

import { getPullRequestDiff, postComment } from "./github.js"; // GitHub 통신 함수들
import { reviewDiff } from "./review.js";                       // 리뷰 생성 함수

// ------------------------------------------------------------
// 리뷰 대상 정보를 환경변수에서 읽는다.
// GitHub Actions가 실행 시 이 값들을 자동으로 넣어준다.
// (로컬 테스트 시엔 직접 넣어줘야 함)
// 끝의 ! 는 "이 값은 undefined 아님"이라고 TypeScript에 알리는 표시.
// ------------------------------------------------------------
const OWNER = process.env.REPO_OWNER!;
const REPO = process.env.REPO_NAME!;
const PR_NUMBER = Number(process.env.PR_NUMBER!); // 문자열로 오므로 숫자로 변환

// 값이 하나라도 비어있으면 즉시 중단.
// (환경변수 없이 실수로 실행하는 것을 방지)
if (!OWNER || !REPO || !PR_NUMBER) {
    console.error("환경변수 REPO_OWNER, REPO_NAME, PR_NUMBER가 필요합니다.");
    process.exit(1); // 프로그램을 에러 상태로 종료
}

// ------------------------------------------------------------
// Claude Sonnet 4.6 요금 (100만 토큰당 USD).
// 출력이 입력보다 5배 비싸다는 점에 주의.
// ------------------------------------------------------------
const PRICE_INPUT_PER_MTOK = 3.0;   // 입력 100만 토큰당 $3
const PRICE_OUTPUT_PER_MTOK = 15.0; // 출력 100만 토큰당 $15

// ------------------------------------------------------------
// 메인 실행 함수
// ------------------------------------------------------------
async function main() {
    console.log(`PR #${PR_NUMBER} 리뷰 시작...\n`);

    // 1) GitHub에서 PR의 변경 파일들을 가져온다.
    const files = await getPullRequestDiff(OWNER, REPO, PR_NUMBER);

    // 리뷰 결과(지적 있는 파일들)를 모을 배열
    const sections: string[] = [];

    // 비용/성능 집계용 누적 변수들
    let totalInput = 0;   // 입력 토큰 합계
    let totalOutput = 0;  // 출력 토큰 합계
    let totalLatency = 0; // 총 소요 시간 합계
    let apiCalls = 0;     // API 호출 횟수

    // 2) 파일마다 하나씩 리뷰
    for (const file of files) {
        if (!file.patch) continue; // diff 없는 파일은 건너뜀

        console.log(`📄 ${file.filename} 리뷰 중...`);

        // Claude에게 이 파일의 diff를 리뷰 요청
        const result = await reviewDiff(file.patch);

        // 측정값 누적
        totalInput += result.inputTokens;
        totalOutput += result.outputTokens;
        totalLatency += result.latencyMs;
        apiCalls++;

        // 이 파일의 토큰/시간을 로그로 출력
        console.log(
            `   토큰: 입력 ${result.inputTokens} / 출력 ${result.outputTokens}, ${result.latencyMs}ms`
        );

        // 봇이 "없음"이라고 답한 파일은 코멘트에 넣지 않음 (노이즈 방지)
        if (result.text.trim().slice(0, 30).includes("없음")) {
            console.log(`   → 지적 없음, 건너뜀`);
            continue;
        }

        // 지적이 있으면 코멘트에 넣을 섹션으로 추가
        sections.push(`### 📄 \`${file.filename}\`\n\n${result.text}`);
    }

    // 3) 비용 계산: (토큰 수 / 100만) × 단가
    const cost =
        (totalInput / 1_000_000) * PRICE_INPUT_PER_MTOK +
        (totalOutput / 1_000_000) * PRICE_OUTPUT_PER_MTOK;

    // 4) 콘솔에 요약 출력 (Actions 로그에서 볼 수 있음)
    console.log("\n" + "=".repeat(50));
    console.log("📊 이번 리뷰 요약");
    console.log(`   API 호출: ${apiCalls}회`);
    console.log(`   총 토큰: 입력 ${totalInput} / 출력 ${totalOutput}`);
    console.log(`   총 소요: ${totalLatency}ms`);
    // cost는 달러, 뒤에 대략 원화(환율 1400 가정)도 함께 표시
    console.log(`   예상 비용: $${cost.toFixed(5)} (약 ${Math.round(cost * 1400)}원)`);
    console.log("=".repeat(50));

    // 5) 지적할 게 하나도 없으면 코멘트를 달지 않고 종료
    //    (봇이 조용할 줄도 알아야 신뢰받는다)
    if (sections.length === 0) {
        console.log("\n모든 파일 통과. 코멘트를 달지 않습니다.");
        return;
    }

    // 6) 코멘트 본문 조립 (마크다운)
    const body =
        `## 🤖 자동 코드 리뷰\n\n` +
        `에러 핸들링 관점에서 검토한 결과입니다.\n\n` +
        sections.join("\n\n---\n\n") + // 파일별 섹션을 구분선으로 이어붙임
        `\n\n---\n_${apiCalls}개 파일 검토 · ${(totalLatency / 1000).toFixed(1)}초 소요 · 자동 생성_`;

    // 7) PR에 코멘트 달기
    await postComment(OWNER, REPO, PR_NUMBER, body);
    console.log("\n✅ PR에 리뷰 코멘트를 달았습니다!");
}

// 프로그램 시작
main();