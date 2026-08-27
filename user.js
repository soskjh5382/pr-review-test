export async function getUser(id) {
  const res = await fetch("/api/users/" + id);
  return res.json();
}

export async function deletePost(postId) {
  const res = await fetch("/api/posts/" + postId, { method: "DELETE" });
  return res.json();
}

//리뷰테스트
