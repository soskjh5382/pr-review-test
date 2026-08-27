// ============================================================
// github.ts
// 역할: GitHub API와 통신한다.
//   1) PR의 변경 파일과 diff를 읽어오기
//   2) PR에 리뷰 코멘트 달기
// ============================================================

import { Octokit } from "@octokit/rest"; // GitHub API 공식 라이브러리
import "dotenv/config"; // .env에서 GITHUB_TOKEN 로딩

// Octokit(깃허브 클라이언트) 생성.
// auth에 토큰을 넣으면 인증된 요청이 된다.
// GitHub Actions에서 돌 때는 Actions가 넣어준 GITHUB_TOKEN을 사용.
const octokit = new Octokit({
    auth: process.env.GITHUB_TOKEN,
});

// ------------------------------------------------------------
// PR에서 변경된 파일 목록과 각 파일의 diff를 가져오는 함수.
// owner: 레포 주인 아이디 / repo: 레포 이름 / pullNumber: PR 번호
// ------------------------------------------------------------
export async function getPullRequestDiff(
    owner: string,
    repo: string,
    pullNumber: number
) {
    // GitHub에 "이 PR의 파일들 줘"라고 요청.
    // 응답에서 data 부분만 꺼내 files라는 이름으로 받는다.
    const { data: files } = await octokit.pulls.listFiles({
        owner,
        repo,
        pull_number: pullNumber,
    });

    // 필요한 정보만 골라 새 배열로 만든다.
    return files.map((file) => ({
        filename: file.filename,   // 파일 경로/이름
        status: file.status,       // added(추가) / modified(수정) / removed(삭제)
        patch: file.patch ?? "",   // 실제 diff 텍스트. 없을 수 있어 ??로 빈 문자열 처리
    }));
}

// ------------------------------------------------------------
// PR에 코멘트를 다는 함수.
// GitHub 내부적으로 PR은 issue의 한 종류라, issues.createComment를 쓴다.
// body: 코멘트 본문 (마크다운 지원)
// ------------------------------------------------------------
export async function postComment(
    owner: string,
    repo: string,
    pullNumber: number,
    body: string
) {
    await octokit.issues.createComment({
        owner,
        repo,
        issue_number: pullNumber, // PR 번호를 issue 번호 자리에 넣음
        body,
    });
}