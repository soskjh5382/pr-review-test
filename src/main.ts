import { getPullRequestDiff, postComment } from "./github.js";
import { reviewDiff } from "./review.js";

// GitHub Actions가 넘겨주는 환경변수에서 읽기
const OWNER = process.env.REPO_OWNER!;
const REPO = process.env.REPO_NAME!;
const PR_NUMBER = Number(process.env.PR_NUMBER!);

// 값이 없으면 바로 에러 (로컬에서 실수로 돌릴 때 대비)
if (!OWNER || !REPO || !PR_NUMBER) {
    console.error("환경변수 REPO_OWNER, REPO_NAME, PR_NUMBER가 필요합니다.");
    process.exit(1);
}

async function main() {
    console.log(`PR #${PR_NUMBER} 리뷰 시작...\n`);

    const files = await getPullRequestDiff(OWNER, REPO, PR_NUMBER);

    // 파일별 리뷰를 모을 배열
    const sections: string[] = [];

    for (const file of files) {
        if (!file.patch) continue;

        console.log(`📄 ${file.filename} 리뷰 중...`);
        const review = await reviewDiff(file.patch);

        // "없음"이면 코멘트에 넣지 않음 (노이즈 방지)
        if (review.trim().slice(0, 30).includes("없음")) {
            console.log(`   → 지적 없음, 건너뜀`);
            continue;
        }

        sections.push(`### 📄 \`${file.filename}\`\n\n${review}`);
    }

    // 지적할 게 하나도 없으면 코멘트 안 달기
    if (sections.length === 0) {
        console.log("\n모든 파일 통과. 코멘트를 달지 않습니다.");
        return;
    }

    // 코멘트 본문 조립
    const body =
        `## 🤖 자동 코드 리뷰\n\n` +
        `에러 핸들링 관점에서 검토한 결과입니다.\n\n` +
        sections.join("\n\n---\n\n") +
        `\n\n_이 리뷰는 자동 생성되었습니다._`;

    // PR에 코멘트 달기
    await postComment(OWNER, REPO, PR_NUMBER, body);
    console.log("\n✅ PR에 리뷰 코멘트를 달았습니다!");
}

main();