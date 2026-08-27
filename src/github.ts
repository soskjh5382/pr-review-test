import { Octokit } from "@octokit/rest";
import "dotenv/config";

// 토큰이 있으면 인증, 없으면 익명(public 레포 읽기만 가능)
const octokit = new Octokit({
    auth: process.env.GITHUB_TOKEN,
});

// PR의 변경된 파일들과 각 파일의 diff(patch)를 가져오는 함수
export async function getPullRequestDiff(
    owner: string,
    repo: string,
    pullNumber: number
) {
    const { data: files } = await octokit.pulls.listFiles({
        owner,
        repo,
        pull_number: pullNumber,
    });

    return files.map((file) => ({
        filename: file.filename,
        status: file.status, // added, modified, removed
        patch: file.patch ?? "", // 실제 diff 텍스트
    }));
}

// PR에 코멘트를 다는 함수
export async function postComment(
    owner: string,
    repo: string,
    pullNumber: number,
    body: string
) {
    await octokit.issues.createComment({
        owner,
        repo,
        issue_number: pullNumber, // PR도 내부적으론 issue로 취급됨
        body,
    });
}